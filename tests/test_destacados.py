"""Fila «⭐ Destacados» de la portada: todos los destacados que encajan con los filtros, deslizando de lado
(tests/js/e2e_destacados.py, en Chromium).

Como test_planes_integridad: en cada PR con PLANIKA_REQUIRE_BROWSER=1 falla si no hay navegador; en la actualización
diaria se salta.
"""
import os
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_planes_integridad import chromium_ok  # noqa: E402


class TestDestacados(unittest.TestCase):
    def test_static_markup(self):
        with open(os.path.join(ROOT, "site", "index.html"), encoding="utf-8") as fh:
            html = fh.read()
        self.assertIn('id="featured"', html)
        self.assertLess(html.index('id="featured"'), html.index('id="list"'), "la fila va encima de la lista")
        with open(os.path.join(ROOT, "site", "app.js"), encoding="utf-8") as fh:
            js = fh.read()
        self.assertNotIn(".slice(0, 3);\n    return top.length", js, "ya no se limitan a 3")

    def test_featured_row_in_chromium(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_destacados.py")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
