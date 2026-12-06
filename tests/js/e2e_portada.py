"""Pruebas en Chromium de la portada: las cuatro entradas (Hoy, Fin de semana, Cerca de mí y Hazme un plan) llevan a
resultados reales y sus números coinciden con lo que sale al pulsarlas; ubicación concedida y denegada (con la
alternativa de escribir la localidad); idioma; la barra de Mi plan no tapa nada; sin desbordes de 320 a 1440 px;
H1, canonical y datos estructurados intactos.

Uso: pip install playwright && python3 tests/js/e2e_portada.py
"""
import json
import os
import re
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agenda_fixture import build_agenda_site, seed_script  # noqa: E402
from e2e_cuentas import free_port  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

fails, errors = [], []
VITORIA = {"latitude": 42.8467, "longitude": -2.6716}


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label.replace("\n", " "))
    if not ok:
        fails.append(label)


def first_int(text):
    m = re.search(r"\d[\d.]*", text or "")
    return int(m.group(0).replace(".", "")) if m else None


def main():
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, "site")
    build_agenda_site(site)
    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/" % port
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def new_page(width=390, height=844, mobile=True, geo=False, lang="es-ES"):
                kw = dict(viewport={"width": width, "height": height}, is_mobile=mobile, has_touch=mobile, locale=lang)
                if geo:
                    kw.update(geolocation=VITORIA, permissions=["geolocation"])
                ctx = b.new_context(**kw)
                ctx.add_init_script(seed_script({}))
                ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append(str(e)))
                return ctx, pg

            def ready(pg, path=""):
                pg.goto(url + path)
                pg.wait_for_selector(".addplan", timeout=10000)
                pg.wait_for_timeout(300)

            # ---- móvil: Hoy y Fin de semana
            ctx, pg = new_page()
            ready(pg)
            tiles = pg.eval_on_selector_all("#goGrid a[data-go]", "as => as.map(a => a.dataset.go)")
            check(tiles == ["today", "weekend", "near", "hazme"], "cuatro entradas en orden: %s" % tiles)
            box = pg.eval_on_selector("#goGrid", "g => { const r = g.getBoundingClientRect(); return [r.top, r.bottom]; }")
            check(box[1] < 844 - 80, "en el móvil las cuatro entradas se ven sin bajar (acaban en %d px)" % box[1])
            cols = pg.eval_on_selector("#goGrid", "g => getComputedStyle(g).gridTemplateColumns.split(' ').length")
            widths = pg.eval_on_selector_all("#goGrid a[data-go]", "as => as.map(a => a.getBoundingClientRect().width)")
            check(cols == 3 and widths[3] > 2.5 * widths[0],
                  "en el móvil, las tres pequeñas en fila y «Hazme un plan» a lo ancho, la más grande (%s)" % [round(w) for w in widths])
            for key, n_id in (("today", "#goTodayN"), ("weekend", "#goWeekendN")):
                want = first_int(pg.inner_text(n_id))
                pg.click("#goGrid [data-go='%s']" % key); pg.wait_for_timeout(500)
                got = first_int(pg.inner_text("#count"))
                on = pg.eval_on_selector_all("#quick button.on", "e => e.map(x => x.dataset.range)")
                check(want is not None and want == got and on == [key],
                      "«%s»: el número de la entrada (%s) es el de resultados al pulsarla (%s) y «Cuándo» lo marca %s" % (key, want, got, on))
                check(pg.get_attribute("#goGrid [data-go='%s']" % key, "aria-pressed") == "true", "«%s» queda marcada" % key)
                # Con un filtro más, el número de la entrada sigue a los resultados
                pg.click("#what a.chip[data-cat='musica']"); pg.wait_for_timeout(400)
                check(first_int(pg.inner_text(n_id)) == first_int(pg.inner_text("#count")),
                      "«%s» con «Conciertos»: la entrada (%s) y los resultados (%s) cambian juntos"
                      % (key, pg.inner_text(n_id), pg.inner_text("#count")))
                pg.click("#what a.chip[data-cat='musica']"); pg.wait_for_timeout(300)
                pg.click("#goGrid [data-go='%s']" % key); pg.wait_for_timeout(400)
                on = pg.eval_on_selector_all("#quick button.on", "e => e.map(x => x.dataset.range)")
                check(on == ["all"], "pulsar otra vez «%s» vuelve a «Todo» (%s)" % (key, on))
            # Cerca de mí sin ubicación: no da número inventado
            check(first_int(pg.inner_text("#goNearN")) is None, "sin ubicación, «Cerca de mí» no da número (%s)" % pg.inner_text("#goNearN"))
            # Hazme un plan: abre el motor de siempre
            pg.click("#goGrid [data-go='hazme']"); pg.wait_for_timeout(400)
            check(pg.evaluate("document.getElementById('expDlg').open"), "«Hazme un plan» abre el motor de planes")
            pg.click("#expClose"); pg.wait_for_timeout(200)
            # La barra de Mi plan no tapa el final de la página
            pg.evaluate("window.scrollTo(0, document.body.scrollHeight)"); pg.wait_for_timeout(300)
            gap = pg.evaluate("""() => { const bar = document.getElementById('planBar').getBoundingClientRect();
                const els = [...document.querySelectorAll('main > *, body > footer, nav.foot')].filter(e => e.offsetParent);
                const last = els[els.length - 1].getBoundingClientRect(); return bar.top - last.bottom; }""")
            check(gap >= 0, "la barra de Mi plan no tapa el final de la página (margen %d px)" % gap)
            ctx.close()

            # ---- menú inferior del móvil: Explorar, Mapa, Hazme plan, Guardados y Mi plan
            ctx, pg = new_page()
            ready(pg)
            tabs = pg.eval_on_selector_all("#planBar [data-tab], #planPill", "bs => bs.filter(b => b.offsetParent).map(b => b.dataset.tab || 'plan')")
            labels = pg.eval_on_selector_all("#planBar .tb-l", "ls => ls.filter(l => l.offsetParent).map(l => l.textContent.trim())")
            check(tabs == ["explore", "map", "hazme", "favs", "plan"] and labels == ["Explorar", "Mapa", "Hazme plan", "Guardados", "Mi plan"],
                  "menú inferior con cinco botones en orden: %s" % labels)
            check(pg.get_attribute("#planBar [data-tab='explore']", "aria-current") == "page", "al entrar, «Explorar» está marcado")
            fab = pg.eval_on_selector("#planBar .tb-fab", "f => { const r = f.getBoundingClientRect(); return [r.width, r.top]; }")
            bar = pg.eval_on_selector("#planBar", "b => b.getBoundingClientRect().top")
            check(fab[0] >= 54 and fab[1] < bar, "«Hazme plan» es el botón grande del centro y sobresale de la barra")
            pg.click("#planBar [data-tab='map']"); pg.wait_for_timeout(500)
            check(pg.is_visible("#mapView") and pg.get_attribute("#planBar [data-tab='map']", "aria-current") == "page", "«Mapa» abre el mapa y queda marcado")
            pg.click("#planBar [data-tab='favs']"); pg.wait_for_timeout(400)
            check(pg.is_visible(".toast") and "pulsa ☆" in pg.inner_text(".toast"), "«Guardados» sin favoritos explica cómo guardar")
            pg.click("#planBar [data-tab='explore']"); pg.wait_for_timeout(500)
            pg.locator("#list .card button.fav").first.click(); pg.wait_for_timeout(300)
            check(pg.inner_text("#tabFavN") == "1", "el número de «Guardados» sube al guardar un plan (%s)" % pg.inner_text("#tabFavN"))
            pg.click("#planBar [data-tab='favs']"); pg.wait_for_timeout(500)
            n_list = pg.eval_on_selector_all("#list .card", "c => c.length")
            check(pg.is_checked("#favs") and n_list == 1 and pg.get_attribute("#planBar [data-tab='favs']", "aria-current") == "page",
                  "«Guardados» enseña solo los favoritos (%d) y queda marcado" % n_list)
            pg.click("#planBar [data-tab='explore']"); pg.wait_for_timeout(500)
            check(not pg.is_checked("#favs") and pg.evaluate("scrollY") < 50, "«Explorar» quita el filtro de guardados y vuelve arriba")
            pg.locator("#list .card button.addplan").first.click(); pg.wait_for_timeout(400)
            if pg.locator("#pickDlg[open]").count():
                pg.locator("#pickList button").first.click(); pg.wait_for_timeout(300)
            check(pg.inner_text("#tabPlanN") == "1", "el número de «Mi plan» cuenta los planes del plan (%s)" % pg.inner_text("#tabPlanN"))
            pg.click("#planPill"); pg.wait_for_timeout(400)
            check(pg.evaluate("document.getElementById('planDlg').open"), "«Mi plan» abre tu plan")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
            pg.click("#planBar [data-tab='hazme']"); pg.wait_for_timeout(400)
            check(pg.evaluate("document.getElementById('expDlg').open"), "«Hazme plan» abre el motor")
            ctx.close()
            # En el ordenador sigue la barra de «Mi plan» de siempre, sin las pestañas
            ctx, pg = new_page(1280, 900, mobile=False)
            ready(pg)
            vis = pg.eval_on_selector_all("#planBar [data-tab]", "bs => bs.filter(b => b.offsetParent).length")
            check(vis == 0 and pg.is_visible("#planPillT"), "en el ordenador, la barra de «Mi plan» de siempre y sin pestañas")
            ctx.close()

            # ---- filtros compactos en el móvil: tres líneas y «Búsqueda avanzada» como hoja desde abajo
            ctx, pg = new_page()
            ready(pg)
            h_f = pg.eval_on_selector("section.filters", "f => f.getBoundingClientRect().height")
            check(h_f < 260 and pg.is_visible("#fltBtn") and not pg.is_visible("#adv") and not pg.is_visible(".filters-head"),
                  "móvil: el bloque de filtros ocupa %d px, con «Filtros» y sin «Búsqueda avanzada» a la vista" % h_f)
            row = pg.evaluate("""() => { const q = document.getElementById('quick').getBoundingClientRect(), w = document.getElementById('what').getBoundingClientRect();
                return [Math.round(q.top), Math.round(w.top)]; }""")
            check(abs(row[0] - row[1]) < 6, "móvil: «Cuándo» y «Qué» en la misma fila que se desliza (%s)" % row)
            pg.click("#fltBtn"); pg.wait_for_timeout(300)
            check(pg.is_visible("#adv") and pg.is_visible("#pmax") and pg.is_visible("#sheetPrefs #prefsBtn"),
                  "«Filtros» abre la hoja con todo (precio, distancia…) y «Guardar» dentro")
            pg.fill("#pmax", "10"); pg.dispatch_event("#pmax", "input"); pg.wait_for_timeout(300)
            pg.click("#sheetApply"); pg.wait_for_timeout(400)
            check(not pg.is_visible("#adv") and pg.inner_text("#fltN") == "1", "«Ver planes» cierra la hoja y «Filtros» cuenta 1 filtro (%s)" % pg.inner_text("#fltN"))
            pg.click("#quickMore"); pg.click("#quick [data-range='dates']"); pg.wait_for_timeout(300)
            check(pg.is_visible("#adv") and pg.evaluate("document.activeElement.id") == "from", "«Fechas…» abre la hoja en «Desde»")
            pg.click("#sheetClose"); pg.wait_for_timeout(200)
            check(not pg.is_visible("#adv"), "✕ cierra la hoja")
            check(pg.eval_on_selector_all("#view .vl", "v => v.filter(x => x.offsetParent).length") == 0 and pg.is_visible("#view [data-view='cal']"),
                  "móvil: Lista · Calendario · Mapa solo con iconos")
            check(pg.inner_text("#langCode").lower() == "es" and not pg.is_visible("#installWrap"), "móvil: idioma «ES» arriba e «Instalar» fuera de la portada")
            ctx.close()
            ctx, pg = new_page(1280, 900, mobile=False)
            ready(pg)
            check(not pg.is_visible("#fltBtn") and pg.is_visible("#adv > summary") and pg.is_visible(".filters-head #prefsBtn")
                  and pg.is_visible("#view .vl"), "ordenador: los filtros como siempre (Búsqueda avanzada, Guardar, Lista · Calendario · Mapa con texto)")
            ctx.close()

            # ---- ubicación concedida
            ctx, pg = new_page(geo=True)
            ready(pg)
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(800)
            check(pg.is_visible("#nearOn") and pg.get_attribute("#goGrid [data-go='near']", "aria-pressed") == "true",
                  "ubicación concedida: «Cerca de mí» activa y con la línea de distancia")
            n25 = first_int(pg.inner_text("#goNearN"))
            check(n25 is not None and n25 == first_int(pg.inner_text("#count")),
                  "«Cerca de mí» cuenta lo mismo que los resultados (%s / %s)" % (pg.inner_text("#goNearN"), pg.inner_text("#count")))
            pg.select_option("#nearRadius", "10"); pg.wait_for_timeout(400)
            check(pg.input_value("#radius") == "10" and first_int(pg.inner_text("#goNearN")) == first_int(pg.inner_text("#count"))
                  and "10 km" in pg.inner_text("#countCtx"),
                  "la distancia de la cabecera es la de «Búsqueda avanzada» y el número la sigue (%s · %s)"
                  % (pg.inner_text("#goNearN"), pg.inner_text("#countCtx")))
            pg.click("#nearOff"); pg.wait_for_timeout(400)
            check(pg.is_hidden("#nearLine") and pg.get_attribute("#goGrid [data-go='near']", "aria-pressed") == "false",
                  "«Quitar» deja de usar la ubicación")
            ctx.close()

            # ---- ubicación denegada: alternativa de escribir la localidad
            ctx, pg = new_page(geo=False)
            ready(pg)
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(1500)
            check(pg.is_visible("#nearFail"), "ubicación denegada: se ofrece escribir la localidad")
            pg.click("#nearManual"); pg.wait_for_timeout(600)
            check(pg.evaluate("document.activeElement && document.activeElement.id") == "where", "«Escribe tu localidad» lleva al campo «Dónde»")
            ctx.close()

            # ---- idioma
            ctx, pg = new_page(lang="eu-ES")
            ready(pg, "?lang=eu")
            txt = pg.eval_on_selector("#goGrid", "g => g.textContent")
            check("Gaur" in txt and "Hasi" in txt and "Asteburu honetarako planak" in txt, "en euskera, las entradas están traducidas")
            ctx.close()

            # ---- anchos: sin desbordes; escritorio en una fila de cuatro y la imagen al lado del texto
            for w, h in ((320, 640), (360, 740), (390, 844), (768, 1024), (1024, 768), (1280, 900), (1440, 900)):
                ctx, pg = new_page(w, h, mobile=w < 900)
                ready(pg)
                over = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
                check(over <= 0, "%d px: sin desbordar a lo ancho (%d)" % (w, over))
                if w >= 900:
                    cols = pg.eval_on_selector("#goGrid", "g => getComputedStyle(g).gridTemplateColumns.split(' ').length")
                    top = pg.eval_on_selector("#goGrid", "g => g.getBoundingClientRect().bottom")
                    widths = pg.eval_on_selector_all("#goGrid a[data-go]", "as => as.map(a => a.getBoundingClientRect().width)")
                    check(cols == 4 and top < h and widths[3] > 1.8 * widths[0],
                          "%d px: las cuatro en una fila con «Hazme un plan» la más ancha, visibles sin bajar" % w)
                # La marca es el logotipo (icono y nombre), visible en todos los anchos; sin imagen grande
                logo = pg.evaluate("""() => { const l = document.querySelector('.hero .logo').getBoundingClientRect();
                    const h = document.querySelector('.hero h1').getBoundingClientRect(); return [l.width, h.width, h.height]; }""")
                check(logo[0] >= 36 and logo[1] > 80 and logo[2] > 30 and not pg.query_selector(".hero-img"),
                      "%d px: se ve el logotipo de Planika (icono %d px, nombre %dx%d) y no hay imagen de cabecera" % (w, logo[0], logo[1], logo[2]))
                ctx.close()

            # ---- SEO de la portada
            ctx, pg = new_page(1280, 900, mobile=False)
            ready(pg)
            h1 = pg.eval_on_selector_all("h1", "e => e.map(x => x.textContent.trim())")
            canon = pg.get_attribute("link[rel=canonical]", "href")
            lds = pg.eval_on_selector_all("script[type='application/ld+json']", "e => e.map(x => x.textContent)")
            ok = True
            for t in lds:
                try:
                    json.loads(t)
                except ValueError:
                    ok = False
            check(h1 == ["Planika"] and canon and lds and ok, "un H1 «Planika», canonical y JSON-LD válido (%s, %s, %d)" % (h1, canon, len(lds)))
            ctx.close()
            b.close()
    finally:
        httpd.shutdown()
    if errors:
        print("Errores de JavaScript:", errors)
    print("\n%d fallos" % len(fails))
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
