// Supabase simulado (Auth + las RPC de cuentas) para probar site/sync.js sin tocar el proyecto real.
// Imita la semántica de supabase/migrations/20261202080246_cuentas_mis_planes.sql (que se prueba aparte en
// tests/js/sql_check.mjs) y del Auth de Supabase (anónimos, enlace/código por correo, cambio de correo).
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export function createMock(opts = {}) {
  const S = { users: {}, tokens: {}, refresh: {}, plans: {}, versions: {}, favs: {}, prefs: {}, mail: {}, calls: [], anonymous: opts.anonymous !== false, failNext: 0, reject: [] };
  // reject: respuestas de error para las próximas llamadas a user_plan_save, p. ej. [[422, 'plan no válido']]
  const now = () => new Date().toISOString();
  function session(u) {
    const at = 'at_' + randomUUID(), rt = 'rt_' + randomUUID();
    S.tokens[at] = u.id; S.refresh[rt] = u.id;
    return { access_token: at, refresh_token: rt, expires_in: 3600, token_type: 'bearer', user: pub(u) };
  }
  const pub = (u) => ({ id: u.id, email: u.email || '', is_anonymous: !u.email, new_email: u.new_email || undefined });
  const byEmail = (e) => Object.values(S.users).find((u) => u.email === e);
  function code(email, type, uid) { const c = String(100000 + Math.floor(Math.random() * 899999)); S.mail[email] = { code: c, type, uid }; return c; }
  const key = (uid, id) => uid + '|' + id;

  const rpc = {
    my_sync(uid) {
      return {
        plans: Object.values(S.plans).filter((p) => p.user_id === uid).map((p) => ({ id: p.id, data: p.data, version: p.version, deleted_at: p.deleted_at, updated_at: p.updated_at })),
        favorites: [...(S.favs[uid] || [])], prefs: (S.prefs[uid] || {}).prefs || null, prefs_at: (S.prefs[uid] || {}).at || null, now: now(),
      };
    },
    user_plan_save(uid, a) {
      if (!/^[A-Za-z0-9_-]{1,24}$/.test(a.p_id || '')) throw [400, 'id no válido'];
      const d = a.p_data;
      if (!d || typeof d !== 'object' || (d.n || '').length > 60 || (d.i || []).length > 40 || (d.o || []).length > 20 || JSON.stringify(d).length > 24000) throw [400, 'plan no válido'];
      const k = key(uid, a.p_id), r = S.plans[k];
      const ver = (p) => { (S.versions[k] = S.versions[k] || []).unshift({ version: p.version, data: p.data, deleted_at: p.deleted_at, saved_at: now(), device: p.device }); S.versions[k] = S.versions[k].slice(0, 20); };
      if (!r) {
        const p = S.plans[k] = { user_id: uid, id: a.p_id, data: d, version: 1, deleted_at: a.p_deleted ? now() : null, updated_at: now(), device: a.p_device };
        ver(p); return [{ ok: true, plan_version: 1, plan_data: d, plan_deleted_at: p.deleted_at }];
      }
      if (r.version !== (a.p_base || 0)) return [{ ok: false, plan_version: r.version, plan_data: r.data, plan_deleted_at: r.deleted_at }];
      if (JSON.stringify(r.data) === JSON.stringify(d) && !!r.deleted_at === !!a.p_deleted) return [{ ok: true, plan_version: r.version, plan_data: r.data, plan_deleted_at: r.deleted_at }];
      Object.assign(r, { data: d, version: r.version + 1, updated_at: now(), device: a.p_device, deleted_at: a.p_deleted ? r.deleted_at || now() : null });
      ver(r); return [{ ok: true, plan_version: r.version, plan_data: r.data, plan_deleted_at: r.deleted_at }];
    },
    user_plan_history(uid, a) {
      return (S.versions[key(uid, a.p_id)] || []).map((v) => ({ plan_version: v.version, saved_at: v.saved_at, deleted: !!v.deleted_at, n_items: (v.data.i || []).length + (v.data.o || []).length, name: v.data.n || '', device: v.device }));
    },
    user_plan_restore(uid, a) {
      const k = key(uid, a.p_id), v = (S.versions[k] || []).find((x) => x.version === a.p_version);
      if (!v) throw [404, 'Esa versión ya no está'];
      const r = S.plans[k] || (S.plans[k] = { user_id: uid, id: a.p_id, version: Math.max(...S.versions[k].map((x) => x.version)) });
      Object.assign(r, { data: v.data, version: r.version + 1, deleted_at: null, updated_at: now(), device: a.p_device });
      S.versions[k].unshift({ version: r.version, data: r.data, deleted_at: null, saved_at: now(), device: a.p_device });
      return [{ plan_version: r.version, plan_data: r.data }];
    },
    my_favorites_apply(uid, a) {
      const set = new Set(S.favs[uid] || []); (a.p_remove || []).forEach((x) => set.delete(x)); (a.p_add || []).forEach((x) => { if (!(a.p_remove || []).includes(x)) set.add(x); });
      S.favs[uid] = [...set]; return [...set];
    },
    my_prefs_save(uid, a) { S.prefs[uid] = { prefs: a.p_prefs, at: now() + '#' + Math.random() }; return S.prefs[uid].at; },
    delete_my_account(uid) {
      delete S.users[uid]; Object.keys(S.plans).forEach((k) => { if (S.plans[k].user_id === uid) delete S.plans[k]; }); delete S.favs[uid]; delete S.prefs[uid]; return null;
    },
  };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x'), body = raw ? JSON.parse(raw) : {}, auth = (req.headers.authorization || '').replace('Bearer ', '');
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
      if (req.method === 'OPTIONS') return send(204);
      S.calls.push(req.method + ' ' + url.pathname);
      if (S.failNext > 0) { S.failNext -= 1; return send(503, { message: 'Servicio no disponible (simulado)' }); }
      if (url.pathname === '/__mail') return send(200, S.mail[url.searchParams.get('e')] || null);  // solo pruebas: el «correo» enviado
      if (url.pathname === '/__plans') return send(200, Object.values(S.plans).map((p) => ({ id: p.id, data: p.data, version: p.version })));  // solo pruebas: lo guardado
      if (!req.headers.apikey) return send(401, { message: 'sin apikey' });
      const p = url.pathname, uid = S.tokens[auth];
      try {
        if (p === '/auth/v1/signup' && req.method === 'POST') {
          if (!S.anonymous) return send(422, { error_code: 'anonymous_provider_disabled', msg: 'Anonymous sign-ins are disabled' });
          const u = { id: randomUUID() }; S.users[u.id] = u; return send(200, session(u));
        }
        if (p === '/auth/v1/token') { const id = S.refresh[body.refresh_token]; if (!id || !S.users[id]) return send(400, { error_code: 'refresh_token_not_found' }); delete S.refresh[body.refresh_token]; return send(200, session(S.users[id])); }
        if (p === '/auth/v1/user' && req.method === 'GET') { if (!uid || !S.users[uid]) return send(401, { msg: 'no' }); return send(200, pub(S.users[uid])); }
        if (p === '/auth/v1/user' && req.method === 'PUT') {
          if (!uid) return send(401, { msg: 'no' });
          if (byEmail(body.email)) return send(422, { error_code: 'email_exists', msg: 'A user with this email address has already been registered' });
          S.users[uid].new_email = body.email; code(body.email, 'email_change', uid); return send(200, pub(S.users[uid]));
        }
        if (p === '/auth/v1/otp') { let u = byEmail(body.email); if (!u) { u = { id: randomUUID(), email: body.email, unconfirmed: true }; S.users[u.id] = u; } code(body.email, 'email', u.id); return send(200, {}); }
        if (p === '/auth/v1/verify') {
          const m = S.mail[body.email];
          if (!m || m.code !== body.token || m.type !== body.type) return send(403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
          delete S.mail[body.email]; const u = S.users[m.uid];
          if (m.type === 'email_change') { u.email = u.new_email; delete u.new_email; }
          delete u.unconfirmed; return send(200, session(u));
        }
        if (p === '/auth/v1/logout') { delete S.tokens[auth]; return send(204); }
        const fn = p.match(/^\/rest\/v1\/rpc\/(\w+)$/);
        if (fn && rpc[fn[1]]) {
          if (!uid || !S.users[uid]) return send(401, { message: 'JWT inválido' });
          if (fn[1] === 'user_plan_save' && S.reject.length) { const [c, msg] = S.reject.shift(); return send(c, { code: '22023', message: msg }); }
          return send(200, rpc[fn[1]](uid, body));
        }
        return send(404, { message: 'no existe ' + p });
      } catch (e) { if (Array.isArray(e)) return send(e[0], { message: e[1] }); return send(500, { message: String(e) }); }
    });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ S, server, url: 'http://127.0.0.1:' + server.address().port, close: () => { server.closeAllConnections(); server.close(); } })));
}
