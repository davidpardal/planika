"""Calendario y barra rápida: «Hoy», «Fin de semana» y «7 días» se marcan en el calendario con sus planes debajo, y los
días se suman o se quitan tocándolos (tests/js/e2e_calendario.py, en Chromium).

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


class TestCalendario(unittest.TestCase):
    def test_calendar_quick_ranges_in_chromium(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_calendario.py")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])

