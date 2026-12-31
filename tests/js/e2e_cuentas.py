"""Prueba de extremo a extremo de «Tu cuenta» con la web de verdad (site/: app.js, sync.js, i18n.js…) en Chromium,
dos navegadores independientes (dos «móviles») y el Supabase simulado (tests/js/mock_supabase.mjs). Nunca llama al
Supabase real: las peticiones a supabase.co se bloquean y la prueba falla si alguna sale.

Uso: pip install playwright && python3 tests/js/e2e_cuentas.py [carpeta_capturas]
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from datetime import date, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from planes import static, util  # noqa: E402
from planes.classify import CATEGORIES  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "planika-e2e")
os.makedirs(OUT, exist_ok=True)
fails, errors, cloud = [], [], []


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


def build_site(tmp):
    skip = {"p", "e", "c", "t", "feeds", "boletin", "capturas", "ig", "data"}
    shutil.copytree(os.path.join(ROOT, "site"), tmp, ignore=lambda d, names: [n for n in names if d == os.path.join(ROOT, "site") and n in skip])
    d0 = date.today() + timedelta(days=(5 - date.today().weekday()) % 7 or 7)
    evs = [util.event("Agenda de prueba", str(i), t, (d0 + timedelta(days=i % 2)).isoformat(), time=h, province_code="01",
                      city="Vitoria-Gasteiz", venue=v, category=c, url="https://example.org/%d" % i)
           for i, (t, h, v, c) in enumerate([("Concierto de Navidad", "19:00", "Teatro Principal", "musica"),
                                             ("Mercado de artesanía", "11:00", "Plaza de los Fueros", "gastro"),
                                             ("Cuentacuentos", "17:00", "Biblioteca", "infantil"),
                                             ("Visita a la Catedral", "12:00", "Catedral", "naturaleza")])]
    payload = {"updated_at": util.stamp(), "from": date.today().isoformat(), "to": (date.today() + timedelta(days=30)).isoformat(), "days": 30,
               "categories": [{"key": k, "name": n, "icon": i} for k, n, i in CATEGORIES],
               "provinces": [{"code": c, "name": n, "ccaa": a} for c, n, a in util.PROVINCIAS], "sources": [], "events": static.default_order(evs)}
    static.write_data(os.path.join(tmp, "data"), payload)
    return [e["id"] for e in payload["events"]]


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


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

    def mail(email):
        import urllib.request
        with urllib.request.urlopen(mock_url + "/__mail?e=" + email) as r:
            return json.loads(r.read() or "null")

    try:
        with sync_playwright() as p:
            try:
                b = p.chromium.launch()
            except Exception:
                b = p.chromium.launch(executable_path="/usr/bin/google-chrome")

            def phone(tag):
                ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="es-ES")
                ctx.add_init_script("window.PLANIKA_SUPABASE_URL = %s; try { localStorage.setItem('planika_analytics_consent', 'rejected'); } catch (e) {}" % json.dumps(mock_url))
                def route(r, tag=tag):
                    u = r.request.url
                    if u.startswith(mock_url):
                        cloud.append((tag, u))
                    if "supabase.co" in u:
                        errors.append("[%s] petición al Supabase real bloqueada: %s" % (tag, u))
                        return r.abort()
                    if "googletagmanager" in u or "google-analytics" in u:
                        return r.abort()
                    return r.continue_()
                ctx.route("**/*", route)
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append("[%s] %s" % (tag, e)))
                pg.on("console", lambda m: m.type == "error" and "net::ERR" not in m.text and errors.append("[%s] %s" % (tag, m.text)))
                pg.goto(url)
                pg.wait_for_selector(".addplan", timeout=10000)
                return pg

            def state(pg):
                return pg.evaluate("PlanikaSync.status().state")

            def wait_state(pg, want, timeout=8):
                t = time.time()
                while time.time() - t < timeout:
                    if state(pg) == want:
                        return True
                    pg.wait_for_timeout(150)
                return False

            def open_acct(pg):
                pg.evaluate("document.querySelector('#menuBtn').click()")
                pg.wait_for_selector("#sidemenu.open", timeout=5000)
                pg.evaluate("document.querySelector('[data-menu=\"acct\"]').closest('details').open = true")  # «Tu cuenta» va en un desplegable cerrado
                pg.click('[data-menu="acct"]')

            def login(pg, email):
                open_acct(pg); pg.wait_for_selector("#acctMail")
                pg.fill("#acctMail", email); pg.click("#acctMailForm button[type=submit]")
                pg.wait_for_selector("#acctCode")
                pg.fill("#acctCode", mail(email)["code"]); pg.click("#acctCodeForm button[type=submit]")
                pg.wait_for_selector(".acct-who", timeout=8000)

            # ---------- móvil A: guarda un plan y un favorito; sin activar la copia en la nube no sale nada
            a = phone("A")
            a.locator(".addplan").first.tap(); a.wait_for_timeout(300)
            a.locator(".fav").first.tap(); a.wait_for_timeout(2500)
            check(state(a) == "local" and a.evaluate("!PlanikaSync.status().signed"), "guardar no crea cuenta (estado %s)" % state(a))
            check(not [c for c in cloud if c[0] == "A"], "ninguna petición a Supabase sin activarla (%d)" % len([c for c in cloud if c[0] == "A"]))
            a.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            a.click("#planPill"); a.wait_for_timeout(300)
            a.click("#planBack"); a.wait_for_timeout(300)
            line = a.inner_text("#cloudLine")
            check("Guarda tus planes en la nube" in line, "«Mis planes» invita a activarla: %r" % line)
            a.screenshot(path=os.path.join(OUT, "cuenta-1-mis-planes.png"))
            a.click("#cloudLine"); a.wait_for_selector('[data-acct="enable"]')
            a.screenshot(path=os.path.join(OUT, "cuenta-2-activar.png"))
            a.click('[data-acct="enable"]')
            check(wait_state(a, "synced"), "al activarla, el plan sube a la nube")
            check(a.evaluate("PlanikaSync.status().anon") is True, "la cuenta es anónima")
            a.wait_for_selector("#acctMail")
            a.screenshot(path=os.path.join(OUT, "cuenta-2b-anonima.png"))
            a.fill("#acctMail", "ana@ejemplo.com"); a.click("#acctMailForm button[type=submit]"); a.wait_for_selector("#acctCode")
            a.screenshot(path=os.path.join(OUT, "cuenta-3-codigo.png"))
            a.fill("#acctCode", mail("ana@ejemplo.com")["code"]); a.click("#acctCodeForm button[type=submit]")
            a.wait_for_selector(".acct-who", timeout=8000)
            check("ana@ejemplo.com" in a.inner_text(".acct-who"), "correo añadido a la cuenta (código de 6 cifras)")
            a.screenshot(path=os.path.join(OUT, "cuenta-4-con-correo.png"))
            a.click("#acctClose")

            # ---------- móvil B: entra con el mismo correo y recibe plan y favorito
            bp = phone("B")
            login(bp, "ana@ejemplo.com")
            check(wait_state(bp, "synced"), "B sincronizado")
            nb = bp.evaluate("JSON.parse(localStorage.planika_plans).p.length")
            check(nb == 1, "B tiene el plan de A (%d)" % nb)
            check(bp.evaluate("JSON.parse(localStorage.planika_favs).length") == 1, "B tiene el favorito de A")
            bp.click("#acctClose")
            # B añade un plan propio a ese plan; A lo recibe
            bp.click("#planPill"); bp.wait_for_selector("#plansList [data-open-plan]")
            bp.locator("#plansList [data-open-plan]").first.click(); bp.wait_for_selector("#planNoteText")
            bp.fill("#planNoteText", "Comer en el Casco Viejo"); bp.fill("#planNoteTime", "14:00"); bp.click("#planNoteForm button[type=submit]")
            bp.wait_for_timeout(300)
            check(wait_state(bp, "synced"), "B sube el plan propio")
            a.evaluate("PlanikaSync.syncNow()"); a.wait_for_timeout(600)
            notes = a.evaluate("JSON.parse(localStorage.planika_plans).p[0].o.map(o => o.x)")
            check(notes == ["Comer en el Casco Viejo"], "A recibe el cambio de B: %r" % notes)
            # versiones anteriores
            bp.wait_for_selector("#planHist:not([hidden])", timeout=5000)
            bp.click("#planHist"); bp.wait_for_selector(".acct-row")
            rows = bp.locator(".acct-row").count()
            check(rows >= 2, "versiones anteriores del plan (%d)" % rows)
            bp.screenshot(path=os.path.join(OUT, "cuenta-5-versiones.png"))
            bp.locator('.acct-row [data-acct="hrestore"]').first.click(); bp.wait_for_timeout(800)
            check(bp.evaluate("JSON.parse(localStorage.planika_plans).p[0].o.length") == 0, "restaurar la versión de antes del plan propio")
            # A borra el plan → B lo ve en la papelera y lo recupera
            a.evaluate("PlanikaSync.syncNow()"); a.wait_for_timeout(500)
            a.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            a.click("#planPill"); a.wait_for_timeout(200)
            if a.locator("#plansView:not([hidden]) [data-open-plan]").count():
                a.locator("#plansView:not([hidden]) [data-open-plan]").first.click(); a.wait_for_timeout(200)
            a.once("dialog", lambda d: d.accept())
            a.click("#planDel"); a.wait_for_timeout(300)
            check(wait_state(a, "synced"), "A borra el plan")
            bp.evaluate("PlanikaSync.syncNow()"); bp.wait_for_timeout(600)
            check(bp.evaluate("JSON.parse(localStorage.planika_plans).p.length") == 0, "desaparece en B")
            bp.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            open_acct(bp)
            bp.wait_for_selector('[data-acct="restore"]')
            bp.screenshot(path=os.path.join(OUT, "cuenta-6-papelera.png"))
            bp.click('[data-acct="restore"]'); bp.wait_for_timeout(800)
            check(bp.evaluate("JSON.parse(localStorage.planika_plans).p.length") == 1, "recuperado desde la papelera")
            # sin conexión: el cambio espera y sube al volver
            bp.context.set_offline(True); bp.evaluate("window.dispatchEvent(new Event('offline'))")
            bp.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            bp.locator(".fav").nth(1).tap(); bp.wait_for_timeout(1800)
            check(state(bp) == "offline", "sin conexión: %s" % state(bp))
            bp.context.set_offline(False); bp.evaluate("window.dispatchEvent(new Event('online'))")
            check(wait_state(bp, "synced"), "al volver la conexión, sube lo pendiente")
            # en inglés también
            a.goto(url + "?lang=en"); a.wait_for_selector(".addplan")
            open_acct(a); a.wait_for_selector(".acct-who")
            check("Signed in as" in a.inner_text("#acctBody") and "Your account" in a.inner_text("#acctTitle"), "traducido (inglés)")
            # cerrar sesión: este dispositivo queda limpio y la nube intacta
            a.once("dialog", lambda d: d.accept())
            a.click('[data-acct="signout"]'); a.wait_for_timeout(600)
            check(a.evaluate("JSON.parse(localStorage.planika_plans).p.length") == 0, "cerrar sesión limpia este dispositivo")
            bp.evaluate("PlanikaSync.syncNow()"); bp.wait_for_timeout(500)
            check(bp.evaluate("JSON.parse(localStorage.planika_plans).p.length") == 1, "la nube sigue intacta para B")
            b.close()
    finally:
        httpd.shutdown(); mock.terminate(); shutil.rmtree(tmp, ignore_errors=True)
    print("\nErrores de consola / peticiones al Supabase real:", len(errors))
    for e in errors[:15]:
        print("  ", e)
    print("Fallos:", fails)
    sys.exit(1 if fails or errors else 0)


if __name__ == "__main__":
    main()
