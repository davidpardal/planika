"""Agenda visual de Mi Plan: resumen de días, línea de tiempo, huecos y avisos solo con datos reales, cambiar de día y
duplicar día sin perder ni recortar nada y sin cambiar el formato guardado.

Lanza tests/js/e2e_agenda.py (Chromium con Playwright, la web real y el Supabase simulado). Como test_planes_integridad:
en cada PR con PLANIKA_REQUIRE_BROWSER=1 falla si no hay navegador; en la actualización diaria se salta.
"""
import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_planes_integridad import chromium_ok  # noqa: E402


def read(*p):
    with open(os.path.join(ROOT, *p), encoding="utf-8") as fh:
        return fh.read()


class TestAgenda(unittest.TestCase):
    def test_agenda_in_chromium(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_agenda.py")],
                           capture_output=True, text=True, timeout=900)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])

    def test_agenda_does_not_invent_durations(self):
        # Los eventos no traen hora de fin: la agenda solo usa la de los planes propios («Hasta»), nunca una supuesta
        app = read("site", "app.js")
        body = app[app.index("// ---------- agenda del plan"):app.index("  function renderPlan()")]
        self.assertNotIn("calTimes", body)          # la exportación al calendario sí supone 2 h; la agenda no
        self.assertNotIn("120", body)
        self.assertIn("if (r.note == null || !r.f || !r.t) return null;", body)

    def test_agenda_does_not_touch_storage(self):
        # Todo se calcula al pintar: nada nuevo en localStorage ni campos nuevos en el plan
        app = read("site", "app.js")
        body = app[app.index("// ---------- agenda del plan"):app.index("  function renderPlan()")]
        self.assertIsNone(re.search(r"localStorage|persist\(", body))
