"""Catálogo de locales permanentes en la web pública."""
import os
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import unittest
from pathlib import Path
from planes import publish, util


class TestExperiencias(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "t").mkdir()
        self.day = util.iso(util.today())
        self.page = self.root / "t/experiencias-todo-el-ano.html"
        for name in ("styles.css", "experiencias.js", "sw.js", "consent.js", "agenda-actions.js", "calendar.js"):
            (self.root / name).write_bytes((Path(__file__).resolve().parents[1] / "site" / name).read_bytes())
        def place(i, title, city, code, category, **kw):
            return util.event("Organizadores", str(i), title, self.day, city=city, province_code=code,
                              category=category, subtype=util.PERMANENT_SUBTYPE, url="https://example.org/" + str(i), **kw)
        a = place(1, "Taller de cerámica", "Vitoria-Gasteiz", "01", "ocio", price="Desde 12 €",
                  tickets_url="https://example.org/reservar")
        b = place(2, "Bodega de prueba", "Haro", "26", "experiencias", tickets_url="javascript:alert(1)")
        c = dict(a, id="cccccccccccccc", title="Concierto puntual", subtype="")
        d = dict(b, id="dddddddddddddd", title="Museo municipal", source="Otra agenda")
        self.html = publish._experiences(self.root, [a, b, a, c, d], self.day, "")

    def test_selection(self):
        self.assertEqual(self.html.count('<article class="card"'), 2)
        self.assertNotIn("Concierto puntual", self.html)
        self.assertNotIn("Museo municipal", self.html)
        self.assertNotIn("javascript:", self.html)
        self.assertIn("Desde 12 €", self.html)
        self.assertIn("Precio no indicado", self.html)
        self.assertIn("tipo=lugar#publicar", self.html)
        self.assertIn("noindex,follow", publish._experiences(self.root, [], self.day, ""))

    def test_filters(self):
        from test_planes_integridad import chromium_ok
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("Falta Chromium")
            self.skipTest("sin Chromium")
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            pg = browser.new_page(**pw.devices["Pixel 5"], locale="es-ES")
            errors = []
            pg.on("pageerror", lambda exc: errors.append(str(exc)))
            handler = partial(SimpleHTTPRequestHandler, directory=str(self.root))
            httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            self.addCleanup(httpd.server_close)
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            self.addCleanup(httpd.shutdown)
            base = "http://127.0.0.1:%d" % httpd.server_port
            pg.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
            pg.add_init_script("localStorage.setItem('planika_analytics_consent', 'rejected')")
            pg.goto(base + "/t/" + self.page.name)
            cards = pg.locator("#xpCards .card:visible")
            self.assertEqual(cards.count(), 2)
            self.assertTrue(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            pg.fill('#xpTools [name=q]', 'ceramica')
            self.assertEqual(cards.count(), 1)
            self.assertEqual(cards.locator("a.primary").get_attribute("href"), "https://example.org/reservar")
            pg.select_option('#xpTools [name=tipo]', 'experiencias')
            self.assertTrue(pg.is_visible("#xpEmpty"))
            pg.click('#xpTools button[type=reset]')
            pg.wait_for_selector("#xpEmpty", state="hidden", timeout=2500)
            pg.select_option('#xpTools [name=reserva]', '1')
            self.assertEqual(cards.count(), 1)
            pg.reload()
            self.assertEqual(cards.count(), 1)
            self.assertEqual(pg.locator('#xpTools [name=prov] option').count(), 3)
            button = cards.first.locator('[data-calendar]')
            button.click()
            menu = pg.locator('#menu')
            self.assertIn("Google Calendar", menu.locator(".cal-primary").inner_text())
            self.assertIn("calendar.google.com", menu.locator("a").first.get_attribute("href"))
            menu.locator('select').select_option('-PT15H')
            with pg.expect_download() as download:
                menu.locator('[data-act="ics"]').click()
            data = download.value.path().read_text()
            self.assertIn("UID:" + button.get_attribute("data-calendar") + "@planikaapp.com", data)
            self.assertIn("DTSTART;VALUE=DATE:" + self.day.replace("-", ""), data)
            self.assertIn("TRIGGER:-PT15H", data)
            self.assertTrue(menu.is_hidden())
            self.assertFalse(errors, errors)
            browser.close()
