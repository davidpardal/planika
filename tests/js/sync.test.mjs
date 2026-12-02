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

function device(url, ua, seed) {
  const store = Object.assign({}, seed);  // seed: localStorage con el que arranca (p. ej. de una versión anterior)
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

// ------------------------------------------------------------------ integridad de datos (fix/mi-plan-sync-data-integrity)
const ev = (k, d) => ['ev' + k, d || '2026-12-05'];
const note = (k, d) => ({ id: 'n' + k, d: d || '2026-12-05', t: '', x: 'Plan propio ' + k });
const range = (a, b) => Array.from({ length: b - a }, (_, k) => a + k);
async function twoDevices(m, p) {
  const a = device(m.url), b = device(m.url);
  a.app.plans = [p];
  await a.S.enableCloud(); await a.S.askEmail('ana@ejemplo.com'); await a.S.verifyCode(m.S.mail['ana@ejemplo.com'].code);
  await b.S.askEmail('ana@ejemplo.com'); await b.S.verifyCode(m.S.mail['ana@ejemplo.com'].code);
  assert.equal(b.app.plans.length, 1);
  return { a, b };
}

test('fusión: dos dispositivos añaden planes propios distintos y se conservan los de los dos', async () => {
  const m = await createMock(); const { S } = device(m.url); const M = (b, x, y) => clone(S._.mergePlan(b, x, y));
  const base = plan('p', 'Puente', [ev(1)], [note(1)]);
  const mine = clone(base); mine.o.push(note(2)); mine.i.push(ev(2));
  const theirs = clone(base); theirs.o.push(note(3)); theirs.i.push(ev(3));
  const r = M(base, mine, theirs);
  assert.deepEqual(r.plan.o.map((x) => x.id).sort(), ['n1', 'n2', 'n3']);
  assert.deepEqual(r.plan.i.map((x) => x[0]).sort(), ['ev1', 'ev2', 'ev3']);
  assert.equal(r.conflicts, 0);
  m.close();
});

test('fusión: la unión por encima de 20 planes propios y 40 actividades no recorta nada y lo avisa', async () => {
  const m = await createMock(); const { S } = device(m.url); const M = (b, x, y) => clone(S._.mergePlan(b, x, y));
  const base = plan('p', 'Puente', range(0, 35).map((k) => ev(k)), range(0, 15).map((k) => note(k)));
  const mine = clone(base); range(100, 104).forEach((k) => { mine.i.push(ev(k)); mine.o.push(note(k)); });
  const theirs = clone(base); range(200, 204).forEach((k) => { theirs.i.push(ev(k)); theirs.o.push(note(k)); });
  const r = M(base, mine, theirs);
  const ids = (p) => p.i.map((x) => x[0]), nids = (p) => p.o.map((x) => x.id);
  assert.equal(r.plan.i.length, 43, 'las 43 actividades, sin recortar a 40');
  assert.equal(r.plan.o.length, 23, 'los 23 planes propios, sin recortar a 20');
  for (const id of [...ids(mine), ...ids(theirs)]) assert.ok(ids(r.plan).includes(id), 'falta la actividad ' + id);
  for (const id of [...nids(mine), ...nids(theirs)]) assert.ok(nids(r.plan).includes(id), 'falta el plan propio ' + id);
  assert.deepEqual(r.over, { i: 43, o: 23 }, 'la fusión avisa de que pasa de los límites');
  // dentro de los límites no avisa
  assert.equal(M(base, mine, base).over, null);
  m.close();
});

test('fusión: planes antiguos (planes propios sin id, sin «o») siguen fusionándose igual', async () => {
  const m = await createMock(); const { S } = device(m.url); const M = (b, x, y) => clone(S._.mergePlan(b, x, y));
  const old = (o) => ({ id: 'p', n: 'Viejo', i: [ev(1)], o });
  const base = old([{ d: '2026-12-05', t: '', x: 'Comer' }]);
  const mine = old([{ d: '2026-12-05', t: '', x: 'Comer' }, { d: '2026-12-05', t: '18:00', x: 'Cine' }]);
  const theirs = old([{ d: '2026-12-05', t: '', x: 'Comer' }, { d: '2026-12-06', t: '', x: 'Monte' }]);
  let r = M(base, mine, theirs);
  assert.deepEqual(r.plan.o.map((x) => x.x).sort(), ['Cine', 'Comer', 'Monte']);
  assert.equal(r.over, null);
  r = M(null, { id: 'p', n: 'Sin o', i: [ev(1)] }, { id: 'p', n: 'Sin o', i: [ev(2)] });
  assert.deepEqual(r.plan.i.map((x) => x[0]).sort(), ['ev1', 'ev2']); assert.deepEqual(r.plan.o, []);
  m.close();
});

test('sincronizar: si la unión de dos dispositivos pasa de los límites no se recorta ni se da por guardada', async () => {
  const m = await createMock();
  const { a, b } = await twoDevices(m, plan('p1', 'Puente', range(0, 35).map((k) => ev(k)), range(0, 15).map((k) => note(k))));
  a.offline(true); b.offline(true);
  range(100, 104).forEach((k) => { a.app.plans[0].i.push(ev(k)); a.app.plans[0].o.push(note(k)); });
  range(200, 204).forEach((k) => { b.app.plans[0].i.push(ev(k)); b.app.plans[0].o.push(note(k)); });
  const aLocal = clone(a.app.plans[0]), bLocal = clone(b.app.plans[0]);
  a.offline(false); b.offline(false);
  await a.sync();                                   // A cabe (39 y 19): se guarda
  assert.equal(a.S.status().state, 'synced');
  await b.sync();                                   // B: la unión serían 43 y 23
  const server = Object.values(m.S.plans)[0].data;
  assert.deepEqual(server.i, aLocal.i, 'el servidor conserva lo de A, sin recortes');
  assert.deepEqual(server.o.map((x) => x.id), aLocal.o.map((x) => x.id));
  assert.deepEqual(b.app.plans[0].i, bLocal.i, 'B conserva todo lo suyo');
  assert.deepEqual(b.app.plans[0].o.map((x) => x.id), bLocal.o.map((x) => x.id));
  assert.equal(b.S.status().state, 'conflict', 'B no se da por guardado: avisa del conflicto');
  assert.ok(b.S.status().pending > 0, 'los cambios de B siguen pendientes');
  assert.equal(b.S.status().problem.id, 'p1');
  // B quita lo que sobra (3 actividades y 3 planes propios suyos) y ya se junta todo
  b.app.plans[0].i = b.app.plans[0].i.filter((x) => !['ev201', 'ev202', 'ev203'].includes(x[0]));
  b.app.plans[0].o = b.app.plans[0].o.filter((x) => !['n201', 'n202', 'n203'].includes(x.id));
  b.S.touch(); await b.sync(); await a.sync();
  assert.equal(b.S.status().state, 'synced'); assert.equal(b.S.status().problem, null);
  assert.equal(b.app.plans[0].i.length, 40); assert.equal(b.app.plans[0].o.length, 20);
  assert.deepEqual(a.app.plans[0], b.app.plans[0], 'los dos acaban iguales');
  m.close();
});

for (const code of [400, 422]) {
  test(`HTTP ${code} al guardar: el baseline no cambia, sigue pendiente y no se marca guardado; el reintento lo arregla`, async () => {
    const m = await createMock(); const a = device(m.url);
    a.app.plans = [plan('p1', 'A', [ev(1)])]; await a.S.enableCloud();
    const before = clone(a.S._.state().plans.p1);
    a.app.plans[0].n = 'B'; a.S.touch();
    m.S.reject.push([code, 'plan no válido']);
    await a.sync();
    assert.deepEqual(clone(a.S._.state().plans.p1), before, 'el baseline sigue siendo lo último que aceptó el servidor');
    assert.equal(a.S.status().pending, 1, 'pending() sigue viendo el cambio');
    assert.equal(a.S.status().state, 'rejected'); assert.notEqual(a.S.status().state, 'synced');
    assert.equal(a.S.status().problem.id, 'p1'); assert.equal(a.S.status().problem.code, code);
    assert.equal(a.app.plans[0].n, 'B', 'el cambio sigue aquí');
    assert.equal(Object.values(m.S.plans)[0].data.n, 'A', 'el servidor no lo tiene');
    await a.sync();                                  // el servidor ya lo acepta
    assert.equal(a.S.status().state, 'synced'); assert.equal(a.S.status().pending, 0); assert.equal(a.S.status().problem, null);
    assert.equal(a.S._.state().plans.p1.v, 2); assert.equal(a.S._.state().plans.p1.d.n, 'B');
    assert.equal(Object.values(m.S.plans)[0].data.n, 'B');
    m.close();
  });
}

test('plan nuevo rechazado (400): no cuenta como guardado y se sube cuando el servidor lo acepta', async () => {
  const m = await createMock(); const a = device(m.url);
  a.app.plans = [plan('p1', 'A', [ev(1)])]; await a.S.enableCloud();
  a.app.plans.push(plan('p2', 'Nuevo', [ev(2)])); a.S.touch();
  m.S.reject.push([400, 'plan no válido']);
  await a.sync();
  assert.equal(a.S._.state().plans.p2, undefined, 'sin baseline para lo que no aceptó');
  assert.equal(a.S.status().pending, 1); assert.equal(a.S.status().state, 'rejected');
  await a.sync();
  assert.equal(a.S.status().state, 'synced'); assert.ok(Object.values(m.S.plans).some((p) => p.id === 'p2'));
  m.close();
});

test('cambio rechazado (422) que sobrevive a una nueva vuelta y a un cambio en otro dispositivo', async () => {
  const m = await createMock();
  const { a, b } = await twoDevices(m, plan('p1', 'Cumple', [ev(1)], [note(1)]));
  a.app.plans[0].o.push(note(2)); a.S.touch();
  m.S.reject.push([422, 'plan no válido']);
  await a.sync();
  assert.equal(a.S.status().state, 'rejected');
  b.app.plans[0].n = 'Cumple de Ane'; b.S.touch(); await b.sync();   // otro dispositivo cambia el plan
  await a.sync();                                                     // nueva vuelta: el servidor ya acepta
  assert.deepEqual(a.app.plans[0].o.map((x) => x.id).sort(), ['n1', 'n2'], 'el plan propio de A no se pierde');
  assert.equal(a.app.plans[0].n, 'Cumple de Ane', 'y llega el cambio de B');
  assert.equal(a.S.status().state, 'synced');
  await b.sync();
  assert.deepEqual(b.app.plans[0], a.app.plans[0]);
  m.close();
});

test('estado guardado por la versión anterior (baseline rechazado con «bad»): vuelve a estar pendiente y se sube', async () => {
  const m = await createMock(); const a = device(m.url);
  a.app.plans = [plan('p1', 'A', [ev(1)])]; await a.S.enableCloud();
  const stored = JSON.parse(a.store.planika_sync);
  stored.plans.p1 = { v: 1, d: { id: 'p1', n: 'B', i: [ev(1)], o: [] }, bad: 'plan no válido' };  // como lo dejaba pushAll() antes
  const c = device(m.url, 'iPhone', { planika_sync: JSON.stringify(stored), planika_auth: a.store.planika_auth, planika_cloud: '1' });
  c.app.plans = [plan('p1', 'B', [ev(1)])]; c.S.touch();
  assert.equal(c.S._.state().plans.p1, undefined, 'el baseline rechazado se descarta al arrancar');
  assert.equal(c.S.status().pending, 1, 'y el cambio vuelve a contar como pendiente');
  await c.sync();
  assert.equal(c.S.status().state, 'synced');
  assert.equal(Object.values(m.S.plans)[0].data.n, 'B', 'ahora sí llega a la nube');
  m.close();
});

test('plan local con más de lo que cabe en la nube: ni se envía ni se recorta ni se da por guardado; el resto, sí', async () => {
  const m = await createMock(); const a = device(m.url);
  const big = plan('big', 'Grande', range(0, 41).map((k) => ev(k)), range(0, 21).map((k) => note(k)));
  a.app.plans = [big, plan('ok', 'Cabe justo', range(0, 40).map((k) => ev(k)), range(0, 20).map((k) => note(k)))];
  await a.S.enableCloud();
  const saves = m.S.calls.filter((c) => c.endsWith('/user_plan_save')).length;
  assert.equal(saves, 1, 'solo se envía el que cabe');
  assert.ok(Object.values(m.S.plans).some((p) => p.id === 'ok') && !Object.values(m.S.plans).some((p) => p.id === 'big'));
  assert.equal(a.S.status().state, 'rejected'); assert.equal(a.S.status().problem.kind, 'over'); assert.equal(a.S.status().problem.id, 'big');
  assert.equal(a.S.status().pending, 1);
  assert.equal(a.app.plans[0].i.length, 41); assert.equal(a.app.plans[0].o.length, 21);
  a.app.plans[0].i.pop(); a.app.plans[0].o.pop(); a.S.touch(); await a.sync();   // quita lo que sobra
  assert.equal(a.S.status().state, 'synced'); assert.equal(a.S.status().problem, null);
  const srv = Object.values(m.S.plans).find((p) => p.id === 'big').data;
  assert.equal(srv.i.length, 40); assert.equal(srv.o.length, 20);
  m.close();
});
