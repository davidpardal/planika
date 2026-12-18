# -*- coding: utf-8 -*-
"""Madrid Destino: agenda turística de la ciudad de Madrid (esmadrid.com), con conciertos y grandes eventos."""
import re
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

from .classify import classify
from .util import PartialFeed, event, http_get, http_json, norm, parse_date, parse_time, strip_html

NAME = "esMADRID (agenda turística de Madrid)"
URL = "https://www.esmadrid.com/opendata/agenda_v1_es.xml"
HOME = "https://www.madridcitytourism.com/agenda"
CMS = "https://cms.madridcitytourism.com"
API = CMS + "/public/.rest/pexp/entitiesFiltered"
PAGE_SIZE, MAX_PAGES = 100, 30
CATS = {"musica": "musica", "teatro y danza": "escena", "exposiciones": "expos", "deporte": "deporte",
        "ferias": "gastro", "ninos": "infantil", "artes escenicas": "escena", "musical": "escena",
        "fiestas": "fiestas", "flamenco": "musica"}


def _txt(node, path):
    el = node.find(path) if node is not None else None
    return (el.text or "").strip() if el is not None else ""


def parse(xml_bytes):
    root = ET.fromstring(xml_bytes)
    out = []
    for s in root.iter("service"):
        basic, geo, extra = s.find("basicData"), s.find("geoData"), s.find("extradata")
        if basic is None or extra is None:
            continue
        starts, ends = [], []
        for rango in extra.iter("rango"):
            a, b = parse_date(_txt(rango, "inicio")), parse_date(_txt(rango, "fin"))
            if a:
                starts.append(a)
                ends.append(b or a)
        if not starts:
            continue
        start, end = min(starts), max(ends)
        items = {i.get("name"): (i.text or "") for i in extra.findall("item")}
        cats = [(i.text or "").strip() for i in extra.iter("item") if i.get("name") == "Categoria"]
        subs = [(i.text or "").strip() for i in extra.iter("item") if i.get("name") == "SubCategoria" and (i.text or "").strip() != "Otros"]
        title = _txt(basic, "title") or _txt(basic, "name")
        body = _txt(basic, "body")
        horario = strip_html(items.get("Horario"))
        m = re.search(r"Inicio:\s*([^.]*?\d{1,2}[:.]\d{2})", horario)
        tm = parse_time(m.group(1) if m else horario) if start == end else ""
        cat = next((CATS[norm(c)] for c in cats if norm(c) in CATS), None) or classify(cats + subs, title, body)
        ev = event(
            NAME, s.get("id"), title, start, end=end, time=tm, description=body, subtype=(subs or cats or [""])[0],
            category=cat, province_code="28", city="Madrid", venue=_txt(basic, "nombrert"),
            address=("Calle " + _txt(geo, "address")) if _txt(geo, "address")[:3].lower() in ("de ", "del") else _txt(geo, "address"),
            lat=_txt(geo, "latitude") or None, lon=_txt(geo, "longitude") or None,
            price=strip_html(re.split(r"</p>|<br\s*/?>", items.get("Servicios de pago") or "")[0], 80), url=_txt(basic, "web") or HOME,
            image=_txt(s, "multimedia/media/url"),
        )
        if ev:
            out.append(ev)
    return out


def _retired(item):
    return str(item.get("published")).lower() == "false" or item.get("eventStatus") in ("finished", "cancelled")


def parse_item(item, old=None):
    """Ficha pública de Madrid City Tourism. El UID iCalendar conserva el ID del XML anterior."""
    if not isinstance(item, dict) or item.get("@nodeType") != "event":
        return None
    if _retired(item):
        return None
    slug = item.get("slug")
    if not isinstance(slug, str) or not re.fullmatch(r"[\w-]+", slug):
        return None
    uid = re.search(r"^UID:pexp-(\d+)-", item.get("calendar") or "", re.M)
    title = item.get("title") or ""
    body = item.get("description") or item.get("metaDescription") or ""
    tags = [t["title"] for t in (item.get("subcategories") or []) if isinstance(t, dict) and t.get("title")]
    cat = next((CATS[norm(t)] for t in tags if norm(t) in CATS), None) or classify(tags, title, body)
    city = re.sub(r"\s+(?:\(Madrid\)|\d{5})$", "", (item.get("addressLocality") or "Madrid").strip()).strip("()")
    coords = item.get("coordinates")
    coords = coords if isinstance(coords, dict) else {}
    img = item.get("image")
    path = img.get("@link") if isinstance(img, dict) else ""
    ev = event(NAME, uid[1] if uid else slug, title, item.get("startDate"), end=item.get("endDate"),
                 category=cat, subtype=tags[0] if tags else "", description=body,
                 province_code="28", city=city, address=item.get("address"),
                 lat=coords.get("lat"), lon=coords.get("lon"), url=HOME + "/" + slug,
                 image=CMS + path if path and path.startswith("/public/dam/") else "")

    # Algunas fichas migradas perdieron el UID. Conserva sus favoritos si coinciden URL y periodo.
    # No arrastrar precios, horas ni enlaces antiguos al catálogo nuevo.
    if ev and old and ev["start"] <= old["end"] and old["start"] <= ev["end"]:
        if not uid:
            ev["id"] = old["id"]
        same_point = ev["lat"] is not None and ev["lon"] is not None and (ev["lat"], ev["lon"]) == (old.get("lat"), old.get("lon"))
        if ev["id"] == old["id"] and same_point and old.get("venue"):
            ev["venue"] = old["venue"]
    return ev


def fetch(log, previous=()):
    # La URL de datos abiertos antigua redirige a la portada HTML. La nueva agenda pagina por
    # registros recibidos, incluidos los caducados y los que aún no tienen fecha publicable.
    by_slug = {urlsplit(e["url"]).path.rstrip("/").split("/")[-1]: e for e in previous if e.get("url")}
    out, seen, retired = [], set(), set()
    offset = 0
    try:
        for _ in range(MAX_PAGES):
            data = http_json(API, params={"limit": PAGE_SIZE, "offset": offset, "entityTypes": "event", "lang": "es"},
                             retries=2, timeout=(15, 45))
            rows = data["results"]
            total = int(data["total"])
            if not isinstance(rows, list) or not rows or int(data["offset"]) != offset or total <= 0:
                raise ValueError("paginación inválida")
            before = len(seen)
            for item in rows:
                if not isinstance(item, dict) or not item.get("slug") or item["slug"] in seen:
                    continue
                seen.add(item["slug"])
                old = by_slug.get(item["slug"])
                if old and _retired(item):
                    retired.add(old["id"])
                ev = parse_item(item, old)
                if ev:
                    out.append(ev)
            if len(seen) == before:
                raise ValueError("página repetida o sin identificadores")
            offset += len(rows)
            if offset >= total:
                if not out or len(seen) < total:
                    raise ValueError("catálogo vacío o incompleto")
                log("%s: %d eventos de %d registros" % (NAME, len(out), offset))
                return out
        raise ValueError("se alcanzó el límite de páginas")
    except Exception as exc:
        if out or retired:
            raise PartialFeed("catálogo incompleto en el registro %d (%s)" % (offset, type(exc).__name__),
                              out, [NAME], excluded=retired) from exc
        log("%s: catálogo no disponible (%s), se prueba el XML anterior" % (NAME, exc))
        try:
            raw = http_get(URL, retries=1, timeout=(15, 45)).content
            legacy = parse(raw) if b"<html" not in raw[:1024].lower() else []
            if legacy:
                return legacy
        except Exception as fallback:
            log("%s: XML no disponible (%s)" % (NAME, type(fallback).__name__))
        raise
