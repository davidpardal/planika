/* Planika · relevancia de los planes: el orden de la lista de la portada («⭐ Destacados» es solo de los de pago).
 *
 * Destacados primero. En cada grupo va primero el día más cercano, con relevancia dentro del día: la nota de la ficha
 * (q, de 0 a 10, calculada al generar los datos en planes/rank.py: descripción, imagen, hora, lugar, coordenadas,
 * precio, enlace, título descriptivo y, fuera de España, si está traducida), que sea un plan de un solo día y el país
 * del contexto. Y con diversidad: en cada tramo de 12 tarjetas ninguna fuente, ciudad, provincia, serie («Durangoko
 * Azoka 2026: …»), tipo de plan ni título repetido acapara la pantalla.
 *
 * Nada se borra: lo de otros países sigue en la lista; en la portada general (sin búsqueda, sin lugar y sin ubicación)
 * va detrás de lo de España del mismo día, y sale arriba cuando se busca, se elige ese lugar o se está cerca.
 *
 * Es el mismo algoritmo que planes/rank.py (que ordena core.js y el HTML estático de la portada);
 * tests/test_rank.py comprueba que los dos dan el mismo orden. No toca el DOM.
 * En Node (pruebas): require('./rank.js'). En la web: window.PlanikaRank.
 */
(function (root, factory) {
  var R = factory();
  if (typeof module === 'object' && module.exports) module.exports = R; else root.PlanikaRank = R;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var FOREIGN = 20, WINDOW = 12, HEAD = 60, LIMIT = 300, LOOK = 250;
  // [clave, máximo por tramo, peso de saltárselo]
  var CAPS = [['dup', 1, 4], ['ser', 1, 3], ['src', 3, 2], ['city', 2, 2], ['prov', 3, 1], ['cat', 3, 1]];
  var SERIES = /^(.{6,60}?)\s*(?::|\s[-–|]\s)\s*\S/;

  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function squash(s) { return s.split(/\s+/).filter(Boolean).join(' '); }
  function series(title) { var m = SERIES.exec(String(title || '')); return m ? squash(norm(m[1])) : ''; }
  function country(code) { var c = String(code || ''); return /^[A-Za-z]{2}/.test(c) ? c.slice(0, 2) : 'ES'; }

  function score(it, ctx) {
    var s = it.q + it.one;
    if (it.span > 30 && !it.one) s -= 1;  // exposición de meses: menos «plan para hoy»
    if (ctx.country && it.cc !== ctx.country) s -= FOREIGN;
    return s;
  }
  function cmp(a, b) {  // a y b: [puntos, item]; más puntos primero, luego hora e id (igual que planes/rank.py)
    if (a[0] !== b[0]) return b[0] - a[0];
    if (a[1].time !== b[1].time) return a[1].time < b[1].time ? -1 : 1;
    return a[1].id < b[1].id ? -1 : a[1].id > b[1].id ? 1 : 0;
  }
  function diversify(cands, caps, n, ctx, window) {
    caps = caps.filter(function (c) { return ctx.national || c[0] !== 'prov'; });
    // la variedad nunca pasa lo de fuera delante de lo del país de la agenda
    var band = function (c) { return ctx.country && c.cc !== ctx.country ? 1 : 0; };
    var out = [], pool = cands.slice();
    while (pool.length && out.length < n) {
      var recent = window > 1 ? out.slice(-(window - 1)) : [], counts = {};
      caps.forEach(function (c) { counts[c[0]] = {}; });
      recent.forEach(function (r) {
        caps.forEach(function (c) { var v = r[c[0]]; if (v) counts[c[0]][v] = (counts[c[0]][v] || 0) + 1; });
      });
      var best = 0, bestW = -1, b0 = band(pool[0]);
      for (var i = 0; i < pool.length && i < LOOK; i++) {
        var c = pool[i], w = 0;
        if (band(c) !== b0) break;
        for (var k = 0; k < caps.length; k++) { var v = c[caps[k][0]]; if (v && (counts[caps[k][0]][v] || 0) >= caps[k][1]) w += caps[k][2]; }
        if (bestW < 0 || w < bestW) { best = i; bestW = w; if (!w) break; }
      }
      out.push(pool.splice(best, 1)[0]);
    }
    return out.concat(pool);
  }
  // items: [{id, day, q, cc, src, city, prov, cat, ser, dup, one, span, time, ft}]; ctx: {country, national}
  function order(items, ctx) {
    var days = {}, keys = [], counts = [0, 0];
    items.forEach(function (it) {
      var key = (it.ft ? '0:' : '1:') + it.day;
      if (!days[key]) { days[key] = []; keys.push(key); }
      days[key].push(it);
    });
    keys.sort();
    var out = [];
    keys.forEach(function (key) {
      var group = Number(key[0]);
      var bucket = days[key].map(function (it) { return [score(it, ctx), it]; }).sort(cmp).map(function (x) { return x[1]; });
      if (counts[group] < LIMIT) bucket = diversify(bucket, CAPS, Math.min(HEAD, bucket.length), ctx, WINDOW);
      for (var i = 0; i < bucket.length; i++) out.push(bucket[i]);
      counts[group] += bucket.length;
    });
    return out;
  }
  return { order: order, score: score, series: series, norm: norm, country: country, WINDOW: WINDOW, CAPS: CAPS, FOREIGN: FOREIGN };
});
