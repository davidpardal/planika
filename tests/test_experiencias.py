"""Catálogo de locales permanentes en la web pública."""
import os
import tempfile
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
        for name in ("styles.css", "experiencias.js"):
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
            pg = browser.new_page(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True)
            errors = []
            pg.on("pageerror", lambda exc: errors.append(str(exc)))
            def serve(route):
                from urllib.parse import urlsplit
                url = urlsplit(route.request.url)
                path = self.root / url.path.lstrip("/")
                if url.hostname == "planika.test" and path in (self.page, self.root / "styles.css", self.root / "experiencias.js"):
                    route.fulfill(path=str(path))
                else:
                    route.abort()
            pg.route("**/*", serve)
            pg.goto("https://planika.test/t/" + self.page.name)
            cards = pg.locator("#xpCards .card:visible")
            self.assertEqual(cards.count(), 2)
            self.assertTrue(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            pg.fill('[name=q]', 'ceramica')
            self.assertEqual(cards.count(), 1)
            self.assertEqual(cards.locator("a.primary").get_attribute("href"), "https://example.org/reservar")
            pg.select_option('[name=tipo]', 'experiencias')
            self.assertTrue(pg.is_visible("#xpEmpty"))
            pg.click('button[type=reset]')
            pg.wait_for_selector("#xpEmpty", state="hidden", timeout=2500)
            pg.select_option('[name=reserva]', '1')
            self.assertEqual(cards.count(), 1)
            pg.reload()
            self.assertEqual(cards.count(), 1)
            self.assertEqual(pg.locator('[name=prov] option').count(), 3)
            self.assertFalse(errors, errors)
            browser.close()
