// Ejecuta el motor con los datos reales: node tools/motor/probar.js data/events.json [localidad] [día(s) separados por comas] [quién] [ritmo]
const fs = require('fs'), M = require(require('path').join(__dirname, '..', '..', 'site', 'motor.js'));
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const ev = d.events.map(e => ({ id: e.id, title: e.title, category: e.category, subtype: e.subtype, start: e.start, end: e.end, time: e.time,
  province_code: e.province_code, city: e.city, venue: e.venue, lat: e.lat, lon: e.lon, price: e.price, free: !!e.free, tk: !!e.tickets_url, ft: !!e.featured,
  audience: e.audience, sessions: e.sessions || null }));
const v = {}; ev.forEach(x => { if (x.lat == null) return; const k = x.lat + ',' + x.lon; (v[k] = v[k] || new Set()).add(x.venue || '?'); });
const approx = x => x.lat != null && v[x.lat + ',' + x.lon].size > 3;
const P = M.places(ev, { approx });
module.exports = { ev, approx, P, M };
if (require.main === module) {
  const [city, day, who, pace] = [process.argv[3] || 'Bilbao', process.argv[4] || '2026-12-12', process.argv[5] || 'pareja', process.argv[6] || 'normal'];
  const pl = P.find(p => p.city === city);
  const t0 = Date.now();
  const r = M.make(ev, { days: day.split(','), who, pace, center: { lat: pl.lat, lon: pl.lon }, radius: 6, cityKey: pl.cityKey, prov: pl.prov, approx });
  console.log(city, day, who, pace, '→', r.options.length, 'opciones en', Date.now() - t0, 'ms; candidatos', r.count, 'pocos:', r.few);
  r.options.forEach((op, k) => { console.log('— Opción', k + 1);
    op.days.forEach(dd => { console.log('  ', dd.day, 'de', dd.first != null ? M.mins && (Math.floor(dd.first/60)+':'+String(dd.first%60).padStart(2,'0')) : '-', 'a ≈', dd.estEnd != null ? Math.floor(dd.estEnd/60)+':'+String(dd.estEnd%60).padStart(2,'0') : '-', '·', dd.walkKm.toFixed(1), 'km a pie');
      dd.items.forEach(it => console.log('     ', it.start != null ? (Math.floor(it.start/60)+':'+String(it.start%60).padStart(2,'0')) : ('[' + it.slot + ']'), it.e.category.padEnd(10), it.e.title.slice(0, 60), '@', (it.e.venue || '?').slice(0, 30), it.hop ? '(' + it.hop.mode + ' ' + it.hop.min + ' min' + (it.hop.km != null ? ' ' + it.hop.km.toFixed(1) + ' km' : '') + ')' : '', it.why.join(','), it.warn));
    }); });
}
