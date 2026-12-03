"""Pruebas en Chromium de «Hazme un plan» (motor de planes hechos): se abre desde el menú, desde «Mis planes» y con
?hazme=1; arma un día con los planes de la agenda sin que se pisen; «Otra opción» cambia la propuesta; guardar crea un
plan normal de «Mis planes» ([[id, día]], sin planes propios) y lo abre; en familia no propone conciertos de noche;
«Solo gratis» sin resultados ofrece incluir los de pago; y la interfaz sale traducida.

Uso: pip install playwright && python3 tests/js/e2e_hazme.py [carpeta para capturas]
"""
import os
import shutil
import sys
import tempfile
import threading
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


def main():
    shots = sys.argv[1] if len(sys.argv) > 1 else ""
    if shots:
        os.makedirs(shots, exist_ok=True)
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, "site")
    ids = build_agenda_site(site)
    names = {v: k for k, v in ids.items()}
    d0, d1, d2, d3 = days()
    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def phone(q=""):
                ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="es-ES")
                ctx.add_init_script(seed_script({}))
                ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto("http://127.0.0.1:%d/%s" % (port, q))
                pg.wait_for_selector(".addplan", timeout=10000)
                pg.wait_for_timeout(300)
                return pg

            def is_open(pg, dlg):
                return pg.evaluate("id => document.getElementById(id).open", dlg)

            def shown(pg):  # [(clave del evento, hora o franja)] de la opción a la vista
                return pg.eval_on_selector_all("#expOut .plan-item", """els => els.map(el => [
                    el.querySelector('[data-exp-ev]').dataset.expEv, el.querySelector('.tm').innerText.split('\\n')[0].trim()])""")

            def ask(pg, who, pace="normal", free=False, day=d0):
                if pg.is_hidden("#expForm"):
                    pg.click("#expOut [data-exp='back']")
                pg.click("#expWhen [data-v='dia']"); pg.fill("#expDate", day); pg.dispatch_event("#expDate", "change")
                pg.click("#expWho [data-v='%s']" % who); pg.click("#expPace [data-v='%s']" % pace)
                if pg.is_checked("#expFree") != free:
                    pg.click("#expFree")
                pg.click("#expForm button[type=submit]")
                pg.wait_for_selector("#expOut:not([hidden])", timeout=5000)
                pg.wait_for_timeout(150)

            # ---------- 1. Desde el menú: el formulario, con la localidad que hay
            pg = phone()
            pg.evaluate("document.getElementById('menuBtn').click()"); pg.wait_for_timeout(300)
            check(pg.is_visible("#sidemenu [data-menu='hazme']"), "el menú lateral tiene «✨ Hazme un plan»")
            pg.click("#sidemenu [data-menu='hazme']"); pg.wait_for_timeout(400)
            check(is_open(pg, "expDlg") and pg.is_visible("#expForm"), "abre «Hazme un plan» con el formulario")
            check(pg.input_value("#expWhere") == "01|vitoria-gasteiz", "«Dónde» propone la localidad con planes (%s)" % pg.input_value("#expWhere"))
            check(pg.locator("#expWho button.on").count() == 1 and pg.locator("#expPace button.on").count() == 1, "con quién y ritmo, ya elegidos")
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-1-formulario.jpg"), type="jpeg", quality=85)

            # ---------- 2. En pareja, el sábado: planes en orden y sin pisarse
            ask(pg, "pareja")
            s = shown(pg)
            keys = [names.get(i, "?") for i, _ in s]
            check(len(s) >= 2, "arma el sábado con %d planes: %s" % (len(s), keys))
            times = [t for _, t in s if t[:2].isdigit()]
            check(times == sorted(times), "las horas van en orden (%s)" % times)
            check(not ({"concierto", "jazz"} <= set(keys)), "no junta el concierto de las 19:00 y el jazz de las 19:15")
            check("planes" in pg.inner_text("#expOut .ag-sum") and "≈" in pg.inner_text("#expOut .ag-sum"), "resumen del día con la hora de fin estimada (≈)")
            check("Hora de fin estimada" in pg.inner_text("#expOut .exp-note"), "y la nota de que la duración es una estimación")
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-2-opcion.jpg"), type="jpeg", quality=85)

            # Tocar un plan abre su ficha
            pg.click("#expOut [data-exp-ev='%s']" % s[0][0]); pg.wait_for_timeout(300)
            check(is_open(pg, "modal"), "tocar un plan abre su ficha")
            pg.evaluate("document.getElementById('modal').close()"); pg.wait_for_timeout(150)

            # «Otra opción»
            n_opts = pg.locator("#expOut [data-exp='next']").count()
            if n_opts:
                before = [i for i, _ in s]
                pg.click("#expOut [data-exp='next']"); pg.wait_for_timeout(200)
                after = [i for i, _ in shown(pg)]
                check(after != before and "Opción 2 de" in pg.inner_text("#expOut .exp-n"), "«Otra opción» enseña otra propuesta (opción 2)")
                s = shown(pg)

            # ---------- 3. Guardar: un plan normal de «Mis planes», y se abre
            pg.click("#expOut [data-exp='save']"); pg.wait_for_timeout(500)
            st = pg.evaluate("JSON.parse(localStorage.getItem('planika_plans'))")
            p0 = st["p"][0] if st and st.get("p") else {}
            check(len(st["p"]) == 1 and p0.get("i") == [[i, d0] for i, _ in s] and p0.get("o") == [],
                  "guarda un plan con esos planes ese día y sin planes propios inventados")
            check(p0.get("n") == "Sábado en Vitoria-Gasteiz", "con nombre «Sábado en Vitoria-Gasteiz» (%s)" % p0.get("n"))
            check(st.get("a") == p0.get("id"), "y queda como plan activo")
            check(not is_open(pg, "expDlg") and is_open(pg, "planDlg") and pg.is_visible("#planView"), "se cierra y abre el plan guardado")
            check(pg.locator("#planDlg .ag-day .plan-item").count() == len(s), "la agenda del plan tiene los %d" % len(s))
            check(all(pg.inner_text(".card .addplan[data-plan='%s']" % i).strip().startswith("✓") for i, _ in s if pg.locator(".card .addplan[data-plan='%s']" % i).count()),
                  "los botones de esos planes pasan a «✓»")
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-3-guardado.jpg"), type="jpeg", quality=85)
            prefs = pg.evaluate("JSON.parse(localStorage.getItem('planika_hazme'))")
            check(prefs and prefs.get("who") == "pareja" and prefs.get("where") == "01|vitoria-gasteiz", "recuerda dónde y con quién para la próxima vez")

            # ---------- 4. Desde «Mis planes»: recuerda lo elegido
            pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            pg.click("#planBarAll" if pg.is_visible("#planBarAll") else "#planPill"); pg.wait_for_timeout(300)
            if pg.is_visible("#planBack"):
                pg.click("#planBack"); pg.wait_for_timeout(200)
            check(pg.is_visible("#plansHazme"), "«Mis planes» tiene «✨ Hazme un plan»")
            pg.click("#plansHazme"); pg.wait_for_timeout(300)
            check(is_open(pg, "expDlg") and not is_open(pg, "planDlg"), "y lo abre en su lugar")
            check(pg.get_attribute("#expWho [data-v='pareja']", "aria-pressed") == "true", "con «En pareja», lo de la última vez")

            # ---------- 5. En familia: nada de conciertos de noche
            ask(pg, "familia")
            fam = [names.get(i, "?") for i, _ in shown(pg)]
            check(fam and "concierto" not in fam and "jazz" not in fam, "en familia no propone el concierto ni el jazz de la noche (%s)" % fam)

            # ---------- 6. Solo gratis, sin nada gratis: lo dice y ofrece incluir los de pago
            ask(pg, "pareja", free=True)
            check("No hemos encontrado planes" in pg.inner_text("#expOut") and pg.locator("#expOut [data-exp='save']").count() == 0,
                  "solo gratis y no hay: lo dice, sin botón de guardar")
            pg.click("#expOut [data-exp='paid']"); pg.wait_for_timeout(300)
            check(len(shown(pg)) >= 2 and not pg.is_checked("#expFree"), "«Incluir planes de pago» vuelve a armarlo")
            pg.context.close()

            # ---------- 7. Enlace directo, y en inglés
            pg = phone("?hazme=1")
            check(is_open(pg, "expDlg"), "?hazme=1 abre «Hazme un plan» al entrar")
            pg.context.close()
            pg = phone("?hazme=1&lang=en")
            check("Make me a plan" in pg.inner_text("#expTitle") and "Build my plan" in pg.inner_text("#expForm button[type=submit]"),
                  "en inglés: «Make me a plan» / «Build my plan»")
            ask(pg, "amigos")
            check("plans" in pg.inner_text("#expOut .ag-sum"), "y el resultado también (%s)" % pg.inner_text("#expOut .ag-sum"))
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
