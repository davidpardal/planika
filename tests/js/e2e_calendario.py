"""Pruebas en Chromium del calendario con la barra rápida: «Hoy», «Fin de semana» y «7 días» se marcan en el calendario
y sus planes salen debajo; tocando días del calendario se suman o se quitan, y la lista de debajo se actualiza.

Uso: pip install playwright && python3 tests/js/e2e_calendario.py
"""
import os
import shutil
import sys
import tempfile
import threading
from datetime import date, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agenda_fixture import build_agenda_site, days, seed_script  # noqa: E402
from e2e_cuentas import free_port  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

fails, errors = [], []


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


def weekend(t):  # lo mismo que setRange('weekend') en app.js
    dow = t.weekday()
    sat = t + timedelta(days=5 - dow if dow <= 5 else -1)  # el domingo, «este fin de semana» es hoy
    start = t if dow >= 4 else sat
    return [(start + timedelta(days=k)).isoformat() for k in range((sat + timedelta(days=1) - start).days + 1)]


def main():
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, "site")
    build_agenda_site(site)
    d0, d1, d2, d3 = days()
    # La agenda siempre usa el sábado futuro, incluso si hoy ya es sábado o domingo.
    reference = date.fromisoformat(d0) - timedelta(days=5) if date.today().weekday() >= 5 else date.today()
    today = reference.isoformat()
    wk = weekend(reference)
    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="es-ES")
            ctx.add_init_script(seed_script({}))
            ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
            pg = ctx.new_page()
            pg.clock.set_fixed_time(today + "T12:00:00Z")
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto("http://127.0.0.1:%d/" % port)
            pg.wait_for_selector(".addplan", timeout=10000)
            pg.wait_for_timeout(300)

            def sel():
                return pg.eval_on_selector_all("#calGrid .day.sel", "e => e.map(x => x.dataset.day)")

            def on():
                return pg.eval_on_selector_all("#quick button.on", "e => e.map(x => x.dataset.range)")

            def panel():
                return "" if pg.is_hidden("#dayPanel") else pg.inner_text("#dayPanel")

            def tap(d):
                pg.click("#calGrid .day[data-day='%s']" % d); pg.wait_for_timeout(250)

            pg.click("#view [data-view='cal']"); pg.wait_for_timeout(300)
            check(sel() == [] and panel() == "", "calendario con «Todo»: nada marcado ni lista debajo")

            pg.fill("#q", "cascanueces")
            pg.wait_for_selector("#list .card:visible")
            check(pg.is_hidden("#calendar") and "El Cascanueces" in pg.inner_text("#list"),
                  "una búsqueda muestra las fichas sin seleccionar día")
            pg.fill("#q", "zzzinexistente")
            pg.wait_for_selector("#list .empty:visible")
            pg.fill("#q", "")
            pg.wait_for_selector("#calendar:visible")
            check(sel() == [], "al borrar la búsqueda vuelve el calendario sin elegir una fecha")

            pg.click("#quick [data-range='weekend']"); pg.wait_for_timeout(300)
            check(sel() == wk and on() == ["weekend"], "«Fin de semana» marca sus días en el calendario (%s)" % sel())
            t = panel()
            check(all(x in t for x in ("Mercado de artesanía", "Concierto de Navidad", "El Cascanueces")),
                  "y debajo salen sus planes (sábado y domingo)")

            tap(d3)
            check(sel() == sorted(wk + [d3]), "tocar el martes lo suma a los del fin de semana (%s)" % sel())
            check(on() == ["dates"] and "%d días" % len(wk + [d3]) in pg.inner_text("#quick [data-range='dates']"),
                  "la barra rápida pasa a «📅 %d días»" % len(wk + [d3]))
            check("dias=" in pg.url and "%d días elegidos" % len(wk + [d3]) in panel(), "la lista de debajo y el enlace cuentan esos días")

            tap(d1)
            check(sel() == sorted(set(wk + [d3]) - {d1}), "tocar el domingo marcado lo quita (%s)" % sel())

            pg.click("#quick [data-range='today']"); pg.wait_for_timeout(300)
            check(sel() == [today] and on() == ["today"] and "dias=" not in pg.url, "«Hoy» marca solo hoy y deja los días elegidos")
            check(panel() != "", "y debajo sale la lista de hoy (o el aviso de que no hay nada)")
            tap(today)
            check(sel() == [] and on() == ["all"] and panel() == "", "tocar hoy otra vez lo quita: vuelve a «Todo»")

            pg.click("#quick [data-range='weekend']"); pg.wait_for_timeout(300)
            pg.click("#dayPanel [data-cleardays]"); pg.wait_for_timeout(300)
            check(sel() == [] and on() == ["all"] and panel() == "", "«✕ Quitar días» con el fin de semana vuelve a «Todo»")

            pg.click("#quickMore"); pg.click("#quick [data-range='7']"); pg.wait_for_timeout(300)
            want = [(reference + timedelta(days=k)).isoformat() for k in range(8)]
            shown = pg.eval_on_selector_all("#calGrid .day", "e => e.map(x => x.dataset.day)")
            check(sel() == [d for d in want if d in shown], "«7 días» marca de hoy a dentro de 7 días")
            pg.click("#quickMore"); pg.click("#quick [data-range='30']"); pg.wait_for_timeout(300)
            check(sel() == [] and panel() == "", "«30 días» no marca el mes entero ni pinta una lista enorme")

            pg.click("#quick [data-range='weekend']"); pg.click("#view [data-view='list']"); pg.wait_for_timeout(300)
            check(pg.locator("#list .card").count() >= 5, "en la lista, «Fin de semana» sigue igual que antes")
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
