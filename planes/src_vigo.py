# -*- coding: utf-8 -*-
"""Concello de Vigo: agenda cultural de hoy en datos abiertos (JSON).

La fuente mezcla actividades permanentes sin fecha con actividades fechadas.
Solo se importan las fechadas: a las permanentes no se les inventa una fecha.
"""
from .classify import classify
from .util import event, http_json

NAME = "Concello de Vigo"
URL = "https://datos.vigo.org/data/axenda/agenda-hoy.json"
HOME = "https://datos.gob.es/es/catalogo/l01360577-agenda-cultural-del-ayuntamiento-de-vigo1"


def parse(rows):
    out = []
    for r in rows or []:
        if not isinstance(r, dict) or r.get("permanente") or not r.get("fecha_inicio"):
            continue
        ev = event(
            NAME, r.get("id"), r.get("titulo"), r.get("fecha_inicio"), end=r.get("fecha_fin"),
            category=classify([], r.get("titulo"), r.get("direccion"), ""),
            province_code="36", city="Vigo", address=r.get("direccion"), url=HOME,
        )
        if ev:
            out.append(ev)
    return out


def fetch(log):
    rows = http_json(URL, timeout=(20, 120))
    out = parse(rows if isinstance(rows, list) else [])
    log("%s: %d eventos fechados" % (NAME, len(out)))
    return out
