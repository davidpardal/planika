"""Pruebas en Chromium del filtro «Cuándo» compacto: a la vista Todo, Hoy, Fin de semana y «＋»; 7 días, 30 días y
Fechas… tras «＋». La opción elegida se ve siempre, aunque esté recogida.

Uso: pip install playwright && python3 tests/js/e2e_cuando.py
"""
import json
import os
import shutil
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


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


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

            def phone(tag, lang=None, desktop=False):
                vp = {"width": 1280, "height": 800} if desktop else {"width": 390, "height": 844}
                ctx = b.new_context(viewport=vp, is_mobile=not desktop, has_touch=not desktop, locale="es-ES")
                extra = "localStorage.setItem('planika_lang', %s);" % json.dumps(lang) if lang else ""
                ctx.add_init_script(seed_script({}, extra))
                ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append("[%s] %s" % (tag, e)))
                pg.goto(url + ("?lang=" + lang if lang else ""))
                pg.wait_for_selector(".addplan", timeout=10000)
                pg.wait_for_timeout(300)
                return pg

            def shown(pg):  # textos de los botones de «Cuándo» que se ven, en orden
                return pg.eval_on_selector_all("#quick button", "e => e.filter(x => x.offsetParent).map(x => x.textContent.trim())")

            def on(pg):
                return pg.eval_on_selector_all("#quick button.on", "e => e.map(x => x.dataset.range)")

            pg = phone("móvil")
            check(shown(pg) == ["Todo", "Hoy", "Fin de semana", "＋"], "al entrar: Todo, Hoy, Fin de semana y ＋ (%s)" % shown(pg))
            tops = pg.eval_on_selector_all("#quick button", "e => e.filter(x => x.offsetParent).map(x => x.offsetTop)")
            check(len(set(tops)) == 1, "en el móvil caben en una sola fila")
            check(pg.get_attribute("#quickMore", "aria-expanded") == "false" and pg.get_attribute("#quickMore", "aria-label") == "Más fechas",
                  "＋ dice «Más fechas» y está recogido")
            pg.click("#quickMore")
            check(shown(pg) == ["Todo", "Hoy", "Fin de semana", "7 días", "30 días", "Fechas…", "－"], "al tocar ＋ salen todas (%s)" % shown(pg))
            check(pg.get_attribute("#quickMore", "aria-expanded") == "true" and pg.get_attribute("#quickMore", "aria-label") == "Menos fechas",
                  "abierto: «Menos fechas»")
            pg.click("#quick [data-range='7']"); pg.wait_for_timeout(200)
            check(on(pg) == ["7"] and shown(pg) == ["Todo", "Hoy", "Fin de semana", "7 días", "＋"],
                  "al elegir 7 días se recoge, pero 7 días sigue a la vista y marcado (%s)" % shown(pg))
            check("en los próximos 7 días" in (pg.text_content("#countCtx") or ""), "y filtra los próximos 7 días (%r)" % pg.text_content("#countCtx"))
            pg.click("#quick [data-range='today']"); pg.wait_for_timeout(200)
            check(on(pg) == ["today"] and shown(pg) == ["Todo", "Hoy", "Fin de semana", "＋"], "al pasar a Hoy, 7 días vuelve a esconderse")
            pg.click("#quickMore"); pg.click("#quick [data-range='dates']"); pg.wait_for_timeout(200)
            check(pg.evaluate("document.getElementById('adv').open") and shown(pg) == ["Todo", "Hoy", "Fin de semana", "＋"],
                  "Fechas… abre la búsqueda avanzada y se recoge")
            pg.fill("#from", "2030-01-01"); pg.dispatch_event("#from", "change"); pg.wait_for_timeout(200)
            check(on(pg) == [] and shown(pg) == ["Todo", "Hoy", "Fin de semana", "＋"], "con fechas a mano, ninguno marcado")
            # En el móvil, «Fechas…» abre la hoja de filtros: «Ver planes» la cierra
            check(pg.is_visible("#sheetApply"), "en el móvil, las fechas se eligen en la hoja de filtros")
            pg.click("#sheetApply"); pg.wait_for_timeout(200)
            pg.click("#quick [data-range='all']"); pg.wait_for_timeout(200)
            check(on(pg) == ["all"], "Todo vuelve a quitar el filtro de fechas")
            pg.context.close()

            pg = phone("inglés", lang="en")
            check(pg.get_attribute("#quickMore", "aria-label") == "More dates", "en inglés: «More dates»")
            pg.click("#quickMore")
            check(pg.get_attribute("#quickMore", "aria-label") == "Fewer dates", "y «Fewer dates» al abrir")
            pg.context.close()

            pg = phone("escritorio", desktop=True)
            check(shown(pg) == ["Todo", "Hoy", "Fin de semana", "＋"], "escritorio: igual")
            pg.context.close()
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
