/* Planika · «Mi Plan» next — NÚCLEO DE LA SIMULACIÓN (sin red, sin Supabase, sin credenciales).
 *
 * Todo lo de este archivo es lógica pura y se prueba en Node (tests/): modelo de plan v2, permisos por rol,
 * un «servidor» simulado en memoria (MockCloud) con revisiones e historial, dispositivos con caché local y
 * cambios pendientes (Device), fusión a tres bandas sin pérdida silenciosa (merge3), planificador por reglas
 * (planner), y exportación (.ics, Google Calendar, texto, JSON).
 *
 * El MockCloud imita el contrato que tendría el producto real (RPC/tabla con versión y validación por rol),
 * pero NO hace ninguna llamada externa.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlanikaCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- utilidades
  var seq = 0;
  function uid(prefix) { seq += 1; return (prefix || 'id') + '_' + seq.toString(36) + Math.random().toString(36).slice(2, 6); }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function stable(x) {  // JSON con claves ordenadas: para comparar sin depender del orden
    if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
    if (x && typeof x === 'object') return '{' + Object.keys(x).sort().filter(function (k) { return x[k] !== undefined; })
      .map(function (k) { return JSON.stringify(k) + ':' + stable(x[k]); }).join(',') + '}';
    return JSON.stringify(x === undefined ? null : x);
  }
  function eq(a, b) { return stable(a) === stable(b); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDay(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDay(d); }
  function mins(t) { return t && /^\d{2}:\d{2}$/.test(t) ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null; }
  function hhmm(m) { m = Math.max(0, Math.min(m, 23 * 60 + 59)); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  var DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'], MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function fmtDay(iso) { var d = new Date(iso + 'T12:00:00'); return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function values(o) { return Object.keys(o || {}).map(function (k) { return o[k]; }); }

  // ---------------------------------------------------------------- roles y permisos
  var ROLES = {
    owner: { label: 'Propietario', can: ['view', 'edit', 'propose', 'vote', 'comment', 'decide', 'share', 'manage', 'delete', 'archive'] },
    editor: { label: 'Editor', can: ['view', 'edit', 'propose', 'vote', 'comment', 'decide', 'share', 'archive'] },
    participant: { label: 'Participante', can: ['view', 'propose', 'vote', 'comment'] },
    viewer: { label: 'Solo lectura', can: ['view'] }
  };
  function can(role, action) { return !!(ROLES[role] && ROLES[role].can.indexOf(action) >= 0); }
  function roleOf(plan, userId) { return plan && plan.members ? plan.members[userId] || null : null; }

  // ---------------------------------------------------------------- modelo de plan (v2)
  // Diferencias clave con el actual: actividades con id propio (no índices), copia de los datos del evento
  // (si sale de la agenda no se pierde), autor, estado (confirmada/propuesta/rechazada), votos y comentarios.
  var KINDS = { personal: '🙋 Personal', pareja: '💞 En pareja', familia: '👨‍👩‍👧 Familia', amigos: '🎉 Amigos' };
  function newPlan(o) {
    o = o || {};
    return {
      id: o.id || uid('plan'), name: (o.name || 'Plan sin nombre').slice(0, 60), emoji: o.emoji || '🗓', kind: o.kind || 'personal',
      archived: false, deletedAt: null, publicToken: null,
      members: o.members || (function () { var m = {}; m[o.owner] = 'owner'; return m; })(),
      items: {}, log: {}, createdAt: o.at || 0, createdBy: o.owner
    };
  }
  function itemFromEvent(ev, day, by, status) {
    return {
      id: uid('it'), kind: 'event', eventId: ev.id, title: ev.title, place: ev.venue || '', city: ev.city || '', lat: ev.lat, lon: ev.lon,
      day: day, start: ev.time || '', end: ev.end || (ev.time && ev.dur ? hhmm(mins(ev.time) + ev.dur) : ''), flexible: false,
      cat: ev.cat || '', price: ev.price || '', url: ev.url || '', note: '', by: by, status: status || 'ok', votes: {}, comments: {}
    };
  }
  function customItem(o, by, status) {
    return {
      id: uid('it'), kind: 'custom', eventId: null, title: String(o.title || 'Actividad').slice(0, 80), place: o.place || '', city: o.city || '',
      lat: o.lat == null ? null : o.lat, lon: o.lon == null ? null : o.lon, day: o.day, start: o.start || '', end: o.end || '',
      flexible: o.flexible !== false, cat: 'propia', price: '', url: '', note: o.note || '', by: by, status: status || 'ok', votes: {}, comments: {}
    };
  }
  function activeItems(plan) { return values(plan.items).filter(function (i) { return i.status !== 'rejected'; }); }
  function confirmedItems(plan) { return values(plan.items).filter(function (i) { return i.status === 'ok'; }); }
  function sortItems(list) {
    return list.slice().sort(function (a, b) {
      if (a.day !== b.day) return a.day < b.day ? -1 : 1;
      var x = mins(a.start), y = mins(b.start);
      if (x == null && y == null) return a.title < b.title ? -1 : 1;
      if (x == null) return -1; if (y == null) return 1;
      return x - y;
    });
  }
  function planDays(plan) {
    var d = {};
    activeItems(plan).forEach(function (i) { d[i.day] = 1; });
    return Object.keys(d).sort();
  }
  function planSummary(plan, today, nowMin) {
    var days = planDays(plan), items = sortItems(confirmedItems(plan));
    var next = items.filter(function (i) { return i.day > today || (i.day === today && (mins(i.start) == null || mins(i.start) >= (nowMin || 0))); })[0] || null;
    return {
      days: days, first: days[0] || null, last: days[days.length - 1] || null,
      count: items.length, proposals: values(plan.items).filter(function (i) { return i.status === 'proposed'; }).length,
      people: Object.keys(plan.members).length, next: next,
      past: !!days.length && days[days.length - 1] < today
    };
  }
  function logEntry(plan, by, text, at) { var id = uid('log'); plan.log[id] = { id: id, at: at, by: by, text: text }; return id; }

  // ---------------------------------------------------------------- fusión a tres bandas
  // base: lo último que este dispositivo sabía del servidor; mine: lo local; theirs: lo que hay ahora en el servidor.
  // Lo que solo cambió en un lado se aplica solo. Si los dos cambiaron lo mismo de forma distinta, NO se elige en
  // silencio: se devuelve un conflicto con las dos versiones y, hasta que la persona decida, se muestra la suya.
  var PLAN_FIELDS = ['name', 'emoji', 'kind', 'archived', 'deletedAt', 'publicToken'];
  var ITEM_FIELDS = ['title', 'place', 'city', 'lat', 'lon', 'day', 'start', 'end', 'flexible', 'note', 'status'];
  function pick3(b, m, t) { if (eq(m, b)) return { v: t }; if (eq(t, b)) return { v: m }; if (eq(m, t)) return { v: m }; return { conflict: true, v: m }; }
  function mergeMapUnion(b, m, t) {  // log y comentarios: solo se añaden; se borran si un lado los borró
    var out = {}, keys = {};
    [b, m, t].forEach(function (x) { Object.keys(x || {}).forEach(function (k) { keys[k] = 1; }); });
    Object.keys(keys).forEach(function (k) {
      var inB = b && k in b, inM = m && k in m, inT = t && k in t;
      if (inB && (!inM || !inT)) return;  // borrado en algún lado
      out[k] = inM ? m[k] : t[k];
    });
    return out;
  }
  function mergeVotes(b, m, t) {
    var out = {}, keys = {};
    [b, m, t].forEach(function (x) { Object.keys(x || {}).forEach(function (k) { keys[k] = 1; }); });
    Object.keys(keys).forEach(function (k) { var r = pick3((b || {})[k], (m || {})[k], (t || {})[k]); if (r.v != null) out[k] = r.v; });
    return out;  // cada voto solo lo cambia su autor: un «conflicto» aquí es el mismo usuario en dos móviles → gana el local
  }
  function merge3(base, mine, theirs) {
    base = base || {}; var out = clone(theirs), conflicts = [];
    PLAN_FIELDS.forEach(function (f) {
      var r = pick3(base[f], mine[f], theirs[f]);
      out[f] = r.v;
      if (r.conflict) conflicts.push({ id: 'plan.' + f, scope: 'plan', field: f, mine: mine[f], theirs: theirs[f], base: base[f] });
    });
    // miembros: cada clave por separado
    out.members = {};
    var mk = {};
    [base.members, mine.members, theirs.members].forEach(function (x) { Object.keys(x || {}).forEach(function (k) { mk[k] = 1; }); });
    Object.keys(mk).forEach(function (k) { var r = pick3((base.members || {})[k], (mine.members || {})[k], (theirs.members || {})[k]); if (r.v) out.members[k] = r.v; });
    out.log = mergeMapUnion(base.log, mine.log, theirs.log);
    out.items = {};
    var ids = {};
    [base.items, mine.items, theirs.items].forEach(function (x) { Object.keys(x || {}).forEach(function (k) { ids[k] = 1; }); });
    Object.keys(ids).forEach(function (id) {
      var b = (base.items || {})[id], m = (mine.items || {})[id], t = (theirs.items || {})[id];
      if (!b) { out.items[id] = clone(m || t); return; }  // nuevo en un lado (o en los dos con el mismo id: es el mismo)
      if (!m && !t) return;  // borrado en los dos
      if (!m || !t) {  // borrado en un lado: si el otro no lo tocó, se borra; si lo cambió, conflicto
        var kept = m || t;
        if (eq(kept, b)) return;
        out.items[id] = clone(kept);
        conflicts.push({ id: 'item.' + id + '.deleted', scope: 'item', itemId: id, field: '_deleted', title: kept.title,
          mine: m ? clone(m) : null, theirs: t ? clone(t) : null, base: clone(b) });
        return;
      }
      var it = clone(t);
      ITEM_FIELDS.forEach(function (f) {
        var r = pick3(b[f], m[f], t[f]);
        it[f] = r.v;
        if (r.conflict) conflicts.push({ id: 'item.' + id + '.' + f, scope: 'item', itemId: id, field: f, title: m.title, mine: m[f], theirs: t[f], base: b[f] });
      });
      it.votes = mergeVotes(b.votes, m.votes, t.votes);
      it.comments = mergeMapUnion(b.comments, m.comments, t.comments);
      out.items[id] = it;
    });
    return { doc: out, conflicts: conflicts };
  }
  // Aplica la decisión: 'mine' | 'theirs' | 'both' (solo actividades: se guardan las dos versiones)
  function resolveConflict(doc, c, choice, by) {
    if (c.scope === 'plan') { doc[c.field] = choice === 'theirs' ? c.theirs : c.mine; return doc; }
    if (c.field === '_deleted') {
      var keep = choice === 'theirs' ? c.theirs : c.mine;
      if (choice === 'both') keep = c.mine || c.theirs;
      if (keep) doc.items[c.itemId] = clone(keep); else delete doc.items[c.itemId];
      return doc;
    }
    var item = doc.items[c.itemId];
    if (!item) return doc;
    if (choice === 'both') {
      item[c.field] = c.theirs;
      var copy = clone(item); copy.id = uid('it'); copy[c.field] = c.mine; copy.title = copy.title + ' (mi versión)'; copy.by = by || copy.by; copy.votes = {}; copy.comments = {};
      doc.items[copy.id] = copy;
    } else item[c.field] = choice === 'theirs' ? c.theirs : c.mine;
    return doc;
  }

  // ---------------------------------------------------------------- validación en el servidor (como haría la RPC real)
  function diffForRole(role, userId, before, after) {
    if (!role) return 'No eres miembro de este plan';
    if (can(role, 'edit')) {
      if (!can(role, 'manage') && !eq(before.members, after.members)) return 'Solo quien creó el plan gestiona los permisos';
      if (!can(role, 'delete') && before.deletedAt !== after.deletedAt) return 'Solo quien creó el plan puede eliminarlo';
      return null;
    }
    if (role === 'viewer') return eq(before, after) ? null : 'Tienes acceso de solo lectura';
    // participante: proponer (actividades nuevas «propuesta» suyas), votar y comentar
    var err = null;
    PLAN_FIELDS.concat(['members']).forEach(function (f) { if (!eq(before[f], after[f])) err = 'Un participante no puede cambiar el plan'; });
    Object.keys(after.items).forEach(function (id) {
      var b = before.items[id], a = after.items[id];
      if (!b) { if (a.status !== 'proposed' || a.by !== userId) err = 'Un participante solo puede proponer actividades'; return; }
      var x = clone(a), y = clone(b);
      if (x.votes[userId] !== y.votes[userId]) { delete x.votes[userId]; delete y.votes[userId]; }
      Object.keys(x.comments).forEach(function (k) { if (!y.comments[k] && x.comments[k].by === userId) delete x.comments[k]; });
      if (!eq(x, y) && !(b.by === userId && b.status === 'proposed')) err = 'Un participante no puede editar actividades confirmadas';
    });
    Object.keys(before.items).forEach(function (id) { if (!after.items[id] && !(before.items[id].by === userId && before.items[id].status === 'proposed')) err = 'Un participante no puede quitar actividades'; });
    return err;
  }

  // ---------------------------------------------------------------- «servidor» simulado
  function MockCloud(opts) {
    opts = opts || {};
    this.clock = opts.clock || function () { return Date.now(); };
    this.plans = {};      // id → { rev, doc, history: [{ rev, doc, at, by, device, note }] }
    this.invites = {};    // token → { planId, role, by }
    this.failNext = 0;    // n.º de sincronizaciones que fallarán (simulación de error de red/servidor)
    this.requests = 0;
    this.log = [];
  }
  MockCloud.prototype._note = function (t) { this.log.unshift({ at: this.clock(), text: t }); if (this.log.length > 80) this.log.pop(); };
  MockCloud.prototype._take = function () { this.requests += 1; if (this.failNext > 0) { this.failNext -= 1; var e = new Error('Error 503 simulado del servidor'); e.code = 'NETWORK'; throw e; } };
  MockCloud.prototype._record = function (p, doc, by, device, note) {
    p.rev += 1; p.doc = clone(doc);
    p.history.unshift({ rev: p.rev, doc: clone(doc), at: this.clock(), by: by, device: device, note: note || '' });
    if (p.history.length > 50) p.history.pop();  // en real: 30 días o 50 versiones
    return p.rev;
  };
  MockCloud.prototype.listFor = function (userId) {
    this._take();
    var self = this;
    return Object.keys(this.plans).map(function (id) { return self.plans[id]; })
      .filter(function (p) { return roleOf(p.doc, userId); })
      .map(function (p) { return { id: p.doc.id, rev: p.rev, doc: clone(p.doc) }; });
  };
  MockCloud.prototype.create = function (userId, deviceId, doc) {
    this._take();
    if (this.plans[doc.id]) return this.push(userId, deviceId, doc.id, 0, doc);
    if (roleOf(doc, userId) !== 'owner') return { error: 'Solo puedes crear planes tuyos' };
    var p = this.plans[doc.id] = { rev: 0, doc: null, history: [] };
    var rev = this._record(p, doc, userId, deviceId, 'Plan creado');
    this._note('Plan «' + doc.name + '» creado (rev ' + rev + ')');
    return { ok: true, rev: rev };
  };
  MockCloud.prototype.historyDoc = function (id, rev) {
    var p = this.plans[id]; if (!p) return null;
    var h = p.history.filter(function (x) { return x.rev === rev; })[0];
    return h ? h.doc : null;
  };
  // Guardado con control de concurrencia optimista: si la versión base no es la actual, se devuelve lo que hay
  // para que el dispositivo fusione. Nunca «gana el último» sin más.
  MockCloud.prototype.push = function (userId, deviceId, id, baseRev, doc, note) {
    this._take();
    var p = this.plans[id];
    if (!p) return { error: 'El plan ya no existe' };
    var before = this.historyDoc(id, baseRev) || p.doc;
    var err = diffForRole(roleOf(p.doc, userId), userId, before, doc);
    if (err) { this._note('Rechazado: ' + err); return { error: err, forbidden: true }; }
    if (baseRev !== p.rev) { this._note('Conflicto de versión en «' + p.doc.name + '» (base ' + baseRev + ', actual ' + p.rev + ')'); return { conflict: true, rev: p.rev, doc: clone(p.doc) }; }
    if (eq(doc, p.doc)) return { ok: true, rev: p.rev };
    var rev = this._record(p, doc, userId, deviceId, note);
    this._note('«' + doc.name + '» guardado (rev ' + rev + ')');
    return { ok: true, rev: rev };
  };
  MockCloud.prototype.history = function (userId, id) {
    var p = this.plans[id];
    if (!p || !roleOf(p.doc, userId)) return [];
    return p.history.map(function (h) { return { rev: h.rev, at: h.at, by: h.by, device: h.device, note: h.note, items: Object.keys(h.doc.items).length, name: h.doc.name, deleted: !!h.doc.deletedAt }; });
  };
  // Restaurar nunca borra historia: crea una versión nueva con el contenido antiguo
  MockCloud.prototype.restore = function (userId, deviceId, id, rev) {
    this._take();
    var p = this.plans[id], role = p && roleOf(p.doc, userId);
    if (!p || !can(role, 'edit')) return { error: 'No puedes restaurar este plan' };
    var old = this.historyDoc(id, rev);
    if (!old) return { error: 'Esa versión ya no está' };
    var doc = clone(old); doc.members = clone(p.doc.members); doc.deletedAt = null;
    var r = this._record(p, doc, userId, deviceId, 'Restaurada la versión ' + rev);
    this._note('«' + doc.name + '» restaurado a la versión ' + rev);
    return { ok: true, rev: r, doc: clone(doc) };
  };
  MockCloud.prototype.purge = function (userId, id) {
    var p = this.plans[id];
    if (!p || roleOf(p.doc, userId) !== 'owner') return { error: 'Solo quien lo creó puede eliminarlo del todo' };
    delete this.plans[id]; this._note('Plan eliminado definitivamente');
    return { ok: true };
  };
  MockCloud.prototype.createInvite = function (userId, id, role) {
    var p = this.plans[id];
    if (!p || !can(roleOf(p.doc, userId), 'share')) return { error: 'No puedes invitar a este plan' };
    if (role === 'owner') return { error: 'Solo hay un propietario' };
    if (role === 'editor' && !can(roleOf(p.doc, userId), 'manage')) return { error: 'Solo el propietario invita editores' };
    var token = 'inv_' + Math.random().toString(36).slice(2, 10);
    this.invites[token] = { planId: id, role: role, by: userId };
    this._note('Invitación creada (' + ROLES[role].label + ')');
    return { ok: true, token: token };
  };
  MockCloud.prototype.acceptInvite = function (userId, deviceId, token) {
    this._take();
    var inv = this.invites[token]; if (!inv) return { error: 'La invitación no existe o ha caducado' };
    var p = this.plans[inv.planId]; if (!p) return { error: 'El plan ya no existe' };
    if (p.doc.members[userId]) return { ok: true, planId: inv.planId, already: true };
    var doc = clone(p.doc); doc.members[userId] = inv.role;
    logEntry(doc, userId, 'se ha unido al plan como ' + ROLES[inv.role].label.toLowerCase(), this.clock());
    this._record(p, doc, userId, deviceId, 'Nueva persona en el plan');
    this._note('Invitación aceptada');
    return { ok: true, planId: inv.planId };
  };
  MockCloud.prototype.setPublic = function (userId, id, on) {
    var p = this.plans[id];
    if (!p || !can(roleOf(p.doc, userId), 'share')) return { error: 'No puedes compartir este plan' };
    var doc = clone(p.doc); doc.publicToken = on ? (doc.publicToken || 'pub_' + Math.random().toString(36).slice(2, 10)) : null;
    this._record(p, doc, userId, 'web', on ? 'Vista pública activada' : 'Vista pública desactivada');
    return { ok: true, token: doc.publicToken, rev: p.rev };
  };
  // Vista pública: sin nombres de participantes, sin comentarios ni propuestas, sin notas privadas
  MockCloud.prototype.publicView = function (token) {
    var self = this, hit = null;
    Object.keys(this.plans).forEach(function (id) { var d = self.plans[id].doc; if (d.publicToken === token && !d.deletedAt) hit = d; });
    if (!hit) return null;
    var d = clone(hit);
    d.items = {}; confirmedItems(hit).forEach(function (i) { var x = clone(i); x.comments = {}; x.votes = {}; x.note = ''; x.by = null; d.items[i.id] = x; });
    d.members = {}; d.log = {};
    return { name: d.name, emoji: d.emoji, kind: d.kind, people: Object.keys(hit.members).length, doc: d };
  };

  // ---------------------------------------------------------------- dispositivo (móvil, tablet, navegador)
  // Guarda una copia local de cada plan con: doc (lo que ves), base y baseRev (lo último sincronizado),
  // pending (cambios sin subir) y conflicts. Funciona igual sin conexión; al volver, sube y fusiona.
  function Device(o) {
    this.id = o.id; this.name = o.name; this.icon = o.icon || '📱'; this.userId = o.userId || null;
    this.cloud = o.cloud; this.clock = o.clock || o.cloud.clock;
    this.online = o.online !== false; this.cache = {}; this.status = this.userId ? 'idle' : 'signedout';
    this.lastSync = null; this.lastError = null; this.listeners = [];
  }
  Device.prototype.on = function (fn) { this.listeners.push(fn); };
  Device.prototype.emit = function () { var self = this; this.listeners.forEach(function (fn) { fn(self); }); };
  Device.prototype.plans = function (opts) {
    var self = this; opts = opts || {};
    return Object.keys(this.cache).map(function (k) { return self.cache[k]; })
      .filter(function (c) { return opts.deleted ? !!c.doc.deletedAt : !c.doc.deletedAt; })
      .filter(function (c) { return roleOf(c.doc, self.userId); })
      .map(function (c) { return c.doc; });
  };
  Device.prototype.get = function (id) { return this.cache[id] ? this.cache[id].doc : null; };
  Device.prototype.entry = function (id) { return this.cache[id] || null; };
  Device.prototype.pendingCount = function () { var n = 0, c = this.cache; Object.keys(c).forEach(function (k) { n += c[k].pending; }); return n; };
  Device.prototype.conflictCount = function () { var n = 0, c = this.cache; Object.keys(c).forEach(function (k) { n += c[k].conflicts.length; }); return n; };
  Device.prototype.role = function (id) { return roleOf(this.get(id), this.userId); };
  Device.prototype.syncState = function () {
    if (!this.userId) return 'signedout';
    if (this.status === 'syncing') return 'syncing';
    if (this.conflictCount()) return 'conflict';
    if (!this.online) return this.pendingCount() ? 'offline-pending' : 'offline';
    if (this.status === 'error') return 'error';
    if (this.pendingCount()) return 'pending';
    return 'synced';
  };
  Device.prototype.planState = function (id) {
    var e = this.cache[id]; if (!e) return 'none';
    if (e.conflicts.length) return 'conflict';
    if (e.pending) return this.online ? (this.status === 'error' ? 'error' : 'pending') : 'offline-pending';
    return 'synced';
  };
  Device.prototype.createPlan = function (o) {
    var p = newPlan({ name: o.name, emoji: o.emoji, kind: o.kind, owner: this.userId, at: this.clock() });
    logEntry(p, this.userId, 'ha creado el plan', this.clock());
    this.cache[p.id] = { doc: p, base: null, baseRev: 0, pending: 1, conflicts: [] };
    this.emit();
    return p;
  };
  // Toda edición pasa por aquí: comprueba el permiso, aplica sobre una copia y deja el cambio pendiente
  Device.prototype.edit = function (id, action, fn, text) {
    var e = this.cache[id]; if (!e) throw new Error('Plan desconocido');
    var role = roleOf(e.doc, this.userId);
    if (!can(role, action)) { var err = new Error('Tu rol (' + (ROLES[role] ? ROLES[role].label : 'ninguno') + ') no permite esta acción'); err.code = 'FORBIDDEN'; throw err; }
    var d = clone(e.doc), out = fn(d);
    if (text) logEntry(d, this.userId, text, this.clock());
    e.doc = d; e.pending += 1; this.status = this.status === 'error' ? 'error' : 'idle';
    this.emit();
    return out;
  };
  Device.prototype.signIn = function (userId) { this.userId = userId; this.status = 'idle'; this.emit(); };
  Device.prototype.signOut = function () { this.userId = null; this.cache = {}; this.status = 'signedout'; this.emit(); };
  // «Borrar datos del navegador»: se pierde la caché local. Lo ya sincronizado se recupera al volver a entrar.
  Device.prototype.clearLocalData = function () { var lost = this.pendingCount(); this.cache = {}; this.userId = null; this.status = 'signedout'; this.emit(); return lost; };
  Device.prototype.setOnline = function (on) { this.online = !!on; if (on && this.status === 'error') this.status = 'idle'; this.emit(); };
  Device.prototype.sync = function () {
    if (!this.userId) return { state: 'signedout' };
    if (!this.online) { this.emit(); return { state: this.syncState() }; }
    var self = this, cloud = this.cloud, report = { pushed: 0, merged: 0, conflicts: 0, pulled: 0, errors: [] };
    try {
      Object.keys(this.cache).forEach(function (id) {
        var e = self.cache[id];
        if (!e.pending || e.conflicts.length) return;
        var res = e.baseRev === 0 ? cloud.create(self.userId, self.id, e.doc) : cloud.push(self.userId, self.id, id, e.baseRev, e.doc);
        for (var guard = 0; res.conflict && guard < 3; guard++) {
          var m = merge3(e.base, e.doc, res.doc);
          e.base = res.doc; e.baseRev = res.rev; e.doc = m.doc;
          if (m.conflicts.length) { e.conflicts = m.conflicts; report.conflicts += m.conflicts.length; return; }
          report.merged += 1;
          res = cloud.push(self.userId, self.id, id, e.baseRev, e.doc, 'Cambios fusionados automáticamente');
        }
        if (res.ok) { e.base = clone(e.doc); e.baseRev = res.rev; e.pending = 0; report.pushed += 1; }
        else if (res.error) {
          report.errors.push(res.error);
          if (res.forbidden) {  // el servidor no lo acepta: se vuelve a lo bueno, avisando (no se pierde en silencio: queda en el informe)
            e.rejected = { at: self.clock(), error: res.error, doc: e.doc };
            e.doc = clone(e.base); e.pending = 0;
          }
        }
      });
      cloud.listFor(this.userId).forEach(function (r) {
        var e = self.cache[r.id];
        if (!e) { self.cache[r.id] = { doc: r.doc, base: clone(r.doc), baseRev: r.rev, pending: 0, conflicts: [] }; report.pulled += 1; return; }
        if (e.pending || e.conflicts.length) return;
        if (r.rev !== e.baseRev) { e.doc = r.doc; e.base = clone(r.doc); e.baseRev = r.rev; report.pulled += 1; }
      });
      // planes de los que te han quitado (o eliminados del todo): fuera de la caché si no tienen cambios tuyos
      var visible = {}; cloud.listFor(this.userId).forEach(function (r) { visible[r.id] = 1; });
      Object.keys(this.cache).forEach(function (id) { var e = self.cache[id]; if (!visible[id] && e.baseRev > 0 && !e.pending) delete self.cache[id]; });
      this.status = 'idle'; this.lastError = report.errors[0] || null; this.lastSync = this.clock();
    } catch (err) {
      this.status = 'error'; this.lastError = err.message; report.error = err.message;
    }
    this.emit();
    report.state = this.syncState();
    return report;
  };
  Device.prototype.resolve = function (planId, conflictId, choice) {
    var e = this.cache[planId]; if (!e) return;
    var c = e.conflicts.filter(function (x) { return x.id === conflictId; })[0]; if (!c) return;
    resolveConflict(e.doc, c, choice, this.userId);
    e.conflicts = e.conflicts.filter(function (x) { return x !== c; });
    if (!e.conflicts.length) logEntry(e.doc, this.userId, 'ha resuelto un conflicto de edición', this.clock());
    e.pending += 1; this.emit();
  };
  Device.prototype.restore = function (planId, rev) {
    if (!this.online) return { error: 'Necesitas conexión para recuperar versiones' };
    var res = this.cloud.restore(this.userId, this.id, planId, rev);
    if (res.ok) { this.cache[planId] = { doc: res.doc, base: clone(res.doc), baseRev: res.rev, pending: 0, conflicts: [] }; this.emit(); }
    return res;
  };

  // ---------------------------------------------------------------- planificador por reglas (demo, no IA)
  var DEFAULT_DUR = { event: 90, custom: 60 };
  function km(a, b) {
    if (a.lat == null || b.lat == null) return null;
    var R = 6371, rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // Estimación sencilla: 1,3 × línea recta; a pie (4,8 km/h) hasta 2 km; si no, transporte/coche (25 km/h de media
  // en ciudad, 70 km/h entre ciudades) + 10 min de margen. En producción: API de rutas.
  function travel(a, b) {
    var d = km(a, b);
    if (d == null) return { km: null, min: 15, mode: 'unknown', label: '≈15 min (sin ubicación)' };
    d = d * 1.3;
    if (d < 0.15) return { km: d, min: 0, mode: 'same', label: 'En el mismo sitio' };
    if (d <= 2) { var w = Math.max(2, Math.round(d / 4.8 * 60)); return { km: d, min: w, mode: 'walk', label: '🚶 ' + w + ' min a pie' }; }
    var speed = d > 20 ? 70 : 25, t = Math.round(10 + d / speed * 60);
    return { km: d, min: t, mode: d > 20 ? 'car' : 'transit', label: (d > 20 ? '🚗 ' : '🚌 ') + t + ' min (' + (d < 10 ? d.toFixed(1) : Math.round(d)) + ' km)' };
  }
  function span(i) {
    var s = mins(i.start); if (s == null) return null;
    var e = mins(i.end); if (e == null || e <= s) e = s + (DEFAULT_DUR[i.kind] || 60);
    return { s: s, e: e };
  }
  function analyzeDay(items) {
    var list = sortItems(items), timed = list.filter(function (i) { return span(i); }), issues = [], legs = {};
    for (var k = 1; k < timed.length; k++) {
      var a = timed[k - 1], b = timed[k], A = span(a), B = span(b), tr = travel(a, b), gap = B.s - A.e;
      legs[b.id] = { from: a.id, travel: tr, gap: gap };
      if (B.s < A.e) issues.push({ type: 'overlap', a: a.id, b: b.id, need: A.e - B.s, msg: '«' + b.title + '» empieza antes de que acabe «' + a.title + '» (' + hhmm(A.e) + ')' });
      else if (gap < tr.min) issues.push({ type: 'travel', a: a.id, b: b.id, need: tr.min, have: gap, msg: 'No da tiempo a llegar a «' + b.title + '»: necesitas ' + tr.label.replace(/^\S+ /, '') + ' y tienes ' + gap + ' min' });
    }
    var busy = timed.reduce(function (s, i) { var x = span(i); return s + (x.e - x.s); }, 0);
    var trav = Object.keys(legs).reduce(function (s, k) { return s + legs[k].travel.min; }, 0);
    if (list.length >= 6 || busy + trav > 9 * 60) issues.push({ type: 'overload', msg: 'Día muy cargado: ' + list.length + ' actividades y ' + Math.round((busy + trav) / 60) + ' h entre actividades y desplazamientos', busy: busy + trav });
    return { items: list, legs: legs, issues: issues, busy: busy, travel: trav };
  }
  function freeSlot(dayItems, ignoreId, dur, after, from) {  // primer hueco libre (con desplazamiento) a partir de «after»
    var list = sortItems(dayItems.filter(function (i) { return i.id !== ignoreId && span(i); }));
    var t = after;
    for (var k = 0; k <= list.length; k++) {
      var nx = list[k], prev = list[k - 1];
      var tin = prev ? travel(prev, from).min : 0, start = Math.max(t, prev ? span(prev).e + tin : t);
      if (!nx) return start + dur <= 23 * 60 ? start : null;
      var tout = travel(from, nx).min;
      if (start + dur + tout <= span(nx).s && start >= after) return start;
      t = Math.max(t, span(nx).e);
    }
    return null;
  }
  // Propuestas: cada una es una lista de cambios que se puede aplicar (y deshacer) de una vez
  function suggest(plan, catalog, today) {
    var items = activeItems(plan).filter(function (i) { return i.status === 'ok'; }), byDay = {}, out = [], days;
    items.forEach(function (i) { (byDay[i.day] = byDay[i.day] || []).push(i); });
    days = Object.keys(byDay).sort();
    var catById = {}; (catalog || []).forEach(function (e) { catById[e.id] = e; });
    days.forEach(function (day) {
      var an = analyzeDay(byDay[day]);
      an.issues.forEach(function (is) {
        if (is.type === 'overload') {
          var flex = byDay[day].filter(function (i) { return i.flexible; })[0], lighter = days.filter(function (d) { return d !== day && byDay[d].length < byDay[day].length - 1; })[0];
          if (flex && lighter) out.push({ id: 'ov-' + flex.id, kind: 'overload', day: day, title: 'Aligera el ' + fmtDay(day),
            desc: 'Mueve «' + flex.title + '» al ' + fmtDay(lighter) + ', que va más tranquilo.', changes: [{ itemId: flex.id, set: { day: lighter } }] });
          return;
        }
        var a = plan.items[is.a], b = plan.items[is.b], mover = b.flexible ? b : a.flexible ? a : null;
        if (mover) {
          var dur = span(mover).e - span(mover).s, other = mover === b ? a : b;
          var at = freeSlot(byDay[day], mover.id, dur, mover === b ? span(a).e : 9 * 60, mover);
          if (at != null) at = Math.ceil(at / 5) * 5;
          if (at != null) out.push({ id: 'mv-' + mover.id, kind: is.type, day: day, title: 'Cambia la hora de «' + mover.title + '»',
            desc: is.msg + '. Propuesta: pasarla a las ' + hhmm(at) + ', con tiempo para ' + (other ? 'llegar' : 'moverte') + '.',
            changes: [{ itemId: mover.id, set: { start: hhmm(at), end: hhmm(at + dur) } }] });
          return;
        }
        // Las dos tienen hora fija: otra sesión del mismo evento o una alternativa parecida
        var ev = catById[b.eventId], fixed = false;
        (ev && ev.sessions || []).forEach(function (s) {
          if (fixed || (s.day === b.day && s.time === b.start)) return;
          var dayItems = (byDay[s.day] || []).filter(function (i) { return i.id !== b.id; }).concat([Object.assign({}, b, { day: s.day, start: s.time, end: hhmm(mins(s.time) + (ev.dur || 90)) })]);
          if (!analyzeDay(dayItems).issues.some(function (x) { return x.type !== 'overload' && (x.a === b.id || x.b === b.id); })) {
            fixed = true;
            out.push({ id: 'ss-' + b.id, kind: is.type, day: day, title: 'Ve a otra sesión de «' + b.title + '»',
              desc: is.msg + '. Hay otra sesión el ' + fmtDay(s.day) + ' a las ' + s.time + ' que encaja sin prisas.',
              changes: [{ itemId: b.id, set: { day: s.day, start: s.time, end: hhmm(mins(s.time) + (ev.dur || 90)) } }] });
          }
        });
        if (fixed) return;
        var alt = (catalog || []).filter(function (e) {
          return e.id !== b.eventId && e.cat === b.cat && e.day === day && !items.some(function (i) { return i.eventId === e.id; });
        }).map(function (e) {
          var cand = Object.assign({}, b, { id: '_alt', eventId: e.id, title: e.title, lat: e.lat, lon: e.lon, start: e.time, end: hhmm(mins(e.time) + (e.dur || 90)) });
          var test = byDay[day].filter(function (i) { return i.id !== b.id; }).concat([cand]);
          return { e: e, ok: !analyzeDay(test).issues.some(function (x) { return x.type !== 'overload' && (x.a === '_alt' || x.b === '_alt'); }) };
        }).filter(function (x) { return x.ok; })[0];
        if (alt) out.push({ id: 'alt-' + b.id, kind: is.type, day: day, title: 'Cambia «' + b.title + '» por «' + alt.e.title + '»',
          desc: is.msg + '. «' + alt.e.title + '» (' + alt.e.time + ', ' + alt.e.city + ') es del mismo tipo y encaja.',
          changes: [{ itemId: b.id, replaceWith: alt.e.id }] });
        else out.push({ id: 'warn-' + b.id, kind: is.type, day: day, title: 'Elige entre «' + a.title + '» y «' + b.title + '»', desc: is.msg + '. No hay otra sesión que encaje.', changes: [] });
      });
      // Orden recomendado: actividades flexibles sin hora que obligan a ir y volver
      var loose = byDay[day].filter(function (i) { return i.flexible && !span(i) && i.lat != null; });
      if (loose.length >= 3) {
        var cost = function (arr) { var c = 0; for (var k = 1; k < arr.length; k++) c += travel(arr[k - 1], arr[k]).min; return c; };
        var best = null;
        (function perm(rest, acc) {
          if (!rest.length) { var c = cost(acc); if (!best || c < best.c) best = { c: c, o: acc }; return; }
          rest.forEach(function (x, k) { perm(rest.slice(0, k).concat(rest.slice(k + 1)), acc.concat([x])); });
        })(loose.slice(0, 6), []);
        var now = cost(loose);
        if (best && now - best.c >= 10) {
          var t0 = 10 * 60;
          out.push({ id: 'ord-' + day, kind: 'order', day: day, title: 'Mejor orden para el ' + fmtDay(day),
            desc: 'Haciendo ' + best.o.map(function (i) { return '«' + i.title + '»'; }).join(' → ') + ' ahorras unos ' + (now - best.c) + ' min de desplazamientos.',
            changes: best.o.map(function (i, k) { return { itemId: i.id, set: { start: hhmm(t0 + k * 90), end: hhmm(t0 + k * 90 + 60) } }; }) });
        }
      }
    });
    return out;
  }
  // Recomendaciones para huecos libres (≥ 2 h 30 min entre 10:00 y 22:00) según ciudad del día, fechas y tipo de plan
  var KIND_CATS = { familia: ['infantil', 'naturaleza', 'fiestas'], pareja: ['musica', 'gastro', 'escena', 'expos'], amigos: ['musica', 'gastro', 'fiestas', 'deporte'], personal: [] };
  function recommend(plan, catalog) {
    var items = confirmedItems(plan), all = values(plan.items), out = [];
    var days = Object.keys(items.reduce(function (o, i) { o[i.day] = 1; return o; }, {})).sort();
    var prefer = KIND_CATS[plan.kind] || [];
    days.forEach(function (day) {
      var list = sortItems(items.filter(function (i) { return i.day === day && span(i); }));
      var city = (list[0] || {}).city, cursor = 10 * 60, gaps = [];
      list.forEach(function (i) { var s = span(i); if (s.s - cursor >= 150) gaps.push([cursor, s.s]); cursor = Math.max(cursor, s.e); });
      if (22 * 60 - cursor >= 150) gaps.push([cursor, 22 * 60]);
      gaps.forEach(function (g) {
        var cands = (catalog || []).filter(function (e) {
          var t = mins(e.time);
          return e.day === day && t != null && t >= g[0] + 30 && t + (e.dur || 90) <= g[1] - 15 && (!city || e.city === city) && !all.some(function (i) { return i.eventId === e.id; });
        }).sort(function (a, b) { return (prefer.indexOf(b.cat) >= 0) - (prefer.indexOf(a.cat) >= 0) || mins(a.time) - mins(b.time); });
        if (cands[0]) out.push({ day: day, from: hhmm(g[0]), to: hhmm(g[1]), event: cands[0],
          why: 'Tienes libre de ' + hhmm(g[0]) + ' a ' + hhmm(g[1]) + (city ? ' en ' + city : '') + (prefer.indexOf(cands[0].cat) >= 0 ? ' y encaja con un plan ' + plan.kind : '') });
      });
    });
    return out;
  }
  function applySuggestion(doc, sug, catalog, by) {
    var catById = {}; (catalog || []).forEach(function (e) { catById[e.id] = e; });
    sug.changes.forEach(function (c) {
      var it = doc.items[c.itemId]; if (!it) return;
      if (c.replaceWith) { var e = catById[c.replaceWith]; var n = itemFromEvent(e, e.day, by, 'ok'); n.id = it.id; doc.items[it.id] = n; return; }
      Object.keys(c.set).forEach(function (k) { it[k] = c.set[k]; });
    });
    return doc;
  }

  // ---------------------------------------------------------------- exportación
  function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, function (c) { return '\\' + c; }); }
  function itemTimes(i) {
    var d = i.day.replace(/-/g, ''), s = span(i);
    if (!s) return { allDay: true, start: d, end: addDays(i.day, 1).replace(/-/g, '') };
    var endDay = s.e >= 24 * 60 ? addDays(i.day, 1) : i.day;
    return { allDay: false, start: d + 'T' + hhmm(s.s).replace(':', '') + '00', end: endDay.replace(/-/g, '') + 'T' + hhmm(s.e % (24 * 60)).replace(':', '') + '00' };
  }
  function toICS(plan, stampIso) {
    var stamp = (stampIso || '20260101T000000Z');
    var ev = sortItems(confirmedItems(plan)).map(function (i) {
      var t = itemTimes(i);
      return ['BEGIN:VEVENT', 'UID:' + i.id + '@demo.planikaapp.com', 'DTSTAMP:' + stamp,
        t.allDay ? 'DTSTART;VALUE=DATE:' + t.start : 'DTSTART;TZID=Europe/Madrid:' + t.start,
        t.allDay ? 'DTEND;VALUE=DATE:' + t.end : 'DTEND;TZID=Europe/Madrid:' + t.end,
        'SUMMARY:' + icsEscape(i.title), 'LOCATION:' + icsEscape([i.place, i.city].filter(Boolean).join(', ')),
        'DESCRIPTION:' + icsEscape('«' + plan.name + '» · Planika (demo)' + (i.note ? '\n' + i.note : '')), 'END:VEVENT'].join('\r\n');
    });
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planika//Mi Plan demo//ES', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + icsEscape(plan.name)].concat(ev, ['END:VCALENDAR']).join('\r\n') + '\r\n';
  }
  function gcalLink(plan, i) {
    var t = itemTimes(i), enc = encodeURIComponent;
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc(i.title) + '&dates=' + t.start + '/' + t.end +
      '&location=' + enc([i.place, i.city].filter(Boolean).join(', ')) + '&details=' + enc('«' + plan.name + '» · Planika') + '&ctz=Europe/Madrid';
  }
  function itineraryText(plan, dayName) {
    var lines = [plan.emoji + ' ' + plan.name + ' (Planika)'], last = '';
    sortItems(confirmedItems(plan)).forEach(function (i) {
      if (i.day !== last) { lines.push('', dayName ? dayName(i.day) : i.day); last = i.day; }
      lines.push('· ' + (i.start ? i.start + (i.end ? '–' + i.end : '') : 'Todo el día') + ' ' + i.title + (i.place || i.city ? ' (' + (i.place || i.city) + ')' : ''));
    });
    return lines.join('\n');
  }
  var EXPORT_FORMAT = 'planika-mis-planes';
  function exportJSON(plans, at) { return JSON.stringify({ format: EXPORT_FORMAT, version: 2, exportedAt: at || null, plans: plans.map(clone) }, null, 2); }
  // Importar: valida, nunca sobrescribe (si el id ya existe, entra como copia) y te hace propietario
  function parseImport(text, userId, existingIds) {
    var data; try { data = JSON.parse(text); } catch (e) { return { error: 'El archivo no es JSON válido' }; }
    if (!data || data.format !== EXPORT_FORMAT || !Array.isArray(data.plans)) return { error: 'No es una copia de «Mis planes» de Planika' };
    var plans = [], skipped = 0;
    data.plans.slice(0, 50).forEach(function (p) {
      if (!p || typeof p.name !== 'string' || !p.items || typeof p.items !== 'object') { skipped++; return; }
      var q = newPlan({ name: p.name, emoji: p.emoji, kind: KINDS[p.kind] ? p.kind : 'personal', owner: userId });
      if (existingIds && existingIds[p.id]) q.name = (p.name + ' (importado)').slice(0, 60);
      values(p.items).slice(0, 80).forEach(function (i) {
        if (!i || !/^\d{4}-\d{2}-\d{2}$/.test(i.day || '') || typeof i.title !== 'string') return;
        var n = clone(i); n.id = uid('it'); n.by = userId; n.status = i.status === 'proposed' ? 'proposed' : 'ok';
        n.votes = {}; n.comments = {}; q.items[n.id] = n;
      });
      plans.push(q);
    });
    return { plans: plans, skipped: skipped };
  }

  return {
    uid: uid, clone: clone, fmtDay: fmtDay, eq: eq, stable: stable, mins: mins, hhmm: hhmm, addDays: addDays, isoDay: isoDay, values: values,
    ROLES: ROLES, KINDS: KINDS, can: can, roleOf: roleOf,
    newPlan: newPlan, itemFromEvent: itemFromEvent, customItem: customItem, activeItems: activeItems, confirmedItems: confirmedItems,
    sortItems: sortItems, planDays: planDays, planSummary: planSummary, logEntry: logEntry,
    merge3: merge3, resolveConflict: resolveConflict, diffForRole: diffForRole,
    MockCloud: MockCloud, Device: Device,
    km: km, travel: travel, span: span, analyzeDay: analyzeDay, suggest: suggest, recommend: recommend, applySuggestion: applySuggestion,
    toICS: toICS, gcalLink: gcalLink, itineraryText: itineraryText, exportJSON: exportJSON, parseImport: parseImport
  };
});
