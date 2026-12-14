# -*- coding: utf-8 -*-
"""Agenda cultural municipal de Vitoria-Gasteiz con RSS de respaldo."""
import html
import json
import re
import time
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

from .classify import classify
from .util import event, http_json, http_text, iso, strip_html, today

NAME = "Ayuntamiento de Vitoria-Gasteiz"
URL = "https://www.vitoria-gasteiz.org/we001/was/rssAction.do?idioma=es&accion=actividadesCuadroMando&claveTema=&claveArea=38"
HOME = "https://www.vitoria-gasteiz.org/wb021/was/we001Action.do?idioma=es&accionWe001=ficha&accion=calMunicipales&claveArea=38"
MADRID = ZoneInfo("Europe/Madrid")
MAX_DAYS = 120  # actividades permanentes (aulas, clubes) fuera


def parse(text):
    groups = {}
    for item in re.findall(r"<item>(.*?)</item>", text, re.S):
        def tag(name):
            m = re.search(r"<%s[^>]*>(.*?)</%s>" % (name, name), item, re.S)
            return re.sub(r"<!\[CDATA\[|\]\]>", "", m.group(1)).strip() if m else ""
        guid, title, link = html.unescape(tag("guid")), html.unescape(tag("title")), html.unescape(tag("link"))
        try:
            dt = parsedate_to_datetime(tag("pubDate")).astimezone(MADRID)
        except (TypeError, ValueError):
            continue
        if not guid or not title:
            continue
        g = groups.setdefault(guid, {"title": title, "link": link, "dts": []})
        g["dts"].append(dt)
    out = []
    limit = iso(today() - timedelta(days=1))
    for guid, g in groups.items():
        first, last = min(g["dts"]), max(g["dts"])
        if last.strftime("%Y-%m-%d") < limit or (last - first).days > MAX_DAYS:
            continue
        multi = first.date() != last.date()
        ev = event(
            NAME, guid, g["title"], first.strftime("%Y-%m-%d"), end=last.strftime("%Y-%m-%d"),
            time="" if multi else first.strftime("%H:%M"), category=classify([], g["title"], ""),
            province_code="01", city="Vitoria-Gasteiz", url=g["link"] or HOME,
        )
        if ev:
            out.append(ev)
    return out


def fetch_rss(log, waits=(20, 60)):
    """El RSS solo trae las actividades del día: si la web municipal no responde a la primera, se insiste
    (con esperas largas) para no dejar Vitoria-Gasteiz sin planes hasta la siguiente actualización."""
    for i, wait in enumerate(tuple(waits) + (None,)):
        try:
            text = http_text(URL, encoding="utf-8", timeout=(30, 90))
            break
        except Exception as exc:  # noqa: BLE001
            if wait is None:
                raise
            log("%s: sin respuesta (%s), nuevo intento en %ds" % (NAME, exc.__class__.__name__, wait))
            time.sleep(wait)
    out = parse(text)
    log("%s: %d eventos" % (NAME, len(out)))
    return out


ORIGIN = "https://www.vitoria-gasteiz.org"
CALENDAR = ORIGIN + "/wb021/was/CalendarioServlet"
DETAIL_LIMIT = 15


def calendar_rows(first, last, log):
    def millis(day):
        return int(datetime.combine(day, datetime.min.time(), MADRID).timestamp() * 1000)

    params = dict(accion="buscar", idioma="es", claveArea=38, claveTema="", calendariosID=196,
                  t="", fd=millis(first), fh=millis(last))
    data = http_json(CALENDAR, params=params, timeout=(10, 25), retries=2)
    groups = [data[k] for k in ("actividades", "exposiciones")]
    if any(g.get("hayMasDatos") for g in groups):
        if first < last:
            mid = first + (last - first) // 2
            yield from calendar_rows(first, mid, log)
            yield from calendar_rows(mid + timedelta(days=1), last, log)
            return
        log("%s: calendario truncado el %s" % (NAME, first))
    for group in groups:
        for row in group["resultados"]:
            yield row, group is data["exposiciones"]


def details(page):
    info = {}
    for key, field in (("public", "audience"), ("lang", "language")):
        m = re.search(r'card-event__info-' + key + r'[^>]*>(.*?)</li>', page, re.S)
        if m:
            info[field] = strip_html(m[1], 60)
    price = re.search(r'<p>\s*Precio:\s*([^<]+)</p>', page)
    if price:
        info["price"] = strip_html(price[1], 80)
    link = re.search(r'<a [^>]*href="(https://[^"]+)"[^>]*>\s*Compra de entradas', page)
    if link:
        info["tickets_url"] = html.unescape(link[1])
    for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', page, re.S):
        try:
            item = json.loads(block)
        except ValueError:
            continue
        if isinstance(item, dict) and item.get("@type") == "Event":
            info["description"] = strip_html(item.get("description"), 220)
    return info


def build_events(rows, log):
    seen, cache, out = set(), {}, []
    for row, expo in rows:
        url = row.get("url") or ""
        title = row.get("titulo")
        if row.get("isCancelado") or not title or not url.startswith(ORIGIN + "/"):
            continue
        try:
            start = datetime.strptime(row["fechaInicio"], "%Y%m%d").date()
            end = datetime.strptime(row.get("fechaFin") or row["fechaInicio"], "%Y%m%d").date()
        except (KeyError, TypeError, ValueError):
            continue
        tm = row.get("horaInicio") or ""
        key = (url, iso(start), tm)
        if key in seen or end < start or (end - start).days > MAX_DAYS:
            continue
        seen.add(key)
        audience = row.get("destinatario") or ""
        kids = "infantil" in audience.lower()
        if kids and url not in cache and len(cache) < DETAIL_LIMIT:
            try:
                cache[url] = details(http_text(url, encoding="utf-8", retries=1, timeout=(5, 10)))
            except Exception as exc:
                cache[url] = {}
                log("%s: ficha incompleta (%s)" % (NAME, type(exc).__name__))
        extra = cache.get(url, {})
        language = extra.get("language") or {"eu": "Euskera", "es": "Castellano"}.get(row.get("idiomaCelebracion"))
        audience = extra.get("audience") or audience
        desc = ". ".join(x for x in (audience.rstrip("."), language, extra.get("description")) if x)
        image = row.get("imagen") or ""
        category = "infantil" if kids else "expos" if expo else classify([], title, "")
        ev = event(NAME, "|".join(key), title, iso(start), end=iso(end), time=tm, category=category,
                   province_code="01", city="Vitoria-Gasteiz", venue=row.get("localizacion"),
                   url=url, audience=audience, description=desc, price=extra.get("price") or "",
                   tickets_url=extra.get("tickets_url") or "",
                   image=ORIGIN + image if image.startswith("/docs/") else "")
        if ev:
            if language:
                ev["language"] = language
            out.append(ev)
    return out


def fetch(log, waits=(20, 60)):
    first = today()
    rows = []
    for offset in range(0, 28, 7):
        day = first + timedelta(days=offset)
        try:
            rows.extend(calendar_rows(day, day + timedelta(days=6), log))
        except Exception as exc:
            log("%s: semana del %s incompleta (%s)" % (NAME, day, type(exc).__name__))
    out = build_events(rows, log)
    if not any(e["start"] <= iso(first) <= e["end"] for e in out):
        try:
            out.extend(fetch_rss(log, waits))
        except Exception:
            if not out:
                raise
            log("%s: RSS no disponible" % NAME)
    log("%s: %d eventos" % (NAME, len(out)))
    return out
