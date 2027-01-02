"""Regression tests for the December SEO recovery changes."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from planes import classify, publish, static, temporada, util, src_barcelona
from planes.src_ticketmaster import _convert
from test_seo import _Day, build, read, rich, sitemap_locs, SITE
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

    def test_vitoria_roundup_is_not_a_second_parade(self):
        def event(i, title, time, **kwargs):
            return util.event("Agenda", i, title, "2027-01-05", province_code="01",
                              city="Vitoria-Gasteiz", category="navidad", time=time,
                              venue="Plaza de Bilbao", url="https://agenda.example/" + str(i), **kwargs)
        roundup = dict(event(1, "Programa Cabalgata Reyes Magos 2026-2027 en Vitoria-Gasteiz", "11:00"),
                       id="866b9eef235104")
        arrival = event(2, "Llegada y saludo de los Reyes Magos de Oriente", "11:00")
        parade = dict(event(3, "Cabalgata de Reyes Magos", "19:00"), id="7b436c3362cda3")
        district = event(4, "Cabalgata de Reyes de otro barrio", "17:00")
        padding = [event(i, "Cabalgata del distrito %d" % i, "18:00") for i in range(10, 22)]
        events = [roundup, arrival, parade, district] + padding
        selected = temporada.items("cabalgatas", events, "2026-12-31")
        self.assertNotIn(roundup, selected)
        self.assertIn(parade, selected)
        self.assertIn(district, selected)
        with _Day("2026-12-31"), tempfile.TemporaryDirectory() as tmp:
            build(tmp, events)
            page = read(tmp, "cabalgatas-reyes.html")
            self.assertNotIn(static.event_file(roundup), page)
            self.assertNotIn("11:00", page)
            self.assertIn("19:00", page)
            self.assertIn(static.event_file(parade), page)
            self.assertIn(static.event_file(district), page)
            for e in (roundup, arrival):
                self.assertIn(static.event_file(e), read(tmp, "c/vitoria-gasteiz-navidad.html"))
                self.assertTrue(Path(tmp, "e", static.event_file(e)).is_file())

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


    def test_new_year_hub_names_both_calendar_years(self):
        for day in ("2026-12-29", "2027-01-01"):
            events = [util.event("Agenda", i, "Concierto de Año Nuevo %d" % i, "2027-01-01",
                                 city="Madrid", province_code="28", category="musica",
                                 venue="Sala %d" % i, time="17:00", url="https://agenda.example/%d" % i)
                      for i in range(12)]
            with _Day(day), tempfile.TemporaryDirectory() as tmp:
                pages = build(tmp, events)
                self.assertIn("nochevieja.html", pages)
                page = read(tmp, "nochevieja.html")
                correct = "Nochevieja 2026 y Año Nuevo 2027"
                self.assertIn("<title>" + correct + ": qué hacer por ciudad", page)
                self.assertIn(correct + ": día y hora", page)
                self.assertIn(correct + " en", page)
                self.assertNotIn("Año Nuevo 2026", page)
                self.assertEqual(seo_check.check(tmp, SITE)[0], [])


class TestBarcelonaSource(unittest.TestCase):
    def test_musical_theme_does_not_change_exhibition_format(self):
        for title in ('Exposició "Andy Warhol. Pop Icons"',
                      'Exposició "30 anys de música normal Gràcia Territori Sonor 1996-2026"',
                      'Exposición sobre el jazz'):
            self.assertEqual(src_barcelona._category(["Música"], title), "expos")
        self.assertEqual(src_barcelona._category(["Música"], "Concert de jazz"), "musica")
        self.assertEqual(src_barcelona._category(["Exposicions"], "Exposició de fotografia"), "expos")

    def test_both_barcelona_import_paths_use_corrected_category(self):
        title = 'Exposició "Andy Warhol. Pop Icons"'
        full = dict(status="published", start_date="2027-01-01", end_date="2027-01-21",
                    register_id="123", name=title, secondary_filters_data=[{"name":"Música"}])
        fallback = dict(start_date="2027-01-01", end_date="2027-01-21",
                        register_id="123", name=title, secondary_filters_name="Música")
        with _Day("2026-12-29"), patch.object(src_barcelona, "http_json", return_value=[full]):
            self.assertEqual(src_barcelona.fetch(lambda _: None)[0]["category"], "expos")
        with patch.object(src_barcelona, "http_json", return_value={"result":{"records":[fallback], "total":1}}):
            self.assertEqual(src_barcelona._fetch_datastore(lambda _: None, "2026-12-29")[0]["category"], "expos")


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


class TestArchiveNavigation(unittest.TestCase):
    def test_legacy_concert_points_to_relevant_indexable_hub(self):
        old = util.event("Agenda", "old", "Concierto Estrella Morente", "2026-12-16",
                         province_code="28", city="Madrid", category="infantil")
        m = static.ficha_meta(old)
        concerts = [util.event("Agenda", str(i), "Concierto futuro %d" % i, "2026-12-29",
                               province_code="28", city="Madrid", category="musica") for i in range(6)]
        workshop = util.event("Agenda", "workshop", "Taller infantil", "2026-12-28",
                              province_code="28", city="Madrid", category="infantil")
        page = static.gone_page(static.event_file(old), m, "2026-12-28", [workshop] + concerts,
                                "madrid", hub_paths={"p/madrid-musica.html", "p/madrid.html", "t/musica.html"})
        self.assertIn('href="../p/madrid-musica.html"', page)
        self.assertIn('href="../t/musica.html"', page)
        self.assertIn("Concierto futuro", page)
        self.assertNotIn("Taller infantil", page)
        self.assertNotIn('href="../t/infantil.html"', page)
        self.assertIn("noindex,follow", page)
        self.assertEqual(m["k"], "infantil")  # no se reescribe el archivo histórico

    def test_explicit_child_concert_preserves_category_and_no_missing_hub(self):
        event = util.event("Agenda", "child", "Concierto para niños", "2026-12-16",
                           province_code="28", city="Madrid", category="infantil")
        page = static.gone_page(static.event_file(event), static.ficha_meta(event), "2026-12-28",
                                [], "madrid", hub_paths={"t/infantil.html"})
        self.assertIn('href="../t/infantil.html"', page)
        self.assertNotIn('href="../p/madrid.html"', page)
        self.assertNotIn('href="../p/madrid-musica.html"', page)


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
