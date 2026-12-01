// Pruebas de site/sync.js contra un Supabase simulado (tests/js/mock_supabase.mjs), con varios «dispositivos»
// (cada uno con su propio localStorage). Uso: node --test tests/js/
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMock } from './mock_supabase.mjs';

const CODE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'site', 'sync.js'), 'utf8');
const clone = (x) => JSON.parse(JSON.stringify(x));

function device(url, ua) {
  const store = {};
  const app = { plans: [], favs: [], prefs: null, merged: 0, sets: 0 };
  const win = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch, URLSearchParams, console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
    location: { origin: 'https://planikaapp.com', pathname: '/', search: '', hash: '' }, history: { replaceState() {} },
    navigator: { userAgent: ua || 'iPhone', onLine: true }, PLANIKA_SUPABASE_URL: url,
  };
  win.window = win;
  vm.runInContext(CODE, vm.createContext(win));
  const S = win.PlanikaSync;
  S.init({
    getPlans: () => app.plans, setPlans: (l, info) => { app.plans = clone(l); app.sets++; if (info && info.merged) app.merged += info.merged; },
    getFavs: () => app.favs, setFavs: (l) => { app.favs = [...l]; }, getPrefs: () => app.prefs, setPrefs: (p) => { app.prefs = clone(p); },
  });
  return { S, app, win, store, sync: () => S.syncNow(), offline: (v) => { win.navigator.onLine = !v; } };
}
const plan = (id, n, i, o) => ({ id, n, i: i || [], o: o || [] });

test('sin nada guardado no se crea ninguna cuenta', async () => {
  const m = await createMock(); const a = device(m.url);
  await a.sync();
  assert.equal(m.S.calls.length, 0); assert.equal(a.S.status().state, 'local');
  m.close();
});

test('sin activar la copia en la nube no sale nada; al activarla, cuenta anónima y todo sube (planes, favoritos, preferencias)', async () => {
  const m = await createMock(); const a = device(m.url);
  a.app.plans = [plan('p1', 'Sábado', [['ev1', '2026-12-05']], [{ d: '2026-12-05', t: '14:00', x: 'Comer' }])];
  a.app.favs = ['ev9']; a.app.prefs = { prov: '01' };
  a.S.touch(); a.S.fav('ev9', true); a.S.prefs(); await a.sync();
  assert.equal(m.S.calls.length, 0, 'guardar no crea cuenta ni llama al servidor'); assert.equal(a.S.status().state, 'local');
  assert.equal(a.S.status().on, false);
  await a.S.enableCloud();
  assert.equal(a.S.status().state, 'synced'); assert.equal(a.S.status().anon, true); assert.equal(a.S.status().on, true);
  assert.equal(a.store.planika_cloud, '1', 'se recuerda que está activada');
  const uid = Object.keys(m.S.users)[0];
  assert.equal(m.S.plans[uid + '|p1'].data.n, 'Sábado');
  assert.ok(m.S.plans[uid + '|p1'].data.o[0].id, 'los planes propios llevan id');
  assert.deepEqual(m.S.favs[uid], ['ev9']); assert.deepEqual(m.S.prefs[uid].prefs, { prov: '01' });
  assert.equal(a.S.status().pending, 0);
  m.close();
});

test('añadir correo a la cuenta anónima (código) y entrar desde otro móvil: mismos datos, sin perder los del nuevo', async () => {
  const m = await createMock(); const a = device(m.url, 'iPhone'), b = device(m.url, 'Android');
  a.app.plans = [plan('p1', 'Puente', [['ev1', '2026-12-06']])]; a.app.favs = ['ev1'];
  await a.S.enableCloud();
  const uidA = a.S._.auth().uid;
  assert.equal(await a.S.askEmail('ana@ejemplo.com'), 'email_change');
  await a.S.verifyCode(m.S.mail['ana@ejemplo.com'].code);
  assert.equal(a.S.status().email, 'ana@ejemplo.com'); assert.equal(a.S._.auth().uid, uidA, 'la misma cuenta, ahora con correo');
  // el móvil nuevo ya tenía algo suyo (y su propia cuenta anónima)
  b.app.plans = [plan('p2', 'Cena', [['ev2', '2026-12-07']])]; b.app.favs = ['ev2'];
  await b.S.enableCloud();
  const uidBanon = b.S._.auth().uid;
  assert.equal(await b.S.askEmail('Ana@Ejemplo.com '), 'email', 'ese correo ya tiene cuenta: se entra en ella');
  await b.S.verifyCode(m.S.mail['ana@ejemplo.com'].code);
  assert.equal(b.S._.auth().uid, uidA);
  assert.deepEqual(b.app.plans.map((p) => p.id).sort(), ['p1', 'p2']);
  assert.deepEqual(b.app.favs.sort(), ['ev1', 'ev2']);
  await a.sync();
  assert.deepEqual(a.app.plans.map((p) => p.id).sort(), ['p1', 'p2'], 'el primero recibe lo del segundo');
  assert.ok(!m.S.users[uidBanon], 'la cuenta anónima que sobraba se borra');
  m.close();
});

test('vuelta desde el enlace del correo (#access_token=…)', async () => {
  const m = await createMock(); const a = device(m.url);
  a.app.plans = [plan('p1', 'X', [['e', '2026-12-05']])]; await a.S.enableCloud();
  await a.S.askEmail('leo@ejemplo.com');
  // el enlace abre la web con la sesión en el #: se simula una pestaña nueva del mismo navegador
  const r = await fetch(m.url + '/auth/v1/verify', { method: 'POST', headers: { apikey: 'k' }, body: JSON.stringify({ type: 'email_change', email: 'leo@ejemplo.com', token: m.S.mail['leo@ejemplo.com'].code }) }).then((x) => x.json());
  const store = a.store, win = { localStorage: a.win.localStorage, fetch, URLSearchParams, console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
    location: { origin: 'https://planikaapp.com', pathname: '/', search: '', hash: '#access_token=' + r.access_token + '&refresh_token=' + r.refresh_token + '&expires_in=3600&type=email_change' },
    history: { replaceState() { win.location.hash = ''; } }, navigator: { userAgent: 'x', onLine: true }, PLANIKA_SUPABASE_URL: m.url };
  win.window = win; vm.runInContext(CODE, vm.createContext(win));
  const app = { plans: a.app.plans, favs: [], prefs: null };
  const link = win.PlanikaSync.init({ getPlans: () => app.plans, setPlans: (l) => { app.plans = l; }, getFavs: () => app.favs, setFavs: (l) => { app.favs = l; }, getPrefs: () => null, setPrefs: () => {} });
  assert.equal(link.type, 'email_change'); await link.promise;
  assert.equal(win.location.hash, '', 'el token no se queda en la dirección');
  assert.equal(win.PlanikaSync.status().email, 'leo@ejemplo.com');
  assert.ok(store.planika_auth);
  m.close();
});

test('cambios a la vez en dos dispositivos sin conexión: se juntan sin perder nada', async () => {
  const m = await createMock(); const a = device(m.url), b = device(m.url);
  a.app.plans = [plan('p1', 'Navidad', [['ev1', '2026-12-05']], [{ id: 'n1', d: '2026-12-05', t: '14:00', x: 'Comida' }])];
  await a.S.enableCloud(); await a.S.askEmail('eva@ejemplo.com'); await a.S.verifyCode(m.S.mail['eva@ejemplo.com'].code);
  await b.S.askEmail('eva@ejemplo.com'); await b.S.verifyCode(m.S.mail['eva@ejemplo.com'].code);
  assert.equal(b.app.plans.length, 1);
  a.offline(true); b.offline(true);
  a.app.plans[0].n = 'Navidad con los primos'; a.app.plans[0].o[0].t = '14:30'; a.app.plans[0].i.push(['ev2', '2026-12-06']);
  b.app.plans[0].o[0].t = '13:30'; b.app.plans[0].i.push(['ev3', '2026-12-06']); b.app.plans[0].o.push({ id: 'n2', d: '2026-12-06', t: '', x: 'Turrón' });
  a.S.touch(); b.S.touch(); await a.sync(); await b.sync();
  assert.equal(a.S.status().state, 'offline'); assert.ok(a.S.status().pending > 0, 'cambios pendientes, guardados aquí');
  a.offline(false); b.offline(false);
  await a.sync(); await b.sync(); await a.sync();
  const pa = a.app.plans[0], pb = b.app.plans[0];
  assert.deepEqual(pa, pb, 'los dos acaban iguales');
  assert.equal(pa.n, 'Navidad con los primos');
  assert.deepEqual(pa.i.map((x) => x[0]).sort(), ['ev1', 'ev2', 'ev3']);
  assert.deepEqual(pa.o.map((x) => x.t).sort(), ['', '13:30', '14:30'], 'la comida en sus dos versiones (nada se pierde) y la nota nueva');
  assert.ok(b.app.merged >= 1, 'la app sabe que se han juntado cambios');
  m.close();
});

test('borrar en un dispositivo → papelera en todos; recuperar y restaurar versiones', async () => {
  const m = await createMock(); const a = device(m.url), b = device(m.url);
  a.app.plans = [plan('p1', 'Ruta', [['ev1', '2026-12-05'], ['ev2', '2026-12-05']])];
  await a.S.enableCloud(); await a.S.askEmail('max@ejemplo.com'); await a.S.verifyCode(m.S.mail['max@ejemplo.com'].code);
  await b.S.askEmail('max@ejemplo.com'); await b.S.verifyCode(m.S.mail['max@ejemplo.com'].code);
  a.app.plans[0].i = []; a.S.touch(); await a.sync();             // quita todo por error…
  a.app.plans = []; a.S.removed('p1'); await a.sync();             // …y lo borra
  await b.sync();
  assert.equal(b.app.plans.length, 0, 'desaparece del otro dispositivo');
  assert.equal(b.S.status().trash[0].id, 'p1', 'pero está en la papelera');
  await b.S.restore('p1', b.S.status().trash[0].v);
  assert.equal(b.app.plans.length, 1); assert.equal(b.app.plans[0].i.length, 0);
  const h = await b.S.history('p1');
  const good = h.find((v) => v.n_items === 2);
  await b.S.restore('p1', good.plan_version);
  assert.equal(b.app.plans[0].i.length, 2, 'vuelve con sus actividades');
  await a.sync();
  assert.equal(a.app.plans[0].i.length, 2);
  m.close();
});

test('error del servidor: no se pierde nada y se reintenta', async () => {
  const m = await createMock(); const a = device(m.url);
  a.app.plans = [plan('p1', 'A', [['e', '2026-12-05']])]; await a.S.enableCloud();
  a.app.plans[0].n = 'B'; a.S.touch(); m.S.failNext = 1;
  await a.sync();
  assert.equal(a.S.status().state, 'error'); assert.equal(a.S.status().pending, 1);
  await a.sync();
  assert.equal(a.S.status().state, 'synced');
  assert.equal(Object.values(m.S.plans)[0].data.n, 'B');
  m.close();
});

test('si las cuentas anónimas están desactivadas, todo sigue en el navegador como hasta ahora', async () => {
  const m = await createMock({ anonymous: false }); const a = device(m.url);
  a.app.plans = [plan('p1', 'A', [['e', '2026-12-05']])];
  await a.sync();
  assert.equal(m.S.calls.length, 0, 'sin activarla no se intenta nada');
  await a.S.enableCloud();
  assert.equal(a.S.status().state, 'off'); assert.equal(a.app.plans.length, 1);
  await a.sync();
  assert.equal(m.S.calls.filter((c) => c.includes('signup')).length, 1, 'no insiste en cada guardado');
  m.close();
});

test('favoritos y preferencias viajan entre dispositivos (también al quitar)', async () => {
  const m = await createMock(); const a = device(m.url), b = device(m.url);
  a.app.favs = ['e1', 'e2']; a.app.prefs = { prov: '48' }; a.S.touch(); await a.S.enableCloud();
  await a.S.askEmail('sol@ejemplo.com'); await a.S.verifyCode(m.S.mail['sol@ejemplo.com'].code);
  await b.S.askEmail('sol@ejemplo.com'); await b.S.verifyCode(m.S.mail['sol@ejemplo.com'].code);
  assert.deepEqual(b.app.favs.sort(), ['e1', 'e2']); assert.deepEqual(b.app.prefs, { prov: '48' });
  b.app.favs = ['e1']; b.S.fav('e2', false); b.app.prefs = { prov: '01' }; b.S.prefs(); await b.sync();
  await a.sync();
  assert.deepEqual(a.app.favs, ['e1']); assert.deepEqual(a.app.prefs, { prov: '01' });
  m.close();
});

test('cerrar sesión deja este dispositivo limpio; borrar la cuenta borra los datos del servidor', async () => {
  const m = await createMock(); const a = device(m.url);
  a.app.plans = [plan('p1', 'A', [['e', '2026-12-05']])]; await a.S.enableCloud();
  await a.S.askEmail('noa@ejemplo.com'); await a.S.verifyCode(m.S.mail['noa@ejemplo.com'].code);
  await a.S.signOut();
  assert.equal(a.app.plans.length, 0); assert.equal(a.S.status().signed, false); assert.equal(a.S.status().on, false, 'cerrar sesión desactiva la copia aquí');
  assert.equal(Object.keys(m.S.plans).length, 1, 'en la nube sigue todo');
  await a.S.askEmail('noa@ejemplo.com'); await a.S.verifyCode(m.S.mail['noa@ejemplo.com'].code);
  assert.equal(a.app.plans.length, 1, 'al volver a entrar, vuelve');
  await a.S.deleteAccount();
  assert.equal(Object.keys(m.S.plans).length, 0); assert.equal(Object.keys(m.S.users).length, 0);
  a.app.plans = [plan('p9', 'Nuevo', [['e', '2026-12-05']])]; await a.sync();
  assert.equal(Object.keys(m.S.users).length, 0, 'tras borrar la cuenta no se crea otra sola');
  m.close();
});

test('entrar con el correo sin haber activado nada: la copia queda activada', async () => {
  const m = await createMock(); const a = device(m.url);
  a.app.plans = [plan('p1', 'Puente', [['ev1', '2026-12-06']])];
  assert.equal(await a.S.askEmail('iker@ejemplo.com'), 'email');
  await a.S.verifyCode(m.S.mail['iker@ejemplo.com'].code);
  assert.equal(a.S.status().on, true); assert.equal(a.S.status().email, 'iker@ejemplo.com');
  assert.equal(Object.values(m.S.plans)[0].data.n, 'Puente', 'lo de este navegador sube a la cuenta');
  m.close();
});

test('fusión: casos sueltos', async () => {
  const m = await createMock(); const { S } = device(m.url); const M = (b, x, y) => clone(S._.mergePlan(b, x, y));
  const base = plan('p', 'A', [['e1', '2026-12-05'], ['e2', '2026-12-05']], [{ id: 'a', d: '2026-12-05', t: '', x: 'x' }]);
  // quitado aquí y sin tocar allí → fuera; quitado allí y cambiado aquí → se conserva
  let mine = clone(base); mine.i = mine.i.filter((x) => x[0] !== 'e1'); mine.i[0][1] = '2026-12-06';
  let theirs = clone(base); theirs.i = theirs.i.filter((x) => x[0] !== 'e2');
  let r = M(base, mine, theirs).plan;
  assert.deepEqual(r.i, [['e2', '2026-12-06']]);
  // sin base (dos cuentas que se juntan): unión
  r = M(null, plan('p', 'A', [['e1', '2026-12-05']]), plan('p', 'A', [['e2', '2026-12-05']])).plan;
  assert.deepEqual(r.i.map((x) => x[0]).sort(), ['e1', 'e2']);
  // el plan compartido en vivo conserva la clave de dueño
  r = M(null, Object.assign(plan('p', 'A'), { s: 'x'.repeat(22), k: 'k'.repeat(22), v: 3 }), Object.assign(plan('p', 'A'), { s: 'x'.repeat(22), v: 5 })).plan;
  assert.equal(r.v, 5); assert.equal(r.k, 'k'.repeat(22));
  // ids estables para planes propios antiguos (sin id)
  const p1 = clone(S._.withNoteIds(plan('p', '', [], [{ d: '2026-12-05', t: '', x: 'a' }, { d: '2026-12-05', t: '', x: 'a' }])));
  const p2 = clone(S._.withNoteIds(plan('p', '', [], [{ d: '2026-12-05', t: '', x: 'a' }, { d: '2026-12-05', t: '', x: 'a' }])));
  assert.deepEqual(p1.o.map((x) => x.id), p2.o.map((x) => x.id)); assert.notEqual(p1.o[0].id, p1.o[1].id);
  m.close();
});
