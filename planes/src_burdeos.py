# -*- coding: utf-8 -*-
"""Burdeos (Francia): agenda de Bordeaux Métropole (OpenAgenda) del 5 al 8 de diciembre de 2026.

Fuente temporal y acotada a esas fechas (puente de diciembre). Datos abiertos de Bordeaux Métropole, conjunto
«Agenda Bordeaux Métropole» (met_agenda), que reúne los agendas OpenAgenda de las 28 comunas de la metrópoli.

La fuente da la primera y la última sesión de cada plan, no las intermedias. Para no anunciar fechas que no
constan:
- planes de hasta 4 días: se publican tal cual (del primer al último día);
- exposiciones continuas: se publican con su periodo completo («hasta el …»);
- el resto (talleres, cursos o espectáculos que se repiten «certains mercredis», etc.) solo si su primera o su
  última sesión cae entre el 5 y el 8 de diciembre, y solo ese día.
Las horas vienen en UTC y se pasan a la hora de París.

En castellano: data/burdeos_es.json tiene la traducción de título, descripción y precio de cada plan (por su uid de
OpenAgenda). Solo se aplica si el texto en francés sigue siendo el mismo que se tradujo; si la agenda lo cambia o
añade planes nuevos, salen en francés hasta que se traduzcan.
"""
import json
import os
import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from .classify import classify
from .util import event, http_json, norm, strip_html

NAME = "Agenda de Bordeaux Métropole (OpenAgenda)"
API = "https://opendata.bordeaux-metropole.fr/api/explore/v2.1/catalog/datasets/met_agenda/exports/json"
HOME = "https://opendata.bordeaux-metropole.fr/explore/dataset/met_agenda/"
WINDOW = (date(2026, 12, 5), date(2026, 12, 8))
PROVINCE_CODE = "FR33"  # Gironda (Francia)
PARIS = ZoneInfo("Europe/Paris")
CITY_ES = {"bordeaux": "Burdeos"}
ES_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "burdeos_es.json")
_ES = None


def translations():
    global _ES
    if _ES is None:
        try:
            with open(ES_FILE, encoding="utf-8") as fh:
                _ES = json.load(fh)
        except (OSError, ValueError):
            _ES = {}
    return _ES


def spanish(uid, title, desc, price, table=None):
    """(título, título en castellano o "", descripción, precio) con la traducción guardada si el francés no ha cambiado.
    Si solo cambian signos («Monet ! Monet !» → «¡Monet! ¡Monet!»), se corrige el título sin repetir el original.
    table: otra tabla de traducciones con el mismo formato (Toulouse); por defecto, la de Burdeos."""
    tr = (translations() if table is None else table).get(str(uid))
    if not tr or norm(tr.get("fr")) != norm(title):
        return title, "", desc, price
    title_es = tr["es"] if norm(tr["es"]) != norm(title) else ""
    if not title_es:
        title = tr["es"] or title
    if norm(tr.get("fr_desc"))[:50] == norm(strip_html(desc))[:50]:
        desc = tr.get("es_desc") or ""
    if tr.get("fr_price") == price:
        price = tr.get("es_price") or ""
    return title, title_es, desc, price

_RECURRING = re.compile(r"\b(certains|chaque|tous les|toutes les|les (lundis|mardis|mercredis|jeudis|vendredis|samedis|dimanches))\b| et \d")
_EXPO = re.compile(r"\b(expo|exposition|exposicion|exhibition)\b")
# Trámites y avisos municipales que la agenda mezcla con el ocio
_NOT_LEISURE = re.compile(r"\b(conseil (municipal|de metropole|communautaire)|appel a (projets|candidatures)|recherche d.emploi|"
                          r"insalubre|permanence|reunion publique|enquete publique|don du sang|collecte de|entreprise|"
                          r"entrepreneur|emploi|broyage|dechets verts|devenez benevole)\b")
# Visitas, talleres o cursos sobre una exposición: tienen sesiones sueltas, no están abiertos todos los días
_NOT_CONTINUOUS = re.compile(r"^(visite|visites|atelier|ateliers|cours|stage|conference|rencontre|lecture|projection)\b")
# Tipos de plan en francés (el clasificador general está pensado para castellano, catalán y euskera)
_FR_RULES = [
    ("infantil", r"\b(enfants?|famille|familles|familial|jeune public|bebes?|tout.petits|marionnettes?|conte|contes|kids)\b"),
    ("navidad", r"\b(noel|marche de noel|fetes de fin d.annee|pere noel|calendrier de l.avent|sapin)\b"),
    ("cine", r"\b(cinema|cine|film|films|projection|court.metrage|documentaire)\b"),
    ("deporte", r"\b(sport|sportif|match|rugby|football|basket|handball|course a pied|marathon|trail|natation|patinage|petanque)\b"),
    ("escena", r"\b(theatre|danse|spectacle|opera|cirque|humour|one man show|comedie|ballet|improvisation|cabaret|magie)\b"),
    ("musica", r"\b(concert|concerts|musique|jazz|piano|orchestre|chorale|recital|chanson|chansons|dj|symphoni|rock|electro|rap|lyrique)\b"),
    ("expos", r"\b(expo|exposition|musee|galerie|vernissage|photographie|peinture|sculpture|oeuvres?)\b"),
    ("gastro", r"\b(marche|degustation|vins?|gastronom|brocante|salon|foire|vide.grenier|oenolog|portes ouvertes)\b"),
    ("fiestas", r"\b(fete|festival|carnaval|bal|guinguette)\b"),
    ("naturaleza", r"\b(visite|visites|balade|randonnee|promenade|nature|jardin|parc|velo|patrimoine)\b"),
    ("charlas", r"\b(conference|atelier|ateliers|rencontre|lecture|lecteurs|litteraire|livres?|bd|bibliotheque|mediatheque|"
                r"debat|cours|formation|dictee|club|numerique|jeux|jeu|scrabble|echecs|puzzles?)\b"),
]
_FR_COMPILED = [(k, re.compile(rx)) for k, rx in _FR_RULES]


def _local(s):
    """'2026-12-05T19:00:00+00:00' -> datetime en hora de París."""
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).astimezone(PARIS)
    except ValueError:
        return None


def _id(field):
    """Los campos status y attendancemode llegan como JSON {"id": n, "label": {...}}."""
    if isinstance(field, dict):
        return field.get("id")
    try:
        return json.loads(field).get("id")
    except (TypeError, ValueError, AttributeError):
        return None


def _keywords(r):
    kw = r.get("keywords_fr")
    if isinstance(kw, str):
        try:
            kw = json.loads(kw)
        except ValueError:
            kw = [kw]
    return [str(k) for k in (kw or [])]


def _links(r):
    links = r.get("links")
    if isinstance(links, str):
        try:
            links = json.loads(links)
        except ValueError:
            links = []
    out = []
    for item in links or []:
        u = item.get("link") if isinstance(item, dict) else item
        if isinstance(u, str) and re.match(r"^https?://", u):
            out.append(u)
    return out


_FREE = re.compile(r"\b(gratuit|gratuite|entree (libre|gratuite)|acces libre)\b")
_PAID = re.compile(r"\d\s?(€|eur\b|euros?\b)", re.I)


def price_fr(conditions):
    """(precio corto para la etiqueta, gratis). Las condiciones suelen ser largas: se queda la primera tarifa."""
    full = strip_html(conditions or "")
    n = norm(full)
    free = bool(_FREE.search(n)) and not _PAID.search(full)
    first = re.split(r"\s[/;|]\s|\s?[|]\s?|\n|\.\s|\s-\s", full.strip(" -•"), maxsplit=1)[0].strip(" -•:;,.")
    if len(first) > 40:
        first = first[:38].rsplit(" ", 1)[0] + "…"
    return first, free


def category_fr(title, keywords, description, age_max=None):
    if age_max not in (None, "") and str(age_max).isdigit() and 0 < int(age_max) <= 12:
        return "infantil"
    text = norm(" ".join([title] + keywords))
    for key, rx in _FR_COMPILED:
        if rx.search(text):
            return key
    text2 = norm(description)[:300]
    for key, rx in _FR_COMPILED:
        if rx.search(text2):
            return key
    return classify(keywords, title, description)


def _in_window(d):
    return WINDOW[0] <= d <= WINDOW[1]


def plan_dates(r):
    """[(inicio, fin, hora)] que se pueden anunciar sin inventar fechas (ver la cabecera del módulo)."""
    first, last = _local(r.get("firstdate_begin")), _local(r.get("lastdate_begin") or r.get("lastdate_end"))
    if not first or not last:
        return []
    d0, d1 = first.date(), max(last.date(), first.date())
    hour = first.strftime("%H:%M")
    if d1 < WINDOW[0] or d0 > WINDOW[1]:
        return []
    dr = norm(r.get("daterange_fr") or "")
    recurring = bool(_RECURRING.search(dr))
    if (d1 - d0).days <= 3:
        return [(d0, d1, hour)]
    title = norm(r.get("title_fr") or "")
    expo = _EXPO.search(title) or (_EXPO.search(norm(" ".join(_keywords(r)))) and not _NOT_CONTINUOUS.search(title))
    if expo and not recurring:
        return [(d0, d1, "")]
    out = []
    if _in_window(d0):
        out.append((d0, d0, hour))
    if _in_window(d1) and d1 != d0:
        out.append((d1, d1, last.strftime("%H:%M")))
    return out


def to_events(rows):
    out = []
    for r in rows:
        title = strip_html(r.get("title_fr"), 200)
        if not title or _NOT_LEISURE.search(norm(title)):
            continue
        if _id(r.get("status")) in (4, 6) or _id(r.get("attendancemode")) == 2:  # aplazado, anulado, solo en línea
            continue
        if (r.get("location_countrycode") or "FR") != "FR":
            continue
        dates = plan_dates(r)
        if not dates:
            continue
        kws = _keywords(r)
        desc = r.get("description_fr") or r.get("longdescription_fr") or ""
        city = r.get("location_city") or "Bordeaux"
        city = CITY_ES.get(norm(city), city)
        geo = r.get("location_coordinates") or {}
        links = _links(r)
        url = links[0] if links else "https://openagenda.com/agendas/%s/events/%s" % (r.get("originagenda_uid"), r.get("uid"))
        price, free = price_fr(r.get("conditions_fr"))
        category = category_fr(title, kws, strip_html(desc), r.get("age_max"))  # con el francés, antes de traducir
        title, title_es, desc, price = spanish(r.get("uid"), title, desc, price)
        fam = re.search(r"\b(famille|familles|familial|jeune public|enfants?)\b", norm(" ".join(kws + [title])))
        for d0, d1, hour in dates:
            ev = event(
                NAME, "%s|%s" % (r.get("uid"), d0.isoformat() if len(dates) > 1 else ""), title, d0.isoformat(),
                end=d1.isoformat(), time=hour, description=desc, category=category,
                province_code=PROVINCE_CODE, city=city, venue=r.get("location_name"), address=r.get("location_address"),
                lat=geo.get("lat"), lon=geo.get("lon"), price=price, free=free, url=url,
                audience="Familias" if fam else "",
            )
            if ev:
                if title_es:
                    ev["title_es"] = title_es
                out.append(ev)
    return out


def fetch(log):
    a, b = WINDOW[0] - timedelta(days=1), WINDOW[1] + timedelta(days=1)  # margen por el paso de UTC a París
    where = "firstdate_begin <= '%sT23:59:59' and lastdate_end >= '%s'" % (b.isoformat(), a.isoformat())
    rows = http_json(API, params={"where": where, "lang": "fr"})
    out = to_events(rows if isinstance(rows, list) else [])
    log("%s: %d planes entre el %s y el %s (de %d en la agenda)" % (NAME, len(out), WINDOW[0], WINDOW[1], len(rows or [])))
    return out
