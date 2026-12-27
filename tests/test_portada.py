"""Portada: las cuatro entradas (Hoy, Fin de semana, Cerca de mí y Hazme un plan), sus números, el orden de la portada,
los seis estados de la ubicación, Destacados y la lista (España primero, variedad, sin caducados ni duplicados, lo de
fuera marcado), el idioma, la barra de Mi plan y los anchos de 320 a 1440 px (tests/js/e2e_portada.py, en Chromium).

Como test_planes_integridad: en cada PR con PLANIKA_REQUIRE_BROWSER=1 falla si no hay navegador; en la actualización
diaria se salta.
"""
import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_planes_integridad import chromium_ok  # noqa: E402


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


class TestPortada(unittest.TestCase):
    def test_entries_keep_seo_links(self):
        # Sin JavaScript (y para buscadores) las entradas son enlaces a páginas que ya existen
        html = read(os.path.join(ROOT, "site", "index.html"))
        hrefs = re.findall(r'<a class="go [^"]*" href="([^"]+)" data-go="(\w+)"', html)
        self.assertEqual(hrefs, [("planes-hoy.html", "today"), ("planes-este-fin-de-semana.html", "weekend"),
                                 ("./?near=1", "near"), ("./?hazme=1", "hazme")])
        self.assertEqual(html.count("<h1"), 1)

    def test_new_texts_are_translated(self):
        i18n = read(os.path.join(ROOT, "site", "i18n.js"))
        for key in ("Empezar", "Usa tu ubicación", "Empieza por aquí", "Planes para este fin de semana", "Planes a tu alrededor",
                    "Usando tu ubicación", "Escribe tu localidad", "¿Buscas algo concreto?", "No hemos podido usar tu ubicación.",
                    "Dinos dónde, cuándo y con quién: te montamos el día", "Distancia", "Qué hacer hoy", "Cerca de mí", "Hazme un plan",
                    "Planes y eventos en España hoy y este fin de semana",
                    "Buscando tu ubicación…", "Reintentar", "No has dado permiso para usar tu ubicación.",
                    "Tienes la ubicación bloqueada para Planika en el navegador.", "Tu navegador no permite usar la ubicación.",
                    "Título original:", "Francia", "Texto en {l}, sin traducir", "Título en {l}, sin traducir",
                    "Descripción en {l}, sin traducir", "francés"):
            m = re.search(r'^"%s": \[\n((?:".*",?\n){4})\]' % re.escape(key), i18n, re.M)
            self.assertTrue(m, key)

    def test_home_in_chromium(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_portada.py")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])
