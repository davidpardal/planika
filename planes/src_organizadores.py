# -*- coding: utf-8 -*-
"""Eventos que envían los propios organizadores desde «Publica tu evento».

El flujo: el formulario de la web guarda el envío en Supabase (avisa por correo a Planika) y se aprueba o se descarta
en el panel (planikaapp.com/panel.html). Lo aprobado lo devuelve la función approved_events() de Supabase, sin
correos, y se publica en cada actualización de la web; el workflow aprobados.yml mira cada 15 minutos y lanza una
actualización tras cada decisión. También se publica lo que haya a mano en data/organizadores.json (mismo formato que
data/destacados.json). Se vuelve a mezclar en cada ejecución y lo que ya ha pasado se descarta solo.

Locales abiertos todo el año ("kind": "lugar": escape rooms, boleras, parques de bolas…): no tienen fecha. Se publican
como las visitas permanentes de data/curated.json (empiezan hoy y se reescriben cada día) con «Todo el año».
En las fichas manuales, fecha_flexible indica que se elige día sin garantizar apertura todo el año.
sin_entradas conserva la información del plan sin vender ni recomendar sesiones no disponibles.

Destacados: una entrada con "destacado": true (y opcionalmente "destacado_hasta": "AAAA-MM-DD") sale arriba en las
listas de su provincia y su categoría con la etiqueta «Destacado» hasta esa fecha (o hasta el día del evento). Un local
no tiene día del evento: necesita destacado_hasta (30 días desde que se aprueba). Los de Supabase llegan con el
destacado que decide el panel al aprobar: los 20 primeros aprobados, y después los que eligieron destacado (hoy, todas las
opciones lo son: tarifas al mes). Los locales salen destacados 30 días (15 con la antigua prueba de «Bienvenida»).
"""
import base64
import json
import os
import re
import urllib.request

from datetime import date, timedelta

from . import src_destacados
from .classify import CATEGORY_KEYS
from .util import PERMANENT_SUBTYPE, PROVINCIAS, event, iso, norm, today

NAME = "Organizadores"
HOME = "https://planikaapp.com/promociona-tu-evento.html"
PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "organizadores.json")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_IG = re.compile(r"^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9._]{1,30}$")  # usuario de Instagram, sin «@»
# Lo aprobado en el panel (Supabase, con la clave pública: solo devuelve lo publicado, sin correos). Solo se consulta
# donde PLANIKA_ORGANIZADORES_SUPABASE=1 (la actualización de la web); las pruebas y las copias locales no salen a la red.
API = "https://rqjrrdtdscvcimwzrwxj.supabase.co/rest/v1/rpc/"
KEY = "sb_publishable_1gASlwY1wubC872dD5SJMw_4txaahRF"  # clave pública de la web
PLANES = {"local_basico": "Básico (9,95 €/mes)", "local_plus": "Plus (14,95 €/mes)", "local_premium": "Premium (50 €/mes)",
          "destacado": "Destacado (5 €, antiguo)", "destacado_instagram": "Destacado + Instagram (10 €, antiguo)",
          "local_bienvenida": "Bienvenida (15 días gratis, antiguo)", "gratis": "Publicar gratis (antiguo)",
          "bono": "Bono de 5 destacados (antiguo)"}
PROV = {c: n for c, n, _ in PROVINCIAS}
PLACE_FEATURED_DAYS = 30
WELCOME_DAYS = 15  # «Bienvenida» (envíos anteriores): 15 días de prueba
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Correcciones de cartel pedidas por el organizador tras aprobarse el envío. El JPG optimizado viaja en
# data/carteles/*.jpg.b64 (texto, para poder subirlo al repo) y se materializa en site/carteles/ al generar.
IMAGE_OVERRIDES = {
    ("i zaragoza late corre y anda por tu corazon", "2027-02-14"): "i-zaragoza-late-2027.jpg",
}
# Correcciones de datos pedidas por el organizador tras aprobarse el envío (30/12/2026, Bambú).
EVENT_OVERRIDES = {
    ("nochevieja 2026 en bambu music drinks", "2026-12-31"): {
        "end": "2027-01-01", "time": "22:00", "end_time": "06:00",
        "horario": "22:00 a 06:00", "audience": "Solo mayores de 21 años (+21)",
        "price": "Desde 15 €",
        "description": "Primeras entradas en puerta: 15 € con una copa y un chupito o dos cervezas, sujeto a disponibilidad. Anticipadas en Nyxell: 20 € con dos copas, según disponibilidad.",
    },
}


def _event_override(title, start):
    return EVENT_OVERRIDES.get((norm(title), str(start or "")[:10]), {})


def rotation(ids):
    """La publicación sigue adelante aunque no haya estadísticas disponibles."""
    selected = set()
    try:
        for i in range(0, len(ids), 500):
            batch = ids[i:i+500]
            req = urllib.request.Request(API + "planika_rotation", data=json.dumps({"p_ids": batch}).encode(),
                                         headers={"apikey": KEY, "Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=8) as response:
                result = json.load(response)
            if isinstance(result, list):
                selected.update(set(batch).intersection(result))
    except (OSError, ValueError, TypeError):
        print("Rotación sin datos de impresiones. Se mantienen los destacados.")
        return []
    return sorted(selected)


def _image_override(title, start):
    name = IMAGE_OVERRIDES.get((norm(title), str(start or "")[:10]))
    return "https://planikaapp.com/carteles/" + name if name else ""


def _materialize_carteles():
    for name in sorted(set(IMAGE_OVERRIDES.values())):
        src = os.path.join(ROOT, "data", "carteles", name + ".b64")
        dst = os.path.join(ROOT, "site", "carteles", name)
        with open(src, encoding="ascii") as fh:
            data = base64.b64decode(fh.read())
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        current = None
        if os.path.exists(dst):
            with open(dst, "rb") as fh:
                current = fh.read()
        if current != data:
            with open(dst, "wb") as fh:
                fh.write(data)


def approved():
    """Envíos aprobados en el panel: [{sub_id, decided_at, featured, plan, data}]. Lanza si Supabase no responde."""
    req = urllib.request.Request(API + "approved_events", data=b"{}", method="POST",
                                 headers={"apikey": KEY, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        rows = json.load(r)
    if not isinstance(rows, list):
        raise ValueError("approved_events no devuelve una lista")
    return rows


def from_submission(row, checked=None):
    """Un envío aprobado -> entrada como las de data/organizadores.json. Nunca lleva el correo del organizador."""
    d = row.get("data") or {}
    url = d.get("url") or d.get("tickets_url") or ""
    lugar = d.get("kind") == "lugar"  # local abierto todo el año (escape room, parque de bolas…): sin fechas
    decided = str(row.get("decided_at") or "")[:10]
    fix = {} if lugar else _event_override(d.get("title"), d.get("start"))
    out = {
        "id": "org-" + str(row["sub_id"])[:8],
        "kind": "lugar" if lugar else "",
        "title": d.get("title") or "",
        "start": "" if lugar else d.get("start") or "",
        "end": "" if lugar else fix.get("end") or d.get("end") or d.get("start") or "",
        "time": "" if lugar else fix.get("time") or d.get("time") or "",
        "end_time": fix.get("end_time") or d.get("end_time") or "",
        "horario": fix.get("horario") or d.get("horario") or "",
        "audience": fix.get("audience") or d.get("audience") or "",
        "city": d.get("city") or "",
        "province": PROV.get(d.get("province_code") or "", ""),
        "venue": d.get("venue") or "",
        "address": d.get("address") or "",
        "description": fix.get("description") or d.get("description") or "",
        "category": d.get("category") or "otros",
        "price": fix.get("price") or d.get("price") or "",
        "free": bool(d.get("free")),
        "url": url,
        "tickets_url": d.get("tickets_url") or "",
        "image": _image_override(d.get("title"), d.get("start")) or d.get("image") or "",
        "organizer": d.get("organizer") or "",
        "instagram": d.get("instagram") or "",
        "plan": row.get("plan") or "gratis",
        "destacado": bool(row.get("featured")),
        "refs": [u for u in (url, d.get("tickets_url") or "") if u.startswith("https://")] or ([url] if url else []),
        "checked": checked or decided or iso(today()),
    }
    if out["destacado"] and lugar and _DATE.match(decided):
        days = WELCOME_DAYS if out["plan"] == "local_bienvenida" else PLACE_FEATURED_DAYS
        out["destacado_hasta"] = iso(date.fromisoformat(decided) + timedelta(days=days))
    keep = ("id", "title", "url", "province", "checked") + (() if lugar else ("start",))
    return {k: v for k, v in out.items() if v not in ("", None) or k in keep}


def load(path=None):
    """Lee el fichero; si no existe todavía, no hay eventos. Lanza si el JSON está roto (se conserva la mezcla anterior)."""
    try:
        with open(path or PATH, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        return []
    items = data.get("events") if isinstance(data, dict) else data
    if not isinstance(items, list):
        raise ValueError("data/organizadores.json: 'events' no es una lista")
    return items


def problems(raw):
    """Mismas comprobaciones que la Selección Planika; la página del propio organizador hace de referencia."""
    if not isinstance(raw, dict):
        return ["no es un objeto"]
    refs = raw.get("refs") or [raw.get("url") or ""]
    if raw.get("kind") == "lugar":
        out = ["falta %s" % k for k in ("id", "title", "url", "province", "checked", "address", "category")
               if not str(raw.get(k) or "").strip()]
        if not any(str(r).startswith("https://") for r in refs):
            out.append("sin refs https")
        if raw.get("category") and raw["category"] not in CATEGORY_KEYS:
            out.append("categoría desconocida")
        if raw.get("destacado") and not raw.get("destacado_hasta"):
            out.append("un local destacado necesita destacado_hasta")
    else:
        out = src_destacados.problems(dict(raw, refs=refs))
    if raw.get("instagram") and not _IG.match(str(raw["instagram"])):
        out.append("instagram no válido")
    if raw.get("destacado_hasta") and not _DATE.match(str(raw["destacado_hasta"])):
        out.append("destacado_hasta no es AAAA-MM-DD")
    return out


def is_featured(raw, now=None):
    """¿Sale destacado hoy? Hasta destacado_hasta o, si no se dice, hasta el último día del evento."""
    if not raw.get("destacado"):
        return False
    now = now or iso(today())
    until = raw.get("destacado_hasta") or raw.get("end") or raw.get("start")
    return bool(until) and now <= until


def from_supabase():
    """Lo aprobado en el panel, en formato de entrada; [] donde no se consulta Supabase."""
    if os.environ.get("PLANIKA_ORGANIZADORES_SUPABASE") != "1":
        return []
    return [from_submission(r) for r in approved()]


def fetch(log, rows=None):
    """rows: lo aprobado en el panel (por defecto, from_supabase()); se suma a lo que haya en el fichero."""
    _materialize_carteles()
    out, seen, skipped = [], set(), 0
    now = iso(today())
    for raw in load() + (from_supabase() if rows is None else [from_submission(r) for r in rows]):
        bad = problems(raw)
        if bad or raw["id"] in seen:
            skipped += 1
            if bad:
                log("  %s: omitido %s (%s)" % (NAME, raw.get("id") if isinstance(raw, dict) else "?", ", ".join(bad)))
            continue
        seen.add(raw["id"])
        lugar = raw.get("kind") == "lugar"
        if not lugar and (raw.get("end") or raw["start"]) < now:
            continue
        fix = {} if lugar else _event_override(raw.get("title"), raw.get("start"))
        desc = raw.get("description") or ""
        horario = fix.get("horario") or raw.get("horario") or ""
        desc = fix.get("description") or desc
        if horario:
            desc = (desc.rstrip() + "\n\nHorario: " + horario.strip()).strip()
        kw = dict(end=fix.get("end") or raw.get("end") or raw.get("start"),
                  time=fix.get("time") or raw.get("time") or "",
                  end_time=fix.get("end_time") or raw.get("end_time") or "",
                  audience=fix.get("audience") or raw.get("audience") or "", description=desc,
                  category=raw.get("category") or "otros", province=raw.get("province"), city=raw.get("city"),
                  venue=raw.get("venue") or "", address=raw.get("address") or "", url=raw["url"],
                  lat=raw.get("lat"), lon=raw.get("lon"),
                  tickets_url=raw.get("tickets_url") or "",
                  image=_image_override(raw.get("title"), raw.get("start")) or raw.get("image") or "",
                  price=fix.get("price") or raw.get("price") or "")
        if lugar:  # como las visitas permanentes: empieza hoy y se reescribe cada día
            kw.update(end=iso(today() + timedelta(days=400)), time="", subtype=PERMANENT_SUBTYPE)
        if raw.get("free") is not None:
            kw["free"] = bool(raw["free"])
        ev = event(NAME, raw["id"], raw["title"], now if lugar else raw["start"], **kw)
        if not ev or not ev.get("province_code"):
            skipped += 1
            continue
        if lugar and raw.get("fecha_flexible"):
            ev["flexible"] = True
        if raw.get("sin_entradas"):
            ev["unavailable"] = True
            ev["tickets_url"] = ""
        if is_featured(raw, now):
            ev["featured"] = True
        if raw.get("instagram"):  # para etiquetar al organizador en el reel y el post (planes/reel_destacado.py)
            ev["instagram"] = raw["instagram"]
        out.append(ev)
    n_feat = sum(1 for e in out if e.get("featured"))
    log("%s: %d planes enviados por organizadores%s%s" % (NAME, len(out), (", %d destacados" % n_feat) if n_feat else "",
                                                          (" (%d omitidos)" % skipped) if skipped else ""))
    return out


def replace_events(events, log=None):
    """Quita la mezcla anterior de esta fuente y añade la versión de hoy. Si Supabase no responde o el fichero está
    roto, se queda la mezcla anterior: nunca se despublica nada por un fallo."""
    log = log or (lambda msg: None)
    try:
        fresh = fetch(log)
    except Exception as exc:  # noqa: BLE001
        log("%s: se mantiene la mezcla anterior (%s)" % (NAME, exc))
        return events
    return [e for e in events if e.get("source") != NAME] + fresh
