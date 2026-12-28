"""Regresiones de conciertos archivados, boletines ya enviados y guías locales de temporada."""
import os
import re
import tempfile
import unittest
from pathlib import Path

from planes import boletin, publish, static, util
from test_seo import _Day, build, read, rich, sitemap_locs, SITE
from tools import seo_check


class TestArchiveSuggestions(unittest.TestCase):
    def test_home_links_only_to_published_music_hubs_with_upcoming_dates(self):
        with _Day("2026-12-27"), tempfile.TemporaryDirectory() as tmp:
            gigs = [rich(i, province_code="28", city="Madrid") for i in range(12)]
            gigs += [rich(i+20) for i in range(12)]
            gigs += [rich(i+40, city="Getxo") for i in range(6)]  # agenda musical noindex
            gigs += [dict(rich(i+60, city="Durango"), start="2027-04-15", end="2027-04-15") for i in range(12)]
            pages = build(tmp, gigs)
            index = Path(tmp, "index.html")
            index.write_text('<nav id="agendaCiudades" aria-label="Agendas por ciudad"></nav>')
            publish.prerender_index(tmp, gigs, pages=pages)
            page = index.read_text()
            self.assertIn('href="p/madrid-musica.html">Conciertos en Madrid', page)
            self.assertIn('href="c/bilbao-musica.html">Conciertos en Bilbao', page)
            self.assertNotIn("getxo-musica.html", page)
            self.assertNotIn("durango-musica.html", page)
            self.assertFalse(publish.prerender_index(tmp, gigs, pages=pages))
            publish.prerender_index(tmp, [], pages=pages)
            self.assertNotIn("-musica.html", index.read_text())

    def test_old_family_concert_links_to_music_without_reindexing(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = os.path.join(tmp, "fichas.json")
            with _Day("2026-12-15"):
                old = util.event("Agenda", "estrella", "Concierto Estrella Morente", "2026-12-16",
                                 province_code="28", city="Madrid", category="infantil")
                publish.write_pages(tmp, [old], fichas_path=state)
            with _Day("2026-12-27"):
                gigs = [dict(rich(i, province_code="28", city="Madrid"), start="2026-12-29", end="2026-12-29")
                        for i in range(12)]
                kids = dict(rich(20, province_code="28", city="Madrid", category="infantil"), title="Taller infantil")
                pages = publish.write_pages(tmp, [kids] + gigs, fichas_path=state)
                page = read(tmp, "e", static.event_file(old))
                self.assertIn("Música y conciertos", page)
                self.assertIn("Ya pasó", page)
                self.assertIn('href="../p/madrid-musica.html">Próximos conciertos en Madrid', page)
                self.assertIn("p/madrid-musica.html", pages)
                self.assertIn(static.event_file(gigs[0]), page)
                self.assertNotIn("infantil", page.lower())
                self.assertIn('content="noindex,follow"', page)
                self.assertNotIn('"@type":"Event"', page)
                self.assertNotIn(SITE + "/e/" + static.event_file(old), dict(sitemap_locs(tmp)))

    def test_children_and_moved_pages_keep_their_destination(self):
        with _Day("2026-12-27"):
            m = static.ficha_meta(rich(3, category="infantil"))
            for title in ("Concierto para niños", "Concierto infantil", "Taller de guitarra"):
                self.assertEqual(static._archive_category(dict(m, t=title)), "infantil")
            page = static.gone_page("old.html", m, "2026-12-28", moved_to="new.html")
            self.assertIn('url=new.html', page)
            self.assertNotIn("Próximos conciertos", page)

    def test_local_music_first_without_irrelevant_fillers(self):
        with _Day("2026-12-27"):
            m = static.ficha_meta(rich(1))
            town, nearby = rich(2), rich(3, city="Getxo")
            events = [rich(4, category="infantil"), rich(5, province_code="28", city="Madrid"),
                      dict(rich(6), end="2026-12-25"), nearby, town]
            args = ("old.html", m, "2026-12-28", [dict(e, end="2026-12-29") if e["end"] == "2026-12-27"
                    else e for e in events], "bizkaia", ("Bilbao", "bilbao"))
            page = static.gone_page(*args, available_hubs={"p/bizkaia-musica.html", "c/bilbao-musica.html"})
            self.assertIn('href="../c/bilbao-musica.html"', page)
            self.assertLess(page.index(static.event_file(town)), page.index(static.event_file(nearby)))
            for e in events[:3]:
                self.assertNotIn(static.event_file(e), page)
            sparse = static.gone_page(*args)
            self.assertIn('href="../t/musica.html">Próximos conciertos en España', sparse)
            self.assertNotIn("bilbao-musica.html", sparse)


class TestWeekendArchive(unittest.TestCase):
    def test_archive_survives_supply_changes_and_full_page_returns(self):
        with _Day("2026-12-27"), tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp, "boletin", "2026-12-04.html")
            archive.parent.mkdir()
            path = "c/durango-fin-de-semana.html"
            archive.write_text('<a href="%s/%s?utm_source=boletin&amp;utm_medium=email">Durango</a>' % (SITE, path))
            dates = [dict(rich(i, city="Durango"), start="2027-01-04", end="2027-01-04") for i in range(16)]
            for weekend in ([], [rich(25, city="Durango")]):
                pages = build(tmp, dates + weekend)
                page = read(tmp, path)
                self.assertIn('content="noindex,follow"', page)
                self.assertIn('rel="canonical" href="%s/%s"' % (SITE, path), page)
                self.assertNotIn(path, pages)
                self.assertNotIn(SITE + "/" + path, dict(sitemap_locs(tmp)))
                self.assertIn('href="durango.html"', page)
                self.assertIn(static.event_file((weekend or dates)[0]), page)
                self.assertEqual("Próximas fechas en Durango" in page, not weekend)
                self.assertEqual(seo_check.check(tmp, SITE)[0], [])
            normal = build(tmp, [rich(50+i, city="Durango") for i in range(16)])
            self.assertIn(path, normal)
            self.assertIn('content="index,follow', read(tmp, path))
            self.assertIn("utm_source=boletin", archive.read_text())
            self.assertEqual(seo_check.check(tmp, SITE)[0], [])

    def test_only_local_dated_newsletter_links_and_no_empty_parent(self):
        with _Day("2026-12-27"), tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp, "boletin")
            folder.mkdir()
            (folder / "2026-12-04.html").write_text(
                '<a href="https://otro.example/c/foo-fin-de-semana.html">X</a>'
                '<a href="%s/c/../foo-fin-de-semana.html">X</a>'
                '<a href="%s/p/girona-fin-de-semana.html">Girona</a>' % (SITE, SITE))
            (folder / "index.html").write_text('<a href="%s/c/bar-fin-de-semana.html">Bar</a>' % SITE)
            self.assertEqual(boletin.archived_weekends(tmp), {("p", "girona")})
            build(tmp, [rich(1)])
            page = read(tmp, "p/girona-fin-de-semana.html")
            self.assertNotIn('href="girona.html"', page)
            self.assertIn('href="../planes-este-fin-de-semana.html"', page)


class TestSeasonLocal(unittest.TestCase):
    def test_direct_routes_and_reverse_links_only_while_active(self):
        with _Day("2026-12-27"), tempfile.TemporaryDirectory() as tmp:
            events = [util.event("Agenda", i, "Cabalgata de Reyes %d" % i, "2027-01-05" if i else "2027-01-04",
                                 province_code="48", city="Bilbao" if i else "Getxo", category="navidad",
                                 time="18:00" if i else "", venue="Plaza %d" % i) for i in range(17)]
            build(tmp, events)
            page = read(tmp, "cabalgatas-reyes.html")
            self.assertIn("16 de las 17 cabalgatas de Reyes de 2027 están previstas para el martes 5 de enero", page)
            self.assertLess(page.index('href="#horario-48-bilbao"'), page.index('class="tt-day"'))
            self.assertIn('href="c/bilbao.html">Más planes en Bilbao', page)
            self.assertIn('href="p/bizkaia.html">Más planes en Bizkaia', page)
            self.assertNotIn('href="c/getxo.html"', page)
            self.assertIn("hora aún sin publicar", page)
            for path in ("c/bilbao.html", "c/bilbao-navidad.html", "p/bizkaia.html", "p/bizkaia-navidad.html"):
                self.assertIn('href="../cabalgatas-reyes.html#horario-48-bilbao"', read(tmp, path))
            self.assertNotIn('#horario-48-getxo', read(tmp, "c/bilbao.html"))
            for target in re.findall(r'href="#(horario-[^"]+|buscar-ciudad)"', page):
                self.assertEqual(page.count('id="%s"' % target), 1)
            self.assertEqual(seo_check.check(tmp, SITE)[0], [])
            build(tmp, events[:7])
            self.assertNotIn("cabalgatas-reyes.html#", read(tmp, "c/bilbao.html"))
            self.assertNotIn("cabalgatas-reyes.html#", read(tmp, "p/bizkaia.html"))

    def test_order_does_not_change_links_or_suggest_a_date_without_majority(self):
        events = [dict(rich(1), city="Vitoria-Gasteiz", province_code="01", start="2027-01-05"),
                  dict(rich(2), city="Bilbao", start="2027-01-04")]
        for subset in (events, events[:1], events[::-1]):
            self.assertIn('href="#horario-01-vitoria-gasteiz"', publish._season_nav(subset))
        self.assertEqual(publish._parade_description(events, "2026-12-27", 2027, "2 ciudades", "base"), "base")
