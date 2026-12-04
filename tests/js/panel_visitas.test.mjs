// Función panel-visitas (supabase/functions/panel-visitas/ga.mjs) sin salir a internet: Supabase y Google simulados
// con un fetch falso y una clave RSA generada para la prueba. Uso: node --test tests/js/panel_visitas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { handle, shape, requests, resetCache } from '../../supabase/functions/panel-visitas/ga.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const SA = JSON.stringify({ type: 'service_account', client_email: 'panel@planika.iam.gserviceaccount.com', private_key: privateKey, token_uri: 'https://evil.example/token' });
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'sb_publishable_x', GA_SERVICE_ACCOUNT: SA, GA_PROPERTY_ID: '123456789' };
const NOW = Date.UTC(2026, 11, 4, 10, 0, 0);

const GA = { reports: [
  { rows: [{ dimensionValues: [{ value: 'd7' }], metricValues: [{ value: '120' }, { value: '150' }, { value: '480' }] },
    { dimensionValues: [{ value: 'd28' }], metricValues: [{ value: '400' }, { value: '520' }, { value: '1900' }] }] },
  { rows: [{ dimensionValues: [{ value: '20261203' }], metricValues: [{ value: '22' }] }, { dimensionValues: [{ value: '20261204' }], metricValues: [{ value: '9' }] }] },
  { rows: [{ dimensionValues: [{ value: '/' }], metricValues: [{ value: '800' }] }, { dimensionValues: [{ value: '(not set)' }], metricValues: [{ value: '3' }] }] },
  { rows: [{ dimensionValues: [{ value: 'Organic Search' }], metricValues: [{ value: '300' }] }] },
  { rows: [{ dimensionValues: [{ value: 'Vitoria-Gasteiz' }], metricValues: [{ value: '210' }] }, { dimensionValues: [{ value: '(not set)' }], metricValues: [{ value: '7' }] }] },
] };

function fakeFetch({ admin = true, ga = GA, gaStatus = 200, tokenStatus = 200 } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    const res = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
    if (url === ENV.SUPABASE_URL + '/rest/v1/rpc/is_admin') return res(200, admin);
    if (url === 'https://oauth2.googleapis.com/token') return tokenStatus === 200 ? res(200, { access_token: 'ya29.test', expires_in: 3600 }) : res(tokenStatus, { error: 'invalid_grant' });
    if (url.startsWith('https://analyticsdata.googleapis.com/')) return res(gaStatus, gaStatus === 200 ? ga : { error: { message: 'User does not have sufficient permissions for this property.' } });
    throw new Error('fetch inesperado a ' + url);
  };
  f.calls = calls;
  return f;
}
const req = (method = 'POST', headers = { authorization: 'Bearer at_user', origin: 'https://planikaapp.com' }) => new Request('https://x.supabase.co/functions/v1/panel-visitas', { method, headers, body: method === 'POST' ? '{}' : undefined });

test('preflight CORS solo para la web', async () => {
  const r = await handle(req('OPTIONS'), ENV, fakeFetch(), NOW);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://planikaapp.com');
  const r2 = await handle(new Request('https://x/f', { method: 'OPTIONS', headers: { origin: 'https://otra.web' } }), ENV, fakeFetch(), NOW);
  assert.equal(r2.headers.get('access-control-allow-origin'), 'https://planikaapp.com');
});

test('sin sesión → 401 y no pregunta a nadie', async () => {
  const f = fakeFetch();
  const r = await handle(req('POST', { origin: 'https://planikaapp.com' }), ENV, f, NOW);
  assert.equal(r.status, 401);
  assert.equal(f.calls.length, 0);
});

test('quien no es administrador → 403 y no se toca Google', async () => {
  resetCache();
  const f = fakeFetch({ admin: false });
  const r = await handle(req(), ENV, f, NOW);
  assert.equal(r.status, 403);
  assert.deepEqual(f.calls.map((c) => c.url), [ENV.SUPABASE_URL + '/rest/v1/rpc/is_admin']);
  assert.equal(f.calls[0].init.headers.Authorization, 'Bearer at_user', 'pregunta con el token de quien llama');
});

test('sin secretos de Analytics → configured: false', async () => {
  resetCache();
  const r = await handle(req(), { SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_ANON_KEY: 'k' }, fakeFetch(), NOW);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { configured: false });
});

test('ID de propiedad mal puesto (G-…) → mensaje claro', async () => {
  resetCache();
  const r = await handle(req(), Object.assign({}, ENV, { GA_PROPERTY_ID: 'G-ABC123' }), fakeFetch(), NOW);
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /número de la propiedad/);
});

test('administrador: token firmado RS256, cinco consultas y cifras agregadas', async () => {
  resetCache();
  const f = fakeFetch();
  const r = await handle(req(), ENV, f, NOW);
  assert.equal(r.status, 200);
  const j = await r.json();
  // El token va a Google, nunca al token_uri del JSON
  const tok = f.calls.find((c) => c.url.includes('oauth2.googleapis.com'));
  assert.ok(tok, 'pide el token a Google');
  assert.ok(!f.calls.some((c) => c.url.includes('evil.example')));
  const assertion = new URLSearchParams(tok.init.body).get('assertion');
  const [h, b, s] = assertion.split('.');
  const v = createVerify('RSA-SHA256'); v.update(h + '.' + b);
  assert.ok(v.verify(publicKey, Buffer.from(s, 'base64url')), 'firma RS256 válida');
  const claims = JSON.parse(Buffer.from(b, 'base64url'));
  assert.equal(claims.iss, 'panel@planika.iam.gserviceaccount.com');
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/analytics.readonly');
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims.exp - claims.iat, 3600);
  const ga = f.calls.find((c) => c.url.includes('analyticsdata'));
  assert.equal(ga.url, 'https://analyticsdata.googleapis.com/v1beta/properties/123456789:batchRunReports');
  assert.equal(ga.init.headers.Authorization, 'Bearer ya29.test');
  assert.equal(JSON.parse(ga.init.body).requests.length, 5);
  // Forma de la respuesta
  assert.equal(j.configured, true);
  assert.deepEqual(j.totals, { d7: { users: 120, sessions: 150, views: 480 }, d28: { users: 400, sessions: 520, views: 1900 } });
  assert.equal(j.daily.length, 28);
  assert.deepEqual(j.daily.slice(-2), [{ date: '2026-12-03', users: 22 }, { date: '2026-12-04', users: 9 }]);
  assert.equal(j.daily[0].date, '2026-11-07');
  assert.equal(j.daily[0].users, 0, 'los días sin visitas salen a 0');
  assert.deepEqual(j.pages, [{ path: '/', views: 800 }]);
  assert.deepEqual(j.sources, [{ channel: 'Organic Search', sessions: 300 }]);
  assert.deepEqual(j.cities, [{ city: 'Vitoria-Gasteiz', users: 210 }]);
  assert.ok(!JSON.stringify(j).includes('@'), 'ni un correo en la respuesta');
});

test('caché de 10 minutos (cuota de Google), pero siempre comprueba el permiso', async () => {
  resetCache();
  await handle(req(), ENV, fakeFetch(), NOW);
  const f = fakeFetch();
  const r = await handle(req(), ENV, f, NOW + 5 * 60e3);
  assert.equal(r.status, 200);
  assert.deepEqual(f.calls.map((c) => c.url), [ENV.SUPABASE_URL + '/rest/v1/rpc/is_admin']);
  const f2 = fakeFetch({ admin: false });
  assert.equal((await handle(req(), ENV, f2, NOW + 6 * 60e3)).status, 403, 'la caché no salta el permiso');
  const f3 = fakeFetch();
  await handle(req(), ENV, f3, NOW + 11 * 60e3);
  assert.ok(f3.calls.some((c) => c.url.includes('analyticsdata')), 'pasado el tiempo vuelve a preguntar');
});

test('errores de Google con mensaje entendible y sin caché', async () => {
  resetCache();
  let r = await handle(req(), ENV, fakeFetch({ gaStatus: 403 }), NOW);
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /sufficient permissions/);
  r = await handle(req(), ENV, fakeFetch({ tokenStatus: 400 }), NOW);
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /invalid_grant/);
  r = await handle(req(), Object.assign({}, ENV, { GA_SERVICE_ACCOUNT: '{no es json' }), fakeFetch(), NOW);
  assert.match((await r.json()).error, /JSON válido/);
  const f = fakeFetch();
  assert.equal((await handle(req(), ENV, f, NOW)).status, 200);
  assert.ok(f.calls.some((c) => c.url.includes('analyticsdata')));
});

test('shape tolera nombres de rango por defecto y respuestas vacías', () => {
  const s = shape([{ rows: [{ dimensionValues: [{ value: 'date_range_0' }], metricValues: [{ value: '5' }, { value: '6' }, { value: '7' }] }] }, {}, {}, {}, {}], new Date(NOW));
  assert.deepEqual(s.totals.d7, { users: 5, sessions: 6, views: 7 });
  assert.deepEqual(s.totals.d28, { users: 0, sessions: 0, views: 0 });
  assert.equal(s.daily.length, 28);
  assert.deepEqual([s.pages, s.sources, s.cities], [[], [], []]);
  assert.equal(requests().length, 5);
});
