"""Auditoría de data/events.json para el motor de planes hechos. Uso: python3 tools/motor/auditoria.py data/events.json"""
import json, sys, collections, re
from datetime import date, timedelta
d = json.load(open(sys.argv[1]))
ev = d["events"]; T = date.fromisoformat(d["from"])
N = len(ev)
pct = lambda a, b=N: "%5.1f%%" % (100 * a / b if b else 0)
def span(e): return (date.fromisoformat(e["end"]) - date.fromisoformat(e["start"])).days + 1
def perm(e): return e.get("subtype") == "Permanente"
def on(e, day):
    if perm(e): return False
    if e.get("sessions"): return day in e["sessions"]
    return e["start"] <= day <= e["end"]
# coordenadas aproximadas: el mismo punto lo comparten >3 salas distintas (como approxPoint en app.js)
pts = collections.defaultdict(set)
for e in ev:
    if e["lat"] is not None: pts[(e["lat"], e["lon"])].add(e["venue"] or "?")
approx = {k for k, v in pts.items() if len(v) > 3}
def exact(e): return e["lat"] is not None and (e["lat"], e["lon"]) not in approx
timed = [e for e in ev if re.match(r"^\d\d:\d\d$", e["time"] or "")]
print("== Datos: %d planes, del %s al %s; actualizado %s" % (N, d["from"], d["to"], d["updated_at"]))
print("Fuentes: %d; con error: %s; con datos de días anteriores: %s" % (len(d["sources"]),
      [s["key"] for s in d["sources"] if s["error"]] or "ninguna", [s["key"] for s in d["sources"] if s["stale_from"]] or "ninguna"))
print("\n== Campos que necesita el motor")
print("hora de inicio            ", pct(len(timed)))
print("hora de fin / duración    ", "  0.0%  (no existe el campo)")
print("coordenadas               ", pct(sum(e["lat"] is not None for e in ev)))
print("coordenadas exactas       ", pct(sum(exact(e) for e in ev)), " (aprox. = punto compartido por >3 salas: %d puntos)" % len(approx))
print("sala (venue)              ", pct(sum(bool(e["venue"]) for e in ev)))
print("gratis conocido (sí/no)   ", pct(sum(e["free"] is not None for e in ev)), " gratis: %s" % pct(sum(e["free"] is True for e in ev)))
print("precio en texto           ", pct(sum(bool(e["price"]) for e in ev)))
print("público (audience)        ", pct(sum(bool(e["audience"]) for e in ev)), collections.Counter(e["audience"] for e in ev if e["audience"]).most_common(6))
print("imagen                    ", pct(sum(bool(e["image"]) for e in ev)))
print("entradas (tickets_url)    ", pct(sum(bool(e["tickets_url"]) for e in ev)))
print("sesiones (varias fechas)  ", pct(sum(bool(e.get("sessions")) for e in ev)))
print("permanentes (sin fecha)   ", sum(perm(e) for e in ev), "; con hora:", sum(perm(e) and bool(e["time"]) for e in ev))
print("larga duración (>45 días) ", pct(sum(span(e) > 45 and not perm(e) and not e.get("sessions") for e in ev)))
print("\n== Categorías"); cats = collections.Counter(e["category"] for e in ev)
for k, n in cats.most_common():
    print("  %-12s %5d  con hora %s  exactas %s" % (k, n, pct(sum(1 for e in timed if e["category"] == k), n), pct(sum(1 for e in ev if e["category"] == k and exact(e)), n)))
print("\n== Horas de inicio (planes con hora)")
h = collections.Counter(int(e["time"][:2]) for e in timed)
for lo, hi, name in ((0, 10, "antes de 10"), (10, 14, "mañana 10–14"), (14, 17, "mediodía 14–17"), (17, 20, "tarde 17–20"), (20, 24, "noche 20–24")):
    print("  %-15s %s" % (name, pct(sum(v for k, v in h.items() if lo <= k < hi), len(timed))))
print("  horas «redondas» sospechosas: 00:00 %d · 10:00 en expos %d" % (sum(e["time"] == "00:00" for e in timed), sum(e["time"] == "10:00" and e["category"] == "expos" for e in timed)))
# un sábado normal y un domingo dentro de las próximas semanas
sat = T + timedelta(days=(5 - T.weekday()) % 7 + 7); sun = sat + timedelta(days=1)
print("\n== Ciudades con más material un sábado normal (%s): planes ese día · con hora y coord. exactas · infantil · gratis" % sat)
by = collections.defaultdict(list)
for e in ev:
    if on(e, sat.isoformat()): by[(e["city"], e["province"])].append(e)
rows = sorted(by.items(), key=lambda kv: -len(kv[1]))
for (c, p), es in rows[:18]:
    print("  %-28s %4d · %4d · %3d · %3d" % (c[:28], len(es), sum(1 for e in es if e in timed and exact(e)), sum(e["category"] == "infantil" for e in es), sum(e["free"] is True for e in es)))
cities_ok = sum(1 for _, es in rows if sum(1 for e in es if e in timed and exact(e)) >= 3)
print("  ciudades con ≥3 planes con hora y sitio exacto ese sábado:", cities_ok, "de", len(rows))
perm_by = collections.Counter(e["city"] for e in ev if perm(e))
print("\n== Permanentes (museos, visitas) por ciudad, top:", perm_by.most_common(8))
dup = collections.Counter((e["title"].lower(), e["venue"].lower(), e["start"]) for e in ev)
print("== Posibles duplicados (mismo título, sala y día):", sum(n - 1 for n in dup.values() if n > 1))
