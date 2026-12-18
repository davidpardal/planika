#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Comprobación SEO de un sitio Planika ya generado (sin red).

    python3 tools/seo_check.py site [--site-url https://planikaapp.com]

Revisa: XML de los sitemaps, URLs absolutas HTTPS y sin duplicados, que cada URL del sitemap exista, sea
indexable y tenga canonical autorreferencial; robots.txt; enlaces internos rotos; JSON-LD que se pueda leer;
profundidad de clics desde la portada; títulos, descripciones y campos de los eventos. Sale con código 1 si encuentra errores.
"""
import argparse
import collections
import html
import json
import os
import posixpath
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime
from html.parser import HTMLParser
from urllib.parse import urlsplit

NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
_A = re.compile(r'<a\s[^>]*href="([^"]+)"')


_LASTMOD = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]))?")
_EVENT_TYPES = {"Event", "MusicEvent", "TheaterEvent", "ExhibitionEvent", "ScreeningEvent",
                "SportsEvent", "FoodEvent", "ChildrensEvent", "Festival", "EducationEvent"}


def valid_lastmod(value):
    """Fecha W3C o fecha y hora con zona. No admite sufijos, fechas imposibles ni semanas ISO."""
    if not _LASTMOD.fullmatch(value):
        return False
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False


class _Head(HTMLParser):
    """Lee la cabecera sin depender del orden de atributos ni del tipo de comillas."""
    def __init__(self):
        super().__init__()
        self.in_title = False
        self.title = ""
        self.description = ""
        self.canonical = None
        self.noindex = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self.in_title = True
        elif tag in ("meta", "link"):
            a = dict(attrs)
            name = (a.get("name") or "").lower()
            content = a.get("content") or ""
            if tag == "link" and "canonical" in (a.get("rel") or "").lower().split():
                self.canonical = a.get("href")
            elif tag == "meta" and name == "description":
                self.description = " ".join(content.split())
            elif tag == "meta" and name == "robots" and "noindex" in content.lower():
                self.noindex = True

    def handle_data(self, data):
        if self.in_title:
            self.title += data

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False


def _event_stats(node, counts):
    if isinstance(node, list):
        for item in node:
            _event_stats(item, counts)
    elif isinstance(node, dict):
        if "@graph" in node:
            _event_stats(node["@graph"], counts)
        kinds = node.get("@type")
        kinds = kinds if isinstance(kinds, list) else [kinds]
        if any(isinstance(k, str) and k in _EVENT_TYPES for k in kinds):
            counts["events_checked"] += 1
            for field in ("name", "startDate", "location", "image", "organizer", "performer", "offers"):
                if not node.get(field):
                    counts["event_missing_" + field] += 1


def _read(root, rel):
    with open(os.path.join(root, rel), encoding="utf-8") as fh:
        return fh.read()


def _sitemap_urls(root, site_url, errors):
    """Lee sitemap.xml (índice o lista) y devuelve [(loc, lastmod)]."""
    def parse(rel):
        try:
            return ET.fromstring(_read(root, rel).encode("utf-8"))
        except (OSError, ET.ParseError) as ex:
            errors.append("sitemap %s: no se puede leer (%s)" % (rel, ex))
            return None
    top = parse("sitemap.xml")
    if top is None:
        return []
    files = ["sitemap.xml"]
    if top.tag == NS + "sitemapindex":
        files = []
        for entry in top.findall(NS + "sitemap"):
            u = (entry.findtext(NS + "loc") or "").strip()
            lm = (entry.findtext(NS + "lastmod") or "").strip()
            if lm and not valid_lastmod(lm):
                errors.append("índice de sitemaps: %s sin lastmod válido" % u)
            if not u.startswith(site_url + "/") or ".." in u.split("/") or "\\" in u:
                errors.append("índice de sitemaps: %s no está en %s" % (u, site_url))
                continue
            files.append(urlsplit(u).path.lstrip("/"))
    out = []
    for rel in files:
        node = top if rel == "sitemap.xml" else parse(rel)
        if node is None:
            continue
        if node.tag != NS + "urlset":
            errors.append("sitemap %s: se esperaba urlset" % rel)
            continue
        for url in node.findall(NS + "url"):
            loc = (url.findtext(NS + "loc") or "").strip()
            lm = (url.findtext(NS + "lastmod") or "").strip()
            if not valid_lastmod(lm):
                errors.append("sitemap: %s sin lastmod válido" % loc)
            out.append((loc, lm))
    return out


def check(root, site_url="https://planikaapp.com"):
    errors, stats = [], {}
    pages = set()
    for dp, _, fs in os.walk(root):
        for f in fs:
            if f.endswith(".html"):
                rel = os.path.relpath(os.path.join(dp, f), root).replace(os.sep, "/")
                pages.add(rel)

    # ---- sitemaps
    urls = _sitemap_urls(root, site_url, errors)
    locs = [u for u, _ in urls]
    stats["sitemap_urls"] = len(locs)
    if not locs:
        errors.append("sitemap vacío")
    for u, n in collections.Counter(locs).items():
        if n > 1:
            errors.append("sitemap: URL repetida %s" % u)
    in_sitemap = set()
    for u in locs:
        if not u.startswith(site_url + "/"):
            errors.append("sitemap: URL que no es absoluta HTTPS del dominio: %s" % u)
            continue
        rel = urlsplit(u).path.lstrip("/") or "index.html"
        in_sitemap.add(rel)
        if rel not in pages:
            errors.append("sitemap: %s no existe en el sitio generado" % u)

    # ---- robots.txt
    try:
        robots = _read(root, "robots.txt")
        if "Sitemap: %s/sitemap.xml" % site_url not in robots:
            errors.append("robots.txt: no declara %s/sitemap.xml" % site_url)
        for line in robots.splitlines():
            if re.match(r"(?i)^disallow:\s*/\s*$", line):
                errors.append("robots.txt: bloquea todo el sitio")
            if re.match(r"(?i)^disallow:\s*/.*\.(css|js)", line):
                errors.append("robots.txt: bloquea CSS o JS (%s)" % line)
    except OSError:
        errors.append("robots.txt: no existe")

    # ---- páginas
    edges, info = {}, {}
    broken = collections.Counter()
    events = collections.Counter(events_checked=0)
    for rel in sorted(pages):
        s = _read(root, rel)
        head = _Head()
        head.feed(re.split(r"</head\s*>", s, maxsplit=1, flags=re.I)[0])
        head.close()
        info[rel] = {"can": head.canonical, "noindex": head.noindex,
                     "title": " ".join(head.title.split()), "description": head.description}
        for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', s, re.S):
            try:
                node = json.loads(block)
                if rel in in_sitemap and not head.noindex:
                    _event_stats(node, events)
            except ValueError as ex:
                errors.append("%s: JSON-LD no válido (%s)" % (rel, ex))
        out = set()
        for h in _A.findall(s):
            h = html.unescape(h)
            if h == site_url or h.startswith(site_url + "/"):
                h = "/" + h[len(site_url):].lstrip("/")
            elif re.match(r"^[a-z][a-z0-9+.-]*:", h, re.I) or h.startswith(("#", "//")):
                continue  # enlaces externos, mailto:, anclas
            elif "{{" in h or "{%" in h:
                continue  # etiqueta que rellena el servicio de envío (la baja del boletín: «{{ unsubscribe }}»)
            path = h.split("#")[0].split("?")[0]
            if path.startswith("/"):
                tgt = path.lstrip("/")
            else:
                tgt = posixpath.normpath(posixpath.join(posixpath.dirname(rel), path)) if path else rel
            if tgt in ("", "."):
                tgt = "index.html"
            elif tgt.endswith("/"):
                tgt += "index.html"
            if tgt.startswith(".."):
                broken[(rel, h)] += 1
            elif tgt not in pages and not os.path.exists(os.path.join(root, tgt)):
                broken[(rel, h)] += 1
            else:
                out.add(tgt)
        edges[rel] = out
    for (rel, h), _ in broken.items():
        errors.append("enlace roto en %s → %s" % (rel, h))
    for rel in in_sitemap:
        if rel in info:
            exp = site_url + "/" + ("" if rel == "index.html" else rel)
            if info[rel]["can"] != exp:
                errors.append("%s: canonical %s (debería ser %s)" % (rel, info[rel]["can"], exp))
            if info[rel]["noindex"]:
                errors.append("%s: está en el sitemap pero tiene noindex" % rel)
    for rel, i in info.items():
        if i["can"] and not i["can"].startswith(site_url + "/"):
            errors.append("%s: canonical fuera del dominio (%s)" % (rel, i["can"]))

    # ---- profundidad desde la portada y títulos
    depth = {"index.html": 0}
    queue = ["index.html"]
    for x in queue:
        for y in edges.get(x, ()):
            if y not in depth and y in pages:
                depth[y] = depth[x] + 1
                queue.append(y)
    unreachable = sorted(r for r in in_sitemap if r not in depth)
    if unreachable:
        errors.append("%d URLs del sitemap no se alcanzan con enlaces desde la portada (p. ej. %s)" % (len(unreachable), unreachable[0]))
    d = sorted(depth.get(r, 99) for r in in_sitemap)
    stats["depth_max"] = d[-1] if d else 0
    stats["depth_p90"] = d[int(len(d) * .9)] if d else 0
    stats["html_pages"] = len(pages)
    stats["noindex_pages"] = sum(1 for i in info.values() if i["noindex"])
    indexed = [info[r] for r in sorted(in_sitemap) if r in info and not info[r]["noindex"]]
    titles = collections.Counter(i["title"] for i in indexed)
    descriptions = collections.Counter(i["description"] for i in indexed)
    stats["missing_titles"] = titles[""]
    stats["duplicate_title_groups"] = sum(1 for t, n in titles.items() if t and n > 1)
    stats["titles_outside_30_70_chars"] = sum(n for t, n in titles.items() if t and not 30 <= len(t) <= 70)
    stats["missing_descriptions"] = descriptions[""]
    stats["short_meta_description_pages"] = sum(n for t, n in descriptions.items() if 0 < len(t) < 70)
    stats["long_meta_description_pages"] = sum(n for t, n in descriptions.items() if len(t) > 160)
    stats["duplicate_description_groups"] = sum(1 for t, n in descriptions.items() if t and n > 1)
    stats.update(events)
    for rel in sorted(in_sitemap):
        if rel in info and not info[rel]["title"]:
            errors.append("%s: página del sitemap sin título" % rel)
    return errors, stats


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("site", nargs="?", default="site")
    ap.add_argument("--site-url", default=os.environ.get("PLANIKA_SITE_URL") or "https://planikaapp.com")
    args = ap.parse_args()
    errors, stats = check(args.site, args.site_url.rstrip("/"))
    print("Comprobación SEO de %s" % args.site)
    for k, v in stats.items():
        print("  %s: %s" % (k, v))
    print("Las longitudes, duplicados y campos ausentes de eventos son orientativos.")
    for e in errors[:200]:
        print("ERROR " + e)
    if len(errors) > 200:
        print("… y %d errores más" % (len(errors) - 200))
    print("%d errores" % len(errors))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
