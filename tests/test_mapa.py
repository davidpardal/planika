"""Mapa y menú lateral: las capas y botones de Leaflet se quedan dentro del mapa y no tapan el menú, su velo, el botón
«Menú», el idioma ni la barra «Mi plan» (tests/js/e2e_mapa.py, en Chromium y con Leaflet de verdad).

Como test_planes_integridad: en cada PR con PLANIKA_REQUIRE_BROWSER=1 falla si no hay navegador o falta Leaflet en
tests/js/node_modules; en la actualización diaria se salta.
"""
import os
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_planes_integridad import chromium_ok  # noqa: E402

NM = os.path.join(ROOT, "tests", "js", "node_modules")


class TestMapa(unittest.TestCase):
    def test_map_stays_under_side_menu_in_chromium(self):
        need = os.environ.get("PLANIKA_REQUIRE_BROWSER")
        if not chromium_ok():
            if need:
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        if not all(os.path.isdir(os.path.join(NM, p)) for p in ("leaflet", "leaflet.markercluster")):
            msg = "falta Leaflet: cd tests/js && npm install --no-save leaflet@1.9.4 leaflet.markercluster@1.5.3"
            if need:
                self.fail("PLANIKA_REQUIRE_BROWSER: " + msg)
            self.skipTest(msg)
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_mapa.py")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])
