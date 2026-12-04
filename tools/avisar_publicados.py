"""Tras publicar la web, pide a Supabase que avise por correo a los organizadores cuyos envíos aprobados ya tienen ficha
(«¡Tu evento ya está en Planika!», supabase/correos_organizadores.sql: organizer_published). Lo lanza update.yml
cuando la web ya está publicada. Supabase solo escribe una vez por envío y solo con el enlace de su ficha. Nunca
bloquea nada: si algo falla, se reintenta en la siguiente publicación.

Uso: PLANIKA_ORGANIZADORES_SUPABASE=1 python3 tools/avisar_publicados.py [data/events.json]
"""
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from planes import src_organizadores, static, util  # noqa: E402


def items(rows, events):
    """Envíos aprobados (approved_events) que salen en la web -> [{"id": uuid del envío, "path": "e/<ficha>.html"}]."""
    by_id = {e["id"]: e for e in events if e.get("source") == src_organizadores.NAME}
    out = []
    for r in rows:
        sid = str(r.get("sub_id") or "")
        ev = by_id.get(util.make_id(src_organizadores.NAME, "org-" + sid[:8])) if sid else None
        if ev:
            out.append({"id": sid, "path": "e/" + static.event_file(ev)})
    return out


def notify(its):
    req = urllib.request.Request(src_organizadores.API + "organizer_published", data=json.dumps({"p_items": its}).encode("utf-8"),
                                 method="POST", headers={"apikey": src_organizadores.KEY, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main(argv):
    if os.environ.get("PLANIKA_ORGANIZADORES_SUPABASE") != "1":
        print("Sin PLANIKA_ORGANIZADORES_SUPABASE=1: no se consulta Supabase.")
        return 0
    path = argv[1] if len(argv) > 1 else os.path.join(ROOT, "data", "events.json")
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    events = data.get("events", []) if isinstance(data, dict) else data
    its = items(src_organizadores.approved(), events)
    if not its:
        print("Ningún envío aprobado en la web: nada que avisar.")
        return 0
    n = notify(its)
    print("%d envíos aprobados en la web; %s avisos nuevos a organizadores." % (len(its), n))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
