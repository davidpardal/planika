# -*- coding: utf-8 -*-
"""Ayuntamiento de Gijón: agenda de eventos en datos abiertos (JSON)."""
import html
import re

from .classify import classify
from .util import event, http_json

NAME = "Ayuntamiento de Gijón"
URL = "https://opendata.gijon.es/descargar.php?id=728&tipo=JSON"
HOME = "https://datos.gob.es/en/catalogo/l01330241-agenda-de-eventos"
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_COORD_RE = re.compile(r"lat:\s*(-?\d+(?:\.\d+)?),\s*lon:\s*(-?\d+(?:\.\d+)?)")


def _dates(row):
    found = _DATE_RE.findall(str(row.get("fechas") or ""))
    if not found:
        found = _DATE_RE.findall(str(row.get("fecha_inicio") or "")) + _DATE_RE.findall(str(row.get("fecha_fin") or ""))
    return (found[0], found[-1]) if found else ("", "")


def parse(rows):
    out = []
    for r in rows or []:
        if not isinstance(r, dict):
            continue
        start, end = _dates(r)
        tags = [html.unescape(t).strip() for t in str(r.get("etiquetas") or "").split(",") if t.strip()]
        kind = str(r.get("tipo") or r.get("materia") or "").strip()
        audience = str(r.get("tipo_publico") or "").strip()
        if r.get("edad_minima") or r.get("edad_maxima"):
            audience = (audience + " " if audience else "") + "%s-%s años" % (r.get("edad_minima") or "", r.get("edad_maxima") or "")
        m = _COORD_RE.search(str(r.get("field_lo_address") or ""))
        lat, lon = (m.group(1), m.group(2)) if m else (None, None)
        ev = event(
            NAME, r.get("id"), r.get("titulo"), start, end=end, time=str(r.get("hora_inicio") or "")[:5],
            subtype=kind, category=classify([kind, r.get("materia")] + tags, r.get("titulo"), "", audience),
            province_code="33", city="Gijón", venue=html.unescape(str(r.get("titulo_directorio") or "")),
            address=r.get("direccion_directorio"), lat=lat, lon=lon,
            url=html.unescape(str(r.get("alias") or "")), image=html.unescape(str(r.get("imagen") or "").strip()), audience=audience,
        )
        if ev:
            out.append(ev)
    return out


def fetch(log):
    rows = http_json(URL, timeout=(20, 120))
    out = parse(rows if isinstance(rows, list) else [])
    log("%s: %d eventos" % (NAME, len(out)))
    return out
