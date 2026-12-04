# -*- coding: utf-8 -*-
"""Toulouse (Francia): planes del 5 al 8 de diciembre de 2026 de OpenAgenda en la ciudad de Toulouse.

Fuente temporal y acotada al puente de diciembre, como Burdeos (src_burdeos.py), con la que comparte las reglas
(tipos de plan en francés, precio corto, nada aplazado, anulado o solo en línea, castellano si está traducido).
Datos: conjunto público «Événements publics OpenAgenda» de Opendatasoft, que reúne las agendas OpenAgenda de Francia
(aquí, sobre todo las bibliotecas, museos y monumentos de Toulouse).

A diferencia de la exportación de Burdeos, esta trae todas las sesiones (timings), así que no se adivina nada:
- exposiciones abiertas casi a diario (ver continuous): con su periodo completo («hasta el …»);
- el resto: solo los días del puente en que hay sesión, con la hora de la primera (sin hora si es a las 00:00,
  que en la agenda quiere decir todo el día); si son días sueltos (sábado y martes, por ejemplo), como fechas sueltas.
Las horas vienen con zona horaria y se pasan a la hora de París.

Fuera también los servicios y trámites que la agenda mezcla con el ocio (permanencias, ayuda con el empleo o con
el ordenador, formación de asociaciones…).

En castellano: data/toulouse_es.json, mismo formato que data/burdeos_es.json (por el uid de OpenAgenda).
"""
import json
import os
import re
from datetime import timedelta

from . import src_burdeos as bx
from .util import event, http_json, norm, strip_html

NAME = "OpenAgenda Toulouse"
API = "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/exports/json"
HOME = "https://public.opendatasoft.com/explore/dataset/evenements-publics-openagenda/"
WINDOW = bx.WINDOW
PROVINCE_CODE = "FR31"  # Alto Garona (Francia)
CITY = "Toulouse"
ES_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "toulouse_es.json")
_ES = None

# Servicios y trámites (además de los de Burdeos)
_NOT_LEISURE = re.compile(r"\b(ecrivain public|aide numerique|coup de pouce numerique|trajectoire vers l.emploi|formation aux associations|"
                          r"permanences? d.ecoute|cafe des parents|ateliers inclusifs|installation de linux|repair cafe|cafe bricol|"
                          r"bavardages|atelier de conversation)\b")


def translations():
    global _ES
    if _ES is None:
        try:
            with open(ES_FILE, encoding="utf-8") as fh:
                _ES = json.load(fh)
        except (OSError, ValueError):
            _ES = {}
    return _ES


def sessions(r):
    """Comienzos de todas las sesiones, en hora de París y en orden."""
    t = r.get("timings")
    if isinstance(t, str):
        try:
            t = json.loads(t)
        except ValueError:
            t = []
    out = []
    for s in t or []:
        d = bx._local(s.get("begin")) if isinstance(s, dict) else None
        if d:
            out.append(d)
    return sorted(out)


def continuous(r, ss):
    """Exposición abierta casi a diario: lo dice el título, las palabras clave o el comienzo de la descripción, dura
    más de 3 días y hay sesión al menos 4 de cada 10 días (una visita guiada semanal a una exposición no lo es)."""
    first, last = ss[0].date(), ss[-1].date()
    span = (last - first).days
    if span <= 3:
        return False
    title = norm(r.get("title_fr") or "")
    head = norm(strip_html(r.get("description_fr") or ""))[:120]
    expo = bx._EXPO.search(title) or ((bx._EXPO.search(norm(" ".join(bx._keywords(r)))) or bx._EXPO.search(head))
                                      and not bx._NOT_CONTINUOUS.search(title))
    return bool(expo) and len({s.date() for s in ss}) >= 0.4 * (span + 1)


def plan_dates(r):
    """[(inicio, fin, hora, días sueltos o None)] con las sesiones del puente. Sin timings, las reglas de Burdeos."""
    ss = sessions(r)
    if not ss:
        return [(a, b, h, None) for a, b, h in bx.plan_dates(r)]
    first, last = ss[0].date(), ss[-1].date()
    if last < WINDOW[0] or first > WINDOW[1]:
        return []
    if continuous(r, ss):
        return [(first, last, "", None)]
    days = sorted({s.date() for s in ss if WINDOW[0] <= s.date() <= WINDOW[1]})
    if not days:
        return []
    hour = next(s for s in ss if s.date() == days[0]).strftime("%H:%M")
    if hour == "00:00":  # todo el día
        hour = ""
    consecutive = (days[-1] - days[0]).days == len(days) - 1
    return [(days[0], days[-1], hour, None if consecutive else [d.isoformat() for d in days])]


def to_events(rows):
    out = []
    for r in rows:
        title = strip_html(r.get("title_fr"), 200)
        nt = norm(title)
        if not title or bx._NOT_LEISURE.search(nt) or _NOT_LEISURE.search(nt):
            continue
        if bx._id(r.get("status")) in (4, 6) or bx._id(r.get("attendancemode")) == 2:  # aplazado, anulado, solo en línea
            continue
        if (r.get("location_countrycode") or "FR") != "FR" or norm(r.get("location_city")) != norm(CITY):
            continue
        dates = plan_dates(r)
        if not dates:
            continue
        kws = bx._keywords(r)
        desc = r.get("description_fr") or r.get("longdescription_fr") or ""
        geo = r.get("location_coordinates") or {}
        links = bx._links(r)
        url = (links[0] if links else "") or r.get("canonicalurl") or "https://openagenda.com/agendas/%s/events/%s" % (r.get("originagenda_uid"), r.get("uid"))
        price, free = bx.price_fr(r.get("conditions_fr"))
        category = bx.category_fr(title, kws, strip_html(desc), r.get("age_max"))  # con el francés, antes de traducir
        title, title_es, desc, price = bx.spanish(r.get("uid"), title, desc, price, table=translations())
        fam = re.search(r"\b(famille|familles|familial|jeune public|enfants?)\b", norm(" ".join(kws + [title])))
        for d0, d1, hour, loose in dates:
            ev = event(
                NAME, str(r.get("uid")), title, d0.isoformat(), end=d1.isoformat(), time=hour, description=desc, category=category,
                province_code=PROVINCE_CODE, city=CITY, venue=r.get("location_name"), address=r.get("location_address"),
                lat=geo.get("lat"), lon=geo.get("lon"), price=price, free=free, url=url,
                audience="Familias" if fam else "",
            )
            if ev:
                if loose:
                    ev["sessions"] = loose
                if title_es:
                    ev["title_es"] = title_es
                out.append(ev)
    return out


def fetch(log):
    a, b = WINDOW[0] - timedelta(days=1), WINDOW[1] + timedelta(days=1)  # margen por el paso de UTC a París
    where = 'location_city = "%s" and firstdate_begin <= "%sT23:59:59" and lastdate_end >= "%s"' % (CITY, b.isoformat(), a.isoformat())
    rows = http_json(API, params={"where": where, "lang": "fr"})
    out = to_events(rows if isinstance(rows, list) else [])
    log("%s: %d planes entre el %s y el %s (de %d en la agenda)" % (NAME, len(out), WINDOW[0], WINDOW[1], len(rows or [])))
    return out
