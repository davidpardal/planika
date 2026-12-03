"""Pruebas en Chromium del mapa con Leaflet de verdad: sus capas y botones (z-index 400–1000) se quedan dentro de la caja
del mapa y no se pintan encima del menú lateral, de su velo, del botón «Menú», del idioma ni de la barra «Mi plan».

Leaflet se sirve desde tests/js/node_modules (npm install --no-save leaflet@1.9.4 leaflet.markercluster@1.5.3) en lugar
de cdnjs; los mosaicos de OpenStreetMap se sustituyen por uno liso dibujado aquí (la capa de mosaicos, a z-index 200,
también tiene que quedar dentro del mapa).

Uso: pip install playwright && python3 tests/js/e2e_mapa.py [carpeta para capturas]
"""
import os
import shutil
import struct
import sys
import tempfile
import threading
import zlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from agenda_fixture import agenda_plan, build_agenda_site, seed_script  # noqa: E402
from e2e_cuentas import free_port  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

NM = os.path.join(HERE, "node_modules")
LEAFLET = {  # lo que pide loadLeaflet() en app.js → el mismo fichero sin minificar
    "leaflet/1.9.4/leaflet.min.css": "leaflet/dist/leaflet.css",
    "leaflet/1.9.4/leaflet.min.js": "leaflet/dist/leaflet.js",
    "leaflet.markercluster/1.5.3/MarkerCluster.min.css": "leaflet.markercluster/dist/MarkerCluster.css",
    "leaflet.markercluster/1.5.3/MarkerCluster.Default.min.css": "leaflet.markercluster/dist/MarkerCluster.Default.css",
    "leaflet.markercluster/1.5.3/leaflet.markercluster.min.js": "leaflet.markercluster/dist/leaflet.markercluster.js",
}

# Qué elemento queda arriba en cada punto: True si es `sel` (o algo dentro de él)
TOP_IS = """([x, y, sel]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest(sel)); }"""
# Puntos de una rejilla dentro de la parte de `a` que tapa a `b`
# (`inset`: fracción que se deja en cada borde, para no caer en las esquinas redondeadas de los botones)
GRID = """([a, b, inset]) => {
  const r = document.querySelector(a).getBoundingClientRect(), m = document.querySelector(b).getBoundingClientRect();
  const dx = inset ? r.width * inset : 4, dy = inset ? r.height * inset : 4;
  const x0 = Math.max(r.left + dx, m.left + 4), x1 = Math.min(r.right - dx, m.right - 4),
        y0 = Math.max(r.top + dy, m.top + 4, 4), y1 = Math.min(r.bottom - dy, m.bottom - 4, innerHeight - 4), out = [];
  if (x1 <= x0 || y1 <= y0) return out;
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) out.push([x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * j / 6]);
  return out;
}"""
# Centro del elemento (en la ventana)
MID = """s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }"""

fails, errors = [], []


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


def tile_png():
    """Mosaico de 256×256 verde claro con una retícula, sin depender de Pillow."""
    rows = b"".join(b"\0" + b"".join((b"\xb6\xd9\xcf" if x % 64 == 0 or y % 64 == 0 else b"\xe3\xf1\xe9") for x in range(256))
                    for y in range(256))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 256, 256, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


TILE = tile_png()


def route(r):
    url = r.request.url
    if ".tile.openstreetmap.org/" in url:
        return r.fulfill(body=TILE, content_type="image/png")
    if "cdnjs.cloudflare.com/ajax/libs/" in url:
        rel = url.split("/ajax/libs/", 1)[1].split("?")[0]
        if rel in LEAFLET:
            ctype = "text/css" if rel.endswith(".css") else "application/javascript"
            return r.fulfill(path=os.path.join(NM, LEAFLET[rel]), content_type=ctype)
    return r.continue_() if "127.0.0.1" in url else r.abort()


def all_top(pg, points, sel):
    return [p for p in points if not pg.evaluate(TOP_IS, [p[0], p[1], sel])]


def run(b, port, ids, viewport, mobile, shots, tag):
    print("\n— %s (%dx%d)" % (tag, viewport["width"], viewport["height"]))
    ctx = b.new_context(viewport=viewport, is_mobile=mobile, has_touch=mobile, locale="es-ES")
    ctx.add_init_script(seed_script({"planika_plans": {"a": "p1", "p": [agenda_plan(ids)]}}))
    ctx.route("**/*", route)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto("http://127.0.0.1:%d/" % port)
    pg.wait_for_selector(".addplan", timeout=10000)
    pg.click("#view [data-view='map']")
    try:
        pg.wait_for_selector("#map .leaflet-control-zoom", timeout=10000)
        pg.wait_for_selector("#map .leaflet-marker-icon", timeout=10000)
        pg.wait_for_selector("#map .leaflet-tile-loaded", timeout=10000)
    except Exception:
        pass
    pg.wait_for_timeout(400)
    zs = pg.evaluate("""() => [...document.querySelectorAll('#map .leaflet-pane, #map .leaflet-top, #map .leaflet-bottom')]
                              .map(e => +getComputedStyle(e).zIndex || 0)""")
    check(zs and max(zs) >= 400, "Leaflet cargado de verdad en el mapa, con sus capas a z-index %s–%s" % (min(zs or [0]), max(zs or [0])))
    check(pg.locator("#map .leaflet-marker-icon").count() > 0, "y con los planes pintados como marcadores")

    # elementFromPoint se salta lo que tiene pointer-events: none (los mosaicos de Leaflet): para medir lo que se PINTA
    # encima, mientras se mide todo el mapa cuenta como tocable
    pg.add_style_tag(content="#map, #map * { pointer-events: auto !important; }")

    # Al bajar, el mapa pasa por debajo del botón «Menú» y del idioma (fijos arriba) y de la barra «Mi plan» (fija abajo)
    top = "() => { const m = document.getElementById('map'); scrollBy(0, m.getBoundingClientRect().top - 4); }"
    bottom = "() => { const m = document.getElementById('map'); scrollBy(0, m.getBoundingClientRect().bottom - innerHeight + 4); }"
    for sel, name, scroll in (("#menuBtn", "el botón «Menú»", top), (".lang-pill", "el selector de idioma", top),
                              ("#planBar", "la barra «Mi plan»", bottom)):
        pg.evaluate(scroll)
        pg.wait_for_timeout(250)
        if not pg.locator(sel).first.is_visible():
            check(False, "%s está a la vista" % name)
            continue
        over = pg.evaluate(GRID, [sel, "#map", 0.25])
        if not over:
            print("· %s no se cruza con el mapa en esta pantalla" % name)
            continue
        bad = all_top(pg, over, sel)
        check(over and not bad, "%s se ve encima del mapa al bajar (%d de %d puntos con el mapa encima)" % (name, len(bad), len(over)))
    pg.evaluate(top)
    pg.wait_for_timeout(250)

    # Con el menú abierto, nada del mapa por encima: ni capas, ni marcadores, ni los botones de zoom
    pg.evaluate("() => document.getElementById('menuBtn').click()")  # sin el arreglo, el «+» del mapa tapa el botón
    pg.wait_for_timeout(450)
    check(pg.is_visible("#sidemenu"), "se abre el menú lateral")
    over = pg.evaluate(GRID, ["#sidemenu", "#map", 0])
    bad = all_top(pg, over, "#sidemenu")
    check(over and not bad, "el menú tapa al mapa en toda la parte que se cruzan (%d de %d puntos con el mapa encima)" % (len(bad), len(over)))
    zoom = pg.evaluate(MID, "#map .leaflet-control-zoom")
    check(pg.evaluate(TOP_IS, [zoom[0], zoom[1], "#sidemenu, #menuVeil"]), "los botones +/− del mapa quedan debajo del menú o del velo")
    marks = pg.eval_on_selector_all("#map .leaflet-marker-icon", "e => e.map(x => { const r = x.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })")
    marks = [m for m in marks if 0 <= m[0] < viewport["width"] and 0 <= m[1] < viewport["height"]]
    bad = all_top(pg, marks, "#sidemenu, #menuVeil")
    check(marks and not bad, "ningún marcador asoma por encima del menú o del velo (%d de %d)" % (len(bad), len(marks)))
    veil = pg.evaluate(GRID, ["#menuVeil", "#map", 0])
    veil = [p for p in veil if not pg.evaluate(TOP_IS, [p[0], p[1], "#sidemenu"])]
    bad = all_top(pg, veil, "#menuVeil")
    check(veil and not bad, "fuera del menú, el velo oscurece también el mapa (%d de %d puntos sin velo)" % (len(bad), len(veil)))
    if shots:
        pg.screenshot(path=os.path.join(shots, "mapa-menu-%s.jpg" % tag), type="jpeg", quality=88)

    # Tocar el velo cierra el menú (antes el mapa se llevaba el toque) y el mapa sigue funcionando
    if veil:
        x, y = veil[len(veil) // 2]
        pg.mouse.click(x, y)
        pg.wait_for_timeout(450)
        check(pg.is_hidden("#sidemenu"), "tocar el velo sobre el mapa cierra el menú")
    z0 = pg.evaluate("() => document.querySelector('#map .leaflet-control-zoom-in') && document.querySelector('#map .leaflet-proxy') ? getComputedStyle(document.querySelector('#map .leaflet-proxy')).transform : ''")
    pg.click("#map .leaflet-control-zoom-in", timeout=5000)
    pg.wait_for_timeout(500)
    z1 = pg.evaluate("() => getComputedStyle(document.querySelector('#map .leaflet-proxy')).transform")
    check(z0 != z1, "con el menú cerrado, el «+» del mapa sigue haciendo zoom")
    ctx.close()


def main():
    shots = sys.argv[1] if len(sys.argv) > 1 else ""
    if shots:
        os.makedirs(shots, exist_ok=True)
    missing = [p for p in LEAFLET.values() if not os.path.exists(os.path.join(NM, p))]
    if missing:
        print("Falta Leaflet en tests/js/node_modules: cd tests/js && npm install --no-save leaflet@1.9.4 leaflet.markercluster@1.5.3")
        sys.exit(2)
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, "site")
    ids = build_agenda_site(site)
    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            run(b, port, ids, {"width": 390, "height": 844}, True, shots, "movil")
            run(b, port, ids, {"width": 1280, "height": 800}, False, shots, "escritorio")
            b.close()
    finally:
        httpd.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    print("\nErrores de JavaScript:", len(errors))
    for e in errors[:10]:
        print("  ", e)
    print("Fallos:", fails)
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
