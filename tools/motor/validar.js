// Valida el motor con los datos reales (30 localidades × 5 días × 4 públicos × 3 ritmos): node tools/motor/validar.js data/events.json
const { ev, approx, P, M } = require('./probar.js');
const DAYS = ['2026-12-05', '2026-12-12', '2026-12-13', '2026-12-16', '2027-01-09'];
const WHO = ['familia', 'pareja', 'amigos', 'solo'], PACE = { tranquilo: 2, normal: 3, intenso: 4 };
const cities = P.filter(p => p.lat != null).slice(0, 30);
const byWho = {}; let runs = 0, full = 0, some = 0, none = 0, conflicts = [], maxMs = 0, sumItems = 0, unknownHops = 0, hops = 0, kidsBad = [], famLate = [], dupTitles = 0;
for (const pl of cities) for (const day of DAYS) for (const who of WHO) for (const pace of Object.keys(PACE)) {
  const t0 = Date.now();
  const r = M.make(ev, { days: [day], who, pace, center: { lat: pl.lat, lon: pl.lon }, radius: 6, cityKey: pl.cityKey, prov: pl.prov, approx });
  maxMs = Math.max(maxMs, Date.now() - t0); runs++;
  const best = r.options[0];
  const n = best ? best.days[0].items.length : 0;
  sumItems += n; if (n >= PACE[pace]) full++; else if (n) some++; else none++;
  const bw = byWho[who] = byWho[who] || { runs: 0, full: 0, none: 0, items: 0 }; bw.runs++; bw.items += n; if (n >= PACE[pace]) bw.full++; if (!n) bw.none++;
  for (const op of r.options) for (const d of op.days) {
    const titles = new Set();
    d.items.forEach((it, k) => {
      if (titles.has(it.e.title)) dupTitles++; titles.add(it.e.title);
      if (it.hop) { hops++; if (it.hop.mode === 'unknown') unknownHops++; }
      if (who !== 'familia' && it.why.includes('kids')) kidsBad.push(it.e.title);
      if (who === 'familia' && it.start != null && it.start > 20 * 60 + 30) famLate.push(it.e.title);
      if (k) { const p = d.items[k - 1], pa = p.start != null ? p.start : p.from, ca = it.start != null ? it.start : it.from;
        if (ca < pa + M.DUR[p.e.category] + (it.hop ? it.hop.min : 0)) conflicts.push([pl.city, day, who, p.e.title, it.e.title]); }
      if (!M.make || false) {}
    });
  }
}
console.log(JSON.stringify({ runs, ciudades: cities.length, alcanzan_el_ritmo: (100 * full / runs).toFixed(1) + '%', con_algo_menos: (100 * some / runs).toFixed(1) + '%',
  sin_nada: (100 * none / runs).toFixed(1) + '%', media_planes: (sumItems / runs).toFixed(2), conflictos_de_horario: conflicts.length,
  saltos_sin_coordenadas: (100 * unknownHops / Math.max(1, hops)).toFixed(1) + '%', infantiles_sin_niños: kidsBad.length, familia_tarde: famLate.length,
  titulos_repetidos_en_un_dia: dupTitles, ms_max: maxMs }, null, 1));
for (const w in byWho) { const b = byWho[w]; console.log(w.padEnd(8), 'alcanzan el ritmo', (100 * b.full / b.runs).toFixed(1) + '%', '· sin nada', (100 * b.none / b.runs).toFixed(1) + '%', '· media', (b.items / b.runs).toFixed(2)); }
if (conflicts.length) console.log(conflicts.slice(0, 5));

// ---------- v1.1: «↻ Cambiar actividad» con los datos reales (sábado y miércoles, los cuatro públicos, ritmo normal)
{
  let items = 0, withAlt = 0, alts = 0, bad = [], msMax = 0, sameCat = 0;
  for (const pl of cities) for (const day of ['2026-12-12', '2026-12-16']) for (const who of WHO) {
    const opts = { days: [day], who, pace: 'normal', center: { lat: pl.lat, lon: pl.lon }, radius: 6, cityKey: pl.cityKey, prov: pl.prov, approx };
    const op = M.make(ev, opts).options[0];
    if (!op) continue;
    const d = op.days[0], before = JSON.stringify(d.items.map((x) => [x.id, x.start, x.from])), used = d.items.map((x) => x.id);
    d.items.forEach((it, k) => {
      const t0 = Date.now(), r = M.alternatives(ev, opts, d, k, { exclude: used });
      msMax = Math.max(msMax, Date.now() - t0); items++;
      if (r.list.length) withAlt++;
      for (const a of r.list) {
        alts++; if (a.same === 'cat') sameCat++;
        const ids = a.day.items.map((x) => x.id);
        if (!M.clashFree(a.day)) bad.push(['solape', pl.city, day, who, a.e.title]);
        if (ids.includes(it.id)) bad.push(['sigue la cambiada', pl.city, a.e.title]);
        if (new Set(ids).size !== ids.length) bad.push(['repetida', pl.city, a.e.title]);
        if (ids.length !== d.items.length) bad.push(['otro ritmo', pl.city, a.e.title]);
        if (used.filter((u) => u !== it.id).some((u) => !ids.includes(u))) bad.push(['se pierde otra', pl.city, a.e.title]);
      }
    });
    if (JSON.stringify(d.items.map((x) => [x.id, x.start, x.from])) !== before) bad.push(['propuesta cambiada', pl.city, day, who]);
  }
  console.log('\nCambiar actividad:', JSON.stringify({ actividades: items, con_alternativas: (100 * withAlt / items).toFixed(1) + '%',
    media_alternativas: (alts / Math.max(1, withAlt)).toFixed(2), misma_categoria: (100 * sameCat / Math.max(1, alts)).toFixed(1) + '%', errores: bad.length, ms_max: msMax }));
  if (bad.length) console.log(bad.slice(0, 5));
}
