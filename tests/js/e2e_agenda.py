"""Pruebas en Chromium de la agenda visual de Mi Plan (resumen de días, línea de tiempo, huecos, avisos, cambiar de día y
duplicar día).

Comprueba que todo sale de datos reales (los planes de la agenda no traen hora de fin: no se inventa su duración), que
ningún cambio de vista o de día pierde ni recorta nada, que el formato guardado del plan no cambia, que los límites se
respetan (sin copias a medias), que funciona en un plan compartido de solo lectura, con la copia en la nube (Supabase
simulado) y al recuperar una versión anterior, en móvil y en escritorio, y en otros idiomas.

Usa la web de verdad (site/) con los datos de tests/js/agenda_fixture.py; nunca llama al Supabase real.
Uso: pip install playwright && python3 tests/js/e2e_agenda.py
"""
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.request
from datetime import date, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agenda_fixture import agenda_plan, build_agenda_site, days, seed_script  # noqa: E402
from e2e_cuentas import free_port  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
fails, errors = [], []
O_KEYS = {"id", "d", "t", "f", "x"}


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


def b64(obj):
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")


def main():
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, "site")
    ids = build_agenda_site(site)
    d0, d1, d2, d3 = days()
    mock = subprocess.Popen(["node", os.path.join(ROOT, "tests", "js", "run_mock.mjs")], stdout=subprocess.PIPE, text=True)
    mock_url = mock.stdout.readline().strip()
    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/" % port
    base = agenda_plan(ids)

    def server_plans():
        with urllib.request.urlopen(mock_url + "/__plans") as r:
            return {p["id"]: p for p in json.loads(r.read())}

    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def phone(tag, store=None, lang=None, desktop=False):
                vp = {"width": 1280, "height": 800} if desktop else {"width": 390, "height": 844}
                ctx = b.new_context(viewport=vp, is_mobile=not desktop, has_touch=not desktop, locale="es-ES")
                extra = "window.PLANIKA_SUPABASE_URL = %s;" % json.dumps(mock_url)
                if lang:
                    extra += "localStorage.setItem('planika_lang', %s);" % json.dumps(lang)
                ctx.add_init_script(seed_script(store or {}, extra))

                def route(r, *_):
                    u = r.request.url
                    if "supabase.co" in u:
                        errors.append("[%s] petición al Supabase real: %s" % (tag, u))
                        return r.abort()
                    if "googletagmanager" in u or "google-analytics" in u:
                        return r.abort()
                    return r.continue_()
                ctx.route("**/*", route)
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append("[%s] %s" % (tag, e)))
                return pg

            def go(pg, q=""):
                pg.goto(url + q)
                pg.wait_for_selector(".addplan", timeout=10000)
                pg.wait_for_timeout(300)

            def open_plan(pg):
                pg.click("#planPill"); pg.wait_for_selector("#planDlg[open]"); pg.wait_for_timeout(200)

            def stored(pg, pid="p1"):
                s = pg.evaluate("JSON.parse(localStorage.getItem('planika_plans') || 'null')")
                return ([x for x in s["p"] if x["id"] == pid] or [None])[0] if s else None

            def day_of(pl, key):
                return ([x[1] for x in pl["i"] if x[0] == ids[key]] or [None])[0]

            def toast(pg):
                return (pg.text_content("#toast") or "").strip()

            def text(pg, sel):
                return " ".join(pg.locator(sel).all_inner_texts())

            def same_format(pl):
                return (all(isinstance(x, list) and len(x) == 2 for x in pl["i"])
                        and all(set(o) <= O_KEYS for o in pl["o"]) and set(pl) <= {"id", "n", "i", "o", "s", "v", "h", "k", "lk", "ow", "st", "lq"})

            def no_overflow(pg):
                return pg.evaluate("(() => { const d = document.getElementById('planDlg'); return d.scrollWidth <= d.clientWidth + 1; })()")

            # ---------- 1. La agenda: resumen de días, cabeceras, huecos y avisos, solo con datos reales
            pg = phone("agenda", {"planika_plans": {"a": "p1", "p": [base]}})
            go(pg); open_plan(pg)
            chips = pg.eval_on_selector_all("[data-ag-go]", "e => e.map(x => [x.dataset.agGo, x.innerText])")
            check([c[0] for c in chips] == [d0, d1, d3], "resumen: una ficha por día con planes (%s)" % [c[0] for c in chips])
            check(pg.eval_on_selector_all("[data-ag-free]", "e => e.map(x => x.dataset.agFree)") == [d2], "resumen: el lunes sin nada sale «libre»")
            check("⚠" in chips[0][1] and "⚠" not in chips[1][1], "resumen: el sábado marca que hay avisos y el domingo no")
            check("6 planes" in chips[0][1] and "2 planes" in chips[1][1] and "1 plan" in chips[2][1], "resumen: cuántos planes cada día (%s)" % [c[1].replace("\n", " ") for c in chips])
            check(pg.locator(".ag-bar i").count() == 8, "resumen: una marca en la barra de 24 h por cada cosa con hora (8)")
            sums = pg.locator(".ag-sum").all_inner_texts()
            check(sums == ["6 planes (1 propio) · Desde las 11:00; el último empieza a las 19:15 · 1 sin hora",
                           "2 planes (1 propio) · Desde las 10:30; el último empieza a las 18:00",
                           "1 plan (1 propio) · De 21:00 a 23:30 (2 h 30 min)"], "cabeceras: resumen de cada día: %s" % sums)
            check(pg.locator(".ag-day > .plan-item").count() == 9, "agenda: los 9 planes, ninguno se queda fuera")
            sat = pg.locator(".ag-day").nth(0).inner_text()
            check("☕ 3 h libres" in sat, "hueco libre exacto tras «Comer» (14:00–16:00) hasta las 19:00")
            check("⏳ 2 h hasta el siguiente" in sat, "entre dos con solo hora de inicio: el tiempo hasta el siguiente, no un hueco")
            check("No da tiempo a llegar a pie: 15 min entre uno y otro y unos 19 min andando" in sat, "aviso nuevo: a pie no da tiempo ni a llegar")
            check("Empieza solo 60 min después del anterior" in sat and "unos 8 min a pie" in sat, "se mantienen el aviso de solape y el paseo de antes")
            check(pg.locator(".ag-gap.free").count() == 1, "solo un hueco «libre»: no se inventa la duración de los planes de la agenda")
            check("Plan propio · 2 h" in sat and "Plan propio ·" not in pg.locator(".ag-day").nth(1).inner_text(),
                  "la duración sale solo en planes propios con «Hasta»")
            check("solo traen la hora de inicio" in text(pg, ".ag-info"), "se explica que de los planes de la agenda no se sabe cuánto duran")
            check(no_overflow(pg), "móvil: nada se sale de lado")
            pg.screenshot(path=os.path.join(tmp, "agenda.png"))

            # ---------- 2. Ir a un día desde el resumen y apuntar algo en un día libre
            for d, name in ((d1, "domingo"), (d3, "martes")):
                pg.click("[data-ag-go='%s']" % d); pg.wait_for_timeout(900)
                box = pg.evaluate("(() => { const r = document.getElementById('ag-%s').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()" % d)
                strip = pg.evaluate("document.querySelector('.ag-week').getBoundingClientRect().bottom")
                end_ = pg.evaluate("(() => { const g = document.getElementById('planDlg'); return g.scrollTop + g.clientHeight >= g.scrollHeight - 2; })()")
                # justo bajo el resumen fijo; el último día, si ya no se puede bajar más, al menos entero a la vista
                check(strip - 2 <= box[0] <= strip + 40 or (end_ and box[0] >= strip - 2 and box[1] <= box[2]),
                      "tocar el %s lleva a ese día, sin quedar tapado (cabecera en %d, resumen hasta %d)" % (name, box[0], strip))
            pg.click("[data-ag-free='%s']" % d2); pg.wait_for_timeout(500)
            check(pg.input_value("#planNoteDay") == "" and pg.input_value("#planNoteDate") == d2 and pg.is_visible("#planNoteDate"),
                  "tocar el día libre prepara un plan propio para ese día")
            pg.fill("#planNoteTime", "11:00"); pg.fill("#planNoteText", "Paseo por la Florida"); pg.click("#planNoteForm button[type=submit]")
            pg.wait_for_timeout(300)
            pl = stored(pg)
            check(any(o["d"] == d2 and o["x"] == "Paseo por la Florida" for o in pl["o"]) and len(pl["o"]) == 4, "el plan propio del lunes se guarda")
            check(pg.locator("[data-ag-free]").count() == 0 and pg.locator("[data-ag-go]").count() == 4, "el lunes deja de estar libre en el resumen")

            # ---------- 3. Cambiar de día: solo a fechas en que lo hay; nada se pierde
            pg.click("[data-ag-move='%s']" % ids["belenes"]); pg.wait_for_selector(".ag-move")
            inp = pg.locator(".ag-move input.ag-to")
            end = (date.fromisoformat(d0) + timedelta(days=20)).isoformat()
            check(inp.get_attribute("min") == d0 and inp.get_attribute("max") == end, "exposición: el calendario va de su primer a su último día")
            pg.evaluate("v => { const f = document.querySelector('.ag-move'); f.querySelector('.ag-to').value = v; f.dispatchEvent(new Event('submit', {cancelable: true, bubbles: true})); }",
                        (date.fromisoformat(end) + timedelta(days=1)).isoformat())
            pg.wait_for_timeout(200)
            check("Ese día no hay «Exposición de belenes»" in toast(pg) and day_of(stored(pg), "belenes") == d0, "a un día sin exposición no se cambia (y se avisa)")
            inp.fill(d1); pg.click(".ag-move button[type=submit]"); pg.wait_for_timeout(300)
            pl = stored(pg)
            check(day_of(pl, "belenes") == d1 and len(pl["i"]) == 6, "exposición pasada al domingo, con los 6 planes")
            check("Pasado al" in toast(pg) and "Exposición de belenes" in pg.locator(".ag-day").nth(1).inner_text(), "sale ya en el domingo")
            pg.click("[data-ag-move='%s']" % ids["cascanueces"]); pg.wait_for_selector(".ag-move select")
            opts = pg.eval_on_selector_all(".ag-move select option", "e => e.map(x => x.value)")
            check(opts == [d1, d3], "obra con dos funciones: solo se ofrecen sus dos días (%s)" % opts)
            pg.select_option(".ag-move select", d3); pg.click(".ag-move button[type=submit]"); pg.wait_for_timeout(300)
            check(day_of(stored(pg), "cascanueces") == d3, "obra pasada al martes")
            check(pg.locator("[data-ag-move='%s']" % ids["mercado"]).count() == 0, "un plan de un solo día no ofrece cambiar de día")

            # ---------- 4. Duplicar un día: copia los planes propios, con id nuevo; los originales quedan igual
            pg.click("[data-ag-dup='%s']" % d0); pg.wait_for_selector(".ag-dup")
            check("no se copian" in pg.inner_text(".ag-dup"), "duplicar día: explica que los de la agenda no se copian")
            pg.fill(".ag-dup .ag-to", d1); pg.click(".ag-dup button[type=submit]"); pg.wait_for_timeout(300)
            pl = stored(pg)
            copy = [o for o in pl["o"] if o["d"] == d1 and o["x"] == "Comer en el Toloño"]
            check(len(pl["o"]) == 5 and len(copy) == 1 and copy[0].get("t") == "14:00" and copy[0].get("f") == "16:00" and copy[0]["id"] != "o1",
                  "«Comer en el Toloño» copiado al domingo con su hora de inicio y fin")
            check(any(o["id"] == "o1" and o["d"] == d0 for o in pl["o"]) and len(pl["i"]) == 6, "el original sigue en el sábado; los de la agenda, intactos")
            check(same_format(pl), "el formato guardado del plan no cambia (i: [id, día]; o: id, d, t, f, x)")

            # ---------- 5. Lo que estás escribiendo no se pierde al tocar otra cosa
            k = [n for n, o in enumerate(pl["o"]) if o["id"] == "o3"][0]
            pg.click(".plan-ed[data-plan-edit='%d']" % k); pg.wait_for_selector("form.editing .ne-x")
            pg.fill("form.editing .ne-x", "Cena con amigos y postre")
            pg.click("[data-ag-move='%s']" % ids["belenes"]); pg.wait_for_timeout(200)
            check(pg.input_value("form.editing .ne-x") == "Cena con amigos y postre", "editando un plan propio, abrir «Cambiar de día» no borra lo escrito")
            pg.click("[data-ag-go='%s']" % d0); pg.wait_for_timeout(300)
            check(pg.input_value("form.editing .ne-x") == "Cena con amigos y postre", "ir a otro día desde el resumen tampoco")
            pg.fill("form.editing .ne-t", "20:30"); pg.fill("form.editing .ne-f", "22:00")  # y cambiar las horas
            pg.click("form.editing button[type=submit]"); pg.wait_for_timeout(300)
            check(any(o["id"] == "o3" and o["x"] == "Cena con amigos y postre" and o["t"] == "20:30" and o.get("f") == "22:00" for o in stored(pg)["o"]),
                  "y se guarda al pulsar «Guardar», con las horas nuevas")
            tue = pg.locator(".ag-head#ag-%s .ag-sum" % d3).inner_text()
            check(tue == "2 planes (1 propio) · Desde las 18:00; al menos hasta las 22:00" and "2 h 30 min hasta el siguiente" in pg.locator(".ag-day").nth(3).inner_text(),
                  "cambiar las horas recalcula el día: %r" % tue)

            # ---------- 6. Al recargar, todo sigue igual
            before = stored(pg)
            pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            go(pg); open_plan(pg)
            after = stored(pg)
            check(after == before, "recargar: el plan guardado no cambia")
            check(pg.locator(".ag-day > .plan-item").count() == len(after["i"]) + len(after["o"]) == 11, "recargar: salen los 11 planes")
            pg.context.close()

            # ---------- 6b. La hora de fin del día: solo si se sabe cuándo acaba todo lo que tiene hora
            fin = dict(base, i=[[ids["concierto"], d0], [ids["cascanueces"], d1]],
                       o=[{"id": "c1", "d": d0, "t": "18:30", "f": "23:30", "x": "Cena larga"},     # y un concierto a las 19:00
                          {"id": "c2", "d": d1, "t": "10:00", "f": "20:00", "x": "Feria"},          # plan propio largo…
                          {"id": "c3", "d": d1, "t": "12:00", "f": "12:30", "x": "Café"},           # …otro dentro…
                          {"id": "c4", "d": d3, "t": "10:00", "f": "12:00", "x": "Recados"},        # día solo con planes
                          {"id": "c5", "d": d3, "t": "17:00", "f": "19:00", "x": "Cine en casa"}])  # propios con «Hasta»
            pg = phone("fin del día", {"planika_plans": {"a": "p1", "p": [fin]}})
            go(pg); open_plan(pg)
            sums = pg.locator(".ag-sum").all_inner_texts()
            check(sums[0] == "2 planes (1 propio) · Desde las 18:30; al menos hasta las 23:30",
                  "evento sin hora de fin después de un plan propio: no dice que el día acabe a las 23:30 (%r)" % sums[0])
            check("De 18:30 a 23:30" not in text(pg, "#planList"), "…en ningún sitio")
            check("Empieza antes de que acabe el anterior (23:30)" in pg.locator(".ag-day").nth(0).inner_text(), "…y avisa de que empieza antes de que acabe la cena")
            check(sums[1] == "3 planes (2 propios) · Desde las 10:00; al menos hasta las 20:00", "plan propio largo y un evento dentro: %r" % sums[1])
            sun = pg.locator(".ag-day").nth(1).inner_text()
            check("Empieza antes de que acabe «Feria» (20:00)" in sun and "libres" not in sun,
                  "el evento de las 18:00 cae dentro de «Feria» (10:00–20:00): aviso y ningún hueco libre inventado tras «Café»")
            check(sums[2] == "2 planes (2 propios) · De 10:00 a 19:00 (9 h)" and "☕ 5 h libres" in pg.locator(".ag-day").nth(2).inner_text(),
                  "día solo con planes propios con «Hasta»: hora de fin exacta y hueco exacto (%r)" % sums[2])
            pg.context.close()

            # ---------- 7. Límite de planes propios: o se copia todo o nada, con aviso
            full = dict(base, o=[{"id": "f%d" % n, "d": d0, "t": "", "x": "Propio %d" % n} for n in range(18)]
                        + [{"id": "g%d" % n, "d": d1, "t": "1%d:00" % n, "x": "Domingo %d" % n} for n in range(2)])
            pg = phone("límite", {"planika_plans": {"a": "p1", "p": [full]}})
            go(pg); open_plan(pg)
            pg.click("[data-ag-dup='%s']" % d1); pg.fill(".ag-dup .ag-to", d3); pg.click(".ag-dup button[type=submit]"); pg.wait_for_timeout(300)
            check("No caben" in toast(pg) and "No se ha copiado nada" in toast(pg) and len(stored(pg)["o"]) == 20, "duplicar con 20 propios: no se copia ninguno y se avisa (%r)" % toast(pg))
            pg.context.close()

            # ---------- 8. Plan compartido de solo lectura (?miplan=): se ve la agenda, sin cambiar nada
            pg = phone("compartido")
            go(pg, "?miplan=" + b64({"n": base["n"], "i": base["i"], "o": base["o"]}))
            pg.wait_for_selector("#planShared:not([hidden])", timeout=5000)
            check(pg.locator("[data-ag-go]").count() == 3 and pg.locator(".ag-day > .plan-item").count() == 9, "compartido: resumen y los 9 planes")
            check(pg.locator("[data-ag-move]").count() == 0 and pg.locator("[data-ag-dup]").count() == 0 and pg.is_disabled("[data-ag-free]"),
                  "compartido: sin cambiar de día, sin duplicar y el día libre no se puede tocar")
            pg.context.close()

            # ---------- 9. Un plan de un solo día, creado desde la lista: sin resumen de días
            pg = phone("un día")
            go(pg)
            pg.locator(".addplan").first.click(); pg.wait_for_timeout(300)
            open_plan(pg)
            check(pg.locator(".ag-week").count() == 0 and pg.locator(".ag-head").count() == 1 and pg.locator(".ag-day > .plan-item").count() == 1,
                  "un solo día: cabecera y línea de tiempo, sin resumen arriba")
            pg.context.close()

            # ---------- 10. Copia en la nube y versiones: cambiar de día se guarda y se puede volver atrás
            pg = phone("nube", {"planika_plans": {"a": "p1", "p": [base]}})
            go(pg)
            pg.evaluate("PlanikaSync.enableCloud()"); pg.wait_for_timeout(1500)
            check(pg.evaluate("PlanikaSync.status().state") == "synced", "nube: el plan se guarda")
            open_plan(pg)
            pg.click("[data-ag-move='%s']" % ids["belenes"]); pg.fill(".ag-move .ag-to", d1); pg.click(".ag-move button[type=submit]")
            pg.wait_for_timeout(500); pg.evaluate("PlanikaSync.syncNow()"); pg.wait_for_timeout(1200)
            srv = server_plans().get("p1")
            check(srv and day_of(srv["data"], "belenes") == d1 and len(srv["data"]["i"]) == 6 and len(srv["data"]["o"]) == 3,
                  "nube: el cambio de día llega entero (versión %s)" % (srv and srv["version"]))
            check(pg.evaluate("PlanikaSync.status().state") == "synced", "nube: sin cambios pendientes")
            pg.wait_for_selector("#planHist:not([hidden])", timeout=5000)
            pg.click("#planHist"); pg.wait_for_selector("[data-acct='hrestore']", timeout=5000)
            pg.click("[data-acct='hrestore'][data-v='1']"); pg.wait_for_timeout(1500)
            pl, srv = stored(pg), server_plans().get("p1")
            check(day_of(pl, "belenes") == d0 and len(pl["i"]) == 6 and len(pl["o"]) == 3, "versiones: al restaurar, la exposición vuelve al sábado y no falta nada")
            check(srv and day_of(srv["data"], "belenes") == d0 and srv["version"] == 3, "versiones: restaurar crea una versión nueva en la nube (%s)" % (srv and srv["version"]))
            check("Exposición de belenes" in pg.locator(".ag-day").nth(0).inner_text(), "versiones: la agenda lo muestra en el sábado")
            pg.context.close()

            # ---------- 11. Escritorio y otros idiomas
            pg = phone("escritorio", {"planika_plans": {"a": "p1", "p": [base]}}, desktop=True)
            go(pg); open_plan(pg)
            check(pg.locator("[data-ag-go]").count() == 3 and no_overflow(pg), "escritorio: resumen y agenda, sin desbordar")
            pg.context.close()
            for lang, want in (("en", ["3 h free", "2 h until the next one", "From 11:00; the last one starts at 19:15", "No time to get there on foot"]),
                               ("eu", ["3 h libre", "2 h hurrengora arte", "Ez dago oinez iristeko denborarik"])):
                pg = phone("idioma " + lang, {"planika_plans": {"a": "p1", "p": [base]}}, lang=lang)
                go(pg, "?lang=" + lang); open_plan(pg)
                t = text(pg, "#planList")
                miss = [w for w in want if w not in t]
                check(not miss and "hasta el siguiente" not in t, "agenda en %s (faltan: %s)" % (lang, miss))
                pg.context.close()
            b.close()
    finally:
        httpd.shutdown(); mock.terminate(); shutil.rmtree(tmp, ignore_errors=True)
    print("\nErrores de JavaScript / peticiones al Supabase real:", len(errors))
    for e in errors[:15]:
        print("  ", e)
    print("Fallos:", fails)
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
