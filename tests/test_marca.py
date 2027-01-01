"""El logotipo de Planika (icono y nombre, enlazado a la portada) está en todas las páginas: las que se generan
(provincias, ciudades, temas, hoy, fin de semana, gratis, temporada, fichas de cada plan, planes que ya no están,
fuentes, publica tu evento, legales y boletín) y las fijas (portada, 404, sin conexión y panel). Y es el mismo
dibujo en todas: sale de planes/marca.py."""
import os
import re
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
from planes import boletin, legal, marca, publish, static  # noqa: E402
from test_seo import build, read, rich  # noqa: E402


def drawing(svg):
    """El dibujo del logotipo sin el tamaño (cada página lo pinta a su tamaño)."""
    return re.sub(r'\s(?:width|height)="\d+"', "", svg)


LOGO = drawing(marca.LOGO)
SVG = re.compile(r'<svg class="logo"[^>]*>.*?</svg>', re.S)


class TestMarca(unittest.TestCase):
    def assertHasLogo(self, page, where):
        svgs = [drawing(s) for s in SVG.findall(page)]
        self.assertIn(LOGO, svgs, "%s: sin el logotipo de Planika" % where)

    def test_same_drawing_as_the_homepage(self):
        self.assertHasLogo(read(ROOT, "site", "index.html"), "portada")

    def test_automatic_copyright_footer(self):
        self.assertIn('src="/footer.js"', static.BEACON)
        self.assertIn('src="/footer.js"', read(ROOT, "site", "index.html"))
        footer = read(ROOT, "site", "footer.js")
        self.assertIn("new Date().getFullYear()", footer)
        self.assertIn("2026–", footer)
        self.assertIn("Planika. Todos los derechos reservados.", footer)

    def test_fixed_pages(self):
        for name in ("index.html", "404.html", "offline.html", "panel.html"):
            page = read(ROOT, "site", name)
            self.assertHasLogo(page, name)
            self.assertIn("Planika", re.sub(r"<[^>]+>", " ", page.split("<body", 1)[1]), name)

    def test_every_page_template(self):
        """Cualquier plantilla de página web (con <body>) lleva el logotipo; el correo y las imágenes de Instagram tienen el suyo."""
        found = 0
        for mod in (publish, legal, boletin, static):
            for name, val in vars(mod).items():
                if isinstance(val, str) and "</head><body>" in val:
                    found += 1
                    self.assertIn(marca.LOGO, val, "%s.%s" % (mod.__name__, name))
        self.assertGreaterEqual(found, 7)

    def test_every_generated_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            events = [rich(1), rich(2, free=True), rich(3, province_code="08", city="Barcelona")]
            build(tmp, events)
            legal.write_legal_pages(tmp)
            boletin.write(tmp, events)
            pages = [os.path.join(dp, f) for dp, _, fs in os.walk(tmp) for f in fs
                     if f.endswith(".html") and os.path.join(dp, f) != os.path.join(tmp, "index.html")]  # la portada de prueba es un esqueleto
            kinds = {os.path.relpath(os.path.dirname(p), tmp) for p in pages}
            self.assertTrue({".", "p", "t", "e"} <= kinds, kinds)
            for p in pages:
                page = read(p)
                if "<body" not in page or 'http-equiv="refresh"' in page:
                    continue  # redirecciones y trozos sin página
                rel = os.path.relpath(p, tmp)
                if rel == os.path.join("boletin", "email.html"):
                    continue  # el correo lleva su propio logotipo de texto (los clientes de email no pintan SVG)
                self.assertHasLogo(page, rel)
                self.assertRegex(page, r'<a class="(?:brandlink|evbrand)" href="[^"]*">', rel)


if __name__ == "__main__":
    unittest.main()
