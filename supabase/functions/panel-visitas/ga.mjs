// Visitas de Google Analytics para el panel de Planika (planikaapp.com/panel.html).
//
// Solo responde a quien es administrador: lo pregunta a la propia base de datos (rpc is_admin de supabase/panel.sql)
// con el token de quien llama, así que la regla está en un único sitio. Lee GA4 con una cuenta de servicio de solo
// lectura (secretos GA_SERVICE_ACCOUNT y GA_PROPERTY_ID de Supabase; nunca en el repositorio) y devuelve cifras
// agregadas: nada que identifique a nadie.
//
// Es JavaScript estándar (fetch + WebCrypto) para que funcione igual en Supabase (Deno, index.ts) y en las pruebas
// (Node: tests/js/panel_visitas.test.mjs).

const ORIGINS = ['https://planikaapp.com', 'https://www.planikaapp.com', 'https://davidpardal.github.io'];
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GA_API = 'https://analyticsdata.googleapis.com/v1beta/properties/';
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const CACHE_MS = 10 * 60 * 1000;  // GA no cambia al minuto y tiene cuota: 10 minutos por instancia
let cache = null;

function corsFor(req) {
  const o = req.headers.get('origin') || '';
  const ok = ORIGINS.includes(o) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o);
  return {
    'Access-Control-Allow-Origin': ok ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}
function json(req, status, obj) {
  return new Response(JSON.stringify(obj), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, corsFor(req)) });
}

const enc = new TextEncoder();
function b64url(bytes) {
  let s = '';
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pemToDer(pem) {
  const b = atob(String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out.buffer;
}

// Token de acceso de Google con la cuenta de servicio (JWT RS256, flujo jwt-bearer)
export async function googleToken(sa, f, nowMs = Date.now()) {
  if (!sa || !sa.client_email || !sa.private_key) throw new Error('GA_SERVICE_ACCOUNT no es la clave JSON de una cuenta de servicio');
  const iat = Math.floor(nowMs / 1000);
  const head = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const body = b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 })));
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + body));
  const r = await f(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + body + '.' + b64url(sig),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('Google no ha dado acceso (' + (j.error_description || j.error || r.status) + ')');
  return j.access_token;
}

// Las cinco consultas (el máximo de batchRunReports)
export function requests() {
  const d28 = [{ startDate: '27daysAgo', endDate: 'today' }];
  return [
    { dateRanges: [{ startDate: '6daysAgo', endDate: 'today', name: 'd7' }, { startDate: '27daysAgo', endDate: 'today', name: 'd28' }],
      metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }] },
    { dateRanges: d28, dimensions: [{ name: 'date' }], metrics: [{ name: 'activeUsers' }], orderBys: [{ dimension: { dimensionName: 'date' } }], limit: 40 },
    { dateRanges: d28, dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }], orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }], limit: 10 },
    { dateRanges: d28, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 8 },
    { dateRanges: d28, dimensions: [{ name: 'city' }], metrics: [{ name: 'activeUsers' }], orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }], limit: 11 },
  ];
}

const n = (v) => Math.round(Number(v) || 0);
const rows = (rep) => (rep && rep.rows) || [];
const dim = (row, k) => ((row.dimensionValues || [])[k] || {}).value || '';
const met = (row, k) => n(((row.metricValues || [])[k] || {}).value);

// Respuesta de GA → lo que pinta el panel. Rellena con 0 los días sin visitas (GA no los devuelve).
export function shape(reports, today = new Date()) {
  const [tot, daily, pages, channels, cities] = reports;
  const totals = { d7: { users: 0, sessions: 0, views: 0 }, d28: { users: 0, sessions: 0, views: 0 } };
  rows(tot).forEach((r) => {
    const k = { d7: 'd7', d28: 'd28', date_range_0: 'd7', date_range_1: 'd28' }[dim(r, 0)];
    if (k) totals[k] = { users: met(r, 0), sessions: met(r, 1), views: met(r, 2) };
  });
  const byDay = {};
  rows(daily).forEach((r) => { const d = dim(r, 0); if (/^\d{8}$/.test(d)) byDay[d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6)] = met(r, 0); });
  const days = [];
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  for (let i = 27; i >= 0; i--) { const d = new Date(end - i * 864e5).toISOString().slice(0, 10); days.push({ date: d, users: byDay[d] || 0 }); }
  const notSet = (v) => !v || v === '(not set)' || v === '(other)';
  return {
    totals,
    daily: days,
    pages: rows(pages).map((r) => ({ path: dim(r, 0), views: met(r, 0) })).filter((x) => !notSet(x.path)).slice(0, 10),
    sources: rows(channels).map((r) => ({ channel: dim(r, 0) || 'Unassigned', sessions: met(r, 0) })),
    cities: rows(cities).map((r) => ({ city: dim(r, 0), users: met(r, 0) })).filter((x) => !notSet(x.city)).slice(0, 10),
  };
}

export async function report(propertyId, token, f) {
  const r = await f(GA_API + propertyId + ':batchRunReports', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ requests: requests() }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Google Analytics ha respondido con un error (' + ((j.error && j.error.message) || r.status) + ')');
  return j.reports || [];
}

export async function handle(req, env, f = fetch, nowMs = Date.now()) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsFor(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'solo POST' });
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer \S+$/.test(auth)) return json(req, 401, { error: 'sin sesión' });
  // ¿Administración? Lo decide la base de datos (is_admin), con el token de quien llama
  let admin = false;
  try {
    const r = await f(env.SUPABASE_URL + '/rest/v1/rpc/is_admin', {
      method: 'POST', headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}',
    });
    admin = r.ok && (await r.json()) === true;
  } catch (e) { return json(req, 502, { error: 'no se ha podido comprobar el acceso' }); }
  if (!admin) return json(req, 403, { error: 'solo para administración' });

  if (!env.GA_SERVICE_ACCOUNT || !env.GA_PROPERTY_ID) return json(req, 200, { configured: false });
  if (!/^\d{5,15}$/.test(String(env.GA_PROPERTY_ID).trim())) return json(req, 500, { error: 'GA_PROPERTY_ID debe ser el número de la propiedad (no el G-…)' });
  if (cache && nowMs - cache.t < CACHE_MS) return json(req, 200, cache.data);
  try {
    let sa;
    try { sa = JSON.parse(env.GA_SERVICE_ACCOUNT); } catch (e) { throw new Error('GA_SERVICE_ACCOUNT no es un JSON válido'); }
    const token = await googleToken(sa, f, nowMs);
    const data = Object.assign({ configured: true, at: new Date(nowMs).toISOString() }, shape(await report(String(env.GA_PROPERTY_ID).trim(), token, f), new Date(nowMs)));
    cache = { t: nowMs, data };
    return json(req, 200, data);
  } catch (e) {
    return json(req, 502, { error: String((e && e.message) || e) });
  }
}

export function resetCache() { cache = null; }
