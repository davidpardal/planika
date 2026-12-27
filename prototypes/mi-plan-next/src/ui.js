/* Planika · «Mi Plan» next — INTERFAZ DE LA SIMULACIÓN.
 * Una «app» por dispositivo simulado (se pueden ver dos a la vez en pantallas anchas) y un panel de simulación con
 * los dispositivos, el «servidor» y los 8 escenarios guiados. Sin red: todo pasa en memoria (PlanikaCore).
 */
(function () {
  'use strict';
  var C = window.PlanikaCore, D = window.PlanikaDemo;
  var U = D.USERS, CATS = D.CATS;
  var sim, apps = {}, visible = ['alex-phone'], active = 'alex-phone', autoSync = true, scen = null, panelOpen = false, pollT = null;
  var KIND_COLOR = { personal: 'var(--yellow)', pareja: 'var(--pink)', familia: 'var(--teal)', amigos: 'var(--lilac)' };
  var DEFAULT_USER = { 'alex-phone': 'alex', 'alex-new': 'alex', 'marta-phone': 'marta' };

  // ------------------------------------------------------------------ utilidades
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function user(id) { return U[id] || { id: id, name: id, color: '#ccc' }; }
  function uname(id, me) { return id === me ? 'Tú' : user(id).name; }
  function byLabel(it, me) {
    if (it.status === 'proposed') return it.by === me ? 'Tu propuesta' : 'Propuesta de ' + user(it.by).name;
    return it.by === me ? 'Añadida por ti' : 'Añadida por ' + user(it.by).name;
  }
  function avatar(id, size) {
    var u = user(id);
    return '<span class="av' + (size ? ' av-' + size : '') + '" style="background:' + u.color + '" title="' + esc(u.name) + '">' + esc(u.name.replace('Amama ', '').charAt(0)) + '</span>';
  }
  function avatars(ids, max) {
    max = max || 4;
    return '<span class="avs">' + ids.slice(0, max).map(function (i) { return avatar(i); }).join('') + (ids.length > max ? '<span class="av av-more">+' + (ids.length - max) + '</span>' : '') + '</span>';
  }
  function ago(t) {
    if (!t) return 'nunca';
    var s = Math.round((Date.now() - t) / 1000);
    if (s < 10) return 'ahora mismo'; if (s < 60) return 'hace ' + s + ' s';
    var m = Math.round(s / 60); if (m < 60) return 'hace ' + m + ' min';
    var h = Math.round(m / 60); if (h < 24) return 'hace ' + h + ' h';
    return 'hace ' + Math.round(h / 24) + ' d';
  }
  function dayLong(iso) {
    var d = new Date(iso + 'T12:00:00');
    var s = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function range(sum) {
    if (!sum.first) return 'Sin fechas';
    return sum.first === sum.last ? C.fmtDay(sum.first) : C.fmtDay(sum.first) + ' – ' + C.fmtDay(sum.last);
  }
  // En la demo publicada en claude.ai las descargas pasan por la capacidad «downloads» del visor; en local, Blob + <a download>
  var dlNs = null;
  try { if (window.claude && window.claude.use) window.claude.use('downloads').then(function (n) { dlNs = n; }, function () {}); } catch (e) { /* */ }
  function download(name, text, type) {
    if (dlNs) { dlNs.save({ filename: name, data: text }).catch(function () {}); return true; }
    try {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type }));
      a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
      return true;
    } catch (e) { return false; }
  }
  function copyText(t) { try { if (navigator.clipboard) return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return false; }); } catch (e) { /* */ } return Promise.resolve(false); }
  var SYNC = {
    synced: ['✓', 'Sincronizado', 'ok'], syncing: ['⟳', 'Sincronizando…', 'busy'], pending: ['●', 'Cambios pendientes', 'warn'],
    offline: ['⚡', 'Sin conexión', 'off'], 'offline-pending': ['⚡', 'Sin conexión', 'off'], error: ['⚠', 'Error de sincronización', 'err'],
    conflict: ['⚠', 'Conflicto entre dispositivos', 'err'], signedout: ['○', 'Sin sesión', 'off'], none: ['', '', '']
  };
  function syncChip(dev, small) {
    var st = dev.syncState(), s = SYNC[st], n = dev.pendingCount(), txt = s[1];
    if ((st === 'offline-pending' || st === 'pending') && n) txt += ' · ' + n + (n === 1 ? ' cambio' : ' cambios');
    if (st === 'conflict') txt = small ? 'Conflicto' : 'Conflicto: elige versión';
    return '<button type="button" class="sync sync-' + s[2] + (st === 'syncing' ? ' spin' : '') + '" data-act="sync-sheet"><i aria-hidden="true">' + s[0] + '</i><span>' + esc(txt) + '</span></button>';
  }
  function planDot(dev, id) {
    var st = dev.planState(id), s = SYNC[st === 'none' ? 'synced' : st];
    var lab = { synced: 'Sincronizado', pending: 'Pendiente de subir', 'offline-pending': 'Guardado solo en este móvil', error: 'No se pudo subir', conflict: 'Conflicto' }[st] || '';
    return '<span class="pdot pdot-' + s[2] + '" title="' + lab + '">' + s[0] + ' ' + lab + '</span>';
  }

  // ------------------------------------------------------------------ simulación global
  function boot() {
    sim = D.createSim();
    Object.keys(sim.devices).forEach(function (k) { sim.devices[k].on(function () { schedule(); }); });
    apps = {};
    $('stage').innerHTML = '';  // cada reinicio monta apps nuevas (las anteriores apuntaban a la simulación vieja)
    Object.keys(sim.devices).forEach(function (k) { apps[k] = new App(sim.devices[k]); });
    clearInterval(pollT);
    pollT = setInterval(function () {
      if (!autoSync) return;
      Object.keys(sim.devices).forEach(function (k) { var d = sim.devices[k]; if (d.online && d.userId && d.status !== 'syncing') d.sync(); });
    }, 5000);
    renderAll();
  }
  var raf = null;
  function schedule() { if (raf) return; raf = requestAnimationFrame(function () { raf = null; renderAll(); }); }
  // «Tiempo real» simulado: tras subir cambios, los demás dispositivos conectados los reciben
  var syncT = {};
  function autoPush(dev) {
    if (!dev.online || !dev.userId) return;  // lo tuyo se sube siempre que hay conexión; «automática» controla el resto
    clearTimeout(syncT[dev.id]);
    syncT[dev.id] = setTimeout(function () {
      dev.status = 'syncing'; dev.emit();
      setTimeout(function () {
        var r = dev.sync();
        if (r && r.conflicts) apps[dev.id].toast('⚠ Conflicto: el plan cambió en otro dispositivo. Elige qué versión vale.');
        if (autoSync) setTimeout(function () {
          Object.keys(sim.devices).forEach(function (k) { var o = sim.devices[k]; if (o !== dev && o.online && o.userId) o.sync(); });
        }, 350);
      }, 650);
    }, 250);
  }

  // ------------------------------------------------------------------ app de un dispositivo
  function App(dev) {
    this.dev = dev; this.screen = 'plans'; this.planId = null; this.tab = 'itinerary'; this.filter = 'upcoming'; this.dayFilter = '';
    this.sheet = null; this.toastMsg = ''; this.toastT = null; this.reorder = false; this.exploreQ = ''; this.exploreCat = ''; this.publicToken = null; this.undo = null;
  }
  App.prototype.toast = function (m) { var self = this; this.toastMsg = m; clearTimeout(this.toastT); this.toastT = setTimeout(function () { self.toastMsg = ''; schedule(); }, 3200); schedule(); };
  App.prototype.mutate = function (planId, action, fn, text) {
    try { var r = this.dev.edit(planId, action, fn, text); autoPush(this.dev); return r; }
    catch (e) { this.toast('🔒 ' + e.message); return null; }
  };
  App.prototype.plan = function () { return this.planId ? this.dev.get(this.planId) : null; };
  App.prototype.role = function () { return this.dev.role(this.planId); };
  App.prototype.open = function (sheet) { this.sheet = sheet; schedule(); };

  App.prototype.html = function () {
    var dev = this.dev, body;
    if (this.screen === 'public') body = this.vPublic();
    else if (!dev.userId) body = this.vSignedOut();
    else if (this.screen === 'plan' && this.plan()) body = this.vPlan();
    else if (this.screen === 'explore') body = this.vExplore();
    else if (this.screen === 'activity') body = this.vActivity();
    else if (this.screen === 'account') body = this.vAccount();
    else { this.screen = 'plans'; body = this.vPlans(); }
    var nav = dev.userId && this.screen !== 'public' ? this.vNav() : '';
    return '<div class="statusbar"><span>9:41</span><span class="sb-dev">' + esc(dev.icon + ' ' + dev.name) + '</span><span>' + (dev.online ? '📶 🔋' : '✈︎ 🔋') + '</span></div>' +
      '<div class="screen" data-screen="' + this.screen + '">' + body + '</div>' + nav +
      (this.sheet ? '<div class="scrim" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(this.sheet.title || 'Panel') + '">' +
        '<div class="grab" aria-hidden="true"></div><button type="button" class="sheet-x" data-act="close-sheet" aria-label="Cerrar">✕</button>' + this.vSheet() + '</div>' : '') +
      (this.toastMsg ? '<div class="toast" role="status">' + esc(this.toastMsg) + (this.undo ? ' <button type="button" data-act="undo">Deshacer</button>' : '') + '</div>' : '');
  };
  App.prototype.vNav = function () {
    var s = this.screen === 'plan' ? 'plans' : this.screen, pend = this.dev.plans().reduce(function (n, p) { return n + C.values(p.items).filter(function (i) { return i.status === 'proposed'; }).length; }, 0);
    var b = function (id, ico, lab, badge) { return '<button type="button" class="nav-b' + (s === id ? ' on' : '') + '" data-act="go" data-to="' + id + '"' + (s === id ? ' aria-current="page"' : '') + '><i aria-hidden="true">' + ico + '</i><span>' + lab + '</span>' + (badge ? '<b class="nav-badge">' + badge + '</b>' : '') + '</button>'; };
    return '<nav class="nav" aria-label="Navegación">' + b('explore', '🔎', 'Explorar') + b('plans', '🗓', 'Mis planes') +
      '<button type="button" class="nav-add" data-act="quick-add" aria-label="Añadir rápido">＋</button>' +
      b('activity', '🔔', 'Actividad', pend) + b('account', '👤', 'Cuenta', this.dev.conflictCount() || (this.dev.syncState() === 'error' ? '!' : '')) + '</nav>';
  };
  App.prototype.header = function (title, left, right) {
    return '<header class="ahead">' + (left || '<span class="logo-mini" aria-hidden="true"><i></i><i></i><i></i></span>') + '<h2>' + title + '</h2>' + (right || syncChip(this.dev, true)) + '</header>';
  };
  App.prototype.conflictBanner = function () {
    var n = this.dev.conflictCount(); if (!n) return '';
    var id = Object.keys(this.dev.cache).filter(function (k) { return this.dev.cache[k].conflicts.length; }, this)[0];
    return '<div class="banner banner-err"><b>⚠ ' + n + (n === 1 ? ' cambio choca' : ' cambios chocan') + ' con otro dispositivo</b><span>No se ha descartado nada. Elige qué versión vale.</span><button type="button" class="btn sm primary" data-act="conflicts" data-plan="' + id + '">Resolver</button></div>';
  };
  App.prototype.errorBanner = function () {
    var st = this.dev.syncState();
    if (st === 'error') return '<div class="banner banner-err"><b>⚠ No se ha podido sincronizar</b><span>' + esc(this.dev.lastError || '') + '. Tus cambios siguen guardados en este móvil.</span><button type="button" class="btn sm" data-act="sync-now">Reintentar</button></div>';
    if (st === 'offline-pending') return '<div class="banner banner-off"><b>⚡ Sin conexión</b><span>' + this.dev.pendingCount() + ' cambios guardados en este móvil. Se subirán solos al volver la conexión.</span></div>';
    return '';
  };

  // ---------- sin sesión
  App.prototype.vSignedOut = function () {
    var who = user(DEFAULT_USER[this.dev.id]);
    return '<div class="welcome"><div class="logo-big" aria-hidden="true"><i></i><i></i><i></i></div><h2 class="sticker">Tus planes, en todos tus dispositivos</h2>' +
      '<p>Entra para guardar tus planes en la nube, recuperarlos si cambias de móvil y compartirlos con quien quieras.</p>' +
      '<button type="button" class="btn primary block" data-act="signin">Continuar con Google <small>(simulado · ' + esc(who.name) + ')</small></button>' +
      '<button type="button" class="btn block" data-act="signin">✉️ Recibir un enlace por correo <small>(simulado)</small></button>' +
      '<p class="fine">Demo: no se conecta a Google ni envía correos. En el producto real: Supabase Auth (Google, Apple y enlace mágico).</p></div>';
  };

  // ---------- mis planes
  App.prototype.vPlans = function () {
    var dev = this.dev, today = sim.today, self = this;
    var all = dev.plans(), list;
    var counts = { upcoming: 0, past: 0, archived: 0 };
    var cls = function (p) { var s = C.planSummary(p, today); return p.archived ? 'archived' : s.past ? 'past' : 'upcoming'; };
    all.forEach(function (p) { counts[cls(p)]++; });
    list = all.filter(function (p) { return cls(p) === self.filter; }).sort(function (a, b) {
      var x = C.planSummary(a, today).first || '9', y = C.planSummary(b, today).first || '9';
      return self.filter === 'past' ? (x < y ? 1 : -1) : (x < y ? -1 : x > y ? 1 : 0);
    });
    var seg = function (id, lab) { return '<button type="button" class="seg' + (self.filter === id ? ' on' : '') + '" data-act="filter" data-v="' + id + '">' + lab + ' <small>' + counts[id] + '</small></button>'; };
    var h = this.header('Mis planes') + this.conflictBanner() + this.errorBanner() +
      '<div class="segs" role="group" aria-label="Filtrar planes">' + seg('upcoming', 'Próximos') + seg('past', 'Pasados') + seg('archived', 'Archivados') + '</div>';
    if (!list.length) {
      h += '<div class="empty"><div class="empty-ico" aria-hidden="true">' + (this.filter === 'upcoming' ? '🗺️' : this.filter === 'past' ? '📸' : '🗄️') + '</div><b>' +
        (this.filter === 'upcoming' ? 'Aún no tienes planes' : this.filter === 'past' ? 'Aquí verás tus planes pasados' : 'Nada archivado') + '</b><span>' +
        (this.filter === 'upcoming' ? 'Crea uno o pulsa «＋ Mi plan» en cualquier evento de Explorar.' : this.filter === 'past' ? 'Se quedan como recuerdo; nunca se borran solos.' : 'Archiva los planes que no quieras ver, sin borrarlos.') + '</span>' +
        (this.filter === 'upcoming' ? '<button type="button" class="btn primary" data-act="new-plan">＋ Nuevo plan</button>' : '') + '</div>';
    } else {
      h += '<div class="cards">' + list.map(function (p, k) { return self.planCard(p, k); }).join('') + '</div>' +
        (this.filter === 'upcoming' ? '<button type="button" class="btn primary block" data-act="new-plan">＋ Nuevo plan</button>' : '');
    }
    return h;
  };
  App.prototype.planCard = function (p, k) {
    var s = C.planSummary(p, sim.today), role = C.roleOf(p, this.dev.userId), nx = s.next;
    return '<article class="pcard" style="--k:' + KIND_COLOR[p.kind] + '">' +
      '<button type="button" class="pcard-main" data-act="open-plan" data-plan="' + p.id + '">' +
        '<span class="pemoji" aria-hidden="true">' + esc(p.emoji) + '</span>' +
        '<span class="pbody"><b class="pname">' + esc(p.name) + '</b>' +
        '<span class="pmeta">📅 ' + esc(range(s)) + ' · ' + s.count + (s.count === 1 ? ' actividad' : ' actividades') + '</span>' +
        (nx && !s.past ? '<span class="pnext">Próxima: <b>' + esc(C.fmtDay(nx.day) + (nx.start ? ' ' + nx.start : '')) + '</b> · ' + esc(nx.title) + '</span>' : '') +
        '<span class="prow">' + avatars(Object.keys(p.members)) + '<span class="pkind">' + esc(C.KINDS[p.kind]) + '</span>' +
        (role !== 'owner' ? '<span class="tag">' + esc(C.ROLES[role].label) + '</span>' : '') +
        (s.proposals ? '<span class="tag tag-hot">' + s.proposals + (s.proposals === 1 ? ' propuesta' : ' propuestas') + '</span>' : '') + '</span>' +
        planDot(this.dev, p.id) + '</span></button>' +
      '<button type="button" class="pmenu" data-act="plan-menu" data-plan="' + p.id + '" aria-label="Opciones de ' + esc(p.name) + '">⋯</button></article>';
  };

  // ---------- un plan
  App.prototype.vPlan = function () {
    var p = this.plan(), role = this.role(), self = this, tab = this.tab;
    var props = C.values(p.items).filter(function (i) { return i.status === 'proposed'; }).length;
    var e = this.dev.entry(p.id), st = this.dev.planState(p.id);
    var line = st === 'synced' ? '✓ Guardado en la nube · ' + Object.keys(p.members).length + (Object.keys(p.members).length === 1 ? ' persona' : ' personas')
      : st === 'offline-pending' ? '⚡ Sin conexión: guardado en este móvil (' + e.pending + ' pendientes)'
      : st === 'conflict' ? '⚠ Conflicto con otro dispositivo' : st === 'error' ? '⚠ No se pudo subir: se reintentará' : '● Subiendo cambios…';
    var t = function (id, lab, n) { return '<button type="button" role="tab" class="tab' + (tab === id ? ' on' : '') + '" aria-selected="' + (tab === id) + '" data-act="tab" data-v="' + id + '">' + lab + (n ? ' <b class="nav-badge">' + n + '</b>' : '') + '</button>'; };
    var h = '<header class="ahead">' + '<button type="button" class="back" data-act="go" data-to="plans" aria-label="Volver a Mis planes">‹</button>' +
      '<h2 class="ptitle"><span aria-hidden="true">' + esc(p.emoji) + '</span> ' + esc(p.name) + '</h2>' +
      '<button type="button" class="iconb" data-act="plan-menu" data-plan="' + p.id + '" aria-label="Opciones del plan">⋯</button></header>' +
      '<div class="psub"><button type="button" class="linkish" data-act="tab" data-v="people">' + avatars(Object.keys(p.members), 5) + '</button>' +
      '<span class="pline pl-' + st + '">' + line + '</span>' +
      (C.can(role, 'share') ? '<button type="button" class="btn sm" data-act="share">↗ Compartir</button>' : '<span class="tag">' + esc(C.ROLES[role].label) + '</span>') + '</div>' +
      (role === 'viewer' ? '<div class="banner banner-info">👀 Tienes acceso de solo lectura.</div>' : role === 'participant' ? '<div class="banner banner-info">💡 Como participante, lo que añadas llega como <b>propuesta</b>: votad y quien organiza decide.</div>' : '') +
      this.conflictBanner() + '<div class="tabs" role="tablist">' + t('itinerary', 'Itinerario') + t('calendar', 'Calendario') + t('proposals', 'Propuestas', props) + t('people', 'Personas') + '</div>';
    h += tab === 'calendar' ? this.vCalendar(p) : tab === 'proposals' ? this.vProposals(p) : tab === 'people' ? this.vPeople(p) : this.vItinerary(p);
    if (C.can(role, 'propose') && (tab === 'itinerary' || tab === 'calendar')) h += '<button type="button" class="fab" data-act="add" aria-label="Añadir actividad">＋ Añadir</button>';
    return h;
  };
  App.prototype.insightsBar = function (p) {
    var issues = 0, sugs = C.suggest(p, sim.catalog), recs = C.recommend(p, sim.catalog);
    C.planDays(p).forEach(function (d) { issues += C.analyzeDay(C.confirmedItems(p).filter(function (i) { return i.day === d; })).issues.length; });
    if (!issues && !recs.length) return '<div class="ai ai-ok">🧠 <span><b>Itinerario sin choques.</b> Horarios y desplazamientos encajan.</span><em>demo</em></div>';
    return '<button type="button" class="ai' + (issues ? ' ai-warn' : '') + '" data-act="insights">🧠 <span><b>' + (issues ? issues + (issues === 1 ? ' aviso' : ' avisos') + ' en tu itinerario' : 'Ideas para tus huecos libres') + '</b>' +
      (sugs.length ? sugs.length + (sugs.length === 1 ? ' propuesta de mejora' : ' propuestas de mejora') : recs.length + (recs.length === 1 ? ' sugerencia' : ' sugerencias')) + ' · Ver</span><em>demo</em></button>';
  };
  App.prototype.vItinerary = function (p) {
    var role = this.role(), self = this, ro = !C.can(role, 'edit');
    var items = C.sortItems(C.confirmedItems(p)), days = C.planDays(p).filter(function (d) { return items.some(function (i) { return i.day === d; }); });
    var rejected = C.values(p.items).filter(function (i) { return i.status === 'rejected'; });
    if (!items.length) return this.insightsBar(p) + '<div class="empty"><div class="empty-ico" aria-hidden="true">🧭</div><b>Tu plan está vacío</b><span>Añade eventos de Planika o actividades propias (comer, quedar, el tren…). Todo se ordena por día y hora.</span>' +
      (C.can(role, 'propose') ? '<button type="button" class="btn primary" data-act="add">＋ Añadir la primera</button>' : '') + '</div>';
    var chips = '<div class="daychips" role="group" aria-label="Días"><button type="button" class="chip' + (!this.dayFilter ? ' on' : '') + '" data-act="day" data-v="">Todos</button>' +
      days.map(function (d) { return '<button type="button" class="chip' + (self.dayFilter === d ? ' on' : '') + '" data-act="day" data-v="' + d + '">' + esc(C.fmtDay(d)) + '</button>'; }).join('') +
      (ro ? '' : '<button type="button" class="chip chip-tool' + (this.reorder ? ' on' : '') + '" data-act="reorder" aria-pressed="' + this.reorder + '">↕ Reordenar</button>') + '</div>';
    var h = this.insightsBar(p) + chips;
    if (this.reorder) h += '<p class="hint">Con ↑ ↓ intercambias la hora de una actividad con la de al lado.</p>';
    days.filter(function (d) { return !self.dayFilter || d === self.dayFilter; }).forEach(function (d) {
      var di = items.filter(function (i) { return i.day === d; }), an = C.analyzeDay(di), over = an.issues.filter(function (x) { return x.type === 'overload'; })[0];
      h += '<section class="day"><h3 class="dayh">' + esc(dayLong(d)) + '<small>' + di.length + (di.length === 1 ? ' actividad' : ' actividades') + (an.travel ? ' · ' + an.travel + ' min de desplazamientos' : '') + '</small></h3>' +
        (over ? '<div class="warn warn-load">🥵 ' + esc(over.msg) + '</div>' : '');
      an.items.forEach(function (it, k) {
        var leg = an.legs[it.id], iss = an.issues.filter(function (x) { return x.b === it.id; })[0];
        if (leg && !iss) h += '<div class="leg">' + esc(leg.travel.label) + (leg.gap > leg.travel.min + 60 ? ' · ' + Math.round((leg.gap - leg.travel.min) / 60 * 10) / 10 + ' h libres' : '') + '</div>';
        if (iss) h += '<div class="warn">⚠ ' + esc(iss.msg) + '</div>';
        h += self.itemCard(p, it, k, an.items);
      });
      h += '</section>';
    });
    if (rejected.length) h += '<details class="rejected"><summary>Descartadas (' + rejected.length + ')</summary>' + rejected.map(function (i) { return self.itemCard(p, i, 0, []); }).join('') + '</details>';
    return h;
  };
  App.prototype.itemCard = function (p, it, k, dayList) {
    var me = this.dev.userId, cm = Object.keys(it.comments).length, up = C.values(it.votes).filter(function (v) { return v > 0; }).length;
    var reorder = this.reorder && it.status === 'ok' && it.start;
    var idx = dayList.indexOf(it), prevOk = reorder && dayList[idx - 1] && dayList[idx - 1].start, nextOk = reorder && dayList[idx + 1] && dayList[idx + 1].start;
    return '<div class="item' + (it.kind === 'custom' ? ' item-own' : ' pop' + (k % 4)) + (it.status !== 'ok' ? ' item-' + it.status : '') + '">' +
      '<button type="button" class="item-main" data-act="item" data-item="' + it.id + '">' +
        '<span class="tm">' + (it.start ? esc(it.start) + (it.end ? '<small>' + esc(it.end) + '</small>' : '') : '<small>Todo el día</small>') + '</span>' +
        '<span class="ib"><b>' + (CATS[it.cat] ? '<span aria-hidden="true">' + CATS[it.cat] + '</span> ' : '') + esc(it.title) + '</b>' +
        '<span class="ip">' + esc([it.place, it.city].filter(Boolean).join(' · ')) + (it.price ? ' · ' + esc(it.price) : '') + '</span>' +
        (it.note ? '<span class="inote">📝 ' + esc(it.note) + '</span>' : '') +
        '<span class="iby">' + avatar(it.by, 'xs') + (it.kind === 'custom' ? 'Propia · ' : '') + esc(byLabel(it, me)) +
        (up ? ' · 👍 ' + up : '') + (cm ? ' · 💬 ' + cm : '') + (it.flexible && it.kind === 'custom' ? ' · hora flexible' : '') + '</span></span></button>' +
      (reorder ? '<span class="ord"><button type="button" data-act="swap" data-item="' + it.id + '" data-dir="-1" aria-label="Subir" ' + (prevOk ? '' : 'disabled') + '>↑</button><button type="button" data-act="swap" data-item="' + it.id + '" data-dir="1" aria-label="Bajar" ' + (nextOk ? '' : 'disabled') + '>↓</button></span>' : '') + '</div>';
  };
  App.prototype.vCalendar = function (p) {
    var items = C.sortItems(C.activeItems(p)), days = C.planDays(p);
    if (!days.length) return '<div class="empty"><div class="empty-ico" aria-hidden="true">📆</div><b>Sin días todavía</b><span>Cuando añadas actividades verás aquí cada día por horas.</span></div>';
    var first = days[0], last = days[days.length - 1], all = [], d = first;
    while (d <= last && all.length < 7) { all.push(d); d = C.addDays(d, 1); }
    var H0 = 9, H1 = 24, PX = 34, self = this;
    var h = '<p class="hint">Cada columna es un día; las propuestas salen con borde discontinuo. Toca una actividad para editarla.</p><div class="cal"><div class="cal-hours">' +
      Array.apply(null, Array(H1 - H0)).map(function (_, k) { return '<span style="top:' + (k * PX + 30) + 'px">' + (H0 + k) + ':00</span>'; }).join('') + '</div><div class="cal-cols">';
    all.forEach(function (day) {
      var di = items.filter(function (i) { return i.day === day; }), an = C.analyzeDay(di.filter(function (i) { return i.status === 'ok'; }));
      var bad = {}; an.issues.forEach(function (x) { if (x.b) bad[x.b] = 1; if (x.a) bad[x.a] = 1; });
      h += '<div class="cal-col"><div class="cal-dh">' + esc(C.fmtDay(day)) + '</div><div class="cal-body" style="height:' + ((H1 - H0) * PX) + 'px">';
      var allday = di.filter(function (i) { return !C.span(i); });
      allday.forEach(function (i, k) { h += '<button type="button" class="cal-ev cal-allday" style="top:' + (k * 20) + 'px" data-act="item" data-item="' + i.id + '">' + esc(i.title) + '</button>'; });
      di.filter(function (i) { return C.span(i); }).forEach(function (i, k) {
        var s = C.span(i), top = Math.max(0, (s.s / 60 - H0) * PX), ht = Math.max(18, (s.e - s.s) / 60 * PX - 2);
        h += '<button type="button" class="cal-ev' + (i.kind === 'custom' ? ' own' : ' pop' + (k % 4)) + (i.status === 'proposed' ? ' prop' : '') + (bad[i.id] ? ' bad' : '') + '" style="top:' + top + 'px;height:' + ht + 'px" data-act="item" data-item="' + i.id + '"><b>' + esc(i.start) + '</b> ' + esc(i.title) + '</button>';
      });
      h += '</div></div>';
    });
    return h + '</div></div>';
  };
  App.prototype.vProposals = function (p) {
    var role = this.role(), me = this.dev.userId, self = this;
    var props = C.values(p.items).filter(function (i) { return i.status === 'proposed'; });
    var h = '<p class="hint">' + (C.can(role, 'decide') ? 'Las propuestas no entran en el itinerario hasta que las aceptas. Votad y decidid juntos.' : 'Propón actividades; quien organiza las acepta o descarta. Puedes votar y comentar.') + '</p>';
    if (!props.length) return h + '<div class="empty"><div class="empty-ico" aria-hidden="true">🗳️</div><b>No hay propuestas pendientes</b><span>Cuando alguien proponga algo, aparecerá aquí para votarlo.</span>' + (C.can(role, 'propose') ? '<button type="button" class="btn" data-act="add">＋ Proponer algo</button>' : '') + '</div>';
    props.forEach(function (it) {
      var up = Object.keys(it.votes).filter(function (k) { return it.votes[k] > 0; }), dn = Object.keys(it.votes).filter(function (k) { return it.votes[k] < 0; }), mine = it.votes[me] || 0;
      var cms = C.values(it.comments).sort(function (a, b) { return a.at - b.at; });
      h += '<article class="prop"><button type="button" class="prop-h" data-act="item" data-item="' + it.id + '"><b>' + esc(it.title) + '</b><span>' + esc(C.fmtDay(it.day) + (it.start ? ' · ' + it.start : '') + (it.city ? ' · ' + it.city : '')) + '</span>' +
        '<span class="iby">' + avatar(it.by, 'xs') + esc(byLabel(it, me)) + '</span></button>' +
        (cms.length ? '<div class="cms">' + cms.slice(-2).map(function (c) { return '<p>' + avatar(c.by, 'xs') + '<b>' + esc(uname(c.by, me)) + ':</b> ' + esc(c.text) + '</p>'; }).join('') + '</div>' : '') +
        '<div class="prop-a">' + (C.can(role, 'vote') ? '<button type="button" class="vote' + (mine > 0 ? ' on' : '') + '" data-act="vote" data-item="' + it.id + '" data-v="1" aria-pressed="' + (mine > 0) + '">👍 ' + up.length + '</button>' +
          '<button type="button" class="vote' + (mine < 0 ? ' on' : '') + '" data-act="vote" data-item="' + it.id + '" data-v="-1" aria-pressed="' + (mine < 0) + '">👎 ' + dn.length + '</button>' : '') +
        (C.can(role, 'decide') ? '<button type="button" class="btn sm ok" data-act="decide" data-item="' + it.id + '" data-v="ok">✓ Aceptar</button><button type="button" class="btn sm" data-act="decide" data-item="' + it.id + '" data-v="rejected">Descartar</button>' : '') +
        '</div></article>';
    });
    return h;
  };
  App.prototype.vPeople = function (p) {
    var role = this.role(), me = this.dev.userId, self = this;
    var logs = C.values(p.log).sort(function (a, b) { return b.at - a.at; }).slice(0, 8);
    var h = '<ul class="people">' + Object.keys(p.members).map(function (u) {
      var r = p.members[u];
      return '<li>' + avatar(u, 'md') + '<span><b>' + esc(uname(u, me)) + '</b><small>' + esc(C.ROLES[r].label) + '</small></span>' +
        (C.can(role, 'manage') && r !== 'owner' ? '<select data-act="role" data-user="' + u + '" aria-label="Rol de ' + esc(user(u).name) + '">' +
          ['editor', 'participant', 'viewer'].map(function (x) { return '<option value="' + x + '"' + (x === r ? ' selected' : '') + '>' + C.ROLES[x].label + '</option>'; }).join('') +
          '</select><button type="button" class="iconb" data-act="remove-member" data-user="' + u + '" aria-label="Quitar a ' + esc(user(u).name) + '">✕</button>' : '') + '</li>';
    }).join('') + '</ul>';
    if (C.can(role, 'share')) h += '<button type="button" class="btn primary block" data-act="share">＋ Invitar personas</button>';
    h += '<details class="roles"><summary>¿Qué puede hacer cada rol?</summary><table><tr><th></th><th>Ver</th><th>Proponer, votar</th><th>Editar</th><th>Permisos</th></tr>' +
      ['owner', 'editor', 'participant', 'viewer'].map(function (r) { return '<tr><th>' + C.ROLES[r].label + '</th><td>✓</td><td>' + (C.can(r, 'propose') ? '✓' : '—') + '</td><td>' + (C.can(r, 'edit') ? '✓' : '—') + '</td><td>' + (C.can(r, 'manage') ? '✓' : '—') + '</td></tr>'; }).join('') + '</table></details>';
    h += '<h3 class="subh">Cambios recientes</h3><ul class="feed">' + logs.map(function (l) { return '<li>' + avatar(l.by, 'xs') + '<span><b>' + esc(uname(l.by, me)) + '</b> ' + esc(l.text) + '<small>' + ago(l.at) + '</small></span></li>'; }).join('') + '</ul>';
    return h;
  };

  // ---------- explorar, actividad, cuenta, vista pública
  App.prototype.vExplore = function () {
    var self = this, q = this.exploreQ.toLowerCase(), cat = this.exploreCat, plans = this.dev.plans();
    var list = sim.catalog.filter(function (e) { return (!cat || e.cat === cat) && (!q || (e.title + ' ' + e.city + ' ' + e.venue).toLowerCase().indexOf(q) >= 0); })
      .sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : a.time < b.time ? -1 : 1; });
    var cats = Object.keys(CATS).filter(function (c) { return c !== 'propia' && sim.catalog.some(function (e) { return e.cat === c; }); });
    return this.header('Explorar') + '<form class="search" data-form="explore" role="search"><input type="search" name="q" value="' + esc(this.exploreQ) + '" placeholder="Buscar planes, salas, ciudades…" aria-label="Buscar"></form>' +
      '<div class="daychips"><button type="button" class="chip' + (!cat ? ' on' : '') + '" data-act="ecat" data-v="">Todo</button>' + cats.map(function (c) { return '<button type="button" class="chip' + (cat === c ? ' on' : '') + '" data-act="ecat" data-v="' + c + '">' + CATS[c] + ' ' + c + '</button>'; }).join('') + '</div>' +
      '<p class="hint">Eventos ficticios de la demo para el próximo fin de semana.</p>' +
      list.map(function (e, k) {
        var inP = plans.filter(function (p) { return C.values(p.items).some(function (i) { return i.eventId === e.id && i.status !== 'rejected'; }); });
        return '<article class="ev pop' + (k % 4) + '"><div><span class="badge">' + CATS[e.cat] + ' ' + esc(e.cat) + '</span><b>' + esc(e.title) + '</b><span>📅 ' + esc(C.fmtDay(e.day) + ' · ' + e.time) + '</span><span>📍 ' + esc(e.venue + ' · ' + e.city) + ' · ' + esc(e.price) + '</span>' +
          (e.sessions.length > 1 ? '<span class="fine">' + e.sessions.length + ' sesiones</span>' : '') + '</div>' +
          '<button type="button" class="btn sm' + (inP.length ? ' on' : '') + '" data-act="add-ev" data-ev="' + e.id + '">' + (inP.length ? '✓ En ' + (inP.length === 1 ? 'tu plan' : inP.length + ' planes') : '＋ Mi plan') + '</button></article>';
      }).join('');
  };
  App.prototype.vActivity = function () {
    var me = this.dev.userId, rows = [];
    this.dev.plans().forEach(function (p) { C.values(p.log).forEach(function (l) { rows.push({ l: l, p: p }); }); });
    rows.sort(function (a, b) { return b.l.at - a.l.at; });
    var props = [];
    this.dev.plans().forEach(function (p) { C.values(p.items).forEach(function (i) { if (i.status === 'proposed') props.push({ i: i, p: p }); }); });
    return this.header('Actividad') +
      (props.length ? '<h3 class="subh">Esperando tu voto o decisión</h3>' + props.map(function (x) { return '<button type="button" class="feed-row hot" data-act="open-plan" data-plan="' + x.p.id + '" data-tab="proposals">' + avatar(x.i.by, 'xs') + '<span><b>' + esc(uname(x.i.by, me)) + '</b> ' + (x.i.by === me ? 'propones' : 'propone') + ' «' + esc(x.i.title) + '»<small>' + esc(x.p.emoji + ' ' + x.p.name) + '</small></span></button>'; }).join('') : '') +
      '<h3 class="subh">Cambios recientes</h3>' + (rows.length ? rows.slice(0, 25).map(function (r) {
        return '<button type="button" class="feed-row" data-act="open-plan" data-plan="' + r.p.id + '">' + avatar(r.l.by, 'xs') + '<span><b>' + esc(uname(r.l.by, me)) + '</b> ' + esc(r.l.text) + '<small>' + esc(r.p.emoji + ' ' + r.p.name) + ' · ' + ago(r.l.at) + '</small></span></button>';
      }).join('') : '<div class="empty"><b>Sin actividad todavía</b></div>');
  };
  App.prototype.vAccount = function () {
    var dev = this.dev, u = user(dev.userId), st = dev.syncState(), mine = Object.keys(sim.devices).map(function (k) { return sim.devices[k]; }).filter(function (d) { return d.userId === dev.userId; });
    var trash = dev.plans({ deleted: true });
    return this.header('Cuenta') + this.conflictBanner() +
      '<div class="acct">' + avatar(dev.userId, 'lg') + '<span><b>' + esc(u.name) + '</b><small>' + esc(u.id) + '@ejemplo.com · cuenta simulada</small></span></div>' +
      '<section class="box"><h3>☁️ Sincronización</h3><p class="big-state">' + syncChip(dev) + '</p><dl><dt>Última sincronización</dt><dd>' + ago(dev.lastSync) + '</dd><dt>Cambios pendientes</dt><dd>' + dev.pendingCount() + '</dd><dt>Planes en este dispositivo</dt><dd>' + dev.plans().length + '</dd></dl>' +
        '<button type="button" class="btn block" data-act="sync-now"' + (dev.online ? '' : ' disabled') + '>⟳ Sincronizar ahora</button></section>' +
      '<section class="box"><h3>📱 Tus dispositivos</h3><ul class="devs">' + mine.map(function (d) { return '<li>' + esc(d.icon + ' ' + d.name) + (d === dev ? ' <span class="tag">Este</span>' : '') + '<small>' + esc(SYNC[d.syncState()][1]) + '</small></li>'; }).join('') + '</ul><p class="fine">Entra con la misma cuenta en otro móvil o navegador y tendrás los mismos planes.</p></section>' +
      '<section class="box"><h3>💾 Copia de seguridad</h3><p class="fine">Descarga todos tus planes en un archivo y recupéralos donde quieras. Al importar nunca se sobrescribe nada: entran como planes nuevos.</p>' +
        '<div class="row2"><button type="button" class="btn" data-act="export-all">⬇ Exportar (.json)</button><label class="btn">⬆ Importar<input type="file" accept="application/json,.json" data-act="import" hidden></label></div></section>' +
      '<section class="box"><h3>🗑 Papelera <small>(30 días)</small></h3>' + (trash.length ? trash.map(function (p) {
        return '<div class="trash"><span>' + esc(p.emoji + ' ' + p.name) + '<small>' + Object.keys(p.items).length + ' actividades</small></span><button type="button" class="btn sm" data-act="untrash" data-plan="' + p.id + '">Recuperar</button><button type="button" class="btn sm" data-act="versions" data-plan="' + p.id + '">Versiones</button></div>';
      }).join('') : '<p class="fine">Vacía. Lo que elimines se queda aquí 30 días.</p>') + '</section>' +
      '<section class="box box-danger"><h3>🧪 Simular «borrar datos del navegador»</h3><p class="fine">Hoy, en Planika, esto borra tus planes para siempre. Con cuenta, vuelven al entrar de nuevo (lo no sincronizado sí se pierde, y se avisa antes).</p><button type="button" class="btn block" data-act="wipe">Borrar datos de este dispositivo</button></section>' +
      '<button type="button" class="btn block ghost" data-act="signout">Cerrar sesión</button>';
  };
  App.prototype.vPublic = function () {
    var v = sim.cloud.publicView(this.publicToken);
    var h = '<header class="ahead pub"><button type="button" class="back" data-act="go" data-to="plans" aria-label="Volver">‹</button><h2>Plan compartido</h2><span class="tag">Solo lectura</span></header>';
    if (!v) return h + '<div class="empty"><b>Este enlace ya no está activo</b><span>Quien lo compartió lo ha desactivado.</span></div>';
    var items = C.sortItems(C.confirmedItems(v.doc)), last = '';
    h += '<div class="pubhead"><span class="pemoji">' + esc(v.emoji) + '</span><b>' + esc(v.name) + '</b><span>' + esc(C.KINDS[v.kind]) + ' · ' + v.people + ' personas · ' + items.length + ' actividades</span></div>';
    items.forEach(function (i, k) {
      if (i.day !== last) { h += '<h3 class="dayh">' + esc(dayLong(i.day)) + '</h3>'; last = i.day; }
      h += '<div class="item' + (i.kind === 'custom' ? ' item-own' : ' pop' + (k % 4)) + '"><div class="item-main"><span class="tm">' + esc(i.start || '—') + '</span><span class="ib"><b>' + esc(i.title) + '</b><span class="ip">' + esc([i.place, i.city].filter(Boolean).join(' · ')) + '</span></span></div></div>';
    });
    return h + '<p class="fine center">Vista pública: sin nombres, comentarios, votos ni propuestas.</p><button type="button" class="btn primary block" data-act="noop">Guardar una copia en Planika</button>';
  };

  // ---------- paneles (sheets)
  App.prototype.vSheet = function () {
    var s = this.sheet, f = this['s_' + s.type];
    return f ? f.call(this, s) : '';
  };
  App.prototype.s_newPlan = function (s) {
    var kinds = Object.keys(C.KINDS), ems = ['🗓', '🏙️', '🎄', '🎂', '💞', '🌊', '⛰️', '🎉'];
    return '<h3>' + (s.rename ? 'Renombrar plan' : 'Nuevo plan') + '</h3><form data-form="plan" class="form">' +
      '<label>Nombre<input name="name" maxlength="60" required value="' + esc(s.name || '') + '" placeholder="Sábado en Bilbao, Navidad con los primos…" autofocus></label>' +
      '<fieldset><legend>Icono</legend><div class="emojis">' + ems.map(function (e) { return '<label><input type="radio" name="emoji" value="' + e + '"' + ((s.emoji || '🗓') === e ? ' checked' : '') + '><span>' + e + '</span></label>'; }).join('') + '</div></fieldset>' +
      '<fieldset><legend>Para quién</legend><div class="kinds">' + kinds.map(function (k) { return '<label><input type="radio" name="kind" value="' + k + '"' + ((s.kind || 'personal') === k ? ' checked' : '') + '><span>' + C.KINDS[k] + '</span></label>'; }).join('') + '</div></fieldset>' +
      '<button class="btn primary block">' + (s.rename ? 'Guardar' : 'Crear plan') + '</button></form>';
  };
  App.prototype.s_planMenu = function (s) {
    var p = this.dev.get(s.planId), r = C.roleOf(p, this.dev.userId);
    var b = function (act, lab, ok, cls) { return ok ? '<button type="button" class="menu-b' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-plan="' + p.id + '">' + lab + '</button>' : ''; };
    return '<h3>' + esc(p.emoji + ' ' + p.name) + '</h3><div class="menu">' +
      b('rename', '✏️ Renombrar', C.can(r, 'edit')) + b('duplicate', '⧉ Duplicar (como plan tuyo)', true) +
      b('archive', p.archived ? '📤 Desarchivar' : '🗄️ Archivar', C.can(r, 'archive')) + b('share', '↗ Compartir y exportar', true) +
      b('versions', '🕘 Historial de versiones', C.can(r, 'edit')) + b('print', '🖨 Vista imprimible', true) +
      b('delete', '🗑 Eliminar', C.can(r, 'delete'), 'danger') + b('leave', '🚪 Salir del plan', r !== 'owner', 'danger') + '</div>';
  };
  App.prototype.s_confirm = function (s) {
    return '<h3>' + esc(s.title) + '</h3><p>' + esc(s.text) + '</p><div class="row2"><button type="button" class="btn" data-act="close-sheet">Cancelar</button><button type="button" class="btn primary' + (s.danger ? ' danger' : '') + '" data-act="confirm-yes">' + esc(s.yes) + '</button></div>';
  };
  App.prototype.s_add = function (s) {
    var p = this.plan(), role = this.role(), prop = !C.can(role, 'edit'), self = this, days = C.planDays(p);
    if (!days.length) days = [sim.sat, sim.sun];
    var tab = s.tab || 'planika';
    var h = '<h3>' + (prop ? 'Proponer' : 'Añadir') + ' a «' + esc(p.name) + '»</h3>' + (prop ? '<p class="hint">Llegará como propuesta para votar.</p>' : '') +
      '<div class="segs"><button type="button" class="seg' + (tab === 'planika' ? ' on' : '') + '" data-act="add-tab" data-v="planika">De Planika</button><button type="button" class="seg' + (tab === 'own' ? ' on' : '') + '" data-act="add-tab" data-v="own">Actividad propia</button></div>';
    if (tab === 'own') {
      return h + '<form data-form="own" class="form"><label>¿Qué?<input name="title" required maxlength="80" placeholder="Comer, quedar, el tren…" autofocus></label>' +
        '<div class="row2"><label>Día<select name="day">' + days.concat([C.addDays(days[days.length - 1], 1)]).map(function (d) { return '<option value="' + d + '">' + esc(C.fmtDay(d)) + '</option>'; }).join('') + '</select></label>' +
        '<label>Lugar<input name="place" maxlength="60" placeholder="Opcional"></label></div>' +
        '<div class="row2"><label>Desde<input type="time" name="start"></label><label>Hasta<input type="time" name="end"></label></div>' +
        '<label class="check"><input type="checkbox" name="flexible" checked> Hora flexible (el asistente puede proponer moverla)</label>' +
        '<button class="btn primary block">' + (prop ? 'Proponer' : 'Añadir al plan') + '</button></form>';
    }
    var evs = sim.catalog.filter(function (e) { return days.indexOf(e.day) >= 0 || e.sessions.some(function (x) { return days.indexOf(x.day) >= 0; }); });
    return h + '<p class="hint">Eventos de esos días. ' + (evs.length ? '' : 'No hay eventos en esas fechas.') + '</p>' + evs.map(function (e, k) {
      var inP = C.values(p.items).some(function (i) { return i.eventId === e.id && i.status !== 'rejected'; });
      return '<div class="ev ev-sm pop' + (k % 4) + '"><div><b>' + CATS[e.cat] + ' ' + esc(e.title) + '</b><span>' + esc(C.fmtDay(e.day) + ' · ' + e.time + ' · ' + e.city) + '</span></div>' +
        (inP ? '<span class="tag">✓ Ya está</span>' : '<button type="button" class="btn sm" data-act="add-ev-here" data-ev="' + e.id + '">＋</button>') + '</div>';
    }).join('');
  };
  App.prototype.s_pick = function (s) {
    var e = sim.byId[s.ev], self = this, plans = this.dev.plans().filter(function (p) { return !p.archived && !C.planSummary(p, sim.today).past && C.can(C.roleOf(p, self.dev.userId), 'propose'); });
    return '<h3>¿A qué plan?</h3><p class="hint">' + esc(e.title + ' · ' + C.fmtDay(e.day) + ' ' + e.time) + '</p><div class="menu">' + plans.map(function (p) {
      var has = C.values(p.items).some(function (i) { return i.eventId === e.id && i.status !== 'rejected'; }), r = C.roleOf(p, self.dev.userId);
      return '<button type="button" class="menu-b" data-act="pick" data-plan="' + p.id + '"' + (has ? ' disabled' : '') + '>' + esc(p.emoji + ' ' + p.name) + '<small>' + (has ? 'Ya está' : C.can(r, 'edit') ? C.planSummary(p, sim.today).count + ' actividades' : 'Irá como propuesta') + '</small></button>';
    }).join('') + '<button type="button" class="menu-b hot" data-act="pick-new">＋ En un plan nuevo</button></div>';
  };
  App.prototype.s_item = function (s) {
    var p = this.plan(), it = p && p.items[s.itemId], role = this.role(), me = this.dev.userId;
    if (!it) return '<p>Esta actividad ya no está en el plan.</p>';
    var mineProp = it.status === 'proposed' && it.by === me, ed = C.can(role, 'edit') || mineProp, days = C.planDays(p);
    if (days.indexOf(it.day) < 0) days.push(it.day);
    days = days.concat([C.addDays(days[days.length - 1], 1)]).filter(function (d, k, a) { return a.indexOf(d) === k; }).sort();
    var cms = C.values(it.comments).sort(function (a, b) { return a.at - b.at; }), ev = it.eventId && sim.byId[it.eventId];
    var h = '<h3>' + (CATS[it.cat] || '') + ' ' + esc(it.title) + '</h3><p class="iby">' + avatar(it.by, 'xs') + esc(byLabel(it, me)) +
      (it.kind === 'event' ? ' · Evento de Planika' : ' · Actividad propia') + (it.status === 'rejected' ? ' · <b>Descartada</b>' : '') + '</p>';
    if (ev && ev.sessions.length > 1) h += '<p class="hint">Sesiones: ' + ev.sessions.map(function (x) { return esc(C.fmtDay(x.day) + ' ' + x.time); }).join(' · ') + '</p>';
    h += '<form data-form="item" class="form"><fieldset' + (ed ? '' : ' disabled') + '>' +
      (it.kind === 'custom' ? '<label>Nombre<input name="title" maxlength="80" value="' + esc(it.title) + '" required></label>' : '') +
      '<div class="row2"><label>Día<select name="day">' + days.map(function (d) { return '<option value="' + d + '"' + (d === it.day ? ' selected' : '') + '>' + esc(C.fmtDay(d)) + '</option>'; }).join('') + '</select></label>' +
      '<label>Lugar<input name="place" maxlength="60" value="' + esc(it.place) + '"' + (it.kind === 'event' ? ' readonly' : '') + '></label></div>' +
      '<div class="row2"><label>Desde<input type="time" name="start" value="' + esc(it.start) + '"></label><label>Hasta<input type="time" name="end" value="' + esc(it.end) + '"></label></div>' +
      '<label>Notas<textarea name="note" maxlength="200" rows="2" placeholder="Entradas, quién lleva qué…">' + esc(it.note) + '</textarea></label>' +
      (ed ? '<button class="btn primary block">Guardar cambios</button>' : '') + '</fieldset></form>';
    h += '<div class="row2">' + (it.status === 'ok' ? '<a class="btn" href="' + esc(C.gcalLink(p, it)) + '" target="_blank" rel="noopener">＋ Google Calendar</a>' : '') +
      (C.can(role, 'edit') || mineProp ? '<button type="button" class="btn danger" data-act="del-item" data-item="' + it.id + '">Quitar del plan</button>' : '') + '</div>';
    if (it.status === 'rejected' && C.can(role, 'decide')) h += '<button type="button" class="btn block" data-act="decide" data-item="' + it.id + '" data-v="ok">↩ Recuperar al itinerario</button>';
    h += '<h4 class="subh">Comentarios</h4>' + (cms.length ? '<div class="cms">' + cms.map(function (c) { return '<p>' + avatar(c.by, 'xs') + '<b>' + esc(uname(c.by, me)) + ':</b> ' + esc(c.text) + ' <small>' + ago(c.at) + '</small></p>'; }).join('') + '</div>' : '<p class="fine">Sin comentarios.</p>') +
      (C.can(role, 'comment') ? '<form data-form="comment" class="cform"><input name="text" maxlength="200" placeholder="Escribe un comentario…" aria-label="Comentario" required><button class="btn sm">Enviar</button></form>' : '');
    return h;
  };
  App.prototype.s_share = function (s) {
    var p = this.plan() || this.dev.get(s.planId), role = C.roleOf(p, this.dev.userId), others = Object.keys(U).filter(function (u) { return !p.members[u]; });
    var h = '<h3>Compartir «' + esc(p.name) + '»</h3>';
    if (C.can(role, 'share')) {
      h += '<section class="box"><h4>👥 Invitar a colaborar</h4><form data-form="invite" class="form"><label>Permiso<select name="role">' +
        (C.can(role, 'manage') ? '<option value="editor">Editor: cambia todo el plan</option>' : '') +
        '<option value="participant" selected>Participante: propone, vota y comenta</option><option value="viewer">Solo lectura</option></select></label>' +
        '<button class="btn primary block">Crear enlace de invitación</button></form>';
      if (s.invite) h += '<div class="linkbox"><code>planikaapp.com/i/' + esc(s.invite.token) + '</code><button type="button" class="btn sm" data-act="copy" data-text="https://planikaapp.com/i/' + esc(s.invite.token) + '">Copiar</button></div>' +
        '<p class="fine">Demo: no se envía nada. Simula que alguien lo abre:</p><div class="menu">' + others.map(function (u) {
          var dev = Object.keys(sim.devices).map(function (k) { return sim.devices[k]; }).filter(function (d) { return d.userId === u; })[0];
          return '<button type="button" class="menu-b" data-act="accept-invite" data-user="' + u + '">' + avatar(u, 'xs') + ' ' + esc(user(u).name) + ' abre el enlace<small>' + (dev ? 'en ' + esc(dev.name) : 'sin dispositivo en la demo') + '</small></button>';
        }).join('') + '</div>';
      h += '</section><section class="box"><h4>🌐 Enlace público de solo lectura</h4><p class="fine">Cualquiera con el enlace ve el itinerario, sin cuenta. No ve nombres, comentarios, votos, propuestas ni notas.</p>' +
        (p.publicToken ? '<div class="linkbox"><code>planikaapp.com/p/' + esc(p.publicToken) + '</code></div><div class="row2"><button type="button" class="btn" data-act="view-public">👀 Ver como invitado</button><button type="button" class="btn" data-act="public-off">Desactivar</button></div>'
          : '<button type="button" class="btn block" data-act="public-on">Activar enlace público</button>') + '</section>';
    }
    var items = C.sortItems(C.confirmedItems(p));
    h += '<section class="box"><h4>📤 Exportar</h4><div class="grid2">' +
      '<button type="button" class="btn" data-act="ics">📅 Calendario (.ics)</button><button type="button" class="btn" data-act="itin">💬 Copiar itinerario</button>' +
      '<button type="button" class="btn" data-act="print">🖨 Vista imprimible</button><button type="button" class="btn" data-act="export-plan">⬇ Plan completo (.json)</button></div>' +
      '<details><summary>Google Calendar, una a una (' + items.length + ')</summary><div class="menu">' + items.map(function (i) { return '<a class="menu-b" target="_blank" rel="noopener" href="' + esc(C.gcalLink(p, i)) + '">＋ ' + esc(C.fmtDay(i.day) + ' ' + (i.start || '') + ' · ' + i.title) + '</a>'; }).join('') + '</div></details>' +
      (s.text ? '<textarea class="itin" readonly rows="8" aria-label="Itinerario en texto">' + esc(s.text) + '</textarea>' : '') + '</section>';
    return h;
  };
  App.prototype.s_insights = function () {
    var p = this.plan(), role = this.role(), self = this, sugs = C.suggest(p, sim.catalog), recs = C.recommend(p, sim.catalog), issues = [];
    C.planDays(p).forEach(function (d) { C.analyzeDay(C.confirmedItems(p).filter(function (i) { return i.day === d; })).issues.forEach(function (x) { issues.push({ d: d, x: x }); }); });
    var h = '<h3>🧠 Asistente de planificación</h3><p class="demo-note">DEMOSTRACIÓN · reglas sencillas (horarios, distancias en línea recta × 1,3, velocidades medias). No es IA ni usa mapas reales.</p>';
    h += '<h4 class="subh">Avisos (' + issues.length + ')</h4>' + (issues.length ? issues.map(function (i) { return '<div class="warn' + (i.x.type === 'overload' ? ' warn-load' : '') + '"><b>' + esc(C.fmtDay(i.d)) + ':</b> ' + esc(i.x.msg) + '</div>'; }).join('') : '<p class="fine">Nada que avisar.</p>');
    var ed = C.can(role, 'edit');
    h += '<h4 class="subh">Propuestas de mejora (' + sugs.length + ')</h4>' + sugs.map(function (s) {
      return '<article class="sug"><b>' + esc(s.title) + '</b><p>' + esc(s.desc) + '</p>' + (s.changes.length && ed ? '<button type="button" class="btn sm primary" data-act="apply-sug" data-sug="' + esc(s.id) + '">Aplicar</button>' : s.changes.length ? '<span class="fine">Solo quien edita puede aplicarla</span>' : '<span class="fine">Decide tú: no hay alternativa automática.</span>') + '</article>';
    }).join('');
    if (sugs.filter(function (s) { return s.changes.length; }).length > 1 && ed) h += '<button type="button" class="btn block" data-act="apply-all">Aplicar todas</button>';
    h += '<h4 class="subh">Para tus huecos libres</h4>' + (recs.length ? recs.map(function (r) {
      return '<article class="sug sug-rec"><b>' + CATS[r.event.cat] + ' ' + esc(r.event.title) + '</b><p>' + esc(C.fmtDay(r.day) + ' · ' + r.event.time + ' · ' + r.event.venue) + '. ' + esc(r.why) + '.</p>' +
        (C.can(role, 'propose') ? '<button type="button" class="btn sm" data-act="add-ev-here" data-ev="' + r.event.id + '">＋ ' + (ed ? 'Añadir' : 'Proponer') + '</button>' : '') + '</article>';
    }).join('') : '<p class="fine">Sin huecos de más de 2 h 30 min con planes cerca.</p>');
    return h;
  };
  App.prototype.s_versions = function (s) {
    var self = this, h = sim.cloud.history(this.dev.userId, s.planId), p = this.dev.get(s.planId);
    return '<h3>🕘 Versiones de «' + esc(p ? p.name : '') + '»</h3><p class="fine">Cada cambio guardado en la nube crea una versión (en el producto: 30 días). Restaurar no borra nada: crea una versión nueva.</p>' +
      (this.dev.online ? '' : '<div class="banner banner-off">Necesitas conexión para ver y recuperar versiones.</div>') +
      '<ol class="vers">' + h.map(function (v, k) {
        return '<li><span><b>v' + v.rev + '</b> ' + esc(v.note || 'Cambios') + (v.deleted ? ' <span class="tag tag-hot">eliminado</span>' : '') + '<small>' + avatar(v.by, 'xs') + esc(uname(v.by, self.dev.userId)) + ' · ' + esc(v.device === 'seed' ? 'otro dispositivo' : (sim.devices[v.device] || { name: v.device }).name) + ' · ' + ago(v.at) + ' · ' + v.items + ' actividades</small></span>' +
          (k === 0 ? '<span class="tag">Actual</span>' : '<button type="button" class="btn sm" data-act="restore" data-plan="' + s.planId + '" data-rev="' + v.rev + '"' + (self.dev.online ? '' : ' disabled') + '>Restaurar</button>') + '</li>';
      }).join('') + '</ol>';
  };
  App.prototype.s_conflicts = function (s) {
    var e = this.dev.entry(s.planId), self = this;
    if (!e || !e.conflicts.length) return '<h3>✓ Sin conflictos</h3><p>Todo resuelto. Los cambios se subirán ahora.</p>';
    var lab = { start: 'Hora de inicio', end: 'Hora de fin', day: 'Día', note: 'Notas', title: 'Nombre', place: 'Lugar', status: 'Estado', name: 'Nombre del plan', archived: 'Archivado', _deleted: 'Borrada en un lado y cambiada en el otro' };
    var show = function (c, v) { if (c.field === '_deleted') return v ? 'Se conserva (con cambios)' : 'Borrada'; if (v === '' || v == null) return '—'; if (c.field === 'day') return C.fmtDay(v); return String(v); };
    return '<h3>⚠ Conflicto en «' + esc(e.doc.name) + '»</h3><p class="hint">Este dispositivo y otro cambiaron lo mismo sin conexión. Lo que no chocaba ya se ha juntado solo. <b>Nada se descarta en silencio</b>: la opción que no elijas queda en el historial de versiones.</p>' +
      e.conflicts.map(function (c) {
        return '<article class="conf"><b>' + esc(lab[c.field] || c.field) + (c.title ? ' · «' + esc(c.title) + '»' : '') + '</b><div class="vs">' +
          '<div class="vs-a"><small>📱 En este dispositivo</small><span>' + esc(show(c, c.mine)) + '</span></div><div class="vs-b"><small>☁️ Guardado desde otro</small><span>' + esc(show(c, c.theirs)) + '</span></div></div>' +
          '<div class="row3"><button type="button" class="btn sm" data-act="resolve" data-c="' + esc(c.id) + '" data-v="mine">Quedarme con la mía</button><button type="button" class="btn sm" data-act="resolve" data-c="' + esc(c.id) + '" data-v="theirs">Usar la otra</button>' +
          (c.scope === 'item' && c.field !== '_deleted' ? '<button type="button" class="btn sm" data-act="resolve" data-c="' + esc(c.id) + '" data-v="both">Conservar ambas</button>' : '') + '</div></article>';
      }).join('');
  };
  App.prototype.s_sync = function () {
    var d = this.dev, st = d.syncState(), txt = {
      synced: 'Todo está guardado en la nube y en tus otros dispositivos.', syncing: 'Subiendo y bajando cambios…',
      pending: 'Hay cambios guardados en este dispositivo que aún no se han subido.', offline: 'Sin conexión. Puedes seguir usando Planika con normalidad.',
      'offline-pending': 'Sin conexión. Tus cambios están guardados aquí y se subirán solos al volver la conexión.',
      error: 'El servidor no ha respondido (' + (d.lastError || 'error') + '). Tus cambios siguen guardados aquí; se reintentará.',
      conflict: 'Otro dispositivo cambió lo mismo. Elige qué versión vale.', signedout: 'Entra con tu cuenta para sincronizar.'
    }[st];
    return '<h3>Estado de sincronización</h3><p class="big-state">' + syncChip(d) + '</p><p>' + esc(txt) + '</p><dl><dt>Última sincronización</dt><dd>' + ago(d.lastSync) + '</dd><dt>Cambios pendientes</dt><dd>' + d.pendingCount() + '</dd></dl>' +
      (st === 'conflict' ? '<button type="button" class="btn primary block" data-act="conflicts">Resolver conflicto</button>' : '<button type="button" class="btn block" data-act="sync-now"' + (d.online && d.userId ? '' : ' disabled') + '>⟳ Sincronizar ahora</button>');
  };
  App.prototype.s_print = function (s) {
    var p = this.plan() || this.dev.get(s.planId);
    return '<h3>🖨 Vista imprimible</h3><p class="fine">Una hoja limpia con el itinerario, para imprimir o guardar como PDF. (Si la demo está incrustada, el navegador puede bloquear «Imprimir»: ábrela en su propia pestaña).</p><div class="printprev">' + printHTML(p) + '</div><button type="button" class="btn primary block" data-act="do-print">Imprimir o guardar como PDF</button>';
  };
  function printHTML(p) {
    var last = '', h = '<h1>' + esc(p.emoji + ' ' + p.name) + '</h1><p>' + esc(C.KINDS[p.kind]) + ' · ' + Object.keys(p.members).map(function (u) { return user(u).name; }).join(', ') + '</p>';
    C.sortItems(C.confirmedItems(p)).forEach(function (i) {
      if (i.day !== last) { h += (last ? '</table>' : '') + '<h2>' + esc(dayLong(i.day)) + '</h2><table>'; last = i.day; }
      h += '<tr><td>' + esc(i.start ? i.start + (i.end ? '–' + i.end : '') : 'Todo el día') + '</td><td><b>' + esc(i.title) + '</b><br>' + esc([i.place, i.city].filter(Boolean).join(' · ')) + (i.note ? '<br><i>' + esc(i.note) + '</i>' : '') + '</td></tr>';
    });
    return h + (last ? '</table>' : '') + '<p class="pfoot">Planika · planikaapp.com</p>';
  }

  // ---------- acciones
  App.prototype.act = function (a, el, ev) {
    var dev = this.dev, self = this, p = this.plan(), ds = el.dataset;
    switch (a) {
      case 'go': this.screen = ds.to; this.sheet = null; this.reorder = false; if (ds.to !== 'plan') this.planId = null; break;
      case 'close-sheet': this.sheet = null; break;
      case 'filter': this.filter = ds.v; break;
      case 'open-plan': this.planId = ds.plan; this.screen = 'plan'; this.tab = ds.tab || 'itinerary'; this.dayFilter = ''; this.sheet = null; this.reorder = false; break;
      case 'tab': this.tab = ds.v; break;
      case 'day': this.dayFilter = ds.v; break;
      case 'reorder': this.reorder = !this.reorder; break;
      case 'signin': dev.signIn(DEFAULT_USER[dev.id]); dev.status = 'syncing'; dev.emit(); setTimeout(function () { var r = dev.sync(); self.toast(r.pulled ? '☁️ ' + r.pulled + (r.pulled === 1 ? ' plan recuperado' : ' planes recuperados') + ' de tu cuenta' : 'Sesión iniciada'); }, 700); break;
      case 'signout': dev.signOut(); this.screen = 'plans'; break;
      case 'sync-sheet': this.open({ type: 'sync', title: 'Sincronización' }); return;
      case 'sync-now': if (dev.online) { dev.status = 'syncing'; dev.emit(); setTimeout(function () { dev.sync(); }, 600); } this.sheet = null; break;
      case 'new-plan': case 'quick-add':
        if (a === 'quick-add' && this.screen === 'plan' && p && C.can(this.role(), 'propose')) { this.open({ type: 'add', title: 'Añadir' }); return; }
        this.open({ type: 'newPlan', title: 'Nuevo plan' }); return;
      case 'plan-menu': this.open({ type: 'planMenu', planId: ds.plan, title: 'Opciones' }); return;
      case 'rename': var rp = dev.get(ds.plan); this.planId = rp.id; this.open({ type: 'newPlan', rename: true, planId: rp.id, name: rp.name, emoji: rp.emoji, kind: rp.kind, title: 'Renombrar' }); return;
      case 'duplicate':
        var src = dev.get(ds.plan), cp = dev.createPlan({ name: (src.name + ' (copia)').slice(0, 60), emoji: src.emoji, kind: src.kind });
        dev.edit(cp.id, 'edit', function (d) { C.confirmedItems(src).forEach(function (i) { var n = C.clone(i); n.id = C.uid('it'); n.votes = {}; n.comments = {}; n.by = dev.userId; d.items[n.id] = n; }); });
        autoPush(dev); this.sheet = null; this.planId = cp.id; this.screen = 'plan'; this.toast('⧉ Copia creada: solo tuya, sin participantes'); break;
      case 'archive': var ap = dev.get(ds.plan), arch = !ap.archived;
        this.mutate(ap.id, 'archive', function (d) { d.archived = arch; }, arch ? 'ha archivado el plan' : 'ha desarchivado el plan');
        this.sheet = null; this.screen = 'plans'; this.planId = null; this.toast(arch ? '🗄️ Archivado. Lo tienes en «Archivados».' : 'De vuelta en «Próximos»'); break;
      case 'delete': var dp = dev.get(ds.plan);
        this.open({ type: 'confirm', title: '¿Eliminar «' + dp.name + '»?', text: 'Irá a la Papelera durante 30 días y desaparecerá para ' + (Object.keys(dp.members).length - 1 ? 'todas las personas del plan' : 'ti') + '. Puedes recuperarlo desde Cuenta → Papelera.', yes: 'Eliminar', danger: true,
          run: function () { self.mutate(dp.id, 'delete', function (d) { d.deletedAt = Date.now(); }, 'ha eliminado el plan'); self.screen = 'plans'; self.planId = null; self.toast('🗑 Enviado a la Papelera'); } }); return;
      case 'leave': var lp = dev.get(ds.plan);
        this.open({ type: 'confirm', title: '¿Salir de «' + lp.name + '»?', text: 'Dejarás de verlo. Quien lo creó puede volver a invitarte.', yes: 'Salir', danger: true,
          run: function () { var res = sim.cloud.plans[lp.id]; if (res) { var doc = C.clone(res.doc); delete doc.members[dev.userId]; C.logEntry(doc, dev.userId, 'ha salido del plan', Date.now()); sim.cloud._record(res, doc, dev.userId, dev.id, 'Salida del plan'); } delete dev.cache[lp.id]; dev.sync(); self.screen = 'plans'; self.planId = null; } }); return;
      case 'confirm-yes': var run = this.sheet && this.sheet.run; this.sheet = null; if (run) run(); break;
      case 'untrash': this.mutate(ds.plan, 'delete', function (d) { d.deletedAt = null; }, 'ha recuperado el plan de la Papelera'); this.toast('♻️ Recuperado'); break;
      case 'versions': this.open({ type: 'versions', planId: ds.plan, title: 'Versiones' }); return;
      case 'restore':
        var res = dev.restore(ds.plan, +ds.rev);
        if (res.error) this.toast(res.error); else { this.toast('↩ Restaurada la versión ' + ds.rev + ' (como versión nueva)'); this.sheet = null; this.planId = ds.plan; this.screen = 'plan'; setTimeout(function () { Object.keys(sim.devices).forEach(function (k) { if (sim.devices[k].online) sim.devices[k].sync(); }); }, 400); }
        break;
      case 'share': if (ds.plan) this.planId = ds.plan; this.open({ type: 'share', planId: this.planId, title: 'Compartir' }); return;
      case 'print': if (ds.plan) this.planId = ds.plan; this.open({ type: 'print', planId: this.planId, title: 'Imprimir' }); return;
      case 'do-print': $('printView').innerHTML = printHTML(p); window.print(); return;
      case 'add': this.open({ type: 'add', tab: 'planika', title: 'Añadir' }); return;
      case 'add-tab': this.sheet.tab = ds.v; break;
      case 'add-ev-here': this.addEvent(this.planId, ds.ev); return;
      case 'add-ev': this.open({ type: 'pick', ev: ds.ev, title: 'Elegir plan' }); return;
      case 'pick-new':
        var np = dev.createPlan({ name: 'Plan del ' + C.fmtDay(sim.byId[this.lastPickEv].day), emoji: '🗓', kind: 'personal' });
        this.sheet = null; this.addEvent(np.id, this.lastPickEv); this.planId = np.id; this.screen = 'plan'; return;
      case 'item': this.open({ type: 'item', itemId: ds.item, title: 'Actividad' }); return;
      case 'del-item': var di = p.items[ds.item], back = C.clone(di);
        this.mutate(p.id, C.can(this.role(), 'edit') ? 'edit' : 'propose', function (d) { delete d.items[ds.item]; }, 'ha quitado «' + di.title + '»');
        this.sheet = null; this.undo = { planId: p.id, item: back }; this.toast('Quitada «' + di.title + '»'); return;
      case 'undo': var u = this.undo; this.undo = null; if (u) this.mutate(u.planId, 'edit', function (d) { d.items[u.item.id] = u.item; }, 'ha recuperado «' + u.item.title + '»'); this.toastMsg = ''; break;
      case 'swap':
        var list = C.sortItems(C.confirmedItems(p).filter(function (i) { return i.day === p.items[ds.item].day && i.start; })), k = list.map(function (i) { return i.id; }).indexOf(ds.item), o = list[k + (+ds.dir)];
        if (!o) return;
        var A = list[k], E = +ds.dir > 0 ? A : o, L = +ds.dir > 0 ? o : A;  // E: el que iba antes; L: el que iba después
        this.mutate(p.id, 'edit', function (d) {
          var e = d.items[E.id], l = d.items[L.id], se = C.span(e), sl = C.span(l), le = se.e - se.s, ll = sl.e - sl.s, gap = Math.max(sl.s - se.e, 15);
          l.start = C.hhmm(se.s); l.end = C.hhmm(se.s + ll); e.start = C.hhmm(se.s + ll + gap); e.end = C.hhmm(se.s + ll + gap + le);
        }, 'ha reordenado «' + A.title + '»');
        var fixed = [E, L].filter(function (i) { return i.kind === 'event'; })[0];
        if (fixed) { this.toast('Ojo: «' + fixed.title + '» tiene hora fija en la agenda'); return; }
        break;
      case 'vote': var v = +ds.v, me = dev.userId;
        this.mutate(p.id, 'vote', function (d) { var it = d.items[ds.item]; if (it.votes[me] === v) delete it.votes[me]; else it.votes[me] = v; }); break;
      case 'decide': var it2 = p.items[ds.item];
        this.mutate(p.id, 'decide', function (d) { d.items[ds.item].status = ds.v; }, (ds.v === 'ok' ? 'ha aceptado «' : 'ha descartado «') + it2.title + '»');
        this.toast(ds.v === 'ok' ? '✓ Añadida al itinerario' : 'Descartada (la tienes en «Descartadas»)'); if (this.sheet && this.sheet.type === 'item') this.sheet = null; return;
      case 'role': this.mutate(p.id, 'manage', function (d) { d.members[ds.user] = el.value; }, 'ha cambiado el permiso de ' + user(ds.user).name); return;
      case 'remove-member': this.mutate(p.id, 'manage', function (d) { delete d.members[ds.user]; }, 'ha quitado a ' + user(ds.user).name + ' del plan'); break;
      case 'insights': this.open({ type: 'insights', title: 'Asistente' }); return;
      case 'apply-sug': case 'apply-all':
        var sugs = C.suggest(p, sim.catalog).filter(function (x) { return x.changes.length && (a === 'apply-all' || x.id === ds.sug); }), before = C.clone(p.items), n = 0;
        sugs.forEach(function () {
          var cur = C.suggest(dev.get(p.id), sim.catalog).filter(function (x) { return x.changes.length && (a === 'apply-all' || x.id === ds.sug); })[0];
          if (!cur) return;
          self.mutate(p.id, 'edit', function (d) { C.applySuggestion(d, cur, sim.catalog, dev.userId); }, 'ha aplicado una propuesta del asistente: ' + cur.title); n++;
        });
        this.undoItems = { planId: p.id, items: before };
        this.sheet = { type: 'insights', title: 'Asistente' }; this.toast('✨ ' + n + (n === 1 ? ' propuesta aplicada' : ' propuestas aplicadas')); return;
      case 'conflicts': var cid = ds.plan || Object.keys(dev.cache).filter(function (k2) { return dev.cache[k2].conflicts.length; })[0]; this.open({ type: 'conflicts', planId: cid, title: 'Conflicto' }); return;
      case 'resolve': dev.resolve(this.sheet.planId, ds.c, ds.v); if (!dev.entry(this.sheet.planId).conflicts.length) { this.sheet = null; this.toast('✓ Conflicto resuelto. Subiendo…'); autoPush(dev); } return;
      case 'public-on': case 'public-off':
        var r = sim.cloud.setPublic(dev.userId, p.id, a === 'public-on'); if (r.error) this.toast(r.error); dev.sync(); break;
      case 'view-public': this.publicToken = p.publicToken; this.screen = 'public'; this.sheet = null; break;
      case 'accept-invite':
        var tok = this.sheet.invite.token, uDev = Object.keys(sim.devices).map(function (k2) { return sim.devices[k2]; }).filter(function (d) { return d.userId === ds.user; })[0];
        var ar = sim.cloud.acceptInvite(ds.user, uDev ? uDev.id : 'web', tok);
        if (ar.error) { this.toast(ar.error); return; }
        dev.sync(); if (uDev) { uDev.sync(); if (visible.indexOf(uDev.id) < 0 && window.innerWidth >= 1000) { visible = [dev.id, uDev.id]; } apps[uDev.id].toast('🎉 Te has unido a «' + p.name + '»'); }
        this.sheet = null; this.tab = 'people'; this.toast(user(ds.user).name + ' se ha unido al plan'); return;
      case 'copy': copyText(ds.text).then(function (ok) { self.toast(ok ? 'Enlace copiado' : 'Copia el enlace a mano'); }); return;
      case 'ics': this.exportFile((p.name.replace(/[^\wáéíóúñü ]+/gi, '').trim() || 'plan').replace(/\s+/g, '_') + '.ics', C.toICS(p, new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')), 'text/calendar', '📅 Ábrelo en el móvil para añadir todo el plan a tu calendario (iPhone, Android, Outlook).'); return;
      case 'itin': var txt = C.itineraryText(p, dayLong); this.sheet.text = txt; copyText(txt).then(function (ok) { self.toast(ok ? 'Itinerario copiado: pégalo en WhatsApp' : 'Itinerario listo para copiar'); }); break;
      case 'export-plan': this.exportFile('plan_' + p.id + '.json', C.exportJSON([p], new Date().toISOString()), 'application/json', 'Plan completo, con actividades, notas, votos y comentarios.'); return;
      case 'export-all': this.exportFile('planika_mis_planes.json', C.exportJSON(dev.plans().concat(dev.plans({ deleted: true })), new Date().toISOString()), 'application/json', 'Copia de seguridad de tus ' + dev.plans().length + ' planes. Guárdala; con «Importar» los recuperas en cualquier dispositivo.'); return;
      case 'dl': download(this.sheet.name, this.sheet.text, this.sheet.mime); this.toast('Si tu navegador bloquea la descarga, usa «Copiar»'); return;
      case 'copy-file': copyText(this.sheet.text).then(function (ok) { self.toast(ok ? 'Copiado al portapapeles' : 'Selecciona el texto y cópialo'); }); return;
      case 'wipe':
        var pend = dev.pendingCount();
        this.open({ type: 'confirm', title: '¿Borrar los datos de este dispositivo?', danger: true, yes: 'Borrar',
          text: pend ? '⚠ Hay ' + pend + ' cambios sin subir que se perderían. Sincroniza antes si puedes.' : 'Todo está sincronizado: al volver a entrar recuperarás tus planes.',
          run: function () { dev.clearLocalData(); self.screen = 'plans'; self.planId = null; self.toast('Datos borrados. Entra de nuevo para recuperar tus planes.'); } }); return;
      case 'noop': this.toast('Demo: aquí se guardaría una copia en tu cuenta'); return;
      default: return;
    }
    schedule();
  };
  // Exportar: el archivo se descarga y, además, se enseña para copiarlo (en algunos visores la descarga está bloqueada)
  App.prototype.exportFile = function (name, text, mime, note) {
    download(name, text, mime);
    this.open({ type: 'file', name: name, text: text, mime: mime, note: note, title: 'Exportar', back: this.sheet });
  };
  App.prototype.s_file = function (s) {
    return '<h3>⬇ ' + esc(s.name) + '</h3><p class="hint">' + esc(s.note || '') + '</p>' +
      '<textarea class="itin" readonly rows="10" aria-label="Contenido del archivo">' + esc(s.text) + '</textarea>' +
      '<div class="row2"><button type="button" class="btn primary" data-act="dl">Descargar</button><button type="button" class="btn" data-act="copy-file">Copiar</button></div>' +
      '<p class="fine">' + Math.round(s.text.length / 102.4) / 10 + ' KB · generado en el dispositivo, sin enviar nada.</p>';
  };
  App.prototype.addEvent = function (planId, evId) {
    var dev = this.dev, p = dev.get(planId), e = sim.byId[evId], role = C.roleOf(p, dev.userId), prop = !C.can(role, 'edit');
    var days = C.planDays(p), day = e.day;
    if (days.length && days.indexOf(day) < 0) { var s = e.sessions.filter(function (x) { return days.indexOf(x.day) >= 0; })[0]; if (s) day = s.day; }
    var it = this.mutate(planId, prop ? 'propose' : 'edit', function (d) { var n = C.itemFromEvent(e, day, dev.userId, prop ? 'proposed' : 'ok'); if (s && s.day === day) { n.start = s.time; n.end = C.hhmm(C.mins(s.time) + e.dur); } d.items[n.id] = n; return n; },
      (prop ? 'ha propuesto «' : 'ha añadido «') + e.title + '»');
    if (!it) return;
    var an = C.analyzeDay(C.confirmedItems(dev.get(planId)).filter(function (i) { return i.day === day; }));
    var clash = an.issues.filter(function (x) { return x.b === it.id || x.a === it.id; })[0];
    if (this.sheet && this.sheet.type === 'add') { /* se queda abierto para añadir más */ } else this.sheet = null;
    this.toast(prop ? '🗳 Propuesta enviada' : clash ? '⚠ Añadido, pero ' + clash.msg.charAt(0).toLowerCase() + clash.msg.slice(1) : '✓ Añadido a «' + p.name + '»');
  };
  App.prototype.submit = function (form, ev) {
    ev.preventDefault();
    var f = form.dataset.form, fd = new FormData(form), dev = this.dev, self = this, p = this.plan();
    var g = function (k) { return String(fd.get(k) || '').trim(); };
    if (f === 'explore') { this.exploreQ = g('q'); schedule(); return; }
    if (f === 'plan') {
      if (!g('name')) return;
      if (this.sheet.rename) { this.mutate(this.sheet.planId, 'edit', function (d) { d.name = g('name').slice(0, 60); d.emoji = g('emoji') || d.emoji; d.kind = g('kind') || d.kind; }, 'ha renombrado el plan'); this.sheet = null; schedule(); return; }
      var np = dev.createPlan({ name: g('name'), emoji: g('emoji') || '🗓', kind: g('kind') || 'personal' });
      autoPush(dev); this.sheet = null; this.planId = np.id; this.screen = 'plan'; this.tab = 'itinerary'; this.toast('✓ Plan creado. Añade actividades con «＋ Añadir».'); return;
    }
    if (f === 'own') {
      var st = g('start'), en = g('end'); if (en && !st) { this.toast('Pon también la hora de inicio'); return; }
      var prop = !C.can(this.role(), 'edit');
      this.mutate(p.id, prop ? 'propose' : 'edit', function (d) {
        var n = C.customItem({ title: g('title'), day: g('day'), start: st, end: en, place: g('place'), city: '', flexible: !!fd.get('flexible') }, dev.userId, prop ? 'proposed' : 'ok');
        var near = C.confirmedItems(d).filter(function (i) { return i.day === n.day && i.lat != null; })[0];
        if (near) { n.lat = near.lat; n.lon = near.lon; n.city = near.city; }  // demo: sin geocodificar, se ubica junto al resto del día
        d.items[n.id] = n;
      }, (prop ? 'ha propuesto «' : 'ha añadido «') + g('title') + '»');
      this.sheet = null; this.toast(prop ? '🗳 Propuesta enviada' : '✓ Añadida'); return;
    }
    if (f === 'item') {
      var id = this.sheet.itemId, it = p.items[id], s2 = g('start'), e2 = g('end');
      if (e2 && !s2) { this.toast('Pon también la hora de inicio'); return; }
      var mineProp = it.status === 'proposed' && it.by === dev.userId;
      this.mutate(p.id, mineProp && !C.can(this.role(), 'edit') ? 'propose' : 'edit', function (d) {
        var x = d.items[id]; x.day = g('day'); x.start = s2; x.end = e2; x.note = g('note'); if (x.kind === 'custom') { x.title = g('title') || x.title; x.place = g('place'); }
      }, 'ha cambiado «' + it.title + '»');
      this.sheet = null; this.toast('✓ Guardado'); return;
    }
    if (f === 'comment') {
      var id3 = this.sheet.itemId, t = g('text'); if (!t) return;
      this.mutate(p.id, 'comment', function (d) { var cid = C.uid('c'); d.items[id3].comments[cid] = { id: cid, by: dev.userId, at: Date.now(), text: t.slice(0, 200) }; }, 'ha comentado en «' + p.items[id3].title + '»');
      return;
    }
    if (f === 'invite') {
      var r = sim.cloud.createInvite(dev.userId, p.id, g('role'));
      if (r.error) { this.toast(r.error); return; }
      this.sheet.invite = { token: r.token, role: g('role') }; schedule(); return;
    }
  };
  App.prototype.importFile = function (input) {
    var file = input.files && input.files[0], dev = this.dev, self = this;
    if (!file) return;
    var rd = new FileReader();
    rd.onload = function () {
      var ids = {}; Object.keys(dev.cache).forEach(function (k) { ids[k] = 1; });
      var r = C.parseImport(String(rd.result), dev.userId, ids);
      if (r.error) { self.toast('⚠ ' + r.error); return; }
      r.plans.forEach(function (p) { dev.cache[p.id] = { doc: p, base: null, baseRev: 0, pending: 1, conflicts: [] }; });
      dev.emit(); autoPush(dev);
      self.toast('⬆ ' + r.plans.length + ' planes importados como nuevos' + (r.skipped ? ' (' + r.skipped + ' no válidos)' : ''));
    };
    rd.readAsText(file);
  };
  App.prototype.mount = function (el) {
    var self = this;
    this.el = el;
    el.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-act]');
      if (!t || !el.contains(t) || t.tagName === 'SELECT' || t.tagName === 'INPUT') return;
      if (t.tagName === 'A' && t.getAttribute('href')) return;
      if (t.dataset.act === 'pick') { self.sheet = null; self.addEvent(t.dataset.plan, self.lastPickEv); return; }
      if (t.dataset.act === 'add-ev') self.lastPickEv = t.dataset.ev;
      if (t.dataset.act === 'pick-new') { self.act('pick-new', t, ev); return; }
      self.act(t.dataset.act, t, ev);
    });
    el.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.dataset.act === 'role') self.act('role', t, ev);
      if (t.dataset.act === 'import') self.importFile(t);
    });
    el.addEventListener('submit', function (ev) { var f = ev.target.closest('[data-form]'); if (f) self.submit(f, ev); });
    el.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && self.sheet) { self.sheet = null; schedule(); } });
  };
  App.prototype.render = function () {
    if (!this.el) return;
    var a = document.activeElement;
    // No repintar mientras se escribe en un formulario del panel (la sincronización periódica no debe borrar lo que tecleas)
    if (a && this.el.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'radio' && a.type !== 'file' && a.type !== 'search') return;
    var scroll = this.el.querySelector('.screen'), st = scroll ? scroll.scrollTop : 0, sh = this.el.querySelector('.sheet'), sst = sh ? sh.scrollTop : 0;
    var html = this.html();
    if (html === this.lastHtml) return;
    this.lastHtml = html; this.el.innerHTML = html;
    var ns = this.el.querySelector('.screen'); if (ns && this.lastScreen === this.screen + this.planId) ns.scrollTop = st;
    var nsh = this.el.querySelector('.sheet'); if (nsh && this.lastSheet === this.sheet) nsh.scrollTop = sst;
    else if (nsh) { var af = nsh.querySelector('[autofocus]') || nsh.querySelector('h3'); if (af) { if (af.tagName === 'H3') af.setAttribute('tabindex', '-1'); af.focus({ preventScroll: true }); } }
    this.lastScreen = this.screen + this.planId; this.lastSheet = this.sheet;
  };

  // ------------------------------------------------------------------ panel de simulación
  function panelHTML() {
    var devs = Object.keys(sim.devices).map(function (k) { return sim.devices[k]; }), wide = window.innerWidth >= 1000;
    var h = '<div class="sp-head"><h2>🧪 Panel de simulación</h2><button type="button" class="sp-x" data-p="close" aria-label="Cerrar panel">✕</button></div>' +
      '<p class="sp-safe">Datos ficticios · todo en memoria · sin Supabase, sin red, sin credenciales.</p>';
    h += '<section><h3>Dispositivos</h3>' + devs.map(function (d) {
      var shown = visible.indexOf(d.id) >= 0;
      return '<div class="sp-dev' + (shown ? ' on' : '') + '"><div class="sp-dev-h"><b>' + esc(d.icon + ' ' + d.name) + '</b><span>' + esc(d.userId ? user(d.userId).name : 'sin sesión') + '</span></div>' +
        '<div class="sp-dev-r"><label class="sw"><input type="checkbox" data-p="online" data-dev="' + d.id + '"' + (d.online ? ' checked' : '') + '><span>' + (d.online ? 'Con conexión' : 'Sin conexión') + '</span></label>' +
        '<span class="sp-st sp-st-' + SYNC[d.syncState()][2] + '">' + esc(SYNC[d.syncState()][1]) + (d.pendingCount() ? ' · ' + d.pendingCount() : '') + '</span></div>' +
        '<div class="sp-dev-b"><button type="button" data-p="show" data-dev="' + d.id + '">' + (wide ? (shown ? '👁 Visible' : 'Mostrar') : (active === d.id ? '👁 En pantalla' : 'Ver este')) + '</button>' +
        '<button type="button" data-p="sync" data-dev="' + d.id + '"' + (d.online && d.userId ? '' : ' disabled') + '>⟳ Sincronizar</button></div></div>';
    }).join('') + '</section>';
    h += '<section><h3>«Servidor» simulado</h3><label class="sw"><input type="checkbox" data-p="auto"' + (autoSync ? ' checked' : '') + '><span>Sincronización automática y en tiempo real</span></label>' +
      '<div class="sp-row"><button type="button" data-p="fail">⚠ Fallar la próxima sincronización</button>' + (sim.cloud.failNext ? '<span class="tag tag-hot">fallará ×' + sim.cloud.failNext + '</span>' : '') + '</div>' +
      '<details><summary>Registro del servidor (' + sim.cloud.requests + ' peticiones)</summary><ul class="sp-log">' + sim.cloud.log.slice(0, 12).map(function (l) { return '<li>' + esc(l.text) + '</li>'; }).join('') + '</ul></details></section>';
    h += '<section><h3>Escenarios guiados</h3><p class="sp-fine">Pulsa uno para prepararlo (reinicia la demo). Sigue los pasos a mano en el móvil o con «Siguiente paso».</p><ol class="sp-sc">' + D.SCENARIOS.map(function (sc) {
      var on = scen && scen.id === sc.id;
      var s = '<li class="' + (on ? 'on' : '') + '"><button type="button" class="sp-sc-b" data-p="scenario" data-id="' + sc.id + '"><b>' + sc.id + '. ' + esc(sc.title) + '</b><span>' + esc(sc.goal) + '</span></button>';
      if (on) {
        s += '<ol class="sp-steps">' + sc.steps.map(function (st, k) { return '<li class="' + (k < scen.step ? 'done' : k === scen.step ? 'cur' : '') + '">' + esc(st.text) + '</li>'; }).join('') + '</ol>';
        if (scen.step < sc.steps.length) s += '<div class="sp-row"><button type="button" class="pri" data-p="next">Siguiente paso ▶</button><button type="button" data-p="all">Hasta el final ⏭</button></div>';
        else s += '<ul class="sp-checks">' + sc.check(sim).map(function (c) { return '<li class="' + (c.ok ? 'ok' : 'ko') + '">' + (c.ok ? '✓ ' : '✗ ') + esc(c.label) + '</li>'; }).join('') + '</ul>';
      }
      return s + '</li>';
    }).join('') + '</ol></section>';
    return h + '<button type="button" class="sp-reset" data-p="reset">↺ Reiniciar la demo</button>';
  }
  function panelAct(t) {
    var a = t.dataset.p, d = sim.devices[t.dataset.dev];
    if (a === 'close') { panelOpen = false; }
    else if (a === 'online') { d.setOnline(t.checked); if (t.checked) autoPush(d); apps[d.id].toast(t.checked ? '📶 Conexión recuperada' : '✈︎ Sin conexión: puedes seguir usando la app'); }
    else if (a === 'show') {
      if (window.innerWidth >= 1000) { if (visible.indexOf(d.id) >= 0) { if (visible.length > 1) visible = visible.filter(function (x) { return x !== d.id; }); } else visible = [visible[visible.length - 1], d.id].slice(-2); }
      else { active = d.id; panelOpen = false; }
    }
    else if (a === 'sync') { d.status = 'syncing'; d.emit(); setTimeout(function () { d.sync(); }, 500); }
    else if (a === 'auto') autoSync = t.checked;
    else if (a === 'fail') sim.cloud.failNext += 1;
    else if (a === 'reset') { scen = null; visible = ['alex-phone']; active = 'alex-phone'; boot(); return; }
    else if (a === 'scenario') {
      var sc = D.SCENARIOS.filter(function (x) { return x.id === +t.dataset.id; })[0];
      if (scen && scen.id === sc.id) return;
      boot(); scen = { id: sc.id, step: 0 }; autoSync = false;
      visible = sc.devices.slice(0, 2); active = sc.steps[0].who; focusFor(sc.steps[0]);
    }
    else if (a === 'next' || a === 'all') {
      var s2 = D.SCENARIOS.filter(function (x) { return x.id === scen.id; })[0];
      do {
        var st = s2.steps[scen.step];
        try { st.run(sim); } catch (e) { apps[st.who].toast('⚠ ' + e.message); }
        scen.step++;
        focusFor(st);
      } while (a === 'all' && scen.step < s2.steps.length);
      if (scen.step >= s2.steps.length) { autoSync = true; if (sim.showPublic) { apps['alex-phone'].publicToken = sim.showPublic; apps['alex-phone'].screen = 'public'; sim.showPublic = null; } }
      else if (window.innerWidth < 1000) active = s2.steps[scen.step].who;
    }
    renderAll();
  }
  // Tras cada paso, cada móvil enseña la pantalla que toca (el plan del escenario)
  function focusFor(st) {
    if (window.innerWidth < 1000) active = st.who;
    else if (visible.indexOf(st.who) < 0) visible = [visible[0], st.who];
    Object.keys(apps).forEach(function (k) {
      var app = apps[k], dev = sim.devices[k]; if (!dev.userId) return;
      var names = { 1: 'Fin de semana en Vitoria', 2: 'Escapada a Bilbao', 3: 'Navidad con los primos', 4: 'Puente con Marta', 5: 'Navidad con los primos', 6: 'Sábado a tope', 7: 'Navidad con los primos', 8: 'Navidad con los primos' };
      var p = D.helpers.planByName(dev, names[scen.id]);
      if (p && !p.deletedAt) { app.planId = p.id; app.screen = 'plan'; app.sheet = null; app.tab = scen.id === 4 && k === 'alex-phone' && scen.step === 4 ? 'proposals' : 'itinerary'; }
      else if (p && p.deletedAt) { app.screen = 'account'; app.sheet = null; }
      if (scen.id === 5 && dev.conflictCount()) { var e = Object.keys(dev.cache).filter(function (x) { return dev.cache[x].conflicts.length; })[0]; app.sheet = { type: 'conflicts', planId: e, title: 'Conflicto' }; }
      if (scen.id === 6 && p && scen.step === 2) app.sheet = { type: 'insights', title: 'Asistente' };
    });
  }

  function renderAll() {
    var wide = window.innerWidth >= 1000, show = wide ? visible : [active];
    var stage = $('stage');
    stage.className = 'stage n' + show.length;
    Object.keys(apps).forEach(function (k) {
      var wrap = $('ph-' + k);
      if (!wrap) { wrap = document.createElement('div'); wrap.id = 'ph-' + k; wrap.className = 'phone'; var inner = document.createElement('div'); inner.className = 'app'; wrap.appendChild(inner); stage.appendChild(wrap); apps[k].mount(inner); }
      wrap.hidden = show.indexOf(k) < 0;
      wrap.style.order = show.indexOf(k);
      if (!wrap.hidden) apps[k].render();
    });
    var pn = $('panel'), a = document.activeElement, keepFocus = a && pn.contains(a) && a.dataset ? a.dataset.p + (a.dataset.dev || '') + (a.dataset.id || '') : null;
    var ph = panelHTML();
    if (ph !== pn.dataset.last) {
      pn.innerHTML = ph; pn.dataset.last = ph;
      if (keepFocus) { var back = pn.querySelector('[data-p="' + a.dataset.p + '"]' + (a.dataset.dev ? '[data-dev="' + a.dataset.dev + '"]' : '') + (a.dataset.id ? '[data-id="' + a.dataset.id + '"]' : '')); if (back) back.focus({ preventScroll: true }); }
    }
    pn.classList.toggle('open', panelOpen);
    $('panelBtn').setAttribute('aria-expanded', String(panelOpen));
    $('panelBtn').innerHTML = '🧪 <span>' + (scen ? 'Escenario ' + scen.id : 'Simulación') + '</span>' + (sim.devices[active].syncState() !== 'synced' && !wide ? '<i>' + esc(SYNC[sim.devices[active].syncState()][0]) + '</i>' : '');
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('panel').addEventListener('click', function (ev) { var t = ev.target.closest('[data-p]'); if (t && t.tagName !== 'INPUT') panelAct(t); });
    $('panel').addEventListener('change', function (ev) { var t = ev.target.closest('[data-p]'); if (t && t.tagName === 'INPUT') panelAct(t); });
    $('panelBtn').addEventListener('click', function () { panelOpen = !panelOpen; renderAll(); });
    var w = window.innerWidth;
    window.addEventListener('resize', function () { if ((window.innerWidth >= 1000) !== (w >= 1000)) { w = window.innerWidth; renderAll(); } });
    setInterval(schedule, 15000);  // «hace X min»
    boot();
  });
  window.PlanikaDemoUI = { sim: function () { return sim; }, apps: function () { return apps; }, render: renderAll, panelAct: panelAct };
})();
