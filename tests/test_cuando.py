"""Filtro «Cuándo» compacto: Todo, Hoy, Fin de semana y «＋» con el resto (tests/js/e2e_cuando.py, en Chromium).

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


class TestCuando(unittest.TestCase):
    def test_quick_dates_in_chromium(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_cuando.py")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])

    def test_markup(self):
        with open(os.path.join(ROOT, "site", "index.html"), encoding="utf-8") as fh:
            html = fh.read()
        quick = html[html.index('id="quick"'):html.index("</div>", html.index('id="quick"'))]
        for r in ("7", "30", "dates"):
            self.assertIn('data-range="%s" class="q-more"' % r, quick)
        self.assertIn('id="quickMore" aria-expanded="false"', quick)
