"""Pruebas en Chromium de que ningún camino de «Mis planes» recorta un plan sin avisar (PR «import data integrity»).

Cubre: importar con ?miplan= (20/21 planes propios, 40/41 planes), datos guardados por versiones anteriores
(planika_plans y el antiguo planika_plan, más de 50 planes), enlaces rotos (sin tocar lo que hay), duplicar, abrir un
plan compartido en vivo (?plan=), recuperar de la papelera, la copia en la nube con un plan que no cabe, compartir un
plan que no cabe y el aviso en los 5 idiomas.

Usa la web de verdad (site/) con datos de prueba y el Supabase simulado (tests/js/mock_supabase.mjs); nunca llama al
Supabase real. Uso: pip install playwright && python3 tests/js/e2e_planes.py
"""
import base64
import json
from datetime import date, timedelta
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from e2e_cuentas import build_site, free_port  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
fails, errors = [], []
LIVE_ID = "L" * 22


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


# Un día que siempre está por venir (con una fecha fija, desde el 6 dic 2026 el plan ya había pasado y la prueba fallaba)
FUTURE_DAY = (date.today() + timedelta(days=20)).isoformat()


def plan(pid, n, ni, no, day=FUTURE_DAY):
    return {"id": pid, "n": n, "i": [["ev%d" % k, day] for k in range(ni)],
            "o": [{"id": "n%d" % k, "d": day, "t": "", "x": "Plan propio %d" % k} for k in range(no)]}


def b64(obj):
    raw = obj if isinstance(obj, (bytes, str)) else json.dumps(obj)
    raw = raw.encode() if isinstance(raw, str) else raw
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


# Lo que dice el aviso en cada idioma (debe salir traducido, con los números)
OVER = {"es": "Este plan tiene 41 planes y 21 planes propios", "eu": "Plan honek 41 plan eta 21 plan propio ditu",
        "ca": "Aquest pla té 41 plans i 21 plans propis", "gl": "Este plan ten 41 plans e 21 plans propios",
        "en": "This plan has 41 plans and 21 own plans"}


def main():
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, "site")
    build_site(site)
    mock = subprocess.Popen(["node", os.path.join(ROOT, "tests", "js", "run_mock.mjs")], stdout=subprocess.PIPE, text=True)
    mock_url = mock.stdout.readline().strip()
    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/" % port
    live_plan = plan("x", "Plan en vivo", 40, 20)

    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def phone(tag, store=None, lang=None):
                ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="es-ES")
                seed = "".join("localStorage.setItem(%s, %s);" % (json.dumps(k), json.dumps(v if isinstance(v, str) else json.dumps(v)))
                               for k, v in (store or {}).items())
                ctx.add_init_script("window.PLANIKA_SUPABASE_URL = %s; try { if (!sessionStorage.seeded) { %s sessionStorage.seeded = 1; }"
                                    " localStorage.setItem('planika_analytics_consent', 'rejected'); %s } catch (e) {}"
                                    % (json.dumps(mock_url), seed, ("localStorage.setItem('planika_lang', %s);" % json.dumps(lang)) if lang else ""))

                def route(r, *_):
                    u = r.request.url
                    if u.endswith("/rpc/shared_plan_get"):  # el plan compartido en vivo (simulado)
                        return r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"},
                                         body=json.dumps([{"plan_id": LIVE_ID, "plan": {"n": live_plan["n"], "i": live_plan["i"], "o": live_plan["o"]},
                                                           "plan_version": 3, "plan_updated": "2026-12-01T10:00:00Z", "plan_locked": False, "plan_owned": True}]))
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

            def stored(pg):
                return pg.evaluate("JSON.parse(localStorage.getItem('planika_plans') || 'null')")

            def counts(pg, pid=None):
                s = stored(pg)
                pl = [x for x in s["p"] if pid is None or x["id"] == pid] if s else []
                return (len(pl[0]["i"]), len(pl[0]["o"])) if pl else None

            def toast(pg):
                return (pg.text_content("#toast") or "").strip()

            def over(pg):  # el aviso de lo que sobra ("" si no está: también en versiones sin aviso)
                loc = pg.locator("#planOver")
                return (loc.text_content() or "").strip() if loc.count() and loc.is_visible() else ""

            # ---------- 1. Importar con ?miplan=: en el límite entra entero; por encima, entero y con aviso
            for ni, no in ((0, 20), (0, 21), (40, 0), (41, 0), (40, 20), (41, 21)):
                pg = phone("miplan %d/%d" % (ni, no))
                go(pg, "?miplan=" + b64({"n": "Importado", "i": plan("x", "", ni, 0)["i"], "o": plan("x", "", 0, no)["o"]}))
                over_ = ni > 40 or no > 20
                pg.wait_for_selector("#planShared:not([hidden])", timeout=5000)
                check(bool(over(pg)) == over_, "?miplan= %d planes / %d propios: aviso %s" % (ni, no, "visible" if over_ else "oculto"))
                pg.click("#planSave"); pg.wait_for_timeout(400)
                check(counts(pg) == (ni, no), "?miplan= %d/%d: se guarda entero (%s)" % (ni, no, counts(pg)))
                go(pg)
                check(counts(pg) == (ni, no), "?miplan= %d/%d: sigue entero tras recargar (%s)" % (ni, no, counts(pg)))
                pg.context.close()

            # ---------- 2. Datos guardados por versiones anteriores
            big = plan("big", "Puente grande", 45, 22)
            pg = phone("antiguo", {"planika_plans": {"a": "big", "p": [big, plan("otro", "Otro", 2, 1)]}})
            go(pg)
            check(counts(pg, "big") == (45, 22) and counts(pg, "otro") == (2, 1), "planika_plans con 45/22: se carga entero (%s)" % (counts(pg, "big"),))
            pg.click("#planPill"); pg.wait_for_selector("#planDlg[open]")
            check("45" in over(pg) and "22" in over(pg), "el plan que no cabe lo avisa: %r" % over(pg))
            pg.fill("#planNoteText", "Uno más"); pg.click("#planNoteForm button[type=submit]"); pg.wait_for_timeout(300)
            check(counts(pg, "big") == (45, 22) and "45 planes y 22 planes propios" in toast(pg), "no deja añadir más y explica qué sobra: %r" % toast(pg))
            pg.fill("#planName", "Puente grande 2"); pg.dispatch_event("#planName", "input"); pg.wait_for_timeout(300)
            go(pg)
            check(counts(pg, "big") == (45, 22), "tras cambiar el nombre y recargar, sigue entero (%s)" % (counts(pg, "big"),))
            pg.context.close()
            # el plan único de versiones muy antiguas (planika_plan)
            pg = phone("legado", {"planika_plan": plan("viejo", "Plan de antes", 41, 21)})
            go(pg)
            check(counts(pg) == (41, 21), "planika_plan (versión antigua) con 41/21: pasa entero a «Mis planes» (%s)" % (counts(pg),))
            pg.context.close()
            # más de 50 planes (p. ej. traídos de la nube): no se pierde ninguno al cargar
            many = [plan("p%d" % k, "Plan %d" % k, 1, 0) for k in range(55)]
            pg = phone("55 planes", {"planika_plans": {"a": "p0", "p": many}})
            go(pg)
            check(len(stored(pg)["p"]) == 55, "55 planes guardados: se cargan los 55 (%d)" % len(stored(pg)["p"]))
            pg.context.close()

            # ---------- 3. Enlaces rotos: aviso y no se toca nada
            mine = {"a": "m1", "p": [plan("m1", "Mi plan de siempre", 3, 2)]}
            for label, q in (("base64 roto", "!!!no-es-base64"), ("no es JSON", b64("esto no es json")),
                             ("una lista", b64([1, 2])), ("«o» no es lista", b64({"n": "x", "o": "x"})),
                             ("600 planes propios", b64({"n": "x", "i": [], "o": plan("x", "", 0, 600)["o"]}))):
                pg = phone("roto " + label, {"planika_plans": mine})
                go(pg)
                before = pg.evaluate("localStorage.getItem('planika_plans')")
                go(pg, "?miplan=" + q)
                after = pg.evaluate("localStorage.getItem('planika_plans')")
                check("no se puede leer" in toast(pg) and after == before and not pg.is_visible("#planShared"),
                      "enlace roto (%s): aviso y «Mis planes» intacto" % label)
                pg.context.close()

            # ---------- 4. Duplicar
            pg = phone("duplicar", {"planika_plans": {"a": "big", "p": [big]}})
            go(pg)
            pg.click("#planPill"); pg.wait_for_selector("#planDlg[open]")
            pg.click("#planDup"); pg.wait_for_timeout(400)
            s = stored(pg)
            copy = [x for x in s["p"] if x["id"] != "big"]
            check(len(s["p"]) == 2 and counts(pg, "big") == (45, 22) and copy and (len(copy[0]["i"]), len(copy[0]["o"])) == (45, 22),
                  "duplicar un plan de 45/22: copia entera y el original intacto")
            check(bool(over(pg)), "la copia también avisa de lo que sobra")
            pg.context.close()

            # ---------- 5. Plan compartido en vivo (?plan=): entra entero
            pg = phone("en vivo")
            go(pg, "?plan=" + LIVE_ID)
            pg.wait_for_selector("#planShared:not([hidden])", timeout=8000)
            check(not over(pg), "plan en vivo de 40/20: sin aviso")
            pg.click("#planSave"); pg.wait_for_timeout(400)
            check(counts(pg) == (40, 20), "plan en vivo guardado entero (%s)" % (counts(pg),))
            pg.context.close()

            # ---------- 6. Compartir un plan que no cabe: no se crea el enlace y se explica
            pg = phone("compartir", {"planika_plans": {"a": "big", "p": [big]}})
            go(pg)
            pg.click("#planPill"); pg.wait_for_selector("#planDlg[open]")
            pg.click("#planCopy"); pg.wait_for_timeout(300)
            check("No se ha borrado nada" in toast(pg) and not stored(pg)["p"][0].get("s"), "compartir un plan de 45/22: aviso y sin enlace en vivo")
            pg.context.close()

            # ---------- 7. Copia en la nube: el que no cabe ni se envía; el resto se guarda; recuperar de la papelera
            pg = phone("nube", {"planika_plans": {"a": "ok", "p": [plan("ok", "Cabe justo", 40, 20), big]}})
            go(pg)
            pg.evaluate("PlanikaSync.enableCloud()"); pg.wait_for_timeout(1500)
            st = pg.evaluate("(() => { const s = PlanikaSync.status(); return [s.state, s.pending, s.problem && s.problem.kind, s.problem && s.problem.id]; })()")
            check(st == ["rejected", 1, "over", "big"], "nube: el de 45/22 no se envía y queda pendiente con su aviso (%s)" % st)
            check("tiene más de lo que cabe en la nube" in pg.inner_text("#cloudLine"), "nube: texto del aviso: %r" % pg.inner_text("#cloudLine"))
            check(counts(pg, "big") == (45, 22) and counts(pg, "ok") == (40, 20), "nube: los dos planes siguen enteros aquí")
            # recuperar: se borra «Cabe justo» y se trae de la papelera
            pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            pg.evaluate("() => { const s = JSON.parse(localStorage.planika_plans); s.a = 'ok'; localStorage.planika_plans = JSON.stringify(s); }")
            go(pg)
            pg.click("#planPill"); pg.wait_for_selector("#planDlg[open]")
            pg.once("dialog", lambda d: d.accept())
            pg.click("#planDel"); pg.wait_for_timeout(1500)
            pg.evaluate("PlanikaSync.syncNow()"); pg.wait_for_timeout(1000)
            trash = pg.evaluate("PlanikaSync.status().trash")
            check(counts(pg, "ok") is None and trash and trash[0]["id"] == "ok", "nube: borrado, en la papelera")
            pg.evaluate("t => PlanikaSync.restore(t.id, t.v)", trash[0]); pg.wait_for_timeout(1000)
            check(counts(pg, "ok") == (40, 20), "nube: recuperado de la papelera entero (%s)" % (counts(pg, "ok"),))
            pg.context.close()

            # ---------- 8. El aviso en los 5 idiomas
            for lang, want in OVER.items():
                pg = phone("idioma " + lang, {"planika_plans": {"a": "big", "p": [plan("big", "Puente", 41, 21)]}}, lang=lang)
                go(pg, "?lang=" + lang)
                pg.click("#planPill"); pg.wait_for_selector("#planDlg[open]")
                txt = over(pg)
                check(want in txt, "aviso en %s: %r" % (lang, txt[:70]))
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
