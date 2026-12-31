/* Planika: filtros, lista, calendario, mapa, favoritos, compartir y "añadir al calendario". */
function planikaStart() {
  'use strict';
  // Los datos llegan en dos partes: data/core.js (lo justo para filtrar, ordenar, calendario y mapa) y
  // data/d/<n>.js (descripción, enlaces e imagen, en bloques que se piden solo cuando hay que pintar esas tarjetas).
  var DATA = window.PLANES_CORE || { events: [], categories: [], provinces: [], sources: [], srcNames: [], chunk: 250, v: '' };
  // Idioma de la interfaz (i18n.js): tr(«texto en español», {n: 3}) devuelve la traducción con los huecos rellenos.
  var I18N = window.PLANIKA_I18N || { lang: 'es', locale: 'es-ES', t: function (s, v) { return v ? String(s).replace(/\{(\w+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; }) : s; },
    dtf: function (o) { return new Intl.DateTimeFormat('es-ES', o); }, num: function (n) { return Number(n).toLocaleString('es-ES'); } };
  var tr = I18N.t, LOC = I18N.locale, dtf = I18N.dtf, num = I18N.num;
  var CATS = {};
  DATA.categories.forEach(function (c) { CATS[c.key] = c; });
  var PROV = {};
  DATA.provinces.forEach(function (p) { PROV[p.code] = p; });
  var CHUNK = DATA.chunk || 250;
  var BY_ID = {};
  var EVENTS = DATA.events.map(function (r, i) {
    var p = PROV[r[7]] || {}, c = DATA.categories[r[2]] || {};
    var e = { i: i, id: r[0], title: r[1], category: c.key || 'otros', subtype: r[3] || '', start: r[4], end: r[5], time: r[6] || '',
      province_code: r[7], province: p.name || '', ccaa: p.ccaa || '', city: r[8] || '', venue: r[9] || '',
      lat: r[10] == null ? null : r[10], lon: r[11] == null ? null : r[11], price: r[12] || '', free: !!(r[13] & 1), tk: !!(r[13] & 2), xm: !!(r[13] & 4), ft: !!(r[13] & 8),
      audience: r[14] || '', source: DATA.srcNames[r[15]] || '', sessions: r[16] || null, title_es: r[17] || '', tc: r[18] || '',
      q: r[19] || 0, cc: /^[A-Za-z]{2}/.test(r[7] || '') ? r[7].slice(0, 2) : 'ES',  // nota de la ficha (planes/rank.py) y país
      description: '', url: '', tickets_url: '', image: '', address: '', _d: false };
    BY_ID[e.id] = e;
    return e;
  });
  // País de la agenda (el de la mayoría de los planes): lo de otros países se marca con su país y, en la portada
  // general, va detrás de lo de aquí del mismo día (rank.js). Sale de los datos, no de una lista fija.
  var HOME_CC = (function () {
    var n = {}, best = 'ES';
    EVENTS.forEach(function (e) { n[e.cc] = (n[e.cc] || 0) + 1; if (n[e.cc] > (n[best] || 0)) best = e.cc; });
    return best;
  })();
  var NCHUNKS = Math.ceil(EVENTS.length / CHUNK);
  var PAGE = 48;
  var LONG_DAYS = 45; // a partir de aquí un evento se considera "de larga duración" en el calendario
  // Centro aproximado de cada provincia (capital) para el mapa de cobertura
  var CENTROIDS = { '01': [42.85, -2.67], '02': [38.99, -1.86], '03': [38.35, -0.48], '04': [36.84, -2.46], '05': [40.66, -4.70], '06': [38.88, -6.97], '07': [39.57, 2.65], '08': [41.39, 2.17], '09': [42.34, -3.70], '10': [39.47, -6.37], '11': [36.53, -6.29], '12': [39.99, -0.04], '13': [38.99, -3.93], '14': [37.89, -4.78], '15': [43.36, -8.41], '16': [40.07, -2.14], '17': [41.98, 2.82], '18': [37.18, -3.60], '19': [40.63, -3.17], '20': [43.32, -1.98], '21': [37.26, -6.95], '22': [42.14, -0.41], '23': [37.78, -3.79], '24': [42.60, -5.57], '25': [41.62, 0.62], '26': [42.47, -2.45], '27': [43.01, -7.56], '28': [40.42, -3.70], '29': [36.72, -4.42], '30': [37.98, -1.13], '31': [42.82, -1.64], '32': [42.34, -7.86], '33': [43.36, -5.85], '34': [42.01, -4.53], '35': [28.12, -15.43], '36': [42.43, -8.64], '37': [40.97, -5.66], '38': [28.47, -16.25], '39': [43.46, -3.81], '40': [40.95, -4.12], '41': [37.39, -5.98], '42': [41.76, -2.47], '43': [41.12, 1.25], '44': [40.34, -1.11], '45': [39.86, -4.02], '46': [39.47, -0.38], '47': [41.65, -4.72], '48': [43.26, -2.93], '49': [41.50, -5.74], '50': [41.65, -0.89], '51': [35.89, -5.32], '52': [35.29, -2.94] };

  var $ = function (id) { return document.getElementById(id); };
  var state = { q: '', ccaa: '', prov: '', city: '', from: '', to: '', free: false, tickets: false, cats: {}, tod: '', aud: '', pmax: '',
                favs: false, geo: null, radius: 25, view: 'list', shown: PAGE, month: null, days: [], planOnly: false };
  // days: días sueltos elegidos en el calendario ("2026-12-05"…), ordenados. Si hay alguno, es el filtro de fechas
  // de toda la web (lista, mapa, enlace) en lugar de from/to.
  var favSet = loadFavs();
  var SYNC = window.PlanikaSync || null;  // cuenta y copia en la nube (sync.js); sin él, todo sigue solo en el navegador

  // ---------- utilidades
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fromIso(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = fromIso(s); d.setDate(d.getDate() + n); return isoDate(d); }
  var TODAY = isoDate(new Date());
  var thisYear = TODAY.slice(0, 4);
  var fmtDay = dtf({ weekday: 'short', day: 'numeric', month: 'short' });
  var fmtShort = dtf({ day: 'numeric', month: 'short' });
  var fmtLong = dtf({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  var fmtMonth = dtf({ month: 'long', year: 'numeric' });
  var fmtDayName = dtf({ weekday: 'long', day: 'numeric', month: 'long' });
  var fmtWeekday = dtf({ weekday: 'long' });
  function fmtD(s) { return fmtDay.format(fromIso(s)) + (s.slice(0, 4) !== thisYear ? ' ' + s.slice(0, 4) : ''); }
  // updated_at va en hora de Madrid ("2026-11-24T06:50"). Se pasa a la hora del móvil para que «hoy», «ayer» y la hora
  // cuadren también en Canarias o fuera de España: «Actualizado hoy a las 6:50», «ayer a las…», «el lun 22 nov a las…».
  function madridToLocal(y, mo, d, h, mi) {
    var guess = Date.UTC(y, mo - 1, d, h, mi);
    try {  // la diferencia entre la hora de Madrid y UTC en ese momento (cambia con el horario de verano)
      var p = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess)).forEach(function (x) { p[x.type] = +x.value; });
      return new Date(guess - (Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - guess));
    } catch (x) { return new Date(y, mo - 1, d, h, mi); }  // sin zonas horarias: como si el móvil estuviera en Madrid
  }
  function updatedText(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s || '');
    if (!m) return tr('Actualizado');
    var t = madridToLocal(+m[1], +m[2], +m[3], +m[4], +m[5]), day = isoDate(t), h = t.getHours() + ':' + pad(t.getMinutes());
    if (day === TODAY) return tr('Actualizado hoy a las {h}', { h: h });
    if (day === addDays(TODAY, -1)) return tr('Actualizado ayer a las {h}', { h: h });
    return tr('Actualizado el {d} a las {h}', { d: fmtD(day), h: h });
  }
  function spanDays(e) { return Math.round((fromIso(e.end) - fromIso(e.start)) / 864e5); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function slug(s) { return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  // tc: título limpio (sin «Entradas…», fechas entre paréntesis ni MAYÚSCULAS); e.title queda intacto para evFile()
  function title(e) { return e.tc || e.title_es || e.title; }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }
  // Página propia del plan (site/e/), con el mismo nombre de archivo que genera planes/static.py
  function evFile(e) { var s = slug(e.title).slice(0, 60).replace(/^-|-$/g, ''); return 'e/' + (s ? s + '-' : '') + e.id + '.html'; }

  // ---------- detalles por bloques
  var chunkState = {}, allRequested = false, rerenderT = null;
  function applyChunk(v, n, rows) {
    if (v !== DATA.v) { staleReload(); return; }
    var base = n * CHUNK;
    for (var k = 0; k < rows.length; k++) {
      var e = EVENTS[base + k], r = rows[k]; if (!e) break;
      e.description = r[0] || ''; e.url = safeUrl(r[1]); e.tickets_url = safeUrl(r[2]); e.image = safeUrl(r[3]); e.address = r[4] || ''; e._d = true;
    }
    chunkState[n] = 'ok';
    hydrate(n);
    if (state.q) { clearTimeout(rerenderT); rerenderT = setTimeout(function () { syncUI(); rerender(); }, 150); } // la búsqueda también mira la descripción
  }
  // La web se actualiza a diario: si esta pestaña tiene datos de ayer y el bloque es de hoy, se recarga una vez.
  function staleReload() {
    try { if (sessionStorage.getItem('planika_reload') === DATA.v) return; sessionStorage.setItem('planika_reload', DATA.v); } catch (e) { return; }
    location.reload();
  }
  function loadChunk(n) {
    if (chunkState[n] || n < 0 || n >= NCHUNKS) return;
    chunkState[n] = 'loading';
    var s = document.createElement('script'); s.async = true; s.src = 'data/d/' + n + '.js?v=' + encodeURIComponent(DATA.v);
    s.onerror = function () { delete chunkState[n]; s.remove(); };
    document.head.appendChild(s);
  }
  function need(list) { for (var k = 0; k < list.length; k++) if (!list[k]._d) loadChunk(Math.floor(list[k].i / CHUNK)); }
  function loadAll() { if (allRequested) return; allRequested = true; for (var n = 0; n < NCHUNKS; n++) loadChunk(n); }
  // Sustituye las tarjetas "ligeras" ya pintadas por las completas cuando llega su bloque
  function hydrate(n) {
    document.querySelectorAll('article.card[data-c="' + n + '"]').forEach(function (el) {
      var e = BY_ID[el.dataset.id]; if (!e) return;
      var t = document.createElement('template'); t.innerHTML = card(e, { i: +el.dataset.pop, noOngoing: el.dataset.no === '1' });
      el.replaceWith(t.content.firstChild);
    });
  }
  function nextSession(e) {
    var from = state.from && state.from > TODAY ? state.from : TODAY;
    if (!e.sessions) return e.start;
    if (state.days.length) { var sd = firstSelDay(e); if (sd) return sd; }
    for (var i = 0; i < e.sessions.length; i++) if (e.sessions[i] >= from && !goneOn(e, e.sessions[i])) return e.sessions[i];
    return e.sessions[e.sessions.length - 1];
  }
  function isPermanent(e) { return e.subtype === 'Permanente'; }
  // ---------- planes que ya han pasado
  // Los datos se generan una vez al día: a las 19:00 un concierto de las 8:00 de hoy ya no se ofrece. Un plan de un
  // solo día (o la sesión de hoy) deja de salir 1 hora después de empezar; ferias, mercados, fiestas, exposiciones
  // y rutas, que se pueden coger empezadas, 4 horas después. Los que duran varios días siguen hasta el último.
  var NOW_MIN = nowMin();
  function nowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  var OPEN_CATS = { expos: 1, gastro: 1, fiestas: 1, navidad: 1, naturaleza: 1, otros: 1 };
  function startedAgo(e) {
    var m = /^(\d{1,2})[:.](\d{2})/.exec(e.time || ''); if (!m) return false;
    return NOW_MIN > (+m[1]) * 60 + (+m[2]) + (OPEN_CATS[e.category] ? 240 : 60);
  }
  function goneOn(e, d) { return d < TODAY || (d === TODAY && startedAgo(e)); }
  function isOver(e) {
    if (isPermanent(e)) return false;
    if (e.sessions) return goneOn(e, e.sessions[e.sessions.length - 1]);
    if (e.end < TODAY) return true;
    return e.start === e.end && goneOn(e, e.start);
  }
  // Los que siguen en pie, para los contadores (se calcula al cargar)
  var CUR = null;
  function current() { return CUR || (CUR = EVENTS.filter(function (e) { return !isOver(e); })); }
  // Locales que publican sus dueños (escape rooms, parques de bolas…): abiertos todo el año, no «visitas»
  var ALL_YEAR = { ocio: 1, parques: 1, aventura: 1, bienestar: 1, experiencias: 1, escapadas: 1 };
  function whenText(e) {
    if (isPermanent(e)) return tr(ALL_YEAR[e.category] ? 'Todo el año' : 'Visita permanente');
    if (e.sessions) {
      var n = nextSession(e); var rest = e.sessions.filter(function (d) { return d > n; }).length;
      return fmtD(n) + (e.time ? ' · ' + e.time : '') + (rest ? ' (' + tr('+{n} fechas', { n: rest }) + ')' : '');
    }
    if (e.end !== e.start && e.start < TODAY) return tr('Hasta el {d}', { d: fmtD(e.end) }) + (e.time ? ' · ' + e.time : '');
    var s = fmtD(e.start);
    if (e.end && e.end !== e.start) return s + ' – ' + fmtD(e.end);
    return e.time ? s + ' · ' + e.time : s;
  }
  // Precio de pago más bajo (0 si es gratis; null si no se sabe). Mismo cálculo que util.price_num() en Python:
  // «De 0 a 18 €» → 18 (no pasa por gratis) y «22 € (a las 18:00)» → 22 (la hora no es un precio).
  function priceNum(e) {
    if (e.free) return 0;
    var t = String(e.price || '').replace(/\b\d{1,2}[:.h]\d{2}\s*h?\b|\b\d{1,2}\s*h\b/gi, ' '), out = [], m;
    var N = function (x) { return parseFloat(x.replace(',', '.')); };
    var range = /(\d+(?:[.,]\d+)?)\s*(?:€\s*)?(?:\/|-|–|\ba\b|\by\b|\bo\b)\s*(\d+(?:[.,]\d+)?)\s*(?:€|eur\b|euros?\b)/gi;
    var single = /(\d+(?:[.,]\d+)?)\s*(?:€|eur\b|euros?\b)|€\s*(\d+(?:[.,]\d+)?)/gi;
    while ((m = range.exec(t))) out.push(N(m[1]), N(m[2]));
    while ((m = single.exec(t))) out.push(N(m[1] || m[2]));
    if (!out.length) out = (t.match(/\d+(?:[.,]\d+)?/g) || []).map(N);
    out = out.filter(function (x) { return x > 0; });
    return out.length ? Math.min.apply(null, out) : null;
  }
  function dist(e) {
    if (!state.geo || e.lat == null || e.lon == null) return null;
    var R = 6371, dLat = (e.lat - state.geo.lat) * Math.PI / 180, dLon = (e.lon - state.geo.lon) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(state.geo.lat * Math.PI / 180) * Math.cos(e.lat * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function toast(msg) {
    var t = $('toast'), dlg = document.querySelector('dialog[open]');
    (dlg || document.body).appendChild(t);  // con una ventana abierta, el aviso va dentro para que se vea encima
    t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function loadFavs() { try { return new Set(JSON.parse(localStorage.getItem('planika_favs') || '[]')); } catch (e) { return new Set(); } }
  function saveFavs() {
    try { localStorage.setItem('planika_favs', JSON.stringify(Array.from(favSet))); } catch (e) { /* sin almacenamiento */ }
    $('favCount').textContent = favSet.size ? favSet.size : '';
    var t = document.getElementById('tabFavN'); if (t) t.textContent = favSet.size ? String(favSet.size) : '';
  }

  // ---------- estado en la URL (enlaces compartibles con filtros)
  function readURL() {
    var p = new URLSearchParams(location.search);
    state.q = p.get('q') || ''; state.ccaa = p.get('ccaa') || ''; state.prov = p.get('prov') || ''; state.city = p.get('city') || '';
    state.from = p.get('from') || ''; state.to = p.get('to') || ''; state.free = p.get('free') === '1'; state.tickets = p.get('tickets') === '1';
    state.tod = p.get('tod') || ''; state.aud = p.get('aud') || ''; state.pmax = p.get('pmax') || ''; state.favs = p.get('favs') === '1';
    (p.get('cat') || '').split(',').filter(Boolean).forEach(function (c) { state.cats[c] = true; });
    state.days = (p.get('dias') || '').split(',').filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= TODAY; }).sort()
      .filter(function (d, i, a) { return a.indexOf(d) === i; });
    if (state.days.length) { state.from = ''; state.to = ''; }
    if (p.get('view')) state.view = p.get('view');
    return p.get('e');
  }
  function writeURL() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q); if (state.ccaa) p.set('ccaa', state.ccaa); if (state.prov) p.set('prov', state.prov); if (state.city) p.set('city', state.city);
    if (state.from) p.set('from', state.from); if (state.to) p.set('to', state.to); if (state.free) p.set('free', '1'); if (state.tickets) p.set('tickets', '1');
    if (state.tod) p.set('tod', state.tod); if (state.aud) p.set('aud', state.aud); if (state.pmax) p.set('pmax', state.pmax); if (state.favs) p.set('favs', '1');
    var cats = Object.keys(state.cats).filter(function (k) { return state.cats[k]; }); if (cats.length) p.set('cat', cats.join(','));
    if (state.days.length) p.set('dias', state.days.join(','));
    if (state.view !== 'list') p.set('view', state.view);
    var qs = p.toString();
    try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '')); } catch (e) { /* file:// */ }
  }

  // ---------- filtros
  var provCountAll = null;
  function provCounts() {
    if (!provCountAll) { provCountAll = {}; current().forEach(function (e) { if (e.province_code) provCountAll[e.province_code] = (provCountAll[e.province_code] || 0) + 1; }); }
    return provCountAll;
  }
  function populate() {
    var ccaas = {};
    current().forEach(function (e) { if (e.ccaa) ccaas[e.ccaa] = (ccaas[e.ccaa] || 0) + 1; });
    var selC = $('ccaa');
    Object.keys(ccaas).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = c + ' (' + ccaas[c] + ')'; selC.appendChild(o);
    });
    selC.value = state.ccaa;
    fillProvinces();
    fillWhere(ccaas);
    fillCities();
    var chips = $('cats');
    DATA.categories.forEach(function (c) {
      var n = current().filter(function (e) { return e.category === c.key || (c.key === 'navidad' && e.xm); }).length;
      if (!n) return;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (state.cats[c.key] ? ' on' : ''); b.dataset.cat = c.key;
      b.innerHTML = c.icon + ' ' + esc(tr(c.name)) + ' <small>' + n + '</small>';
      b.addEventListener('click', function () { state.cats[c.key] = !state.cats[c.key]; b.classList.toggle('on', !!state.cats[c.key]); refresh(); });
      chips.appendChild(b);
    });
    // Intervalo de la consulta: desde hoy (los datos se generan un día y se ven al siguiente) hasta el último día que
    // se pidió a las fuentes, con el año si no es el de hoy («del lun, 7 dic al sáb, 5 jun 2027»).
    // El número: los planes que siguen en pie (current(), como el contador de la lista).
    var from = DATA.from > TODAY ? DATA.from : TODAY;
    $('meta').textContent = updatedText(DATA.updated_at) + ' · ' + tr('{n} planes del {a} al {b}', { n: num(current().length), a: fmtD(from), b: fmtD(DATA.to) });
    var pc = provCounts();
    $('seoLinks').innerHTML = DATA.provinces.filter(function (p) { return pc[p.code]; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); })
      .map(function (p) { return '<a href="p/' + slug(p.name) + '.html">' + esc(p.name) + '</a>'; }).join(' · ') + '<br>' +
      DATA.categories.filter(function (c) { return !ALL_YEAR[c.key] || EVENTS.some(function (e) { return e.category === c.key; }); })
        .map(function (c) { return '<a href="t/' + c.key + '.html">' + c.icon + ' ' + esc(tr(c.name)) + '</a>'; }).join(' · ');
    $('q').value = state.q; $('from').value = state.from; $('to').value = state.to; $('free').checked = state.free; $('tickets').checked = state.tickets;
    $('tod').value = state.tod; $('aud').value = state.aud; $('pmax').value = state.pmax; $('favs').checked = state.favs; $('radius').value = String(state.radius);
    saveFavs();
  }
  function fillProvinces() {
    var pc = provCounts(); var sel = $('prov'); var cur = state.prov;
    sel.innerHTML = '<option value="">' + tr('Todas') + '</option>';
    DATA.provinces.filter(function (p) { return (!state.ccaa || p.ccaa === state.ccaa) && pc[p.code]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); })
      .forEach(function (p) { var o = document.createElement('option'); o.value = p.code; o.textContent = p.name + ' (' + pc[p.code] + ')'; sel.appendChild(o); });
    sel.value = cur; if (sel.value !== cur) { state.prov = ''; }
  }
  // "Dónde": se escribe y se sugieren los lugares con planes que empiezan por lo escrito (comunidades, provincias y
  // localidades), sin distinguir mayúsculas ni tildes. También vale el otro nombre oficial (Gasteiz, Iruña, Alacant…)
  // o el nombre sin artículo ni «Comunidad de» (Coruña, Rioja, Valenciana…), pero esos van detrás.
  var PLACES = [];
  var STRIP = /^(a|o|el|la|las|los|les|l'|comunidad foral de|comunidad de|comunitat|region de|principado de|illes|islas|ciudad autonoma de|ciudad de) +/;
  // Otros nombres de uso corriente (castellano o lengua cooficial) de las provincias y comunidades.
  var ALIAS = { 'alava': ['araba'], 'alicante': ['alacant'], 'illes balears': ['baleares', 'islas baleares'], 'castellon': ['castello'],
    'a coruna': ['la coruna'], 'girona': ['gerona'], 'gipuzkoa': ['guipuzcoa'], 'lleida': ['lerida'], 'navarra': ['nafarroa'],
    'ourense': ['orense'], 'bizkaia': ['vizcaya'], 'pais vasco': ['euskadi'], 'cataluna': ['catalunya'],
    'comunitat valenciana': ['comunidad valenciana'], 'galicia': ['galiza'], 'donostia / san sebastian': ['san sebastian'] };
  function placeKeys(name) {
    var n = norm(name), keys = [n].concat(ALIAS[n] || []);
    n.split(/\s*[\/\-]\s*/).slice(1).forEach(function (k) { if (k) keys.push(k); });
    var b = n.replace(STRIP, ''); if (b !== n) keys.push(b);
    return keys;
  }
  function fillWhere(ccaas) {
    var pc = provCounts(); var list = [];
    Object.keys(ccaas).forEach(function (c) {
      var provs = DATA.provinces.filter(function (p) { return p.ccaa === c && pc[p.code]; });
      if (provs.length > 1) list.push({ t: 'c', v: c, name: c, kind: tr('Comunidad'), n: ccaas[c] });
    });
    DATA.provinces.forEach(function (p) { if (pc[p.code]) list.push({ t: 'p', v: p.code, name: p.name, kind: tr('Provincia'), n: pc[p.code] }); });
    var cities = {};
    current().forEach(function (e) {
      if (!e.city || !e.province_code) return;
      var k = e.province_code + '|' + norm(e.city);
      var c = cities[k] || (cities[k] = { n: 0, names: {}, prov: e.province_code });
      c.n++; c.names[e.city] = (c.names[e.city] || 0) + 1;
    });
    Object.keys(cities).forEach(function (k) {
      var c = cities[k];
      var name = Object.keys(c.names).sort(function (a, b) { return c.names[b] - c.names[a]; })[0];
      list.push({ t: 'l', v: name, prov: c.prov, name: name, kind: tr('en {x}', { x: (PROV[c.prov] || {}).name || '' }), n: c.n });
    });
    list.forEach(function (p) { p.keys = placeKeys(p.name); });
    PLACES = list.sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name, 'es'); });
    syncWhere();
  }
  function matchPlaces(text) {
    var q = norm(text).trim();
    if (!q) return null;
    var exact = [], first = [], other = [];
    PLACES.forEach(function (p) {
      if (p.keys[0] === q) exact.push(p);
      else if (p.keys[0].indexOf(q) === 0) first.push(p);
      else if (p.keys.some(function (k, i) { return i && k.indexOf(q) === 0; })) other.push(p);
    });
    return exact.concat(first, other);  // dentro de cada grupo, primero los que tienen más planes
  }
  function placeLabel() {
    if (state.city) return state.city;
    if (state.prov) return (PROV[state.prov] || {}).name || '';
    return state.ccaa || '';
  }
  function syncWhere() { $('where').value = placeLabel(); $('whereClear').hidden = !$('where').value; }
  var SUGG = [], ACTIVE = -1;
  function boldPrefix(name, text) {
    var q = norm(text).trim(), n = norm(name);
    return n.indexOf(q) === 0 && q ? '<b>' + esc(name.slice(0, q.length)) + '</b>' + esc(name.slice(q.length)) : esc(name);
  }
  function showPlaces(text) {
    var ul = $('whereList'), m = matchPlaces(text);
    // Sin texto: «Toda España» y los lugares con más planes.
    SUGG = m === null ? [{ t: 'all', name: tr('Toda España'), kind: tr('Sin filtro de lugar'), n: current().length }]
      .concat(PLACES.filter(function (p) { return p.t !== 'c'; }).slice(0, 8)) : m;
    ACTIVE = m && m.length ? 0 : -1;
    ul.innerHTML = SUGG.length ? SUGG.map(function (p, i) {
      return '<li role="option" id="wh' + i + '" data-i="' + i + '" aria-selected="' + (i === ACTIVE) + '">' +
        '<span>' + boldPrefix(p.name, text) + '</span><span class="k">' + esc(p.kind) + ' · ' + num(p.n) + '</span></li>';
    }).join('') : '<li class="none">' + tr('Ningún lugar con planes empieza por «{x}»', { x: esc(text.trim()) }) + '</li>';
    ul.hidden = false; $('where').setAttribute('aria-expanded', 'true');
    $('where').setAttribute('aria-activedescendant', ACTIVE >= 0 ? 'wh' + ACTIVE : '');
    ul.scrollTop = 0;
  }
  function closePlaces() {
    $('whereList').hidden = true; $('where').setAttribute('aria-expanded', 'false'); $('where').removeAttribute('aria-activedescendant');
    SUGG = []; ACTIVE = -1;
  }
  function moveActive(d) {
    if (!SUGG.length) return;
    ACTIVE = (ACTIVE + d + SUGG.length) % SUGG.length;
    $('whereList').querySelectorAll('li[role="option"]').forEach(function (li, i) { li.setAttribute('aria-selected', i === ACTIVE ? 'true' : 'false'); });
    var li = $('wh' + ACTIVE); if (li) li.scrollIntoView({ block: 'nearest' });
    $('where').setAttribute('aria-activedescendant', 'wh' + ACTIVE);
  }
  function pickPlace(p) {
    if (p && p.t !== 'all' && (state.geo || GEO.st === 'requesting')) {  // elegir un lugar deja de usar la ubicación (con aviso)
      geoOff(true); toast(tr('Usando «{x}» en lugar de tu ubicación', { x: p.name }));
    }
    state.ccaa = ''; state.prov = ''; state.city = '';
    if (p && p.t === 'c') state.ccaa = p.v;
    else if (p && p.t === 'p') state.prov = p.v;
    else if (p && p.t === 'l') { state.prov = p.prov; state.city = p.v; }
    $('ccaa').value = state.ccaa; fillProvinces(); $('prov').value = state.prov;
    CITY_KEY = norm(state.city); fillCities(); syncWhere(); closePlaces(); refresh();
  }
  // "Ciudad": aparece al elegir provincia o comunidad, con las localidades que tienen planes allí.
  var CITY_KEY = '';
  function fillCities() {
    var sel = $('city'); var counts = {}; var names = {};
    sel.innerHTML = '<option value="">' + tr('Todas') + '</option>';
    if (state.prov || state.ccaa) {
      current().forEach(function (e) {
        if (!e.city || (state.prov && e.province_code !== state.prov) || (state.ccaa && e.ccaa !== state.ccaa)) return;
        var k = norm(e.city); counts[k] = (counts[k] || 0) + 1;
        names[k] = names[k] || {}; names[k][e.city] = (names[k][e.city] || 0) + 1;
      });
    }
    var keys = Object.keys(counts).map(function (k) {
      var best = Object.keys(names[k]).sort(function (a, b) { return names[k][b] - names[k][a]; })[0];
      return { key: k, name: best, n: counts[k] };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
    keys.forEach(function (c) { var o = document.createElement('option'); o.value = c.name; o.textContent = c.name + ' (' + num(c.n) + ')'; sel.appendChild(o); });
    $('cityField').hidden = keys.length < 2 || !!state.city;  // con localidad elegida, ya se ve en «Dónde»
    var cur = keys.filter(function (c) { return c.key === norm(state.city); })[0];
    if (!cur) { state.city = ''; CITY_KEY = ''; sel.value = ''; } else { state.city = cur.name; CITY_KEY = cur.key; sel.value = cur.name; }
  }
  var WHAT_CATS = {};
  // Filtros de "Búsqueda avanzada" activos (para el contador y para abrirla si llegan en el enlace).
  function advCount() {
    var quickOn = !!$('quick').querySelector('button.on');
    var extraCats = Object.keys(state.cats).filter(function (k) { return state.cats[k] && !WHAT_CATS[k]; }).length;
    return (!quickOn && (state.from || state.to) ? 1 : 0) + (state.tickets ? 1 : 0) + (state.tod ? 1 : 0) + (state.aud ? 1 : 0) +
      (state.pmax ? 1 : 0) + (state.geo ? 1 : 0) + (state.favs ? 1 : 0) + extraCats;
  }
  function anyFilter() {
    var quickAll = $('quick').querySelector('button.on[data-range="all"]');
    return !!(state.q || state.ccaa || state.prov || state.city || state.free || anyCat() || advCount() || state.days.length || state.planOnly || (!quickAll && (state.from || state.to)));
  }
  // ---------- Entradas de la cabecera: Hoy, Fin de semana, Cerca de mí y Hazme un plan
  // Cada número es lo que verías al pulsarla: los planes que siguen en pie con tus filtros de ahora (lugar, tipo,
  // precio, ubicación…) en esas fechas. Un plan de varios días o sesiones cuenta una vez.
  function inRange(e, from, to) {
    if (isPermanent(e)) return true;
    if (e.sessions) return e.sessions.some(function (d) { return d >= from && d <= to && !goneOn(e, d); });
    return e.start <= to && e.end >= from;
  }
  function goCount(key) {
    var r = rangeOf(key), n = 0;
    for (var i = 0; i < EVENTS.length; i++) { var e = EVENTS[i]; if (matches(e, true) && inRange(e, r.from, r.to)) n++; }
    return n;
  }
  function goLabel(n) { return n === 1 ? tr('1 plan') : tr('{n} planes', { n: num(n) }); }
  function goOn(key) {
    if (state.days.length) return false;
    var r = rangeOf(key);
    return state.from === r.from && state.to === r.to;
  }
  var goPending = '';  // «Cerca de mí» pulsado: esperando a la ubicación para llevar a los resultados
  function syncGo() {
    var g = $('goGrid'); if (!g) return;
    $('goTodayN').textContent = goLabel(goCount('today'));
    $('goWeekendN').textContent = goLabel(goCount('weekend'));
    // Sin ubicación no hay número fiable que dar; mientras se espera o si no se ha podido, lo dice
    $('goNearN').textContent = state.geo ? goLabel(filtered().length) : tr(GEO_TILE[GEO.st] || 'Usa tu ubicación');
    g.querySelector('[data-go="today"]').setAttribute('aria-pressed', goOn('today') ? 'true' : 'false');
    g.querySelector('[data-go="weekend"]').setAttribute('aria-pressed', goOn('weekend') ? 'true' : 'false');
    g.querySelector('[data-go="near"]').setAttribute('aria-pressed', state.geo ? 'true' : 'false');
    $('nearRadius').value = String(state.radius);
    syncGeo();
    if (goPending === 'near' && state.geo) { goPending = ''; goResults(); }
  }
  function goResults() {
    var bar = document.querySelector('section.bar');
    if (bar) window.scrollTo({ top: bar.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' });
  }
  // ---------- Ubicación («Cerca de mí»): un único estado y una sola función que pinta todo lo que depende de él.
  // idle (sin pedir) → requesting (esperando al navegador) → on (state.geo) | denied | error | unavailable.
  // - Nunca dos peticiones a la vez (doble toque) y una respuesta de una petición ya cancelada se ignora: así no
  //   pueden salir «Usando tu ubicación» y «No hemos podido…» a la vez.
  // - «Usando tu ubicación» solo cuando el navegador ya ha dado la posición.
  // - Tras un «no» (o si el navegador la tiene bloqueada) no se vuelve a pedir sola, tampoco al recargar con ?near=1:
  //   se ofrece escribir la localidad. Volver a intentarlo es siempre un toque de la persona.
  // - La posición vive solo en memoria (state.geo): no se guarda ni se envía. En sessionStorage solo queda «dijo
  //   que no» para no volver a preguntar en esta pestaña.
  // - Una localidad escrita a mano no se pisa sin avisar: «Cerca de mí» la sustituye con un aviso, y una petición
  //   automática (?near=1) no la toca.
  var GEO = { st: navigator.geolocation ? 'idle' : 'unavailable', req: 0, perm: '', show: false, user: false };
  var GEO_MSG = { denied: 'No has dado permiso para usar tu ubicación.', blocked: 'Tienes la ubicación bloqueada para Planika en el navegador.',
    error: 'No hemos podido usar tu ubicación.', unavailable: 'Tu navegador no permite usar la ubicación.' };
  function geoMsg(st) { return tr(GEO_MSG[st === 'denied' && GEO.perm === 'denied' ? 'blocked' : st]); }
  var GEO_TILE = { requesting: 'Buscando…', denied: 'Escribe tu localidad', error: 'Escribe tu localidad', unavailable: 'Escribe tu localidad' };
  var GEO_NO = 'planika_geo_no';
  function geoNo(v) {
    try { if (v === undefined) return sessionStorage.getItem(GEO_NO) === '1'; if (v) sessionStorage.setItem(GEO_NO, '1'); else sessionStorage.removeItem(GEO_NO); } catch (x) { /* sin almacenamiento */ }
    return false;
  }
  function syncGeo() {
    var st = state.geo ? 'on' : GEO.st === 'on' ? 'idle' : GEO.st, fail = st === 'denied' || st === 'error' || st === 'unavailable';
    GEO.st = st;
    // «manual»: sin ubicación y con una localidad elegida a mano (la que manda; la ubicación no la pisa sola)
    $('nearLine').dataset.geo = st === 'idle' && placeLabel() ? 'manual' : st;
    $('nearWait').hidden = st !== 'requesting';
    $('nearOn').hidden = st !== 'on';
    $('nearFail').hidden = !fail;
    if (fail) {
      $('nearMsg').textContent = geoMsg(st);
      // Reintentar: tras un error o un «no»; si el navegador la tiene bloqueada, no (no serviría: hay que permitirla en sus ajustes)
      $('nearRetry').hidden = !(st === 'error' || (st === 'denied' && GEO.perm !== 'denied'));
    }
    $('nearLine').hidden = !(st === 'on' || st === 'requesting' || (fail && GEO.show));
    var b = $('geoBtn');
    b.textContent = st === 'requesting' ? '⏳ ' + tr('Buscando…') : '📍 ' + tr(st === 'on' ? 'Activado' : 'Activar');
    b.classList.toggle('on', st === 'on');
    b.setAttribute('aria-busy', st === 'requesting' ? 'true' : 'false');
    $('goGrid').querySelector('[data-go="near"]').setAttribute('aria-busy', st === 'requesting' ? 'true' : 'false');
  }
  function geoFail(st) {
    GEO.st = st; GEO.show = true; goPending = '';
    syncUI();
    // El aviso flotante solo si la línea de la portada no se ve (p. ej. se pidió desde los filtros o el menú)
    var r = $('nearLine').getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= window.innerHeight) toast(geoMsg(st));
  }
  // mode: 'tap' (la persona pulsa «Cerca de mí»), 'retry' («Reintentar») o 'auto' (enlace ?near=1 al cargar).
  // Tras un «no» en esta pestaña, solo «Reintentar» vuelve a preguntar; si el navegador la tiene bloqueada, nada.
  function requestGeo(mode) {
    if (state.geo || GEO.st === 'requesting') return;  // ya está, o ya se está pidiendo (doble toque)
    if (!navigator.geolocation) { geoFail('unavailable'); return; }
    if (GEO.perm === 'denied' || (mode !== 'retry' && (GEO.st === 'denied' || geoNo()))) { geoFail('denied'); return; }
    var id = ++GEO.req;
    GEO.st = 'requesting'; GEO.show = true; GEO.user = mode !== 'auto';
    syncUI();
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (id !== GEO.req || GEO.st !== 'requesting') return;  // cancelada o sustituida
      var place = placeLabel();
      if (place && !GEO.user) { GEO.st = 'idle'; GEO.show = false; goPending = ''; syncUI(); return; }  // no pisa la localidad elegida
      if (place) {
        state.ccaa = ''; state.prov = ''; state.city = ''; CITY_KEY = '';
        $('ccaa').value = ''; fillProvinces(); $('prov').value = ''; fillCities(); syncWhere();
        toast(tr('Usando tu ubicación en lugar de «{x}»', { x: place }));
      }
      geoNo(false);
      state.geo = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      GEO.st = 'on';
      refresh();
    }, function (err) {
      if (id !== GEO.req || GEO.st !== 'requesting') return;
      if (err && err.code === 1) geoNo(true);
      geoFail(err && err.code === 1 ? 'denied' : 'error');
    }, { timeout: 15000, maximumAge: 300000 });
  }
  // Deja de usar la ubicación (o cancela la petición en curso). quiet: sin refrescar (lo hace quien llama)
  function geoOff(quiet) {
    GEO.req++; GEO.show = false; goPending = '';
    GEO.st = GEO.perm === 'denied' ? 'denied' : navigator.geolocation ? 'idle' : 'unavailable';
    if (state.geo) { state.geo = null; if (!quiet) { refresh(); return; } }
    if (!quiet) syncUI();
  }
  // Permisos del navegador: si la tiene bloqueada no se pregunta; si la persona la cambia, se sigue el cambio.
  if (navigator.permissions && navigator.permissions.query) {
    try {
      navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
        GEO.perm = p.state;
        if (p.state === 'denied' && GEO.st === 'idle') GEO.st = 'denied';
        p.onchange = function () {
          GEO.perm = p.state;
          if (p.state === 'denied') {
            if (state.geo) { state.geo = null; GEO.st = 'denied'; GEO.show = true; refresh(); }
            else if (GEO.st !== 'requesting') { GEO.st = 'denied'; syncUI(); }
          } else if (GEO.st === 'denied') { geoNo(false); GEO.st = 'idle'; GEO.show = false; syncUI(); }
        };
      }, function () { /* sin permisos: se sabe al pedirla */ });
    } catch (x) { /* navegador antiguo */ }
  }
  // Menú inferior del móvil: qué pestaña está activa (calendario, solo guardados o explorar; el mapa va con explorar)
  function syncTabs() {
    var on = state.view === 'cal' ? 'cal' : state.favs ? 'favs' : 'explore';
    document.querySelectorAll('#planBar [data-tab]').forEach(function (b) {
      if (b.dataset.tab === on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  // Facetas: cada tipo indica cuántos resultados tendría con el resto de filtros.
  function syncFacets() {
    var counts = Object.create(null), free = 0, selected = anyCat();
    EVENTS.forEach(function (e) {
      if (!matches(e, false, true)) return;
      if (e.free && (!selected || state.cats[e.category] || (state.cats.navidad && e.xm))) free++;
      if (state.free && !e.free) return;
      counts[e.category] = (counts[e.category] || 0) + 1;
      if (e.xm && e.category !== 'navidad') counts.navidad = (counts.navidad || 0) + 1;
    });
    document.querySelectorAll('#what a.chip, #cats button[data-cat]').forEach(function (chip) {
      var key = chip.dataset.cat, n = key ? counts[key] || 0 : free;
      chip.hidden = !!key && !n && !state.cats[key];
      var badge = chip.querySelector('small');
      if (!badge) { badge = document.createElement('small'); chip.appendChild(badge); }
      badge.textContent = num(n);
    });
  }
  function syncUI() {
    syncFacets();
    chipEdge();
    syncGo();
    syncTabs();
    $('what').querySelectorAll('a.chip').forEach(function (a) {
      a.classList.toggle('on', a.dataset.free ? state.free : !!state.cats[a.dataset.cat]);
      a.setAttribute('aria-pressed', a.classList.contains('on') ? 'true' : 'false');
    });
    $('cats').querySelectorAll('.chip').forEach(function (b) { b.classList.toggle('on', !!state.cats[b.dataset.cat]); });
    var n = advCount(); $('advN').hidden = !n; $('advN').textContent = n;
    $('fltN').hidden = !n; $('fltN').textContent = n;
    $('clearAll').hidden = !anyFilter();
    syncPrefs();
  }
  // Número de planes bien visible y, debajo, los filtros activos en palabras (en el móvil el panel queda arriba).
  function setCount(n, small, extra) {
    $('count').innerHTML = '<strong>' + num(n) + '</strong> ' + tr(n === 1 ? 'plan' : 'planes') +
      (small ? ' <small>' + esc(small) + '</small>' : '');
    var ctx = filterSummary(); if (extra) ctx = ctx ? ctx + ' · ' + extra : extra;
    $('countCtx').textContent = ctx;
  }
  function filterSummary() {
    var parts = [];
    if (state.q) parts.push('«' + state.q + '»');
    var catNames = {}; DATA.categories.forEach(function (c) { catNames[c.key] = tr(c.name); });
    var cats = Object.keys(state.cats).filter(function (k) { return state.cats[k]; }).map(function (k) { return catNames[k] || k; });
    if (state.free) parts.push(tr('Gratis'));
    parts = parts.concat(cats);
    var ALL = tr('toda España'), where = ALL;
    if (state.prov) { var pv = DATA.provinces.filter(function (p) { return p.code === state.prov; })[0]; if (pv) where = pv.name; }
    if (state.city) where = state.city + (where !== ALL && where !== state.city ? ' (' + where + ')' : '');
    else if (state.ccaa) where = state.ccaa;
    parts.push(tr(parts.length ? 'en {x}' : 'En {x}', { x: where }));
    var q = $('quick').querySelector('button.on');
    var labels = { today: tr('hoy'), weekend: tr('este fin de semana'), '7': tr('en los próximos 7 días'), '30': tr('en los próximos 30 días') };
    if (state.days.length) parts.push(daysLabel(4));
    else if (q && labels[q.dataset.range]) parts.push(labels[q.dataset.range]);
    else if (!q && (state.from || state.to)) {
      parts.push((state.from ? tr('del {d}', { d: fmtDay.format(fromIso(state.from)) }) : tr('desde hoy')) + (state.to ? ' ' + tr('al {d}', { d: fmtDay.format(fromIso(state.to)) }) : ''));
    }
    var tod = { manana: 'por la mañana', tarde: 'por la tarde', noche: 'por la noche' }[state.tod]; if (tod) parts.push(tr(tod));
    if (state.aud === 'familiar') parts.push(tr('infantil y familiar')); else if (state.aud === 'adultos') parts.push(tr('para adultos'));
    if (state.pmax) parts.push(tr('hasta {n} €', { n: state.pmax }));
    if (state.tickets) parts.push(tr('con venta de entradas'));
    if (state.geo) parts.push(tr('a menos de {n} km', { n: state.radius }));
    if (state.favs) parts.push(tr('solo favoritos'));
    if (state.planOnly) parts.push(tr('solo tu plan'));
    return parts.join(' · ');
  }
  function anyCat() { for (var k in state.cats) if (state.cats[k]) return true; return false; }
  function onDay(e, d) {
    if (isPermanent(e)) return false;
    if (e.sessions) return e.sessions.indexOf(d) >= 0 && !(d === TODAY && startedAgo(e));
    return e.start <= d && e.end >= d && !(d === TODAY && e.start === e.end && startedAgo(e));
  }
  // Primer día elegido en el calendario en que se puede ir al plan ('' si ninguno)
  function firstSelDay(e, days) {
    days = days || state.days;
    for (var i = 0; i < days.length; i++) if (onDay(e, days[i])) return days[i];
    return '';
  }
  // Días que marca el calendario (y cuyos planes salen debajo): los elegidos a mano o, si no hay, los de un rango corto
  // de fechas («Hoy», «Fin de semana», «7 días» o Desde/Hasta de hasta 8 días). Desde hoy: los pasados no se eligen.
  var RANGE_DAYS_MAX = 8;
  function selDays() {
    if (state.days.length) return state.days;
    if (!state.to) return [];
    var out = [], d = state.from > TODAY ? state.from : TODAY;
    for (; d <= state.to; d = addDays(d, 1)) { out.push(d); if (out.length > RANGE_DAYS_MAX) return []; }
    return out;
  }
  // «sáb 5 dic, mar 8 dic y 2 más»
  function daysLabel(max, list) {
    var d = list || state.days, shown = d.slice(0, max).map(function (x) { return fmtD(x).replace(',', ''); });
    return shown.join(', ') + (d.length > max ? ' ' + tr('y {n} más', { n: d.length - max }) : '');
  }
  function inDates(e) {
    // Sin un día concreto: se pueden visitar dentro de cualquier filtro de fechas.
    if (isPermanent(e)) return true;
    if (state.days.length) return !!firstSelDay(e);
    if (!state.from && !state.to) return true;
    if (e.sessions) return e.sessions.some(function (d) { return (!state.from || d >= state.from) && (!state.to || d <= state.to) && !goneOn(e, d); });
    if (state.from && e.end < state.from) return false;
    if (state.to && e.start > state.to) return false;
    return true;
  }
  function matches(e, ignoreDates, facets) {
    if (isOver(e)) return false;
    if (state.ccaa && e.ccaa !== state.ccaa) return false;
    if (state.prov && e.province_code !== state.prov) return false;
    if (state.city && norm(e.city) !== CITY_KEY) return false;
    if (!facets && state.free && !e.free) return false;
    if (state.tickets && !e.tk) return false;
    if (state.favs && !favSet.has(e.id)) return false;
    if (state.planOnly && !inPlan(e.id)) return false;
    if (!facets && anyCat() && !state.cats[e.category] && !(state.cats.navidad && e.xm)) return false;
    if (state.tod) {
      if (!e.time) return false;
      var h = +e.time.slice(0, 2);
      if (state.tod === 'manana' && h >= 14) return false;
      if (state.tod === 'tarde' && (h < 14 || h >= 20)) return false;
      if (state.tod === 'noche' && h < 20) return false;
    }
    var kids = e.category === 'infantil' || e.category === 'parques';
    if (state.aud === 'familiar' && !kids && !/nin|infan|famil|haur|nens/.test(norm(e.audience || ''))) return false;
    if (state.aud === 'adultos' && kids) return false;
    if (state.pmax !== '') { var pn = priceNum(e); if (pn === null || pn > +state.pmax) return false; }
    if (state.geo) { var d = dist(e); if (d === null || d > state.radius) return false; }
    if (!ignoreDates && !inDates(e)) return false;
    if (state.q) {
      var hay = norm(e.title + ' ' + (e.title_es || '') + ' ' + e.venue + ' ' + e.city + ' ' + e.province + ' ' + e.subtype + ' ' + e.description);
      var terms = norm(state.q).split(/\s+/).filter(Boolean);
      for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) < 0) return false;
    }
    return true;
  }
  function filtered(ignoreDates) { return EVENTS.filter(function (e) { return matches(e, ignoreDates); }); }
  function sortKey(e) {
    if (isPermanent(e)) return '9999-12-31|99|' + e.title;
    var from = state.from && state.from > TODAY ? state.from : TODAY;
    var s = state.days.length ? (firstSelDay(e) || nextSession(e)) : nextSession(e);
    if (state.days.length) from = s;
    return (s > from ? s : from) + '|' + pad(Math.min(99, e.sessions ? 0 : spanDays(e))) + '|' + (e.time || '99');
  }
  // ---------- relevancia (rank.js): por días y, dentro de cada día, fichas completas, país de la agenda y variedad
  var RANK = window.PlanikaRank || null;
  function squash(s) { return s.split(/\s+/).filter(Boolean).join(' '); }
  function rankItem(e, day) {
    var it = e._rk;
    if (!it) {
      var t = title(e), c = norm(e.city).trim();
      it = e._rk = { id: e.id, q: e.q, cc: e.cc, src: e.source, city: c, prov: e.province_code, cat: e.category, ser: RANK.series(t),
        dup: squash(norm(t)) + '|' + c, one: e.sessions || spanDays(e) === 0 ? 1 : 0, span: spanDays(e), time: e.time || '99', ft: e.ft ? 1 : 0, e: e };
    }
    it.day = day;
    return it;
  }
  // Contexto del orden: el país de la agenda va primero (con un lugar elegido todo es del mismo país y no cambia nada);
  // sin lugar ni ubicación, además, variedad de provincias.
  function rankCtx() {
    var place = !!(state.ccaa || state.prov || state.city);
    return { country: HOME_CC, national: !place && !state.geo, today: TODAY, tomorrow: addDays(TODAY, 1) };
  }
  function ranked(list, ctx) {
    return RANK.order(list.map(function (e) { return rankItem(e, sortKey(e).slice(0, 10)); }), ctx || rankCtx()).map(function (it) { return it.e; });
  }
  // Aplica la prioridad también sin el módulo de relevancia o al ordenar por proximidad.
  function sorted(list) {
    if (state.geo) return list.slice().sort(function (a, b) { return Number(b.ft) - Number(a.ft) || dist(a) - dist(b); });
    if (RANK) return ranked(list);
    return list.map(function (e) { return [sortKey(e), e]; }).sort(function (a, b) {
      return Number(b[1].ft) - Number(a[1].ft) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    }).map(function (x) { return x[1]; });
  }

  // ---------- tarjetas
  // Color pop de la tarjeta (amarillo, rosa, turquesa, lila): rota por posición en la lista.
  function popOf(id) { var h = 0, s = String(id); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % 4; }
  // Idioma de los textos de planes de fuera de España: lo que no está traducido no se presenta como texto en español.
  // El idioma sale del país del plan (Francia → francés); la descripción se mira por sus palabras más frecuentes.
  // t / d: título / descripción sin traducir; note: el aviso que se enseña en la tarjeta.
  var LANG_OF = { FR: ['fr', 'francés'], PT: ['pt', 'portugués'], IT: ['it', 'italiano'], DE: ['de', 'alemán'], GB: ['en', 'inglés'], IE: ['en', 'inglés'], AD: ['ca', 'catalán'] };
  var FR_WORDS = /\b(le|les|des|du|et|au|aux|pour|avec|une|est|sur|dans|vous|nous|cette|ce|qui|leur)\b/gi;
  var ES_WORDS = /\b(el|los|las|del|y|con|una|para|por|que|este|esta|se|al|como|sus|entre)\b/gi;
  function looksFrench(s) { var f = (s.match(FR_WORDS) || []).length, x = (s.match(ES_WORDS) || []).length; return f >= 2 && f > x; }
  function textLang(e) {
    var l = e.cc !== HOME_CC && LANG_OF[e.cc];
    if (!l) return {};
    var t = !e.title_es, d = !!e.description && (l[0] === 'fr' ? looksFrench(e.description) : t);
    var name = tr(l[1]);
    return { code: l[0], t: t, d: d, note: t && d ? tr('Texto en {l}, sin traducir', { l: name }) : t ? tr('Título en {l}, sin traducir', { l: name })
      : d ? tr('Descripción en {l}, sin traducir', { l: name }) : '' };
  }
  function card(e, opts) {
    opts = opts || {};
    var pop = opts.i != null ? opts.i % 4 : popOf(e.id);
    var c = CATS[e.category] || { icon: '✨', name: 'Otros planes' };
    var ongoing = !e.sessions && !isPermanent(e) && e.start < TODAY && e.end >= TODAY;
    var permBadge = isPermanent(e) && !ALL_YEAR[e.category] ? '<span class="badge">' + tr('Permanente') + '</span>' : '';
    var img = e.image ? '<img src="' + esc(e.image) + '" alt="" loading="lazy" onerror="this.remove()">' : '';
    var where = [e.venue, e.city, e.province && e.province !== e.city ? e.province : '', e.cc !== HOME_CC ? tr(e.ccaa || e.cc) : ''].filter(Boolean).join(' · ');
    var lg = textLang(e);
    var price = e.free ? '<span class="badge free">' + tr('Gratis') + '</span>' : (e.price ? '<span class="badge">' + esc(e.price) + '</span>' : '');
    var tickets = e.tickets_url ? '<a class="btn primary" href="' + esc(e.tickets_url) + '" target="_blank" rel="noopener">🎫 ' + tr(isPermanent(e) && e.source === 'Organizadores' ? 'Reservar' : 'Entradas') + '</a>' : '';
    var info = e.url && e.url !== e.tickets_url ? '<a class="btn" href="' + esc(e.url) + '" target="_blank" rel="noopener">' + tr('Más info') + ' ↗</a>' : '';
    var whatsappLabel = esc(tr('Compartir por WhatsApp'));
    var whatsapp = '<a class="btn share-wa" href="' + esc(whatsappLink(e)) +
      '" target="_blank" rel="noopener noreferrer" aria-label="' + whatsappLabel + '" title="' + whatsappLabel + '">WhatsApp</a>';
    var d = dist(e);
    var sess = '';
    if (e.sessions) {
      var up = e.sessions.filter(function (x) { return !goneOn(e, x); });
      sess = '<div class="sessions">' + tr('Fechas:') + ' ' + up.slice(0, 6).map(function (x) { return fmtShort.format(fromIso(x)); }).join(', ') + (up.length > 6 ? ' ' + tr('y {n} más', { n: up.length - 6 }) : '') + '</div>';
    }
    var fav = '<button type="button" class="fav corner' + (favSet.has(e.id) ? ' on' : '') + '" data-fav="' + e.id + '" title="' + tr('Guardar en favoritos') + '" aria-label="' + tr('Guardar en favoritos') + '">' + (favSet.has(e.id) ? '★' : '☆') + '</button>';
    return '<article class="card pop' + pop + '" data-id="' + e.id + '" data-c="' + Math.floor(e.i / CHUNK) + '" data-pop="' + pop + '"' + (opts.noOngoing ? ' data-no="1"' : '') + '>' + fav + img + '<div class="body">' +
      '<div class="badges">' + (e.ft ? '<span class="badge featured">⭐ ' + tr('Destacado') + '</span>' : '') + '<span class="badge">' + c.icon + ' ' + esc(tr(c.name)) + '</span>' + price + permBadge + (ongoing && !opts.noOngoing ? '<span class="badge ongoing">' + tr('En curso') + '</span>' : '') + (d !== null ? '<span class="badge dist">' + tr('a {n} km', { n: num(d < 10 ? Math.round(d * 10) / 10 : Math.round(d)) }) + '</span>' : '') + '</div>' +
      // El título lleva a la ficha del plan en Planika (enlace rastreable); la web oficial sigue en "Entradas" y "Más info".
      '<h3' + (lg.t ? ' lang="' + lg.code + '"' : '') + '><a href="' + esc(evFile(e)) + '">' + esc(title(e)) + '</a></h3>' +
      (e.title_es ? '<div class="where orig">' + tr('Título original:') + ' <span lang="' + (lg.code || 'und') + '">' + esc(e.title) + '</span></div>' : '') +
      (lg.note ? '<div class="where orig lang-note">🗣 ' + esc(lg.note) + '</div>' : '') +
      '<div class="when">📅 ' + esc(whenText(e)) + '</div>' + sess +
      (where ? '<div class="where">📍 ' + esc(where) + '</div>' : '') +
      (e.description ? '<p class="desc"' + (lg.d ? ' lang="' + lg.code + '"' : '') + '>' + esc(e.description) + '</p>' : '') +
      '<div class="actions">' + tickets + info + '<button type="button" class="btn addcal" data-id="' + e.id + '">＋ ' + tr('Calendario') + '</button>' +
      '<button type="button" class="btn share" data-share="' + e.id + '" title="' + tr('Compartir este plan') + '">↗ ' + tr('Compartir') + '</button>' + whatsapp + planBtn(e.id) + '</div>' +
      ((e.source || (e.subtype && !isPermanent(e))) ? '<div class="src">' + (e.source ? tr('Fuente:') + ' ' + esc(e.source) : '') + (e.subtype && !isPermanent(e) ? (e.source ? ' · ' : '') + esc(e.subtype) : '') + '</div>' : '') +
      '</div></article>';
  }
  // Un sorteo ponderado por visita. El mismo valor se reutiliza al filtrar o volver del mapa.
  var featuredOrder = EVENTS.filter(function (e) { return e.ft; });
  var draws = new Map(featuredOrder.map(function (e) {
    return [e.id, -Math.log(1 - Math.random())];
  }));
  var featuredIds = '', boost = new Set(DATA.rotation || []);
  // La mezcla se conserva durante la visita. Cada plan mantiene opciones de salir primero.
  function orderFeatured(events) {
    return events.map(function (e) {
      var date = nextSession(e);
      var days = date ? (fromIso(date) - fromIso(TODAY)) / 864e5 : Infinity;
      var distance = dist(e);
      var weight = boost.has(e.id) ? 2 : 1;
      if (!isPermanent(e) && days <= 7 && (days >= 0 || e.end >= TODAY)) weight *= 1.4;
      if (distance != null && distance <= 30) weight *= 1.5;
      return { event:e, score: draws.get(e.id) / weight };
    }).sort(function (a,b) { return a.score - b.score; }).map(function (x) { return x.event; });
  }
  var showAll = document.createElement('button');
  showAll.type = 'button';
  showAll.className = 'btn';
  showAll.id = 'featAll';
  showAll.setAttribute('aria-controls', 'featTrack');
  $('featNav').before(showAll);
  var savedScroll = 0;
  function expandFeatured(open) {
    var track = $('featTrack');
    if (open) savedScroll = track.scrollLeft;
    track.classList.toggle('expanded', open);
    showAll.setAttribute('aria-expanded', String(open));
    showAll.textContent = open ? tr('Volver al carrusel') : tr('Ver todos los destacados');
    if (!open) track.scrollLeft = savedScroll;
    featNav();
  }
  showAll.addEventListener('click', function () {
    expandFeatured(!$('featTrack').classList.contains('expanded'));
  });
  function renderFeatured(list) {
    var box = $('featured');
    if (!box) return;
    var eligible = new Set(list.filter(function (e) { return e.ft; }).map(function (e) { return e.id; }));
    var ft = orderFeatured(featuredOrder.filter(function (e) { return eligible.has(e.id); }));
    if (!ft.length) { box.hidden = true; $('featTrack').innerHTML = ''; featuredIds = ''; return; }
    need(ft);
    var track = $('featTrack');
    var ids = ft.map(function (e) { return e.id; }).join(' ');
    var position = ids === featuredIds ? track.scrollLeft : 0;
    track.innerHTML = ft.map(function (e, i) { return card(e, { i: i + 1 }); }).join('');
    if (ids !== featuredIds) { savedScroll = 0; expandFeatured(false); }
    showAll.hidden = ft.length < 2;
    featuredIds = ids;
    box.hidden = false;
    track.scrollLeft = position;
    $('featN').textContent = ft.length === 1 ? tr('1 plan') : tr('{n} planes', { n: num(ft.length) });
    featNav();
    return new Set(ft.map(function (e) { return e.id; }));
  }
  function featNav() {
    var t = $('featTrack'), max = t.scrollWidth - t.clientWidth;
    $('featNav').hidden = t.classList.contains('expanded') || max <= 4;
    $('featPrev').disabled = t.scrollLeft <= 4;
    $('featNext').disabled = t.scrollLeft >= max - 4;
  }
  function featGo(dir) {
    var t = $('featTrack'), c = t.querySelector('.card');
    var step = c ? c.getBoundingClientRect().width + 16 : t.clientWidth * 0.8;
    t.scrollBy({ left: dir * Math.max(step, Math.floor(t.clientWidth / step) * step), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  $('featPrev').addEventListener('click', function () { featGo(-1); });
  $('featNext').addEventListener('click', function () { featGo(1); });
  $('featTrack').addEventListener('scroll', featNav, { passive: true });
  $('featTrack').addEventListener('keydown', function (ev) {
    if (ev.target !== $('featTrack') || ev.target.classList.contains('expanded')) return;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { ev.preventDefault(); featGo(ev.key === 'ArrowRight' ? 1 : -1); }
  });
  window.addEventListener('resize', function () { if (!$('featured').hidden) featNav(); });

  function renderList() {
    var list = sorted(filtered());
    var el = $('list');
    setCount(list.length, list.length !== current().length ? tr('de {n}', { n: num(current().length) }) : '', '');
    // En búsquedas y favoritos, todos los resultados van en la lista.
    var inCarousel = renderFeatured(state.q.trim() || state.favs ? [] : list);
    if (!list.length) {
      var empty = state.favs && !favSet.size;
      el.innerHTML = '<div class="empty">' + (state.favs ? '<strong>☆ ' + tr('Guardados') + '</strong>' : '') +
        (empty ? tr('Aún no tienes guardados: pulsa ☆ en un plan') :
         tr('No hay planes con esos filtros. Prueba a ampliar las fechas o quitar algún filtro.')) +
        (state.favs ? '<button type="button" class="btn primary">' + tr(empty ? 'Explorar' : 'Borrar filtros') + '</button>' : '') + '</div>';
      if (state.favs) el.querySelector('button').onclick = function () {
        if (!empty) { $('clearAll').click(); return; }
        state.favs = $('favs').checked = false;
        if (!filtered().length) { $('clearAll').click(); return; }
        refresh();
      };
      $('more').hidden = true; return;
    }
    // El contador incluye el carrusel, pero la paginación solo cuenta las demás tarjetas.
    if (inCarousel) list = list.filter(function (e) { return !inCarousel.has(e.id); });
    var page = list.slice(0, state.shown);
    need(page);
    el.innerHTML = page.map(function (e, i) { return card(e, { i: i }); }).join('');
    $('more').hidden = state.shown >= list.length;
    $('more').textContent = tr('Mostrar más ({a} de {b} restantes)', { a: Math.min(PAGE, list.length - state.shown), b: list.length - state.shown });
  }

  // ---------- calendario
  function renderCalendar() {
    var m = state.month || fromIso(TODAY); m = new Date(m.getFullYear(), m.getMonth(), 1); state.month = m;
    $('monthTitle').textContent = cap(fmtMonth.format(m));
    var list = filtered(true);
    var starts = {}, ongoing = {};
    var first = isoDate(m), last = isoDate(new Date(m.getFullYear(), m.getMonth() + 1, 0));
    list.forEach(function (e) {
      if (isPermanent(e)) return;
      if (e.sessions) { e.sessions.forEach(function (d) { if (d >= first && d <= last && !(d === TODAY && startedAgo(e))) starts[d] = (starts[d] || 0) + 1; }); return; }
      if (e.end < first || e.start > last) return;
      if (e.start >= first) starts[e.start] = (starts[e.start] || 0) + 1;
      if (e.end !== e.start && spanDays(e) <= LONG_DAYS) {
        var d = e.start > first ? addDays(e.start, 1) : first;
        var stop = e.end < last ? e.end : last;
        while (d <= stop) { ongoing[d] = (ongoing[d] || 0) + 1; d = addDays(d, 1); }
      }
    });
    var html = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(function (d) { return '<div class="dow">' + d + '</div>'; }).join('');
    var dow = (m.getDay() + 6) % 7, sd = selDays();
    var cur = new Date(m); cur.setDate(cur.getDate() - dow);
    for (var i = 0; i < 42; i++) {
      var ds = isoDate(cur); var out = cur.getMonth() !== m.getMonth();
      var s = starts[ds] || 0, o = ongoing[ds] || 0;
      var sel = sd.indexOf(ds) >= 0, past = ds < TODAY;
      html += '<button type="button" class="day' + (out ? ' out' : '') + (past ? ' past' : '') + (s || o ? ' has' : '') + (ds === TODAY ? ' today' : '') + (sel ? ' sel' : '') + '" data-day="' + ds + '"' +
        (out || past ? ' tabindex="-1"' : ' aria-pressed="' + sel + '"') + '>' +
        '<span class="n">' + cur.getDate() + '</span>' + (s ? '<span class="starts">' + s + '</span>' : '') + (o ? '<span class="ongoing">+' + o + ' <span class="cal-word">' + tr('en curso') + '</span></span>' : '') + '</button>';
      cur.setDate(cur.getDate() + 1);
      if (i === 34 && cur.getMonth() !== m.getMonth()) break;
    }
    $('calGrid').innerHTML = html;
    var n = filtered().length;  // con los días elegidos, el contador dice cuántos planes hay esos días
    setCount(n, n !== current().length ? tr('de {n}', { n: num(current().length) }) : '', '');
    renderDay();
  }
  // Panel bajo el calendario: los planes de los días elegidos, por día. Un plan que dura varios días o que tiene
  // sesiones en varios de ellos sale una sola vez (en el primero).
  function renderDay() {
    var p = $('dayPanel');
    var days = selDays();
    if (!days.length) { p.hidden = true; return; }
    var one = days.length === 1, limit = one ? 120 : 40;
    var list = filtered(true).filter(function (e) { return !!firstSelDay(e, days); });
    var byDay = {}, on = [], longOnes = 0;
    list.forEach(function (e) {
      var d = firstSelDay(e, days);
      if (e.sessions || e.start === d) (byDay[d] = byDay[d] || []).push(e);
      else if (spanDays(e) <= LONG_DAYS) on.push(e);
      else longOnes++;
    });
    on.sort(function (a, b) { return a.end < b.end ? -1 : 1; });
    var total = list.length - longOnes;
    var h = '<h3>' + (one ? cap(fmtLong.format(fromIso(days[0]))) : tr('{n} días elegidos: {x}', { n: days.length, x: esc(daysLabel(6, days)) })) + ' · ' +
      num(total) + ' ' + tr(total === 1 ? 'plan' : 'planes') + '</h3>' +
      '<div class="day-actions"><button type="button" class="btn primary" data-goview="list">' + tr('Ver en la lista') + '</button>' +
      '<button type="button" class="btn" data-goview="map">' + tr('Ver en el mapa') + '</button>' +
      '<button type="button" class="btn" data-cleardays="1">✕ ' + tr(one ? 'Quitar día' : 'Quitar días') + '</button></div>';
    if (!total) h += '<p class="empty">' + tr(one ? 'Nada registrado ese día con los filtros actuales.' : 'Nada registrado esos días con los filtros actuales.') + '</p>';
    var k = 0;
    days.forEach(function (d) {
      var st = sorted(byDay[d] || []);
      if (!st.length) return;
      h += '<h4>' + (one ? tr('Este día') : esc(cap(fmtDayName.format(fromIso(d))))) + ' (' + st.length + ')</h4><div class="mini">' +
        st.slice(0, limit).map(function (e) { return card(e, { noOngoing: true, i: k++ }); }).join('') +
        (st.length > limit ? '<p class="empty">' + tr('… y {n} más. Pulsa «Ver en la lista» para verlos todos.', { n: st.length - limit }) + '</p>' : '') + '</div>';
      need(st.slice(0, limit));
    });
    if (on.length) {
      h += '<h4>' + tr('En curso') + ' (' + on.length + ')</h4><div class="mini">' + on.slice(0, 60).map(function (e) { return card(e, { noOngoing: true, i: k++ }); }).join('') +
        (on.length > 60 ? '<p class="empty">' + tr('… y {n} más. Pulsa «Ver en la lista» para verlos todos.', { n: on.length - 60 }) + '</p>' : '') + '</div>';
      need(on.slice(0, 60));
    }
    // La lista y el contador suman también estos, que el panel no enseña: se dice para que las cifras cuadren
    var perms = filtered(true).filter(isPermanent).length;
    var extra = [longOnes ? tr(longOnes === 1 ? '{n} plan de larga duración (exposiciones, temporadas…)' : '{n} planes de larga duración (exposiciones, temporadas…)', { n: longOnes }) : '',
                 perms ? tr(perms === 1 ? '{n} visita permanente' : '{n} visitas permanentes', { n: perms }) : ''].filter(Boolean).join(' ' + tr('y') + ' ');
    if (extra) {
      setCount(total, '', '+ ' + extra);
      h = h.replace('</h3>', '</h3><p class="cal-extra">' + esc(tr('Además, {x}.', { x: extra })) + '</p>');
    }
    p.innerHTML = h; p.hidden = false;
  }
  // Toque en un día del calendario: lo añade o lo quita de los elegidos (días sueltos, no hace falta que sean seguidos).
  // Con «Hoy», «Fin de semana»… ya marcados, se parte de esos días: tocar otro lo suma y tocar uno marcado lo quita.
  function toggleDay(d) {
    var from = !state.days.length && selDays().length;
    if (from) state.days = selDays().slice();
    var i = state.days.indexOf(d);
    if (i >= 0) state.days.splice(i, 1); else { state.days.push(d); state.days.sort(); }
    if (state.days.length || from) { state.from = ''; state.to = ''; $('from').value = ''; $('to').value = ''; }
    syncQuick(); allIfNone();
    refresh();
  }
  function clearDays() { state.days = []; syncQuick(); }
  // Sin días ni fechas, la barra rápida marca «Todo»
  function allIfNone() {
    if (state.days.length || state.from || state.to) return;
    clearQuick(); $('quick').querySelector('[data-range="all"]').classList.add('on');
  }
  // Botón «Fechas…» de la barra rápida: con días elegidos dice «3 días» y queda marcado
  function syncQuick() {
    var b = $('quick').querySelector('[data-range="dates"]');
    if (state.days.length) {
      $('quick').querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); b.textContent = '📅 ' + (state.days.length === 1 ? tr('1 día') : tr('{n} días', { n: state.days.length }));
    } else {
      b.classList.remove('on'); b.textContent = tr('Fechas…');
    }
  }

  // ---------- mapa
  // Leaflet se descarga solo cuando se abre el mapa por primera vez:
  // quien nunca lo abre no paga sus ~150 KB en la carga inicial.
  var leafletState = '';
  function loadLeaflet() {
    if (typeof L !== 'undefined' || leafletState) return;
    leafletState = 'loading';
    ['https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
     'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.min.css',
     'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.Default.min.css'].forEach(function (href) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
    });
    var fail = function () { leafletState = 'error'; if (state.view === 'map') renderMap(); };
    var s1 = document.createElement('script');
    s1.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    s1.onload = function () {
      var s2 = document.createElement('script');
      s2.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.min.js';
      s2.onload = function () { leafletState = 'ok'; if (state.view === 'map') renderMap(); };
      s2.onerror = fail;
      document.head.appendChild(s2);
    };
    s1.onerror = fail;
    document.head.appendChild(s1);
  }
  var map = null, cluster = null, youMarker = null;
  function ensureMap() {
    if (map || typeof L === 'undefined') return !!map;
    map = L.map('map', { scrollWheelZoom: true }).setView([40.2, -3.7], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    cluster = L.markerClusterGroup({ chunkedLoading: true, maxClusterRadius: 50 });
    map.addLayer(cluster);
    return true;
  }
  function renderMap() {
    if (typeof L === 'undefined' && leafletState !== 'error') {
      loadLeaflet();
      $('map').innerHTML = '<p class="empty">' + tr('Cargando el mapa…') + '</p>'; renderCoverage(); return;
    }
    if (!ensureMap()) { $('map').innerHTML = '<p class="empty">' + tr('El mapa no ha podido cargarse (sin conexión a la librería de mapas).') + '</p>'; renderCoverage(); return; }
    var list = filtered();
    cluster.clearLayers();
    var markers = [];
    list.forEach(function (e) {
      if (e.lat == null || e.lon == null) return;
      var mk = L.marker([e.lat, e.lon], { zIndexOffset: e.ft ? 1000 : 0 });
      mk.bindPopup('<strong>' + esc(title(e)) + '</strong><br>' + esc(whenText(e)) + '<br>' + esc([e.venue, e.city].filter(Boolean).join(' · ')) + '<br><a href="#" data-open="' + e.id + '">' + tr('Ver ficha') + '</a>');
      markers.push(mk);
    });
    cluster.addLayers(markers);
    if (state.geo) {
      if (youMarker) map.removeLayer(youMarker);
      youMarker = L.circleMarker([state.geo.lat, state.geo.lon], { radius: 8, color: '#2563eb', fillOpacity: .8 }).addTo(map).bindPopup(tr('Tu ubicación'));
      map.setView([state.geo.lat, state.geo.lon], state.radius <= 10 ? 12 : state.radius <= 25 ? 11 : state.radius <= 50 ? 10 : 9);
    } else if (state.prov && CENTROIDS[state.prov]) {
      map.setView(CENTROIDS[state.prov], 9);
    }
    setCount(markers.length, tr('en el mapa'), tr('De {n}, solo los que tienen ubicación', { n: num(list.length) }));
    setTimeout(function () { map.invalidateSize(); }, 50);
    renderCoverage();
  }
  function renderCoverage() {
    var counts = {}; var max = 1;
    EVENTS.forEach(function (e) { if (matches(e) && e.province_code) { counts[e.province_code] = (counts[e.province_code] || 0) + 1; } });
    DATA.provinces.forEach(function (p) { if ((counts[p.code] || 0) > max) max = counts[p.code]; });
    $('coverage').innerHTML = DATA.provinces.slice().sort(function (a, b) { return (counts[b.code] || 0) - (counts[a.code] || 0) || a.name.localeCompare(b.name, 'es'); })
      .map(function (p) { var n = counts[p.code] || 0; return '<div class="row' + (n ? '' : ' zero') + '"><span>' + esc(p.name) + '</span><span class="bar"><i style="width:' + Math.round(100 * n / max) + '%"></i></span><span class="n">' + (n ? num(n) : tr('sin datos')) + '</span></div>'; }).join('');
  }

  // ---------- ficha (modal) y compartir
  function openModal(id) {
    var e = BY_ID[id];
    if (!e) { toast(tr('Ese plan ya no está en la agenda')); return; }
    need([e]);
    $('modalBody').innerHTML = card(e);
    var dlg = $('modal');
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function closeModal() { var dlg = $('modal'); if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); }
  function shareDetails(e) {
    return {
      url: new URL(evFile(e), location.href).href,
      text: [title(e), whenText(e), e.city].filter(Boolean).join(' · ')
    };
  }
  function whatsappLink(e) {
    var share = shareDetails(e);
    return 'https://wa.me/?text=' + encodeURIComponent(share.text + '\n' + share.url);
  }
  function shareLink(e) {
    var share = shareDetails(e);
    if (navigator.share) {
      navigator.share({ title: 'Planika: ' + title(e), text: share.text, url: share.url }).catch(function () {});
      return;
    }
    copy(share.url, tr('Enlace del plan copiado'));
  }
  function copy(text, msg) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast(msg); }, function () { prompt(tr('Copia el enlace:'), text); });
    else prompt(tr('Copia el enlace:'), text);
  }

  // ---------- añadir al calendario
  function calTimes(e) {
    if (isPermanent(e)) {
      return { allDay: true, start: TODAY.replace(/-/g, ''), end: addDays(TODAY, 1).replace(/-/g, '') };
    }
    var start0 = nextSession(e), end0 = e.sessions ? start0 : e.end;
    var allDay = !e.time;
    var start, end;
    if (allDay) { start = start0.replace(/-/g, ''); end = addDays(end0, 1).replace(/-/g, ''); }
    else {
      var t = e.time.replace(':', '') + '00';
      start = start0.replace(/-/g, '') + 'T' + t;
      var hh = +e.time.slice(0, 2) + 2; var endDay = start0;
      if (hh >= 24) { hh -= 24; endDay = addDays(start0, 1); }
      end = endDay.replace(/-/g, '') + 'T' + pad(hh) + e.time.slice(3) + '00';
    }
    return { allDay: allDay, start: start, end: end };
  }
  function details(e) {
    var parts = [];
    if (isPermanent(e)) parts.push(tr('Visita permanente, sin una fecha única. Este aviso es un recordatorio de un día.'));
    if (e.description) parts.push(e.description);
    if (e.sessions) parts.push(tr('Otras fechas:') + ' ' + e.sessions.join(', '));
    if (e.price) parts.push(tr('Precio:') + ' ' + e.price); else if (e.free) parts.push(tr('Entrada gratuita'));
    if (e.tickets_url) parts.push(tr('Entradas:') + ' ' + e.tickets_url);
    if (e.url && e.url !== e.tickets_url) parts.push(tr('Más información:') + ' ' + e.url);
    parts.push((e.source ? tr('Fuente:') + ' ' + e.source + ' · ' : '') + tr('vía Planika'));
    return parts.join('\n');
  }
  function location_(e) { return [e.venue, e.address, e.city, e.province].filter(Boolean).join(', '); }
  function isoLocal(s) { return s.length === 8 ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) + 'T' + s.slice(9, 11) + ':' + s.slice(11, 13) + ':00'; }
  function links(e) {
    var t = calTimes(e), enc = encodeURIComponent, tt = title(e), det = details(e), loc = location_(e);
    var google = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc(tt) + '&dates=' + t.start + '/' + t.end + '&details=' + enc(det) + '&location=' + enc(loc) + '&ctz=Europe/Madrid';
    var ol = '&subject=' + enc(tt) + '&startdt=' + enc(isoLocal(t.start)) + '&enddt=' + enc(isoLocal(t.end)) + '&body=' + enc(det) + '&location=' + enc(loc) + (t.allDay ? '&allday=true' : '');
    return { google: google, outlook: 'https://outlook.live.com/calendar/0/action/compose?rru=addevent' + ol, office: 'https://outlook.office.com/calendar/0/action/compose?rru=addevent' + ol,
      yahoo: 'https://calendar.yahoo.com/?v=60&title=' + enc(tt) + '&st=' + t.start + (t.allDay ? '&dur=allday' : '&et=' + t.end) + '&desc=' + enc(det) + '&in_loc=' + enc(loc) };
  }
  // Aviso en el móvil: 2 horas antes; si es de todo el día, a las 9:00 de ese día
  function icsAlarm(allDay, what) {
    return ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + what, 'TRIGGER:' + (allDay ? 'PT9H' : '-PT2H'), 'END:VALARM'];
  }
  function icsText(e) {
    var t = calTimes(e);
    var f = function (s) { return String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, function (c) { return '\\' + c; }); };
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planika//planikaapp.com//ES', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      'UID:' + e.id + '@planikaapp.com', 'DTSTAMP:' + stamp,
      t.allDay ? 'DTSTART;VALUE=DATE:' + t.start : 'DTSTART;TZID=Europe/Madrid:' + t.start,
      t.allDay ? 'DTEND;VALUE=DATE:' + t.end : 'DTEND;TZID=Europe/Madrid:' + t.end,
      'SUMMARY:' + f(title(e)), 'DESCRIPTION:' + f(details(e)), 'LOCATION:' + f(location_(e))];
    if (e.url || e.tickets_url) lines.push('URL:' + (e.tickets_url || e.url));
    if (e.lat != null && e.lon != null) lines.push('GEO:' + e.lat + ';' + e.lon);
    lines = lines.concat(icsAlarm(t.allDay, f(title(e))));
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n');
  }
  function downloadIcs(e) {
    var blob = new Blob([icsText(e)], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = title(e).replace(/[^\w\dáéíóúñü ]+/gi, '').trim().slice(0, 60).replace(/\s+/g, '_') + '.ics';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  var menu = $('menu');
  // Qué dispositivo es: en iPhone y Android lo mejor es el archivo .ics (todo de una vez, con aviso; Google Calendar
  // para Android lo abre desde octubre de 2025); en el ordenador, primero Google Calendar.
  var DEVICE = (function () {
    var ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    return 'desktop';
  })();
  function openMenu(btn, e) {
    var l = links(e), mobile = DEVICE !== 'desktop';
    var ics = '<button type="button" data-act="ics">' + (mobile ? '📱 ' + tr('Calendario del móvil (.ics)') : 'Apple Calendar / iCal (.ics)') + ' 🔔</button>';
    var google = '<a href="' + l.google + '" target="_blank" rel="noopener">Google Calendar</a>';
    menu.innerHTML = (mobile ? ics + google : google + ics) +
      '<a href="' + l.outlook + '" target="_blank" rel="noopener">Outlook.com</a>' +
      '<a href="' + l.office + '" target="_blank" rel="noopener">Microsoft 365</a>' +
      '<a href="' + l.yahoo + '" target="_blank" rel="noopener">Yahoo Calendar</a>';
    menu.querySelector('[data-act="ics"]').addEventListener('click', function () { downloadIcs(e); closeMenu(); });
    menu.hidden = false;
    var r = btn.getBoundingClientRect();
    var left = Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - menu.offsetWidth - 8);
    menu.style.left = left + 'px'; menu.style.top = (r.bottom + window.scrollY + 6) + 'px';
  }
  function closeMenu() { menu.hidden = true; }

  // ---------- eventos de UI
  function byId(id) { return BY_ID[id]; }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('.addcal');
    if (b) { ev.stopPropagation(); var e = byId(b.dataset.id); if (e && !e._d) { need([e]); toast(tr('Cargando el plan… vuelve a pulsar en un momento')); return; } if (e) openMenu(b, e); return; }
    if (!ev.target.closest('#menu')) closeMenu();
    var f = ev.target.closest('[data-fav]');
    if (f) { var id = f.dataset.fav; if (favSet.has(id)) favSet.delete(id); else favSet.add(id); saveFavs(); if (SYNC) SYNC.fav(id, favSet.has(id));
      document.querySelectorAll('[data-fav="' + id + '"]').forEach(function (x) { x.classList.toggle('on', favSet.has(id)); x.textContent = favSet.has(id) ? '★' : '☆'; });
      if (state.favs) refresh(); return; }
    var s = ev.target.closest('[data-share]');
    if (s) { var e2 = byId(s.dataset.share); if (e2) shareLink(e2); return; }
    var pb = ev.target.closest('[data-plan]');
    if (pb) { togglePlan(pb.dataset.plan); return; }
    var o = ev.target.closest('[data-open]');
    if (o) { ev.preventDefault(); openModal(o.dataset.open); return; }
    var gv = ev.target.closest('[data-goview]');
    if (gv) { var to = gv.dataset.goview === 'map' ? 'mapView' : 'list'; setView(gv.dataset.goview); window.scrollTo({ top: $(to).offsetTop - 80, behavior: 'smooth' }); return; }
    if (ev.target.closest('[data-cleardays]')) { if (state.days.length) { clearDays(); allIfNone(); refresh(); } else setRange('all'); return; }
    var d = ev.target.closest('.day');
    if (d && !d.classList.contains('out') && !d.classList.contains('past')) toggleDay(d.dataset.day);
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { closeMenu(); } });
  $('modalClose').addEventListener('click', closeModal);
  $('modal').addEventListener('click', function (ev) { if (ev.target === $('modal')) closeModal(); });

  function rerender() { if (state.view === 'list') renderList(); else if (state.view === 'cal') renderCalendar(); else renderMap(); }
  function refresh() { state.shown = PAGE; writeURL(); if (state.q) loadAll(); syncUI(); rerender(); }
  var returnToCalendar = false;
  function setView(v) {
    returnToCalendar = false;
    state.view = v;
    $('view').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
    $('calendar').hidden = v !== 'cal'; $('list').hidden = v !== 'list'; $('more').hidden = v !== 'list'; $('mapView').hidden = v !== 'map';
    if (v !== 'list') $('featured').hidden = true;
    refresh();
  }
  function clearQuick() { $('quick').querySelectorAll('button').forEach(function (b) { b.classList.remove('on'); }); }
  // Fechas de cada atajo de «Cuándo» (y de las entradas Hoy y Fin de semana de la cabecera)
  function rangeOf(key) {
    var from = TODAY, to = '';
    if (key === 'all') from = '';
    else if (key === 'today') to = TODAY;
    else if (key === 'weekend') {
      var d = fromIso(TODAY); var dow = (d.getDay() + 6) % 7; // 0 = lunes
      // El domingo, «este fin de semana» es hoy (antes salía domingo y lunes)
      var sat = addDays(TODAY, dow <= 5 ? 5 - dow : -1); var sun = addDays(sat, 1);
      from = dow >= 4 ? TODAY : sat; to = sun;
    } else to = addDays(TODAY, +key);
    return { from: from, to: to };
  }
  function setRange(key) {
    clearDays();
    $('quick').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.range === key); });
    var r = rangeOf(key), from = r.from, to = r.to;
    state.from = from; state.to = to; $('from').value = from; $('to').value = to;
    if (from && state.view === 'cal') state.month = fromIso(from);  // que se vean los días marcados
    refresh();
  }
  var qt, searchTimer;
  function showSearchResults() {
    state.q = $('q').value.trim();
    if (state.q && state.view === 'cal') {
      setView('list');
      returnToCalendar = true;
    } else if (!state.q && returnToCalendar) setView('cal');
    else refresh();
  }
  $('q').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(showSearchResults, 180);
  });
  $('ccaa').addEventListener('change', function () { state.ccaa = this.value; fillProvinces(); refresh(); });
  var wh = $('where');
  // En el móvil, el campo sube arriba de la pantalla para que la lista quepa encima del teclado.
  var SMALL = window.matchMedia ? window.matchMedia('(max-width: 640px)') : { matches: false };
  wh.addEventListener('focus', function () {
    if (SMALL.matches) setTimeout(function () { wh.closest('.field').scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 250);
  });
  wh.addEventListener('focus', function () { var el = this; setTimeout(function () { try { el.setSelectionRange(0, el.value.length); } catch (e) { /* */ } }, 0); showPlaces(''); });
  wh.addEventListener('input', function () { $('whereClear').hidden = !this.value; showPlaces(this.value); });
  wh.addEventListener('keydown', function (ev) {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault(); if ($('whereList').hidden) showPlaces(this.value); else moveActive(ev.key === 'ArrowDown' ? 1 : -1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (!this.value.trim()) pickPlace(null);
      else if (SUGG.length) pickPlace(SUGG[ACTIVE >= 0 ? ACTIVE : 0].t === 'all' ? null : SUGG[ACTIVE >= 0 ? ACTIVE : 0]);
      this.blur();
    } else if (ev.key === 'Escape') { closePlaces(); syncWhere(); this.blur(); }
  });
  // Al salir sin elegir: si se ha borrado todo es «Toda España»; si no, vuelve el lugar que había.
  wh.addEventListener('blur', function () {
    setTimeout(function () {
      if (document.activeElement === wh) return;
      if (!wh.value.trim() && placeLabel()) pickPlace(null); else { closePlaces(); syncWhere(); }
    }, 150);
  });
  $('whereList').addEventListener('mousedown', function (ev) { ev.preventDefault(); });  // que el campo no pierda el foco
  $('whereList').addEventListener('click', function (ev) {
    var li = ev.target.closest('li[data-i]'); if (!li) return;
    var p = SUGG[+li.dataset.i]; pickPlace(p && p.t !== 'all' ? p : null); wh.blur();
  });
  $('whereClear').addEventListener('click', function () { pickPlace(null); wh.focus(); });
  $('city').addEventListener('change', function () { state.city = this.value; CITY_KEY = norm(this.value); fillCities(); syncWhere(); refresh(); });
  $('what').querySelectorAll('a.chip').forEach(function (a) { if (a.dataset.cat) WHAT_CATS[a.dataset.cat] = true; });
  $('what').addEventListener('click', function (ev) {
    var a = ev.target.closest('a.chip');
    if (a) {
      // Con modificadores (abrir en otra pestaña) se respeta el enlace a la página del tema.
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      ev.preventDefault();
      if (a.dataset.free) { state.free = !state.free; $('free').checked = state.free; } else state.cats[a.dataset.cat] = !state.cats[a.dataset.cat];
      refresh(); return;
    }
    if (ev.target.closest('#moreTypes')) { openFilters(); $('cats').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });
  $('clearAll').addEventListener('click', function () {
    clearTimeout(searchTimer);
    clearTimeout(qt);
    returnToCalendar = false;
    state.planOnly = false;
    state.q = ''; state.ccaa = ''; state.prov = ''; state.city = ''; state.free = false; state.tickets = false; state.cats = {};
    state.tod = ''; state.aud = ''; state.pmax = ''; state.favs = false;
    geoOff(true);
    $('q').value = ''; $('ccaa').value = ''; fillProvinces(); syncWhere(); fillCities(); $('free').checked = false; $('tickets').checked = false;
    $('tod').value = ''; $('aud').value = ''; $('pmax').value = ''; $('favs').checked = false;
    setRange('all');
  });
  $('prov').addEventListener('change', function () { state.prov = this.value; refresh(); });
  $('from').addEventListener('change', function () { state.from = this.value; clearDays(); clearQuick(); refresh(); });
  $('to').addEventListener('change', function () { state.to = this.value; clearDays(); clearQuick(); refresh(); });
  ['free', 'tickets', 'favs'].forEach(function (id) { $(id).addEventListener('change', function () { state[id] = this.checked; refresh(); }); });
  ['tod', 'aud', 'pmax'].forEach(function (id) { $(id).addEventListener('change', function () { state[id] = this.value; refresh(); }); });
  $('pmax').addEventListener('input', function () { clearTimeout(qt); var v = this.value; qt = setTimeout(function () { state.pmax = v; refresh(); }, 300); });
  $('radius').addEventListener('change', function () { state.radius = +this.value; if (state.geo) refresh(); });
  $('geoBtn').addEventListener('click', function () {
    if (state.geo || GEO.st === 'requesting') geoOff(); else requestGeo('tap');
  });
  $('planBar').addEventListener('click', function (ev) {  // menú inferior del móvil
    var b = ev.target.closest('[data-tab]'); if (!b) return;
    var key = b.dataset.tab, to = null;
    track('tab_' + key);
    if (key === 'hazme') { if (MOTOR) openExp(); else location.href = './?hazme=1'; return; }
    if (key === 'plan') { openPlan(); return; }
    if (key === 'explore') {
      if (state.favs) { state.favs = false; $('favs').checked = false; }
      if (state.view !== 'list') setView('list'); else refresh();
      window.scrollTo({ top: 0, behavior: 'smooth' }); return;
    }
    if (key === 'cal') { setView('cal'); to = 'calendar'; }
    if (key === 'favs') {
      state.favs = true; $('favs').checked = true; setView('list'); to = 'list';
    }
    if (to) setTimeout(function () { window.scrollTo({ top: $(to).getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' }); }, 60);
  });
  $('goGrid').addEventListener('click', function (ev) {
    var a = ev.target.closest('a[data-go]'); if (!a) return;
    var key = a.dataset.go;
    if (key === 'hazme') {
      if (!MOTOR) return;  // sin el motor, el enlace abre ?hazme=1
      ev.preventDefault(); openExp(); track('go_hazme'); return;
    }
    ev.preventDefault();
    track('go_' + key);
    if (key === 'near') {
      if (state.geo) { goResults(); return; }
      goPending = 'near'; requestGeo('tap'); return;
    }
    setRange(goOn(key) ? 'all' : key);  // pulsar otra vez la entrada activa la quita
    if (state.view !== 'list') setView('list');
    if (goOn(key)) goResults();
  });
  $('nearRadius').addEventListener('change', function () {
    $('radius').value = this.value; $('radius').dispatchEvent(new Event('change'));
  });
  $('nearOff').addEventListener('click', function () { geoOff(); });
  $('nearCancel').addEventListener('click', function () { geoOff(); });
  $('nearRetry').addEventListener('click', function () { goPending = 'near'; requestGeo('retry'); });
  $('nearManual').addEventListener('click', function () {
    GEO.show = false; syncGeo();
    var w = $('where'); w.closest('.field').scrollIntoView({ block: 'center', behavior: 'smooth' }); w.focus();
  });
  // «＋» enseña o esconde 7 días, 30 días y Fechas…; al elegir una, se vuelve a recoger (la elegida sigue a la vista)
  function quickOpen(open) {
    var m = $('quickMore'), lbl = tr(open ? 'Menos fechas' : 'Más fechas');
    $('quick').classList.toggle('open', open);
    m.setAttribute('aria-expanded', open ? 'true' : 'false'); m.setAttribute('aria-label', lbl); m.title = lbl;
    m.textContent = open ? '－' : '＋';
  }
  // ---------- Filtros compactos en el móvil: «Búsqueda avanzada» se abre como hoja desde abajo
  var MOBILE = window.matchMedia ? window.matchMedia('(max-width: 899px)') : { matches: false };
  function openFilters() {
    $('adv').open = true;
    if (!MOBILE.matches) return;
    document.body.classList.add('adv-sheet'); $('fltBtn').setAttribute('aria-expanded', 'true');
    placePrefs();
  }
  function closeFilters() {
    document.body.classList.remove('adv-sheet'); $('fltBtn').setAttribute('aria-expanded', 'false');
  }
  // «☆ Guardar» (la búsqueda): en el móvil, dentro de la hoja de filtros; en el ordenador, en su sitio
  function placePrefs() {
    var w = document.querySelector('.prefs-wrap'); if (!w) return;
    var to = MOBILE.matches ? $('sheetPrefs') : document.querySelector('.filters-head');
    if (w.parentNode !== to) to.appendChild(w);
  }
  $('fltBtn').addEventListener('click', function () { openFilters(); track('filters_sheet'); });
  $('sheetClose').addEventListener('click', closeFilters);
  $('sheetApply').addEventListener('click', function () {
    closeFilters();
    var bar = document.querySelector('section.bar');
    if (bar) window.scrollTo({ top: bar.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' });
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && document.body.classList.contains('adv-sheet')) closeFilters(); });
  document.addEventListener('click', function (ev) {  // tocar fuera de la hoja la cierra
    if (document.body.classList.contains('adv-sheet') && !ev.target.closest('#adv, #fltBtn, #quick, #what')) closeFilters();
  });
  if (MOBILE.addEventListener) MOBILE.addEventListener('change', function () { if (!MOBILE.matches) closeFilters(); placePrefs(); });
  placePrefs();
  // Fila de filtros que se desliza (móvil): la flecha › sale mientras quedan filtros a la derecha y los trae al tocarla
  var chipLine = document.querySelector('.chipline');
  function chipEdge() {
    if (!chipLine) return;
    chipLine.classList.toggle('more-r', MOBILE.matches && chipLine.scrollLeft + chipLine.clientWidth < chipLine.scrollWidth - 8);
  }
  if (chipLine) {
    chipLine.addEventListener('scroll', chipEdge, { passive: true });
    window.addEventListener('resize', chipEdge);
    $('chipMore').addEventListener('click', function () {
      chipLine.scrollBy({ left: Math.round(chipLine.clientWidth * 0.7), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }
  // Móvil: «☰ Menú» y el idioma, fijos arriba, se apartan al bajar (no tapan filtros ni tarjetas) y vuelven al subir
  var lastY = window.scrollY;
  window.addEventListener('scroll', function () {
    var y = window.scrollY, up = document.body.classList.contains('chrome-up');
    if (y > lastY + 4 && y > 160) up = true; else if (y < lastY - 4 || y < 160) up = false;
    if (!MOBILE.matches || document.body.classList.contains('menu-open')) up = false;
    document.body.classList.toggle('chrome-up', up);
    lastY = y;
  }, { passive: true });
  // Idioma arriba, en el móvil: el código (ES, EU, CA, GL, EN) encima del selector
  function langCode() { var sel = document.querySelector('.lang-pill .lang-sel'); $('langCode').textContent = ((sel && sel.value) || document.documentElement.lang || 'es').slice(0, 2); }
  document.querySelectorAll('.lang-sel').forEach(function (sel) { sel.addEventListener('change', langCode); });
  langCode();
  $('quick').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'quickMore') { quickOpen(!$('quick').classList.contains('open')); return; }
    quickOpen(false);
    if (b.dataset.range === 'dates') {
      if (state.days.length) { setView('cal'); window.scrollTo({ top: $('calendar').offsetTop - 80, behavior: 'smooth' }); return; }
      openFilters(); $('from').focus(); return;
    }
    setRange(b.dataset.range);
  });
  $('view').addEventListener('click', function (ev) { var b = ev.target.closest('button'); if (b) setView(b.dataset.view); });
  $('more').addEventListener('click', function () { state.shown += PAGE; renderList(); });
  $('prevM').addEventListener('click', function () { state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1); renderCalendar(); });
  $('nextM').addEventListener('click', function () { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1); renderCalendar(); });
  $('todayM').addEventListener('click', function () { state.month = fromIso(TODAY); renderCalendar(); });

  // ---------- app instalable (PWA) y sin conexión
  function track(name, params) { try { if (window.gtag) window.gtag('event', name, params || {}); } catch (e) { /* sin analítica */ } }
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var mobile = ios || /android/i.test(navigator.userAgent) || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  var installEv = null;
  if (!standalone) {
    // Chrome, Edge y Samsung Internet avisan cuando se puede instalar (Chrome, solo tras un toque y 30 s en la web):
    // entonces el botón abre su ventana de instalación. En el móvil el botón sale siempre; mientras el navegador no
    // avise (o en iPhone, que no avisa nunca), explica cómo instalarla desde su menú.
    window.addEventListener('beforeinstallprompt', function (ev) { ev.preventDefault(); installEv = ev; $('installWrap').hidden = false; $('smInstall').hidden = false; });
    if (mobile) { $('installWrap').hidden = false; $('smInstall').hidden = false; }
  } else {
    track('pwa_open');
  }
  $('installBtn').addEventListener('click', function () {
    track('pwa_install_click', { method: installEv ? 'prompt' : (ios ? 'ios' : 'menu') });
    if (installEv) {
      installEv.prompt();
      installEv.userChoice.then(function (c) { track('pwa_install_choice', { outcome: c.outcome }); if (c.outcome === 'accepted') { $('installWrap').hidden = true; $('smInstall').hidden = true; } });
      installEv = null;
      return;
    }
    $('installIos').hidden = $('installIosSteps').hidden = $('installIosApp').hidden = !ios; $('installOther').hidden = ios;
    if ($('installHelp').showModal) $('installHelp').showModal(); else $('installHelp').setAttribute('open', '');
  });
  $('installHelpClose').addEventListener('click', function () { $('installHelp').close(); });
  window.addEventListener('appinstalled', function () { $('installWrap').hidden = true; $('smInstall').hidden = true; track('pwa_installed'); toast(tr('¡Planika instalada! Ya la tienes en tu pantalla de inicio')); });
  function netState() { $('offline').hidden = navigator.onLine !== false; }
  window.addEventListener('online', netState); window.addEventListener('offline', netState); netState();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () { /* sin service worker */ }); });
  }

  // ---------- menú lateral
  var sideMenu = $('sidemenu'), sideVeil = $('menuVeil'), menuBtn = $('menuBtn');  // (menu ya es el menú «⋯»)
  function openSide() {
    var n = loadFavs().size;
    $('menuFavCount').textContent = n ? String(n) : '';
    sideMenu.hidden = false; sideVeil.hidden = false; document.body.classList.add('menu-open');
    requestAnimationFrame(function () { sideMenu.classList.add('open'); });
    menuBtn.setAttribute('aria-expanded', 'true');
    $('menuClose').focus();
    track('menu_open');
  }
  function closeSide() {
    sideMenu.classList.remove('open'); sideVeil.hidden = true; document.body.classList.remove('menu-open');
    menuBtn.setAttribute('aria-expanded', 'false');
    setTimeout(function () { if (!sideMenu.classList.contains('open')) sideMenu.hidden = true; }, 230);
    menuBtn.focus();
  }
  menuBtn.addEventListener('click', openSide);
  $('menuClose').addEventListener('click', closeSide);
  sideVeil.addEventListener('click', closeSide);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !sideMenu.hidden) closeSide(); });
  // Las opciones de la propia app no recargan la página: cambian la vista o el filtro y bajan a la lista
  sideMenu.addEventListener('click', function (ev) {
    var a = ev.target.closest('[data-menu]');
    if (!a) return;
    ev.preventDefault();
    var act = a.dataset.menu;
    closeSide();
    if (act === 'plan') { openPlans(); track('menu_plan'); return; }
    if (act === 'acct') { openAcct(); track('menu_acct'); return; }
    if (act === 'hazme') { openExp(); track('menu_hazme'); return; }
    if (act === 'install') { $('installBtn').click(); track('menu_install'); return; }
    if (act === 'favs') { state.favs = true; $('favs').checked = true; setView('list'); }
    else if (act === 'cal' || act === 'map') setView(act);
    else if (act === 'near') { if (!state.geo) requestGeo('tap'); }
    var target = act === 'map' ? 'mapView' : act === 'cal' ? 'calendar' : act === 'near' ? 'goGrid' : 'list';
    setTimeout(function () { window.scrollTo({ top: $(target).offsetTop - 80, behavior: 'smooth' }); }, 60);
    track('menu_' + act);
  });

  // ---------- mis planes
  // Varios planes tuyos («Sábado en Bilbao», «Navidad con los primos»…). Cada uno lleva planes de la agenda (con el
  // día elegido) y planes propios (comer, quedar…: en los datos, «o»), ordenados por hora. Se guardan en el móvil (como los favoritos), sin cuentas ni
  // servidor, y cada uno viaja entero en su enlace para compartir (?miplan=…).
  var MAX_PLANS = 50;
  // Lo que cabe en cada plan (lo mismo que admite la nube: _user_plan_valid). Al llegar se avisa y no se añade más,
  // en vez de dejar pasar y recortarlo sin avisar al recargar (cleanPlan).
  var PLAN_MAX = { i: 40, o: 20 };
  // Un plan que llega con más (guardado por versiones anteriores, o de un enlace) NO se recorta: se guarda entero, se
  // avisa de lo que sobra y no se sube a la nube ni se comparte en vivo hasta que quepa. Solo se rechaza (sin tocar
  // nada) un enlace absurdo, con más de PLAN_SANE de algo: eso no lo ha hecho la web.
  var PLAN_SANE = 500;
  function planOver(p) { return p && (p.i.length > PLAN_MAX.i || p.o.length > PLAN_MAX.o); }
  function overText(p) {
    return tr('Este plan tiene {a} planes y {b} planes propios, y caben como mucho {i} y {o}. No se ha borrado nada: quita lo que sobre para guardarlo en la nube, compartirlo y añadir más.',
      { a: p.i.length, b: p.o.length, i: PLAN_MAX.i, o: PLAN_MAX.o });
  }
  function overBlock(p) { if (!planOver(p)) return false; toast('⚠️ ' + overText(p)); return true; }
  var PLAN_Q = location.search;  // al arrancar, writeURL() reescribe la URL con los filtros: se guarda antes
  var store = loadPlans(), sharedPlan = null, planMode = 'one', pickFor = null, pickThenOpen = false;
  var noteEdit = null;  // el plan propio que se está editando (el objeto de plan.o)
  var dayEdit = null, dayDup = null;  // agenda: el plan de la agenda al que se le cambia el día (id) y el día que se duplica
  var plan = byPlanId(store.a);  // el plan activo: el último que abriste o al que añadiste algo
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function cleanPlan(p) {
    p = p && typeof p === 'object' ? p : {};
    var ok = function (d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); };
    var q = {
      id: typeof p.id === 'string' && /^[\w-]{1,24}$/.test(p.id) ? p.id : newId(),
      n: String(p.n || '').slice(0, 60),
      i: (Array.isArray(p.i) ? p.i : []).filter(function (x) { return Array.isArray(x) && typeof x[0] === 'string' && ok(x[1]); }),  // sin recortar: ver PLAN_MAX
      o: (Array.isArray(p.o) ? p.o : []).filter(function (x) { return x && ok(x.d) && typeof x.x === 'string'; })
        .map(function (x) {
          var t = /^\d{2}:\d{2}$/.test(x.t || '') ? x.t : '', o = { d: x.d, t: t, x: x.x.slice(0, 80) };
          if (typeof x.id === 'string' && /^[\w-]{1,16}$/.test(x.id)) o.id = x.id;  // id del plan propio (para juntar cambios entre dispositivos)
          if (t && /^\d{2}:\d{2}$/.test(x.f || '') && x.f !== t) o.f = x.f;  // hora de fin (opcional; solo si hay hora de inicio)
          return o;
        })  // sin recortar: ver PLAN_MAX
    };
    // Plan compartido en vivo: id del servidor (va en el enlace), versión y huella de lo último sincronizado
    if (typeof p.s === 'string' && /^[A-Za-z0-9_-]{22}$/.test(p.s)) {
      q.s = p.s; q.v = Math.max(0, parseInt(p.v, 10) || 0); q.h = String(p.h || '').slice(0, 16);
      // Bloqueo: k es la clave secreta de quien lo creó (solo en su móvil; el servidor guarda su huella), lk si está
      // bloqueado, ow si ya tiene dueño y st si hay que traer la versión del servidor (cambios rechazados por bloqueo)
      if (typeof p.k === 'string' && /^[A-Za-z0-9_-]{22}$/.test(p.k)) q.k = p.k;
      if (p.ow) q.ow = true;
      if (p.st) q.st = true;
      if (p.lq) q.lq = true;  // bloqueo elegido antes de compartir, aún sin confirmar en el servidor
    }
    if (p.lk) q.lk = true;  // sin compartir: se aplicará al compartirlo
    if (SYNC) SYNC._.withNoteIds(q);  // planes propios antiguos sin id: uno estable, el mismo en todos los dispositivos
    return q;
  }
  function loadPlans() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem('planika_plans') || 'null'); } catch (e) { s = null; }
    if (!s || !Array.isArray(s.p)) {
      // Antes había un solo plan («planika_plan»): pasa a ser el primero de «Mis planes»
      var old = null;
      try { old = JSON.parse(localStorage.getItem('planika_plan') || 'null'); } catch (e) { old = null; }
      old = cleanPlan(old);
      s = { a: old.id, p: old.i.length || old.o.length || old.n ? [old] : [] };
    }
    var seen = {}, ps = s.p.map(cleanPlan);  // todos: MAX_PLANS solo limita crear planes nuevos (makeRoom)
    ps.forEach(function (p) { if (seen[p.id]) p.id = newId(); seen[p.id] = 1; });
    return { a: seen[s.a] ? s.a : ps[0] ? ps[0].id : '', p: ps };
  }
  function byPlanId(id) { return store.p.filter(function (p) { return p.id === id; })[0] || null; }
  function setActive(p) { plan = p; store.a = p ? p.id : ''; noteEdit = null; dayEdit = null; dayDup = null; }
  function planSize(p) { return p.i.length + p.o.length; }
  function planTitle(p) { return p.n || tr('Plan sin nombre'); }
  function planDays(p) {
    var d = {};
    p = p || plan;
    if (!p) return [];
    p.i.forEach(function (x) { d[x[1]] = 1; }); p.o.forEach(function (x) { d[x.d] = 1; });
    return Object.keys(d).sort();
  }
  // Un plan es «pasado» cuando ya pasaron todos sus días; no se borra nunca solo, va a «Pasados»
  function isPast(p) { var d = planDays(p); return !!d.length && d[d.length - 1] < TODAY; }
  function livePlans() { return store.p.filter(function (p) { return !isPast(p); }); }
  // Un plan compartido bloqueado por quien lo creó solo se puede cambiar desde su móvil (el que tiene la clave)
  function canEdit(p) { return !p || !(p.s && p.lk && !p.k); }
  function sortPlans(ps) {  // por el primer día; los vacíos, al final
    return ps.slice().sort(function (a, b) { var x = planDays(a)[0] || '9', y = planDays(b)[0] || '9'; return x < y ? -1 : x > y ? 1 : 0; });
  }
  // Los planes vacíos y sin nombre no se guardan, salvo el que tienes abierto (el de «＋ Nuevo plan»)
  function prune() { store.p = store.p.filter(function (p) { return p === plan || planSize(p) || p.n.trim(); }); }
  function makeRoom() {
    prune();
    if (store.p.length < MAX_PLANS) return true;
    toast(tr('Ya tienes {n} planes: borra alguno para crear otro', { n: MAX_PLANS }));
    return false;
  }
  function addPlan(p) { store.p.push(p); return p; }
  // Devuelve si se ha podido guardar en el navegador (lleno, bloqueado…): quien lo necesite deshace su cambio
  function persist() {
    var ok = true;
    try { localStorage.setItem('planika_plans', JSON.stringify(store)); } catch (e) { ok = false; /* sin almacenamiento */ }
    if (SYNC && !cloudIn) SYNC.touch();
    return ok;
  }
  var cloudIn = false;  // aplicando lo que llega de la nube: no se vuelve a avisar a sync.js
  function savePlan() {
    prune();
    var ok = persist();
    liveSoon();
    var full = store.p.filter(function (p) { return planSize(p) && !isPast(p); }).length, cur = plan && planSize(plan) && !isPast(plan) ? plan : null;
    // Barra fija abajo: el plan activo (nombre, día y cuántos) y «Mis planes» para ir a los demás
    $('planBar').classList.toggle('empty', !cur);
    $('planPillT').textContent = cur ? (cur.n || tr('Mi plan')) : tr('Mis planes');
    $('planPillS').textContent = cur ? planMeta(cur) : full ? (full === 1 ? tr('1 plan guardado') : tr('{n} planes guardados', { n: full }))
      : tr('Pulsa «＋ Mi plan» en lo que te guste');
    $('planBarAll').hidden = !cur;
    $('planBarAllT').textContent = tr('Mis planes') + (full > 1 ? ' · ' + full : '');
    document.body.classList.toggle('has-plan', !!full);
    $('menuPlanCount').textContent = full ? String(full) : '';
    // Menú de abajo del móvil: cuántos planes tienes (los de «Mis planes» que no han pasado), igual que el menú lateral;
    // no lo que hay dentro de cada uno («BQV Padel Tournament» con 2 planes propios es 1 plan)
    $('tabPlanN').textContent = full ? String(full) : '';
    return ok;
  }
  function has(p, id) { return p.i.some(function (x) { return x[0] === id; }); }
  function plansWith(id) { return store.p.filter(function (p) { return has(p, id); }).length; }
  function inPlan(id) { return !!plan && has(plan, id); }  // el filtro «solo tu plan» del mapa: el plan activo
  function planLabel(id) {
    var n = plansWith(id);
    return n > 1 ? '✓ ' + tr('En {n} planes', { n: n }) : n ? '✓ ' + tr('En tu plan') : '＋ ' + tr('Mi plan');
  }
  function planBtn(id) {
    var on = plansWith(id) > 0;
    return '<button type="button" class="btn addplan' + (on ? ' on' : '') + '" data-plan="' + id + '" aria-pressed="' + on + '">' + planLabel(id) + '</button>';
  }
  function syncPlanBtns(id) {
    var on = plansWith(id) > 0, label = planLabel(id);
    document.querySelectorAll('[data-plan="' + id + '"]').forEach(function (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.textContent = label; });
  }
  // Día del plan en que se irá: el primero de los días elegidos o del plan en que se puede; si no, la próxima fecha
  function pickDay(e, p) {
    var cands = state.days.concat(planDays(p));
    for (var i = 0; i < cands.length; i++) if (cands[i] >= TODAY && (isPermanent(e) || onDay(e, cands[i]))) return cands[i];
    if (isPermanent(e)) return cands[0] || TODAY;
    if (e.sessions) return nextSession(e);
    return e.start > TODAY ? e.start : TODAY;
  }
  function addTo(p, id) {
    if (!BY_ID[id] || has(p, id)) return false;
    if (p.i.length >= PLAN_MAX.i) { if (!overBlock(p)) toast(tr('«{p}» ya tiene {n} planes: crea otro plan para seguir', { p: planTitle(p), n: PLAN_MAX.i })); return false; }
    p.i.push([id, pickDay(BY_ID[id], p)]); return true;
  }
  // «＋ Mi plan»: si ya tienes algún plan, se pregunta a cuál (o a uno nuevo), aunque sea solo uno. Sin planes, o con
  // solo el vacío y sin nombre que acabas de abrir con «＋ Nuevo plan», no hay nada que elegir: se añade directamente.
  function togglePlan(id, thenOpen) {
    if (!byId(id)) return;
    var live = livePlans().filter(canEdit);
    if (live.some(function (p) { return planSize(p) || p.n.trim(); })) { openPick(id, thenOpen); return; }
    var p = live[0];
    if (!p) { if (!makeRoom()) return; p = addPlan(cleanPlan(null)); }
    toggleIn(p, id);
    if (thenOpen) openPlanId(p.id);
  }
  function toggleIn(p, id) {
    var many = store.p.length > 1;
    setActive(p);
    if (has(p, id)) {
      p.i = p.i.filter(function (x) { return x[0] !== id; });
      toast(many ? tr('Quitado de «{p}»', { p: planTitle(p) }) : tr('Quitado de tu plan'));
    } else {
      if (!addTo(p, id)) return;  // lleno: ya ha avisado
      var d = fmtD(p.i[p.i.length - 1][1]).replace(',', '');
      toast(many ? tr('Añadido a «{p}» ({d})', { p: planTitle(p), d: d }) : tr('Añadido a tu plan ({d})', { d: d }));
      track('plan_add');
    }
    savePlan(); syncPlanBtns(id);
    if ($('planDlg').open) redraw();
  }
  // Elegir plan: primero el último que usaste, luego por fecha. Si ya está en uno, al tocarlo se quita.
  function planMeta(p) {
    var d = planDays(p), bits = [], ni = p.i.length, no = p.o.length;
    if (d.length) bits.push(fmtD(d[0]).replace(',', '') + (d.length > 1 ? ' – ' + fmtD(d[d.length - 1]).replace(',', '') : ''));
    if (ni) bits.push(ni === 1 ? tr('1 plan') : tr('{n} planes', { n: ni }));
    if (no) bits.push(no === 1 ? tr('1 plan propio') : tr('{n} planes propios', { n: no }));
    if (!ni && !no) bits.push(tr('Vacío'));
    if (p.s) bits.push(p.lk ? '🔒 ' + tr(p.k ? 'Bloqueado' : 'Solo lectura') : '👥 ' + tr('Compartido'));
    else if (p.lk) bits.push('🔒 ' + tr('Se compartirá bloqueado'));
    return bits.join(' · ');
  }
  function planRow(p, cls, attr, sub, on) {
    return '<button type="button" class="plans-row ' + cls + (on ? ' on' : '') + '" ' + attr + '="' + p.id + '"><span class="pr-t"><b>' +
      (on ? '✓ ' : '') + esc(planTitle(p)) + '</b><span>' + esc(sub) + '</span></span><span class="pr-go" aria-hidden="true">' + (on ? '✕' : '›') + '</span></button>';
  }
  function openPick(id, thenOpen) {
    var e = BY_ID[id];
    if (!e) return;
    pickFor = id; pickThenOpen = !!thenOpen;
    var live = sortPlans(livePlans().filter(canEdit));
    if (plan && live.indexOf(plan) > 0) { live.splice(live.indexOf(plan), 1); live.unshift(plan); }
    $('pickEv').textContent = title(e);
    $('pickList').innerHTML = live.map(function (p, k) {
      var on = has(p, id);
      return planRow(p, 'pop' + (k % 4), 'data-pick', on ? tr('Ya está: tócalo para quitarlo') : planMeta(p), on);
    }).join('');
    if (!$('pickDlg').open) $('pickDlg').showModal();
    track('plan_pick_open');
  }
  $('pickList').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-pick]'), p = b && byPlanId(b.dataset.pick), id = pickFor;
    if (!p || !id) return;
    $('pickDlg').close();
    toggleIn(p, id);
    if (pickThenOpen) openPlanId(p.id);
  });
  $('pickNew').addEventListener('click', function () {
    var id = pickFor;
    if (!id || !makeRoom()) return;
    var p = addPlan(cleanPlan(null));
    $('pickDlg').close();
    setActive(p); addTo(p, id); savePlan(); syncPlanBtns(id); track('plan_new', { from: 'pick' });
    openPlanId(p.id, true);
  });
  $('pickClose').addEventListener('click', function () { $('pickDlg').close(); });
  $('pickDlg').addEventListener('click', function (ev) { if (ev.target === $('pickDlg')) $('pickDlg').close(); });
  $('pickDlg').addEventListener('close', function () { pickFor = null; });
  // La ventana tiene dos vistas: la lista «Mis planes» y un plan abierto
  function showMode(m) {
    planMode = m;
    $('plansView').hidden = m !== 'list'; $('planView').hidden = m === 'list';
    $('planDlg').setAttribute('aria-labelledby', m === 'list' ? 'plansTitle' : 'planName');
    $('planCal').hidden = true;
    syncAppHint();
    clearInterval(livePoll);
    livePoll = setInterval(function () { if ($('planDlg').open) livePull(); else clearInterval(livePoll); }, 20000);
    if (!$('planDlg').open) $('planDlg').showModal();
    $('planDlg').scrollTop = 0;
  }
  function redraw() { if (planMode === 'list') renderPlans(); else renderPlan(); }
  function syncAppHint() { $('planAppHint').hidden = !(FROM_LINK && planMode === 'one'); }
  function renderPlans() {
    var live = sortPlans(livePlans()), past = store.p.filter(isPast).sort(function (a, b) {
      var x = planDays(a).pop(), y = planDays(b).pop(); return x < y ? 1 : x > y ? -1 : 0;
    });
    $('plansList').innerHTML = live.length ? live.map(function (p, k) { return planRow(p, 'pop' + (k % 4), 'data-open-plan', planMeta(p)); }).join('')
      : '<div class="empty">' + tr('Aún no tienes ningún plan. Crea uno o pulsa «＋ Mi plan» en cualquier plan de la agenda.') + '</div>';
    $('plansPast').hidden = !past.length;
    $('plansPastSum').textContent = tr('Pasados ({n})', { n: past.length });
    $('plansPastList').innerHTML = past.map(function (p) { return planRow(p, 'past', 'data-open-plan', planMeta(p)); }).join('');
  }
  function openPlans() { sharedPlan = null; showMode('list'); renderPlans(); track('plans_open'); livePullSoon(); }
  function openPlanId(id, focusName) {
    var p = byPlanId(id);
    if (!p) { openPlans(); return; }
    sharedPlan = null; setActive(p); savePlan();
    showMode('one'); renderPlan();
    if (focusName) $('planName').focus();
    track('plan_open');
    livePullSoon();
  }
  function openPlan() { if (plan && !isPast(plan) && planSize(plan)) openPlanId(plan.id); else openPlans(); }
  // Mismo plan (nombre, planes y notas): para no guardar dos veces el que te reenvían o tu propio enlace
  function samePlan(q) {
    if (q.s) return store.p.filter(function (p) { return p.s === q.s; })[0] || null;
    var sig = JSON.stringify([q.n, q.i, q.o]);
    return store.p.filter(function (p) { return JSON.stringify([p.n, p.i, p.o]) === sig; })[0] || null;
  }
  $('plansView').addEventListener('click', function (ev) { var b = ev.target.closest('[data-open-plan]'); if (b) openPlanId(b.dataset.openPlan); });
  $('plansNew').addEventListener('click', function () {
    if (!makeRoom()) return;
    var p = addPlan(cleanPlan(null));
    track('plan_new', { from: 'list' });
    openPlanId(p.id, true);
  });
  $('planBack').addEventListener('click', openPlans);

  // ---------- «Hazme un plan»: motor de planes hechos (motor.js) con los planes de la agenda
  // Eliges dónde, cuándo, con quién y a qué ritmo; el motor propone hasta 3 opciones que encajan en horario y distancia,
  // y la elegida se guarda como un plan normal de «Mis planes» (mismo formato [[id, día]]: nada nuevo en el móvil, en
  // la nube ni en los enlaces). Las duraciones son estimaciones por tipo de plan («≈»): se enseñan y no se guardan.
  var MOTOR = window.PlanikaMotor || null;
  var EXP_KEY = 'planika_hazme';  // lo último que elegiste (dónde, con quién, ritmo, gratis), solo en este navegador
  var exp = { where: '', when: '', date: '', who: 'pareja', pace: 'normal', free: false, res: null, k: 0, place: null, o: null, swap: null, save: null };
  try {
    var expSaved = JSON.parse(localStorage.getItem(EXP_KEY) || 'null');
    if (expSaved) ['where', 'who', 'pace', 'free'].forEach(function (k) { if (expSaved[k] != null) exp[k] = expSaved[k]; });
  } catch (e) { /* sin almacenamiento */ }
  var expPlacesCache = null;
  function expPlaces() {  // localidades con al menos 5 planes vigentes, con su centro
    if (!expPlacesCache) expPlacesCache = MOTOR.places(current(), { approx: approxPoint }).filter(function (p) { return p.n >= 5; });
    return expPlacesCache;
  }
  function expPlace(key) { return expPlaces().filter(function (p) { return p.key === key; })[0] || null; }
  function expWhereOptions() {
    var by = {}, out = [];
    if (state.geo) out.push('<option value="geo">📍 ' + esc(tr('Cerca de mí')) + '</option>');
    expPlaces().forEach(function (p) { (by[p.prov] = by[p.prov] || []).push(p); });
    Object.keys(by).sort(function (a, b) { return ((PROV[a] || {}).name || a).localeCompare((PROV[b] || {}).name || b, 'es'); }).forEach(function (c) {
      out.push('<optgroup label="' + esc((PROV[c] || {}).name || c) + '">' + by[c].map(function (p) {
        return '<option value="' + esc(p.key) + '">' + esc(p.city) + '</option>';
      }).join('') + '</optgroup>');
    });
    return out.join('');
  }
  // Dónde: la localidad o provincia que tienes elegida en los filtros; si no, la última vez; si no, cerca de ti
  function expDefaultWhere() {
    var list = expPlaces();
    if (state.city && state.prov && expPlace(state.prov + '|' + norm(state.city))) return state.prov + '|' + norm(state.city);
    var area = list.filter(function (p) { return state.prov ? p.prov === state.prov : state.ccaa ? (PROV[p.prov] || {}).ccaa === state.ccaa : false; });
    if (area.length && !(exp.where && area.some(function (p) { return p.key === exp.where; }))) return area[0].key;
    if (exp.where === 'geo' ? !!state.geo : !!expPlace(exp.where)) return exp.where;
    if (state.geo) return 'geo';
    return list[0] ? list[0].key : '';
  }
  function expDays() {
    var dow = fromIso(TODAY).getDay();  // 0 = domingo
    if (exp.when === 'hoy') return [TODAY];
    if (exp.when === 'manana') return [addDays(TODAY, 1)];
    if (exp.when === 'finde') return dow === 0 ? [TODAY] : dow === 6 ? [TODAY, addDays(TODAY, 1)] : [addDays(TODAY, 6 - dow), addDays(TODAY, 7 - dow)];
    return exp.date && exp.date >= TODAY ? [exp.date] : [];
  }
  function expSeg(id, v) {
    $(id).querySelectorAll('button').forEach(function (b) { var on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function expSyncForm() {
    expSeg('expWhen', exp.when); expSeg('expWho', exp.who); expSeg('expPace', exp.pace);
    $('expDate').hidden = exp.when !== 'dia'; $('expDate').min = TODAY; $('expDate').value = exp.date || '';
    $('expFree').checked = exp.free;
    expBudgetState();
  }
  function openExp() {
    if (!MOTOR) return;
    $('expWhere').innerHTML = expWhereOptions();
    $('expWhere').value = exp.where = expDefaultWhere();
    var days = selDays(), first = days[0] || state.from;
    if (days.length === 2 && fromIso(first).getDay() === 6 && days[1] === addDays(first, 1) && first === rangeOf('weekend').from) exp.when = 'finde';
    else if (first && first >= TODAY) {
      exp.date = first;
      exp.when = first === TODAY ? 'hoy' : first === addDays(TODAY, 1) ? 'manana' : 'dia';
    } else if (!exp.when || (exp.when === 'dia' && exp.date < TODAY)) {
      exp.when = NOW_MIN < 17 * 60 ? 'hoy' : 'manana';
    }
    if (state.free) exp.free = true;
    $('expOptions').open = !!(exp.free || $('expTimed').checked || $('expBudget').value);

    expSyncForm();
    $('expForm').hidden = false; $('expOut').hidden = true; exp.swap = null; exp.save = null;
    if (!$('expDlg').open) $('expDlg').showModal();
    $('expDlg').scrollTop = 0;
    track('exp_open');
  }
  ['expWhen', 'expWho', 'expPace'].forEach(function (id) {
    $(id).addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-v]'); if (!b) return;
      var key = { expWhen: 'when', expWho: 'who', expPace: 'pace' }[id];
      exp[key] = b.dataset.v; expSyncForm();
      if (id === 'expWhen' && exp.when === 'dia') { if (!exp.date) exp.date = addDays(TODAY, 1); $('expDate').value = exp.date; $('expDate').focus(); }
    });
  });
  $('expDate').addEventListener('change', function () { exp.date = this.value; });
  $('expWhere').addEventListener('change', function () { exp.where = this.value; });
  function expBudgetState() {
    $('expBudget').disabled = exp.free;
    $('expPriceHelp').hidden = exp.free || $('expBudget').value === '';
  }
  $('expBudget').addEventListener('input', expBudgetState);
  $('expFree').addEventListener('change', function () { exp.free = this.checked; expBudgetState(); });
  $('expForm').addEventListener('submit', function (ev) { ev.preventDefault(); expRun(); });
  $('expClose').addEventListener('click', function () { $('expDlg').close(); });
  $('expDlg').addEventListener('click', function (ev) { if (ev.target === $('expDlg')) $('expDlg').close(); });
  function expRun() {
    var ds = expDays();
    if (!ds.length) { toast(tr('Elige un día a partir de hoy')); return; }
    var amount = $('expBudget').value;
    var o = { timed: $('expTimed').checked, budget: exp.free || amount === '' ? null : Math.round(Number(amount) * 100),
      days: ds, who: exp.who, pace: exp.pace, free: exp.free, approx: approxPoint, now: { day: TODAY, min: nowMin() },
      // lo que sale en la web ese día (con lo que ya ha empezado hoy) y, además, las visitas permanentes (sin días fijos)
      avail: function (e, d) { return isPermanent(e) || onDay(e, d); } };
    exp.place = null;
    if (exp.where === 'geo' && state.geo) { o.center = state.geo; o.radius = Math.min(state.radius, 10); }
    else {
      var p = expPlace(exp.where); if (!p) { toast(tr('Elige dónde')); return; }
      exp.place = p; o.cityKey = p.cityKey; o.prov = p.prov; o.radius = 6;
      if (p.lat != null) o.center = { lat: p.lat, lon: p.lon };
    }
    exp.res = MOTOR.make(current(), o); exp.k = 0; exp.ds = ds; exp.o = o; exp.swap = null; exp.save = null;
    try { localStorage.setItem(EXP_KEY, JSON.stringify({ where: exp.where, who: exp.who, pace: exp.pace, free: exp.free })); } catch (e) { /* sin almacenamiento */ }
    track('exp_make', { who: exp.who, pace: exp.pace, days: ds.length, options: exp.res.options.length, few: exp.res.few ? 1 : 0 });
    renderExp();
    $('expDlg').scrollTop = 0;
  }
  function expCost(d) {
    var limit = exp.o.budget;
    if (d.cents == null) return '<p class="exp-cost unknown">' + esc(tr('Faltan precios para calcular el total.')) + '</p>';
    function euros(cents) {
      return (cents / 100).toLocaleString(LOC, {minimumFractionDigits: cents % 100 ? 2 : 0}) + ' €';
    }
    var amount = euros(d.cents);
    var text = limit == null ? tr('Entradas por persona: hasta {x}', { x: amount })
      : tr('Hasta {x} de {y} por persona', { x: amount, y: euros(limit) });
    if (d.cents === 0) text = tr('Entradas') + ' · ' + tr('Gratis');
    return '<p class="exp-cost">' + esc(text) + '<small>' + esc(tr('Según tarifas publicadas. Transporte y extras aparte.')) + '</small></p>';
  }
  function expWhereName() { return exp.place ? exp.place.city : tr('cerca de ti'); }
  function expSlot(m) { return m < 13 * 60 ? tr('Por la mañana') : m < 16 * 60 ? tr('A mediodía') : tr('Por la tarde'); }
  var EXP_WHY = { kids: ['🧒', 'Para niños'], free: ['🎟', 'Gratis'], featured: ['⭐', 'Destacado'], oneday: ['📅', 'Solo ese día'], lastdays: ['⏳', 'Últimos días'] };
  // Tiempo libre orientativo entre dos sesiones. Redondear hacia abajo a cuartos de hora.
  function expGap(prev, next) {
    if (!prev || !prev.fixed || !next.fixed || prev.warn || next.warn || next.hop.mode === 'unknown') return '';
    var minutes = Math.floor((next.start - prev.estEnd - next.hop.min) / 15) * 15;
    if (minutes < 60) return '';
    var length = Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');
    return '<strong>' + esc(tr('Tiempo libre ≈ {x}', { x: length })) + '</strong>';
  }
  function expHop(h) {
    if (!h) return '';
    if (h.mode === 'same') return '📍 ' + tr('En el mismo sitio');
    if (h.mode === 'walk') return '🚶 ' + tr('unos {n} min a pie', { n: h.min });
    if (h.mode === 'transit') return '🚌 ' + tr('a {n} km: mejor en transporte', { n: num(h.km < 10 ? Math.round(h.km * 10) / 10 : Math.round(h.km)) });
    return '❔ ' + tr('Sin dirección exacta: mira cómo llegar');
  }
  function expDaySum(d) {
    var n = d.items.length, t = n === 1 ? tr('1 plan') : tr('{n} planes', { n: n });
    // Si el día empieza con algo sin hora fija, no se da una hora de comienzo que la agenda no trae
    if (d.first != null) t = (d.items[0].fixed ? tr('De {a} a ≈{b}', { a: hhmm(d.first), b: hhmm(d.estEnd) })
      : tr('{s} y hasta ≈{b}', { s: expSlot(d.first), b: hhmm(d.estEnd) })) + ' · ' + t;
    if (d.walkKm >= 0.1) t += ' · ' + tr('{n} km a pie', { n: num(Math.round(d.walkKm * 10) / 10) });
    return t;
  }
  // Lo que se está haciendo sobre la propuesta a la vista, sin tocarla hasta confirmar:
  //   exp.swap = { d, k, list, reason, pick }: cambiar una actividad (alternativas y, al elegir una, la vista previa)
  //   exp.save = { to, pv }: guardar (crear un plan nuevo o elegir uno tuyo y, en ese caso, el resumen antes de añadir)
  function expOption() { return exp.res && exp.res.options[exp.k]; }
  function expItems(op) {  // lo que se guardaría: [[id, día], …], el formato de «Mis planes»
    var items = [];
    op.days.forEach(function (d) { d.items.forEach(function (it) { items.push([it.id, d.day]); }); });
    return items;
  }
  function expWhen(it) { return it.fixed ? hhmm(it.start) : expSlot(it.from); }
  function expItem(it, k, extra) {
    var e = it.e, c = CATS[e.category] || {}, price = e.free && it.cand.cents === 0 ? tr('Gratis') : e.price;
    var when = it.fixed ? '<span class="tm">' + esc(it.start != null ? hhmm(it.start) : '') + '<small>≈ ' + esc(hhmm(it.estEnd)) + '</small></span>'
      : '<span class="tm exp-flex">' + esc(expSlot(it.from)) + '</span>';
    var why = it.why.map(function (w) { return EXP_WHY[w] ? '<i>' + EXP_WHY[w][0] + ' ' + esc(tr(EXP_WHY[w][1])) + '</i>' : ''; }).join('');
    var warn = it.warn === 'checkday' ? tr('Está varios días en cartel: confirma que hay función ese día') : it.warn === 'checkhours' ? (it.opens != null ? tr('Sin hora fija (la agenda indica las {h}): mira su horario', { h: hhmm(it.opens) }) : tr('Sin hora fija: mira su horario antes de ir')) : '';
    return '<div class="plan-item pop' + (k % 4) + (extra.isNew ? ' exp-new' : '') + '" data-exp-item="' + esc(e.id) + '">' + when + '<div>' +
      (extra.isNew ? '<span class="exp-newtag">' + esc(tr('Nuevo')) + '</span>' : '') +
      '<b><a href="#" data-exp-ev="' + esc(e.id) + '">' + esc(c.icon || '') + ' ' + esc(title(e)) + '</a></b>' +
      '<span>' + esc([e.venue || e.city, e.venue && e.city ? e.city : '', price && price.replace(/ (?:€)/g, '\u00a0€')].filter(Boolean).join(' · ')) + '</span>' +
      (why ? '<span class="exp-why">' + why + '</span>' : '') + (warn ? '<span class="exp-warn">' + esc(warn) + '</span>' : '') +
      (extra.swap ? '<button type="button" class="linklike exp-swap" data-exp-swap="' + extra.swap + '">↻ ' + esc(tr('Cambiar actividad')) + '</button>' : '') +
      '</div></div>';
  }
  function expAltsHtml(sw, old) {
    var h = '<div class="exp-alts" role="group" aria-label="' + esc(tr('Cambiar actividad')) + '"><p class="exp-alts-h">↻ ' + esc(tr('Cambiar «{t}» por:', { t: title(old.e) })) + '</p>';
    if (!sw.list.length) {
      var crit = [expWhereName(), dayShort(sw.day), tr(EXP_WHO[exp.who] || ''), exp.free ? tr('solo gratis') : ''].filter(Boolean).join(', ');
      h += '<p class="exp-few">' + esc(sw.reason === 'stale' ? tr('Esta propuesta ya no se puede rehacer: vuelve a armar el plan.')
        : tr('No hay otra actividad que encaje en ese hueco con lo que has elegido ({c}) sin pisarse con las demás. Prueba «Otra opción» o cambia los criterios.', { c: crit })) + '</p>';
    } else {
      h += sw.list.map(function (a, j) {
        var e = a.e, c = CATS[e.category] || {}, tag = a.same === 'cat' ? tr('Mismo tipo') : a.same === 'group' ? tr('Parecido') : tr('Otro tipo');
        return '<button type="button" class="exp-alt-row" data-exp-alt="' + j + '"><span class="tm">' + esc(expWhen(a.item)) + '</span><span class="ea-t"><b>' +
          esc(c.icon || '') + ' ' + esc(title(e)) + '</b><small>' + esc([e.venue || e.city, e.free && a.item.cand.cents === 0 ? tr('Gratis') : e.price].filter(Boolean).join(' · ')) + '</small>' +
          '<i class="ea-tag">' + esc(tag) + '</i></span><span class="pr-go" aria-hidden="true">›</span></button>';
      }).join('');
    }
    return h + '<button type="button" class="btn" data-exp="swapcancel">' + esc(tr('Cancelar')) + '</button></div>';
  }
  var EXP_WHO = { familia: 'En familia', pareja: 'En pareja', amigos: 'Con amigos', solo: 'Por mi cuenta' };
  function renderExp() {
    if (exp.save) { renderExpSave(); return; }
    var r = exp.res, op = expOption(), out = [], sw = exp.swap, busy = !!sw;
    if (!busy) {
      out.push('<div class="exp-top"><button type="button" class="btn" data-exp="back">‹ ' + esc(tr('Cambiar')) + '</button>' +
        (r.options.length > 1 ? '<button type="button" class="btn" data-exp="next">' + esc(tr('Otra opción')) + ' ›</button>' : '') + '</div>' +
        (r.options.length > 1 ? '<p class="exp-n">' + esc(tr('Opción {a} de {b}', { a: exp.k + 1, b: r.options.length })) + '</p>' : ''));
    }
    if (!op) {
      out.push('<div class="empty exp-empty">' + esc(tr('No hemos encontrado planes que encajen en {x} para ese día con lo que has elegido.', { x: expWhereName() })) + '</div>');
    } else {
      if (r.few && !busy && op.days[0].items.length) out.push('<p class="exp-few">' + esc(tr('Para ese día hay poco en {x} con lo que has elegido: esto es lo que encaja.', { x: expWhereName() })) + '</p>');
      op.days.forEach(function (d, di) {
        var mine = sw && sw.d === di, alt = mine && sw.pick != null ? sw.list[sw.pick] : null, dd = alt ? alt.day : d;
        out.push('<h3 class="plan-day">' + esc(fmtDayName.format(fromIso(d.day))) + ' · ' + esc(expWhereName()) + '</h3>');
        if (!d.items.length) { out.push('<p class="exp-few">' + esc(di ? tr('Ese día no hay nada más que encaje sin repetir.') : tr('No hemos encontrado planes que encajen en {x} para ese día con lo que has elegido.', { x: expWhereName() })) + '</p>'); return; }
        if (alt) {
          out.push('<div class="exp-prev" role="status"><p><b>' + esc(tr('Vista previa del cambio')) + '</b> · ' + esc(tr('«{a}» por «{b}». Horarios, huecos y paseos ya recalculados; aún no se ha cambiado nada.', { a: title(d.items[sw.k].e), b: title(alt.e) })) + '</p>' +
            '<span class="ne-b"><button type="button" class="btn primary" data-exp="swapok">✓ ' + esc(tr('Confirmar cambio')) + '</button>' +
            '<button type="button" class="btn" data-exp="swapother">' + esc(tr('Elegir otra')) + '</button>' +
            '<button type="button" class="linklike" data-exp="swapcancel">' + esc(tr('Cancelar')) + '</button></span></div>');
        }
        out.push('<p class="ag-sum">' + esc(expDaySum(dd)) + '</p>' + expCost(dd) + '<div class="ag-day exp-day">');
        dd.items.forEach(function (it, k) {
          if (it.hop) out.push('<div class="plan-walk">' + esc(expHop(it.hop)) + expGap(dd.items[k - 1], it) + '</div>');
          out.push(expItem(it, k, { isNew: !!alt && it.id === alt.id, swap: busy ? '' : di + ':' + k }));
          if (mine && sw.pick == null && sw.k === k) out.push(expAltsHtml(sw, it));
        });
        out.push('</div>');
      });
      if (!busy) {
        out.push('<p class="exp-note">' + esc(tr('≈ Hora de fin estimada según el tipo de plan: la agenda solo trae la hora de inicio. Los paseos se calculan en línea recta desde la dirección de cada plan.')) + '</p>');
        out.push('<button type="button" class="btn primary plans-new" data-exp="save">💾 ' + esc(tr('Guardar en Mis planes')) + '</button>');
      }
    }
    if (!busy && (!op || r.few)) {
      var alts = expAlternatives();
      if (alts.length) out.push('<p class="exp-alt">' + esc(tr('Prueba en:')) + ' ' + alts.map(function (p) { return '<button type="button" class="chip" data-exp-where="' + esc(p.key) + '">' + esc(p.city) + '</button>'; }).join(' ') + '</p>');
      if (exp.o.budget != null) out.push('<p class="exp-alt"><button type="button" class="chip" data-exp="unlimited">' + esc(tr('Quitar límite de precio')) + '</button></p>');
      if (exp.o.timed) out.push('<p class="exp-alt"><button type="button" class="chip" data-exp="flexible">' + esc(tr('Incluir horarios por confirmar')) + '</button></p>');
      if (exp.free) out.push('<p class="exp-alt"><button type="button" class="chip" data-exp="paid">' + esc(tr('Incluir planes de pago')) + '</button></p>');
    }
    $('expOut').innerHTML = out.join('');
    $('expForm').hidden = true; $('expOut').hidden = false;
  }
  // Si hay poco: localidades cercanas (a menos de 30 km) con más planes
  function expAlternatives() {
    var here = exp.place || (state.geo ? { lat: state.geo.lat, lon: state.geo.lon, key: 'geo' } : null);
    if (!here || here.lat == null) return [];
    return expPlaces().filter(function (p) { return p.key !== here.key && p.lat != null && MOTOR.km(here, p) < 30; }).slice(0, 3);
  }
  // ↻ Cambiar actividad: alternativas reales con los mismos criterios (los de expRun), sin repetir nada de la propuesta
  function expSwapOpen(di, k) {
    var op = expOption(), d = op && op.days[di];
    if (!d || !d.items[k]) return;
    var used = [];
    op.days.forEach(function (x) { x.items.forEach(function (it) { used.push(it.id); }); });
    var o = Object.assign({}, exp.o, { now: { day: TODAY, min: nowMin() } });
    var r = MOTOR.alternatives(current(), o, d, k, { exclude: used, max: 5 });
    exp.swap = { d: di, k: k, day: d.day, list: r.list, reason: r.reason, pick: null };
    renderExp();
    var el = $('expOut').querySelector('.exp-alts'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    track('exp_swap_open', { n: r.list.length });
  }
  function expSwapOk() {
    var sw = exp.swap, op = expOption(), alt = sw && sw.pick != null ? sw.list[sw.pick] : null;
    if (!alt || !op) return;
    if (!MOTOR.clashFree(alt.day)) { exp.swap.pick = null; renderExp(); toast(tr('Ese cambio ya no encaja: elige otra')); return; }
    var days = op.days.slice(); days[sw.d] = alt.day;
    op.days = days;  // solo aquí cambia la propuesta
    exp.swap = null; renderExp();
    toast(tr('Actividad cambiada'));
    track('exp_swap', { same: alt.same || 'otro' });
  }
  $('expOut').addEventListener('click', function (ev) {
    var a = ev.target.closest('[data-exp-ev]');
    if (a) { ev.preventDefault(); openModal(a.dataset.expEv); return; }
    var w = ev.target.closest('[data-exp-where]');
    if (w) { exp.where = w.dataset.expWhere; $('expWhere').value = exp.where; expRun(); return; }
    var sb = ev.target.closest('[data-exp-swap]');
    if (sb) { var dk = sb.dataset.expSwap.split(':'); expSwapOpen(+dk[0], +dk[1]); return; }
    var al = ev.target.closest('[data-exp-alt]');
    if (al && exp.swap) { exp.swap.pick = +al.dataset.expAlt; renderExp(); $('expDlg').scrollTop = 0; return; }
    var to = ev.target.closest('[data-exp-to]');
    if (to && exp.save) { exp.save = { to: to.dataset.expTo }; renderExp(); $('expDlg').scrollTop = 0; return; }
    var b = ev.target.closest('[data-exp]'); if (!b) return;
    var act = b.dataset.exp;
    if (act === 'back') { exp.swap = null; exp.save = null; $('expForm').hidden = false; $('expOut').hidden = true; $('expDlg').scrollTop = 0; }
    else if (act === 'next') { exp.swap = null; exp.k = (exp.k + 1) % exp.res.options.length; renderExp(); $('expDlg').scrollTop = 0; track('exp_other'); }
    else if (act === 'paid') { exp.free = false; $('expFree').checked = false; expBudgetState(); expRun(); }
    else if (act === 'unlimited') { $('expBudget').value = ''; expBudgetState(); expRun(); }
    else if (act === 'flexible') { $('expTimed').checked = false; expRun(); }
    else if (act === 'swapok') expSwapOk();
    else if (act === 'swapother') { exp.swap.pick = null; renderExp(); }
    else if (act === 'swapcancel') { exp.swap = null; renderExp(); }  // la propuesta, tal y como estaba
    else if (act === 'save') expSaveStart();
    else if (act === 'savenew') expSaveNew();
    else if (act === 'saveback') { exp.save = { to: null }; renderExp(); }
    else if (act === 'savecancel') { exp.save = null; renderExp(); }
    else if (act === 'addok') expAddTo(exp.save && exp.save.to);
  });
  function expName(op) {
    var ds = op.days.map(function (d) { return d.day; }), where = expWhereName();
    var day = ds.length > 1 ? tr('Finde') : fmtWeekday.format(fromIso(ds[0]));
    return (day.charAt(0).toUpperCase() + day.slice(1) + ' ' + (exp.place ? tr('en {x}', { x: where }) : where)).slice(0, 60);
  }
  // 💾 Guardar: un plan nuevo, o uno de los tuyos (los vigentes que puedes cambiar, como en «¿A qué plan lo añades?»)
  function expTargets() { return sortPlans(livePlans().filter(function (p) { return canEdit(p) && (planSize(p) || p.n.trim()); })); }
  function expSaveStart() {
    if (!expOption()) return;
    exp.swap = null;
    if (!expTargets().length) { expSaveNew(); return; }  // sin planes a los que añadir: no hay nada que elegir
    exp.save = { to: null }; renderExp(); $('expDlg').scrollTop = 0;
  }
  function expPreview(p, op) {
    return MOTOR.addPreview(p.i, expItems(op), { max: PLAN_MAX.i, canGo: function (id, d) { return !!BY_ID[id] && canGo(BY_ID[id], d); } });
  }
  function expPvKey(pv) { return JSON.stringify([pv.add, pv.dup, pv.bad, pv.full]); }
  function expRowsHtml(rows, note) {
    return '<ul class="exp-sum">' + rows.map(function (x) {
      var e = BY_ID[x.id || x[0]], d = x.day || x[1];
      return '<li><b>' + esc(dayShort(d)) + '</b> · ' + esc(e ? title(e) : tr('Plan que ya no está en la agenda')) + (note ? ' <small>' + esc(note(x)) + '</small>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function renderExpSave() {
    var op = expOption(), out = [], sv = exp.save;
    if (!op) { exp.save = null; renderExp(); return; }
    if (!sv.to) {
      out.push('<h3 class="plan-day">' + esc(tr('¿Dónde lo guardas?')) + '</h3>');
      out.push('<button type="button" class="btn primary plans-new" data-exp="savenew">＋ ' + esc(tr('Crear un plan nuevo: «{p}»', { p: expName(op) })) + '</button>');
      out.push('<p class="plans-sub">' + esc(tr('O añádelo a uno de tus planes (lo que ya tiene se queda como está):')) + '</p><div class="plans-list">' +
        expTargets().map(function (p) { return planRow(p, 'exp-to', 'data-exp-to', planMeta(p)); }).join('') + '</div>');
      out.push('<button type="button" class="btn" data-exp="savecancel">‹ ' + esc(tr('Volver a la propuesta')) + '</button>');
    } else {
      var p = byPlanId(sv.to);
      if (!p || !canEdit(p)) {
        out.push('<p class="exp-few">' + esc(tr('Ese plan ya no está o no se puede cambiar.')) + '</p><button type="button" class="btn" data-exp="saveback">‹ ' + esc(tr('Elegir otro plan')) + '</button>');
      } else {
        var pv = expPreview(p, op), why = '';
        sv.pv = expPvKey(pv);
        out.push('<h3 class="plan-day">' + esc(tr('Añadir a «{p}»', { p: planTitle(p) })) + '</h3>');
        if (pv.add.length) out.push('<p class="exp-sumh">' + esc(pv.add.length === 1 ? tr('Se añadirá 1 plan:') : tr('Se añadirán {n} planes:', { n: pv.add.length })) + '</p>' + expRowsHtml(pv.add));
        if (pv.dup.length) out.push('<p class="exp-sumh">' + esc(tr('Ya estaban en el plan (no se duplican):')) + '</p>' + expRowsHtml(pv.dup, function (x) {
          return x.cur !== x.day ? tr('está el {d} y se queda ese día', { d: dayShort(x.cur) }) : tr('mismo día');
        }));
        if (pv.bad.length) out.push('<p class="exp-sumh">' + esc(tr('No se añaden porque ya no se pueden hacer ese día:')) + '</p>' + expRowsHtml(pv.bad));
        var ni = p.i.length, no = p.o.length;
        out.push('<p class="exp-keep">' + esc(tr('«{p}» conserva lo que tiene: {a} y {b}, con sus horas y notas.', { p: planTitle(p),
          a: ni === 1 ? tr('1 plan') : tr('{n} planes', { n: ni }), b: no === 1 ? tr('1 plan propio') : tr('{n} planes propios', { n: no }) })) + '</p>');
        if (planOver(p)) why = overText(p);
        else if (pv.full) why = tr('No caben: «{p}» tendría {n} planes y el máximo es {m}. No se añadiría nada: crea un plan nuevo o quita alguno.', { p: planTitle(p), n: p.i.length + pv.add.length, m: PLAN_MAX.i });
        else if (!pv.add.length) why = tr('No hay nada nuevo que añadir a «{p}».', { p: planTitle(p) });
        if (why) out.push('<p class="exp-few" role="alert">' + esc(why) + '</p>');
        out.push('<span class="ne-b exp-sumb"><button type="button" class="btn primary" data-exp="addok"' + (why ? ' disabled' : '') + '>' +
          esc(pv.add.length === 1 ? tr('Añadir 1 a «{p}»', { p: planTitle(p) }) : tr('Añadir {n} a «{p}»', { n: pv.add.length, p: planTitle(p) })) + '</button>' +
          '<button type="button" class="btn" data-exp="saveback">‹ ' + esc(tr('Elegir otro plan')) + '</button>' +
          '<button type="button" class="linklike" data-exp="savecancel">' + esc(tr('Cancelar')) + '</button></span>');
      }
    }
    $('expOut').innerHTML = out.join('');
    $('expForm').hidden = true; $('expOut').hidden = false;
  }
  function expDone(p, msg, ids) {
    ids.forEach(function (id) { syncPlanBtns(id); });
    exp.save = null;
    $('expDlg').close();
    openPlanId(p.id);
    toast(msg);
  }
  function expSaveNew() {
    var op = expOption();
    if (!op || !makeRoom()) return;
    var items = expItems(op), prev = plan;
    if (items.length > PLAN_MAX.i) { toast(tr('No caben: el plan tendría {n} planes y el máximo es {m}.', { n: items.length, m: PLAN_MAX.i })); return; }  // no se recorta nunca
    var name = expName(op), p = addPlan(cleanPlan({ n: name, i: items, o: [] }));
    setActive(p);
    if (!savePlan()) {  // no se ha podido guardar en el navegador: como si no se hubiera creado
      store.p = store.p.filter(function (q) { return q !== p; }); setActive(prev); savePlan();
      toast(tr('No se ha podido guardar en este dispositivo: no se ha creado el plan.'));
      return;
    }
    expDone(p, tr('Guardado en «{p}»', { p: name }), items.map(function (x) { return x[0]; }));
    track('exp_save', { who: exp.who, pace: exp.pace, n: items.length, option: exp.k + 1 });
  }
  // Añadir a un plan que ya existe: se vuelve a comprobar todo al confirmar (puede haber cambiado desde otro móvil) y
  // solo se AÑADEN planes de la agenda al final: lo que tenía (planes, planes propios, nombre, compartir) no se toca.
  function expAddTo(id) {
    var op = expOption(), p = byPlanId(id);
    if (!op || !p || !canEdit(p)) { exp.save = { to: null }; renderExp(); toast(tr('Ese plan ya no está o no se puede cambiar.')); return; }
    var pv = expPreview(p, op);
    if (expPvKey(pv) !== exp.save.pv) { renderExp(); toast(tr('El plan ha cambiado mientras tanto: revisa el resumen.')); return; }
    if (planOver(p) || pv.full || !pv.add.length) { renderExp(); return; }
    var before = p.i, prev = plan, ok = false;
    try {
      p.i = before.concat(pv.add);
      setActive(p);
      ok = savePlan();
    } catch (e) { ok = false; }
    if (!ok) {  // nada a medias: el plan vuelve a como estaba
      p.i = before; setActive(prev); savePlan();
      renderExp();
      toast(tr('No se ha podido guardar en este dispositivo: «{p}» se queda como estaba.', { p: planTitle(p) }));
      return;
    }
    var msg = pv.add.length === 1 ? tr('Añadido 1 plan a «{p}»', { p: planTitle(p) }) : tr('Añadidos {n} planes a «{p}»', { n: pv.add.length, p: planTitle(p) });
    if (pv.dup.length) msg += ' · ' + (pv.dup.length === 1 ? tr('1 ya estaba') : tr('{n} ya estaban', { n: pv.dup.length }));
    expDone(p, msg, pv.add.map(function (x) { return x[0]; }));
    track('exp_add', { n: pv.add.length, dup: pv.dup.length, bad: pv.bad.length });
  }
  if (MOTOR) {
    document.querySelectorAll('.sm-hazme').forEach(function (a) { a.hidden = false; });
    $('plansHazme').hidden = false;
    $('plansHazme').addEventListener('click', function () { $('planDlg').close(); openExp(); track('plans_hazme'); });
  }
  function km(a, b) {
    var R = 6371, rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // Coordenadas aproximadas: cuando una fuente no da la sala exacta, el plan lleva el centro de la ciudad, y ese
  // mismo punto lo comparten muchas salas distintas. Ahí no se calcula el paseo (saldría «en el mismo sitio»).
  var approxPts = null;
  function approxPoint(e) {
    if (!approxPts) {
      var v = {};
      EVENTS.forEach(function (x) { if (x.lat == null) return; var k = x.lat + ',' + x.lon; (v[k] = v[k] || {})[x.venue || '?'] = 1; });
      approxPts = {};
      Object.keys(v).forEach(function (k) { if (Object.keys(v[k]).length > 3) approxPts[k] = 1; });
    }
    return !!approxPts[e.lat + ',' + e.lon];
  }
  function walkable(a, b) {
    if (a.lat == null || b.lat == null) return false;
    if (a.lat === b.lat && a.lon === b.lon) return !!a.venue && a.venue === b.venue;
    return !approxPoint(a) && !approxPoint(b);
  }
  function mins(t) { return t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null; }
  function noteSpan(r) { return r.t ? r.t + (r.f ? '–' + r.f : '') : ''; }  // «14:00–16:00» o «14:00»
  // Filas del plan por día: planes y notas, por hora (lo que no tiene hora va primero, «todo el día»)
  function planRows(p) {
    var rows = [];
    p.i.forEach(function (x) { var e = BY_ID[x[0]]; rows.push({ d: x[1], t: e ? e.time : '', e: e, id: x[0] }); });
    p.o.forEach(function (x, k) { rows.push({ d: x.d, t: x.t, f: x.f || '', note: x.x, k: k }); });
    rows.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : (a.t || '') < (b.t || '') ? -1 : (a.t || '') > (b.t || '') ? 1 : 0; });
    return rows;
  }
  // ---------- agenda del plan: resumen de los días arriba y, en cada día, una línea de tiempo
  // Solo con datos reales. Los planes de la agenda traen hora de inicio pero nunca la de fin, así que su duración no se
  // supone: los huecos libres exactos salen tras un plan propio con «Hasta» y, si no, se dice cuánto falta para que
  // empiece el siguiente. Todo se calcula al pintar: el formato del plan (i, o) no cambia y nada se guarda aparte.
  function hhmm(m) { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function fmtDur(m) {
    var h = Math.floor(m / 60), n = m % 60;
    return h ? tr('{n} h', { n: h }) + (n ? ' ' + tr('{n} min', { n: n }) : '') : tr('{n} min', { n: n });
  }
  function endMin(r) {  // fin de un plan propio con «Hasta» (pasada la medianoche, +24 h); null si no se sabe
    if (r.note == null || !r.f || !r.t) return null;
    var a = mins(r.t), b = mins(r.f);
    return b <= a ? b + 1440 : b;
  }
  // Lo que va entre dos filas seguidas del mismo día: el paseo, un aviso y el hueco (o lo que falta para el siguiente).
  // run: de lo anterior en el día, el plan propio con «Hasta» que acaba más tarde ({m: minuto de fin, r: su fila}); un
  // plan propio largo sigue ocupando aunque entre medias haya otros
  function between(prev, r, run) {
    var o = { walk: '', warn: '', gap: '', free: false }, walk = null;
    if (prev.e && r.e && walkable(prev.e, r.e)) {
      var k = km(prev.e, r.e) * 1.3;
      walk = k < 0.15 ? 0 : Math.round(k / 4.8 * 60);
      o.walk = k < 0.15 ? (prev.e.venue && prev.e.venue === r.e.venue ? '📍 ' + tr('En el mismo sitio') : '🚶 ' + tr('Al lado: 1 o 2 min a pie'))
        : walk <= 40 ? '🚶 ' + tr('unos {n} min a pie', { n: Math.max(1, walk) }) : '🚌 ' + tr('a {n} km: mejor en transporte', { n: k < 10 ? k.toFixed(1) : Math.round(k) });
    }
    var a = mins(prev.t), b = mins(r.t), end = run ? run.m : null;
    // Avisos: un plan propio anterior aún no ha acabado; o dos planes de la agenda con menos de hora y media entre
    // uno y otro, y si a pie no da tiempo ni a llegar, se dice
    if (end != null && b != null && b < end) {
      o.warn = run.r === prev ? tr('Empieza antes de que acabe el anterior ({h})', { h: prev.f }) : tr('Empieza antes de que acabe «{p}» ({h})', { p: run.r.note, h: run.r.f });
    }
    else if (prev.e && r.e && a != null && b != null && b - a < 90) {
      o.warn = b - a <= 0 ? tr('Empieza a la vez que el anterior')
        : walk != null && walk <= 40 && walk >= b - a ? tr('No da tiempo a llegar a pie: {n} min entre uno y otro y unos {w} min andando', { n: b - a, w: walk })
        : tr('Empieza solo {n} min después del anterior', { n: b - a });
    }
    if (!o.warn && b != null) {
      if (endMin(prev) != null) { if (b > end) { o.gap = '☕ ' + tr('{d} libres', { d: fmtDur(b - end) }); o.free = true; } }
      else if (a != null && b > a) o.gap = '⏳ ' + tr('{d} hasta el siguiente', { d: fmtDur(b - a) });
    }
    return o;
  }
  // Resumen de un día: cuántos, de qué hora a qué hora (solo lo que se sabe) y las marcas de la barra de 24 h
  function daySum(rows) {
    var s = { n: rows.length, own: 0, first: null, last: null, end: null, open: 0, untimed: 0, marks: [] };
    rows.forEach(function (r) {
      if (r.note != null) s.own += 1;
      var a = mins(r.t), b = endMin(r);
      if (a == null) { s.untimed += 1; return; }
      if (b == null) s.open += 1;  // con hora de inicio pero sin fin conocido: puede alargar el día
      if (s.first == null || a < s.first) s.first = a;
      if (s.last == null || a > s.last) s.last = a;
      if (b != null && (s.end == null || b > s.end)) s.end = b;
      s.marks.push({ a: a, b: b, own: r.note != null });
    });
    return s;
  }
  function dayCount(s) {
    return (s.n === 1 ? tr('1 plan') : tr('{n} planes', { n: s.n })) +
      (s.own ? ' (' + (s.own === 1 ? tr('1 propio') : tr('{n} propios', { n: s.own })) + ')' : '');
  }
  // La hora a la que acaba el día solo se da si se sabe cuándo acaba todo lo que tiene hora. Un plan de la agenda (nunca
  // trae hora de fin) o un plan propio sin «Hasta» pueden alargarlo, también si empiezan antes de que acabe un plan
  // propio: entonces, como mucho, «al menos hasta» la última hora de fin conocida. Lo que no tiene hora se cuenta aparte.
  function daySpan(s) {
    if (s.first == null) return tr('Sin hora: todo el día');
    var a = hhmm(s.first), t = !s.open ? tr('De {a} a {b}', { a: a, b: hhmm(s.end) }) + ' (' + fmtDur(s.end - s.first) + ')'
      : s.end != null && s.end > s.last ? tr('Desde las {a}; al menos hasta las {b}', { a: a, b: hhmm(s.end) })
      : s.first === s.last ? tr('A las {a}', { a: a })
      : tr('Desde las {a}; el último empieza a las {b}', { a: a, b: hhmm(s.last) });
    return s.untimed ? t + ' · ' + (s.untimed === 1 ? tr('1 sin hora') : tr('{n} sin hora', { n: s.untimed })) : t;
  }
  function dayBar(s) {  // barra de 24 h: una marca donde empieza cada cosa y un tramo si se sabe cuándo acaba
    return '<span class="ag-bar" aria-hidden="true">' + s.marks.map(function (m) {
      var l = 'left:' + (m.a / 14.4).toFixed(1) + '%';
      return '<i class="' + (m.own ? 'own' : 'ev') + (m.b != null ? ' seg" style="' + l + ';width:' + ((Math.min(m.b, 1440) - m.a) / 14.4).toFixed(1) + '%"' : '" style="' + l + '"') + '></i>';
    }).join('') + '</span>';
  }
  function dayShort(d) { return fmtD(d).replace(',', ''); }
  // Resumen de los días (con 2 o más): cada día con cuántos planes, la barra y si hay avisos; los días sin nada, «libre»
  // (3 o más seguidos, en una sola ficha). Tocar un día lleva a él; tocar un día libre, a apuntar algo ese día.
  function weekStrip(days, ro) {
    if (days.length < 2) return '';
    var by = {}, out = [], free = [], d = days[0].d, last = days[days.length - 1].d;
    days.forEach(function (x) { by[x.d] = x; });
    function flush() {
      if (free.length > 2) out.push('<span class="ag-chip free"><span class="ag-cd">' + esc(dayShort(free[0])) + ' – ' + esc(dayShort(free[free.length - 1])) + '</span><span class="ag-cn">' + esc(tr('{n} días libres', { n: free.length })) + '</span></span>');
      else free.forEach(function (f) { out.push('<button type="button" class="ag-chip free" data-ag-free="' + f + '"' + (ro ? ' disabled' : '') + '><span class="ag-cd">' + esc(dayShort(f)) + '</span><span class="ag-cn">' + esc(tr('Libre')) + '</span></button>'); });
      free = [];
    }
    for (; d <= last; d = addDays(d, 1)) {
      if (!by[d]) { free.push(d); continue; }
      flush();
      var x = by[d];
      out.push('<button type="button" class="ag-chip" data-ag-go="' + d + '"><span class="ag-cd">' + esc(dayShort(d)) +
        (x.warn ? ' <i class="ag-w" role="img" aria-label="' + esc(tr('Hay avisos')) + '">⚠</i>' : '') + '</span>' +
        '<span class="ag-cn">' + esc(x.s.n === 1 ? tr('1 plan') : tr('{n} planes', { n: x.s.n })) + '</span>' + dayBar(x.s) + '</button>');
    }
    flush();
    return '<nav class="ag-week" aria-label="' + esc(tr('Días del plan')) + '">' + out.join('') + '</nav>';
  }
  // Cambiar de día un plan de la agenda que tiene más de una fecha: solo a días en que de verdad hay
  function canGo(e, d) { return d >= TODAY && (isPermanent(e) ? d <= e.end : onDay(e, d)); }
  function moreDays(e, cur) {
    if (e.sessions) return e.sessions.some(function (d) { return d !== cur && canGo(e, d); });
    var from = e.start > TODAY ? e.start : TODAY;
    return e.end > from || (from !== cur && canGo(e, from));
  }
  function moveForm(e, cur) {
    var ses = e.sessions ? e.sessions.filter(function (d) { return d === cur || canGo(e, d); }) : null, from = e.start > TODAY ? e.start : TODAY;
    return '<form class="ag-move" data-ag-move-form="' + esc(e.id) + '" data-draft="move:' + esc(e.id) + '"><label><span>' + tr('Cambiar a otro día') + '</span>' +
      (ses ? '<select class="ag-to">' + ses.map(function (d) { return '<option value="' + d + '"' + (d === cur ? ' selected' : '') + '>' + esc(dayShort(d)) + '</option>'; }).join('') + '</select>'
        : '<input type="date" class="ag-to" value="' + cur + '" min="' + from + '" max="' + e.end + '" required>') + '</label>' +
      (ses ? '' : '<small>' + esc(tr('Del {a} al {b}', { a: dayShort(from), b: dayShort(e.end) })) + '</small>') +
      '<span class="ne-b"><button type="submit" class="btn primary">' + tr('Cambiar') + '</button>' +
      '<button type="button" class="linklike" data-ag-move-cancel>' + tr('Cancelar') + '</button></span></form>';
  }
  // Duplicar un día: copia tus planes propios a otra fecha (los de la agenda van una vez por plan, no se repiten)
  function dupForm(x) {
    return '<form class="ag-dup" data-ag-dup-form="' + x.d + '" data-draft="dup:' + x.d + '"><label><span>' + esc(x.s.own === 1 ? tr('Copiar tu plan propio de este día al') : tr('Copiar tus {n} planes propios de este día al', { n: x.s.own })) + '</span>' +
      '<input type="date" class="ag-to" value="' + addDays(x.d, 1) + '" required></label>' +
      (x.s.n > x.s.own ? '<small>' + tr('Los planes de la agenda no se copian: cada uno va una vez en cada plan.') + '</small>' : '') +
      '<span class="ne-b"><button type="submit" class="btn primary">' + tr('Copiar') + '</button>' +
      '<button type="button" class="linklike" data-ag-dup-cancel>' + tr('Cancelar') + '</button></span></form>';
  }
  // Lo que estás escribiendo en un formulario abierto de la lista (editar un plan propio, cambiar de día, duplicar un
  // día) se conserva aunque la lista se vuelva a pintar: al tocar otro botón o al llegar un cambio de la nube o de otro móvil
  function listDrafts() {
    var d = {};
    $('planList').querySelectorAll('form[data-draft]').forEach(function (f) {
      d[f.dataset.draft] = [].map.call(f.querySelectorAll('input, select'), function (i) { return i.value; });
    });
    return d;
  }
  function restoreDrafts(d) {
    $('planList').querySelectorAll('form[data-draft]').forEach(function (f) {
      var v = d[f.dataset.draft];
      if (v) f.querySelectorAll('input, select').forEach(function (i, k) { if (v[k] != null) i.value = v[k]; });
    });
  }
  function renderPlan() {
    var drafts = listDrafts(), p = sharedPlan || plan, shared = !!sharedPlan, ro = shared || !canEdit(p);  // ro: solo lectura
    var rows = planRows(p), h = '', pop = 0;  // pop: los mismos 4 colores que las tarjetas, en orden
    // Si llegan cambios de la nube mientras editas un plan propio, los objetos del plan son nuevos: se sigue editando el
    // mismo (por su id) en vez de cerrar el formulario y perder lo escrito
    if (noteEdit && !shared && p.o.indexOf(noteEdit) < 0) noteEdit = (noteEdit.id && p.o.filter(function (o) { return o.id === noteEdit.id; })[0]) || null;
    $('planName').value = p.n; $('planName').readOnly = ro;
    $('planShared').hidden = !shared;
    $('planLive').hidden = !p.s;
    $('planOver').hidden = !planOver(p);
    if (planOver(p)) $('planOver').textContent = '⚠️ ' + overText(p);
    $('planLive').textContent = shared ? (p.lk ? '🔒 ' + tr('Es un plan en vivo de solo lectura: guárdalo y verás los cambios de quien lo creó.')
        : '👥 ' + tr('Es un plan en vivo: guárdalo y verás los cambios que hagan los demás.'))
      : p.lk && p.k ? '🔒 ' + tr('Solo tú puedes cambiarlo: los demás lo ven y les llegan tus cambios.')
      : p.lk ? '🔒 ' + tr('Solo lectura: quien lo creó no permite cambios. Pulsa «Hacer mi copia» para tener tu versión.')
      : '👥 ' + tr('Plan compartido: quien tenga el enlace lo ve y lo edita, y los cambios les llegan a todos.');
    // Interruptor de bloqueo: para quien lo creó (o, en planes compartidos antes de esto, para el primero que lo use)
    $('planLockWrap').hidden = shared || (p.s && !p.k && p.ow);  // tuyo (o sin compartir); no en los de otros
    $('planLock').checked = !!p.lk;
    $('planAdd').hidden = ro;
    $('planDup').textContent = tr(ro && !shared ? 'Hacer mi copia' : 'Duplicar');
    $('planHist').hidden = shared || !SYNC || !SYNC.status().signed || !SYNC.synced(p.id);
    if (!rows.length) {
      h = '<div class="empty">' + tr('Tu plan está vacío. Pulsa «＋ Mi plan» en cualquier plan de la lista o de su ficha, o apunta abajo un plan propio (comer, quedar…). Todo sale aquí, ordenado por hora.') + '</div>';
    }
    // Agenda por días: cada día con su resumen y una línea de tiempo con lo que va entre una cosa y la siguiente
    var days = [], byDay = {};
    rows.forEach(function (r) { if (!byDay[r.d]) { byDay[r.d] = { d: r.d, rows: [] }; days.push(byDay[r.d]); } byDay[r.d].rows.push(r); });
    days.forEach(function (x) {
      x.s = daySum(x.rows); x.warn = 0;
      var run = null;
      x.btw = x.rows.map(function (r, k) {
        var b = k ? between(x.rows[k - 1], r, run) : null, e = endMin(r);
        if (b && b.warn) x.warn += 1;
        if (e != null && (!run || e > run.m)) run = { m: e, r: r };
        return b;
      });
    });
    h += weekStrip(days, ro);
    // Solo cuando hace falta: si en algún día sale «… hasta el siguiente» (no se sabe cuándo acaba el anterior)
    if (days.some(function (x) { return x.btw.some(function (b) { return b && b.gap && !b.free; }); })) h += '<p class="ag-info">ℹ️ ' + tr('Los planes de la agenda solo traen la hora de inicio: no sabemos cuánto duran. Los huecos libres exactos salen tras tus planes propios con «Hasta».') + '</p>';
    days.forEach(function (x) {
      h += '<div class="ag-head" id="ag-' + x.d + '"><h3 class="plan-day">' + esc(cap(fmtDayName.format(fromIso(x.d)))) + '</h3>' +
        '<p class="ag-sum">' + esc(dayCount(x.s)) + ' · ' + esc(daySpan(x.s)) + '</p>' +
        (ro || !x.s.own ? '' : '<button type="button" class="linklike ag-dupb" data-ag-dup="' + x.d + '" aria-expanded="' + (dayDup === x.d) + '">⧉ ' + tr('Duplicar día') + '</button>') + '</div>';
      if (!ro && dayDup === x.d) h += dupForm(x);
      h += '<div class="ag-day">';
      x.rows.forEach(function (r, k) {
        var b = x.btw[k];
        if (b && (b.gap || b.walk)) h += '<div class="plan-walk ag-gap' + (b.free ? ' free' : '') + '">' + [b.gap, b.walk].filter(Boolean).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</div>';
        if (b && b.warn) h += '<div class="plan-warn">⚠ ' + esc(b.warn) + '</div>';
        if (r.note != null && !ro && noteEdit && p.o[r.k] === noteEdit) {
          // Editando: día, hora y nombre en su sitio; «Guardar» lo recoloca por hora
          h += '<form class="plan-item note editing" data-note-form="' + r.k + '" data-draft="note:' + esc(noteEdit.id || r.k) + '">' +
            '<input type="date" class="ne-d" value="' + r.d + '" required aria-label="' + tr('Día') + '">' +
            '<span class="pn-times"><label class="ne-tl"><span>' + tr('Desde') + '</span><input type="time" class="ne-t" value="' + (r.t || '') + '" aria-label="' + tr('Hora') + '"></label>' +
            '<label class="ne-tl"><span>' + tr('Hasta') + '</span><input type="time" class="ne-f" value="' + (r.f || '') + '" aria-label="' + tr('Hora de fin') + '"></label></span>' +
            '<input type="text" class="ne-x" maxlength="80" value="' + esc(r.note) + '" required aria-label="' + tr('Plan propio') + '">' +
            '<span class="ne-b"><button type="submit" class="btn primary">' + tr('Guardar') + '</button>' +
            '<button type="button" class="linklike" data-note-cancel>' + tr('Cancelar') + '</button></span></form>';
        } else if (r.note != null) {
          var dur = endMin(r) != null ? ' · ' + fmtDur(endMin(r) - mins(r.t)) : '';  // duración: solo si tiene «Hasta»
          h += '<div class="plan-item note"><span class="tm">' + (r.t ? r.t + (r.f ? '<small>– ' + r.f + '</small>' : '') : '—') + '</span>' +
            (ro ? '<div><b>' + esc(r.note) + '</b><span>📌 ' + tr('Plan propio') + dur + '</span></div>'
              : '<div class="ne-open" data-plan-edit="' + r.k + '"><b>' + esc(r.note) + '</b><span>📌 ' + tr('Plan propio') + dur + '</span></div>' +
                '<button type="button" class="plan-ed" data-plan-edit="' + r.k + '" aria-label="' + tr('Editar plan propio') + '">✎</button>' +
                '<button type="button" class="plan-x" data-plan-note="' + r.k + '" aria-label="' + tr('Quitar plan propio') + '">✕</button>') + '</div>';
        } else if (!r.e) {
          h += '<div class="plan-item gone"><span class="tm">—</span><div><b>' + tr('Este plan ya no está en la agenda') + '</b><span>' + tr('Puede que se haya cancelado o que ya haya pasado') + '</span></div>' +
            (ro ? '' : '<button type="button" class="plan-x" data-plan-del="' + r.id + '" aria-label="' + tr('Quitar') + '">✕</button>') + '</div>';
        } else {
          var e = r.e, where = [e.venue, e.city].filter(Boolean).join(' · ');
          var price = e.free ? tr('Gratis') : e.price, mv = !ro && moreDays(e, r.d);
          h += '<div class="plan-item pop' + (pop++ % 4) + '"><span class="tm">' + (r.t || tr('Todo el día')) + '</span><div><a href="' + esc(evFile(e)) + '"><b>' + esc(title(e)) + '</b></a>' +
            '<span>' + esc([where, price].filter(Boolean).join(' · ')) + '</span>' +
            (mv ? '<button type="button" class="linklike ag-mvb" data-ag-move="' + esc(e.id) + '" aria-expanded="' + (dayEdit === e.id) + '">' + tr('Cambiar de día') + '</button>' : '') + '</div>' +
            (ro ? '' : '<button type="button" class="plan-x" data-plan-del="' + e.id + '" aria-label="' + tr('Quitar del plan') + '">✕</button>') + '</div>';
          if (mv && dayEdit === e.id) h += moveForm(e, r.d);
        }
      });
      h += '</div>';
    });
    $('planList').innerHTML = h;
    restoreDrafts(drafts);
    $('planNoteForm').hidden = ro;
    $('planActions').hidden = shared;
    // Día del plan propio: los días del plan y «Otro día…» (calendario); con el plan vacío, directamente el calendario
    var days = ro ? [] : planDays(), sel = $('planNoteDay'), want = sel.dataset.pref || sel.value;
    sel.dataset.pref = '';
    sel.innerHTML = days.map(function (d) { return '<option value="' + d + '">' + esc(fmtD(d).replace(',', '')) + '</option>'; }).join('') +
      '<option value="">' + esc(tr('Otro día…')) + '</option>';
    sel.value = days.indexOf(want) >= 0 || (want === '' && sel.dataset.other) ? want : (days[0] || '');
    sel.hidden = !days.length;
    noteDayUI();
    if (noteEdit) { var f = $('planList').querySelector('.ne-x'); if (f && document.activeElement !== f) f.focus(); }
  }
  function noteDayUI() {
    var sel = $('planNoteDay'), dt = $('planNoteDate'), other = !sel.value;
    sel.dataset.other = other ? '1' : '';
    dt.hidden = !other;
    if (other && !dt.value) dt.value = planDays()[0] || TODAY;
  }
  function planURL(p) {
    var json = JSON.stringify({ n: p.n, i: p.i, o: p.o });
    var b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return location.href.split('?')[0].split('#')[0] + '?miplan=' + b64;
  }
  function planText(p) {
    var lines = ['🗓 ' + (p.n || tr('Mi plan')) + ' (Planika)'], last = '';
    planRows(p).forEach(function (r) {
      if (r.d !== last) { lines.push('', cap(fmtDayName.format(fromIso(r.d)))); last = r.d; }
      var what = r.note != null ? r.note : r.e ? title(r.e) + (r.e.venue || r.e.city ? ' (' + (r.e.venue || r.e.city) + ')' : '') : tr('Plan que ya no está');
      lines.push('· ' + ((r.note != null ? noteSpan(r) : r.t) || tr('Todo el día')) + ' ' + what);
    });
    return lines.join('\n');
  }
  function liveEnsure(p) {
    if (!p.s) { p.s = liveId(); p.k = liveId(); p.ow = true; if (p.lk) p.lq = true; p.v = 0; p.h = ''; persist(); track('plan_live_new'); if ($('planDlg').open && !sharedPlan) renderPlan(); }
    livePush();  // se crea en el servidor mientras eliges con quién compartirlo
    return liveURL(p);
  }
  function sharePlan() {
    if (overBlock(plan)) return;
    var url = liveEnsure(plan), text = planText(plan);
    track('plan_share');
    if (navigator.share) { navigator.share({ title: plan.n || tr('Mi plan'), text: text, url: url }).catch(function () {}); return; }
    window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n\n' + tr('Ábrelo en Planika:') + ' ' + url), '_blank', 'noopener');
  }
  // Planes propios como citas del calendario: a su hora (1 h) o de todo el día
  function noteTimes(r) {
    var d = r.d.replace(/-/g, '');
    if (!r.t) return { allDay: true, start: d, end: addDays(r.d, 1).replace(/-/g, '') };
    var end = r.f || pad((+r.t.slice(0, 2) + 1) % 24) + r.t.slice(2), endDay = r.d;  // sin hora de fin: una hora
    if (mins(end) <= mins(r.t)) endDay = addDays(r.d, 1);  // acaba pasada la medianoche
    return { allDay: false, start: d + 'T' + r.t.replace(':', '') + '00', end: endDay.replace(/-/g, '') + 'T' + end.replace(':', '') + '00' };
  }
  function planEvent(r) { return Object.assign({}, r.e, { start: r.d, end: r.d, sessions: null, subtype: '' }); }  // el día elegido en el plan
  function noteDetails() { return tr('Plan propio') + (plan.n ? ' · «' + plan.n + '»' : '') + ' · Planika'; }
  function calRows() { return planRows(plan).filter(function (r) { return r.e || r.note != null; }); }
  // Todo el plan (planes de la agenda y notas) en un .ics: iPhone, Apple Calendar y Outlook lo añaden de una vez
  function planIcs() {
    var rows = calRows();
    if (!rows.length) { toast(tr('Añade algo a tu plan primero')); return; }
    var f = function (x) { return String(x).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, function (c) { return '\\' + c; }); };
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    var all = rows.map(function (r) {
      if (r.e) { var t = icsText(planEvent(r)); return t.slice(t.indexOf('BEGIN:VEVENT'), t.indexOf('END:VCALENDAR')); }
      var nt = noteTimes(r);
      return ['BEGIN:VEVENT', 'UID:nota-' + r.d + '-' + (r.t || '').replace(':', '') + '-' + slug(r.note).slice(0, 30) + '@planikaapp.com', 'DTSTAMP:' + stamp,
        nt.allDay ? 'DTSTART;VALUE=DATE:' + nt.start : 'DTSTART;TZID=Europe/Madrid:' + nt.start,
        nt.allDay ? 'DTEND;VALUE=DATE:' + nt.end : 'DTEND;TZID=Europe/Madrid:' + nt.end,
        'SUMMARY:' + f(r.note), 'DESCRIPTION:' + f(noteDetails())].concat(icsAlarm(nt.allDay, f(r.note)), ['END:VEVENT', '']).join('\r\n');
    }).join('');
    var txt = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Planika//planikaapp.com//ES\r\nCALSCALE:GREGORIAN\r\n' + all + 'END:VCALENDAR';
    var blob = new Blob([txt], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = ((plan.n || 'mi plan').replace(/[^\w\dáéíóúñü ]+/gi, '').trim() || 'mi_plan').replace(/\s+/g, '_') + '.ics';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    track('plan_ics', { n: rows.length });
  }
  // «A mi calendario»: todo el plan de una vez (.ics) o, para Google Calendar, que no deja añadir varios a la vez,
  // un botón por plan y por nota
  function gcalNote(r) {
    var nt = noteTimes(r), enc = encodeURIComponent;
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc(r.note) + '&dates=' + nt.start + '/' + nt.end +
      '&details=' + enc(noteDetails()) + '&ctz=Europe/Madrid';
  }
  function renderPlanCal() {
    var rows = calRows(), box = $('planCal');
    if (!rows.length) { box.hidden = true; toast(tr('Añade algo a tu plan primero')); return; }
    need(rows.filter(function (r) { return r.e; }).map(function (r) { return r.e; }));
    var last = '', mobile = DEVICE !== 'desktop';
    // En el móvil, primero todo el plan de una vez (.ics); en el ordenador, primero Google Calendar
    var ics = '<div class="plan-cal-sec"><p class="plan-cal-h">📱 ' + tr('Todo el plan de una vez: iPhone, Android, Apple Calendar y Outlook') + '</p>' +
      '<button type="button" class="btn' + (mobile ? ' primary' : '') + '" data-plan-ics="1">📅 ' + tr('Descargar el plan (.ics)') + '</button>' +
      (DEVICE === 'android' ? '<p class="plan-cal-note">👉 ' + tr('En Android: abre el archivo descargado y elige Google Calendar') + '</p>' : '') +
      '<p class="plan-cal-note">🔔 ' + tr('Con aviso 2 horas antes de cada plan') + '</p></div>';
    var gcal = '<div class="plan-cal-sec"><p class="plan-cal-h">' + (mobile ? tr('O con Google Calendar, un toque por plan') : tr('Con Google Calendar, un toque por plan')) + '</p><div class="plan-gcal">' +
      rows.map(function (r) {
        var head = r.d !== last ? '<p class="plan-gcal-day">' + esc(cap(fmtDayName.format(fromIso(r.d)))) + '</p>' : '';
        last = r.d;
        var url = r.e ? links(planEvent(r)).google : gcalNote(r);
        var what = r.e ? title(r.e) : r.note;
        var when = r.e ? r.t : noteSpan(r);
        return head + '<a class="btn" href="' + esc(url) + '" target="_blank" rel="noopener" data-gcal="1">＋ ' + (when ? when + ' · ' : '') + esc(what) + '</a>';
      }).join('') + '</div></div>';
    box.innerHTML = mobile ? ics + gcal : gcal + ics;
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  $('planCal').addEventListener('click', function (ev) {
    if (ev.target.closest('[data-plan-ics]')) { planIcs(); track('plan_ics_' + DEVICE); return; }
    if (ev.target.closest('[data-gcal]')) track('plan_gcal');
  });
  // ---------- planes compartidos en vivo
  // Al compartir un plan se guarda en el servidor (Supabase, en la UE) con un id secreto que va en el enlace
  // (?plan=…): quien lo tenga lo ve y, si lo guarda, lo edita; los cambios les llegan a todos (se traen al abrir
  // Planika o volver a ella, al abrir Mis planes y cada 20 s con la ventana del plan abierta). Sin cuentas. Si dos
  // personas lo cambian a la vez, se queda el último cambio. Se borran 6 meses después del último cambio.
  var LIVE_API = 'https://rqjrrdtdscvcimwzrwxj.supabase.co/rest/v1/rpc/';
  var LIVE_KEY = 'sb_publishable_1gASlwY1wubC872dD5SJMw_4txaahRF';  // clave pública: solo llama a las funciones de planes compartidos
  var liveT = null, liveBusy = false, livePoll = null, lastPull = 0;
  function liveCall(fn, body) {
    return fetch(LIVE_API + fn, { method: 'POST', headers: { apikey: LIVE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) { var e = new Error('live ' + r.status); e.status = r.status; throw e; } return r.json(); });
  }
  function liveBody(p) { return { n: p.n, i: p.i, o: p.o }; }
  // Huella de lo compartido. Sin el id de los planes propios: ese id lo añaden las cuentas (sync.js) y, si contara,
  // todos los planes compartidos que ya existían parecerían cambiados y se volverían a subir (o, si están
  // bloqueados, saldría «no se han guardado tus cambios» sin haber tocado nada).
  function liveHash(p) {
    var b = liveBody(p);
    b.o = (b.o || []).map(function (x) { var y = {}; Object.keys(x).forEach(function (k) { if (k !== 'id') y[k] = x[k]; }); return y; });
    var s = JSON.stringify(b), h = 5381;
    for (var k = 0; k < s.length; k++) h = (h * 33 + s.charCodeAt(k)) | 0;
    return (h >>> 0).toString(36);
  }
  function liveId() {
    var b = new Uint8Array(16), s = '';
    crypto.getRandomValues(b);
    for (var k = 0; k < b.length; k++) s += String.fromCharCode(b[k]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function liveURL(p) { return location.href.split('?')[0].split('#')[0] + '?plan=' + p.s; }
  function liveDirty(p) { return !!p.s && (!p.v || p.h !== liveHash(p)); }
  function liveSoon() { clearTimeout(liveT); if (store.p.some(liveDirty)) liveT = setTimeout(livePush, 1200); }
  function livePush() {
    var todo = store.p.filter(function (p) { return (liveDirty(p) || (p.s && p.lq)) && !planOver(p); });
    if (!todo.length) return Promise.resolve();
    if (liveBusy) { liveSoon(); return Promise.resolve(); }
    liveBusy = true;
    return Promise.all(todo.map(function (p) {
      var h = liveHash(p), body = liveBody(p);
      if (!liveDirty(p)) return liveLockPending(p);
      var req = p.v ? liveCall('shared_plan_save', { p_id: p.s, p_plan: body, p_key: p.k || null })
        : liveCall('shared_plan_create', { p_id: p.s, p_plan: body, p_owner: p.k || null });
      return req.then(function (rows) {
        if (!rows.length) { p.v = 0; return; }  // ya no estaba en el servidor (6 meses sin cambios): se vuelve a crear con el mismo enlace
        p.v = rows[0].plan_version; p.h = h;
      }, function (e) {
        if (!p.v && e.status === 409) p.v = 1;  // ya se había creado (se perdió la respuesta): la próxima vez se guarda
        if (e.status === 423) {  // lo han bloqueado: tus cambios no se guardan y se trae lo que hay en el servidor
          p.lk = true; p.st = true; p.h = liveHash(p);  // el aviso sale al traer la versión buena (livePull)
          setTimeout(livePull, 300);
        }
      }).then(function () { return liveLockPending(p); });
    })).then(function () { liveBusy = false; persist(); if (store.p.some(function (p) { return liveDirty(p) && p.v && !planOver(p); })) liveSoon(); });
  }
  // Bloqueo elegido antes de compartir: se manda en cuanto el plan existe en el servidor (y se reintenta si falla)
  function liveLockPending(p) {
    if (!p.lq || !p.v || !p.k) return Promise.resolve();
    return liveCall('shared_plan_lock', { p_id: p.s, p_key: p.k, p_locked: !!p.lk }).then(function (rows) {
      delete p.lq;
      if (rows[0] && !liveDirty(p)) { p.v = rows[0].plan_version; p.h = liveHash(p); }
    }, function () { /* sin conexión: se intentará más tarde */ });
  }
  function livePull() {
    var mine = store.p.filter(function (p) { return p.s && p.v; }).slice(0, 20);
    if (!mine.length || document.hidden) return Promise.resolve();
    lastPull = Date.now();
    return livePush().then(function () {
      return liveCall('shared_plan_get', { p_ids: mine.map(function (p) { return p.s; }) });
    }).then(function (rows) {
      var changed = [], locks = [], rejected = [];
      rows.forEach(function (r) {
        var p = store.p.filter(function (x) { return x.s === r.plan_id; })[0];
        if (!p) return;
        if (r.plan_locked != null && !!p.lk !== !!r.plan_locked) { p.lk = !!r.plan_locked; if (!p.k) locks.push(p); }
        if (r.plan_owned != null) p.ow = !!r.plan_owned;
        if (!p.st && (liveDirty(p) || r.plan_version <= p.v)) return;  // con cambios tuyos sin subir, se queda lo tuyo
        var q = cleanPlan(r.plan), ids = p.i.map(function (x) { return x[0]; });
        if (p.st) rejected.push(p);
        p.n = q.n; p.i = q.i; p.o = q.o; p.v = r.plan_version; p.h = liveHash(p); delete p.st;
        ids.concat(p.i.map(function (x) { return x[0]; })).forEach(syncPlanBtns);
        changed.push(p);
      });
      if (!changed.length && !locks.length) return;
      savePlan();
      if ($('planDlg').open && !sharedPlan) redraw();
      if (rejected.length) toast(tr('«{p}» es de solo lectura: no se han guardado tus cambios', { p: planTitle(rejected[0]) }));
      else if (locks.length) toast(tr(locks[0].lk ? '🔒 «{p}» ahora es de solo lectura' : '«{p}» se puede volver a editar', { p: planTitle(locks[0]) }));
      else toast(tr('«{p}» se ha actualizado', { p: planTitle(changed[0]) }));
    }).catch(function () { /* sin conexión: se intentará más tarde */ });
  }
  function livePullSoon() { if (Date.now() - lastPull > 5000) livePull(); }
  function openLivePlan(s) {
    var mine = store.p.filter(function (p) { return p.s === s; })[0];
    if (mine) { openPlanId(mine.id); livePull(); return true; }
    liveCall('shared_plan_get', { p_ids: [s] }).then(function (rows) {
      if (!rows.length) { toast(tr('Ese plan compartido ya no existe')); return; }
      var q = cleanPlan(rows[0].plan);
      q.s = s; q.v = rows[0].plan_version; q.h = liveHash(q);
      if (rows[0].plan_locked) q.lk = true;
      if (rows[0].plan_owned) q.ow = true;
      sharedPlan = q; showMode('one'); renderPlan();
      track('plan_live_open');
    }).catch(function () { toast(tr('No se ha podido cargar el plan compartido. Prueba en un rato.')); });
    return true;
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) livePush(); else livePullSoon(); });
  window.addEventListener('online', function () { livePush().then(livePull); });

  // ?miplan=… (plan compartido: se enseña y se puede guardar como uno más) y ?add=<id> (botón «＋ Mi plan» de las fichas)
  function openSharedPlan(b64) {
    try {
      var b = b64.replace(/-/g, '+').replace(/_/g, '/');
      var raw = JSON.parse(decodeURIComponent(escape(atob(b))));
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (raw.i && !Array.isArray(raw.i)) || (raw.o && !Array.isArray(raw.o))) throw new Error('plan');
      if ((raw.i || []).length > PLAN_SANE || (raw.o || []).length > PLAN_SANE) throw new Error('plan');
      var q = cleanPlan(raw), mine = samePlan(q);
      if (mine) openPlanId(mine.id);
      else { sharedPlan = q; showMode('one'); renderPlan(); }
      track('plan_shared_open');
      return true;
    } catch (e) { toast(tr('Ese enlace de plan no se puede leer')); return false; }
  }
  // Enlace de Planika que te mandan (WhatsApp…): plan compartido (?miplan=), ficha de un plan (/e/…-<id>.html) o
  // «＋ Mi plan» (?add=). La app de la pantalla de inicio del iPhone no comparte datos con Safari, y los enlaces se
  // abren en Safari: por eso se pueden pegar en «Mis planes». En Android llegan también con «Compartir» (share_target).
  function sharedLink(text) {
    var urls = String(text || '').match(/https?:\/\/[^\s<>"']+/g) || [];
    for (var i = 0; i < urls.length; i++) {
      var u;
      try { u = new URL(urls[i]); } catch (e) { continue; }
      if (!/(^|\.)planikaapp\.com$|^localhost$|^127\.0\.0\.1$/.test(u.hostname)) continue;
      if (/^[A-Za-z0-9_-]{22}$/.test(u.searchParams.get('plan') || '')) return { live: u.searchParams.get('plan') };
      if (u.searchParams.get('miplan')) return { miplan: u.searchParams.get('miplan') };
      if (u.searchParams.get('add')) return { add: u.searchParams.get('add') };
      var f = u.pathname.match(/\/e\/(?:[^\/]*-)?([A-Za-z0-9_]+)\.html$/);
      if (f) return { add: f[1] };
    }
    return null;
  }
  function openShared(l) {
    if (l.live) return openLivePlan(l.live);
    if (l.miplan) return openSharedPlan(l.miplan);
    if (BY_ID[l.add]) { togglePlanAdd(l.add); return true; }
    toast(tr('Este plan ya no está en la agenda'));
    return false;
  }
  function planFromURL() {
    var p = new URLSearchParams(PLAN_Q);
    if (/^[A-Za-z0-9_-]{22}$/.test(p.get('plan') || '')) openLivePlan(p.get('plan'));
    if (p.get('miplan')) openSharedPlan(p.get('miplan'));
    if (p.get('add') && BY_ID[p.get('add')]) togglePlanAdd(p.get('add'));
    if (p.get('hazme') && MOTOR) openExp();  // enlace directo a «Hazme un plan» (Instagram, páginas de temporada…)
    if (p.get('near') && !state.geo) { goPending = 'near'; requestGeo('auto'); }  // enlace «Cerca de mí» (sin JavaScript o compartido); tras un «no» no vuelve a preguntar
    if (p.get('su') || p.get('sx')) {  // Android: «Compartir» → Planika
      var l = sharedLink([p.get('su'), p.get('sx'), p.get('st')].join(' '));
      if (l) { track('plan_share_target'); openShared(l); } else toast(tr('Ese enlace no es de un plan de Planika'));
    }
  }
  // En Safari del iPhone, si se llega con un enlace de plan: aviso para llevarlo a la app de la pantalla de inicio
  var FROM_LINK = ios && !standalone && /[?&](miplan|add|plan)=/.test(PLAN_Q);
  function linkToCopy() { return location.origin + location.pathname + PLAN_Q; }
  $('planAppCopy').addEventListener('click', function () { copy(linkToCopy(), tr('Enlace copiado')); track('plan_app_hint_copy'); });
  $('plansPaste').addEventListener('click', function () {
    var show = function () { $('plansPasteForm').hidden = false; $('plansPasteErr').hidden = true; $('plansPasteInput').focus(); };
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (t) {
        var l = sharedLink(t);
        if (l) { track('plan_paste', { how: 'clipboard' }); openShared(l); } else show();
      }, show);
    } else show();
  });
  $('plansPasteForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var l = sharedLink($('plansPasteInput').value);
    if (!l) { $('plansPasteErr').hidden = false; $('plansPasteInput').focus(); return; }
    $('plansPasteInput').value = ''; $('plansPasteForm').hidden = true;
    track('plan_paste', { how: 'field' });
    openShared(l);
  });
  // Desde la ficha se viene a añadir: si ya está en tu plan, no se quita, se abre
  function togglePlanAdd(id) {
    var live = livePlans();
    if (live.length > 1) { openPick(id, true); return; }
    var p = live[0];
    if (!p) { if (!makeRoom()) return; p = addPlan(cleanPlan(null)); }
    if (!has(p, id)) { setActive(p); if (addTo(p, id)) { savePlan(); syncPlanBtns(id); track('plan_add'); } }
    openPlanId(p.id);
  }
  $('planPill').addEventListener('click', openPlan);
  $('planBarAll').addEventListener('click', function () { openPlans(); track('plans_bar'); });
  document.body.classList.add('has-bar');
  $('planClose').addEventListener('click', function () { $('planDlg').close(); });
  $('planDlg').addEventListener('click', function (ev) { if (ev.target === $('planDlg')) $('planDlg').close(); });
  $('planDlg').addEventListener('close', function () { sharedPlan = null; noteEdit = null; dayEdit = null; dayDup = null; savePlan(); });
  $('planName').addEventListener('input', function () { if (!sharedPlan && plan && canEdit(plan)) { plan.n = this.value.slice(0, 60); savePlan(); } });
  // «Solo yo puedo cambiarlo»: bloquea o desbloquea el plan compartido (hace falta la clave guardada al compartirlo)
  $('planLock').addEventListener('change', function () {
    var p = plan, want = this.checked, box = this;
    if (!p) return;
    if (!p.s) {  // aún sin compartir: se aplica al compartirlo
      p.lk = want; if (!want) delete p.lk; savePlan(); renderPlan();
      toast(want ? '🔒 ' + tr('Al compartirlo, solo tú podrás cambiarlo') : tr('Al compartirlo, quien tenga el enlace podrá cambiarlo'));
      track(want ? 'plan_lock_pre' : 'plan_unlock_pre');
      return;
    }
    var key = p.k || liveId();
    box.disabled = true;
    livePush().then(function () {
      return liveCall('shared_plan_lock', { p_id: p.s, p_key: key, p_locked: want });
    }).then(function (rows) {
      p.k = key; p.ow = true; p.lk = !!(rows[0] && rows[0].plan_locked);
      if (rows[0] && !liveDirty(p)) { p.v = rows[0].plan_version; p.h = liveHash(p); }
      savePlan(); renderPlan();
      toast(p.lk ? '🔒 ' + tr('Bloqueado: solo tú puedes cambiarlo') : tr('Desbloqueado: quien tenga el enlace puede cambiarlo'));
      track(p.lk ? 'plan_lock' : 'plan_unlock');
    }, function (e) {
      box.checked = !want;
      if (e.status === 403) { p.ow = true; savePlan(); renderPlan(); toast(tr('Solo quien creó el plan puede bloquearlo')); }
      else toast(tr('No se ha podido cambiar. Prueba en un rato.'));
    }).then(function () { box.disabled = false; });
  });
  $('planList').addEventListener('click', function (ev) {
    var d = ev.target.closest('[data-plan-del]');
    if (d) { var id = d.dataset.planDel; plan.i = plan.i.filter(function (x) { return x[0] !== id; }); savePlan(); syncPlanBtns(id); renderPlan(); return; }
    var n = ev.target.closest('[data-plan-note]');
    if (n) { plan.o.splice(+n.dataset.planNote, 1); noteEdit = null; savePlan(); renderPlan(); return; }
    var ed = ev.target.closest('[data-plan-edit]');
    if (ed && !sharedPlan) { noteEdit = plan.o[+ed.dataset.planEdit] || null; renderPlan(); return; }
    if (ev.target.closest('[data-note-cancel]')) { noteEdit = null; renderPlan(); return; }
    // Agenda: ir a un día desde el resumen; en un día libre, apuntar algo ese día
    var go = ev.target.closest('[data-ag-go]');
    if (go) { var hd = $('ag-' + go.dataset.agGo); if (hd) hd.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    var fr = ev.target.closest('[data-ag-free]');
    if (fr) {
      if (sharedPlan || !canEdit(plan)) return;
      $('planNoteDate').value = fr.dataset.agFree; $('planNoteDay').value = ''; noteDayUI();
      $('planNoteForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('planNoteText').focus({ preventScroll: true });
      return;
    }
    var mv = ev.target.closest('[data-ag-move]');
    if (mv && !sharedPlan) { dayEdit = dayEdit === mv.dataset.agMove ? null : mv.dataset.agMove; dayDup = null; renderPlan(); return; }
    if (ev.target.closest('[data-ag-move-cancel]')) { dayEdit = null; renderPlan(); return; }
    var du = ev.target.closest('[data-ag-dup]');
    if (du && !sharedPlan) { dayDup = dayDup === du.dataset.agDup ? null : du.dataset.agDup; dayEdit = null; renderPlan(); return; }
    if (ev.target.closest('[data-ag-dup-cancel]')) { dayDup = null; renderPlan(); }
  });
  // Guardar un plan propio editado: nombre, día y hora
  $('planList').addEventListener('submit', function (ev) {
    if (agendaSubmit(ev)) return;
    var f = ev.target.closest('[data-note-form]');
    if (!f) return;
    ev.preventDefault();
    var k = plan.o.indexOf(noteEdit), x = f.querySelector('.ne-x').value.trim(), d = f.querySelector('.ne-d').value;
    if (!x) { f.querySelector('.ne-x').focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { f.querySelector('.ne-d').focus(); return; }
    var t = f.querySelector('.ne-t').value || '', fin = f.querySelector('.ne-f').value || '';
    if (fin && !t) { toast(tr('Pon también la hora de inicio')); f.querySelector('.ne-t').focus(); return; }
    if (k >= 0) { plan.o[k] = { id: plan.o[k].id || newId(), d: d, t: t, x: x.slice(0, 80) }; if (fin && fin !== t) plan.o[k].f = fin; }
    noteEdit = null;
    savePlan(); renderPlan();
    track('plan_note_edit');
  });
  // Agenda: cambiar de día un plan de la agenda (solo a una fecha en que lo hay) y duplicar los planes propios de un día
  function agendaSubmit(ev) {
    var m = ev.target.closest('[data-ag-move-form]'), g = ev.target.closest('[data-ag-dup-form]');
    if (!m && !g) return false;
    ev.preventDefault();
    if (sharedPlan || !plan || !canEdit(plan)) return true;
    var f = m || g, to = f.querySelector('.ag-to').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) { f.querySelector('.ag-to').focus(); return true; }
    if (m) {
      var id = m.dataset.agMoveForm, e = BY_ID[id], x = plan.i.filter(function (y) { return y[0] === id; })[0];
      if (!e || !x) { dayEdit = null; renderPlan(); return true; }
      if (to === x[1]) { dayEdit = null; renderPlan(); return true; }
      if (!canGo(e, to)) { toast(tr('Ese día no hay «{t}»', { t: title(e) })); return true; }
      x[1] = to; dayEdit = null;
      savePlan(); renderPlan(); syncPlanBtns(id);
      toast(tr('Pasado al {d}', { d: dayShort(to) }));
      track('plan_move_day');
      return true;
    }
    var from = g.dataset.agDupForm, src = plan.o.filter(function (o) { return o.d === from; });
    if (to === from) { toast(tr('Elige otro día')); return true; }
    if (overBlock(plan)) return true;
    if (plan.o.length + src.length > PLAN_MAX.o) {  // o todos o ninguno: nunca se copia una parte sin avisar
      toast(tr('No caben: «{p}» tendría {n} planes propios y el máximo es {m}. No se ha copiado nada.', { p: planTitle(plan), n: plan.o.length + src.length, m: PLAN_MAX.o }));
      return true;
    }
    src.forEach(function (o) { var c = { id: newId(), d: to, t: o.t || '', x: o.x }; if (o.f && o.t) c.f = o.f; plan.o.push(c); });
    dayDup = null;
    savePlan(); renderPlan();
    toast(src.length === 1 ? tr('Copiado 1 plan propio al {d}', { d: dayShort(to) }) : tr('Copiados {n} planes propios al {d}', { n: src.length, d: dayShort(to) }));
    track('plan_dup_day');
    return true;
  }
  $('planNoteDay').addEventListener('change', noteDayUI);
  $('planNoteForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var x = $('planNoteText').value.trim();
    if (!x) { $('planNoteText').focus(); return; }
    if (plan.o.length >= PLAN_MAX.o) { if (!overBlock(plan)) toast(tr('«{p}» ya tiene {n} planes propios: crea otro plan para seguir', { p: planTitle(plan), n: PLAN_MAX.o })); return; }
    var d = $('planNoteDay').value || $('planNoteDate').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { $('planNoteDate').hidden = false; $('planNoteDate').focus(); return; }
    var t = $('planNoteTime').value || '', fin = $('planNoteEnd').value || '';
    if (fin && !t) { toast(tr('Pon también la hora de inicio')); $('planNoteTime').focus(); return; }
    var nt = { id: newId(), d: d, t: t, x: x.slice(0, 80) };
    if (fin && fin !== t) nt.f = fin;
    plan.o.push(nt);
    $('planNoteText').value = ''; $('planNoteTime').value = ''; $('planNoteEnd').value = '';
    $('planNoteDay').dataset.pref = d;  // el siguiente, por defecto el mismo día
    savePlan(); renderPlan();
  });
  $('planShare').addEventListener('click', sharePlan);
  $('planCopy').addEventListener('click', function () { if (!overBlock(plan)) copy(liveEnsure(plan), tr('Enlace de tu plan copiado')); });
  $('planIcs').addEventListener('click', function () { if (!$('planCal').hidden) { $('planCal').hidden = true; return; } renderPlanCal(); track('plan_cal_open'); });
  $('planAdd').addEventListener('click', function () { $('planDlg').close(); setView('list'); window.scrollTo({ top: $('list').offsetTop - 80, behavior: 'smooth' }); });
  $('planMap').addEventListener('click', function () {
    $('planDlg').close(); state.planOnly = true; setView('map');
    toast(store.p.length > 1 ? tr('En el mapa solo salen los planes de «{p}»', { p: planTitle(plan) }) : tr('En el mapa solo salen los planes de tu plan'));
    window.scrollTo({ top: $('mapView').offsetTop - 80, behavior: 'smooth' });
  });
  $('planDup').addEventListener('click', function () {
    if (!plan || !makeRoom()) return;
    var p = cleanPlan(JSON.parse(JSON.stringify(plan)));
    p.id = newId(); p.n = tr('{p} (copia)', { p: plan.n || tr('Mi plan') }).slice(0, 60);
    delete p.s; delete p.v; delete p.h; delete p.k; delete p.lk; delete p.ow; delete p.st;
    addPlan(p); p.i.forEach(function (x) { syncPlanBtns(x[0]); });
    track('plan_dup');
    openPlanId(p.id, true);
  });
  $('planDel').addEventListener('click', function () {
    var p = plan;
    if (!p || ((planSize(p) || p.s) && !confirm(p.s ? tr('¿Borrar «{p}» de tu móvil? Quien tenga el enlace lo seguirá teniendo.', { p: planTitle(p) })
      : tr('¿Borrar el plan «{p}»?', { p: planTitle(p) })))) return;
    store.p = store.p.filter(function (x) { return x !== p; });
    if (SYNC) SYNC.removed(p.id);  // a la papelera de tu cuenta (30 días)
    setActive(sortPlans(livePlans())[0] || null);
    if (state.planOnly) { state.planOnly = false; refresh(); }
    savePlan(); p.i.forEach(function (x) { syncPlanBtns(x[0]); });
    track('plan_delete');
    openPlans();
  });
  $('planSave').addEventListener('click', function () {
    if (!sharedPlan) return;
    var p = samePlan(sharedPlan);
    if (!p) {
      if (!makeRoom()) return;
      p = addPlan(cleanPlan(sharedPlan)); p.id = newId();
      track(p.s ? 'plan_live_save' : 'plan_shared_save');
    }
    openPlanId(p.id); p.i.forEach(function (x) { syncPlanBtns(x[0]); });
    toast(tr('Guardado en Mis planes'));
  });
  savePlan();

  // ---------- preferencias: el lugar, los tipos de plan y demás filtros con los que se abre la web
  // Se guardan en el móvil (como favoritos y planes) con «☆ Guardar como mis preferencias» y se aplican al entrar
  // sin filtros en la dirección; un enlace con filtros manda. Las fechas no se guardan: cada día son otras.
  var PREF_KEYS = ['ccaa', 'prov', 'city', 'free', 'aud', 'tod', 'pmax'];
  var URL_FILTERS = ['q', 'ccaa', 'prov', 'city', 'from', 'to', 'free', 'tickets', 'tod', 'aud', 'pmax', 'favs', 'cat', 'dias'];
  function loadPrefs() {
    try { var p = JSON.parse(localStorage.getItem('planika_prefs') || 'null'); return p && typeof p === 'object' && !Array.isArray(p) ? p : null; } catch (e) { return null; }
  }
  function storePrefs(fromCloud) {
    try { if (prefs) localStorage.setItem('planika_prefs', JSON.stringify(prefs)); else localStorage.removeItem('planika_prefs'); } catch (e) { /* sin almacenamiento */ }
    if (SYNC && !fromCloud) SYNC.prefs();
  }
  var prefs = loadPrefs();
  function curPrefs() {
    var p = {};
    PREF_KEYS.forEach(function (k) { if (state[k]) p[k] = state[k]; });
    var cats = Object.keys(state.cats).filter(function (k) { return state.cats[k]; }).sort(); if (cats.length) p.cats = cats;
    return p;
  }
  function samePrefs(a, b) {
    a = a || {}; b = b || {};
    return PREF_KEYS.every(function (k) { return (a[k] || '') === (b[k] || ''); }) && (a.cats || []).join() === (b.cats || []).join();
  }
  function prefsLabel(p) {
    var parts = [], where = p.city || (p.prov ? (PROV[p.prov] || {}).name : '') || p.ccaa;
    if (where) parts.push(where);
    (p.cats || []).forEach(function (k) { if (CATS[k]) parts.push(tr(CATS[k].name)); });
    if (p.free) parts.push(tr('Gratis'));
    if (p.aud === 'familiar') parts.push(tr('infantil y familiar')); else if (p.aud === 'adultos') parts.push(tr('para adultos'));
    var tod = { manana: 'por la mañana', tarde: 'por la tarde', noche: 'por la noche' }[p.tod]; if (tod) parts.push(tr(tod));
    if (p.pmax) parts.push(tr('hasta {n} €', { n: p.pmax }));
    return parts.join(' · ');
  }
  function setPrefsState(p) {
    PREF_KEYS.forEach(function (k) { state[k] = k === 'free' ? !!p[k] : String(p[k] || ''); });
    state.cats = {}; (p.cats || []).forEach(function (k) { if (CATS[k]) state.cats[k] = true; });
  }
  function usePrefs() {
    setPrefsState(prefs);
    $('ccaa').value = state.ccaa; fillProvinces(); $('prov').value = state.prov; CITY_KEY = norm(state.city); fillCities(); syncWhere();
    $('free').checked = state.free; $('aud').value = state.aud; $('tod').value = state.tod; $('pmax').value = state.pmax;
    if (advCount()) $('adv').open = true;
    refresh();
  }
  // Botón junto a «¿Buscas un plan?»: «☆ Guardar» los filtros de ahora o «★ Guardado» si son los guardados.
  // Cuando hay más de una opción (volver a los guardados, cambiarlos, quitarlos) abre un menú pequeño.
  function syncPrefs() {
    var btn = $('prefsBtn'); if (!btn) return;
    var on = !!prefs && samePrefs(curPrefs(), prefs);
    btn.classList.toggle('on', on);
    btn.textContent = on ? '★ ' + tr('Guardado') : '☆ ' + tr('Guardar');
    btn.title = tr(on ? 'Tus preferencias' : 'Guardar como mis preferencias');
    btn.setAttribute('aria-label', btn.title);
    closePrefsMenu();
  }
  function closePrefsMenu() { var m = $('prefsMenu'); if (m && !m.hidden) { m.hidden = true; $('prefsBtn').setAttribute('aria-expanded', 'false'); } }
  function prefsAct(a) {
    if (a === 'save') { prefs = curPrefs(); storePrefs(); toast(tr('Al entrar verás: {x}', { x: prefsLabel(prefs) })); track('prefs_save'); }
    else if (a === 'del') { prefs = null; storePrefs(); toast(tr('Preferencias quitadas')); track('prefs_delete'); }
    else if (a === 'use') { usePrefs(); track('prefs_use'); }
    syncPrefs();
  }
  $('prefsBtn').addEventListener('click', function (ev) {
    ev.stopPropagation();
    var m = $('prefsMenu');
    if (!m.hidden) { closePrefsMenu(); return; }
    var has = Object.keys(curPrefs()).length, on = !!prefs && samePrefs(curPrefs(), prefs), items = [];
    if (!prefs && has) { prefsAct('save'); return; }  // lo normal: un toque y guardado
    if (!prefs) { toast(tr('Elige un lugar o un tipo de plan y guárdalo como tus preferencias')); return; }
    if (!on) items.push(['use', '★ ' + tr('Volver a mis preferencias')]);
    if (!on && has) items.push(['save', '☆ ' + tr('Guardar estos filtros como preferencias')]);
    if (on) items.push(['del', '✕ ' + tr('Quitar mis preferencias')]);
    m.innerHTML = '<p>' + esc(tr('Tus preferencias')) + ': <b>' + esc(prefsLabel(prefs)) + '</b></p>' +
      items.map(function (x) { return '<button type="button" role="menuitem" data-prefs="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('');
    m.hidden = false; this.setAttribute('aria-expanded', 'true');
  });
  $('prefsMenu').addEventListener('click', function (ev) { var b = ev.target.closest('[data-prefs]'); if (b) prefsAct(b.dataset.prefs); });
  document.addEventListener('click', function (ev) { if (!ev.target.closest('#prefsMenu')) closePrefsMenu(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closePrefsMenu(); });

  // ---------- tu cuenta: copia en la nube de «Mis planes», favoritos y preferencias (sync.js)
  // La copia en la nube la activa cada persona (o entra con su correo): hasta entonces todo se queda en el navegador.
  // Al activarla se crea una cuenta anónima; con tu correo (enlace o código) la usas en otros móviles.
  var fmtHour = dtf({ hour: '2-digit', minute: '2-digit' }), fmtWhen = dtf({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  var acctView = null;  // { hist: id del plan, rows: versiones } mientras se ven las versiones anteriores
  function cloudText(st) {
    switch (st.state) {
      case 'syncing': return '☁️ ' + tr('Guardando en la nube…');
      case 'synced': return '☁️ ' + (st.last ? tr('Guardado en la nube a las {h}', { h: fmtHour.format(new Date(st.last)) }) : tr('Guardado en la nube'));
      case 'pending': return '☁️ ' + tr('Cambios pendientes de guardar');
      case 'offline': return '📴 ' + tr('Sin conexión: se guardará en la nube al volver');
      case 'error': return '⚠️ ' + tr('No se ha podido guardar en la nube. Se reintentará.');
      // Un plan que la nube no acepta, o que no cabe al juntar los cambios de dos dispositivos: sigue pendiente aquí
      case 'rejected': return '⚠️ ' + (st.problem && st.problem.kind === 'over'
        ? tr('«{p}» tiene más de lo que cabe en la nube (como mucho {i} planes y {o} planes propios): quita lo que sobre y se guardará.', { p: problemTitle(st), i: SYNC._.LIMIT.i, o: SYNC._.LIMIT.o })
        : tr('«{p}» no se ha podido guardar en la nube. Tus cambios siguen en este dispositivo.', { p: problemTitle(st) }));
      case 'conflict': return '⚠️ ' + tr('«{p}» no cabe al juntar los cambios de tus dispositivos: como mucho {i} planes y {o} planes propios. Quita alguno y se guardará.',
        { p: problemTitle(st), i: SYNC._.LIMIT.i, o: SYNC._.LIMIT.o });
      case 'off': return '☁️ ' + tr('La copia en la nube no está disponible ahora');
      case 'relogin': return '⚠️ ' + tr('Vuelve a entrar con tu correo para sincronizar');
      default: return '📱 ' + tr('Tus planes se guardan en este navegador');
    }
  }
  function problemTitle(st) { var p = st.problem && byPlanId(st.problem.id); return p ? planTitle(p) : tr('Mi plan'); }
  function cloudLine(st) {
    var c = $('cloudLine'); if (!c) return;
    c.hidden = !SYNC;
    var txt = st.on ? cloudText(st) : '☁️ ' + tr('Guarda tus planes en la nube');  // sin activar: la invitación, no un estado
    c.innerHTML = '<span>' + esc(txt) + '</span><b>' + esc(st.email ? st.email : tr('Úsalos en otro móvil')) + ' ›</b>';
    c.classList.toggle('warn', /^(error|relogin|rejected|conflict)$/.test(st.state));
  }
  function renderAcct() {
    if (!SYNC) return;
    var st = SYNC.status(), box = $('acctBody'), a = document.activeElement;
    if (a && box.contains(a) && a.tagName === 'INPUT') { var line = box.querySelector('.acct-state'); if (line) line.textContent = cloudText(st); return; }  // no borrar lo que escribes
    var h = '<p class="acct-state">' + esc(cloudText(st)) + '</p>';
    if (acctView && acctView.hist) {
      var p = byPlanId(acctView.hist);
      h = '<button type="button" class="plan-back" data-acct="back">‹ ' + esc(tr('Tu cuenta')) + '</button>' +
        '<h3 class="acct-h">🕘 ' + esc(tr('Versiones anteriores de «{p}»', { p: p ? planTitle(p) : '' })) + '</h3>' +
        '<p class="acct-txt">' + esc(tr('Restaurar crea una versión nueva: no se borra ninguna.')) + '</p>';
      h += !acctView.rows ? '<p class="acct-txt">' + esc(tr('Cargando…')) + '</p>' : acctView.rows.map(function (v, k) {
        return '<div class="acct-row"><span><b>' + esc(fmtWhen.format(new Date(v.saved_at))) + '</b> · ' + esc(v.n_items === 1 ? tr('1 plan') : tr('{n} planes', { n: v.n_items })) +
          (v.deleted ? ' · ' + esc(tr('borrado')) : '') + '</span>' +
          (k ? '<button type="button" class="btn" data-acct="hrestore" data-v="' + v.plan_version + '">' + esc(tr('Restaurar')) + '</button>' : '<em>' + esc(tr('Ahora')) + '</em>') + '</div>';
      }).join('');
      box.innerHTML = h; return;
    }
    if (st.email) {
      h += '<p class="acct-who">' + esc(tr('Has entrado como')) + ' <b data-noi18n>' + esc(st.email) + '</b></p>' +
        '<p class="acct-txt">' + esc(tr('Tus planes, favoritos y preferencias se guardan en tu cuenta. Entra con este correo en otro móvil o navegador y los tendrás allí.')) + '</p>' +
        '<button type="button" class="btn" data-acct="sync">⟳ ' + esc(tr('Sincronizar ahora')) + '</button>';
    } else if (st.state === 'off') {
      h += '<p class="acct-txt">' + esc(tr('Tus planes solo se guardan en este navegador.')) + '</p>' +
        '<button type="button" class="btn primary" data-acct="enable">☁️ ' + esc(tr('Activar la copia en la nube')) + '</button>';
    } else {
      var pe = SYNC.pendingEmail();
      h += '<h3 class="acct-h">📲 ' + esc(tr('Tus planes en todos tus móviles')) + '</h3><p class="acct-txt">' +
        esc(st.anon ? tr('Ya tienes una copia en la nube ligada a este navegador. Añade tu correo para no perderla si cambias de móvil o borras los datos, y para usarla en otros dispositivos.')
          : tr('Ahora tus planes, favoritos y preferencias solo están en este navegador. Activa la copia en la nube para no perderlos si cambias de móvil y, con tu correo, usarlos en otros.')) + '</p>';
      if (!st.signed && !pe) h += '<button type="button" class="btn primary acct-on" data-acct="enable">☁️ ' + esc(tr('Activar la copia en la nube')) + '</button>' +
        '<p class="acct-txt">' + esc(tr('¿Ya la tienes en otro móvil? Entra con tu correo:')) + '</p>';
      if (pe) h += '<form class="acct-form" id="acctCodeForm"><p>' + esc(tr('Te hemos enviado un correo a {e}. Abre el enlace en este dispositivo o escribe aquí el código:', { e: pe.email })) + '</p>' +
        '<input type="text" id="acctCode" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456" aria-label="' + esc(tr('Código')) + '">' +
        '<button type="submit" class="btn primary">' + esc(tr('Entrar')) + '</button>' +
        '<button type="button" class="linklike" data-acct="other">' + esc(tr('Usar otro correo')) + '</button></form>';
      else h += '<form class="acct-form" id="acctMailForm"><input type="email" id="acctMail" autocomplete="email" required placeholder="tu@correo.com" aria-label="' + esc(tr('Tu correo')) + '">' +
        '<button type="submit" class="btn' + (st.signed ? ' primary' : '') + '">' + esc(tr('Enviar')) + '</button></form>';
    }
    if ((st.trash || []).length) {
      h += '<h3 class="acct-h">🗑 ' + esc(tr('Papelera')) + '</h3><p class="acct-txt">' + esc(tr('Los planes que borras se guardan aquí 30 días.')) + '</p>' +
        st.trash.map(function (t) {
          return '<div class="acct-row"><span><b>' + esc(t.n || tr('Plan sin nombre')) + '</b> · ' + esc(t.size === 1 ? tr('1 plan') : tr('{n} planes', { n: t.size })) + '</span>' +
            '<button type="button" class="btn" data-acct="restore" data-id="' + esc(t.id) + '" data-v="' + t.v + '">' + esc(tr('Recuperar')) + '</button></div>';
        }).join('');
    }
    if (st.signed) h += '<p class="acct-end">' + (st.email ? '<button type="button" class="linklike" data-acct="signout">' + esc(tr('Cerrar sesión en este dispositivo')) + '</button> · ' : '') +
      '<button type="button" class="linklike danger" data-acct="delete">' + esc(tr(st.email ? 'Borrar mi cuenta y mis datos' : 'Borrar mi copia en la nube')) + '</button></p>';
    h += '<p class="acct-end"><a href="privacidad.html#cuenta">' + esc(tr('Cómo guardamos tus datos')) + '</a></p>';
    box.innerHTML = h;
  }
  function openAcct() { acctView = null; renderAcct(); if (!$('acctDlg').open) $('acctDlg').showModal(); track('acct_open'); }
  function openHist(id) {
    acctView = { hist: id, rows: null }; renderAcct(); if (!$('acctDlg').open) $('acctDlg').showModal();
    SYNC.history(id).then(function (rows) { if (acctView && acctView.hist === id) { acctView.rows = rows || []; renderAcct(); } },
      function () { toast(tr('Necesitas conexión para ver las versiones anteriores')); });
    track('plan_history');
  }
  function cloudPlans(list, info) {
    var act = store.a, ids = {};
    cloudIn = true;
    store.p.concat(list).forEach(function (p) { p.i.forEach(function (x) { ids[x[0]] = 1; }); });
    store.p = list.map(cleanPlan);
    plan = byPlanId(act) || null; store.a = plan ? plan.id : '';
    savePlan();
    cloudIn = false;
    Object.keys(ids).forEach(syncPlanBtns);
    if ($('planDlg').open && !sharedPlan) { if (planMode === 'one' && !plan) openPlans(); else redraw(); }
    if (info && info.merged) toast(tr('Se han juntado cambios hechos en otro dispositivo'));
  }
  function cloudFavs(list) {
    favSet = new Set(list); saveFavs();
    document.querySelectorAll('[data-fav]').forEach(function (x) { var on = favSet.has(x.dataset.fav); x.classList.toggle('on', on); x.textContent = on ? '★' : '☆'; });
    if (state.favs) refresh();
  }
  function cloudPrefs(p) { prefs = p; storePrefs(true); syncPrefs(); }
  $('acctClose').addEventListener('click', function () { $('acctDlg').close(); });
  $('acctDlg').addEventListener('click', function (ev) { if (ev.target === $('acctDlg')) $('acctDlg').close(); });
  $('cloudLine').addEventListener('click', openAcct);
  $('planHist').addEventListener('click', function () { if (plan) openHist(plan.id); });
  $('acctBody').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = ev.target, btn = f.querySelector('[type=submit]');
    if (f.id === 'acctMailForm') {
      btn.disabled = true;
      SYNC.askEmail($('acctMail').value).then(function () { renderAcct(); var c = $('acctCode'); if (c) c.focus(); track('acct_email'); },
        function (e) { btn.disabled = false; toast(e.message === 'email' ? tr('Ese correo no parece válido') : tr('No se ha podido enviar el correo. Prueba en un rato.')); });
    } else if (f.id === 'acctCodeForm') {
      btn.disabled = true;
      SYNC.verifyCode($('acctCode').value).then(function () { var c = $('acctCode'); if (c) c.blur(); renderAcct(); toast(tr('Ya está: tus planes están en tu cuenta')); track('acct_login'); },
        function () { btn.disabled = false; toast(tr('Ese código no es correcto o ha caducado')); });
    }
  });
  $('acctBody').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-acct]'); if (!b) return;
    var a = b.dataset.acct, st = SYNC.status();
    if (a === 'sync') SYNC.syncNow();
    else if (a === 'enable') {
      b.disabled = true;
      SYNC.enableCloud().then(function () {
        var s2 = SYNC.status();
        if (s2.signed) { toast(tr('Copia en la nube activada')); track('acct_enable'); }
        else { b.disabled = false; toast(tr(s2.state === 'offline' || s2.state === 'local' ? 'Necesitas conexión para activarla' : 'La copia en la nube no está disponible ahora. Tus planes siguen en este navegador.')); }
      });
    }
    else if (a === 'other') { try { localStorage.removeItem('planika_auth_mail'); } catch (e) { /* */ } renderAcct(); }
    else if (a === 'back') { acctView = null; renderAcct(); }
    else if (a === 'restore') {
      b.disabled = true;
      SYNC.restore(b.dataset.id, +b.dataset.v).then(function () { toast(tr('Plan recuperado')); $('acctDlg').close(); openPlanId(b.dataset.id); track('plan_untrash'); },
        function () { b.disabled = false; toast(tr('No se ha podido recuperar. Prueba en un rato.')); });
    } else if (a === 'hrestore') {
      var id = acctView.hist; b.disabled = true;
      SYNC.restore(id, +b.dataset.v).then(function () { toast(tr('Versión restaurada')); acctView = null; $('acctDlg').close(); openPlanId(id); track('plan_restore'); },
        function () { b.disabled = false; toast(tr('No se ha podido recuperar. Prueba en un rato.')); });
    } else if (a === 'signout') {
      if (!confirm(st.pending ? tr('Hay cambios que aún no se han guardado en la nube y se perderían. ¿Cerrar sesión igualmente?')
        : tr('¿Cerrar sesión? Tus planes siguen en tu cuenta y se quitan de este dispositivo.'))) return;
      SYNC.signOut().then(function () { renderAcct(); toast(tr('Sesión cerrada en este dispositivo')); track('acct_signout'); });
    } else if (a === 'delete') {
      if (!confirm(tr('¿Borrar tu cuenta? Se borran para siempre tus planes, favoritos y preferencias, en la nube y en este dispositivo.'))) return;
      SYNC.deleteAccount().then(function () { renderAcct(); toast(tr('Cuenta borrada')); track('acct_delete'); },
        function () { toast(tr('No se ha podido borrar. Prueba en un rato.')); });
    }
  });

  // ---------- arranque
  var openId = readURL();
  if (prefs && !URL_FILTERS.some(function (k) { return new URLSearchParams(location.search).has(k); })) setPrefsState(prefs);
  window.PLANIKA_D = applyChunk;
  (window.PLANIKA_Q || []).forEach(function (a) { applyChunk(a[0], a[1], a[2]); });
  window.PLANIKA_Q = [];
  populate();
  if (state.days.length) { syncQuick(); state.month = fromIso(state.days[0]); refresh(); }
  else if (state.from || state.to) { clearQuick(); refresh(); } else setRange('all');
  if (advCount()) $('adv').open = true;
  if (state.view !== 'list') setView(state.view);
  if (openId) openModal(openId);
  planFromURL();
  livePull();  // planes compartidos en vivo: trae lo que hayan cambiado los demás
  if (SYNC) {
    var link = SYNC.init({ getPlans: function () { return store.p; }, setPlans: cloudPlans,
      getFavs: function () { return Array.from(favSet); }, setFavs: cloudFavs, getPrefs: function () { return prefs; }, setPrefs: cloudPrefs });
    SYNC.on(function (st) { cloudLine(st); if ($('acctDlg').open) renderAcct(); });
    if (link && link.promise) link.promise.then(function () { openAcct(); toast(tr('Ya está: tus planes están en tu cuenta')); track('acct_login_link'); },
      function () { openAcct(); toast(tr('El enlace no es válido o ha caducado. Pide otro desde «Tu cuenta».')); });
    else if (link && link.error) { openAcct(); toast(tr('El enlace no es válido o ha caducado. Pide otro desde «Tu cuenta».')); }
  }
  // Al volver a la pestaña (o a la app) horas después: fuera lo que ya ha pasado; si ha cambiado el día, se recarga
  // (los filtros están en la dirección, así que se conservan).
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (isoDate(new Date()) !== TODAY) { location.reload(); return; }
    var m = nowMin(); if (m - NOW_MIN < 10) return;
    NOW_MIN = m; CUR = null; syncUI(); rerender();
  });
}
/* Punto 3 peso móvil: core.js trae solo el primer bloque; el resto (data/c/) se pide async
   tras el primer pintado de la portada estática y la app arranca con todos los planes. */
(function () {
  var DATA = window.PLANES_CORE || { events: [], total: 0, coreChunks: 1, v: '' };
  if (!DATA.total || DATA.events.length >= DATA.total) { planikaStart(); return; }
  var parts = { 0: DATA.events }, done = 0, need = DATA.coreChunks - 1;
  function finish() {
    var rows = [];
    for (var n = 0; n < DATA.coreChunks; n++) rows = rows.concat(parts[n] || []);
    DATA.events = rows;
    planikaStart();
  }
  window.PLANIKA_C = function (v, n, rows) {
    if (v === DATA.v && !parts[n]) { parts[n] = rows; if (++done >= need) finish(); }
  };
  (window.PLANIKA_CQ || []).forEach(function (a) { window.PLANIKA_C(a[0], a[1], a[2]); });
  window.PLANIKA_CQ = [];
  for (var n = 1; n < DATA.coreChunks; n++) {
    if (parts[n]) continue;
    var sc = document.createElement('script');
    sc.async = true; sc.fetchPriority = 'low';
    sc.src = 'data/c/' + n + '.js?v=' + encodeURIComponent(DATA.v);
    sc.onerror = function () { if (++done >= need) finish(); };  // sin un bloque, arranca con lo que haya
    document.head.appendChild(sc);
  }
})();
