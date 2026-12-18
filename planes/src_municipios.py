# -*- coding: utf-8 -*-
"""Agendas de ayuntamientos y diputaciones que publican sus eventos con la API pública de
«The Events Calendar» (WordPress): /wp-json/tribe/events/v1/events.

Para añadir un municipio basta una línea en SITES; comprobar antes que
https://<web>/wp-json/tribe/events/v1/events devuelve {"events": [...]}.
"""
import html
import re
from datetime import date

from .classify import classify
from .util import PartialFeed, event, http_json, iso, norm, today

NAME = "Agendas municipales"
HOME = "https://github.com/davidpardal/planika#fuentes"
# (nombre que se muestra como fuente, web, ciudad por defecto, código de provincia)
SITES = [
    ("Ayuntamiento de Mérida", "https://merida.es", "Mérida", "06"),
    ("Ayuntamiento de Teruel", "https://www.teruel.es", "Teruel", "44"),
    ("Ayuntamiento de Ejea de los Caballeros", "https://www.ejea.es", "Ejea de los Caballeros", "50"),
    ("Ayuntamiento de Siero", "https://www.ayto-siero.es", "Siero", "33"),
    ("Ayuntamiento de Puertollano", "https://www.puertollano.es", "Puertollano", "13"),
    ("Diputación de Albacete", "https://web.dipualba.es", "", "02"),
    ("Ayuntamiento de Elche", "https://www.elche.es", "Elche", "03"),
    ("Ayuntamiento de Orihuela", "https://www.orihuela.es", "Orihuela", "03"),
    ("Teatro Chapí de Villena", "https://www.teatrochapi.com", "Villena", "03"),
    ("Ajuntament de Torrent", "https://www.torrent.es", "Torrent", "46"),
    ("Ayuntamiento de Estepona", "https://www.estepona.es", "Estepona", "29"),
]
SOURCE_NAMES = [s[0] for s in SITES]
EMPTY_IS_VALID = True  # una respuesta correcta con cero eventos no debe resucitar planes retirados
PER_PAGE = 50
MAX_PAGES = 8
# Algunas agendas municipales cuelgan también avisos (ayudas, plazos de inscripción, bases de concursos) y
# programas de todo un curso: no son planes con fecha. Las exposiciones sí pueden durar hasta un año.
MAX_SPAN, MAX_SPAN_EXPO = 180, 365
_NOTICE = re.compile(r"^(subvenci|ayudas?\b|convocatoria|bases\b|abiert[oa]s? (el plazo|las? inscripci|la matricula)|"
                     r"plazo de (inscripci|matricula|solicitud)|inscripciones abiertas)")


def skip(title, cats, start, end):
    """Avisos que no son planes y lo que dura más de medio año (salvo exposiciones)."""
    t = norm(title)
    if _NOTICE.search(t):
        return True
    try:
        days = (date.fromisoformat(end[:10]) - date.fromisoformat(start[:10])).days
    except ValueError:
        return False
    expo = "exposici" in t or "expo " in t + " " or any("exposici" in norm(c) for c in cats)
    return days > (MAX_SPAN_EXPO if expo else MAX_SPAN)


def parse(label, rows, city, code, home=""):
    out = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        venue = r.get("venue") if isinstance(r.get("venue"), dict) else {}
        image = r.get("image") if isinstance(r.get("image"), dict) else {}
        cats = [html.unescape(str(c.get("name") or "")) for c in (r.get("categories") or []) if isinstance(c, dict)]
        start = str(r.get("start_date") or "")
        tm = "" if r.get("all_day") else start[11:16]
        title = html.unescape(str(r.get("title") or ""))
        if skip(title, cats, start, str(r.get("end_date") or start)):
            continue
        cost = html.unescape(str(r.get("cost") or ""))
        ev = event(
            label, r.get("global_id") or r.get("id"), title, start[:10], end=str(r.get("end_date") or "")[:10], time=tm,
            description=r.get("description") or r.get("excerpt"), subtype=cats[0] if cats else "",
            category=classify(cats, title, r.get("description")),
            province_code=code, city=html.unescape(str(venue.get("city") or "")) or city,
            venue=html.unescape(str(venue.get("venue") or "")), address=venue.get("address"),
            lat=venue.get("geo_lat"), lon=venue.get("geo_lng"), price=cost,
            url=r.get("url") or home, tickets_url=r.get("website") or "", image=image.get("url") or "",
        )
        if ev:
            out.append(ev)
    return out


def fetch_site(label, root, city, code):
    events = []
    for page in range(1, MAX_PAGES + 1):
        try:
            data = http_json(root + "/wp-json/tribe/events/v1/events",
                             params={"per_page": PER_PAGE, "page": page, "start_date": iso(today())},
                             retries=2, timeout=(15, 60))
            rows = data.get("events")
            if not isinstance(rows, list) or (not rows and (page > 1 or int(data.get("total") or 0) > 0)):
                raise ValueError("respuesta sin lista válida de eventos")
            events.extend(parse(label, rows, city, code, root))
            if page >= int(data.get("total_pages") or 1):
                return events
        except Exception as exc:
            raise PartialFeed("%s, página %d (%s)" % (label, page, type(exc).__name__), events, [label]) from exc
    raise PartialFeed("%s, límite de páginas" % label, events, [label])


def fetch(log):
    out, failed, details = [], [], []
    for label, root, city, code in SITES:
        try:
            out.extend(fetch_site(label, root, city, code))
        except PartialFeed as exc:
            failed.append(label)
            out.extend(exc.events)
            details.append(str(exc))
            log("%s: %s" % (NAME, exc))
    log("%s: %d eventos, %d de %d webs completas" % (NAME, len(out), len(SITES) - len(failed), len(SITES)))
    if failed:
        raise PartialFeed("; ".join(details), out, failed)
    return out
