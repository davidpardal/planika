"""Pruebas en Chromium de la portada: las cuatro entradas (Hoy, Fin de semana, Cerca de mí y Hazme un plan) llevan a
resultados reales y sus números coinciden con lo que sale al pulsarlas; el orden de la portada (Hoy, Fin de semana,
Hazme un plan, el buscador, Destacados y la lista); la ubicación con sus estados exclusivos (sin pedir, pidiendo,
activa, denegada, error, no disponible y manual), el doble toque, el cambio de permiso, la recarga y la localidad
escrita a mano; Destacados solo con los aprobados de pago; la lista: España primero, variedad de fuentes y series, sin
caducados ni duplicados, y lo de fuera disponible y marcado (con su idioma si no está traducido); la línea
«Actualizado …» y su cifra; los filtros que se deslizan; «☰ Menú» que no tapa; el menú de abajo de 320 a 430 px; idioma; la barra de Mi plan no tapa nada; sin desbordes de 320 a
1440 px; H1, canonical y datos estructurados intactos.

Uso: pip install playwright && python3 tests/js/e2e_portada.py
"""
import json
import os
import re
import sys
import tempfile
import threading
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agenda_fixture import build_agenda_site, build_portada_site, days, seed_script  # noqa: E402
from e2e_cuentas import free_port  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

fails, errors = [], []
VITORIA = {"latitude": 42.8467, "longitude": -2.6716}
# Geolocalización simulada que se controla desde la prueba: window.__geo = {calls, mode: ok|denied|timeout, delay}
FAKE_GEO = """(() => { window.__geo = { calls: 0, mode: 'ok', delay: 400 };
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(ok, ko) {
    const g = window.__geo, m = g.mode; g.calls++;
    setTimeout(() => m === 'ok' ? ok({ coords: { latitude: 42.8467, longitude: -2.6716, accuracy: 20 } })
                                : ko({ code: m === 'denied' ? 1 : 3, message: m }), g.delay); } } }); })();"""
# Permiso simulado que la prueba puede cambiar (como al tocar los ajustes del navegador): window.__setPerm('denied')
FAKE_PERM = """(() => { const st = { state: 'prompt', onchange: null };
  navigator.permissions.query = (d) => d && d.name === 'geolocation' ? Promise.resolve(st) : Promise.reject(new Error('x'));
  window.__setPerm = (v) => { st.state = v; if (st.onchange) st.onchange(); }; })();"""
NO_GEO = "Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });"
STATES = "['nearWait', 'nearOn', 'nearFail'].filter(id => { const e = document.getElementById(id); return e && e.offsetParent !== null; })"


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
    ids = build_agenda_site(site)
    d0 = days()[0]
    site2 = os.path.join(tmp, "site2")
    ids2 = build_portada_site(site2)

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    servers = []
    for d in (site, site2):
        port = free_port()
        h = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=d))
        threading.Thread(target=h.serve_forever, daemon=True).start()
        servers.append((h, "http://127.0.0.1:%d/" % port))
    httpd, url = servers[0]
    url2 = servers[1][1]
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def new_page(width=390, height=844, mobile=True, geo=False, lang="es-ES", init=(), tz=None):
                kw = dict(viewport={"width": width, "height": height}, is_mobile=mobile, has_touch=mobile, locale=lang)
                if tz:
                    kw["timezone_id"] = tz
                if geo:
                    kw.update(geolocation=VITORIA, permissions=["geolocation"])
                ctx = b.new_context(**kw)
                ctx.add_init_script(seed_script({}))
                for js in init:
                    ctx.add_init_script(js)
                ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append(str(e)))
                return ctx, pg

            def ready(pg, path="", base=None):
                pg.goto((base or url) + path)
                pg.wait_for_selector(".addplan", timeout=10000)
                pg.wait_for_timeout(300)

            # Avisos locales: solo las altas que encajan con la ciudad y la categoría guardadas.
            ctx, pg = new_page()
            ready(pg, "?prov=01&city=Vitoria-Gasteiz&cat=musica")
            pg.click("#fltBtn"); pg.click("#prefsBtn"); pg.click("[data-prefs=news]")
            pg.evaluate("""ids => {
                const key = 'planika_seen_plans';
                const seen = JSON.parse(localStorage.getItem(key));
                localStorage.setItem(key, JSON.stringify(seen.filter(x => !ids.includes(x))));
            }""", [ids["jazz"], ids["mercado"]])
            ready(pg)
            pg.click("#planNews summary")
            check(pg.locator("#planNews li").count() == 1 and "Jam session" in pg.inner_text("#planNews"),
                  "los avisos respetan las preferencias guardadas")
            pg.click("#planNews button")
            ready(pg)
            check(pg.is_hidden("#planNews"), "las novedades leídas no se repiten")
            pg.click("#fltBtn"); pg.click("#prefsBtn"); pg.click("[data-prefs=news]")
            check(pg.evaluate("localStorage.getItem('planika_seen_plans') === null"), "desactivar borra la lista local")
            ctx.close()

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
                pg.click("#goGrid [data-go='%s']" % key); pg.wait_for_timeout(400)
                # Con un filtro más, el número de la entrada sigue a los resultados (el chip se esconde si no hay
                # conciertos en ese rango, así que se marca antes de volver a entrar en el rango)
                pg.click("#what a.chip[data-cat='musica']"); pg.wait_for_timeout(300)
                pg.click("#goGrid [data-go='%s']" % key); pg.wait_for_timeout(400)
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

            # ---- menú inferior del móvil: Explorar, Calendario, Hazme plan, Guardados y Mi plan
            ctx, pg = new_page()
            ready(pg)
            tabs = pg.eval_on_selector_all("#planBar [data-tab], #planPill", "bs => bs.filter(b => b.offsetParent).map(b => b.dataset.tab || 'plan')")
            labels = pg.eval_on_selector_all("#planBar .tb-l", "ls => ls.filter(l => l.offsetParent).map(l => l.textContent.trim())")
            check(tabs == ["explore", "cal", "hazme", "favs", "plan"] and labels == ["Explorar", "Calendario", "Hazme plan", "Guardados", "Mis planes"],
                  "menú inferior con cinco botones en orden: %s" % labels)
            check(pg.get_attribute("#planBar [data-tab='explore']", "aria-current") == "page", "al entrar, «Explorar» está marcado")
            fab = pg.eval_on_selector("#planBar .tb-fab", "f => { const r = f.getBoundingClientRect(); return [r.width, r.top]; }")
            bar = pg.eval_on_selector("#planBar", "b => b.getBoundingClientRect().top")
            check(fab[0] >= 54 and fab[1] < bar, "«Hazme plan» es el botón grande del centro y sobresale de la barra")
            pg.click("#planBar [data-tab='cal']"); pg.wait_for_timeout(500)
            check(pg.is_visible("#calendar") and pg.get_attribute("#planBar [data-tab='cal']", "aria-current") == "page", "«Calendario» abre el calendario y queda marcado")
            pg.click("#planBar [data-tab='favs']"); pg.wait_for_timeout(400)
            check("Aún no tienes guardados: pulsa ☆ en un plan" in pg.inner_text("#list"), "«Guardados» sin favoritos explica cómo guardar")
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
            # El número cuenta planes (los de «Mis planes» que no han pasado), no lo que hay dentro de cada uno
            ayer = (date.today() - timedelta(days=1)).isoformat()
            hace5 = (date.today() - timedelta(days=5)).isoformat()
            padel = {"id": "p9", "n": "BQV Padel Tournament", "lk": True, "i": [],
                     "o": [{"d": d0, "t": "10:00", "x": "Partido"}, {"d": d0, "t": "13:00", "x": "Comida"}]}
            pasado = {"id": "p7", "n": "Plan del puente pasado", "i": [[ids["mercado"], hace5]], "o": [{"d": ayer, "t": "10:00", "x": "Desayuno"}]}
            otro = {"id": "p6", "n": "Cena", "i": [[ids["concierto"], d0]], "o": []}
            for plans, want, what in (([padel], "1", "un plan con 2 planes propios"), ([padel, pasado], "1", "un plan vigente y uno pasado"),
                                      ([padel, pasado, otro], "2", "dos planes vigentes")):
                store = {"a": "p9", "p": plans}
                ctx2, pg2 = new_page(init=["localStorage.setItem('planika_plans', %s);" % json.dumps(json.dumps(store))])
                ready(pg2)
                got = (pg2.inner_text("#tabPlanN"), pg2.inner_text("#menuPlanCount"))
                check(got == (want, want), "«Mi plan» cuenta planes: %s → %s (abajo y en el menú: %s)" % (what, want, got))
                ctx2.close()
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

            # Un rechazo puntual permite reintentar. Algunas versiones de Chromium sin interfaz
            # empiezan ya bloqueadas (denied). Ese otro estado se comprueba por separado abajo.
            ctx, pg = new_page(init=[FAKE_PERM, FAKE_GEO + " window.__geo.mode = 'denied';"])
            ready(pg)
            check(pg.get_attribute("#nearLine", "data-geo") == "idle" and pg.is_hidden("#nearLine"), "al entrar: sin pedir la ubicación y sin mensajes")
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(1500)
            vis = pg.evaluate(STATES)
            check(pg.get_attribute("#nearLine", "data-geo") == "denied" and vis == ["nearFail"] and pg.is_visible("#nearManual"),
                  "ubicación denegada: un solo mensaje (%s) y se ofrece escribir la localidad" % vis)
            check("permiso" in pg.inner_text("#nearMsg") and pg.inner_text("#goNearN") == "Escribe tu localidad",
                  "el mensaje dice qué ha pasado y «Cerca de mí» invita a escribir la localidad (%s)" % pg.inner_text("#nearMsg"))
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(800)
            check(pg.evaluate("__geo.calls") == 1, "tras el «no», otro toque en «Cerca de mí» no vuelve a preguntar (%d peticiones)" % pg.evaluate("__geo.calls"))
            pg.click("#nearRetry"); pg.wait_for_timeout(1200)
            check(pg.evaluate("__geo.calls") == 2 and pg.evaluate(STATES) == ["nearFail"], "«Reintentar» sí vuelve a preguntar (es un toque de la persona)")
            pg.click("#nearManual"); pg.wait_for_timeout(600)
            check(pg.evaluate("document.activeElement && document.activeElement.id") == "where" and pg.is_hidden("#nearLine"),
                  "«Escribe tu localidad» lleva al campo de localidad y quita el aviso")
            ready(pg, "?near=1")  # recargar con el enlace «Cerca de mí» en la misma pestaña
            check(pg.evaluate("__geo.calls") == 0 and pg.evaluate(STATES) == ["nearFail"],
                  "al recargar con ?near=1 tras el «no», no se pregunta otra vez y se explica (%d peticiones)" % pg.evaluate("__geo.calls"))
            ctx.close()

            # ---- los seis estados, de uno en uno: nunca dos mensajes a la vez
            ctx, pg = new_page(init=[FAKE_GEO, FAKE_PERM])
            ready(pg)
            pg.evaluate("__geo.delay = 1500")
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(150)
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(150)  # doble toque mientras espera
            check(pg.get_attribute("#nearLine", "data-geo") == "requesting" and pg.evaluate(STATES) == ["nearWait"]
                  and "Buscando" in pg.inner_text("#goNearN") and pg.evaluate("__geo.calls") == 1,
                  "pidiendo: solo «Buscando tu ubicación…», nada de «Usando» todavía, y el doble toque no pide dos veces")
            pg.wait_for_timeout(1800)
            check(pg.get_attribute("#nearLine", "data-geo") == "on" and pg.evaluate(STATES) == ["nearOn"]
                  and first_int(pg.inner_text("#goNearN")) is not None, "activa: solo «Usando tu ubicación» y el número de planes cerca")
            pg.click("#nearToday")
            check(pg.get_attribute("#nearToday", "aria-pressed") == "true" and pg.is_visible("#nearOn"),
                  "Hoy cerca de mí mantiene la ubicación y aplica el filtro de hoy")
            pg.click("#nearToday")
            pg.evaluate("__setPerm('denied')"); pg.wait_for_timeout(400)
            check(pg.get_attribute("#nearLine", "data-geo") == "denied" and pg.evaluate(STATES) == ["nearFail"]
                  and "bloqueada" in pg.inner_text("#nearMsg") and pg.is_hidden("#nearRetry")
                  and pg.get_attribute("#goGrid [data-go='near']", "aria-pressed") == "false",
                  "si se bloquea en el navegador, se deja de usar y lo dice (sin «Reintentar», que no serviría)")
            pg.evaluate("__setPerm('prompt')"); pg.wait_for_timeout(300)
            check(pg.get_attribute("#nearLine", "data-geo") == "idle" and pg.is_hidden("#nearLine"), "si se vuelve a permitir, queda como al principio")
            pg.evaluate("__geo.mode = 'timeout'; __geo.delay = 200")
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(700)
            check(pg.get_attribute("#nearLine", "data-geo") == "error" and pg.evaluate(STATES) == ["nearFail"] and pg.is_visible("#nearRetry"),
                  "error (tiempo agotado): un solo mensaje y «Reintentar»")
            pg.evaluate("__geo.mode = 'ok'")
            pg.click("#nearRetry"); pg.wait_for_timeout(700)
            check(pg.evaluate(STATES) == ["nearOn"], "«Reintentar» tras el error: activa")
            pg.click("#nearOff"); pg.wait_for_timeout(300)
            pg.evaluate("__geo.delay = 1500")
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(200)
            pg.click("#nearCancel"); pg.wait_for_timeout(1700)
            check(pg.get_attribute("#nearLine", "data-geo") == "idle" and pg.is_hidden("#nearLine") and pg.evaluate("__geo.calls") >= 3,
                  "«Cancelar» mientras espera: la respuesta que llega después se ignora")
            ctx.close()
            ctx, pg = new_page(init=[NO_GEO])
            ready(pg)
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(400)
            check(pg.get_attribute("#nearLine", "data-geo") == "unavailable" and pg.evaluate(STATES) == ["nearFail"]
                  and pg.is_visible("#nearManual") and pg.is_hidden("#nearRetry"), "no disponible: lo dice y ofrece escribir la localidad")
            ctx.close()

            # ---- la localidad escrita a mano no se pisa sin avisar
            ctx, pg = new_page(init=[FAKE_GEO, FAKE_PERM])
            ready(pg, "?prov=01&near=1")  # enlace automático con un lugar elegido: no lo toca
            pg.wait_for_timeout(800)
            check(pg.input_value("#where") == "Álava" and pg.get_attribute("#nearLine", "data-geo") == "manual",
                  "una petición automática (?near=1) no sustituye la localidad elegida (%s)" % pg.input_value("#where"))
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(900)
            toast = pg.inner_text(".toast") if pg.is_visible(".toast") else ""
            check(pg.input_value("#where") == "" and pg.evaluate(STATES) == ["nearOn"] and "en lugar de" in toast,
                  "pulsar «Cerca de mí» sustituye la localidad, con aviso («%s»)" % toast)
            pg.fill("#where", "Vitor"); pg.wait_for_timeout(300); pg.keyboard.press("Enter"); pg.wait_for_timeout(500)
            check(pg.input_value("#where") == "Vitoria-Gasteiz" and pg.get_attribute("#nearLine", "data-geo") == "manual"
                  and pg.get_attribute("#goGrid [data-go='near']", "aria-pressed") == "false",
                  "elegir una localidad deja de usar la ubicación (%s)" % pg.input_value("#where"))
            ctx.close()

            # ---- con ubicación: Cerca de mí, el mapa y Hazme un plan siguen funcionando
            ctx, pg = new_page(geo=True)
            ready(pg)
            pg.click("#goGrid [data-go='near']"); pg.wait_for_timeout(900)
            dists = pg.eval_on_selector_all("#list .card .badge.dist", "b => b.map(x => parseFloat(x.textContent.replace(/[^0-9.,]/g, '').replace(',', '.')))")
            check(dists and dists == sorted(dists), "«Cerca de mí»: la lista, de más cerca a más lejos (%s)" % dists[:5])
            pg.click("#view [data-view='map']"); pg.wait_for_timeout(500)
            check(pg.is_visible("#mapView") and pg.get_attribute("#nearLine", "data-geo") == "on", "el mapa se abre con la ubicación activa")
            pg.click("#planBar [data-tab='explore']"); pg.wait_for_timeout(400)
            pg.click("#goGrid [data-go='hazme']"); pg.wait_for_timeout(400)
            geo_opt = pg.eval_on_selector_all("#expWhere option", "o => o.map(x => x.value)")
            check(pg.evaluate("document.getElementById('expDlg').open") and "geo" in geo_opt, "«Hazme un plan» ofrece «Cerca de mí» con la ubicación")
            ctx.close()

            # ---- línea «Actualizado …»: pasada la medianoche, «ayer», el intervalo desde hoy y con año; misma cifra que la lista
            ctx, pg = new_page()
            ready(pg)
            upd, d_from, d_to = pg.evaluate("[PLANES_CORE.updated_at, PLANES_CORE.from, PLANES_CORE.to]")
            ctx.close()
            next_day = (date.fromisoformat(upd[:10]) + timedelta(days=1)).isoformat()
            off = datetime.fromisoformat(next_day + "T00:30").replace(tzinfo=ZoneInfo("Europe/Madrid")).strftime("%z")
            clock = "%sT00:30:00%s:%s" % (next_day, off[:3], off[3:])
            fmt_js = """d => { const f = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
                const p = d.split('-'); return f.format(new Date(+p[0], +p[1] - 1, +p[2])); }"""
            metas = {}
            for tz in ("Europe/Madrid", "Atlantic/Canary"):
                ctx, pg = new_page(tz=tz)
                pg.clock.install(time=clock)
                ready(pg)
                metas[tz] = pg.inner_text("#meta")
                if tz == "Europe/Madrid":
                    fmt = pg.evaluate(fmt_js, next_day)
                    n_meta = first_int(metas[tz].split("·")[1]) if "·" in metas[tz] else None
                    n_list = first_int(pg.inner_text("#count"))
                    check(metas[tz].startswith("Actualizado ayer a las %d:%s" % (int(upd[11:13]), upd[14:16])) and ("del " + fmt) in metas[tz],
                          "pasada la medianoche: «ayer» y el intervalo empieza hoy, no el día que se generaron los datos («%s»)" % metas[tz])
                    year_ok = d_to[:4] == next_day[:4] or metas[tz].rstrip().endswith(d_to[:4])
                    check(year_ok, "el final del intervalo lleva el año si no es el de hoy (%s → «%s»)" % (d_to, metas[tz].split(" al ")[-1]))
                    check(n_meta == n_list and n_meta, "la cifra de la línea es la misma que la de la lista (%s y %s)" % (n_meta, n_list))
                ctx.close()
            h_mad = int(metas["Europe/Madrid"].split("a las ")[1].split(":")[0])
            h_can = int(metas["Atlantic/Canary"].split("a las ")[1].split(":")[0])
            check((h_mad - h_can) % 24 == 1 and "hoy" in metas["Atlantic/Canary"],
                  "en Canarias, la hora de la actualización en su hora (%d:.. frente a %d:.. en Madrid) y su «hoy»" % (h_can, h_mad))

            # ---- filtros que se deslizan en el móvil: la flecha avisa de que hay más, los trae y desaparece al final
            for w, h in ((320, 640), (390, 844), (430, 932)):
                ctx, pg = new_page(w, h)
                ready(pg)
                st = pg.evaluate("""() => { const l = document.querySelector('.chipline'), m = document.getElementById('chipMore');
                    const a = m.getBoundingClientRect(), r = l.getBoundingClientRect();
                    return [l.scrollWidth > l.clientWidth + 8, getComputedStyle(m).visibility, Math.round(r.right - a.right)]; }""")
                check(st[0] and st[1] == "visible" and abs(st[2]) <= 2, "%d px: hay más filtros y la flecha › lo dice, pegada al borde (%s)" % (w, st))
                pg.hover(".chipline #quick"); pg.mouse.wheel(160, 0); pg.wait_for_timeout(500)
                left = pg.evaluate("document.querySelector('.chipline').scrollLeft")
                pg.click("#chipMore"); pg.wait_for_timeout(1000)
                left2 = pg.evaluate("document.querySelector('.chipline').scrollLeft")
                check(left > 40 and left2 > left, "%d px: deslizar y la flecha mueven la fila (%d, %d)" % (w, left, left2))
                pg.evaluate("document.querySelector('.chipline').scrollLeft = 1e6"); pg.wait_for_timeout(300)
                end = pg.evaluate("""() => { const l = document.querySelector('.chipline').getBoundingClientRect(), b = document.getElementById('moreTypes').getBoundingClientRect();
                    return [getComputedStyle(document.getElementById('chipMore')).visibility, b.right <= l.right + 1 && b.left >= l.left]; }""")
                check(end == ["hidden", True], "%d px: al final no hay flecha y el último filtro se ve entero (%s)" % (w, end))
                pg.click("#moreTypes"); pg.wait_for_timeout(400)
                check(pg.evaluate("document.body.classList.contains('adv-sheet')"), "%d px: el último filtro («Más tipos») se puede pulsar" % w)
                pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
                ctx.close()
            ctx, pg = new_page(1280, 900, mobile=False)
            ready(pg)
            check(pg.evaluate("getComputedStyle(document.getElementById('chipMore')).display") == "none"
                  and pg.evaluate("(l => l.scrollWidth <= l.clientWidth + 1)(document.querySelector('.chipline'))"),
                  "ordenador: los filtros como siempre, sin flecha ni desplazamiento")
            ctx.close()

            # ---- «☰ Menú» y el idioma no tapan el contenido al bajar; vuelven al subir
            ctx, pg = new_page()
            ready(pg)
            pg.evaluate("window.scrollTo(0, document.querySelector('section.filters').getBoundingClientRect().top + scrollY - 5)"); pg.wait_for_timeout(500)
            hid = pg.evaluate("[document.body.classList.contains('chrome-up'), document.getElementById('menuBtn').getBoundingClientRect().bottom, document.querySelector('.lang-pill').getBoundingClientRect().bottom]")
            top_hit = pg.evaluate("(r => document.elementFromPoint(r.right - 20, r.top + 20).closest('section.filters') !== null)(document.querySelector('section.filters').getBoundingClientRect())")
            check(hid[1] <= 0 and hid[2] <= 0 and top_hit, "al bajar, ☰ y el idioma se apartan y el buscador queda a la vista (%s)" % hid)
            pg.mouse.wheel(0, -300); pg.wait_for_timeout(500)
            check(pg.evaluate("document.getElementById('menuBtn').getBoundingClientRect().top") >= 0, "al subir, vuelven")
            ctx.close()

            # ---- menú de abajo: los números no se cortan (2 cifras) en varios anchos
            store = {"a": "q0", "p": [{"id": "q%d" % k, "n": "Plan %d" % k, "i": [], "o": [{"d": d0, "t": "10:00", "x": "Plan propio"}]} for k in range(12)]}
            for w, h in ((320, 640), (390, 844), (430, 932)):
                ctx, pg = new_page(w, h, init=["localStorage.setItem('planika_plans', %s);" % json.dumps(json.dumps(store))])
                ready(pg)
                bd = pg.evaluate("""() => { const e = document.getElementById('tabPlanN'), r = e.getBoundingClientRect(), bar = document.getElementById('planBar').getBoundingClientRect();
                    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    return [e.textContent, r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, hit === e, e.scrollWidth <= e.clientWidth + 1,
                            [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), Math.round(bar.top), innerWidth]]; }""")
                check(bd[:4] == ["12", True, True, True], "%d px: el número de «Mi plan» (12) se ve entero (%s)" % (w, bd))
                over = pg.evaluate("""() => { const r = [...document.querySelectorAll('#planBar .tb-l')].filter(x => x.offsetParent).map(x => x.getBoundingClientRect());
                    return r.slice(1).filter((b, k) => b.left < r[k].right - 0.5).length + r.filter(b => b.left < 0 || b.right > innerWidth).length; }""")
                check(over == 0, "%d px: las cinco etiquetas de abajo caben sin pisarse" % w)
                pg.evaluate("window.scrollTo(0, document.body.scrollHeight)"); pg.wait_for_timeout(300)
                gap = pg.evaluate("""() => { const bar = document.getElementById('planBar').getBoundingClientRect().top;
                    const els = [...document.querySelectorAll('footer *, .foot *')].filter(x => x.offsetParent && x.children.length === 0);
                    return Math.round(bar - Math.max(...els.map(x => x.getBoundingClientRect().bottom))); }""")
                check(gap >= 0, "%d px: al final de la página, la barra no tapa nada (%d px de margen)" % (w, gap))
                pg.click("#planBar [data-tab='hazme']"); pg.wait_for_timeout(400)
                check(pg.evaluate("document.getElementById('expDlg').open"), "%d px: el botón central abre «Hazme un plan»" % w)
                ctx.close()

            # ---- orden de la portada: Hoy, Fin de semana, Hazme un plan, el buscador (con «Dónde»), Destacados y la lista
            for w, h, mobile in ((390, 844, True), (1280, 900, False)):
                ctx, pg = new_page(w, h, mobile=mobile)
                ready(pg, base=url2)
                tops = pg.evaluate("""() => ['[data-go=today]', '[data-go=weekend]', '[data-go=hazme]', 'section.filters', '#featured', '#list']
                    .map(s => Math.round(document.querySelector(s).getBoundingClientRect().top))""")
                # El buscador va bajo el título, antes que las entradas; «Hazme un plan» tras Hoy/Fin de semana
                ok = tops[3] < tops[0] == tops[1] <= tops[2] < tops[4] < tops[5]
                check(ok, "%d px: orden buscador, Hoy, Fin de semana, Hazme un plan, Destacados y lista (%s)" % (w, tops))
                q_top = pg.eval_on_selector("#q", "q => q.getBoundingClientRect().top")
                check(q_top < (h if not mobile else 1.6 * h), "%d px: el buscador sigue cerca de arriba (a %d px)" % (w, q_top))
                check(pg.is_visible("#where") and pg.evaluate("!!document.getElementById('where').closest('section.filters')"),
                      "%d px: «Dónde» está dentro del buscador, como antes" % w)
                ctx.close()

            # ---- Destacados y la lista: España primero, variedad, sin caducados ni duplicados; lo de fuera, disponible
            ctx, pg = new_page(init=[FAKE_GEO, FAKE_PERM])
            ready(pg, base=url2)
            pg.wait_for_timeout(400)
            card_info = """cs => cs.map(c => ({ t: c.querySelector('h3').textContent, src: (c.querySelector('.src') || {}).textContent || '',
                where: [...c.querySelectorAll('.where')].map(w => w.textContent).join(' | '), when: (c.querySelector('.when') || {}).textContent || '' }))"""
            listed = pg.eval_on_selector_all("#list .card", card_info)
            feat = pg.eval_on_selector_all("#featTrack .card", card_info)
            n_badge = pg.eval_on_selector_all("#featTrack .card", "cs => cs.filter(c => c.querySelector('.badge.featured')).length")
            expected_featured = {"Plan de Valencia para otro día", "Plan de Oviedo para otro día"}
            check(expected_featured.isdisjoint(c["t"] for c in listed), "lista: ningún destacado repetido")
            top = listed[:12]
            by_src = lambda cards: max(sum(1 for c in cards if c["src"] == s) for s in {c["src"] for c in cards})  # noqa: E731
            check(len(top) == 12 and not any("Francia" in c["where"] for c in top),
                  "lista: las 12 primeras son de España aunque las de Francia empiecen antes (%s)" % [c["t"] for c in top[:4]])
            check(sum(1 for c in top if c["t"].startswith("Durangoko Azoka")) <= 1 and by_src(top) <= 3,
                  "lista: la serie de 16 actos no llena la pantalla (máx. 1 de la serie y 3 por fuente en 12)")
            check(sum(1 for c in top if c["t"] == "Mercado de Navidad de Bilbao") <= 1, "lista: el mismo plan de dos fuentes no sale dos veces seguidas")
            check(len(feat) == 2 and {c["t"] for c in feat} == expected_featured and n_badge == 2
                  and pg.inner_text("#featN") == "2 planes",
                  "Destacados: los dos aprobados aparecen una vez y llevan su etiqueta")
            n_all = first_int(pg.inner_text("#count"))
            check(n_all == len(ids2) - 1 and "Plan que terminó ayer" not in pg.inner_text("#list"),
                  "el plan caducado no sale (%s planes de %d)" % (n_all, len(ids2)))
            pg.fill("#q", "Toulouse"); pg.wait_for_timeout(700)
            res = pg.eval_on_selector_all("#list .card", card_info)
            check(len(res) == 5 and all("Toulouse" in c["where"] and "Francia" in c["where"] for c in res),
                  "buscar «Toulouse» enseña los de Toulouse, con el país a la vista (%d)" % len(res))
            langs = pg.eval_on_selector_all("#list .card", """cs => cs.map(c => [c.querySelector('h3').getAttribute('lang'),
                (c.querySelector('.lang-note') || {}).textContent || '', !!c.querySelector('.orig span[lang=fr]')])""")
            untr = [x for x in langs if x[0] == "fr"]
            check(len(untr) == 3 and all("Título en francés, sin traducir" in x[1] for x in untr)
                  and sum(1 for x in langs if x[2] and not x[0]) == 2,
                  "lo que sigue en francés lo dice (y lleva lang=fr); lo traducido enseña su título original (%s)" % langs)
            pg.fill("#q", ""); pg.wait_for_timeout(500)
            pg.fill("#where", "Burdeos"); pg.wait_for_timeout(300); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
            res = pg.eval_on_selector_all("#list .card", card_info)
            orig = [c for c in res if "Título original:" in c["where"]]
            check(len(res) == 5 and orig and all("Concierto de Navidad" in c["t"] for c in orig),
                  "eligiendo Burdeos salen sus planes; los traducidos dicen su título original (%d de %d)" % (len(orig), len(res)))
            check(pg.is_hidden("#featured"), "sin destacados de pago entre los resultados (Burdeos), no hay fila de Destacados")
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
                if w >= 1280:
                    cols = pg.eval_on_selector("#goGrid", "g => getComputedStyle(g).gridTemplateColumns.split(' ').length")
                    top = pg.eval_on_selector("#goGrid", "g => g.getBoundingClientRect().bottom")
                    widths = pg.eval_on_selector_all("#goGrid a[data-go]", "as => as.map(a => a.getBoundingClientRect().width)")
                    check(cols == 4 and top < h and widths[3] > 1.8 * widths[0],
                          "%d px: las cuatro en una fila con «Hazme un plan» la más ancha, visibles sin bajar" % w)
                # La marca es el logotipo (icono y nombre), visible en todos los anchos; sin imagen grande
                logo = pg.evaluate("""() => { const l = document.querySelector('.hero .logo').getBoundingClientRect();
                    const h = document.querySelector('.hero .brandname').getBoundingClientRect(); return [l.width, h.width, h.height]; }""")
                check(logo[0] >= 32 and logo[1] > 70 and logo[2] > 24 and not pg.query_selector(".hero-img"),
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
            check(h1 == ["Planes y eventos en España hoy y este fin de semana"] and canon and lds and ok,
                  "un H1 «Planes y eventos en España hoy y este fin de semana», canonical y JSON-LD válido (%s, %s, %d)" % (h1, canon, len(lds)))
            check("Planika" in pg.title() and pg.inner_text(".hero .brandname") == "Planika", "la marca sigue en el título y en el logotipo")
            ctx.close()
            b.close()
    finally:
        for h, _ in servers:
            h.shutdown()
    if errors:
        print("Errores de JavaScript:", errors)
    print("\n%d fallos" % len(fails))
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
