// Pruebas de la relevancia de la portada (site/rank.js) con planes inventados: node --test tests/js/rank.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../../site/rank.js');

const DAY = '2026-12-12', NEXT = '2026-12-13';
let n = 0;
function it(o) {
  n += 1;
  return Object.assign({ id: 'e' + String(n).padStart(3, '0'), day: DAY, q: 8, cc: 'ES', src: 'Fuente ' + n, city: 'ciudad ' + n, prov: String(n % 50).padStart(2, '0'),
    cat: ['musica', 'teatro', 'infantil', 'exposiciones', 'gastro'][n % 5], ser: '', dup: 'plan ' + n + '|ciudad ' + n, one: 1, span: 0, time: '18:00', ft: 0 }, o);
}
const ES = { country: 'ES', national: true, today: DAY, tomorrow: NEXT };
const window12 = (list) => list.slice(0, R.WINDOW);
const count = (list, k, v) => list.filter((x) => x[k] === v).length;

test('España primero en la portada general: lo de Francia del mismo día va detrás, pero sigue en la lista', () => {
  const fr = Array.from({ length: 8 }, () => it({ cc: 'FR', q: 10, prov: 'FR33', city: 'burdeos', src: 'OpenAgenda' }));
  // Aunque los de aquí se parezcan entre sí (misma provincia y tipo), la variedad no pasa lo de fuera delante
  const es = Array.from({ length: 8 }, () => it({ q: 5, prov: '48', cat: 'musica' }));
  const out = R.order(fr.concat(es), ES);
  assert.equal(out.length, 16);
  assert.ok(out.slice(0, 8).every((x) => x.cc === 'ES'), 'los 8 primeros son de España');
  assert.ok(out.slice(8).every((x) => x.cc === 'FR'), 'los de Francia, después');
});

test('sin país en el contexto (búsqueda o lugar elegido fuera), lo de fuera compite por su nota', () => {
  const fr = it({ cc: 'FR', q: 10, prov: 'FR31' }), es = it({ q: 6 });
  assert.equal(R.order([es, fr], { country: '', national: false })[0].id, fr.id);
});

test('por días: nada de mañana pasa delante de lo de hoy', () => {
  const out = R.order([it({ day: NEXT, q: 10 }), it({ q: 3 }), it({ day: NEXT, q: 10 }), it({ q: 4 })], ES);
  assert.deepEqual(out.map((x) => x.day), [DAY, DAY, NEXT, NEXT]);
});

test('ninguna fuente, ciudad ni serie acapara las 12 primeras tarjetas', () => {
  const big = Array.from({ length: 30 }, (_, i) => it({ src: 'Open Data Euskadi', city: 'durango', prov: '48', q: 10, ser: 'durangoko azoka 2026',
    dup: 'durangoko azoka 2026: acto ' + i + '|durango' }));
  const rest = Array.from({ length: 20 }, () => it({ q: 7 }));
  const top = window12(R.order(big.concat(rest), ES));
  assert.ok(count(top, 'src', 'Open Data Euskadi') <= 1, 'la serie va de una en una');
  assert.ok(count(top, 'city', 'durango') <= 2);
});

test('el mismo título en la misma ciudad no sale dos veces en un tramo', () => {
  const a = it({ dup: 'mercado de navidad|vitoria', q: 10, src: 'A' }), b = it({ dup: 'mercado de navidad|vitoria', q: 10, src: 'B' });
  const top = window12(R.order([a, b].concat(Array.from({ length: 12 }, () => it({ q: 6 }))), ES));
  assert.equal(top.filter((x) => x.dup === 'mercado de navidad|vitoria').length, 1);
});

test('el orden no depende del orden de entrada', () => {
  const items = Array.from({ length: 60 }, (_, i) => it({ q: i % 7 + 3, src: 'F' + (i % 4), city: 'c' + (i % 5), time: String(10 + (i % 9)) + ':00' }));
  const a = R.order(items, ES).map((x) => x.id);
  const b = R.order(items.slice().reverse(), ES).map((x) => x.id);
  assert.deepEqual(a, b);
});

test('Destacados: fichas completas, sin visitas permanentes ni de fuera, variadas y de varios días', () => {
  const items = [
    ...Array.from({ length: 12 }, () => it({ q: 10, src: 'Ajuntament de Barcelona', city: 'barcelona', prov: '08' })),
    ...Array.from({ length: 6 }, () => it({ q: 10, day: NEXT })),
    ...Array.from({ length: 6 }, () => it({ q: 9, day: '2026-12-14' })),
    it({ q: 4 }), it({ q: 10, day: '9999-12-31' }), it({ q: 10, cc: 'FR', prov: 'FR31' }),
  ];
  const picks = R.pick(items, ES, 10);
  assert.equal(picks.length, 10);
  assert.ok(picks.every((x) => x.q >= 5 && x.day < '9999' && x.cc === 'ES'));
  assert.ok(count(picks, 'src', 'Ajuntament de Barcelona') <= 2);
  assert.ok(count(picks, 'day', DAY) <= 3, 'como mucho 3 de hoy');
  assert.equal(picks[0].day, DAY, 'hoy va primero');
});

test('series: el prefijo antes de «:» o « - »', () => {
  assert.equal(R.series('Durangoko Azoka 2026: Presentación de libro'), 'durangoko azoka 2026');
  assert.equal(R.series('Real Madrid - FC Barcelona'), 'real madrid');
  assert.equal(R.series('Concierto de Navidad'), '');
});
