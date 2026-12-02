"""Capturas de la web real (planikaapp.com) para los reels tutoriales.

Maneja la web en un móvil simulado, hace una captura JPEG tras cada paso y escribe capturas/timeline.json
con la duración de cada captura, el texto del paso y dónde se toca. El vídeo se monta aparte.
"""
import json
import os
import traceback

from playwright.sync_api import sync_playwright

SITE = os.environ.get("SITE", "https://planikaapp.com/")
OUT = "capturas"
VW, VH = 390, 700
FRAMES = []


class Reel:
    def __init__(self, page, name, side=None):
        self.page, self.name, self.n, self.side = page, name, 0, side  # side: «a» o «b» en los reels con dos móviles
        os.makedirs(os.path.join(OUT, name), exist_ok=True)

    def shot(self, dur, cap, tap=None):
        img = "%s/%s%03d.jpg" % (self.name, self.side or "", self.n)
        self.n += 1
        self.page.screenshot(path=os.path.join(OUT, img), type="jpeg", quality=90)
        f = {"reel": self.name, "img": img, "dur": dur, "cap": cap, "tap": tap}
        if self.side:
            f["side"] = self.side
        FRAMES.append(f)

    def center(self, loc):
        b = loc.bounding_box()
        return [round(b["x"] + b["width"] / 2, 1), round(b["y"] + b["height"] / 2, 1)]

    def glide(self, y_target, secs, cap, fps=12):
        """Desplaza la página poco a poco hasta scrollY = y_target, con una captura por paso."""
        y0 = self.page.evaluate("window.scrollY")
        n = max(1, int(secs * fps))
        for i in range(1, n + 1):
            k = i / n
            k = k * k * (3 - 2 * k)
            self.page.evaluate("y => window.scrollTo(0, y)", y0 + (y_target - y0) * k)
            self.page.wait_for_timeout(30)
            self.shot(1 / fps, cap)

    def glide_in(self, sel, y_target, secs, cap, fps=12):
        """Como glide, pero dentro de un elemento con scroll propio (la ventana del plan)."""
        y0 = self.page.evaluate("s => document.querySelector(s).scrollTop", sel)
        n = max(1, int(secs * fps))
        for i in range(1, n + 1):
            k = i / n
            k = k * k * (3 - 2 * k)
            self.page.evaluate("a => { document.querySelector(a[0]).scrollTop = a[1]; }", [sel, y0 + (y_target - y0) * k])
            self.page.wait_for_timeout(30)
            self.shot(1 / fps, cap)

    def glide_in_to(self, sel, loc, at_y, secs, cap):
        b = loc.bounding_box()
        y = self.page.evaluate("s => document.querySelector(s).scrollTop", sel) + b["y"] - at_y
        self.glide_in(sel, max(0, y), secs, cap)

    def glide_to(self, loc, at_y, secs, cap):
        b = loc.bounding_box()
        y = self.page.evaluate("window.scrollY") + b["y"] - at_y
        self.glide(max(0, y), secs, cap)

    def tap(self, loc, cap, wait=700, hold=1.0, pre=0.45):
        c = self.center(loc)
        self.shot(pre, cap, tap=c)
        try:
            loc.tap(timeout=5000)
        except Exception:  # p. ej. chinchetas del mapa que Playwright no da por «estables»: toque en el punto
            self.page.touchscreen.tap(c[0], c[1])
        self.page.wait_for_timeout(wait)
        self.shot(hold, cap)


def new_page(browser, geo=None):
    ctx = browser.new_context(viewport={"width": VW, "height": VH}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              locale="es-ES", timezone_id="Europe/Madrid",
                              user_agent="Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
                              geolocation=geo, permissions=(["geolocation"] if geo else []) + ["clipboard-read", "clipboard-write"])
    # Sin analítica: las capturas no deben contar como visitas.
    ctx.route("**/*", lambda r: r.abort() if any(h in r.request.url for h in ("googletagmanager", "google-analytics", "analytics.google")) else r.continue_())
    # Sin el aviso de cookies tapando la mitad de abajo (se da por rechazado, como quien ya contestó)
    ctx.add_init_script("try { localStorage.setItem('planika_analytics_consent', 'rejected'); } catch (e) {}")
    page = ctx.new_page()
    return ctx, page


def open_site(page, url=SITE):
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function("document.querySelector('#list article[data-id]')", timeout=60000)
    page.wait_for_timeout(2500)
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(300)


def reel_buscar(browser):
    ctx, page = new_page(browser)
    r = Reel(page, "buscar")
    open_site(page)
    r.shot(1.8, "intro")
    where = page.locator("#where")
    r.glide_to(where, 260, 0.6, "1 · Escribe dónde")
    r.tap(where, "1 · Escribe dónde", wait=1100, hold=0.5)
    for ch in "Vit":
        page.keyboard.type(ch)
        page.wait_for_timeout(350)
        r.shot(0.6, "1 · Escribe dónde")
    sug = page.locator("#whereList li[data-i]").first
    r.tap(sug, "2 · Toca tu ciudad", wait=1300, hold=1.1)
    wk = page.locator('#quick [data-range="weekend"]')
    r.glide_to(wk, 330, 0.5, "3 · Elige cuándo")
    r.tap(wk, "3 · Elige cuándo", wait=900, hold=1.0)
    free = page.locator('#what [data-free="1"]')
    r.tap(free, "4 · ¿Solo gratis? Un toque", wait=900, hold=1.0)
    r.glide_to(page.locator("#count"), 70, 1.0, "¡Listo! Tus planes")
    r.shot(0.8, "¡Listo! Tus planes")
    r.glide(page.evaluate("window.scrollY") + 420, 1.2, "¡Listo! Tus planes")
    link = page.locator("#list article[data-id] h3 a").first
    r.tap(link, "5 · Toca uno y ves la ficha", wait=2200, hold=1.3)
    r.glide(page.evaluate("window.scrollY") + 380, 1.0, "5 · Toca uno y ves la ficha")
    r.shot(0.8, "5 · Toca uno y ves la ficha")
    ctx.close()


def reel_guardar(browser):
    ctx, page = new_page(browser)
    r = Reel(page, "guardar")
    open_site(page, SITE + "?prov=48&city=Bilbao")
    r.shot(1.6, "intro")
    cards = page.locator("#list article[data-id]")
    fav1 = cards.nth(0).locator(".fav")
    r.glide_to(fav1, 430, 1.0, "1 · Pulsa ☆ y se guarda")
    r.tap(fav1, "1 · Pulsa ☆ y se guarda", wait=500, hold=0.8)
    fav2 = cards.nth(1).locator(".fav")
    r.glide_to(fav2, 430, 0.8, "1 · Pulsa ☆ y se guarda")
    r.tap(fav2, "1 · Pulsa ☆ y se guarda", wait=500, hold=0.8)
    cal = cards.nth(1).locator(".addcal")
    cal.tap()  # la primera vez carga los detalles del plan
    page.wait_for_timeout(1800)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    r.tap(cal, "2 · Y a tu calendario", wait=700, hold=1.6)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    adv = page.locator("#adv > summary")
    r.glide_to(adv, 250, 1.0, "3 · Tus guardados, siempre a mano")
    r.tap(adv, "3 · Tus guardados, siempre a mano", wait=700, hold=0.6)
    favs = page.locator('label.check:has(#favs)')
    r.glide_to(favs, 380, 0.6, "3 · Tus guardados, siempre a mano")
    r.tap(favs, "3 · Tus guardados, siempre a mano", wait=900, hold=0.6)
    r.glide_to(page.locator("#count"), 90, 0.8, "3 · Tus guardados, siempre a mano")
    r.shot(1.4, "3 · Tus guardados, siempre a mano")
    calv = page.locator('#view [data-view="cal"]')
    r.tap(calv, "4 · O en el calendario", wait=1200, hold=1.0)
    day = page.locator("#calGrid .day.has:not(.out)").first
    if day.count():
        r.glide_to(day, 360, 0.6, "4 · O en el calendario")
        r.tap(day, "4 · O en el calendario", wait=900, hold=0.6)
        r.glide(page.evaluate("window.scrollY") + 300, 0.9, "4 · O en el calendario")
        r.shot(1.0, "4 · O en el calendario")
    ctx.close()


def reel_cerca(browser):
    # Barcelona (plaza de Catalunya): sus planes traen coordenadas propias y el mapa sale con chinchetas reales.
    ctx, page = new_page(browser, geo={"latitude": 41.3870, "longitude": 2.1701})
    r = Reel(page, "cerca")
    open_site(page)
    r.shot(1.6, "intro")
    adv = page.locator("#adv > summary")
    r.glide_to(adv, 300, 0.8, "1 · Abre «Búsqueda avanzada»")
    r.tap(adv, "1 · Abre «Búsqueda avanzada»", wait=700, hold=0.7)
    geo = page.locator("#geoBtn")
    r.glide_to(geo, 360, 0.6, "2 · Activa «Cerca de mí»")
    r.tap(geo, "2 · Activa «Cerca de mí»", wait=1800, hold=0.9)
    rad = page.locator("#radius")
    c = r.center(rad)
    r.shot(0.45, "3 · Elige a cuántos km", tap=c)
    rad.select_option("10")
    page.wait_for_timeout(900)
    r.shot(0.9, "3 · Elige a cuántos km")
    r.glide_to(page.locator("#count"), 80, 0.9, "Ordenados por distancia")
    r.shot(0.6, "Ordenados por distancia")
    r.glide(page.evaluate("window.scrollY") + 400, 1.1, "Ordenados por distancia")
    mapb = page.locator('#view [data-view="map"]')
    r.glide_to(mapb, 200, 0.8, "4 · O míralos en el mapa")
    r.tap(mapb, "4 · O míralos en el mapa", wait=4500, hold=0.6)
    r.glide_to(page.locator("#map"), 120, 0.8, "4 · O míralos en el mapa")
    page.wait_for_timeout(1500)
    r.shot(0.8, "4 · O míralos en el mapa")
    # Los planes cercanos salen agrupados: se toca el grupo más grande hasta ver chinchetas sueltas.
    for _ in range(3):
        if page.locator("#map .leaflet-marker-icon:not(.marker-cluster)").count():
            break
        cl = page.locator("#map .marker-cluster")
        if not cl.count():
            break
        best, bn = 0, -1
        for k in range(cl.count()):
            try:
                n = int((cl.nth(k).inner_text() or "0").strip() or 0)
            except ValueError:
                n = 0
            if n > bn:
                best, bn = k, n
        r.tap(cl.nth(best), "4 · O míralos en el mapa", wait=1600, hold=0.7)
    mk = page.locator("#map .leaflet-marker-icon:not(.marker-cluster)")
    target = None
    for k in range(mk.count()):
        b = mk.nth(k).bounding_box()
        if b and 40 < b["y"] < VH - 60 and 30 < b["x"] < VW - 30:
            target = mk.nth(k)
            break
    if target is not None:
        r.tap(target, "5 · Toca uno y mira el plan", wait=900, hold=1.0)
        op = page.locator("#map .leaflet-popup [data-open]").first
        if op.count():
            r.tap(op, "5 · Toca uno y mira el plan", wait=1800, hold=1.8)
            r.glide(page.evaluate("window.scrollY"), 0.1, "5 · Toca uno y mira el plan")
    ctx.close()


def reel_dias(browser):
    """Novedad: elegir varios días sueltos en el calendario (sáb 5, mar 8 y sáb 12 de diciembre en Madrid)."""
    ctx, page = new_page(browser)
    r = Reel(page, "dias")
    open_site(page, SITE + "?prov=28&city=Madrid")
    r.shot(1.8, "intro")
    calv = page.locator('#view [data-view="cal"]')
    r.glide_to(calv, 300, 0.8, "1 · Abre el calendario")
    r.tap(calv, "1 · Abre el calendario", wait=1200, hold=0.5)
    r.glide_to(page.locator("#calendar"), 20, 0.7, "1 · Abre el calendario")
    nxt = page.locator("#nextM")
    r.tap(nxt, "1 · Abre el calendario", wait=700, hold=0.6)
    for d in ("2026-12-05", "2026-12-08", "2026-12-12"):
        r.tap(page.locator('.day[data-day="%s"]' % d), "2 · Toca los días que quieras", wait=700, hold=0.7)
    r.shot(0.9, "2 · Toca los días que quieras")
    panel = page.locator("#dayPanel")
    r.glide_to(panel, 40, 1.0, "3 · Tus planes, día a día")
    r.shot(1.3, "3 · Tus planes, día a día")
    r.glide(page.evaluate("window.scrollY") + 520, 1.6, "3 · Tus planes, día a día")
    r.shot(0.6, "3 · Tus planes, día a día")
    r.glide_to(panel, 40, 0.8, "4 · O todos en la lista")
    lst = page.locator('#dayPanel .day-actions [data-goview="list"]')
    r.tap(lst, "4 · O todos en la lista", wait=1500, hold=0.5)
    r.glide_to(page.locator("#count"), 90, 0.8, "4 · O todos en la lista")
    r.shot(1.3, "4 · O todos en la lista")
    r.glide(page.evaluate("window.scrollY") + 460, 1.4, "4 · O todos en la lista")
    r.shot(0.8, "4 · O todos en la lista")
    ctx.close()


def pick_cards(page, n=3, gap=150, limit=40):
    """Tarjetas de la lista a horas distintas (desde las 10:30 y con `gap` minutos entre una y otra)."""
    import re
    cards = page.locator("#list article[data-id]")
    picked, last = [], -999
    for k in range(min(cards.count(), limit)):
        m = re.search(r"(\d{1,2}):(\d{2})", cards.nth(k).locator(".when").inner_text())
        if not m:
            continue
        t = int(m.group(1)) * 60 + int(m.group(2))
        if t >= 630 and t - last >= gap:
            picked.append(k)
            last = t
        if len(picked) == n:
            break
    for k in range(min(cards.count(), limit)):  # si no hay bastantes horas distintas, se completa por orden
        if len(picked) >= n:
            break
        if k not in picked:
            picked.append(k)
    return sorted(picked)


def reel_miplan(browser):
    """Novedad: crear tu plan del sábado 28 de noviembre en Bilbao: añadir, nombre, nota, calendario y compartir."""
    ctx, page = new_page(browser)
    r = Reel(page, "miplan")
    open_site(page, SITE + "?prov=48&city=Bilbao&dias=2026-11-28")
    r.shot(1.8, "intro")
    cards = page.locator("#list article[data-id]")
    cap = "1 · Pulsa «＋ Mi plan»"
    for k in pick_cards(page):
        b = cards.nth(k).locator(".addplan")
        r.glide_to(b, 470, 0.7, cap)
        r.tap(b, cap, wait=600, hold=0.7)
    cap = "2 · Ábrelo y ponle nombre"
    r.tap(page.locator("#planPill"), cap, wait=900, hold=0.6)
    r.tap(page.locator("#planName"), cap, wait=300, hold=0.3)
    for chunk in ("Sába", "do en ", "Bilbao"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.35, cap)
    r.shot(0.9, cap)
    dlg = "#planDlg"
    cap = "3 · Todo ordenado por hora"
    r.glide_in_to(dlg, page.locator("#planNoteForm"), 560, 1.6, cap)
    r.shot(0.9, cap)
    cap = "4 · Añade tus notas"
    t = page.locator("#planNoteTime")
    r.tap(t, cap, wait=200, hold=0.2)
    t.fill("14:00")
    r.shot(0.4, cap)
    r.tap(page.locator("#planNoteText"), cap, wait=200, hold=0.2)
    page.keyboard.type("Comer de pintxos", delay=30)
    r.shot(0.5, cap)
    r.tap(page.locator("#planNoteForm button[type=submit]"), cap, wait=600, hold=0.3)
    r.glide_in_to(dlg, page.locator("#planList .plan-item.note"), 300, 0.8, cap)
    r.shot(1.1, cap)
    cap = "5 · A tu calendario, de una vez"
    ics = page.locator("#planIcs")
    r.glide_in_to(dlg, ics, 420, 0.8, cap)
    r.tap(ics, cap, wait=1800, hold=1.0)
    r.glide_in_to(dlg, page.locator("#planCal"), 120, 0.8, cap)
    r.shot(1.3, cap)
    cap = "6 · Y compártelo con tu gente"
    cp = page.locator("#planCopy")
    r.glide_in_to(dlg, cp, 380, 0.8, cap)
    r.tap(cp, cap, wait=500, hold=1.8)
    ctx.close()


def reel_misplanes(browser):
    """Novedad: varios planes. Ya hay uno («Sábado en Bilbao»); se crea «Puente de diciembre» y se elige a cuál va cada cosa."""
    ctx, page = new_page(browser)
    r = Reel(page, "misplanes")
    # Plan de partida con planes reales del sábado 28 en Bilbao, como si ya lo hubieras hecho
    open_site(page, SITE + "?prov=48&city=Bilbao&dias=2026-11-28")
    cards = page.locator("#list article[data-id]")
    ids = [cards.nth(k).get_attribute("data-id") for k in pick_cards(page)]
    page.evaluate("""ids => { var p = { id: 'sabado', n: 'Sábado en Bilbao', i: ids.map(function (x) { return [x, '2026-11-28']; }), o: [] };
      localStorage.setItem('planika_plans', JSON.stringify({ a: 'sabado', p: [p] })); }""", ids)
    open_site(page, SITE + "?prov=48&city=Bilbao&dias=2026-12-05,2026-12-06,2026-12-07,2026-12-08")
    r.shot(1.8, "intro")
    cap = "1 · Abre «Mis planes» en el menú"
    r.tap(page.locator("#menuBtn"), cap, wait=600, hold=0.5)
    r.tap(page.locator('#sidemenu [data-menu="plan"]'), cap, wait=800, hold=1.0)
    cap = "2 · Crea otro plan"
    r.tap(page.locator("#plansNew"), cap, wait=500, hold=0.3)
    for chunk in ("Puente ", "de dic", "iembre"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.35, cap)
    r.shot(0.8, cap)
    r.tap(page.locator("#planClose"), cap, wait=500, hold=0.4)
    cap = "3 · Elige a qué plan va cada cosa"
    for k in pick_cards(page, n=2, gap=240):
        b = cards.nth(k).locator(".addplan")
        r.glide_to(b, 470, 0.7, cap)
        r.tap(b, cap, wait=700, hold=0.9)
        r.tap(page.locator("#pickList .plans-row", has_text="Puente de diciembre"), cap, wait=700, hold=0.8)
    cap = "4 · Todos tus planes, a mano"
    r.tap(page.locator("#menuBtn"), cap, wait=600, hold=0.4)
    r.tap(page.locator('#sidemenu [data-menu="plan"]'), cap, wait=800, hold=1.8)
    cap = "5 · Cada uno, con su enlace"
    r.tap(page.locator("#plansList .plans-row", has_text="Puente de diciembre"), cap, wait=800, hold=1.0)
    cp = page.locator("#planCopy")
    r.glide_in_to("#planDlg", cp, 380, 0.9, cap)
    r.tap(cp, cap, wait=500, hold=1.8)
    ctx.close()


def reel_idiomas(browser):
    """Novedad: la web en euskera, catalán, gallego e inglés (selector de arriba a la derecha)."""
    ctx, page = new_page(browser)
    r = Reel(page, "idiomas")
    open_site(page)
    r.shot(1.8, "intro")
    pill = page.locator(".lang-pill")
    prev = "1 · Toca el idioma, arriba"
    for code, cap in (("eu", "Euskaraz"), ("ca", "En català"), ("gl", "En galego"), ("en", "In English")):
        r.shot(0.5, prev, tap=r.center(pill))
        with page.expect_navigation(timeout=60000):
            page.locator(".lang-pill .lang-sel").select_option(code)
        page.wait_for_function("document.querySelector('#list article[data-id]')", timeout=60000)
        page.wait_for_timeout(1800)
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(200)
        r.shot(1.1, cap)
        r.glide_to(page.locator(".sticker").first, 90, 0.9, cap)
        r.shot(0.9, cap)
        prev = cap
    r.tap(page.locator("#menuBtn"), prev, wait=700, hold=1.6)
    ctx.close()


def reel_envivo(browser):
    """Novedad: planes compartidos en vivo, con dos móviles. Tú compartes «Sábado en Bilbao» (planes reales del sábado 28),
    Ane lo abre, lo guarda y añade una nota, y a ti te llega. Usa el Supabase real: el plan creado se borra después a mano."""
    ctx_a, a = new_page(browser)
    ctx_b, b = new_page(browser)
    A, B = Reel(a, "envivo", "a"), Reel(b, "envivo", "b")
    url = SITE + "?prov=48&city=Bilbao&dias=2026-11-28"
    open_site(a, url)
    cards = a.locator("#list article[data-id]")
    ids = [cards.nth(k).get_attribute("data-id") for k in pick_cards(a)]
    a.evaluate("""ids => { var p = { id: 'sabado', n: 'Sábado en Bilbao', i: ids.map(function (x) { return [x, '2026-11-28']; }), o: [] };
      localStorage.setItem('planika_plans', JSON.stringify({ a: 'sabado', p: [p] })); }""", ids)
    open_site(a, url)
    open_site(b, url)
    B.shot(0, "intro")
    A.shot(1.8, "intro")
    cap = "1 · Abre tu plan"
    A.tap(a.locator("#menuBtn"), cap, wait=600, hold=0.4)
    A.tap(a.locator('#sidemenu [data-menu="plan"]'), cap, wait=800, hold=0.6)
    A.tap(a.locator("#plansList .plans-row", has_text="Sábado en Bilbao"), cap, wait=900, hold=0.8)
    cap = "2 · Comparte el enlace"
    cp = a.locator("#planCopy")
    A.glide_in_to("#planDlg", cp, 380, 0.8, cap)
    A.tap(cp, cap, wait=700, hold=1.1)
    a.wait_for_function("() => { var p = JSON.parse(localStorage.getItem('planika_plans')).p[0]; return p.s && p.v >= 1; }", timeout=20000)
    sid = a.evaluate("() => JSON.parse(localStorage.getItem('planika_plans')).p[0].s")
    print("ENVIVO_ID=" + sid, flush=True)
    A.glide_in("#planDlg", 0, 0.7, cap)
    A.shot(1.3, cap)
    cap = "3 · Tu cuadrilla lo abre y lo guarda"
    b.goto(SITE + "?plan=" + sid, wait_until="domcontentloaded", timeout=60000)
    b.wait_for_function("document.querySelector('#planDlg').open && !document.querySelector('#planShared').hidden", timeout=60000)
    b.wait_for_timeout(1500)
    B.shot(1.5, cap)
    B.tap(b.locator("#planSave"), cap, wait=900, hold=1.0)
    cap = "4 · Cualquiera puede cambiarlo"
    B.glide_in_to("#planDlg", b.locator("#planNoteForm"), 520, 0.8, cap)
    t = b.locator("#planNoteTime")
    B.tap(t, cap, wait=200, hold=0.2)
    t.fill("21:00")
    B.shot(0.4, cap)
    B.tap(b.locator("#planNoteText"), cap, wait=200, hold=0.2)
    for chunk in ("Cena de ", "pintxos"):
        b.keyboard.type(chunk, delay=40)
        B.shot(0.3, cap)
    b.keyboard.insert_text(" 🍢")
    B.shot(0.4, cap)
    B.tap(b.locator("#planNoteForm button[type=submit]"), cap, wait=600, hold=0.3)
    B.glide_in_to("#planDlg", b.locator("#planList .plan-item.note"), 300, 0.7, cap)
    B.shot(0.8, cap)
    b.wait_for_function("() => { var p = JSON.parse(localStorage.getItem('planika_plans')).p.filter(function (x) { return x.s; })[0]; return p && p.v >= 2; }", timeout=20000)
    cap = "5 · ¡Y te llega al momento!"
    a.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")
    a.wait_for_function("() => document.querySelector('#planList .plan-item.note')", timeout=20000)
    a.wait_for_timeout(300)
    A.shot(1.0, cap)
    A.glide_in_to("#planDlg", a.locator("#planList .plan-item.note"), 300, 0.8, cap)
    A.shot(1.8, cap)
    ctx_a.close()
    ctx_b.close()


def seed_plan(page, ids, notes=()):
    """Plan de partida «Sábado en Bilbao» con planes reales del sábado 28 (y planes propios), como si ya lo tuvieras."""
    page.evaluate("""a => { var p = { id: 'sabado', n: 'Sábado en Bilbao', i: a[0].map(function (x) { return [x, '2026-11-28']; }), o: a[1] };
      localStorage.setItem('planika_plans', JSON.stringify({ a: 'sabado', p: [p] })); }""", [ids, list(notes)])


def reel_propio(browser):
    """Novedad: planes propios. En «Sábado en Bilbao» (planes reales del sábado 28) apuntas la comida y algo el domingo."""
    ctx, page = new_page(browser)
    r = Reel(page, "propio")
    url = SITE + "?prov=48&city=Bilbao&dias=2026-11-28"
    open_site(page, url)
    cards = page.locator("#list article[data-id]")
    seed_plan(page, [cards.nth(k).get_attribute("data-id") for k in pick_cards(page, n=2, gap=240)])
    open_site(page, url)
    r.shot(1.8, "intro")
    dlg = "#planDlg"
    cap = "1 · Abre tu plan"
    r.tap(page.locator("#planPill"), cap, wait=900, hold=1.2)
    cap = "2 · Escribe tu plan propio"
    r.glide_in_to(dlg, page.locator("#planNoteForm"), 430, 0.9, cap)
    r.tap(page.locator("#planNoteText"), cap, wait=250, hold=0.2)
    for chunk in ("Comer en ", "casa de ", "la amona"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.shot(0.5, cap)
    cap = "3 · Ponle hora"
    t = page.locator("#planNoteTime")
    r.tap(t, cap, wait=200, hold=0.2)
    t.fill("14:30")
    r.shot(0.7, cap)
    r.tap(page.locator("#planNoteForm button[type=submit]"), cap, wait=700, hold=0.3)
    cap = "4 · Se coloca solo, por hora"
    r.glide_in_to(dlg, page.locator("#planList .plan-item.note"), 250, 0.9, cap)
    r.shot(1.6, cap)
    cap = "5 · ¿Otro día? También"
    r.glide_in_to(dlg, page.locator("#planNoteForm"), 430, 0.8, cap)
    day = page.locator("#planNoteDay")
    r.tap(day, cap, wait=200, hold=0.2)
    day.select_option("")
    page.wait_for_timeout(300)
    r.shot(0.5, cap)
    page.locator("#planNoteDate").fill("2026-11-29")
    r.shot(0.4, cap)
    t.fill("11:00")
    r.tap(page.locator("#planNoteText"), cap, wait=200, hold=0.2)
    for chunk in ("Subir a ", "Artxanda"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.tap(page.locator("#planNoteForm button[type=submit]"), cap, wait=700, hold=0.3)
    r.glide_in_to(dlg, page.locator("#planList .plan-day").last, 170, 0.9, cap)
    r.shot(2.0, cap)
    ctx.close()


def reel_editar(browser):
    """Novedad: editar un plan propio (nombre, hora y día) en «Sábado en Bilbao»."""
    ctx, page = new_page(browser)
    r = Reel(page, "editar")
    url = SITE + "?prov=48&city=Bilbao&dias=2026-11-28"
    open_site(page, url)
    cards = page.locator("#list article[data-id]")
    seed_plan(page, [cards.nth(k).get_attribute("data-id") for k in pick_cards(page, n=2, gap=240)],
              [{"d": "2026-11-28", "t": "12:30", "x": "Vermú en el Casco Viejo"},
               {"d": "2026-11-28", "t": "14:30", "x": "Comer en casa de la amona"}])
    open_site(page, url)
    r.shot(1.8, "intro")
    dlg = "#planDlg"
    cap = "1 · Abre tu plan"
    r.tap(page.locator("#planPill"), cap, wait=900, hold=1.0)
    comer = page.locator("#planList .plan-item.note", has_text="Comer en casa")
    r.glide_in_to(dlg, comer, 300, 0.8, cap)
    r.shot(0.5, cap)
    cap = "2 · Toca ✎"
    r.tap(comer.locator(".plan-ed"), cap, wait=600, hold=0.9)
    cap = "3 · Cambia el nombre…"
    x = page.locator("#planList .editing .ne-x")
    r.tap(x, cap, wait=200, hold=0.2)
    x.fill("")
    r.shot(0.4, cap)
    for chunk in ("Comida ", "en el ", "txoko"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.shot(0.4, cap)
    cap = "4 · …y la hora"
    tm = page.locator("#planList .editing .ne-t")
    r.tap(tm, cap, wait=200, hold=0.3)
    tm.fill("15:30")
    r.shot(0.8, cap)
    cap = "5 · Guarda y se recoloca"
    r.tap(page.locator("#planList .editing button[type=submit]"), cap, wait=700, hold=0.4)
    r.glide_in_to(dlg, page.locator("#planList .plan-item.note", has_text="txoko"), 300, 0.8, cap)
    r.shot(1.5, cap)
    cap = "6 · ¿Cambia el día? También"
    verm = page.locator("#planList .plan-item.note", has_text="Vermú")
    r.glide_in_to(dlg, verm, 300, 0.7, cap)
    r.tap(verm.locator(".plan-ed"), cap, wait=600, hold=0.6)
    d = page.locator("#planList .editing .ne-d")
    r.tap(d, cap, wait=200, hold=0.3)
    d.fill("2026-11-29")
    r.shot(0.8, cap)
    r.tap(page.locator("#planList .editing button[type=submit]"), cap, wait=700, hold=0.4)
    r.glide_in_to(dlg, page.locator("#planList .plan-day").last, 170, 0.9, cap)
    r.shot(2.0, cap)
    ctx.close()


def card_near(page, y=300):
    """Índice de la primera tarjeta de la lista que asoma por debajo de `y` en la pantalla."""
    cards = page.locator("#list article[data-id]")
    for k in range(min(cards.count(), 40)):
        b = cards.nth(k).bounding_box()
        if b and b["y"] > y:
            return k
    return 0


def reel_web(browser):
    """Así funciona Planika: dónde, cuándo, qué, guardar las preferencias, la lista, favorito o plan, y la ficha."""
    ctx, page = new_page(browser)
    r = Reel(page, "web")
    open_site(page)
    r.shot(1.8, "intro")
    where = page.locator("#where")
    cap = "1 · Dónde: tu ciudad"
    r.glide_to(where, 260, 0.6, cap)
    r.tap(where, cap, wait=1100, hold=0.4)
    for ch in "Vit":
        page.keyboard.type(ch)
        page.wait_for_timeout(350)
        r.shot(0.45, cap)
    r.tap(page.locator("#whereList li[data-i]").first, cap, wait=1300, hold=0.8)
    cap = "2 · Cuándo: hoy, el finde…"
    wk = page.locator('#quick [data-range="7"]')
    r.glide_to(wk, 330, 0.5, cap)
    r.tap(wk, cap, wait=900, hold=0.9)
    cap = "3 · Qué te apetece"
    r.tap(page.locator('#what [data-free="1"]'), cap, wait=900, hold=1.0)
    cap = "4 · ☆ Guárdalo y se abre siempre así"
    r.glide_to(page.locator(".filters-head"), 110, 0.6, cap)
    r.tap(page.locator("#prefsBtn"), cap, wait=500, hold=1.8)
    cap = "5 · Desliza y elige"
    r.glide_to(page.locator("#count"), 70, 1.0, cap)
    r.shot(0.5, cap)
    r.glide(page.evaluate("window.scrollY") + 380, 1.1, cap)
    card = page.locator("#list article[data-id]").nth(card_near(page, 140))
    cap = "6 · ☆ Favorito o ＋ a tu plan"
    r.glide_to(card, 150, 0.4, cap)
    r.tap(card.locator(".fav"), cap, wait=500, hold=0.7)
    r.tap(card.locator(".addplan"), cap, wait=700, hold=1.0)
    cap = "7 · Toca y lo ves todo"
    r.tap(card.locator("h3 a"), cap, wait=2200, hold=1.2)
    r.glide(page.evaluate("window.scrollY") + 380, 1.0, cap)
    r.shot(1.0, cap)
    ctx.close()


def reel_hacerplan(browser):
    """Cómo montar tu plan: el sábado 5 de diciembre en Bilbao, de buscar a compartirlo."""
    ctx, page = new_page(browser)
    r = Reel(page, "hacerplan")
    open_site(page, SITE + "?prov=48&city=Bilbao&dias=2026-12-05")
    r.shot(1.8, "intro")
    cards = page.locator("#list article[data-id]")
    cap = "1 · Pulsa «＋ Mi plan» en lo que te guste"
    for k in pick_cards(page):
        b = cards.nth(k).locator(".addplan")
        r.glide_to(b, 470, 0.7, cap)
        r.tap(b, cap, wait=600, hold=0.6)
    cap = "2 · Abre tu plan y ponle nombre"
    r.tap(page.locator("#planPill"), cap, wait=900, hold=0.6)
    r.tap(page.locator("#planName"), cap, wait=300, hold=0.3)
    page.locator("#planName").fill("")
    for chunk in ("Sábado ", "en ", "Bilbao"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.shot(0.7, cap)
    dlg = "#planDlg"
    cap = "3 · Añade lo tuyo: comer, vermú…"
    r.glide_in_to(dlg, page.locator("#planNoteForm"), 430, 0.9, cap)
    t = page.locator("#planNoteTime")
    r.tap(t, cap, wait=200, hold=0.2)
    t.fill("14:00")
    r.shot(0.4, cap)
    r.tap(page.locator("#planNoteText"), cap, wait=200, hold=0.2)
    for chunk in ("Comer de ", "pintxos"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.tap(page.locator("#planNoteForm button[type=submit]"), cap, wait=700, hold=0.3)
    cap = "4 · Se ordena solo, por hora"
    r.glide_in_to(dlg, page.locator("#planList"), 120, 1.0, cap)
    r.shot(0.6, cap)
    r.glide_in_to(dlg, page.locator("#planList .plan-item.note"), 300, 0.9, cap)
    r.shot(1.2, cap)
    cap = "5 · A tu calendario"
    ics = page.locator("#planIcs")
    r.glide_in_to(dlg, ics, 420, 0.8, cap)
    r.tap(ics, cap, wait=1500, hold=1.0)
    cap = "6 · Y compártelo con tu gente"
    cp = page.locator("#planCopy")
    r.glide_in_to(dlg, cp, 380, 0.7, cap)
    r.tap(cp, cap, wait=500, hold=1.8)
    ctx.close()


def reel_barra(browser):
    """Novedad: la barra de «Mi plan», siempre abajo; «Mis planes» para cambiar de uno a otro."""
    ctx, page = new_page(browser)
    r = Reel(page, "barra")
    url = SITE + "?prov=48&city=Bilbao&dias=2026-12-05"
    open_site(page, url)
    r.shot(1.8, "intro")
    cap = "1 · Abajo, siempre a mano: tu plan"
    r.shot(1.6, cap)
    cards = page.locator("#list article[data-id]")
    cap = "2 · Pulsa «＋ Mi plan» y se llena"
    for k in pick_cards(page)[:2]:
        b = cards.nth(k).locator(".addplan")
        r.glide_to(b, 470, 0.7, cap)
        r.tap(b, cap, wait=600, hold=0.9)
    cap = "3 · Tócala y abres tu plan"
    r.tap(page.locator("#planPill"), cap, wait=900, hold=0.4)
    r.tap(page.locator("#planName"), cap, wait=300, hold=0.2)
    page.locator("#planName").fill("")
    for chunk in ("Sábado ", "en ", "Bilbao"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.shot(0.5, cap)
    r.tap(page.locator("#planClose"), cap, wait=500, hold=0.9)
    # Otro plan ya guardado, para enseñar «Mis planes» con más de uno (la página se recarga donde estaba)
    y = page.evaluate("window.scrollY")
    page.evaluate("""() => { const s = JSON.parse(localStorage.getItem('planika_plans'));
      s.p.push({id: 'cena1', n: 'Cena del viernes', i: [], o: [{d: '2026-12-04', t: '21:30', x: 'Cena con la cuadrilla'}]});
      localStorage.setItem('planika_plans', JSON.stringify(s)); }""")
    open_site(page, url)
    page.evaluate("y => window.scrollTo(0, y)", y)
    page.wait_for_timeout(400)
    cap = "4 · «Mis planes»: todos los tuyos"
    r.shot(0.6, cap)
    r.tap(page.locator("#planBarAll"), cap, wait=900, hold=1.5)
    cap = "5 · Cambia de plan con un toque"
    r.tap(page.locator('#plansList [data-open-plan="cena1"]'), cap, wait=900, hold=0.9)
    r.tap(page.locator("#planClose"), cap, wait=500, hold=1.6)
    ctx.close()


def reel_prefs(browser):
    """Novedad: guarda tus preferencias y Planika se abre con tu ciudad y lo que te gusta."""
    ctx, page = new_page(browser)
    r = Reel(page, "prefs")
    open_site(page)
    r.shot(1.8, "intro")
    where = page.locator("#where")
    cap = "1 · Elige tu ciudad"
    r.glide_to(where, 260, 0.6, cap)
    r.tap(where, cap, wait=1100, hold=0.3)
    for ch in "Bil":
        page.keyboard.type(ch)
        page.wait_for_timeout(350)
        r.shot(0.4, cap)
    r.tap(page.locator("#whereList li[data-i]").first, cap, wait=1300, hold=0.6)
    cap = "2 · Y lo que te gusta"
    r.glide_to(page.locator(".filters-head"), 110, 0.6, cap)
    r.tap(page.locator('#what a[data-cat="musica"]'), cap, wait=900, hold=0.9)
    cap = "3 · Pulsa ☆ Guardar"
    r.tap(page.locator("#prefsBtn"), cap, wait=500, hold=2.0)
    cap = "4 · La próxima vez, ya está puesto"
    open_site(page)
    page.evaluate("document.querySelector('#what [data-cat=musica]').scrollIntoView({inline: 'center', block: 'nearest'})")
    page.evaluate("window.scrollTo(0, document.querySelector('section.filters').offsetTop - 110)")
    page.wait_for_timeout(300)
    r.shot(1.8, cap)
    cap = "5 · ¿Otro sitio? Vuelves en un toque"
    r.tap(where, cap, wait=900, hold=0.3)
    for ch in "Don":
        page.keyboard.type(ch)
        page.wait_for_timeout(350)
        r.shot(0.35, cap)
    r.tap(page.locator("#whereList li[data-i]").first, cap, wait=1200, hold=0.6)
    page.evaluate("window.scrollTo(0, document.querySelector('section.filters').offsetTop - 110)")
    r.tap(page.locator("#prefsBtn"), cap, wait=500, hold=1.0)
    r.tap(page.locator('#prefsMenu [data-prefs="use"]'), cap, wait=900, hold=1.6)
    ctx.close()


def reel_segovia(browser):
    """Buscar planes en Segovia en diciembre: lugar, calendario, el puente (5 y 6), «＋ Mi plan» y la ficha."""
    ctx, page = new_page(browser)
    r = Reel(page, "segovia")
    open_site(page)
    r.shot(1.8, "intro")
    where = page.locator("#where")
    cap = "1 · Escribe «Segovia»"
    r.glide_to(where, 260, 0.6, cap)
    r.tap(where, cap, wait=1100, hold=0.3)
    for ch in "Seg":
        page.keyboard.type(ch)
        page.wait_for_timeout(350)
        r.shot(0.4, cap)
    r.shot(0.4, cap)
    r.tap(page.locator("#whereList li[data-i]").first, cap, wait=1300, hold=0.7)
    cap = "2 · Abre el calendario"
    cal = page.locator('[data-view="cal"]')
    r.glide_to(cal, 300, 0.7, cap)
    r.tap(cal, cap, wait=1000, hold=0.5)
    cap = "3 · Pasa a diciembre"
    r.glide_to(page.locator("#calendar .cal-head"), 120, 0.6, cap)
    r.tap(page.locator("#nextM"), cap, wait=900, hold=1.3)
    cap = "4 · Pulsa el puente: 5 y 6"
    r.tap(page.locator('#calGrid [data-day="2026-12-05"]'), cap, wait=700, hold=0.4)
    r.tap(page.locator('#calGrid [data-day="2026-12-06"]'), cap, wait=900, hold=0.8)
    cap = "5 · Y salen sus planes"
    panel = page.locator("#dayPanel")
    r.glide_to(panel, 120, 1.0, cap)
    r.shot(0.6, cap)
    r.glide(page.evaluate("window.scrollY") + 360, 1.1, cap)
    cards = page.locator("#dayPanel article[data-id]")
    k = 0
    for i in range(min(cards.count(), 12)):
        b = cards.nth(i).bounding_box()
        if b and b["y"] > 120:
            k = i
            break
    card = cards.nth(k)
    cap = "6 · «＋ Mi plan» y ábrelo"
    r.glide_to(card, 150, 0.5, cap)
    r.tap(card.locator(".addplan"), cap, wait=700, hold=0.9)
    r.tap(card.locator("h3 a"), cap, wait=2200, hold=1.2)
    r.glide(page.evaluate("window.scrollY") + 380, 1.0, cap)
    r.shot(1.0, cap)
    ctx.close()


def reel_ciudad(browser, key, city):
    """Planes en <ciudad> en diciembre: lugar, calendario, el puente (5 al 8), «＋ Mi plan» en tres y abrir tu plan."""
    import re as _re
    ctx, page = new_page(browser)
    r = Reel(page, key)
    open_site(page)
    r.shot(1.8, "intro")
    where = page.locator("#where")
    cap = "1 · Escribe «%s»" % city
    r.glide_to(where, 260, 0.6, cap)
    r.tap(where, cap, wait=1100, hold=0.3)
    for ch in city[:3]:
        page.keyboard.type(ch)
        page.wait_for_timeout(350)
        r.shot(0.4, cap)
    r.shot(0.3, cap)
    li = page.locator("#whereList li[data-i]").filter(has_text=_re.compile(r"^\s*%s\s+en\s" % _re.escape(city)))
    if not li.count():
        li = page.locator("#whereList li[data-i]")
    r.tap(li.first, cap, wait=1300, hold=0.6)
    cap = "2 · Abre el calendario"
    cal = page.locator('[data-view="cal"]')
    r.glide_to(cal, 300, 0.6, cap)
    r.tap(cal, cap, wait=1000, hold=0.4)
    cap = "3 · Pasa a diciembre"
    r.glide_to(page.locator("#calendar .cal-head"), 120, 0.5, cap)
    r.tap(page.locator("#nextM"), cap, wait=900, hold=1.0)
    cap = "4 · Pulsa el puente: del 5 al 8"
    for d in ("05", "06", "07", "08"):
        r.tap(page.locator('#calGrid [data-day="2026-12-%s"]' % d), cap, wait=500, hold=0.25)
    r.shot(0.6, cap)
    cap = "5 · Y salen sus planes"
    r.glide_to(page.locator("#dayPanel"), 120, 1.0, cap)
    r.shot(0.5, cap)
    cap = "6 · «＋ Mi plan» en lo que te guste"
    cards = page.locator("#dayPanel article[data-id]")
    done = 0
    for i in range(min(cards.count(), 30)):
        if done >= 3:
            break
        c = cards.nth(i)
        if not c.locator(".addplan").count():
            continue
        if i and done and i % 2:  # salteados, para que se vean planes distintos
            continue
        b = c.locator(".addplan")
        r.glide_to(b, 470, 0.7, cap)
        r.tap(b, cap, wait=600, hold=0.6)
        done += 1
    cap = "7 · Ábrelo desde la barra y ponle nombre"
    r.tap(page.locator("#planPill"), cap, wait=900, hold=0.6)
    r.tap(page.locator("#planName"), cap, wait=300, hold=0.2)
    page.locator("#planName").fill("")
    for chunk in ("Puente ", "en ", city):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.shot(0.4, cap)
    r.glide_in_to("#planDlg", page.locator("#planList"), 120, 0.9, cap)
    r.shot(1.0, cap)
    cap = "8 · Y compártelo con tu gente"
    cp = page.locator("#planCopy")
    r.glide_in_to("#planDlg", cp, 380, 0.7, cap)
    r.tap(cp, cap, wait=500, hold=1.8)
    ctx.close()


def reel_madrid(browser):
    reel_ciudad(browser, "madrid", "Madrid")


def reel_barcelona(browser):
    reel_ciudad(browser, "barcelona", "Barcelona")


def reel_bilbao(browser):
    reel_ciudad(browser, "bilbao", "Bilbao")


def pick_city(page, r, cap, city):
    """Escribe las tres primeras letras de la ciudad y elige la ciudad (no la provincia) en la lista."""
    import re as _re
    where = page.locator("#where")
    r.glide_to(where, 260, 0.6, cap)
    r.tap(where, cap, wait=1100, hold=0.3)
    for ch in city[:3]:
        page.keyboard.type(ch)
        page.wait_for_timeout(350)
        r.shot(0.4, cap)
    li = page.locator("#whereList li[data-i]").filter(has_text=_re.compile(r"^\s*%s\s+en\s" % _re.escape(city)))
    if not li.count():
        li = page.locator("#whereList li[data-i]")
    r.tap(li.first, cap, wait=1300, hold=0.6)


def first_card_below(page, y=140, sel="#list article[data-id]"):
    cards = page.locator(sel)
    for k in range(min(cards.count(), 40)):
        b = cards.nth(k).bounding_box()
        if b and b["y"] > y:
            return cards.nth(k)
    return cards.first


def reel_cerca(browser):
    """Planes cerca de ti: menú, «Planes cerca de mí», radio de 10 km, la lista por distancia y el mapa."""
    ctx, page = new_page(browser, geo={"latitude": 43.2569, "longitude": -2.9236})  # Casco Viejo de Bilbao
    r = Reel(page, "cerca")
    open_site(page)
    r.shot(1.8, "intro")
    cap = "1 · Abre el menú"
    r.tap(page.locator("#menuBtn"), cap, wait=700, hold=0.8)
    cap = "2 · «Planes cerca de mí»"
    r.tap(page.locator('#sidemenu [data-menu="near"]'), cap, wait=1800, hold=0.6)
    cap = "3 · Elige la distancia"
    if not page.evaluate("document.getElementById('adv').open"):
        page.evaluate("document.getElementById('adv').open = true")
    rad = page.locator("#radius")
    r.glide_to(rad, 380, 0.6, cap)
    r.tap(rad, cap, wait=300, hold=0.2)
    rad.select_option("10")
    page.wait_for_timeout(700)
    r.shot(1.0, cap)
    cap = "4 · Los más cerca, primero"
    r.glide_to(page.locator("#count"), 70, 1.0, cap)
    r.shot(0.5, cap)
    r.glide(page.evaluate("window.scrollY") + 420, 1.2, cap)
    r.shot(0.6, cap)
    cap = "5 · O míralos en el mapa"
    mv = page.locator('[data-view="map"]')
    r.glide_to(mv, 200, 0.8, cap)
    r.tap(mv, cap, wait=3500, hold=0.4)
    r.glide_to(page.locator("#map"), 110, 0.7, cap)
    page.wait_for_timeout(1500)
    r.shot(1.2, cap)
    mk = page.locator("#map .leaflet-marker-icon")
    if mk.count():
        r.tap(mk.first, cap, wait=1500, hold=1.6)
    else:
        r.shot(1.4, cap)
    ctx.close()


def reel_buscar2(browser):
    """Busca lo que quieras: un artista, una obra o una sala; en tu ciudad; «＋ Calendario» y la ficha."""
    ctx, page = new_page(browser)
    r = Reel(page, "buscar2")
    open_site(page)
    r.shot(1.8, "intro")
    q = page.locator("#q")
    cap = "1 · Escribe un artista, una obra o un tema"
    r.glide_to(q, 260, 0.6, cap)
    r.tap(q, cap, wait=500, hold=0.2)
    for ch in "magia":
        page.keyboard.type(ch)
        page.wait_for_timeout(260)
        r.shot(0.3, cap)
    page.wait_for_timeout(900)
    r.shot(0.4, cap)
    r.glide_to(page.locator("#count"), 200, 0.8, cap)
    r.shot(0.9, cap)
    cap = "2 · Y quédate con los de tu ciudad"
    pick_city(page, r, cap, "Madrid")
    r.glide_to(page.locator("#count"), 70, 0.9, cap)
    r.shot(0.8, cap)
    card = first_card_below(page, 140)
    cap = "3 · «＋ Calendario» y no se te olvida"
    r.glide_to(card, 150, 0.6, cap)
    r.tap(card.locator(".addcal"), cap, wait=800, hold=1.6)
    page.keyboard.press("Escape")
    page.mouse.click(10, 10)
    page.wait_for_timeout(400)
    cap = "4 · Tócalo y lo ves todo"
    r.tap(card.locator("h3 a"), cap, wait=2200, hold=1.2)
    r.glide(page.evaluate("window.scrollY") + 380, 1.0, cap)
    r.shot(1.0, cap)
    ctx.close()


def reel_filtros(browser):
    """Afina tu búsqueda: búsqueda avanzada en Madrid; por la tarde, con niños y hasta 10 €."""
    ctx, page = new_page(browser)
    r = Reel(page, "filtros")
    open_site(page)
    r.shot(1.8, "intro")
    pick_city(page, r, "1 · Elige tu ciudad", "Madrid")
    cap = "2 · Abre «Búsqueda avanzada»"
    summ = page.locator("#adv > summary")
    r.glide_to(summ, 300, 0.6, cap)
    r.tap(summ, cap, wait=700, hold=0.6)
    cap = "3 · ¿Mañana, tarde o noche?"
    tod = page.locator("#tod")
    r.glide_to(tod, 300, 0.5, cap)
    r.tap(tod, cap, wait=300, hold=0.2)
    tod.select_option("tarde")
    page.wait_for_timeout(600)
    r.shot(0.9, cap)
    cap = "4 · ¿Con niños o solo adultos?"
    aud = page.locator("#aud")
    r.tap(aud, cap, wait=300, hold=0.2)
    aud.select_option("familiar")
    page.wait_for_timeout(600)
    r.shot(0.9, cap)
    cap = "5 · ¿Cuánto quieres gastar?"
    pm = page.locator("#pmax")
    r.glide_to(pm, 330, 0.5, cap)
    r.tap(pm, cap, wait=300, hold=0.2)
    for ch in "10":
        page.keyboard.type(ch)
        page.wait_for_timeout(300)
        r.shot(0.35, cap)
    page.keyboard.press("Tab")
    page.wait_for_timeout(700)
    r.shot(0.6, cap)
    cap = "6 · Y solo ves lo que encaja"
    r.glide_to(page.locator("#count"), 70, 1.0, cap)
    r.shot(1.0, cap)
    r.glide(page.evaluate("window.scrollY") + 420, 1.2, cap)
    r.shot(1.0, cap)
    ctx.close()


def reel_favoritos(browser):
    """Tus favoritos: ☆ en varios planes, el menú y «Mis favoritos»."""
    ctx, page = new_page(browser)
    r = Reel(page, "favoritos")
    open_site(page, SITE + "?prov=48&city=Bilbao")
    r.shot(1.8, "intro")
    cap = "1 · Pulsa ☆ en lo que te guste"
    r.glide_to(page.locator("#count"), 70, 0.8, cap)
    done = 0
    for k in range(12):
        if done >= 3:
            break
        c = page.locator("#list article[data-id]").nth(k * 2)
        f = c.locator(".fav")
        if not f.count():
            continue
        r.glide_to(f, 420, 0.7, cap)
        r.tap(f, cap, wait=500, hold=0.6)
        done += 1
    cap = "2 · Abre el menú"
    r.tap(page.locator("#menuBtn"), cap, wait=700, hold=1.2)
    cap = "3 · «Mis favoritos»: todos juntos"
    r.tap(page.locator('#sidemenu [data-menu="favs"]'), cap, wait=1400, hold=1.0)
    r.glide_to(page.locator("#count"), 70, 0.8, cap)
    r.shot(1.0, cap)
    r.glide(page.evaluate("window.scrollY") + 420, 1.2, cap)
    r.shot(1.2, cap)
    ctx.close()


def reel_instalar(browser):
    """Instala Planika en tu móvil (iPhone): el botón y los pasos de Safari."""
    ctx = browser.new_context(viewport={"width": VW, "height": VH}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              locale="es-ES", timezone_id="Europe/Madrid",
                              user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")
    ctx.route("**/*", lambda q: q.abort() if any(h in q.request.url for h in ("googletagmanager", "google-analytics", "analytics.google")) else q.continue_())
    ctx.add_init_script("try { localStorage.setItem('planika_analytics_consent', 'rejected'); } catch (e) {}")
    page = ctx.new_page()
    r = Reel(page, "instalar")
    open_site(page)
    r.shot(1.8, "intro")
    cap = "1 · Pulsa «Instala Planika en tu móvil»"
    b = page.locator("#installBtn")
    r.glide_to(b, 380, 0.7, cap)
    r.shot(0.5, cap)
    r.tap(b, cap, wait=900, hold=1.0)
    cap = "2 · Sigue los pasos: Compartir…"
    r.shot(1.6, cap)
    dlg = page.locator("#installHelp")
    page.evaluate("el => el.scrollTop = el.scrollHeight", dlg.element_handle())
    page.wait_for_timeout(400)
    cap = "3 · …y «Añadir a pantalla de inicio»"
    r.shot(2.0, cap)
    cap = "4 · Y la abres como una app más"
    r.tap(page.locator("#installHelpClose"), cap, wait=600, hold=1.4)
    ctx.close()


# ---------------------------------------------------------------- novedades del 1 y 2 de diciembre
DIA = "2026-12-05"  # sábado del puente


def seed_plans(page, plans, active):
    page.evaluate("a => localStorage.setItem('planika_plans', JSON.stringify({ a: a[1], p: a[0] }))", [plans, active])


def day_ids(page, n=2, gap=200):
    cards = page.locator("#list article[data-id]")
    return [cards.nth(k).get_attribute("data-id") for k in pick_cards(page, n=n, gap=gap)]


def reel_horafin(browser):
    """Novedad: hora de fin en los planes propios, aviso si el siguiente se pisa y al calendario con su fin."""
    ctx, page = new_page(browser)
    r = Reel(page, "horafin")
    url = SITE + "?prov=48&city=Bilbao&dias=" + DIA
    open_site(page, url)
    ids = day_ids(page)
    seed_plans(page, [{"id": "sabado", "n": "Sábado en Bilbao", "i": [[x, DIA] for x in ids], "o": []}], "sabado")
    open_site(page, url)
    r.shot(1.8, "intro")
    dlg = "#planDlg"
    form, text, t, e = (page.locator(x) for x in ("#planNoteForm", "#planNoteText", "#planNoteTime", "#planNoteEnd"))
    send = page.locator("#planNoteForm button[type=submit]")
    cap = "1 · Abre tu plan"
    r.tap(page.locator("#planPill"), cap, wait=900, hold=1.0)
    cap = "2 · Apunta tu plan propio"
    r.glide_in_to(dlg, form, 380, 0.9, cap)
    r.tap(text, cap, wait=250, hold=0.2)
    for chunk in ("Comer ", "en el ", "txoko"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.shot(0.4, cap)
    cap = "3 · Desde…"
    r.tap(t, cap, wait=200, hold=0.2)
    t.fill("14:00")
    r.shot(0.8, cap)
    cap = "4 · …y hasta"
    r.tap(e, cap, wait=200, hold=0.2)
    e.fill("16:30")
    r.shot(1.0, cap)
    r.tap(send, cap, wait=700, hold=0.3)
    cap = "5 · De 14:00 a 16:30, en su sitio"
    r.glide_in_to(dlg, page.locator("#planList .plan-item.note", has_text="txoko"), 230, 0.9, cap)
    r.shot(1.8, cap)
    cap = "6 · Si algo se pisa, te avisa"
    r.glide_in_to(dlg, form, 380, 0.8, cap)
    r.tap(text, cap, wait=250, hold=0.2)
    for chunk in ("Café con ", "la cuadrilla"):
        page.keyboard.type(chunk, delay=40)
        r.shot(0.3, cap)
    r.tap(t, cap, wait=200, hold=0.2)
    t.fill("16:00")
    r.shot(0.6, cap)
    r.tap(send, cap, wait=700, hold=0.3)
    r.glide_in_to(dlg, page.locator("#planList .plan-warn", has_text="16:30").first, 250, 0.9, cap)
    r.shot(2.0, cap)
    cap = "7 · Y al calendario, con su hora de fin"
    ics = page.locator("#planIcs")
    r.glide_in_to(dlg, ics, 330, 0.8, cap)
    r.tap(ics, cap, wait=800, hold=0.4)
    r.glide_in_to(dlg, page.locator("#planCal a[data-gcal]", has_text="txoko"), 330, 0.8, cap)
    r.shot(2.0, cap)
    ctx.close()


def reel_bloqueo(browser):
    """Novedad: compartir un plan que solo tú puedes cambiar. Usa el Supabase real: el plan creado se borra después."""
    ctx_a, a = new_page(browser)
    ctx_b, b = new_page(browser)
    A, B = Reel(a, "bloqueo", "a"), Reel(b, "bloqueo", "b")
    url = SITE + "?prov=48&city=Bilbao&dias=" + DIA
    open_site(a, url)
    ids = day_ids(a)
    seed_plans(a, [{"id": "cumple", "n": "Cumple de Ane", "i": [[x, DIA] for x in ids],
                    "o": [{"d": DIA, "t": "18:00", "f": "20:00", "x": "Merienda y tarta en casa"}]}], "cumple")
    open_site(a, url)
    A.shot(1.8, "intro")
    dlg = "#planDlg"
    cap = "1 · Abre tu plan"
    A.tap(a.locator("#planPill"), cap, wait=900, hold=1.0)
    cap = "2 · Marca «Solo yo puedo cambiarlo»"
    lock = a.locator("#planLockWrap")
    A.glide_in_to(dlg, lock, 360, 0.9, cap)
    A.tap(lock, cap, wait=700, hold=1.6)
    cap = "3 · Comparte el enlace"
    A.tap(a.locator("#planCopy"), cap, wait=900, hold=0.8)
    a.wait_for_function("() => { var p = JSON.parse(localStorage.getItem('planika_plans')).p[0]; return p.s && p.v >= 1; }", timeout=20000)
    sid = a.evaluate("() => JSON.parse(localStorage.getItem('planika_plans')).p[0].s")
    print("BLOQUEO_ID=" + sid, flush=True)
    A.glide_in(dlg, 0, 0.7, cap)
    A.shot(1.6, cap)
    cap = "4 · Tu gente lo abre y lo guarda"
    b.goto(SITE + "?plan=" + sid, wait_until="domcontentloaded", timeout=60000)
    b.wait_for_function("document.querySelector('#planDlg').open && !document.querySelector('#planShared').hidden", timeout=60000)
    b.wait_for_timeout(1500)
    B.shot(1.6, cap)
    B.tap(b.locator("#planSave"), cap, wait=1200, hold=0.6)
    cap = "5 · Lo ve todo, pero no lo cambia"
    B.glide_in(dlg, 0, 0.5, cap)
    B.shot(2.0, cap)
    cap = "6 · ¿Quiere el suyo? «Hacer mi copia»"
    dup = b.locator("#planDup")
    B.glide_in_to(dlg, dup, 420, 0.9, cap)
    B.tap(dup, cap, wait=1000, hold=0.4)
    B.glide_in(dlg, 0, 0.5, cap)
    B.shot(1.8, cap)
    ctx_a.close()
    ctx_b.close()


def start_mock():
    """Supabase simulado (tests/js/mock_supabase.mjs) para el reel de la nube: ni cuentas ni correos de verdad."""
    import subprocess
    here = os.path.dirname(os.path.abspath(__file__))
    proc = subprocess.Popen(["node", os.path.join(here, "run_mock.mjs")], stdout=subprocess.PIPE, text=True)
    return proc, proc.stdout.readline().strip()


def route_to_mock(ctx, mock):
    """Las llamadas de la web a Supabase van al simulado (la página sigue en la web real)."""
    import urllib.error
    import urllib.request
    from urllib.parse import urlsplit

    def handle(route):
        req = route.request
        u = urlsplit(req.url)
        keep = ("content-type", "apikey", "authorization", "prefer", "x-client-info")
        rq = urllib.request.Request(mock + u.path + ("?" + u.query if u.query else ""), data=req.post_data_buffer,
                                    method=req.method, headers={k: v for k, v in req.headers.items() if k.lower() in keep})
        try:
            with urllib.request.urlopen(rq, timeout=15) as resp:
                status, body, hdrs = resp.status, resp.read(), dict(resp.headers)
        except urllib.error.HTTPError as err:
            status, body, hdrs = err.code, err.read(), dict(err.headers)
        hdrs = {k: v for k, v in hdrs.items() if k.lower() == "content-type" or k.lower().startswith("access-control")}
        route.fulfill(status=status, headers=hdrs, body=body)
    ctx.route("https://rqjrrdtdscvcimwzrwxj.supabase.co/**", handle)


def mock_code(mock, email):
    import urllib.request
    with urllib.request.urlopen(mock + "/__mail?e=" + email, timeout=10) as r:
        return json.loads(r.read())["code"]


def reel_nube(browser):
    """Novedad: tus planes en la nube y en todos tus móviles (activar, correo y código, entrar en otro móvil)."""
    proc, mock = start_mock()
    try:
        ctx_a, a = new_page(browser)
        ctx_b, b = new_page(browser)
        route_to_mock(ctx_a, mock)
        route_to_mock(ctx_b, mock)
        A, B = Reel(a, "nube", "a"), Reel(b, "nube", "b")
        url = SITE + "?prov=48&city=Bilbao&dias=" + DIA
        open_site(a, url)
        ids = day_ids(a)
        seed_plans(a, [{"id": "sabado", "n": "Sábado en Bilbao", "i": [[x, DIA] for x in ids], "o": []},
                       {"id": "cena", "n": "Cena del viernes", "i": [], "o": [{"d": "2026-12-04", "t": "21:30", "f": "23:30", "x": "Cena con la cuadrilla"}]}], "sabado")
        open_site(a, url)
        A.shot(1.8, "intro")
        cap = "1 · Abre «Mis planes»"
        A.tap(a.locator("#planBarAll"), cap, wait=900, hold=1.0)
        cap = "2 · Toca «Guarda tus planes en la nube»"
        A.tap(a.locator("#cloudLine"), cap, wait=900, hold=1.4)
        cap = "3 · Actívala: un toque, sin contraseña"
        A.tap(a.locator('#acctBody [data-acct="enable"]'), cap, wait=1500, hold=1.4)
        cap = "4 · Añade tu correo"
        mail = a.locator("#acctMail")
        A.tap(mail, cap, wait=250, hold=0.2)
        for chunk in ("ane", "@ejemplo", ".com"):
            a.keyboard.type(chunk, delay=40)
            A.shot(0.3, cap)
        A.tap(a.locator("#acctMailForm button[type=submit]"), cap, wait=1200, hold=0.8)
        cap = "5 · Escribe el código que te llega"
        code = mock_code(mock, "ane@ejemplo.com")
        A.tap(a.locator("#acctCode"), cap, wait=200, hold=0.2)
        for chunk in (code[:3], code[3:]):
            a.keyboard.type(chunk, delay=60)
            A.shot(0.35, cap)
        A.tap(a.locator("#acctCodeForm button[type=submit]"), cap, wait=1500, hold=1.8)
        cap = "6 · En otro móvil, entra con tu correo"
        open_site(b, url)
        B.shot(1.0, cap)
        B.tap(b.locator("#menuBtn"), cap, wait=600, hold=0.4)
        B.tap(b.locator('[data-menu="acct"]'), cap, wait=900, hold=0.5)
        mail = b.locator("#acctMail")
        B.tap(mail, cap, wait=250, hold=0.2)
        for chunk in ("ane", "@ejemplo", ".com"):
            b.keyboard.type(chunk, delay=40)
            B.shot(0.25, cap)
        B.tap(b.locator("#acctMailForm button[type=submit]"), cap, wait=1200, hold=0.5)
        code = mock_code(mock, "ane@ejemplo.com")
        B.tap(b.locator("#acctCode"), cap, wait=200, hold=0.2)
        b.keyboard.type(code, delay=60)
        B.shot(0.4, cap)
        B.tap(b.locator("#acctCodeForm button[type=submit]"), cap, wait=1800, hold=0.8)
        cap = "7 · ¡Y ahí están tus planes!"
        B.tap(b.locator("#acctClose"), cap, wait=600, hold=0.6)
        allp = b.locator("#planBarAll")
        B.tap(allp if allp.is_visible() else b.locator("#planPill"), cap, wait=1000, hold=2.4)
        ctx_a.close()
        ctx_b.close()
    finally:
        proc.terminate()


def main():
    import shutil
    os.makedirs(OUT, exist_ok=True)
    only = [x for x in os.environ.get("REELS", "buscar,guardar,cerca").split(",") if x]
    fns = {"buscar": reel_buscar, "guardar": reel_guardar, "cerca": reel_cerca, "dias": reel_dias,
           "miplan": reel_miplan, "misplanes": reel_misplanes, "idiomas": reel_idiomas, "envivo": reel_envivo,
           "propio": reel_propio, "editar": reel_editar, "web": reel_web, "hacerplan": reel_hacerplan, "barra": reel_barra, "prefs": reel_prefs, "segovia": reel_segovia, "madrid": reel_madrid, "barcelona": reel_barcelona, "bilbao": reel_bilbao, "cerca": reel_cerca, "buscar2": reel_buscar2, "filtros": reel_filtros, "favoritos": reel_favoritos, "instalar": reel_instalar, "horafin": reel_horafin, "bloqueo": reel_bloqueo, "nube": reel_nube}
    old = []
    try:  # se conservan las capturas de los reels que no se repiten
        with open(os.path.join(OUT, "timeline.json"), encoding="utf-8") as fh:
            old = [f for f in json.load(fh)["frames"] if f["reel"] not in only]
    except (OSError, ValueError, KeyError):
        pass
    for name in only:
        shutil.rmtree(os.path.join(OUT, name), ignore_errors=True)
    with sync_playwright() as p:
        # Fecha y hora de los campos en formato español (28/11/2026, 15:30): el navegador sin interfaz las pinta
        # según el idioma del sistema, no el de la página
        browser = p.chromium.launch(env=dict(os.environ, LANG="es_ES.UTF-8", LC_ALL="es_ES.UTF-8", LANGUAGE="es"))
        for name in only:
            try:
                fns[name](browser)
            except Exception:
                traceback.print_exc()
        browser.close()
    FRAMES[:0] = old
    with open(os.path.join(OUT, "timeline.json"), "w", encoding="utf-8") as fh:
        json.dump({"vw": VW, "vh": VH, "frames": FRAMES}, fh, ensure_ascii=False, indent=0)
    for name in fns:
        fr = [f for f in FRAMES if f["reel"] == name]
        print(name, len(fr), "capturas, %.1f s" % sum(f["dur"] for f in fr))


if __name__ == "__main__":
    main()
