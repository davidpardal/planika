// Pruebas del motor de planes hechos (site/motor.js) con planes inventados: node --test tests/js/motor.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../../site/motor.js');

const DAY = '2026-12-12', SUN = '2026-12-13';
// Un punto de partida en Vitoria y desplazamientos en metros (aprox.: 0,001° de latitud ≈ 111 m)
const C = { lat: 42.8467, lon: -2.6716 };
let n = 0;
function ev(o) {
  n += 1;
  return Object.assign({ id: 'e' + n, title: 'Plan ' + n, category: 'musica', subtype: '', start: DAY, end: DAY, time: '', province_code: '01',
    city: 'Vitoria-Gasteiz', venue: 'Sala ' + n, lat: C.lat, lon: C.lon, price: '10 €', free: false, tk: false, ft: false, audience: '', sessions: null }, o);
}
const at = (m) => ({ lat: C.lat + m / 111000, lon: C.lon });  // m metros al norte
const base = { center: C, radius: 6, cityKey: 'vitoria-gasteiz', prov: '01' };
const make = (events, o) => M.make(events, Object.assign({ days: [DAY], who: 'pareja', pace: 'normal' }, base, o));
const best = (r) => r.options[0].days[0].items;
const fin = (it) => (it.start != null ? it.start : it.from) + M.DUR[it.e.category];

// Ninguno empieza antes de que acabe (≈) el anterior y dé tiempo a llegar
function assertNoClash(items) {
  for (let k = 1; k < items.length; k++) {
    const a = items[k - 1], b = items[k], s = b.start != null ? b.start : b.from;
    assert.ok(s >= fin(a) + (b.hop ? b.hop.min : 0), `${b.e.title} empieza antes de que acabe ${a.e.title}`);
  }
}

test('arma un día con planes de mañana, tarde y noche, en orden y a pie', () => {
  const es = [ev({ title: 'Teatro', category: 'escena', time: '12:00', ...at(0) }), ev({ title: 'Expo guiada', category: 'expos', time: '17:00', ...at(400) }),
    ev({ title: 'Concierto', category: 'musica', time: '20:30', ...at(800) })];
  const r = make(es);
  const it = best(r);
  assert.deepEqual(it.map((x) => x.e.title), ['Teatro', 'Expo guiada', 'Concierto']);
  assert.deepEqual(it.map((x) => x.start), [720, 1020, 1230]);
  assert.equal(it[0].hop, null);
  assert.equal(it[1].hop.mode, 'walk');
  assert.ok(it[1].hop.min >= 5 && it[1].hop.min <= 8, 'unos 400 m ×1,3 a 4,8 km/h ≈ 6 min: ' + it[1].hop.min);
  assert.equal(r.options[0].days[0].first, 720);
  assert.equal(r.few, false);
  assertNoClash(it);
});

test('no encadena dos que se pisan con la duración estimada', () => {
  const es = [ev({ title: 'A 18:00', time: '18:00', ...at(0) }), ev({ title: 'A 19:00', time: '19:00', ...at(100) }), ev({ title: 'A 21:00', time: '21:00', ...at(200) })];
  for (const pace of ['tranquilo', 'normal', 'intenso']) {
    for (const op of make(es, { pace }).options) {
      const t = op.days[0].items.map((x) => x.e.title);
      assert.ok(!(t.includes('A 18:00') && t.includes('A 19:00')), 'dos conciertos con una hora entre medias: ' + t);
      assertNoClash(op.days[0].items);
    }
  }
});

test('no propone cruzar media provincia entre dos planes, y lo que cae fuera del radio no entra', () => {
  const es = [ev({ title: 'Cerca', category: 'escena', time: '12:00', ...at(0) }), ev({ title: 'Lejos', category: 'musica', time: '19:00', ...at(14000) }),
    ev({ title: 'Fuera', category: 'musica', time: '20:00', ...at(30000) })];
  const r = make(es, { radius: 20 });
  for (const op of r.options) {
    const t = op.days[0].items.map((x) => x.e.title);
    assert.ok(!t.includes('Fuera'), 'a 30 km del centro, fuera del radio');
    assert.ok(!(t.includes('Cerca') && t.includes('Lejos')), 'a 14 km (×1,3) no se encadenan');
  }
  const t = make([ev({ title: 'X', time: '12:00', ...at(0) }), ev({ title: 'Y', category: 'escena', time: '18:00', ...at(5000) })]);
  assert.equal(best(t)[1].hop.mode, 'transit', 'a 5 km: en transporte (estimado)');
});

test('en familia: lo infantil sí; tarde de noche, para adultos o duro, no', () => {
  const es = [ev({ title: 'Cuentacuentos', category: 'infantil', time: '12:00', ...at(0) }),
    ev({ title: 'Concierto de rock', category: 'musica', time: '18:00', ...at(100) }),
    ev({ title: 'Teatro familiar de títeres', category: 'escena', time: '17:30', ...at(200) }),
    ev({ title: 'Cine: Violación', category: 'cine', time: '19:00', audience: '', ...at(300) }),
    ev({ title: 'Monólogo stand-up', category: 'escena', time: '20:00', ...at(300) }),
    ev({ title: 'Jazz', category: 'musica', time: '22:00', ...at(300) })];
  const titles = new Set(make(es, { who: 'familia' }).options.flatMap((o) => o.days[0].items.map((x) => x.e.title)));
  assert.ok(titles.has('Cuentacuentos') && titles.has('Teatro familiar de títeres'), [...titles].join(', '));
  for (const t of ['Concierto de rock', 'Cine: Violación', 'Monólogo stand-up', 'Jazz']) assert.ok(!titles.has(t), t + ' no es para ir con niños');
  const kids = best(make(es, { who: 'familia' })).find((x) => x.e.title === 'Cuentacuentos');
  assert.ok(kids.why.includes('kids'));
  // y al revés: en pareja no se proponen planes infantiles
  const adult = new Set(make(es, { who: 'pareja' }).options.flatMap((o) => o.days[0].items.map((x) => x.e.title)));
  assert.ok(!adult.has('Cuentacuentos') && !adult.has('Teatro familiar de títeres'));
});

test('solo gratis', () => {
  const es = [ev({ title: 'Gratis 1', category: 'escena', time: '12:00', free: true, ...at(0) }), ev({ title: 'De pago', category: 'escena', time: '17:00', ...at(100) }),
    ev({ title: 'Gratis 2', category: 'musica', time: '20:00', free: true, ...at(200) })];
  const it = best(make(es, { free: true }));
  assert.deepEqual(it.map((x) => x.e.title), ['Gratis 1', 'Gratis 2']);
  assert.ok(it.every((x) => x.why.includes('free')));
});

test('hoy: nada que ya haya empezado ni que empiece en menos de 20 minutos', () => {
  const es = [ev({ title: 'Mediodía', category: 'escena', time: '12:00', ...at(0) }), ev({ title: 'Ya mismo', time: '16:10', ...at(50) }),
    ev({ title: 'Tarde', category: 'escena', time: '17:00', ...at(100) }), ev({ title: 'Noche', time: '20:00', ...at(200) })];
  const t = best(make(es, { now: { day: DAY, min: 16 * 60 } })).map((x) => x.e.title);
  assert.deepEqual(t, ['Tarde', 'Noche']);
  // otro día, sí
  assert.ok(best(make(es, { now: { day: '2026-12-11', min: 16 * 60 } })).some((x) => x.e.title === 'Mediodía'));
});

test('lo que no tiene hora fija (una expo de varios días) va en un hueco, después de abrir, con aviso', () => {
  const es = [ev({ title: 'Expo', category: 'expos', start: '2026-11-01', end: '2026-12-31', time: '11:00', ...at(300) }),
    ev({ title: 'Teatro', category: 'escena', time: '18:00', ...at(0) }), ev({ title: 'Concierto', category: 'musica', time: '21:00', ...at(100) })];
  const it = best(make(es));
  assert.deepEqual(it.map((x) => x.e.title), ['Expo', 'Teatro', 'Concierto']);
  const x = it[0];
  assert.equal(x.fixed, false);
  assert.equal(x.start, null);
  assert.ok(x.from >= 660, 'no antes de que abra (11:00)');
  assert.equal(x.opens, 660);
  assert.equal(x.warn, 'checkhours');
  assertNoClash(it);
});

test('una obra con varias semanas en cartel avisa de confirmar el día', () => {
  const it = best(make([ev({ title: 'Obra', category: 'escena', start: '2026-12-01', end: '2026-12-20', time: '20:00', ...at(0) })]));
  assert.equal(it[0].warn, 'checkday');
  assert.equal(it[0].start, 1200);
});

test('las visitas permanentes solo entran si la web las da por disponibles', () => {
  const es = [ev({ title: 'Museo', category: 'expos', subtype: 'Permanente', start: '2014-01-01', end: '2028-01-07', ...at(0) }),
    ev({ title: 'Teatro', category: 'escena', time: '18:00', ...at(100) })];
  assert.ok(!best(make(es)).some((x) => x.e.title === 'Museo'));
  const it = best(make(es, { avail: (e, d) => e.subtype === 'Permanente' || (e.start <= d && e.end >= d) }));
  const m = it.find((x) => x.e.title === 'Museo');
  assert.ok(m && !m.fixed && m.warn === 'checkhours');
});

test('sin coordenadas exactas: entra si es de la localidad, con el trayecto como desconocido', () => {
  const es = [ev({ title: 'Sin sitio', category: 'escena', time: '12:00', lat: null, lon: null, venue: '' }), ev({ title: 'Con sitio', time: '19:00', ...at(0) }),
    ev({ title: 'Otra ciudad', category: 'escena', time: '17:00', lat: null, lon: null, city: 'Bilbao', province_code: '48' })];
  const it = best(make(es));
  assert.deepEqual(it.map((x) => x.e.title), ['Sin sitio', 'Con sitio']);
  assert.equal(it[1].hop.mode, 'unknown');
  assert.equal(it[1].hop.min, 40);
});

test('fin de semana: el domingo no repite lo del sábado', () => {
  const run = { start: DAY, end: SUN };
  const es = [ev({ title: 'Feria', category: 'gastro', ...run, ...at(0) }), ev({ title: 'Expo', category: 'expos', ...run, time: '10:00', ...at(50) }),
    ev({ title: 'Sáb teatro', category: 'escena', time: '18:00', ...at(100) }), ev({ title: 'Dom teatro', category: 'escena', start: SUN, end: SUN, time: '18:00', ...at(100) }),
    ev({ title: 'Dom música', start: SUN, end: SUN, time: '12:00', ...at(150) })];
  const r = make(es, { days: [DAY, SUN] });
  for (const op of r.options) {
    assert.equal(op.days.length, 2);
    const a = new Set(op.days[0].items.map((x) => x.id));
    assert.ok(op.days[1].items.every((x) => !a.has(x.id)), 'repite en domingo');
    assert.ok(op.days[1].items.every((x) => x.day === SUN));
  }
});

test('varias opciones, distintas entre sí, y siempre las mismas para lo mismo', () => {
  const es = [];
  for (let k = 0; k < 6; k++) es.push(ev({ category: ['escena', 'musica', 'expos', 'cine', 'charlas', 'gastro'][k], time: ['11:00', '12:30', '17:00', '18:00', '20:00', '21:00'][k], ...at(k * 150) }));
  const r = make(es, { max: 3 });
  assert.ok(r.options.length >= 2);
  for (let i = 0; i < r.options.length; i++) for (let j = i + 1; j < r.options.length; j++) {
    const a = new Set(r.options[i].days[0].items.map((x) => x.id)), b = r.options[j].days[0].items.map((x) => x.id);
    const shared = b.filter((x) => a.has(x)).length;
    assert.ok(shared / Math.min(a.size, b.length) < 0.5, 'dos opciones casi iguales');
  }
  assert.deepEqual(JSON.stringify(make(es, { max: 3 }).options.map((o) => o.days[0].items.map((x) => x.id))),
    JSON.stringify(r.options.map((o) => o.days[0].items.map((x) => x.id))));
});

test('sin nada que encaje: sin opciones y «pocos»', () => {
  const r = make([ev({ title: 'Ayer', start: '2026-12-11', end: '2026-12-11', time: '20:00' })]);
  assert.equal(r.options.length, 0);
  assert.equal(r.few, true);
  assert.equal(make([], { days: [] }).few, true);
});

test('lugares: localidades con su centro, sin contar las coordenadas aproximadas', () => {
  const es = [ev({ city: 'Bilbao', province_code: '48', lat: 43.26, lon: -2.93 }), ev({ city: 'Bilbao', province_code: '48', lat: 43.27, lon: -2.94 }),
    ev({ city: 'Bilbao', province_code: '48', lat: 43.26, lon: -2.92 }), ev({ city: 'BILBAO', province_code: '48', lat: 40, lon: -3 }),
    ev({ city: 'Getxo', province_code: '48', lat: 43.35, lon: -3.01 })];
  const p = M.places(es, { approx: (e) => e.lat === 40 });
  assert.equal(p[0].city, 'Bilbao');
  assert.equal(p[0].n, 4);
  assert.equal(p[0].key, '48|bilbao');
  assert.deepEqual([p[0].lat, p[0].lon], [43.26, -2.93]);
  assert.equal(p[1].city, 'Getxo');
});
