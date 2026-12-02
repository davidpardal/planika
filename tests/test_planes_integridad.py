"""Ningún camino de «Mis planes» recorta un plan sin avisar: importar (?miplan=), datos de versiones anteriores, enlaces
rotos, duplicar, planes en vivo, recuperar de la papelera, la copia en la nube y el aviso en los 5 idiomas.

Lanza tests/js/e2e_planes.py (Chromium con Playwright, la web real y el Supabase simulado). Corre en cada PR
(.github/workflows/pruebas.yml, con PLANIKA_REQUIRE_BROWSER=1: ahí, sin navegador, falla en vez de saltarse). En la
actualización diaria (update.yml) no hay Playwright y se salta; a mano: python3 tests/js/e2e_planes.py.
"""
import importlib.util
import os
import shutil
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def chromium_ok():
    if importlib.util.find_spec("playwright") is None or not shutil.which("node"):
        return False
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            p.chromium.launch().close()
        return True
    except Exception:  # sin navegador instalado
        return False


class TestPlanesIntegridad(unittest.TestCase):
    def test_no_plan_is_truncated_without_warning(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_planes.py")],
                           capture_output=True, text=True, timeout=900)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])

    def test_clean_plan_does_not_truncate(self):
        """cleanPlan() ya no recorta planes ni propios, y la carga no recorta el número de planes."""
        with open(os.path.join(ROOT, "site", "app.js"), encoding="utf-8") as fh:
            app = fh.read()
        clean = app[app.index("function cleanPlan(p)"):app.index("function loadPlans()")]
        self.assertNotIn("slice(0, PLAN_MAX", clean)
        self.assertNotIn(".slice(0, 40)", clean)
        self.assertNotIn(".slice(0, 20)", clean)
        load = app[app.index("function loadPlans()"):app.index("function byPlanId(")]
        self.assertNotIn("slice(0, MAX_PLANS)", load)


if __name__ == "__main__":
    unittest.main()
