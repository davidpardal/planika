"""Regresiones del auditor, incluidas las páginas que no deben contaminar las métricas."""
import tempfile
import unittest
from pathlib import Path

from tools import seo_check

BASE = "https://planikaapp.com"
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"


class TestAudit(unittest.TestCase):
    def test_calendar_and_timestamp(self):
        for value in ("2024-02-29", "2026-12-18T12:15:00Z", "2026-12-18T12:15:00.123+01:00"):
            self.assertTrue(seo_check.valid_lastmod(value), value)
        for value in ("", "2026-02-29", "2026-02-30", "2026-02-22x", "20261218", "2026-W13-4",
                      "2026-01-02T30:00:00Z", "2026-01-02T20:00:00+05:61", "2026-01-02T20:00"):
            self.assertFalse(seo_check.valid_lastmod(value), value)

    def test_bad_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            root.joinpath("sitemap.xml").write_text(
                f'<sitemapindex xmlns="{NS}"><sitemap><loc/><lastmod>2026-02-30</lastmod></sitemap>'
                f'<sitemap><loc>{BASE}/../escape.xml</loc></sitemap></sitemapindex>')
            errors, _ = seo_check.check(tmp)
            self.assertTrue(any("lastmod" in e for e in errors))
            self.assertTrue(any("sitemap vacío" in e for e in errors))
            self.assertFalse(any("no se puede leer" in e for e in errors))

    def test_metadata_and_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            root.joinpath("robots.txt").write_text(f"Sitemap: {BASE}/sitemap.xml\n")
            paths = ["", "a.html", "b.html", "c.html"]
            root.joinpath("sitemap.xml").write_text(
                f'<urlset xmlns="{NS}">' + "".join(
                    f"<url><loc>{BASE}/{p}</loc><lastmod>2026-02-28</lastmod></url>" for p in paths) + "</urlset>")
            root.joinpath("index.html").write_text(
                f'<link rel="canonical" href="{BASE}/"><title>    </title>'
                "<META content='A &amp; B' name='DESCRIPTION'>" +
                "".join(f'<a href="/{p}">ver</a>' for p in paths[1:]))
            for path, desc in (("a.html", " A   &amp; B "), ("b.html", "x" * 161), ("c.html", " ")):
                root.joinpath(path).write_text(
                    f'<link href="{BASE}/{path}" rel="canonical"><title>Festival</title>'
                    f'<meta name="description" content="{desc}">'
                    '<script type="application/ld+json">{"@graph":[{"@type":["MusicEvent","Event"],'
                    '"name":"Banda", "startDate":"2026-12-18"}]}</script>')
            root.joinpath("private.html").write_text('<meta name="robots" content="noindex">')
            errors, stats = seo_check.check(tmp)
            self.assertEqual(len(errors), 1)
            self.assertIn("index.html", errors[0])
            self.assertEqual(stats["missing_titles"], 1)
            self.assertEqual(stats["duplicate_title_groups"], 1)
            self.assertEqual(stats["titles_outside_30_70_chars"], 3)
            self.assertEqual(stats["missing_descriptions"], 1)
            self.assertEqual(stats["duplicate_description_groups"], 1)
            self.assertEqual(stats["short_meta_description_pages"], 2)
            self.assertEqual(stats["long_meta_description_pages"], 1)
            self.assertEqual(stats["events_checked"], 3)
            self.assertEqual(stats["event_missing_location"], 3)
            self.assertEqual(stats["noindex_pages"], 1)
