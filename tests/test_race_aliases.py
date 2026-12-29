"""Regresiones de duplicados contrastados y de sus enlaces públicos anteriores."""
import json
import tempfile
import unittest
from pathlib import Path

from test_seo import SITE, _Day, read, rich, sitemap_locs
from planes import publish, static

DAY = "2026-12-29"
MUNICIPAL = "Ayuntamiento de Zaragoza"


def race(i, id, title, *, date="2027-01-10", city="Muel", code="50", source="Organizadores"):
    return dict(rich(i, city=city, province_code=code, category="deporte", time="10:30"),
                id=id, title=title, start=date, end=date, source=source,
                tickets_url="https://fartlecksport.com/carrera/inscribete/" if source == "Organizadores" else "")


class RaceAliases(unittest.TestCase):
    def setUp(self):
        title = "XVII Carrera Popular Villa de Muel"
        self.muel = race(1, "95c16c77d32179", title)
        self.old = race(2, "cc10011710ec09", title, city="Zaragoza", source=MUNICIPAL)

    def test_only_exact_ids_and_validated_replacement(self):
        other = dict(self.old, id="f" * 14)
        inputs = [self.old, other, self.muel]
        self.assertEqual(static.public_race_list(inputs, DAY), [other, self.muel])
        self.assertEqual(len(inputs), 3)  # la fotografía de entrada no se altera
        for wrong in (None, dict(self.muel, tickets_url=""), dict(self.muel, source=MUNICIPAL),
                      dict(self.muel, start="2027-01-11")):
            data = [self.old] + ([wrong] if wrong else [])
            self.assertEqual(static.public_race_list(data, DAY), data)
        self.assertEqual(static.public_race_list(inputs, DAY, {self.muel["id"]: "cancelado"}), inputs)
        self.assertEqual(static.public_race_list(inputs, "2027-01-11"), inputs)

    def test_publication_redirects_survive_replay_and_missing_history(self):
        fraga = race(3, "dfccbd654b8874", "XVI 5K 10K Fraga Memorial Joaquín Calucho",
                     date="2027-03-21", city="Fraga", code="22")
        old_fraga = dict(fraga, id="49b007138e9013", city="Zaragoza", province_code="50",
                         source=MUNICIPAL, tickets_url="")
        human = race(4, "15c53a758eb7f2", "III Carrera Global Humanitaria",
                     date="2027-01-17", city="Zaragoza")
        human_old = "iii-carrera-global-humanitaria-4k-8k-por-los-derechos-de-la-31898c23aa8949.html"
        with tempfile.TemporaryDirectory() as tmp, _Day(DAY):
            state = Path(tmp, "fichas.json")
            state.write_text(json.dumps({static.event_file(self.old): dict(static.ficha_meta(self.old), g="2026-11-01")}))
            for _ in range(2):
                inputs = [self.old, self.muel, old_fraga, fraga, human]
                events = static.public_race_list(inputs, DAY)
                self.assertEqual(events, [self.muel, fraga, human])
                publish.write_pages(tmp, events, fichas_path=str(state))
                urls = dict(sitemap_locs(tmp))
                for old, event in ((static.event_file(self.old), self.muel), (static.event_file(old_fraga), fraga),
                                   (human_old, human)):
                    url = static.event_file(event)
                    moved = read(tmp, "e", old)
                    self.assertIn('content="0; url=%s"' % url, moved)
                    self.assertIn('rel="canonical" href="%s/e/%s"' % (SITE, url), moved)
                    self.assertIn('content="noindex,follow"', moved)
                    self.assertNotIn("Ya no está en la agenda", moved)
                    self.assertIn(event["tickets_url"], read(tmp, "e", url))
                    self.assertIn(SITE + "/e/" + url, urls)
                    self.assertNotIn(SITE + "/e/" + old, urls)
            # Si desaparece la ficha del organizador se vuelve a publicar la municipal.
            publish.write_pages(tmp, static.public_race_list([self.old], DAY), fichas_path=str(state))
            self.assertNotIn('http-equiv="refresh"', read(tmp, "e", static.event_file(self.old)))
