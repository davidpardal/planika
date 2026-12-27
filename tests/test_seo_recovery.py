"""Regression tests for the December SEO recovery changes."""
import os
import tempfile
import unittest
from pathlib import Path

from planes import classify, publish, static, temporada, util
from planes.src_ticketmaster import _convert
from test_seo import _Day, read, rich, sitemap_locs, SITE
from tools import seo_check


class TestSeasonRecovery(unittest.TestCase):
    def parade(self, n, title, **kwargs):
        data = dict(province_code="28", city="Madrid", category="navidad", time="17:30",
                    description="Recorrido. Salida: Calle Corregidor Diego de Valderrábano (frente a la Escuela Municipal de Música del Distrito).",
                    url="https://agenda.example/" + str(n), free=True)
        data.update(kwargs)
        return util.event("Ayuntamiento de Madrid", n, title, "2027-01-04", **data)

    def test_same_departure_and_date_only_one(self):
        a = self.parade(1, "Cabalgata de SS. MM. Los Reyes Magos de Oriente 2027")
        b = self.parade(2, "Cabalgata de SS. MM. los Reyes Magos")
        result = temporada.items("cabalgatas", [a, b], "2026-12-26")
        self.assertEqual(len(result), 1)
        self.assertEqual(len(temporada.parade_duplicates([a, b])), 1)
        with _Day("2026-12-26"), tempfile.TemporaryDirectory() as tmp:
            pages = static.write_event_pages(tmp, [a, b], {})
            self.assertEqual(sum(p[1] for p in pages), 1)
            self.assertEqual(len(list(Path(tmp, "e").glob("*.html"))), 2)

    def test_distinct_routes_and_districts_remain(self):
        a = self.parade(1, "Cabalgata de Reyes en Usera")
        b = self.parade(2, "Cabalgata de Reyes en Chamartín")
        self.assertEqual(temporada.parade_duplicates([a, b]), {})
        c = self.parade(3, a["title"], description="Recorrido. Salida: Plaza de España y las calles del centro histórico.")
        self.assertEqual(temporada.parade_duplicates([a, c]), {})
        self.assertEqual(temporada.parade_duplicates([a, dict(a, id="unique", time="18:00")]), {})

    def test_time_from_description_never_guessed(self):
        e = self.parade(1, "Cabalgata Reyes", time="", description="Salida: 17:30. Recorrido por el centro.")
        self.assertEqual(temporada.published_time(e), "17:30")
        self.assertIn("17:30", publish._timetable([e], "2026-12-26"))
        self.assertIn("17:30", publish._by_city([e], "2026-12-26", "¿Cuándo es en %s?"))
        for desc in ("Recepción a las 11:00", "Salida: 17:30, llegada 19:00", "Salida: 17:30 por confirmar",
                     "No consta el horario"):
            self.assertEqual(temporada.published_time(dict(e, description=desc)), "", desc)

    def test_family_audience_does_not_replace_music(self):
        self.assertEqual(classify.classify(["Concierto"], "Estrella Morente", audience="Familiar"), "musica")
        self.assertEqual(classify.classify([], "Concierto de jazz", audience="Familias"), "musica")
        self.assertEqual(classify.classify(["Concierto"], "Concierto para niños", audience="Familias"), "infantil")
        self.assertEqual(classify.classify(["Concierto"], "x", audience="Niños, Familias"), "infantil")


class TestHistoryRecovery(unittest.TestCase):
    def build(self, tmp, events, day, cancelled=None):
        with _Day(day):
            publish.write_feeds(os.path.join(tmp, "feeds"), events)
            pages = publish.write_pages(tmp, events, [], day, state_path=os.path.join(tmp, "state.json"),
                                        fichas_path=os.path.join(tmp, "fichas.json"), cancelled=cancelled)
            provs = {e["province_code"] for e in events}
            links = "".join('<a href="p/%s.html">Provincia</a>' % publish.slug(n)
                            for c, n, _ in util.PROVINCIAS if c in provs)
            links += '<a href="planes-hoy.html">Hoy</a><a href="planes-este-fin-de-semana.html">Finde</a><a href="planes-gratis.html">Gratis</a>'
            has = {e["category"] for e in events}
            links += "".join('<a href="t/%s.html">Tipo</a>' % k for k, _, _ in classify.CATEGORIES
                             if k not in classify.ORGANIZER_ONLY or k in has)
            Path(tmp, "index.html").write_text('<html><head><title>Planika</title><link rel="canonical" href="%s/"></head><body>%s</body></html>' % (SITE, links))
            for fn in ("styles.css", "icon.svg"):
                Path(tmp, fn).touch()
            return pages

    def test_only_rich_previous_season_event_linked_and_indexable(self):
        event = util.event("Agenda", "luces", "Encendido de luces de Navidad en Bilbao", "2026-12-01",
                           province_code="48", city="Bilbao", category="navidad", venue="Plaza Nueva",
                           description="Encendido del alumbrado navideño con un recorrido por la plaza y las calles del casco histórico, acompañamiento musical y actividades públicas. Fuente municipal.",
                           url="https://agenda.example/luces", time="18:00")
        plain = dict(rich(1), start="2026-12-01", end="2026-12-01")
        next_events = [dict(rich(i+10), start="2026-12-20", end="2026-12-20") for i in range(5)]
        with tempfile.TemporaryDirectory() as tmp:
            self.build(tmp, [event, plain] + next_events, "2026-11-30")
            pages = self.build(tmp, next_events, "2026-12-02")
            fn = static.event_file(event)
            old = read(tmp, "e", fn)
            self.assertIn('content="index,follow,max-image-preview:large"', old)
            self.assertIn("Información de la edición pasada", old)
            self.assertIn("Fuente municipal", old)
            self.assertNotIn('"@type":"Event"', old)
            self.assertNotIn('calendar.google.com', old)
            self.assertIn("e/" + fn, pages)
            self.assertIn(SITE + "/e/" + fn, [loc for loc, _ in sitemap_locs(tmp)])
            self.assertIn(fn, read(tmp, "p", "bizkaia.html"))
            self.assertIn("noindex,follow", read(tmp, "e", static.event_file(plain)))
            self.assertEqual(seo_check.check(tmp, SITE)[0], [])
            self.build(tmp, next_events, "2026-12-03", cancelled={event["id"]: "cancelado"})
            self.assertIn("noindex,follow", read(tmp, "e", fn))
            self.assertNotIn(SITE + "/e/" + fn, [loc for loc, _ in sitemap_locs(tmp)])

    def test_no_archive_for_thin_or_unindexed_event(self):
        e = util.event("Agenda", "thin", "Cabalgata de Reyes", "2027-01-05",
                       province_code="48", city="Bilbao", category="navidad")
        self.assertNotIn("a", static.ficha_meta(e, indexable=True))
        self.assertNotIn("a", static.ficha_meta(dict(e, description="x"*150, venue="Plaza",
                         url="https://agenda.example/1"), indexable=False))


class TestTicketmasterMetadata(unittest.TestCase):
    def test_source_data_and_schema(self):
        e = _convert({"id": "test1", "name": "Concierto", "dates": {"start":{"localDate":"2027-01-05","localTime":"18:00:00"}},
                      "classifications": [{"segment":{"name":"Music"}}], "promoter":{"name":"Promotora real"},
                      "_embedded":{"venues":[{"name":"Sala","city":{"name":"Bilbao"},"state":{"name":"Bizkaia"}}],
                                   "attractions":[{"name":"Artista A","classifications":[{"type":{"name":"Individual"}}]},
                                                  {"name":"Artista B"}]},
                      "url":"https://tickets.example/1"})
        ld = static.event_jsonld(e, SITE + "/e/x.html", "2026-12-26")
        self.assertEqual(ld["organizer"]["name"], "Promotora real")
        self.assertEqual(ld["performer"], [{"@type":"Person", "name":"Artista A"}])
        self.assertIn("Artista B", static.event_page(e))
        self.assertNotIn("offers", ld)  # entradas sin precio: offers solo con precio real (plan SEO 27/12)


if __name__ == "__main__":
    unittest.main()
