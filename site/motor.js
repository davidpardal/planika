/* Planika · motor de planes hechos («Hazme un plan»).
 *
 * Con los planes de la agenda que ya tiene la web arma uno o varios días: elige, para dónde, cuándo y con quién, los
 * que encajan en horario y en distancia, y explica por qué. No inventa datos: los planes solo traen la hora de inicio,
 * así que la duración de cada uno es una estimación por tipo de plan (se marca «≈» en la web y no se guarda); los
 * paseos salen de las coordenadas (en línea recta ×1,3, a 4,8 km/h, como en la agenda de Mi plan); y lo que no tiene
 * hora fija va «por la mañana / por la tarde» con aviso de mirar el horario.
 *
 * No toca el DOM ni guarda nada: recibe la lista de planes y devuelve opciones. La web (app.js) le pasa sus propias
 * reglas de «este plan se puede hacer ese día» (onDay, con lo que ya ha empezado hoy) y de coordenadas aproximadas,
 * y guarda el resultado como un plan normal de «Mis planes» (mismo formato: [[id, día], …]).
 *
 * En Node (pruebas): const M = require('./motor.js'). En la web: window.PlanikaMotor.
 */
(function (root, factory) {
  var M = factory();
  if (typeof module === 'object' && module.exports) module.exports = M; else root.PlanikaMotor = M;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Duración estimada (min) por tipo de plan: solo para no encadenar dos que se pisan. Se enseña como «≈» y no se guarda.
  var DUR = { musica: 120, escena: 120, cine: 120, deporte: 120, charlas: 90, infantil: 75, expos: 75, gastro: 90, fiestas: 90,
    navidad: 60, naturaleza: 120, otros: 90, ocio: 75, parques: 90, aventura: 150, bienestar: 120, experiencias: 120, escapadas: 120 };
  // Se pueden coger empezados y suelen estar abiertos un rato largo (como OPEN_CATS en app.js)
  var OPEN = { expos: 1, gastro: 1, fiestas: 1, navidad: 1, naturaleza: 1, otros: 1, parques: 1, ocio: 1, bienestar: 1, experiencias: 1, aventura: 1 };
  // Cuánto encaja cada tipo de plan según con quién vas (0: no se propone)
  var WHO = {
    familia: { infantil: 10, parques: 10, navidad: 8, fiestas: 6, naturaleza: 6, ocio: 6, aventura: 5, gastro: 4, expos: 4, deporte: 4, cine: 3, escena: 3, musica: 2, charlas: 2, otros: 3, experiencias: 2, bienestar: 0, escapadas: 0 },
    pareja: { escena: 10, musica: 10, experiencias: 10, bienestar: 10, gastro: 9, expos: 8, cine: 7, naturaleza: 7, navidad: 6, ocio: 6, aventura: 6, fiestas: 5, charlas: 4, deporte: 4, otros: 4, infantil: 0, parques: 0, escapadas: 0 },
    amigos: { musica: 10, fiestas: 10, ocio: 10, deporte: 9, gastro: 9, aventura: 9, escena: 7, experiencias: 7, navidad: 6, cine: 5, expos: 4, bienestar: 4, charlas: 3, otros: 4, infantil: 0, parques: 0, escapadas: 0 },
    solo: { expos: 10, charlas: 8, cine: 9, musica: 8, escena: 8, naturaleza: 8, deporte: 6, gastro: 5, navidad: 5, fiestas: 4, otros: 4, experiencias: 4, bienestar: 6, ocio: 3, aventura: 5, infantil: 0, parques: 0, escapadas: 0 }
  };
  var PACE = { tranquilo: 2, normal: 3, intenso: 4 };
  // Para niños o familias, también en euskera, catalán, gallego e inglés (títulos, subtipo y público)
  var KIDS = /nin[oa]s?\b|infan|famil|haur|umeentzat|ipuin|nens\b|petits|nenos|cativos|peque|cuentacuentos|contacontes|titere|titella|marioneta|ludoteca|bebe|\bkids?\b|children/;
  // Fichas que son un programa entero («Programación de Navidad en…»), no un plan concreto: bajan
  var UMBRELLA = /^programa(cion)?\b|programa completo|^agenda\b/;
  // Talleres y cursos suelen pedir inscripción previa: solo suben en familia
  var WORKSHOP = /taller|workshop|curso\b|curs\b|ikastaro|inscripcion|inscripcio/;
  // En familia, cine, teatro, música y charlas solo si son para niños o familias; y fuera títulos duros
  var FAM_NEEDS_KIDS = { cine: 1, escena: 1, musica: 1, charlas: 1 };
  var HARD = /violaci|viola\b|asesin|terror|horror|gore|sexo|sexual|porno|droga|suicid|tortura|holocaust|genocid/;
  var ADULT = /\+ ?18|solo adultos|adults only|erotic|cabaret|burlesque|stand.?up|monologo|cata de vino|after ?work|copas|tardeo|techno|\brave\b|\bdj\b/;
  var WALK_KMH = 4.8, DETOUR = 1.3, BUFFER = 15;

  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function mins(t) { var m = /^(\d{1,2})[:.](\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function km(a, b) {
    var R = 6371, rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function days(a, b) { return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 864e5); }
  function slotOf(m) { return m < 14 * 60 ? 'manana' : m < 20 * 60 ? 'tarde' : 'noche'; }
  function isPerm(e) { return e.subtype === 'Permanente'; }
  // Por defecto (pruebas): el mismo criterio de días que app.js, sin la hora actual
  function availDefault(e, d) { if (isPerm(e)) return false; if (e.sessions) return e.sessions.indexOf(d) >= 0; return e.start <= d && e.end >= d; }

  // ---------- lugares: localidades con planes, con su centro (mediana de las coordenadas exactas)
  function places(events, opt) {
    opt = opt || {};
    var approx = opt.approx || function () { return false; }, by = {};
    events.forEach(function (e) {
      if (!e.city || !e.province_code) return;
      var k = e.province_code + '|' + norm(e.city), p = by[k] || (by[k] = { key: k, prov: e.province_code, names: {}, n: 0, lat: [], lon: [] });
      p.n++; p.names[e.city] = (p.names[e.city] || 0) + 1;
      if (e.lat != null && !approx(e)) { p.lat.push(e.lat); p.lon.push(e.lon); }
    });
    var med = function (a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : null; };
    return Object.keys(by).map(function (k) {
      var p = by[k], name = Object.keys(p.names).sort(function (a, b) { return p.names[b] - p.names[a]; })[0];
      return { key: k, city: name, cityKey: norm(name), prov: p.prov, n: p.n, lat: med(p.lat), lon: med(p.lon) };
    }).sort(function (a, b) { return b.n - a.n || (a.city < b.city ? -1 : 1); });
  }

  // ---------- candidatos de un día
  // Límite diario por persona en céntimos. Solo precios individuales simples o intervalos
  // cerrados. No deducimos un máximo de «desde», precios de grupo, horas ni abonos.
  function admission(e) {
    var text = norm(e.price).trim().replace(/^(?:preus?|precios?|general)\s*:\s*/, '');
    if (e.free && !/\d\s*(?:€|eur)|€\s*\d/.test(text)) return 0;
    var m = /^(?:de\s+)?(\d{1,5}(?:[.,]\d{1,2})?)(?:\s*(?:€|eur|euros?)?\s*(?:a|[-–/])\s*(\d{1,5}(?:[.,]\d{1,2})?))?\s*(?:€|eur|euros?)(?:\s+(?:por persona|per persona))?$/.exec(text);
    if (!m || (/^de /.test(text) && !m[2])) return null;
    return Math.round(100 * Math.max(Number(m[1].replace(',', '.')), Number((m[2] || '0').replace(',', '.'))));
  }
  function cost(list) {
    return list.reduce(function (total, c) { return total == null || c.cents == null ? null : total + c.cents; }, 0);
  }
  function fits(list, budget) {
    if (budget == null) return true;
    var total = cost(list);
    return total != null && total <= budget;
  }

  function candidates(events, day, o) {
    var aff = WHO[o.who] || WHO.pareja, out = [], fam = o.who === 'familia';
    var from = o.now && o.now.day === day ? o.now.min + 20 : 0;
    events.forEach(function (e) {
      if (!o.avail(e, day) || o.exclude[e.id]) return;
      if (o.free && !e.free) return;
      var a = aff[e.category]; if (a == null) a = 3;
      var txt = norm((e.title || '') + ' ' + (e.subtype || '') + ' ' + (e.audience || '')), kids = KIDS.test(txt) || e.category === 'infantil' || e.category === 'parques';
      if (fam) {
        if (kids) a = Math.max(a, 8) + 2;
        if (ADULT.test(txt) || HARD.test(norm(e.title)) || (/adult/.test(norm(e.audience)) && !kids) || (FAM_NEEDS_KIDS[e.category] && !kids)) return;
      } else if (kids) return;  // sin niños no se proponen planes infantiles ni familiares
      if (!a) return;
      // dónde: dentro del radio si sus coordenadas son exactas; si no, solo si es de la misma localidad
      var exact = e.lat != null && !o.approx(e), dist = null;
      if (o.center && exact) { dist = km(o.center, e); if (dist > o.radius) return; }
      else if (o.cityKey) { if (norm(e.city) !== o.cityKey || e.province_code !== o.prov) return; }
      else if (o.center) return;
      var t = mins(e.time), span = e.sessions ? 1 : days(e.start, e.end) + 1, perm = isPerm(e);
      var open = !!OPEN[e.category] && (span > 1 || perm), fixed = t != null && !open;
      if (!fixed && !open && !perm) {
        if (t == null && (e.category === 'fiestas' || e.category === 'navidad' || e.category === 'gastro')) open = true;  // fiesta o mercado de un día sin hora
        else return;  // un concierto sin hora no se puede encajar
      }
      if (fixed && (t < from || t < 10 * 60 || t > (fam ? 20 * 60 + 30 : 22 * 60 + 30))) return;
      if (open && o.now && o.now.day === day && o.now.min > 19 * 60) return;  // a última hora no se manda a una expo
      if (o.timed && (!fixed || perm || span > 1 || !/^([01]?\d|2[0-3])[:.][0-5]\d$/.test(e.time))) return;
      var cents = admission(e);
      if (o.free && cents !== 0) return;
      if (o.budget != null && (cents == null || cents > o.budget)) return;
      var why = [];
      if (fam && kids) why.push('kids');
      if (e.free && cents === 0) why.push('free');
      if (e.ft) why.push('featured');
      if (!perm && (e.sessions || span === 1)) why.push('oneday');
      else if (!perm && span > 1 && days(day, e.end) <= 3 && span > 7) why.push('lastdays');
      var s = a + (e.ft ? 3 : 0) + (why.indexOf('oneday') >= 0 ? 2 : 0) + (why.indexOf('lastdays') >= 0 ? 1.5 : 0) + (e.tk ? 0.5 : 0) +
        - (span > 45 ? 1 : 0) - (!fam && WORKSHOP.test(txt) ? 2.5 : 0) - (UMBRELLA.test(norm(e.title)) ? 3 : 0) - (perm ? 1.5 : 0) - (exact ? 0 : 2) - (dist != null ? Math.min(dist, 10) * 0.15 : 0);
      var warn = fixed && span > 1 && !e.sessions ? 'checkday' : open ? 'checkhours' : '';
      out.push({ e: e, id: e.id, cat: e.category, cents: cents, fixed: fixed, t: fixed ? t : null, opens: open ? t : null, dur: DUR[e.category] || 90,
        exact: exact, s: s, why: why, warn: warn });
    });
    return out;
  }

  // ---------- desplazamiento entre dos (estimado): a pie si da, en transporte si está a pocos km, desconocido sin coordenadas
  function hop(a, b, o) {
    if (a.e.venue && a.e.venue === b.e.venue && norm(a.e.city) === norm(b.e.city)) return { mode: 'same', min: 0, km: 0 };
    if (!a.exact || !b.exact) return { mode: 'unknown', min: 40, km: null };
    var d = km(a.e, b.e) * DETOUR;
    if (d < 0.15) return { mode: 'same', min: 0, km: 0 };
    var w = Math.round(d / WALK_KMH * 60);
    if (w <= o.maxWalk) return { mode: 'walk', min: Math.max(1, w), km: d };
    if (d <= o.maxKm) return { mode: 'transit', min: Math.round(15 + d * 3), km: d };
    return null;
  }
  function hopCost(h) { return !h ? 99 : h.mode === 'unknown' ? 1.5 : h.mode === 'transit' ? 1.5 + h.km * 0.15 : h.mode === 'walk' ? h.min / 30 : 0; }

  // ---------- un día: secuencias de planes con hora (programación dinámica por hora de inicio) y huecos con los sin hora
  function dayStart(day, o) { return o.now && o.now.day === day ? Math.max(600, Math.ceil((o.now.min + 20) / 15) * 15) : 600; }
  function composeDay(day, cands, o) {
    var want = PACE[o.pace] || 3, start = dayStart(day, o);
    var fx = cands.filter(function (c) { return c.fixed; }).sort(function (a, b) { return b.s - a.s; });
    // los mejores de cada franja, para que haya de mañana, tarde y noche aunque una franja tenga muchos más
    var keep = {}, per = { manana: 0, tarde: 0, noche: 0 };
    fx.forEach(function (c, i) { var sl = slotOf(c.t); if (i < 60 || per[sl] < 15) { keep[c.id] = 1; per[sl]++; } });
    fx = fx.filter(function (c) { return keep[c.id]; }).sort(function (a, b) { return a.t - b.t || b.s - a.s; });
    var fl = cands.filter(function (c) { return !c.fixed; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 40);
    var B = 8, best = fx.map(function (c) { return [{ seq: [c], hops: [null], s: c.s + 1.5, cats: [c.cat], slots: [slotOf(c.t)] }]; });
    var seqs = best.map(function (b) { return b[0]; });
    for (var L = 2; L <= want; L++) {
      var next = fx.map(function () { return []; });
      for (var j = 0; j < fx.length; j++) {
        for (var i = 0; i < j; i++) {
          best[i].forEach(function (p) {
            if (p.seq.length !== L - 1) return;
            var a = p.seq[p.seq.length - 1], c = fx[j];
            if (a.id === c.id || a.e.title === c.e.title) return;
            if (o.budget != null && !fits(p.seq.concat(c), o.budget)) return;
            var h = hop(a, c, o); if (!h) return;
            var free = c.t - (a.t + a.dur) - h.min;
            if (free < BUFFER) return;
            var s = p.s + c.s - hopCost(h) - (free > 180 ? (free - 180) / 60 : 0) - (p.cats.indexOf(c.cat) >= 0 ? 3 : 0) +
              (p.slots.indexOf(slotOf(c.t)) < 0 ? 1.5 : 0);
            next[j].push({ seq: p.seq.concat([c]), hops: p.hops.concat([h]), s: s, cats: p.cats.concat([c.cat]), slots: p.slots.concat([slotOf(c.t)]) });
          });
        }
      }
      next.forEach(function (lst, j) { lst.sort(function (a, b) { return b.s - a.s; }); best[j] = best[j].concat(lst.slice(0, B)); lst.slice(0, B).forEach(function (p) { seqs.push(p); }); });
    }
    // Cada secuencia, completada con planes sin hora en los huecos (antes del primero o entre dos) hasta el ritmo elegido
    var plans = [];
    seqs.filter(function (p) { return p.seq[0].t >= start; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 120).forEach(function (p) {
      plans.push(fill(day, p, fl, want, start, o));
    });
    if (!plans.length || plans.every(function (p) { return p.items.length < Math.min(2, want); })) {
      var onlyOpen = fill(day, { seq: [], hops: [], s: 0, cats: [], slots: [] }, fl, want, start, o);
      if (onlyOpen.items.length) plans.push(onlyOpen);
    }
    // primero los que llegan al ritmo elegido; entre iguales, la mejor puntuación
    return plans.filter(function (p) { return p.items.length; }).sort(function (a, b) {
      return Math.min(b.items.length, want) - Math.min(a.items.length, want) || b.s - a.s;
    });
  }
  function fill(day, p, fl, want, start, o) {
    var items = p.seq.map(function (c) { return { c: c, t: c.t }; }), s = p.s, cats = p.cats.slice(), used = {};
    items.forEach(function (it) { used[it.c.id] = 1; });
    var remaining = o.budget == null ? null : o.budget - cost(p.seq);
    for (var guard = 0; items.length < want && guard < 4; guard++) {
      var bestIns = null;
      fl.forEach(function (c) {
        if (used[c.id] || (remaining != null && c.cents > remaining)) return;
        if (items.some(function (it) { return it.c.e.title === c.e.title; })) return;
        // huecos: antes del primero, entre dos, o (solo sin planes con hora) uno detrás de otro
        for (var k = 0; k <= items.length; k++) {
          var prev = items[k - 1], nxt = items[k], h1 = prev ? hop(prev.c, c, o) : null, h2 = nxt ? hop(c, nxt.c, o) : null;
          if ((prev && !h1) || (nxt && !h2)) continue;
          if (!prev && !nxt && items.length) continue;
          var from = prev ? (prev.t != null ? prev.t + prev.c.dur : prev.end) + h1.min + BUFFER : start;
          if (c.opens != null) from = Math.max(from, c.opens);
          var until = nxt ? (nxt.t != null ? nxt.t : nxt.from + nxt.c.dur) - h2.min - BUFFER : 20 * 60;
          if (nxt && nxt.t == null) continue;  // entre dos sin hora no se puede asegurar nada
          if (until - from < c.dur) continue;
          if (!prev && nxt && nxt.t != null && nxt.t < 12 * 60 + 30) continue;  // nada antes de un plan de primera hora
          var sc = c.s - (h1 ? hopCost(h1) : 0) - (h2 ? hopCost(h2) : 0) - (cats.indexOf(c.cat) >= 0 ? 3 : 0);
          // sin coordenadas en ninguno de los dos lados, mejor no encadenar a ciegas
          if ((h1 && h1.mode === 'unknown') && (h2 && h2.mode === 'unknown')) sc -= 2;
          if (!bestIns || sc > bestIns.sc) bestIns = { c: c, k: k, sc: sc, from: from, h1: h1, h2: h2 };
        }
      });
      if (!bestIns) break;
      items.splice(bestIns.k, 0, { c: bestIns.c, t: null, from: bestIns.from, end: bestIns.from + bestIns.c.dur });
      if (remaining != null) remaining -= bestIns.c.cents;
      used[bestIns.c.id] = 1; cats.push(bestIns.c.cat); s += bestIns.sc;
    }
    // salida: hora (o franja) de cada uno, por qué, y cómo se llega desde el anterior
    var out = items.map(function (it, k) {
      var prev = items[k - 1], h = prev ? hop(prev.c, it.c, o) : null, a = it.t != null ? it.t : it.from;
      return { id: it.c.id, e: it.c.e, day: day, fixed: it.t != null, start: it.t, from: it.t == null ? it.from : null, opens: it.c.opens,
        slot: slotOf(a), estEnd: a + it.c.dur, why: it.c.why.slice(), warn: it.c.warn, hop: h, cand: it.c };
    });
    var walk = 0, known = true;
    out.forEach(function (it) { if (it.hop) { if (it.hop.mode === 'walk') walk += it.hop.km; if (it.hop.mode === 'unknown') known = false; } });
    var first = out.length ? (out[0].start != null ? out[0].start : out[0].from) : null;
    var last = out.length ? out[out.length - 1].estEnd : null;
    return { day: day, items: out, cents: cost(items.map(function (item) { return item.c; })), s: s + (new Set(cats).size) * 1.5, first: first, estEnd: last, walkKm: walk, hopsKnown: known };
  }

  // ---------- varias opciones distintas entre sí
  function overlap(a, b) {
    var ids = {}, n = 0;
    a.items.forEach(function (it) { ids[it.id] = 1; });
    b.items.forEach(function (it) { if (ids[it.id]) n++; });
    return n / Math.max(1, Math.min(a.items.length, b.items.length));
  }
  function pickDistinct(plans, n) {
    var out = [];
    plans.forEach(function (p) { if (out.length < n && out.every(function (q) { return overlap(p, q) < 0.5; })) out.push(p); });
    return out;
  }

  /* make(events, opts) → { options: [{ days: [día], s }], count: {fixed, open}, few: bool }
   *   opts.days    ['2026-12-12', …] (uno o dos: fin de semana)
   *   opts.who     'familia' | 'pareja' | 'amigos' | 'solo'
   *   opts.pace    'tranquilo' | 'normal' | 'intenso' (2, 3 o 4 planes al día)
   *   opts.free    solo gratis
   *   opts.center  {lat, lon} y opts.radius (km): «cerca de mí» o el centro de la localidad
   *   opts.cityKey y opts.prov: localidad (para los planes sin coordenadas exactas)
   *   opts.now     {day, min}: hoy, para no proponer lo que ya ha empezado
   *   opts.avail(e, día), opts.approx(e): las reglas de la web (por defecto, las básicas)
   *   opts.max     opciones como mucho (3)
   */
  function prep(opts) {
    var o = {
      timed: !!opts.timed, budget: Number.isSafeInteger(opts.budget) && opts.budget >= 0 ? opts.budget : null,
      who: WHO[opts.who] ? opts.who : 'pareja', pace: PACE[opts.pace] ? opts.pace : 'normal', free: !!opts.free,
      center: opts.center && opts.center.lat != null ? opts.center : null, radius: opts.radius || 5, cityKey: opts.cityKey || '', prov: opts.prov || '',
      now: opts.now || null, avail: opts.avail || availDefault, approx: opts.approx || function () { return false; }, exclude: {}
    };
    o.maxWalk = o.who === 'familia' || o.pace === 'tranquilo' ? 25 : 35;
    o.maxKm = o.who === 'familia' ? 6 : 10;
    return o;
  }
  function make(events, opts) {
    var o = prep(opts);
    var ds = (opts.days || []).slice(0, 3), max = opts.max || 3, first = null, count = { fixed: 0, open: 0 };
    if (!ds.length) return { options: [], count: count, few: true };
    // Primer día: varias opciones. Cada día siguiente, lo mejor que no repita lo de los anteriores de esa opción.
    var c0 = candidates(events, ds[0], o);
    c0.forEach(function (c) { count[c.fixed ? 'fixed' : 'open']++; });
    first = pickDistinct(composeDay(ds[0], c0, o), max);
    // Sin propuestas para el sábado, conservar las opciones válidas del domingo.
    if (!first.length && ds.length > 1) {
      var later = make(events, Object.assign({}, opts, { days: ds.slice(1) }));
      later.options.forEach(function (op) {
        op.days.unshift({ day: ds[0], items: [], s: 0, first: null, estEnd: null, walkKm: 0, hopsKnown: true });
      });
      return { options: later.options, count: count, few: true };
    }
    var options = first.map(function (p) {
      var all = [p], ex = {};
      p.items.forEach(function (it) { ex[it.id] = 1; });
      for (var k = 1; k < ds.length; k++) {
        var o2 = Object.assign({}, o, { exclude: Object.assign({}, ex) });
        var d = composeDay(ds[k], candidates(events, ds[k], o2), o2)[0];
        if (d) { all.push(d); d.items.forEach(function (it) { ex[it.id] = 1; }); }
        else all.push({ day: ds[k], items: [], s: 0, first: null, estEnd: null, walkKm: 0, hopsKnown: true });
      }
      return { days: all, s: all.reduce(function (t, d) { return t + d.s; }, 0) };
    });
    var want = PACE[o.pace];
    return { options: options, count: count, few: !options.length || options[0].days[0].items.length < Math.min(2, want) };
  }

  // ---------- cambiar una actividad de una propuesta
  // Tipos de plan parecidos: si no hay otro de la misma categoría, mejor uno de su grupo
  var GROUP = { musica: 'show', escena: 'show', cine: 'show', expos: 'cultura', charlas: 'cultura', infantil: 'peques', parques: 'peques',
    gastro: 'fiesta', fiestas: 'fiesta', navidad: 'fiesta', otros: 'fiesta', naturaleza: 'fuera', deporte: 'fuera', aventura: 'fuera',
    ocio: 'relax', bienestar: 'relax', experiencias: 'relax', escapadas: 'relax' };
  // Rehace un día con estos planes (los mismos, en el orden que encajen): los de hora fija a su hora, los sin hora en
  // los huecos; null si no caben todos sin pisarse. Es lo que se usa al cambiar uno: horarios, huecos y paseos nuevos.
  function schedule(day, list, o) {
    if (!fits(list, o.budget)) return null;
    var fx = list.filter(function (c) { return c.fixed; }).sort(function (a, b) { return a.t - b.t; });
    var fl = list.filter(function (c) { return !c.fixed; }), hops = [null], s = 0, cats = [];
    for (var k = 0; k < fx.length; k++) {
      s += fx[k].s; cats.push(fx[k].cat);
      if (!k) continue;
      var h = hop(fx[k - 1], fx[k], o);
      if (!h || fx[k].t - (fx[k - 1].t + fx[k - 1].dur) - h.min < BUFFER) return null;
      hops.push(h);
    }
    var r = fill(day, { seq: fx, hops: hops, s: s, cats: cats, slots: [] }, fl, list.length, dayStart(day, o), o);
    return r.items.length === list.length && clashFree(r) ? r : null;
  }
  // Comprobación final: ninguno empieza antes de que acabe (≈) el anterior más el trayecto
  function clashFree(d) {
    for (var k = 1; k < d.items.length; k++) {
      var a = d.items[k - 1], b = d.items[k], sb = b.start != null ? b.start : b.from;
      if (sb < a.estEnd + (b.hop ? b.hop.min : 0)) return false;
    }
    return true;
  }
  /* alternatives(events, opts, dayPlan, index, extra) → { list: [{ id, e, same, item, day }], reason }
   *   Otras actividades reales para el hueco de dayPlan.items[index], con los MISMOS criterios (opts, los de make):
   *   localidad, día, compañía, ritmo y gratis. Primero las de la misma categoría, luego las parecidas; sin la que se
   *   cambia ni nada que ya esté en la propuesta (extra.exclude: ids de todos sus días). Cada una trae el día ya
   *   rehecho (horas, huecos y paseos) y comprobado sin solapes. No cambia dayPlan: lo cambia quien la elija.
   *   reason: 'none' (no hay ninguna que encaje) o 'stale' (la propuesta no se puede rehacer).
   */
  function alternatives(events, opts, dayPlan, index, extra) {
    extra = extra || {};
    var o = prep(opts), max = extra.max || 5, old = dayPlan && dayPlan.items[index];
    if (!old || !old.cand) return { list: [], reason: 'stale' };
    var keep = dayPlan.items.filter(function (it, k) { return k !== index; }).map(function (it) { return it.cand; });
    if (keep.some(function (c) { return !c; })) return { list: [], reason: 'stale' };
    var ex = {}, titles = {};
    (extra.exclude || []).forEach(function (id) { ex[id] = 1; });
    dayPlan.items.forEach(function (it) { ex[it.id] = 1; titles[norm(it.e.title)] = 1; });
    var rank = function (c) {
      var same = c.cat === old.cand.cat ? 2 : GROUP[c.cat] && GROUP[c.cat] === GROUP[old.cand.cat] ? 1 : 0, near = 0;
      if (old.cand.fixed && c.fixed) near = -Math.abs(c.t - old.cand.t) / 60;
      else if (old.cand.fixed !== c.fixed) near = -1;
      return same * 100 + near + c.s;
    };
    var cands = candidates(events, dayPlan.day, o).filter(function (c) { return !ex[c.id] && !titles[norm(c.e.title)]; })
      .sort(function (a, b) { return rank(b) - rank(a); });
    var list = [];
    for (var k = 0; k < cands.length && k < 300 && list.length < max; k++) {
      var c = cands[k], d = schedule(dayPlan.day, keep.concat([c]), o);
      if (!d) continue;
      var it = d.items.filter(function (x) { return x.id === c.id; })[0];
      list.push({ id: c.id, e: c.e, same: c.cat === old.cand.cat ? 'cat' : GROUP[c.cat] && GROUP[c.cat] === GROUP[old.cand.cat] ? 'group' : '', item: it, day: d });
    }
    return { list: list, reason: list.length ? '' : 'none' };
  }

  // ---------- añadir una propuesta a un plan que ya existe: qué entra y qué no, sin tocar nada
  /* addPreview(planItems, adds, rules) → { add, dup, bad, room, full }
   *   planItems: lo que ya tiene el plan ([[id, día], …]); adds: lo de la propuesta ([[id, día], …]).
   *   rules.max: lo que cabe (PLAN_MAX.i); rules.canGo(id, día): si ese plan sigue siendo posible ese día (la web).
   *   dup: los que ya están en el plan (cada plan de la agenda va una vez por plan; se quedan en su día);
   *   bad: los que ya no se pueden hacer ese día; full: no caben todos → no se añade ninguno (o todos o nada).
   */
  function addPreview(planItems, adds, rules) {
    var inPlan = {}, seen = {}, add = [], dup = [], bad = [];
    (planItems || []).forEach(function (x) { inPlan[x[0]] = x[1]; });
    (adds || []).forEach(function (x) {
      if (inPlan[x[0]] !== undefined) { dup.push({ id: x[0], day: x[1], cur: inPlan[x[0]] }); return; }
      if (seen[x[0]]) { dup.push({ id: x[0], day: x[1], cur: seen[x[0]] }); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x[1] || '') || !rules.canGo(x[0], x[1])) { bad.push({ id: x[0], day: x[1] }); return; }
      seen[x[0]] = x[1]; add.push([x[0], x[1]]);
    });
    var room = Math.max(0, rules.max - (planItems || []).length);
    return { add: add, dup: dup, bad: bad, room: room, full: add.length > room };
  }

  return { make: make, alternatives: alternatives, addPreview: addPreview, clashFree: clashFree, places: places, km: km, mins: mins, norm: norm,
    DUR: DUR, PACE: PACE, WHO: WHO, _hop: hop };
});
