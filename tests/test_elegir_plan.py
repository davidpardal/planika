"""«＋ Mi plan» pregunta a qué plan añadirlo (o a uno nuevo) en cuanto tienes uno, aunque sea solo uno; sin planes lo
añade directamente (tests/js/e2e_elegir_plan.py, en Chromium).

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


class TestElegirPlan(unittest.TestCase):
    def test_add_asks_which_plan_in_chromium(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_elegir_plan.py")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])
