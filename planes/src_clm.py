# -*- coding: utf-8 -*-
"""Agenda Cultural de Castilla-La Mancha (Junta, Consejería de Educación, Cultura y Deportes).

Reúne la programación de las cinco provincias: la Red de Artes Escénicas, museos, bibliotecas y lo que suben
ayuntamientos y asociaciones. No publica API ni datos abiertos (su rss.xml solo trae páginas de la web), así que
se lee el listado público de cada provincia (/albacete, /ciudadreal, /cuenca, /guadalajara, /toledo; unas veinte
tarjetas por página) y luego la ficha de cada plan, que trae la fecha («dd-mm-aaaa a dd-mm-aaaa»), la localidad,
el lugar con su dirección, el horario en texto libre, el precio, el tipo de actividad y las coordenadas del mapa.

Se descartan las «actividades permanentes» (sin fecha), las escolares y lo que dura más de medio año, salvo
exposiciones (hasta un año). Las imágenes no se usan hasta confirmar con la Junta que se pueden reutilizar.
"""
import html
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from .classify import classify
from .util import event, http_text, norm, parse_time

NAME = "Agenda Cultural de Castilla-La Mancha"
HOST = "https://agendacultural.castillalamancha.es"
HOME = HOST + "/"
# página del listado de cada provincia -> código de provincia
PROVINCES = [("albacete", "02"), ("ciudadreal", "13"), ("cuenca", "16"), ("guadalajara", "19"), ("toledo", "45")]
SLUGS = {slug for slug, _ in PROVINCES}
PROVINCE_NAMES = {"albacete": "Albacete", "ciudad real": "Ciudad Real", "cuenca": "Cuenca", "guadalajara": "Guadalajara",
                  "toledo": "Toledo"}
MAX_PAGES = 20  # por provincia; hoy cada una tiene cinco
WORKERS = 3
PAUSE = 0.3  # segundos entre peticiones de cada hilo, para no cargar el servidor
USE_IMAGES = False
MAX_SPAN, MAX_SPAN_EXPO = 180, 365
_SCHOOL = re.compile(r"\bescolar(es)?\b|centros educativos|para estudiantes|\bprimaria\b|\bsecundaria\b")
_DMY = re.compile(r"(\d{1,2})-(\d{1,2})-(\d{4})")
MONTHS = {"enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6, "julio": 7, "agosto": 8,
          "septiembre": 9, "setiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12}
_LONG = re.compile(r"(\d{1,2})\s+de\s+(%s)\s+de\s+(\d{4})" % "|".join(MONTHS), re.I)
_CARD = re.compile(r'<article[^>]*data-history-node-id="(\d+)"[^>]*about="(/[^"]+)"[^>]*node--type-actividad[^>]*>(.*?)</article>',
                   re.S)


def _text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def _field(page, name):
    """Texto del campo de Drupal «field--name-<name>» sin su etiqueta («Localidad», «Precio»…)."""
    m = re.search(r'<div[^>]*field--name-%s\b[^>]*>(.*?)</div>\s*</div>' % re.escape(name), page, re.S)
    if not m:
        return ""
    inner = re.sub(r'<div class="field__label[^"]*">.*?</div>', " ", m.group(1), flags=re.S)
    return _text(inner)


def dates(s):
    """«11-12-2026 a 12-12-2026» o «01 de Diciembre de 2026» -> fechas ISO de inicio y fin;
    «Actividad permanente» -> (None, None)."""
    found = ["%s-%02d-%02d" % (y, int(mo), int(d)) for d, mo, y in _DMY.findall(s or "")]
    found += ["%s-%02d-%02d" % (y, MONTHS[mo.lower()], int(d)) for d, mo, y in _LONG.findall(s or "")]
    if not found:
        return None, None
    return found[0], found[-1]


def city_name(s):
    """«Toledo (capital)» -> «Toledo»."""
    return re.sub(r"\s*\(capital\)\s*$", "", (s or "").strip(), flags=re.I)


def parse_cards(page):
    """Tarjetas de una página del listado -> [{nid, path, city, start, end}]."""
    out = []
    for nid, path, body in _CARD.findall(page):
        if path.strip("/") in SLUGS:  # la cabecera de la página de la provincia también es un nodo
            continue
        start, end = dates(_field(body, "field-fecha-actividad"))
        out.append({"nid": nid, "path": path, "city": city_name(_field(body, "field-localidad-actividad")),
                    "start": start, "end": end})
    return out


def has_next(page, n):
    return ('href="?page=%d"' % (n + 1)) in page


def coords(page):
    m = re.search(r'<script[^>]*data-drupal-selector="drupal-settings-json"[^>]*>(.*?)</script>', page, re.S)
    if not m:
        return None, None
    try:
        settings = json.loads(m.group(1))
    except ValueError:
        return None, None
    for mp in (settings.get("leaflet") or {}).values():
        for f in mp.get("features") or []:
            if f.get("lat") not in (None, "") and f.get("lon") not in (None, ""):
                return f["lat"], f["lon"]
    return None, None


def parse_detail(page):
    title = re.search(r'<h1 class="article__title">(.*?)</h1>', page, re.S)
    desc = re.search(r'<meta name="description" content="([^"]*)"', page)
    city = city_name(_field(page, "field-localidad-actividad"))
    venue = _field(page, "field-lugar-actividad")
    # «Teatro Circo de Albacete, Albacete»: la localidad ya va aparte
    # «Teatro Circo de Albacete, Albacete» o «Casa de la Cultura, Elche de la Sierra, Albacete»: localidad y
    # provincia ya van aparte
    for drop in (PROVINCE_NAMES.get(norm(venue.rpartition(",")[2]), ""), city):
        head, sep, tail = venue.rpartition(",")
        if sep and drop and norm(tail) == norm(drop):
            venue = head.strip()
    lat, lon = coords(page)
    img = re.search(r'field--name-field-image.*?data-srcset="([^" ]+)', page, re.S)
    return {
        "title": _text(title.group(1)) if title else "",
        "description": html.unescape(desc.group(1)) if desc else "",
        "dates": _field(page, "field-fecha-actividad"),
        "city": city,
        "venue": venue,
        "address": _field(page, "field-direccion-actividad"),
        "when": _field(page, "field-horario2-actividad"),
        "price": re.sub(r"^\s*Entrada general:\s*", "", _field(page, "field-precio2-actividad")),
        "type": _field(page, "field-tipo-actividad"),
        "audience": _field(page, "field-publico-actividad"),
        "lat": lat, "lon": lon,
        "image": (HOST + img.group(1)) if img and img.group(1).startswith("/") else "",
    }


def skip(title, kind, start, end):
    """Lo que no es un plan con fecha para el público: sin fecha, escolar o de más de medio año."""
    if not start:
        return True
    if _SCHOOL.search(norm(title)):
        return True
    expo = "exposici" in norm(kind) or "exposici" in norm(title)
    return (date.fromisoformat(end) - date.fromisoformat(start)).days > (MAX_SPAN_EXPO if expo else MAX_SPAN)


def to_event(card, d, code):
    start, end = dates(d["dates"])
    if not start:  # la ficha sin fecha legible: vale la de la tarjeta
        start, end = card["start"], card["end"]
    if skip(d["title"], d["type"], start, end):
        return None
    short = (date.fromisoformat(end) - date.fromisoformat(start)).days <= 3
    return event(
        NAME, card["nid"], d["title"], start, end=end,
        time=parse_time(d["when"]) if short else "",
        description=d["description"], subtype=d["type"],
        category=classify([d["type"]], d["title"], d["description"], d["audience"]), audience=d["audience"],
        province_code=code, city=d["city"] or card["city"], venue=d["venue"], address=d["address"],
        lat=d["lat"], lon=d["lon"], price=d["price"], url=HOST + card["path"],
        image=d["image"] if USE_IMAGES else "",
    )


def _get(url):
    text = http_text(url, retries=3, timeout=(15, 60))
    time.sleep(PAUSE)
    return text


def fetch(log):
    cards = {}  # path -> (card, código de provincia)
    for slug, code in PROVINCES:
        for n in range(MAX_PAGES):
            page = _get(HOST + "/" + slug + ("?page=%d" % n if n else ""))
            found = parse_cards(page)
            for c in found:
                cards.setdefault(c["path"], (c, code))
            if not found or not has_next(page, n):
                break
    if not cards:
        raise RuntimeError("el listado no trae tarjetas: ¿ha cambiado la web?")
    todo = [(c, code) for c, code in cards.values() if c["start"]]  # las permanentes ni se abren

    def detail(job):
        card, code = job
        try:
            return to_event(card, parse_detail(_get(HOST + card["path"])), code)
        except Exception:  # noqa: BLE001 - una ficha caída no tira las demás
            return False

    with ThreadPoolExecutor(WORKERS) as ex:
        res = list(ex.map(detail, todo))
    out = [e for e in res if e]
    failed = sum(1 for e in res if e is False)
    log("%s: %d planes de %d tarjetas (%d sin fecha o descartados, %d fichas sin respuesta)"
        % (NAME, len(out), len(cards), len(cards) - len(out) - failed, failed))
    if failed and not out:
        raise RuntimeError("ninguna ficha ha respondido")
    return out
