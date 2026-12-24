# -*- coding: utf-8 -*-
"""SEO técnico: criterio de calidad de las fichas, sitemaps con lastmod real y robots.txt.

- Las fichas con muy poca información (sin descripción, sin lugar, sin hora…) se publican igual para quien llega
  desde la app, pero con noindex,follow y fuera del sitemap: así Google dedica el rastreo a las páginas útiles.
- El lastmod de cada URL solo cambia cuando cambia su contenido. Se guarda entre ejecuciones en
  data/sitemap_state.json (huella del contenido y fecha del último cambio).
- sitemap.xml es un índice: un sitemap para las páginas de la web y otro (o varios) para las fichas,
  para poder ver por separado en Search Console qué se indexa de cada tipo.
"""
import hashlib
import json
import os
import re
from xml.sax.saxutils import escape as _xml

from datetime import datetime

from .util import iso, today

MIN_SCORE = 2          # puntuación mínima para que una ficha sea indexable
# Umbrales de indexación de landings (24/12/2026): (entrar a index, salir a noindex).
# Bajo el umbral la página se genera igual con noindex,follow y canonical autorreferencial,
# pero fuera del sitemap. Histéresis: una landing indexada solo pasa a noindex si cae bajo
# el umbral de salida durante HYSTERESIS_DAYS días seguidos (estado en data/seo_index_state.json).
THRESHOLDS = {
    "ciudad": (15, 6),
    "ciudad-categoria": (10, 5),
    "provincia-categoria": (10, 5),
    "ciudad-temporal-grande": (8, 3),   # hoy / fin de semana en grandes polos
    "ciudad-temporal": (5, 3),          # hoy / fin de semana en ciudades medias
    "provincia-temporal": (8, 3),
    "gratis": (5, 3),
    "experiencias-ciudad": (8, 4),
    "temporada": (10, 5),
}
HYSTERESIS_DAYS = 14


def index_state(path, count, state, day, kind):
    """¿Indexable esta landing hoy? Aplica umbral + histéresis y actualiza `state` en sitio.

    state: {ruta: {"i": 1/0 indexada, "n": último recuento, "d": último día visto,
                   "b": primer día seguido bajo el umbral de salida}}.
    Sin estado previo manda el umbral de entrada; ya indexada, se conserva hasta
    HYSTERESIS_DAYS días seguidos bajo el de salida. Entre ambos umbrales, sin cambios."""
    enter, exit_ = THRESHOLDS[kind]
    prev = state.get(path) or {}
    was = bool(prev.get("i"))
    below = prev.get("b")
    if count >= enter:
        now, below = True, None
    elif was and count >= exit_:
        now, below = True, None
    elif was:
        below = below or day
        try:
            elapsed = (datetime.strptime(day, "%Y-%m-%d") - datetime.strptime(below, "%Y-%m-%d")).days
        except ValueError:
            elapsed = 0
        now = elapsed < HYSTERESIS_DAYS
        if not now:
            below = None
    else:
        now, below = False, None
    rec = {"i": 1 if now else 0, "n": count, "d": day}
    if below:
        rec["b"] = below
    state[path] = rec
    return now


def save_index_state(path, state):
    if not path:
        return
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("{\n" + ",\n".join(json.dumps(k, ensure_ascii=False) + ":" +
                                      json.dumps(v, separators=(",", ":"), sort_keys=True)
                                      for k, v in sorted(state.items())) + "\n}\n")

SITEMAP_MAX = 45000    # por debajo del límite de 50.000 URL por archivo
_UPD = re.compile(r'<span class="upd">.*?</span>', re.S)


def quality_score(e):
    """Cuánta información útil tiene la ficha de un plan (0-6), solo con datos que vienen de la fuente."""
    d = len((e.get("description") or "").strip())
    s = 2 if d >= 120 else (1 if d >= 40 else 0)
    if e.get("venue") or e.get("address"):
        s += 1
    if e.get("time"):
        s += 1
    if re.match(r"^https?://", e.get("image") or "", re.I):
        s += 1
    if e.get("tickets_url") or e.get("price") or e.get("free"):
        s += 1
    return s


def is_indexable(e):
    return quality_score(e) >= MIN_SCORE


def digest(text):
    """Huella del contenido de una página; ignora los sellos de "actualizado el…" (<span class="upd">)."""
    return hashlib.sha1(_UPD.sub("", text).encode("utf-8")).hexdigest()[:12]


def load_state(path):
    if not path:
        return {}
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _urlset(site_url, urls):
    out = ['<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path, lastmod in urls:
        out.append("<url><loc>%s/%s</loc><lastmod>%s</lastmod></url>" % (site_url, _xml(path), lastmod))
    out.append("</urlset>\n")
    return "\n".join(out)


def write_sitemaps(site_dir, entries, site_url, state_path=None, day=None):
    """Escribe sitemap.xml (índice) y sitemap-<grupo>.xml.

    entries: lista de (ruta relativa, grupo, huella). La portada es la ruta "".
    Devuelve [(archivo, número de URL)]."""
    day = day or iso(today())
    old = load_state(state_path)
    state, groups = {}, {}
    for path, group, h in entries:
        if path in state:
            continue  # sin duplicados
        prev = old.get(path) or {}
        lastmod = prev.get("d") if prev.get("h") == h and prev.get("d") else day
        state[path] = {"h": h, "d": lastmod}
        groups.setdefault(group, []).append((path, lastmod))
    for fn in os.listdir(site_dir):
        if re.match(r"^sitemap-[a-z0-9-]+\.xml$", fn):
            os.remove(os.path.join(site_dir, fn))
    written, index = [], []
    for group, urls in groups.items():
        parts = [urls[i:i + SITEMAP_MAX] for i in range(0, len(urls), SITEMAP_MAX)]
        for n, chunk in enumerate(parts, 1):
            fn = "sitemap-%s.xml" % group if len(parts) == 1 else "sitemap-%s-%d.xml" % (group, n)
            with open(os.path.join(site_dir, fn), "w", encoding="utf-8") as fh:
                fh.write(_urlset(site_url, chunk))
            written.append((fn, len(chunk)))
            index.append((fn, max(lm for _, lm in chunk)))
    with open(os.path.join(site_dir, "sitemap.xml"), "w", encoding="utf-8") as fh:
        fh.write('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for fn, lastmod in index:
            fh.write("<sitemap><loc>%s/%s</loc><lastmod>%s</lastmod></sitemap>\n" % (site_url, fn, lastmod))
        fh.write("</sitemapindex>\n")
    if state_path:
        os.makedirs(os.path.dirname(state_path) or ".", exist_ok=True)
        # Una URL por línea: el commit diario del workflow solo cambia las líneas de las páginas que cambian.
        with open(state_path, "w", encoding="utf-8") as fh:
            fh.write("{\n" + ",\n".join(json.dumps(k, ensure_ascii=False) + ":" + json.dumps(v, separators=(",", ":"), sort_keys=True)
                                         for k, v in sorted(state.items())) + "\n}\n")
    return written


# Parámetros reales de la app (site/app.js): búsqueda, filtros, fechas, vista y sesión.
# No existen lat/lng/radio/desde/hasta: la geolocalización es estado JS y las fechas son from/to/dias.
FILTER_PARAMS = ("q", "ccaa", "prov", "city", "from", "to", "dias", "free", "tickets", "tod", "aud",
                 "pmax", "favs", "cat", "view", "e", "lang", "plan", "miplan", "add", "hazme", "near",
                 "su", "sx", "st", "tipo", "reserva", "utm_source", "utm_medium", "utm_campaign", "utm_content")


def robots_txt(site_url):
    # Ojo: no se bloquea ninguna ruta que deba leerse para detectar su noindex (landings bajo
    # umbral, fichas finas o caducadas, temporada fuera de fecha): esas se rastrean y se excluyen
    # por meta robots. Solo se corta lo privado y la navegación facetada con parámetros.
    lines = ["User-agent: *", "Allow: /",
             "# API: no es una página para buscadores. La zona privada lleva noindex y debe poder",
             "# rastrearse para que Google lo lea: bloquearla en robots impediría ver ese noindex.",
             "Disallow: /api/",
             "# Imágenes para Instagram (site/ig/): no son páginas para buscadores",
             "Disallow: /ig/",
             "# La app guarda búsqueda y filtros en parámetros sobre la misma página, que ya tiene",
             "# canonical a la portada: navegación facetada infinita, no hace falta rastrearla.",
             "Disallow: /?"]
    lines += ["Disallow: /*?%s=" % p for p in FILTER_PARAMS]
    lines += ["Disallow: /*&%s=" % p for p in FILTER_PARAMS]
    lines += ["", "Sitemap: %s/sitemap.xml" % site_url, ""]
    return "\n".join(lines)
