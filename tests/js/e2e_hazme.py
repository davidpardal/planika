"""Pruebas en Chromium de «Hazme un plan» (motor de planes hechos): se abre desde el menú, desde «Mis planes» y con
?hazme=1; arma un día con los planes de la agenda sin que se pisen; «Otra opción» cambia la propuesta; guardar crea un
plan normal de «Mis planes» ([[id, día]], sin planes propios) y lo abre; en familia no propone conciertos de noche;
«Solo gratis» sin resultados ofrece incluir los de pago; y la interfaz sale traducida.

v1.1: «↻ Cambiar actividad» (alternativas, vista previa, cancelar sin tocar nada, confirmar con el día rehecho, sin
alternativas lo dice) y guardar en un plan que ya existe (resumen, duplicados, conserva planes y notas, no pasa del
máximo, cancelar sin tocar nada, si el navegador no guarda se queda como estaba, y llega igual a la copia en la nube).

Uso: pip install playwright && python3 tests/js/e2e_hazme.py [carpeta para capturas]
"""
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agenda_fixture import build_agenda_site, days, seed_script  # noqa: E402
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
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
    mock = subprocess.Popen(["node", os.path.join(ROOT, "tests", "js", "run_mock.mjs")], stdout=subprocess.PIPE, text=True)
    mock_url = mock.stdout.readline().strip()

    def server_plans():
        with urllib.request.urlopen(mock_url + "/__plans") as r:
            return {p["id"]: p for p in json.loads(r.read())}

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def phone(q="", store=None, cloud=False):
                ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="es-ES")
                ctx.add_init_script(seed_script(store or {}, "window.PLANIKA_SUPABASE_URL = %s;" % json.dumps(mock_url) if cloud else ""))

                def route(r, *_):
                    if "supabase.co" in r.request.url:
                        errors.append("petición al Supabase real: " + r.request.url)
                    return r.continue_() if "127.0.0.1" in r.request.url else r.abort()
                ctx.route("**/*", route)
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
                    if not pg.evaluate("document.getElementById('expOptions').open"):
                        pg.click("#expOptions summary")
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

            # ================= v1.1 · ↻ Cambiar actividad
            def stored(pg):
                return pg.evaluate("JSON.parse(localStorage.getItem('planika_plans') || 'null')") or {"p": []}

            def plan_of(pg, pid):
                return next((q for q in stored(pg)["p"] if q["id"] == pid), None)

            pg = phone("?hazme=1")
            ask(pg, "pareja")
            orig = shown(pg)
            orig_ids = [i for i, _ in orig]
            k = 0
            pg.click("#expOut [data-exp-swap='0:%d']" % k); pg.wait_for_timeout(250)
            n_alt = pg.locator("#expOut .exp-alts [data-exp-alt]").count()
            check(pg.is_visible("#expOut .exp-alts") and n_alt >= 1, "«↻ Cambiar actividad» enseña alternativas reales (%d)" % n_alt)
            check(pg.locator("#expOut [data-exp='save']").count() == 0 and pg.locator("#expOut [data-exp='next']").count() == 0 and
                  pg.locator("#expOut [data-exp-swap]").count() == 0, "mientras se cambia, no se puede guardar ni pasar de opción")
            alt_ids = pg.eval_on_selector_all("#expOut .exp-alts [data-exp-alt]", "els => els.length")
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-4-alternativas.jpg"), type="jpeg", quality=85)
            # Cancelar desde la lista: la propuesta, tal cual
            pg.click("#expOut .exp-alts [data-exp='swapcancel']"); pg.wait_for_timeout(200)
            check(shown(pg) == orig, "«Cancelar» deja la propuesta como estaba")
            # Elegir una: vista previa, sin tocar todavía la propuesta
            pg.click("#expOut [data-exp-swap='0:%d']" % k); pg.wait_for_timeout(250)
            pg.click("#expOut .exp-alts [data-exp-alt='0']"); pg.wait_for_timeout(250)
            prev = shown(pg)
            new_id = pg.get_attribute("#expOut .exp-new", "data-exp-item")
            check(pg.is_visible("#expOut .exp-prev") and new_id and new_id not in orig_ids, "al elegir una: vista previa con la nueva marcada")
            check(orig_ids[k] not in [i for i, _ in prev] and all(i in [x for x, _ in prev] for i in orig_ids if i != orig_ids[k]),
                  "en la vista previa sale la nueva en lugar de la otra y el resto sigue")
            pt = [t for _, t in prev if t[:2].isdigit()]
            check(pt == sorted(pt), "horas recalculadas y en orden (%s)" % pt)
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-5-vista-previa.jpg"), type="jpeg", quality=85)
            pg.click("#expOut .exp-prev [data-exp='swapcancel']"); pg.wait_for_timeout(200)
            check(shown(pg) == orig and pg.locator("#expOut .exp-prev").count() == 0, "«Cancelar» en la vista previa recupera la propuesta anterior")
            # Confirmar
            pg.click("#expOut [data-exp-swap='0:%d']" % k); pg.wait_for_timeout(250)
            pg.click("#expOut .exp-alts [data-exp-alt='0']"); pg.wait_for_timeout(250)
            pg.click("#expOut .exp-prev [data-exp='swapok']"); pg.wait_for_timeout(250)
            after = shown(pg)
            check(after == prev and pg.locator("#expOut .exp-new").count() == 0 and pg.is_visible("#expOut [data-exp='save']"),
                  "«Confirmar cambio» deja la propuesta con el cambio (y se puede guardar)")
            # y se guarda lo cambiado (plan nuevo: sin planes, no pregunta)
            pg.click("#expOut [data-exp='save']"); pg.wait_for_timeout(500)
            st = stored(pg)
            check(len(st["p"]) == 1 and st["p"][0]["i"] == [[i, d0] for i, _ in after], "al guardar, se guarda la propuesta cambiada")
            pg.context.close()

            # Sin alternativas: en familia, la exposición del sábado no tiene sustituta que encaje
            pg = phone("?hazme=1")
            ask(pg, "familia")
            fam = [i for i, _ in shown(pg)]
            none_seen = False
            for kk in range(len(fam)):
                pg.click("#expOut [data-exp-swap='0:%d']" % kk); pg.wait_for_timeout(250)
                if pg.locator("#expOut .exp-alts [data-exp-alt]").count() == 0:
                    none_seen = "No hay otra actividad que encaje" in pg.inner_text("#expOut .exp-alts") and "En familia" in pg.inner_text("#expOut .exp-alts")
                    if shots:
                        pg.screenshot(path=os.path.join(shots, "hazme-6-sin-alternativas.jpg"), type="jpeg", quality=85)
                pg.click("#expOut .exp-alts [data-exp='swapcancel']"); pg.wait_for_timeout(150)
            check(none_seen, "sin alternativas que encajen, lo explica con los criterios (dónde, día, con quién)")
            check([i for i, _ in shown(pg)] == fam, "y la propuesta sigue igual")
            pg.context.close()

            # ================= v1.1 · Guardar en un plan que ya existe
            notes = [{"id": "n1", "d": d1, "t": "14:00", "x": "Comida con los primos"}, {"id": "n2", "d": d0, "t": "", "x": "Llevar abrigos"}]
            p1 = {"id": "p1", "n": "Navidad con los primos", "i": [[ids["cascanueces"], d1]], "o": notes}
            p2 = {"id": "p2", "n": "Casi lleno", "i": [["zz%d" % n, d0] for n in range(39)], "o": []}
            p3 = {"id": "p3", "n": "Pasado de largo", "i": [["yy%d" % n, d0] for n in range(41)], "o": []}
            seed = {"planika_plans": {"a": "p1", "p": [p1, p2, p3]}}
            pg = phone("?hazme=1", seed, cloud=True)
            pg.evaluate("PlanikaSync.enableCloud()"); pg.wait_for_timeout(1500)
            sp = server_plans()
            # p3 pasa del máximo: como siempre, no se sube hasta que quepa (el estado de la nube lo avisa)
            check("p1" in sp and "p2" in sp and "p3" not in sp, "nube: los planes de partida están en la copia en la nube (menos el que pasa del máximo, como siempre)")
            st0 = pg.evaluate("PlanikaSync.status().state")
            ask(pg, "pareja")
            rec = [i for i, _ in shown(pg)]
            # Uno de la propuesta ya está en «Navidad con los primos» (añadido con «＋ Mi plan»): debe salir como duplicado
            pg.click("#expClose"); pg.wait_for_timeout(200)
            pg.locator(".card .addplan[data-plan='%s']" % rec[0]).first.click(); pg.wait_for_timeout(250)
            pg.click("#pickList [data-pick='p1']"); pg.wait_for_timeout(300)
            base_i = plan_of(pg, "p1")["i"]
            check([x[0] for x in base_i] == [ids["cascanueces"], rec[0]], "(preparación) «Navidad con los primos» ya tiene uno de la propuesta")
            pg.evaluate("document.getElementById('menuBtn').click()"); pg.wait_for_timeout(300)
            pg.click("#sidemenu [data-menu='hazme']"); pg.wait_for_timeout(300)
            ask(pg, "pareja")
            check([i for i, _ in shown(pg)] == rec, "(preparación) la misma propuesta")
            pg.click("#expOut [data-exp='save']"); pg.wait_for_timeout(250)
            rows = pg.eval_on_selector_all("#expOut [data-exp-to]", "els => els.map(e => e.dataset.expTo)")
            check(pg.is_visible("#expOut [data-exp='savenew']") and set(rows) >= {"p1", "p2", "p3"},
                  "«Guardar» deja elegir: plan nuevo o uno de los tuyos (%s)" % rows)
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-7-donde-guardar.jpg"), type="jpeg", quality=85)
            # Cancelar: vuelve a la propuesta sin tocar nada
            before_all = stored(pg)
            pg.click("#expOut [data-exp='savecancel']"); pg.wait_for_timeout(200)
            check(shown(pg) and [i for i, _ in shown(pg)] == rec and stored(pg) == before_all, "«Volver a la propuesta» no cambia nada")
            # Plan casi lleno: no caben, no se añade nada
            pg.click("#expOut [data-exp='save']"); pg.wait_for_timeout(200)
            pg.click("#expOut [data-exp-to='p2']"); pg.wait_for_timeout(250)
            check("No caben" in pg.inner_text("#expOut") and pg.is_disabled("#expOut [data-exp='addok']"), "plan casi lleno: «No caben» y no deja añadir")
            pg.click("#expOut [data-exp='saveback']"); pg.wait_for_timeout(200)
            pg.click("#expOut [data-exp-to='p3']"); pg.wait_for_timeout(250)
            check("No se ha borrado nada" in pg.inner_text("#expOut") and pg.is_disabled("#expOut [data-exp='addok']"),
                  "plan que ya pasa del máximo: lo avisa y no deja añadir")
            check(stored(pg) == before_all, "y ninguno de los dos ha cambiado")
            # Resumen para «Navidad con los primos»
            pg.click("#expOut [data-exp='saveback']"); pg.wait_for_timeout(200)
            pg.click("#expOut [data-exp-to='p1']"); pg.wait_for_timeout(250)
            txt = pg.inner_text("#expOut")
            n_new = len(rec) - 1
            check(("Se añadirán %d planes" % n_new in txt or "Se añadirá 1 plan" in txt) and "Ya estaban en el plan" in txt and "mismo día" in txt,
                  "resumen: lo que se añade y lo que ya estaba (no se duplica)")
            check("conserva lo que tiene: 2 planes y 2 planes propios, con sus horas y notas" in txt, "resumen: dice que conserva sus planes y notas")
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-8-resumen.jpg"), type="jpeg", quality=85)
            # El navegador no deja guardar: no se queda nada a medias
            pg.evaluate("""() => { const o = Storage.prototype.setItem; window.__realSet = o;
                Storage.prototype.setItem = function (k, v) { if (k === 'planika_plans') throw new DOMException('lleno', 'QuotaExceededError'); return o.call(this, k, v); }; }""")
            pg.click("#expOut [data-exp='addok']"); pg.wait_for_timeout(300)
            check(is_open(pg, "expDlg") and "No se ha podido guardar" in pg.inner_text("#toast"), "si el navegador no guarda: lo dice y no cierra")
            pg.evaluate("() => { Storage.prototype.setItem = window.__realSet; }")
            check(plan_of(pg, "p1")["i"] == base_i and plan_of(pg, "p1")["o"] == notes, "y «Navidad con los primos» sigue como estaba (guardado)")
            txt2 = pg.inner_text("#expOut")
            check(("Se añadirán %d planes" % n_new in txt2 or "Se añadirá 1 plan" in txt2) and not pg.is_disabled("#expOut [data-exp='addok']"),
                  "y también en la página: el resumen sigue igual, con lo mismo por añadir")
            # Confirmar de verdad (antes, la nube al día con lo de la preparación)
            pg.evaluate("PlanikaSync.syncNow()"); pg.wait_for_timeout(1200)
            v_before = server_plans()["p1"]["version"]
            pg.click("#expOut [data-exp='addok']"); pg.wait_for_timeout(500)
            got = plan_of(pg, "p1")
            check(got["i"] == base_i + [[i, d0] for i in rec[1:]], "añade solo lo nuevo, al final y en su día (%d)" % (len(got["i"]) - len(base_i)))
            check(got["o"] == notes and got["n"] == "Navidad con los primos", "conserva sus planes propios (notas) y su nombre")
            check(len([x for x in got["i"] if x[0] == rec[0]]) == 1, "sin duplicar el que ya estaba")
            check(plan_of(pg, "p2") == before_all["p"][1] and plan_of(pg, "p3") == before_all["p"][2], "los demás planes, intactos")
            check(not is_open(pg, "expDlg") and is_open(pg, "planDlg") and "Navidad con los primos" in pg.inner_text("#planDlg"),
                  "se cierra y abre «Navidad con los primos»")
            check("1 ya estaba" in pg.inner_text("#toast"), "y avisa de que uno ya estaba")
            if shots:
                pg.screenshot(path=os.path.join(shots, "hazme-9-anadido.jpg"), type="jpeg", quality=85)
            # Sincronización de siempre: llega entero a la nube
            pg.evaluate("PlanikaSync.syncNow()"); pg.wait_for_timeout(1500)
            srv = server_plans().get("p1")
            check(srv and srv["data"]["i"] == got["i"] and [o["x"] for o in srv["data"]["o"]] == [o["x"] for o in notes],
                  "nube: llega el plan con lo añadido y sus notas (versión %s)" % (srv and srv["version"]))
            check(pg.evaluate("PlanikaSync.status().state") == st0 and srv["version"] == v_before + 1,
                  "nube: una versión nueva de ese plan y el mismo estado que antes (%s)" % st0)
            check(server_plans()["p2"] == sp["p2"], "nube: los demás planes no se han tocado")
            pg.context.close()
            b.close()
    finally:
        httpd.shutdown()
        mock.terminate()
        shutil.rmtree(tmp, ignore_errors=True)
    print("\nErrores de JavaScript:", len(errors))
    for e in errors[:10]:
        print("  ", e)
    print("Fallos:", fails)
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
