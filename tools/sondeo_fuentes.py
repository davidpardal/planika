"""Sondeo 3: ejecuta las fuentes nuevas de verdad y guarda un resumen."""
import json, os, sys, time, collections
sys.path.insert(0, os.getcwd())
from planes import src_clm, src_municipios
os.makedirs("sondeo", exist_ok=True)
out = {}
t = time.time()
logs = []
try:
    evs = src_clm.fetch(logs.append)
    out["clm"] = {"n": len(evs), "secs": round(time.time() - t), "logs": logs,
                  "por_provincia": collections.Counter(e["province"] for e in evs),
                  "por_categoria": collections.Counter(e["category"] for e in evs),
                  "con_hora": sum(1 for e in evs if e["time"]), "con_coords": sum(1 for e in evs if e["lat"]),
                  "ciudades": collections.Counter(e["city"] for e in evs).most_common(25),
                  "muestra": evs[:8]}
except Exception as e:
    out["clm"] = {"error": repr(e), "logs": logs}
try:
    root = [s for s in src_municipios.SITES if "Estepona" in s[0]][0]
    evs = src_municipios.fetch_site(*root)
    out["estepona"] = {"n": len(evs), "muestra": [(e["title"], e["start"], e["end"], e["category"]) for e in evs]}
except Exception as e:
    out["estepona"] = {"error": repr(e)}
json.dump(out, open("sondeo/fuentes_nuevas.json", "w"), ensure_ascii=False, indent=1, default=str)
