"""Prueba de extremo a extremo del panel (site/panel.html + panel.js) en Chromium contra el Supabase simulado
(tests/js/mock_supabase.mjs). Nunca llama al Supabase real: las peticiones a supabase.co se bloquean y la prueba falla
si alguna sale.

Cubre: privacidad (antes de entrar no se ve nada; el formulario no crea cuentas ni dice qué correos tienen acceso; una
cuenta sin permiso se cierra al momento; la sesión caduca a los 7 días), entrar con código, aprobar (DESTACADO de lanzamiento y por pago), descartar, quitar de la
web, volver a pendiente, la regla de los 20 primeros, texto de los envíos sin HTML ni enlaces javascript:, «Quién
publica», «Contactos», «Cuentas», «Visitas» (sin conectar y con datos), sesión que sobrevive a recargar y que se renueva sola, y el
diseño en móvil sin desbordes.

Uso: pip install playwright && python3 tests/js/e2e_panel.py [carpeta_capturas]
"""
import hashlib
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.request
from datetime import date, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "planika-e2e-panel")
os.makedirs(OUT, exist_ok=True)
fails, errors, cloud, dialogs = [], [], [], []
ADMIN = "admin@ejemplo.org"


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def ev(title, days=10, kind="evento", **kw):
    d = (date.today() + timedelta(days=days)).isoformat()
    base = {"kind": kind, "title": title, "start": d, "end": d, "time": "20:00", "city": "Vitoria-Gasteiz", "province_code": "01",
            "venue": "Sala Prueba", "address": "Calle Falsa 1", "category": "escena", "free": False, "price": "12 €",
            "organizer": "Org " + title, "url": "https://example.org/" + title.replace(" ", "-"), "description": "Descripción de " + title}
    base.update(kw)
    return base


def main():
    mock = subprocess.Popen(["node", os.path.join(ROOT, "tests", "js", "run_mock.mjs")], stdout=subprocess.PIPE, text=True)
    mock_url = mock.stdout.readline().strip()

    def call(path, body=None):
        req = urllib.request.Request(mock_url + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "apikey": "test"}, method="GET" if body is None else "POST")
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read() or "null")

    def subs():
        return {s["data"]["title"]: s for s in call("/__subs")}

    # 19 ya aprobados (queda 1 destacado de lanzamiento) + los pendientes
    old = [{"status": "approved", "featured": True, "decided_at": "2026-11-20T10:00:00Z", "email": "viejo%d@example.org" % i,
            "created_at": "2026-11-%02dT09:00:00Z" % (i + 1), "data": ev("Antiguo %d" % i, days=-40)} for i in range(19)]
    old[0]["data"] = ev("Evento programado", days=250)
    old[1]["data"] = ev("Evento visible", days=20)
    pend = [
        {"email": "killteam@example.org", "plan": "gratis", "data": ev("Kill Team", category="ocio")},
        {"email": "comedia@example.org", "plan": "destacado", "data": ev("Fantasmas de la Comedia", days=12)},
        {"email": "comedia@example.org", "plan": "gratis", "data": ev("Orgasmos 2", days=7)},
        {"email": "theta@example.org", "plan": "gratis", "data": ev("ThetaHealing", category="bienestar")},
        {"email": "xss@example.org", "plan": "gratis", "data": ev('<img src=x onerror="window.__xss=1">Malo', url="javascript:window.__xss=2",
                                                                   description="<script>window.__xss=3</script>")},
        {"email": "bar@example.org", "plan": "gratis", "data": ev("Bar del Casco", kind="lugar", category="ocio", horario="L-D 18-02")},
    ]
    # La cuenta de administración y una cuenta normal de «Mis planes» ya existen; el panel no crea cuentas
    # Contactos de la campaña (pestaña «Contactos»)
    oc = [
        {"key": "older.example", "name": "Sala Antigua", "kind": "local", "emails": [],
         "channel": "formulario", "last_reply_at": "2026-12-07T18:00:00Z", "first_at": "2026-12-06T09:00:00Z",
         "status": "respondio", "pending_reply": True, "accepted": "dudoso"},
        {"key": "salabar@gmail.com", "name": "Sala Bar", "kind": "local", "tipo": "Bar", "city": "Bilbao", "province": "Bizkaia", "emails": ["salabar@gmail.com", "sala+info@example.org"],
         "channel": "formulario", "first_at": "2026-12-08T09:00:00Z", "emails_sent": 0, "last_reply_at": "2026-12-08T10:00:00Z", "status": "respondio",
         "pending_reply": True, "note": "Respondió: ¿Cómo funciona?", "accepted": "si"},
        {"key": "comedia@example.org", "name": "Teatro Comedia", "kind": "local", "emails": ["comedia@example.org"], "channel": "email",
         "first_at": "2026-12-07T09:00:00Z", "emails_sent": 2, "status": "respondio", "pending_reply": True,
         "accepted": "si", "info_sent": True, "replied_after": True, "wants": "si", "last_reply_at": "2026-12-08T12:00:00Z"},
        {"key": "vitoria.example", "name": "Ayuntamiento de Vitoria", "kind": "ayuntamiento", "emails": ["cultura@vitoria.example"], "channel": "email",
         "first_at": "2026-12-07T08:00:00Z", "emails_sent": 1, "status": "sin_respuesta", "pending_reply": False},
        {"key": "rebote.example", "name": "Escape Rebote", "kind": "local", "emails": ["info@rebote.example"], "channel": "email",
         "first_at": "2026-12-07T07:00:00Z", "emails_sent": 1, "status": "rebote", "pending_reply": True, "note": "Rebote: dominio no encontrado"},
        {"key": "nointeresa.example", "name": "No Interesa", "kind": "local", "emails": ["hola@nointeresa.example"], "channel": "email",
         "first_at": "2026-12-07T06:00:00Z", "emails_sent": 1, "status": "baja", "pending_reply": True, "note": '<img src=x onerror="window.__xss=9">No, gracias'},
        {"key": "auto.example", "name": "Solo Auto", "kind": "local", "emails": ["no-reply@auto.example"], "channel": "formulario",
         "first_at": "2026-12-07T05:00:00Z", "emails_sent": 0, "status": "automatica", "pending_reply": False},
    ]
    call("/__seed", {"submissions": pend + old, "admins": [ADMIN.upper()], "ga": None, "outreach": oc,
                     "users": [{"email": ADMIN, "confirmed": True}, {"email": "otra@ejemplo.org", "confirmed": True}]})
    # Una cuenta anónima (copia en la nube sin correo): solo debe salir en cifras
    call("/auth/v1/signup", {})

    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=os.path.join(ROOT, "site")))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/panel.html" % port

    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
            ctx.add_init_script("window.PLANIKA_SUPABASE_URL = %s;" % json.dumps(mock_url))

            def route(r):
                u = r.request.url
                if u == mock_url + "/rest/v1/rpc/admin_outreach" and r.request.method == "POST" and r.request.frame.page == pg:
                    response = r.fetch()
                    data = response.json()
                    data["synced_at"] = "2024-01-01T00:00:00Z"
                    return r.fulfill(response=response, json=data)
                if u.endswith("/data/publicaciones.json"):
                    sid = subs()["Evento visible"]["id"]
                    event_id = hashlib.sha1(("Organizadores|org-" + sid[:8]).encode()).hexdigest()[:14]
                    r.fulfill(json={"days": 180, "paths": {event_id: "e/evento-visible-" + event_id + ".html"}})
                    return
                if "supabase.co" in u or "googleapis" in u or "google-analytics" in u or "googletagmanager" in u:
                    cloud.append(u)
                    return r.abort()
                return r.continue_()
            ctx.route("**/*", route)
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            pg.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))

            def login(email):
                pg.fill("#pnEmail", email); pg.click("#pnAsk button[type=submit]")
                pg.wait_for_selector("#pnVerify:not([hidden])")
                m = call("/__mail?e=" + email.lower())
                pg.fill("#pnCode", m["code"]); pg.click("#pnVerify button[type=submit]")

            # ---- 1. Privacidad
            pg.goto(url); pg.wait_for_selector("#pnLogin:not([hidden])")
            body = pg.inner_text("body")
            check(pg.is_hidden("#pnTabs") and "Panel" not in body and "Envíos" not in body, "sin sesión: solo «Acceso privado», nada del panel")
            check(pg.get_attribute('meta[name="robots"]', "content") == "noindex,nofollow", "noindex,nofollow")
            pg.screenshot(path=os.path.join(OUT, "panel-1-entrar.png"))
            # Un correo cualquiera: misma respuesta, sin cuenta nueva y sin correo enviado
            users_before = len(call("/__users"))
            pg.fill("#pnEmail", "nadie@ejemplo.org"); pg.click("#pnAsk button[type=submit]")
            pg.wait_for_selector("#pnVerify:not([hidden])")
            check("Si nadie@ejemplo.org tiene acceso" in pg.inner_text("#pnLoginMsg"), "correo desconocido: la misma respuesta que uno con acceso")
            check(call("/__mail?e=nadie@ejemplo.org") is None, "correo desconocido: no se le manda nada")
            check(len(call("/__users")) == users_before, "el formulario no crea cuentas")
            pg.click("#pnOther"); pg.wait_for_selector("#pnAsk:not([hidden])")
            # Una cuenta normal (de «Mis planes»): entra, «sin acceso», ningún dato y la sesión se cierra al momento
            login("otra@ejemplo.org")
            pg.wait_for_selector("#pnDenied:not([hidden])")
            check(pg.is_hidden("#pnTabs") and pg.inner_text("#pnView").strip() == "" and pg.inner_text("#pnWho") == "", "cuenta sin permiso: «sin acceso» y ningún dato")
            check(pg.evaluate("() => localStorage.getItem('planika_panel_auth')") is None, "cuenta sin permiso: no se guarda la sesión")
            pg.click("#pnRetry"); pg.wait_for_selector("#pnLogin:not([hidden])")

            # ---- 2. Administración (correo con mayúsculas): pendientes primero
            login("Admin@Ejemplo.org")
            pg.wait_for_selector(".pn-card")
            check(pg.inner_text("#pnWho") == ADMIN, "entra como " + ADMIN)
            check(pg.inner_text("#pnPend") == "6", "contador de pendientes en la pestaña (6)")
            titles = pg.eval_on_selector_all(".pn-card h3", "els => els.map(e => e.textContent)")
            check(len(titles) == 6 and "Kill Team" in titles, "filtro inicial: solo los 6 pendientes")
            check("quedan 1 de 20" in pg.inner_text("#pnView"), "aviso de destacados de lanzamiento (queda 1 de 20)")
            # Texto del organizador tal cual, sin HTML ni enlaces javascript:
            check(pg.evaluate("window.__xss") is None, "el HTML de un envío no se ejecuta")
            check('<img src=x onerror="window.__xss=1">Malo' in titles, "el título con HTML sale como texto")
            check(pg.eval_on_selector_all('a[href^="javascript"]', "els => els.length") == 0, "ningún enlace javascript:")
            pg.screenshot(path=os.path.join(OUT, "panel-2-pendientes.png"), full_page=True)

            def card(title):
                return pg.locator(".pn-card", has=pg.locator("h3", has_text=title))

            def decide(title, button, expect_text=None):
                card(title).locator("button", has_text=button).click()
                ask = card(title).locator(".pn-ask")
                ask.wait_for()
                txt = ask.inner_text()
                if expect_text:
                    check(expect_text in txt, "%s «%s»: confirma «%s»" % (button, title, expect_text))
                ask.locator("[data-yes]").click()
                pg.wait_for_selector("#pnToast:not([hidden])")
                pg.wait_for_function("() => !document.querySelector('.pn-ask')")

            # ---- 3. Aprobar «Kill Team» (gratis): último destacado de lanzamiento
            hint = card("Kill Team").locator(".pn-hint").inner_text()
            check("Lanzamiento" in hint and "DESTACADO" in hint, "pista: saldrá DESTACADO por lanzamiento")
            card("Kill Team").locator("button", has_text="Aprobar").click()
            card("Kill Team").locator(".pn-ask").wait_for()
            check("Saldrá DESTACADO" in card("Kill Team").locator(".pn-ask").inner_text(), "confirmación en la tarjeta (sin diálogos del navegador)")
            pg.screenshot(path=os.path.join(OUT, "panel-3-confirmar.png"))
            card("Kill Team").locator("[data-yes]").click()
            pg.wait_for_selector("#pnToast:not([hidden])")
            check("DESTACADO" in pg.inner_text("#pnToast"), "aviso: aprobado y destacado")
            pg.wait_for_function("() => !document.querySelector('.pn-ask')")
            s = subs()
            check(s["Kill Team"]["status"] == "approved" and s["Kill Team"]["featured"] is True, "Kill Team: aprobado y destacado en el servidor")
            check("quedan 0 de 20" in pg.inner_text("#pnView"), "ya no quedan destacados de lanzamiento")
            check(card("Kill Team").count() == 0, "sale de la lista de pendientes")

            # ---- 4. Desde el 21: gratis sin destacar; quien paga, destacado
            check("sin destacar" in card("Orgasmos 2").locator(".pn-hint").inner_text(), "pista: gratis → sin destacar")
            check("Eligió destacado" in card("Fantasmas de la Comedia").locator(".pn-hint").inner_text(), "pista: pagado → DESTACADO")
            decide("Orgasmos 2", "Aprobar", "Saldrá sin destacar")
            decide("Fantasmas de la Comedia", "Aprobar", "Saldrá DESTACADO")
            s = subs()
            check(s["Orgasmos 2"]["status"] == "approved" and s["Orgasmos 2"]["featured"] is False, "Orgasmos 2: aprobado sin destacar")
            check(s["Fantasmas de la Comedia"]["featured"] is True, "Fantasmas: aprobado y destacado (pagado)")

            # ---- 5. Descartar y el local
            decide("ThetaHealing", "Descartar", "¿Descartar")
            check(subs()["ThetaHealing"]["status"] == "discarded", "ThetaHealing descartado")
            check("Local abierto todo el año" in card("Bar del Casco").inner_text(), "los locales se ven como locales")
            check(pg.inner_text("#pnPend") == "2", "quedan 2 pendientes")

            # ---- 6. Aprobados: insignia, quitar de la web y volver a pendiente
            pg.click('[data-filter="approved"]')
            check(card("Evento programado").locator(".pn-st").text_content() == "Aprobado y programado" and
                  card("Evento programado").get_by_role("link", name="Ver ficha pública").count() == 0,
                  "un evento a más de 180 días aparece como programado")
            check(card("Evento visible").locator(".pn-st").text_content() == "Ya visible" and
                  card("Evento visible").get_by_role("link", name="Ver ficha pública").count() == 1,
                  "un evento del índice publicado tiene su enlace público")
            check(card("Kill Team").locator(".pn-feat").count() == 1 and card("Orgasmos 2").locator(".pn-feat").count() == 0, "aprobados: ⭐ solo en los destacados")
            pg.screenshot(path=os.path.join(OUT, "panel-4-aprobados.png"), full_page=True)
            decide("Kill Team", "Volver a pendiente", "Se quita de la web")
            s = subs()
            check(s["Kill Team"]["status"] == "pending" and s["Kill Team"]["featured"] is False and s["Kill Team"]["decided_at"] is None, "vuelve a pendiente sin destacar")
            decide("Orgasmos 2", "Quitar de la web", "Quitar")
            check(subs()["Orgasmos 2"]["status"] == "discarded", "quitar de la web = descartado")
            pg.click('[data-filter="discarded"]')
            check(card("ThetaHealing").count() == 1 and card("Orgasmos 2").count() == 1, "descartados: ThetaHealing y Orgasmos 2")
            pg.click('[data-filter="all"]')
            check(pg.locator(".pn-card").count() == 25, "todos: 25 envíos")

            # ---- 7. Quién publica
            pg.click('[data-tab="orgs"]'); pg.wait_for_selector(".pn-table")
            rows = pg.eval_on_selector_all(".pn-table tbody tr", "els => els.map(e => e.innerText)")
            com = [r for r in rows if "comedia@example.org" in r]
            n_com = pg.locator(".pn-table tbody tr", has_text="comedia@example.org").locator('td[data-l="Envíos"]').inner_text()
            check(len(rows) == 24 and len(com) == 1 and n_com.strip() == "2", "quién publica: agrupado por correo (comedia: 2 envíos)")
            pg.screenshot(path=os.path.join(OUT, "panel-5-quien-publica.png"), full_page=True)

            # ---- 8. Cuentas: con correo en lista, anónimas solo en cifras
            pg.click('[data-tab="cuentas"]'); pg.wait_for_selector(".pn-kpis")
            txt = pg.inner_text("#pnView")
            check(ADMIN in txt and "otra@ejemplo.org" in txt and "nadie@" not in txt, "cuentas con correo en la lista (sin «nadie»)")
            kpis = pg.eval_on_selector_all(".pn-kpi", "els => els.map(e => e.innerText.replace(/\\s+/g, ' '))")
            check("2 cuentas con correo" in kpis and "1 anónimas (copia en la nube sin correo)" in kpis, "cifras: 2 con correo, 1 anónima")
            pg.screenshot(path=os.path.join(OUT, "panel-6-cuentas.png"), full_page=True)

            # ---- 9. Visitas: sin conectar → instrucciones; con datos → cifras y gráfica
            pg.click('[data-tab="visitas"]'); pg.wait_for_selector("text=Falta conectar Google Analytics")
            check("GA_PROPERTY_ID" in pg.inner_text("#pnView"), "visitas sin conectar: explica qué falta")
            daily = [{"date": (date.today() - timedelta(days=27 - i)).isoformat(), "users": (i * 7) % 30} for i in range(28)]
            call("/__seed", {"ga": {"totals": {"d7": {"users": 120, "sessions": 150, "views": 480}, "d28": {"users": 1900, "sessions": 2300, "views": 9100}},
                                    "daily": daily, "pages": [{"path": "/", "views": 800}, {"path": "/t/navidad.html", "views": 120}],
                                    "sources": [{"channel": "Organic Search", "sessions": 300}], "cities": [{"city": "Vitoria-Gasteiz", "users": 210}]}})
            pg.click("#pnRefresh"); pg.wait_for_selector(".pn-chart")
            kp = pg.eval_on_selector_all(".pn-kpi b", "els => els.map(e => e.textContent)")
            check(kp[:4] == ["120", "150", "480", "1900"] or kp[:4] == ["120", "150", "480", "1.900"], "KPIs de 7 y 28 días (%s)" % kp[:4])
            check(pg.locator(".pn-chart rect").count() == 28, "gráfica de 28 días")
            check("/t/navidad.html" in pg.inner_text("#pnView") and "Vitoria-Gasteiz" in pg.inner_text("#pnView"), "páginas y ciudades")
            pg.screenshot(path=os.path.join(OUT, "panel-7-visitas.png"), full_page=True)

            # ---- 9b. Contactos: el embudo (como el registro de contactos), filtros y «Lo que ha enviado» desde sus envíos
            pg.click('[data-tab="contactos"]'); pg.wait_for_selector(".pn-table")
            kp = pg.eval_on_selector_all(".pn-kpi b", "els => els.map(e => e.textContent)")
            check(kp == ["7", "5", "1", "2"], "contactos: contactos, correos, quieren publicar o publicados, por contestar (%s)" % kp)
            txt = pg.inner_text("#pnView")
            heads = pg.eval_on_selector_all(".pn-funnel thead th", "els => els.map(e => e.textContent)")
            check(heads == ["Contacto", "Estado", "Aceptó info", "Info enviada", "Respondió después", "Quiere publicar", "Publicado",
                            "Última respuesta", "Lo que ha enviado"], "contactos: columnas del registro (%s)" % heads)
            check("Comprueba en Gmail" in txt, "contactos: aviso cuando la sincronización lleva más de dos días parada")
            leg = pg.inner_text("#pnLegend")
            check("Aceptó la info 1" in leg and "Rechazado 1" in leg and "Contactado 3" in leg, "contactos: leyenda de estados (%s)" % leg)
            com = pg.locator(".pn-funnel tbody tr", has_text="Teatro Comedia").inner_text()
            check("Fantasmas de la Comedia" in com and "Orgasmos 2" in com and ("Publicado" in com or "Quiere publicar" in com),
                  "contactos: lo que ha enviado y su estado salen de sus envíos")
            first = pg.locator(".pn-funnel tbody tr").first.inner_text()
            check("Sala Antigua" in first and "Gmail" not in first, "contactos: respuesta más antigua primero, sin correo no hay enlace")
            link = pg.locator(".pn-funnel tbody tr", has_text="Sala Bar").get_by_text("Ver en Gmail")
            check(link.get_attribute("href") == "https://mail.google.com/mail/u/?authuser=planikaapp.com%40gmail.com#search/"
                  "from%3Asalabar%40gmail.com%20OR%20to%3Asalabar%40gmail.com%20OR%20from%3Asala%2Binfo%40example.org%20OR%20to%3Asala%2Binfo%40example.org",
                  "contactos: búsqueda en el buzón de Planika con todas las direcciones")
            check(link.get_attribute("rel") == "noopener noreferrer", "Gmail sin referencia al panel")
            check(pg.evaluate("() => window.__xss") is None and pg.locator("#pnView img[src=x]").count() == 0, "contactos: la nota se muestra como texto")
            pg.click('[data-cf="contestar"]'); pg.wait_for_timeout(100)
            rows = pg.eval_on_selector_all(".pn-table tbody tr", "els => els.map(e => e.innerText)")
            check(len(rows) == 2 and "Sala Antigua" in rows[0] and "Sala Bar" in rows[1] and "Por contestar" in rows[1], "contactos: filtro «por contestar» (%d)" % len(rows))
            pg.click('[data-cf="contactado"]'); pg.wait_for_timeout(100)
            check(pg.locator(".pn-table tbody tr").count() == 3, "contactos: contactados sin más (nada, automática, rebote)")
            pg.click('[data-ck="ayuntamiento"]'); pg.wait_for_timeout(100)
            check(pg.eval_on_selector_all(".pn-kpi b", "els => els[0].textContent") == "1", "contactos: solo ayuntamientos")
            pg.click('[data-ck="todos"]'); pg.click('[data-cf="todos"]'); pg.wait_for_timeout(100)
            pg.screenshot(path=os.path.join(OUT, "panel-7b-contactos.png"), full_page=True)

            # ---- 10. Diseño en móvil: nada se sale de la pantalla
            for t in ("envios", "contactos", "orgs", "cuentas", "visitas"):
                pg.click('[data-tab="%s"]' % t)
                pg.wait_for_timeout(150)
                over = pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                check(over <= 0, "móvil, pestaña %s: sin desborde horizontal (%d px)" % (t, over))

            # ---- 11. La sesión sobrevive a recargar y se renueva sola al caducar
            pg.reload(); pg.wait_for_selector(".pn-card")
            check(pg.is_visible("#pnTabs"), "tras recargar sigue dentro")
            pg.evaluate("() => { const a = JSON.parse(localStorage.planika_panel_auth); a.exp = Date.now() - 1000; localStorage.planika_panel_auth = JSON.stringify(a); }")
            pg.reload(); pg.wait_for_selector(".pn-card")
            check(pg.evaluate("() => JSON.parse(localStorage.planika_panel_auth).exp > Date.now()"), "token caducado: se renueva solo")
            # A los 7 días de entrar, código otra vez
            pg.evaluate("() => { const a = JSON.parse(localStorage.planika_panel_auth); a.since = Date.now() - 8 * 864e5; localStorage.planika_panel_auth = JSON.stringify(a); }")
            pg.reload(); pg.wait_for_selector("#pnLogin:not([hidden])")
            check(pg.is_hidden("#pnTabs") and pg.evaluate("() => localStorage.getItem('planika_panel_auth')") is None, "a los 7 días la sesión caduca")
            login(ADMIN); pg.wait_for_selector(".pn-card")
            # Una sesión inválida vuelve a pedir el código (sin bucles ni errores)
            pg.evaluate("() => { const a = JSON.parse(localStorage.planika_panel_auth); a.at = 'malo'; a.rt = 'malo'; a.exp = Date.now() - 1000; localStorage.planika_panel_auth = JSON.stringify(a); }")
            pg.reload(); pg.wait_for_selector("#pnLogin:not([hidden])")
            check(pg.is_hidden("#pnTabs"), "sesión inválida: vuelve a pedir el correo")

            # ---- 12. Escritorio
            d = b.new_context(viewport={"width": 1280, "height": 900})
            d.add_init_script("window.PLANIKA_SUPABASE_URL = %s;" % json.dumps(mock_url))
            d.route("**/*", route)
            dp = d.new_page()
            dp.on("pageerror", lambda e: errors.append(str(e)))
            dp.goto(url); dp.wait_for_selector("#pnLogin:not([hidden])")
            dp.fill("#pnEmail", ADMIN); dp.click("#pnAsk button[type=submit]"); dp.wait_for_selector("#pnVerify:not([hidden])")
            dp.fill("#pnCode", call("/__mail?e=" + ADMIN)["code"]); dp.click("#pnVerify button[type=submit]")
            dp.wait_for_selector(".pn-card")
            dp.screenshot(path=os.path.join(OUT, "panel-8-escritorio.png"), full_page=True)
            dp.click('[data-tab="contactos"]')
            dp.wait_for_selector(".pn-funnel")
            check("Comprueba en Gmail" not in dp.inner_text("#pnView"), "contactos: sin aviso si los datos son recientes")
            check(dp.locator(".pn-funnel tbody tr").first.get_by_text("Sala Antigua").count() == 1,
                  "escritorio: la respuesta pendiente más antigua aparece primero")
            dp.screenshot(path=os.path.join(OUT, "panel-9-contactos.png"), full_page=True)
            b.close()
    finally:
        mock.terminate(); httpd.shutdown()

    check(not cloud, "ninguna petición a Supabase real ni a Google (%d)" % len(cloud))
    check(not dialogs, "ningún diálogo del navegador (%s)" % dialogs)
    # Esperados, y el navegador los apunta en la consola: el 422 de Supabase al pedir código para un correo sin cuenta
    # (paso 1) y el 400 del token inválido (paso 11)
    errs = [e for e in errors if "favicon" not in e and "status of 400" not in e and "status of 422" not in e]
    check(not errs, "sin errores en la consola (%s)" % errs[:3])
    print("\nCapturas en", OUT)
    if fails:
        print("\nFALLOS:", len(fails))
        sys.exit(1)
    print("\nTodo OK")


if __name__ == "__main__":
    main()
