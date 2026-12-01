// Pruebas del núcleo de la simulación: node --test prototypes/mi-plan-next/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core.js');
const D = require('../src/demo.js');
const TODAY = '2026-12-01';
const fresh = () => { let t = 1764590000000; return D.createSim({ today: TODAY, clock: () => (t += 1000) }); };

test('los 8 escenarios pasan todas sus comprobaciones', () => {
  for (const sc of D.SCENARIOS) {
    const res = D.runScenario(fresh(), sc);
    assert.ok(res.length >= 3, sc.title);
    for (const r of res) assert.ok(r.ok, `Escenario ${sc.id} «${sc.title}»: ${r.label}`);
  }
});

test('fusión: cambios en campos distintos se juntan sin conflicto', () => {
  const p = C.newPlan({ name: 'A', owner: 'u' }), it = C.customItem({ title: 'x', day: '2026-12-05', start: '10:00' }, 'u');
  p.items[it.id] = it;
  const mine = C.clone(p), theirs = C.clone(p);
  mine.items[it.id].note = 'nota'; theirs.items[it.id].start = '11:00'; theirs.name = 'B';
  const m = C.merge3(p, mine, theirs);
  assert.equal(m.conflicts.length, 0);
  assert.equal(m.doc.items[it.id].note, 'nota');
  assert.equal(m.doc.items[it.id].start, '11:00');
  assert.equal(m.doc.name, 'B');
});

test('fusión: mismo campo con valores distintos → conflicto explícito, con las dos versiones', () => {
  const p = C.newPlan({ name: 'A', owner: 'u' }), it = C.customItem({ title: 'x', day: '2026-12-05', start: '10:00' }, 'u');
  p.items[it.id] = it;
  const mine = C.clone(p), theirs = C.clone(p);
  mine.items[it.id].start = '09:00'; theirs.items[it.id].start = '12:00';
  const m = C.merge3(p, mine, theirs);
  assert.equal(m.conflicts.length, 1);
  assert.deepEqual([m.conflicts[0].mine, m.conflicts[0].theirs], ['09:00', '12:00']);
  const both = C.resolveConflict(C.clone(m.doc), m.conflicts[0], 'both', 'u');
  const starts = C.values(both.items).map((i) => i.start).sort();
  assert.deepEqual(starts, ['09:00', '12:00'], '«Conservar ambas» guarda las dos');
});

test('fusión: borrado en un lado y editado en el otro no se pierde en silencio', () => {
  const p = C.newPlan({ name: 'A', owner: 'u' }), it = C.customItem({ title: 'x', day: '2026-12-05' }, 'u');
  p.items[it.id] = it;
  const mine = C.clone(p), theirs = C.clone(p);
  delete mine.items[it.id]; theirs.items[it.id].note = 'importante';
  const m = C.merge3(p, mine, theirs);
  assert.equal(m.conflicts.length, 1);
  assert.ok(m.doc.items[it.id], 'se conserva mientras se decide');
  // borrado en un lado sin cambios en el otro: se borra sin preguntar
  const m2 = C.merge3(p, mine, C.clone(p));
  assert.equal(m2.conflicts.length, 0);
  assert.equal(m2.doc.items[it.id], undefined);
});

test('fusión: votos y comentarios de dos dispositivos se suman', () => {
  const p = C.newPlan({ name: 'A', owner: 'u' }), it = C.customItem({ title: 'x', day: '2026-12-05' }, 'u');
  p.items[it.id] = it;
  const mine = C.clone(p), theirs = C.clone(p);
  mine.items[it.id].votes.u = 1; mine.items[it.id].comments.c1 = { id: 'c1', by: 'u', text: 'a' };
  theirs.items[it.id].votes.v = -1; theirs.items[it.id].comments.c2 = { id: 'c2', by: 'v', text: 'b' };
  const m = C.merge3(p, mine, theirs);
  assert.equal(m.conflicts.length, 0);
  assert.deepEqual(m.doc.items[it.id].votes, { u: 1, v: -1 });
  assert.deepEqual(Object.keys(m.doc.items[it.id].comments).sort(), ['c1', 'c2']);
});

test('servidor: control de versión optimista, sin «gana el último»', () => {
  const s = fresh(), cloud = s.cloud, id = s.seed.family.id, rev = cloud.plans[id].rev;
  const doc = C.clone(cloud.plans[id].doc); doc.name = 'Uno';
  assert.ok(cloud.push('alex', 'x', id, rev, doc).ok);
  const doc2 = C.clone(doc); doc2.name = 'Dos';
  const r = cloud.push('alex', 'y', id, rev, doc2);  // base vieja
  assert.ok(r.conflict); assert.equal(cloud.plans[id].doc.name, 'Uno');
});

test('servidor: permisos por rol', () => {
  const s = fresh(), cloud = s.cloud, id = s.seed.family.id, base = cloud.plans[id];
  const edit = C.clone(base.doc); edit.name = 'Cambiado por la amama';
  assert.ok(cloud.push('carmen', 'w', id, base.rev, edit).forbidden, 'solo lectura no edita');
  assert.ok(cloud.push('marta', 'w', id, base.rev, edit).forbidden, 'quien no es miembro no edita');
  const ok = C.clone(base.doc); ok.name = 'Cambiado por Ane';
  assert.ok(cloud.push('ane', 'w', id, base.rev, ok).ok, 'la editora edita');
  const mem = C.clone(cloud.plans[id].doc); mem.members.marta = 'editor';
  assert.ok(cloud.push('ane', 'w', id, cloud.plans[id].rev, mem).forbidden, 'la editora no gestiona permisos');
  // participante: puede proponer y votar, no editar lo confirmado
  const f = s.seed.friends.id, fb = cloud.plans[f], prop = C.clone(fb.doc), n = C.customItem({ title: 'Cine', day: s.sun }, 'lucia', 'proposed');
  prop.items[n.id] = n;
  assert.ok(cloud.push('lucia', 'w', f, fb.rev, prop).ok, 'participante propone');
  const bad = C.clone(cloud.plans[f].doc); C.confirmedItems(bad)[0].start = '08:00';
  assert.ok(cloud.push('lucia', 'w', f, cloud.plans[f].rev, bad).forbidden, 'participante no edita lo confirmado');
  assert.equal(C.can('viewer', 'vote'), false);
  assert.equal(C.can('participant', 'decide'), false);
});

test('dispositivo: sin conexión acumula cambios y los sube al volver; un error no pierde nada', () => {
  const s = fresh(), d = s.devices['alex-phone'], id = s.seed.family.id;
  d.setOnline(false);
  d.edit(id, 'edit', (x) => { x.name = 'Offline'; });
  assert.equal(d.syncState(), 'offline-pending');
  d.setOnline(true); s.cloud.failNext = 1;
  d.sync();
  assert.equal(d.syncState(), 'error');
  assert.equal(d.pendingCount(), 1, 'el cambio sigue guardado');
  d.sync();
  assert.equal(d.syncState(), 'synced');
  assert.equal(s.cloud.plans[id].doc.name, 'Offline');
});

test('dispositivo: borrar datos locales y volver a entrar recupera lo sincronizado', () => {
  const s = fresh(), d = s.devices['alex-phone'], n = d.plans().length;
  assert.equal(d.clearLocalData(), 0);
  assert.equal(d.plans().length, 0);
  d.signIn('alex'); d.sync();
  assert.equal(d.plans().length, n);
});

test('historial: restaurar crea versión nueva y conserva las anteriores', () => {
  const s = fresh(), d = s.devices['alex-phone'], id = s.seed.family.id, before = s.cloud.history('alex', id).length;
  d.edit(id, 'edit', (x) => { x.items = {}; }); d.sync();
  const h = s.cloud.history('alex', id), first = h[h.length - 1];
  d.restore(id, first.rev);
  assert.equal(s.cloud.history('alex', id).length, before + 2);
  assert.ok(Object.keys(d.get(id).items).length > 0);
});

test('planificador: detecta solape, falta de tiempo para desplazarse y día cargado', () => {
  const s = fresh(), B = s.byId, day = s.sat;
  const items = ['e1', 'e2', 'e14', 'e6'].map((e) => C.itemFromEvent(B[e], day, 'alex'));
  const types = C.analyzeDay(items).issues.map((i) => i.type);
  assert.ok(types.includes('overlap'));
  assert.ok(types.includes('travel'));
  const many = ['e1', 'e3', 'e5', 'e14', 'e15', 'e4', 'e10'].map((e) => C.itemFromEvent(B[e], day, 'alex'));
  assert.ok(C.analyzeDay(many).issues.some((i) => i.type === 'overload'));
  const t = C.travel(B.e1, B.e6);
  assert.equal(t.mode, 'car'); assert.ok(t.min > 45 && t.min < 120);
  assert.equal(C.travel(B.e4, B.e13).mode, 'same');
});

test('exportación: .ics válido, enlace de Google Calendar y texto', () => {
  const s = fresh(), p = s.devices['alex-phone'].get(s.seed.family.id);
  const ics = C.toICS(p, '20261201T000000Z');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.trim().endsWith('END:VCALENDAR'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, C.confirmedItems(p).length, 'solo las confirmadas');
  assert.match(ics, /DTSTART;TZID=Europe\/Madrid:\d{8}T\d{6}/);
  assert.ok(!ics.replace(/\r\n/g, '').includes('\n'), 'todas las líneas acaban en CRLF');
  const g = C.gcalLink(p, C.confirmedItems(p)[0]);
  assert.match(g, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=/);
  assert.match(C.itineraryText(p), /Navidad con los primos/);
});

test('importación: valida, no sobrescribe y rechaza archivos ajenos', () => {
  const s = fresh(), d = s.devices['alex-phone'], plans = d.plans();
  const ids = {}; plans.forEach((p) => { ids[p.id] = 1; });
  const r = C.parseImport(C.exportJSON(plans), 'alex', ids);
  assert.equal(r.plans.length, plans.length);
  r.plans.forEach((p) => { assert.ok(!ids[p.id], 'id nuevo'); assert.equal(C.roleOf(p, 'alex'), 'owner'); });
  assert.ok(C.parseImport('{"x":1}', 'alex').error);
  assert.ok(C.parseImport('no es json', 'alex').error);
});

test('vista pública: sin personas, comentarios, votos, notas ni propuestas', () => {
  const s = fresh(), id = s.seed.family.id, t = s.cloud.setPublic('alex', id, true).token, v = s.cloud.publicView(t);
  assert.equal(Object.keys(v.doc.members).length, 0);
  assert.ok(C.values(v.doc.items).every((i) => i.status === 'ok' && !i.by && !i.note && !Object.keys(i.comments).length));
  s.cloud.setPublic('alex', id, false);
  assert.equal(s.cloud.publicView(t), null, 'desactivar corta el enlace');
});

test('la demo no hace llamadas de red ni lleva credenciales', () => {
  const fs = require('node:fs'), path = require('node:path'), src = path.join(__dirname, '..', 'src');
  for (const f of fs.readdirSync(src)) {
    const t = fs.readFileSync(path.join(src, f), 'utf8');
    assert.ok(!/\bfetch\(|XMLHttpRequest|WebSocket|supabase\.co|sb_publishable|apikey/i.test(t), f + ' no llama a la red');
  }
});
