/* Planika: tu cuenta y la sincronización de «Mis planes», favoritos y preferencias entre dispositivos.
 *
 * - Todo se guarda primero en el navegador (como siempre) y después se sube a la nube (Supabase, en la UE).
 * - La copia en la nube la activa cada persona: hasta que pulsa «Activar la copia en la nube» o entra con su correo
 *   no se crea ninguna cuenta ni sale nada del navegador. Al activarla se crea una cuenta ANÓNIMA (no pide nada).
 *   Para usar tus planes en otro móvil se le añade un correo; entras con el enlace que llega o con el código de 6
 *   cifras (este sirve también en la app de la pantalla de inicio del iPhone, que no abre los enlaces del correo).
 * - Cada plan lleva versión. El servidor solo guarda si partes de su última versión; si no, devuelve lo que hay y aquí
 *   se juntan los cambios (fusión a tres bandas). Si los dos cambian lo mismo se queda lo de este dispositivo, y lo
 *   otro sigue en las versiones anteriores del plan: nunca se pierde nada en silencio.
 * - Borrar un plan lo manda a la papelera (30 días). Las versiones anteriores de cada plan se pueden restaurar.
 * - Sin conexión no pasa nada: los cambios esperan y se suben al volver.
 *
 * app.js le da acceso a sus datos con PlanikaSync.init({...}) y le avisa de cada cambio (touch, fav, removed).
 * Las funciones puras (fusión, comparación) se exportan para las pruebas (tests/js/).
 */
(function (root) {
  'use strict';
  var API = root.PLANIKA_SUPABASE_URL || 'https://rqjrrdtdscvcimwzrwxj.supabase.co';
  var KEY = root.PLANIKA_SUPABASE_KEY || 'sb_publishable_1gASlwY1wubC872dD5SJMw_4txaahRF';  // clave pública (RLS)
  var LS_AUTH = 'planika_auth', LS_SYNC = 'planika_sync', LS_MAIL = 'planika_auth_mail', LS_ON = 'planika_cloud';
  var ls = (function () { try { return root.localStorage; } catch (e) { return null; } })();
  // Lo que admite cada plan en la nube (_user_plan_valid en supabase/migrations/…_cuentas_mis_planes.sql)
  var LIMIT = { i: 40, o: 20 };
  var REJECTED = { 400: 1, 413: 1, 422: 1 };  // el servidor no acepta ese plan (validación, tamaño, tope)

  // ---------------------------------------------------------------- utilidades puras
  function stable(x) {
    if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
    if (x && typeof x === 'object') return '{' + Object.keys(x).sort().filter(function (k) { return x[k] !== undefined; })
      .map(function (k) { return JSON.stringify(k) + ':' + stable(x[k]); }).join(',') + '}';
    return JSON.stringify(x === undefined ? null : x);
  }
  function same(a, b) { return stable(a) === stable(b); }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function hash(s) { var h = 5381; s = String(s); for (var k = 0; k < s.length; k++) h = (h * 33 + s.charCodeAt(k)) | 0; return (h >>> 0).toString(36); }
  // Id estable de un plan propio que llega sin id (planes guardados antes de esto o de una versión anterior de la web)
  function noteId(o, k, seen) {
    var id = 'n' + hash([o.d, o.t || '', o.f || '', o.x].join('|'));
    if (seen) { while (seen[id]) id += k; seen[id] = 1; }
    return id;
  }
  function withNoteIds(p) {
    var seen = {};
    (p.o || []).forEach(function (o, k) {
      if (typeof o.id === 'string' && /^[\w-]{1,16}$/.test(o.id) && !seen[o.id]) seen[o.id] = 1;
      else o.id = noteId(o, k, seen);
    });
    return p;
  }
  // Lo que viaja a la nube: el plan tal y como lo guarda la web
  function body(p) { var q = clone(p); withNoteIds(q); return q; }
  function isEmpty(p) { return !(p.i && p.i.length) && !(p.o && p.o.length) && !String(p.n || '').trim(); }

  // Fusión a tres bandas de un plan. base: lo último sincronizado; mine: lo de este dispositivo; theirs: lo de la nube.
  // Devuelve { plan, conflicts, over }: conflicts cuenta lo que cambió en los dos lados de forma distinta (se queda
  // «mine»); over ({ i, o }) avisa de que la unión pasa de lo que admite la nube. No se recorta nada: quien llama decide.
  function pick(b, m, t, out, key) {
    if (same(m, b)) { out.v = t; return; }
    if (same(t, b) || same(m, t)) { out.v = m; return; }
    out.v = m; out.c += 1;
  }
  function mergePlan(base, mine, theirs) {
    base = base ? withNoteIds(clone(base)) : { i: [], o: [] };
    mine = withNoteIds(clone(mine)); theirs = withNoteIds(clone(theirs));
    var out = clone(theirs), acc = { c: 0, v: null };
    // nombre y bloqueo: valor a valor
    pick(base.n || '', mine.n || '', theirs.n || '', acc); out.n = acc.v;
    pick(!!base.lk, !!mine.lk, !!theirs.lk, acc); if (acc.v) out.lk = true; else delete out.lk;
    // plan compartido en vivo: id, clave y estado de sincronización van juntos; manda la versión más alta
    if (mine.s || theirs.s) {
      var src = !theirs.s ? mine : !mine.s ? theirs : (mine.v || 0) >= (theirs.v || 0) ? mine : theirs;
      ['s', 'v', 'h', 'k', 'ow', 'st', 'lq'].forEach(function (k) { if (src[k] !== undefined) out[k] = src[k]; else delete out[k]; });
      if (!out.k && (mine.k || theirs.k) && (mine.s === theirs.s)) out.k = mine.k || theirs.k;  // la clave de dueño no se pierde
    }
    // planes de la agenda: id → día
    var bi = {}, mi = {}, ti = {}, keys = {}, order = [];
    (base.i || []).forEach(function (x) { bi[x[0]] = x[1]; });
    (mine.i || []).forEach(function (x) { mi[x[0]] = x[1]; if (!keys[x[0]]) { keys[x[0]] = 1; order.push(x[0]); } });
    (theirs.i || []).forEach(function (x) { ti[x[0]] = x[1]; if (!keys[x[0]]) { keys[x[0]] = 1; order.push(x[0]); } });
    Object.keys(bi).forEach(function (k) { if (!keys[k]) { keys[k] = 1; order.push(k); } });
    out.i = [];
    order.forEach(function (id) {
      var b = bi[id], m = mi[id], t = ti[id];
      if (b === undefined) { out.i.push([id, m !== undefined ? m : t]); if (m !== undefined && t !== undefined && m !== t) acc.c += 1; return; }
      if (m === undefined && t === undefined) return;
      if (m === undefined) { if (t !== b) { out.i.push([id, t]); acc.c += 1; } return; }  // quitado aquí, cambiado allí: se conserva
      if (t === undefined) { if (m !== b) { out.i.push([id, m]); acc.c += 1; } return; }
      pick(b, m, t, acc); out.i.push([id, acc.v]);
    });
    // planes propios: por id; si los dos cambian el mismo, se guardan los dos
    var bo = {}, mo = {}, to = {}, okeys = {}, oorder = [];
    (base.o || []).forEach(function (x) { bo[x.id] = x; });
    (mine.o || []).forEach(function (x) { mo[x.id] = x; if (!okeys[x.id]) { okeys[x.id] = 1; oorder.push(x.id); } });
    (theirs.o || []).forEach(function (x) { to[x.id] = x; if (!okeys[x.id]) { okeys[x.id] = 1; oorder.push(x.id); } });
    out.o = [];
    oorder.forEach(function (id) {
      var b = bo[id], m = mo[id], t = to[id];
      if (!b) { out.o.push(m || t); if (m && t && !same(m, t)) { var c = clone(t); c.id = id + 'b'; out.o.push(c); acc.c += 1; } return; }
      if (!m) { if (!same(t, b)) { out.o.push(t); acc.c += 1; } return; }
      if (!t) { if (!same(m, b)) { out.o.push(m); acc.c += 1; } return; }
      if (same(m, b)) { out.o.push(t); return; }
      if (same(t, b) || same(m, t)) { out.o.push(m); return; }
      out.o.push(m); var c2 = clone(t); c2.id = id + 'b'; out.o.push(c2); acc.c += 1;
    });
    out.id = mine.id || theirs.id;
    var over = out.i.length > LIMIT.i || out.o.length > LIMIT.o ? { i: out.i.length, o: out.o.length } : null;
    return { plan: out, conflicts: acc.c, over: over };
  }

  // ---------------------------------------------------------------- estado guardado
  function load(k, def) { try { var v = JSON.parse(ls.getItem(k) || 'null'); return v == null ? def : v; } catch (e) { return def; } }
  function save(k, v) { try { if (v == null) ls.removeItem(k); else ls.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } }
  var auth = load(LS_AUTH, null);  // { at, rt, exp, uid, email, anon }
  var st = load(LS_SYNC, null);
  // bad: planes que no se han podido guardar en la última vuelta ({ id: { kind: 'rejected'|'limit'|'over', code, msg } })
  function freshState(uid) { return { uid: uid || null, plans: {}, del: {}, bad: {}, fav: { add: {}, rem: {} }, favSeeded: false, prefsDirty: false, prefsAt: null, trash: [], last: 0, off: 0 }; }
  if (!st || typeof st !== 'object' || !st.plans) st = freshState(auth && auth.uid);
  if (!st.bad || typeof st.bad !== 'object') st.bad = {};
  // Estado guardado por versiones anteriores: un baseline con «bad» era un plan RECHAZADO que se apuntó como si la nube
  // lo tuviera. Se quita, para que vuelva a contar como pendiente (sin baseline se junta con lo de la nube sin perder nada).
  Object.keys(st.plans).forEach(function (id) { if (st.plans[id] && st.plans[id].bad) delete st.plans[id]; });
  var on = !!load(LS_ON, false);  // la persona ha activado la copia en la nube (o ha entrado con su correo)
  function setOn(v) { on = !!v; save(LS_ON, on ? 1 : null); }
  function keep() { save(LS_SYNC, st); }
  function keepAuth() { save(LS_AUTH, auth); }

  var H = null;  // ganchos de app.js
  var status = { state: 'local', busy: false, error: '', last: 0 };
  var timer = null, busy = false, again = false, listeners = [];
  function emit() { status.email = auth && !auth.anon ? auth.email : ''; status.anon = !!(auth && auth.anon); status.signed = !!auth; status.on = on || !!auth;
    status.last = st.last; status.trash = st.trash || []; status.pending = pending(); status.problem = problem();
    listeners.forEach(function (fn) { try { fn(status); } catch (e) { /* */ } }); }
  function setState(s, err) { status.state = s; status.error = err || ''; emit(); }

  // ---------------------------------------------------------------- red
  function http(method, path, bodyObj, token) {
    var h = { apikey: KEY, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(API + path, { method: method, headers: h, body: bodyObj === undefined ? undefined : JSON.stringify(bodyObj) }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) { var e = new Error((j && (j.msg || j.message || j.error_description || j.error)) || 'HTTP ' + r.status); e.status = r.status; e.code = j && (j.error_code || j.code); throw e; }
        return j;
      });
    });
  }
  function adopt(s) {
    var u = s.user || {};
    auth = { at: s.access_token, rt: s.refresh_token, exp: Date.now() + (s.expires_in || 3600) * 1000, uid: u.id, email: u.email || '', anon: !!u.is_anonymous };
    if (auth.anon && auth.email) auth.anon = false;
    keepAuth();
    return auth;
  }
  function token() {
    if (!auth) return Promise.resolve(null);
    if (auth.exp - 60000 > Date.now()) return Promise.resolve(auth.at);
    return http('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: auth.rt }).then(function (s) { adopt(s); return auth.at; }, function (e) {
      if (e.status >= 400 && e.status < 500) {  // sesión caducada o revocada
        var was = auth; auth = null; keepAuth();
        if (was && !was.anon) st.lost = was.email;  // con correo: hay que volver a entrar (no se crea otra cuenta)
        else st = freshState(null);                   // anónima: se crea otra y se sube todo lo de aquí
        keep();
        return null;
      }
      throw e;
    });
  }
  function rpc(fn, args) { return token().then(function (t) { if (!t) { var e = new Error('sin sesión'); e.status = 401; throw e; } return http('POST', '/rest/v1/rpc/' + fn, args || {}, t); }); }
  function device() {
    var ua = (root.navigator && navigator.userAgent) || '', os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Navegador';
    var standalone = root.matchMedia && matchMedia('(display-mode: standalone)').matches;
    return os + (standalone ? ' · app' : '');
  }

  // ---------------------------------------------------------------- qué hay pendiente
  function localPlans() { return H ? H.getPlans() : []; }
  function dirtyPlans() {
    return localPlans().filter(function (p) { var b = st.plans[p.id]; return !isEmpty(p) && (!b || !same(body(p), b.d)); });
  }
  function pending() {
    if (!H) return 0;
    return dirtyPlans().length + Object.keys(st.del).length + Object.keys(st.fav.add).length + Object.keys(st.fav.rem).length + (st.prefsDirty ? 1 : 0);
  }
  // El primer plan que no se ha podido guardar (para enseñarlo), o null
  function problem() {
    var id = Object.keys(st.bad || {})[0]; if (!id) return null;
    var b = st.bad[id], p = localPlans().filter(function (x) { return x.id === id; })[0];
    return { id: id, kind: b.kind, code: b.code || 0, msg: b.msg || '', name: p ? String(p.n || '') : '', i: b.i, o: b.o };
  }

  // ---------------------------------------------------------------- sincronizar
  function ensureSession() {
    if (auth) return Promise.resolve(auth);
    if (st.lost) return Promise.resolve(null);
    if (!on) return Promise.resolve(null);  // sin activar la copia en la nube no se crea nada
    if (st.off && st.off > Date.now()) return Promise.resolve(null);
    return http('POST', '/auth/v1/signup', { data: {} }).then(function (s) {
      adopt(s); bindAccount(auth.uid); return auth;
    }, function (e) {
      if (e.status >= 400 && e.status < 500 && e.status !== 429) { st.off = Date.now() + 12 * 3600e3; keep(); }  // cuentas anónimas desactivadas
      throw e;
    });
  }
  // Al estrenar cuenta (o cambiar a otra) todo lo de este dispositivo se sube y se junta con lo que ya tuviera
  function bindAccount(uid) {
    var prev = st;
    st = freshState(uid);
    st.prefsDirty = !!(H && H.getPrefs());
    (H ? H.getFavs() : []).forEach(function (id) { st.fav.add[id] = 1; });
    if (prev && prev.orphan) st.orphan = prev.orphan;
    keep();
  }
  var forced = false;
  function schedule(ms, force) {
    clearTimeout(timer);
    forced = forced || !!force;
    timer = setTimeout(function () { var f = forced; forced = false; run(f); }, ms == null ? 1500 : ms);
  }
  // force: traer también lo de otros dispositivos aunque aquí no haya nada pendiente
  function run(force) {
    if (!H) return Promise.resolve();
    if (!auth && !on && !st.lost) { if (status.state !== 'local') setState('local'); return Promise.resolve(); }  // copia en la nube sin activar: nada sale de aquí
    if (!force && auth && !st.lost && !pending() && Date.now() - st.last < 30000) return Promise.resolve();  // nada que subir
    if (busy) { again = true; return Promise.resolve(); }
    if (root.navigator && navigator.onLine === false) { setState(auth ? 'offline' : 'local'); return Promise.resolve(); }
    busy = true; status.busy = true;
    setState('syncing');
    return ensureSession().then(function (a) {
      if (!a) return null;
      return rpc('my_sync').then(apply);
    }).then(function (did) {
      busy = false; status.busy = false;
      if (st.lost) setState('relogin');
      else if (!auth) setState(st.off > Date.now() ? 'off' : 'local');
      else {
        st.last = Date.now(); keep();
        // Solo «guardado» si la nube lo tiene todo: con planes rechazados o que no caben, o con algo aún por subir, no
        var pb = problem();
        if (pb) setState(pb.kind === 'limit' ? 'conflict' : 'rejected', pb.msg);
        else setState(pending() ? 'pending' : 'synced');
      }
      if (again) { again = false; schedule(300, true); }
      return cleanupOrphan().then(function () { return did; });
    }, function (e) {
      busy = false; status.busy = false;
      var offline = !e.status;  // error de red
      if (!auth && st.off > Date.now()) setState('off');
      else setState(offline ? (auth ? 'offline' : 'local') : 'error', e.message);
      schedule(offline ? 30000 : 60000, true);
    });
  }
  // Con lo que hay en la nube (r) y lo de aquí: decide qué baja, qué sube y qué se fusiona
  function apply(r) {
    var server = {}, changed = false, merged = 0, jobs = [];
    var local = localPlans().map(clone), byId = {};
    local.forEach(function (p) { byId[p.id] = p; });
    st.trash = [];
    st.bad = {};  // se vuelve a intentar todo lo pendiente; lo que siga sin entrar se anota otra vez
    (r.plans || []).forEach(function (sp) {
      server[sp.id] = sp;
      var b = st.plans[sp.id], l = byId[sp.id];
      if (sp.deleted_at) {
        st.trash.push({ id: sp.id, n: sp.data.n || '', v: sp.version, at: sp.deleted_at, size: (sp.data.i || []).length + (sp.data.o || []).length });
        if (l && b && same(body(l), b.d) && !st.del[sp.id]) { delete byId[sp.id]; changed = true; }  // borrado en otro dispositivo
        else if (l && !st.del[sp.id]) jobs.push({ id: sp.id, data: body(l), base: sp.version });   // cambiado aquí después: se recupera
        delete st.del[sp.id];
        st.plans[sp.id] = { v: sp.version, d: sp.data, x: true };
        return;
      }
      if (st.del[sp.id]) {  // borrado aquí
        if (b && b.v === sp.version) jobs.push({ id: sp.id, data: sp.data, base: sp.version, del: true });
        else { byId[sp.id] = clone(sp.data); changed = true; delete st.del[sp.id]; }  // pero lo cambiaron en otro sitio: vuelve
        return;
      }
      if (!l) {  // nuevo en otro dispositivo (o en la cuenta a la que acabas de entrar)
        if (!isEmpty(sp.data)) { byId[sp.id] = clone(sp.data); changed = true; }
        st.plans[sp.id] = { v: sp.version, d: sp.data };
        return;
      }
      var mine = body(l);
      if (b && b.v === sp.version) { if (!same(mine, b.d)) jobs.push({ id: sp.id, data: mine, base: sp.version }); return; }
      if (b && same(mine, b.d)) { byId[sp.id] = clone(sp.data); st.plans[sp.id] = { v: sp.version, d: sp.data }; changed = true; return; }
      if (same(mine, sp.data)) { st.plans[sp.id] = { v: sp.version, d: sp.data }; return; }
      var m = mergePlan(b ? b.d : null, mine, sp.data);
      if (m.over) {
        // La unión no cabe en la nube: no se recorta ni se sube. Aquí se queda lo de este dispositivo y en la nube lo que
        // hay; el baseline no cambia, así que sigue pendiente hasta que el plan quepa (quitando algo) y se junte.
        st.bad[sp.id] = { kind: 'limit', msg: 'too_big', i: m.over.i, o: m.over.o };
        return;
      }
      merged += m.conflicts ? 1 : 0;
      byId[sp.id] = m.plan; changed = true;
      jobs.push({ id: sp.id, data: m.plan, base: sp.version });
    });
    // lo que solo está aquí
    Object.keys(byId).forEach(function (id) {
      if (server[id]) return;
      var p = byId[id];
      if (isEmpty(p)) return;
      jobs.push({ id: id, data: body(p), base: 0 });
    });
    Object.keys(st.del).forEach(function (id) { if (!server[id]) delete st.del[id]; });
    var list = local.filter(function (p) { return byId[p.id]; }).map(function (p) { return byId[p.id]; });
    Object.keys(byId).forEach(function (id) { if (!local.some(function (p) { return p.id === id; })) list.push(byId[id]); });
    if (changed) H.setPlans(list, { merged: merged });
    return pushAll(jobs).then(function (more) {
      return syncFavs(r).then(function () { return syncPrefs(r); }).then(function () {
        keep();
        if (more) again = true;
        return changed;
      });
    });
  }
  function pushAll(jobs) {
    var more = false;
    return jobs.reduce(function (pr, j) {
      return pr.then(function () {
        // Lo que no cabe en la nube ni se envía (el servidor lo rechazaría): se queda aquí, pendiente y con su aviso
        if (!j.del && ((j.data.i || []).length > LIMIT.i || (j.data.o || []).length > LIMIT.o)) {
          st.bad[j.id] = { kind: 'over', i: (j.data.i || []).length, o: (j.data.o || []).length, msg: 'too_big' };
          return;
        }
        return rpc('user_plan_save', { p_id: j.id, p_data: j.data, p_base: j.base, p_deleted: !!j.del, p_device: device() }).then(function (rows) {
          var x = rows && rows[0]; if (!x) return;
          if (x.ok) { st.plans[j.id] = { v: x.plan_version, d: x.plan_data, x: !!x.plan_deleted_at }; if (j.del) delete st.del[j.id]; delete st.bad[j.id]; }
          else more = true;  // alguien guardó entre medias: en la próxima vuelta se fusiona
        }, function (e) {
          // Plan que el servidor no acepta (validación, tamaño, tope de planes…). El baseline NO cambia: sigue siendo lo
          // último que aceptó la nube, así que el cambio sigue pendiente, no se da por guardado y se reintenta en la
          // próxima vuelta (o al tocar «Sincronizar ahora»). Lo de este dispositivo no se toca.
          if (REJECTED[e.status]) st.bad[j.id] = { kind: 'rejected', code: e.status, msg: e.message || '' };
          else throw e;  // red o servidor: la vuelta entera falla y se reintenta (como antes)
        });
      });
    }, Promise.resolve()).then(function () { return more; });
  }
  function syncFavs(r) {
    var add = Object.keys(st.fav.add), rem = Object.keys(st.fav.rem);
    var done = function (list) {
      add.forEach(function (id) { delete st.fav.add[id]; }); rem.forEach(function (id) { delete st.fav.rem[id]; });
      // lo tocado mientras tanto se respeta (se subirá en la próxima vuelta)
      var set = {}; (list || []).forEach(function (id) { set[id] = 1; });
      Object.keys(st.fav.add).forEach(function (id) { set[id] = 1; }); Object.keys(st.fav.rem).forEach(function (id) { delete set[id]; });
      var next = Object.keys(set), cur = H.getFavs();
      if (!same(cur.slice().sort(), next.slice().sort())) H.setFavs(next);
    };
    if (!add.length && !rem.length) { done(r.favorites); return Promise.resolve(); }
    return rpc('my_favorites_apply', { p_add: add, p_remove: rem }).then(done);
  }
  function syncPrefs(r) {
    if (st.prefsDirty) return rpc('my_prefs_save', { p_prefs: H.getPrefs() }).then(function (at) { st.prefsDirty = false; st.prefsAt = at; });
    if (r.prefs_at && r.prefs_at !== st.prefsAt) { st.prefsAt = r.prefs_at; if (!same(r.prefs || null, H.getPrefs() || null)) H.setPrefs(r.prefs || null); }
    return Promise.resolve();
  }
  // Al entrar en una cuenta con correo desde un dispositivo que ya tenía una anónima: la anónima sobra y se borra
  function cleanupOrphan() {
    var o = st.orphan; if (!o || !o.rt) return Promise.resolve();
    return http('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: o.rt }).then(function (s) {
      return http('POST', '/rest/v1/rpc/delete_my_account', {}, s.access_token);
    }).then(function () { delete st.orphan; keep(); }, function (e) { if (e.status >= 400 && e.status < 500) { delete st.orphan; keep(); } });
  }

  // ---------------------------------------------------------------- correo: enlace o código
  var SITE = (root.location ? location.origin + '/' : 'https://planikaapp.com/');
  function askEmail(email) {
    email = String(email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Promise.reject(new Error('email'));
    var go = function () {
      if (auth && auth.anon) {  // la cuenta anónima recibe un correo: es la misma cuenta, ahora recuperable
        return token().then(function (t) {
          return http('PUT', '/auth/v1/user?redirect_to=' + encodeURIComponent(SITE), { email: email }, t);
        }).then(function () { return 'email_change'; }, function (e) {
          if (e.status === 422 || e.code === 'email_exists') return otp();  // ese correo ya tiene cuenta: entrar en ella
          throw e;
        });
      }
      return otp();
    };
    var otp = function () { return http('POST', '/auth/v1/otp?redirect_to=' + encodeURIComponent(SITE), { email: email, create_user: true }).then(function () { return 'email'; }); };
    return go().then(function (type) { save(LS_MAIL, { email: email, type: type, at: Date.now() }); return type; });
  }
  function pendingEmail() { var m = load(LS_MAIL, null); return m && Date.now() - m.at < 3600e3 ? m : null; }
  function verifyCode(code) {
    var m = pendingEmail();
    code = String(code || '').replace(/\D/g, '');
    if (!m || code.length < 6) return Promise.reject(new Error('code'));
    return http('POST', '/auth/v1/verify', { type: m.type, email: m.email, token: code }).then(function (s) { save(LS_MAIL, null); return enter(s); });
  }
  function enter(s) {
    if (!s || !s.access_token) return Promise.reject(new Error('sesión'));
    var prev = auth;
    adopt(s); setOn(true);
    if (!prev || prev.uid !== auth.uid) {
      var orphan = prev && prev.anon ? { rt: prev.rt } : null;
      bindAccount(auth.uid);
      if (orphan) { st.orphan = orphan; keep(); }
    }
    delete st.lost; keep();
    emit();
    return run(true).then(function () { return auth; });
  }
  // Vuelta desde el enlace del correo: #access_token=…&refresh_token=…&type=magiclink|signup|email_change
  // Se lee (y se quita de la dirección) al cargar, antes de que app.js reescriba la URL; se usa en init()
  var LINK = (function () {
    if (!root.location || !/access_token=|error_description=/.test(location.hash)) return null;
    var q = new URLSearchParams(location.hash.slice(1));
    try { root.history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* */ }
    if (q.get('error_description')) return { error: q.get('error_description') };
    return { at: q.get('access_token'), rt: q.get('refresh_token'), exp: +q.get('expires_in') || 3600, type: q.get('type') || '' };
  })();
  function fromLink() {
    return http('GET', '/auth/v1/user', undefined, LINK.at).then(function (u) {
      save(LS_MAIL, null);
      return enter({ access_token: LINK.at, refresh_token: LINK.rt, expires_in: LINK.exp, user: u });
    });
  }

  // ---------------------------------------------------------------- versiones y papelera
  function planHistory(id) { return rpc('user_plan_history', { p_id: id }); }
  function restore(id, version) {
    return rpc('user_plan_restore', { p_id: id, p_version: version, p_device: device() }).then(function (rows) {
      var x = rows && rows[0]; if (!x) throw new Error('restore');
      st.plans[id] = { v: x.plan_version, d: x.plan_data };
      st.trash = (st.trash || []).filter(function (t) { return t.id !== id; });
      delete st.del[id]; keep();
      var list = localPlans().filter(function (p) { return p.id !== id; }).concat([clone(x.plan_data)]);
      H.setPlans(list, { restored: id });
      emit();
      return x.plan_data;
    });
  }

  // ---------------------------------------------------------------- cerrar sesión y borrar cuenta
  function signOut() {
    var t = auth && auth.at;
    var end = function () { auth = null; keepAuth(); setOn(false); st = freshState(null); keep(); save(LS_MAIL, null); H.setPlans([], { wiped: true }); H.setFavs([]); H.setPrefs(null); setState('local'); };
    return (t ? http('POST', '/auth/v1/logout?scope=local', {}, t).catch(function () {}) : Promise.resolve()).then(end);
  }
  function deleteAccount() {
    return rpc('delete_my_account', {}).then(function () { auth = null; keepAuth(); setOn(false); st = freshState(null); keep(); H.setPlans([], { wiped: true }); H.setFavs([]); H.setPrefs(null); setState('local'); });
  }

  // ---------------------------------------------------------------- lo que usa app.js
  var api = {
    init: function (hooks) {
      H = hooks;
      if (root.addEventListener) {
        root.addEventListener('online', function () { schedule(500, true); });
        root.addEventListener('offline', function () { setState(auth ? 'offline' : 'local'); });
        // Lo de otros dispositivos se trae al volver a la web (pestaña o app), no cada pocos segundos
        var back = function () { if (auth && Date.now() - st.last > 60000) schedule(300, true); };
        document.addEventListener('visibilitychange', function () { if (!document.hidden) back(); });
        root.addEventListener('focus', back);
      }
      var link = null;
      if (LINK && LINK.at) { link = { type: LINK.type, promise: fromLink() }; link.promise.catch(function (e) { setState('error', e.message); }); }
      else { if (LINK && LINK.error) link = { error: LINK.error }; if (auth || st.lost) schedule(800, true); }
      emit();
      return link;
    },
    touch: function () { if (auth && !busy && pending()) { status.state = 'pending'; emit(); } schedule(); },
    removed: function (id) { if (st.plans[id]) { st.del[id] = 1; keep(); } schedule(); },
    fav: function (id, on) { if (on) { st.fav.add[id] = 1; delete st.fav.rem[id]; } else { st.fav.rem[id] = 1; delete st.fav.add[id]; } keep(); schedule(); },
    prefs: function () { st.prefsDirty = true; keep(); schedule(); },
    // «Activar la copia en la nube»: crea la cuenta anónima y sube lo de este navegador
    enableCloud: function () { setOn(true); st.off = 0; keep(); clearTimeout(timer); return run(true); },
    syncNow: function () { clearTimeout(timer); return run(true); },
    askEmail: askEmail, verifyCode: verifyCode, pendingEmail: pendingEmail,
    history: planHistory, restore: restore, signOut: signOut, deleteAccount: deleteAccount,
    synced: function (id) { return !!st.plans[id]; },
    status: function () { return status; },
    on: function (fn) { listeners.push(fn); fn(status); },
    _: { mergePlan: mergePlan, body: body, withNoteIds: withNoteIds, noteId: noteId, same: same, stable: stable, isEmpty: isEmpty, LIMIT: LIMIT, state: function () { return st; }, auth: function () { return auth; } }
  };
  root.PlanikaSync = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
