"""Pruebas en Chromium de «＋ Mi plan»: en cuanto tienes un plan, aunque sea uno solo, pregunta a cuál lo añades o si
abres uno nuevo con él. Sin planes (o con solo el vacío y sin nombre que acabas de abrir) lo añade directamente.

Uso: pip install playwright && python3 tests/js/e2e_elegir_plan.py [carpeta para capturas]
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

            def phone(store):
                ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="es-ES")
                ctx.add_init_script(seed_script(store))
                ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto("http://127.0.0.1:%d/" % port)
                pg.wait_for_selector(".addplan", timeout=10000)
                pg.wait_for_timeout(300)
                return pg

            def plans(pg):
                return pg.evaluate("JSON.parse(localStorage.getItem('planika_plans') || 'null')") or {"p": []}

            def tap(pg, key):
                pg.locator(".addplan[data-plan='%s']" % ids[key]).first.click()
                pg.wait_for_timeout(300)

            def picker(pg):
                return pg.evaluate("document.getElementById('pickDlg').open")

            def rows(pg):
                return pg.eval_on_selector_all("#pickList [data-pick]", "e => e.map(x => x.innerText.replace(/\\s+/g, ' ').trim())")

            def label(pg, key):
                return pg.inner_text(".addplan[data-plan='%s']" % ids[key]).strip()

            def close_all(pg):
                pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
                pg.wait_for_timeout(150)

            # ---------- 1. Sin planes: se añade directamente a uno nuevo, sin preguntar
            pg = phone({})
            tap(pg, "mercado")
            st = plans(pg)
            check(not picker(pg), "sin planes, «＋ Mi plan» no pregunta")
            check(len(st["p"]) == 1 and [x[0] for x in st["p"][0]["i"]] == [ids["mercado"]], "y lo guarda en un plan nuevo")
            check(label(pg, "mercado") == "✓ En tu plan", "el botón pasa a «✓ En tu plan»")
            pg.context.close()

            # ---------- 2. Con un solo plan: pregunta (ese plan o uno nuevo)
            one = {"id": "p1", "n": "Puente en Vitoria", "i": [[ids["mercado"], d0]], "o": [{"id": "o1", "d": d0, "t": "14:00", "x": "Comer"}]}
            pg = phone({"planika_plans": {"a": "p1", "p": [one]}})
            before = json.dumps(plans(pg), sort_keys=True)
            tap(pg, "concierto")
            r = rows(pg)
            check(picker(pg), "con un solo plan, «＋ Mi plan» pregunta a cuál")
            check(len(r) == 1 and r[0].startswith("Puente en Vitoria"), "sale ese plan para elegirlo (%s)" % r)
            check(pg.is_visible("#pickNew") and "Nuevo plan" in pg.inner_text("#pickNew"), "y «＋ Nuevo plan con este»")
            check(json.dumps(plans(pg), sort_keys=True) == before, "preguntar no cambia nada todavía")
            if shots:
                pg.screenshot(path=os.path.join(shots, "elegir-plan-1.jpg"), type="jpeg", quality=88)
            pg.click("#pickClose"); pg.wait_for_timeout(200)
            check(not picker(pg) and json.dumps(plans(pg), sort_keys=True) == before and label(pg, "concierto") == "＋ Mi plan",
                  "cerrar con ✕ no añade nada")

            # 2a. Elegir el plan que hay
            tap(pg, "concierto")
            pg.click("#pickList [data-pick='p1']"); pg.wait_for_timeout(300)
            st = plans(pg)
            check(not picker(pg) and len(st["p"]) == 1, "al elegirlo se cierra y sigue habiendo un plan")
            check([x[0] for x in st["p"][0]["i"]] == [ids["mercado"], ids["concierto"]], "y el concierto queda en «Puente en Vitoria»")
            check(st["p"][0]["o"] == one["o"], "sin tocar los planes propios que ya tenía")
            check(label(pg, "concierto") == "✓ En tu plan", "el botón del concierto pasa a «✓ En tu plan»")

            # 2b. Uno que ya está: sale marcado y tocarlo lo quita
            tap(pg, "mercado")
            r = rows(pg)
            check(picker(pg) and len(r) == 1 and r[0].startswith("✓ Puente en Vitoria") and "tócalo para quitarlo" in r[0],
                  "si ya está en el plan, sale marcado «✓ … Ya está: tócalo para quitarlo»")
            pg.click("#pickList [data-pick='p1']"); pg.wait_for_timeout(300)
            st = plans(pg)
            check([x[0] for x in st["p"][0]["i"]] == [ids["concierto"]] and label(pg, "mercado") == "＋ Mi plan", "y al tocarlo se quita")

            # 2c. Nuevo plan con este
            tap(pg, "cascanueces")
            pg.click("#pickNew"); pg.wait_for_timeout(400)
            st = plans(pg)
            new = [q for q in st["p"] if q["id"] != "p1"]
            check(len(st["p"]) == 2 and len(new) == 1 and [x[0] for x in new[0]["i"]] == [ids["cascanueces"]],
                  "«＋ Nuevo plan con este» crea un segundo plan solo con él")
            check([x[0] for x in st["p"][0]["i"]] == [ids["concierto"]], "y el primero se queda como estaba")
            check(pg.evaluate("document.getElementById('planDlg').open"), "y abre el plan nuevo para ponerle nombre")
            close_all(pg)

            # ---------- 3. Con dos planes: pregunta igual que antes, con los dos
            tap(pg, "jazz")
            r = rows(pg)
            check(picker(pg) and len(r) == 2, "con dos planes pregunta entre los dos (%d)" % len(r))
            if shots:
                pg.screenshot(path=os.path.join(shots, "elegir-plan-2.jpg"), type="jpeg", quality=88)
            pg.click("#pickList [data-pick='p1']"); pg.wait_for_timeout(300)
            check(ids["jazz"] in [x[0] for x in plans(pg)["p"][0]["i"]], "y lo añade al elegido")
            pg.context.close()

            # ---------- 4. Solo el plan vacío y sin nombre de «＋ Nuevo plan»: se añade a ese, sin preguntar
            pg = phone({})
            pg.click("#planPill"); pg.wait_for_timeout(300)
            if pg.is_visible("#planBack"):
                pg.click("#planBack"); pg.wait_for_timeout(200)
            pg.click("#plansNew"); pg.wait_for_timeout(300)
            close_all(pg)
            tap(pg, "catedral")
            st = plans(pg)
            check(not picker(pg), "con solo el plan vacío recién abierto, no pregunta")
            check(len(st["p"]) == 1 and [x[0] for x in st["p"][0]["i"]] == [ids["catedral"]], "y lo añade a ese, sin crear otro")
            pg.context.close()

            # ---------- 5. Un plan compartido bloqueado (no se puede cambiar) no cuenta: sin otros, se añade directo
            locked = {"id": "p9", "n": "De Ane", "s": "A" * 22, "v": 1, "h": "x", "lk": 1, "i": [[ids["mercado"], d0]], "o": []}
            pg = phone({"planika_plans": {"a": "p9", "p": [locked]}})
            tap(pg, "concierto")
            st = plans(pg)
            mine = [q for q in st["p"] if q["id"] != "p9"]
            check(not picker(pg) and len(mine) == 1 and [x[0] for x in mine[0]["i"]] == [ids["concierto"]],
                  "si el único plan es uno compartido bloqueado, no pregunta y abre uno tuyo")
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
