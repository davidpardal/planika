import unittest
from urllib.parse import unquote

from planes import static, util


class EventDetail(unittest.TestCase):
    def test_share_and_directions(self):
        e = util.event("Agenda", "1", "Música & danza", "2027-01-03", city="Vitoria-Gasteiz",
                       province_code="01", venue="Teatro", audience="Desde 3 años",
                       tickets_url="https://example.org/t", category="infantil")
        e["language"] = "Euskera"
        page = static.event_page(e)
        self.assertIn("Comprar entradas", page)
        self.assertIn("Desde 3 años", page)
        self.assertIn("<b>Idioma</b> Euskera", page)
        self.assertIn("destination=Teatro · Vitoria-Gasteiz", unquote(page))
        self.assertIn("https://wa.me/?text=Música & danza", unquote(page))
        self.assertIn(static.SITE_URL + "/e/" + static.event_file(e), unquote(page))

    def test_unknown_location_and_unsafe_link(self):
        e = util.event("Agenda", "2", "Teatro", "2027-01-03", city="Vitoria-Gasteiz",
                       province_code="01", tickets_url="javascript:alert(1)", category="escena")
        page = static.event_page(e)
        self.assertNotIn("Cómo llegar", page)
        self.assertNotIn("Comprar entradas", page)
        self.assertIn("Precio no indicado", page)
