import tempfile
import unittest
from pathlib import Path
from tools.seo_check import check

class SeoAuditRegression(unittest.TestCase):
    def test_metadata_and_calendar_dates(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            root.joinpath("robots.txt").write_text("Sitemap: https://planikaapp.com/sitemap.xml\n", encoding="utf-8")
            root.joinpath("sitemap.xml").write_text(
                '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
                '<url><loc>https://planikaapp.com/</loc><lastmod>2026-02-30</lastmod></url>'
                '<url><loc>https://planikaapp.com/a.html</loc><lastmod>2026-02-28</lastmod></url></urlset>', encoding="utf-8")
            root.joinpath("index.html").write_text(
                '<link rel="canonical" href="https://planikaapp.com/"><meta name="description" content="Same"><a href="/a.html">A</a>', encoding="utf-8")
            root.joinpath("a.html").write_text(
                '<title>A</title><link rel="canonical" href="https://planikaapp.com/a.html"><meta name="description" content="Same">', encoding="utf-8")
            errors, stats = check(tmp)
            self.assertEqual(stats["missing_titles"], 1)
            self.assertEqual(stats["missing_descriptions"], 0)
            self.assertEqual(stats["duplicate_description_groups"], 1)
            self.assertTrue(any("lastmod" in e for e in errors))
            self.assertTrue(any("sin título" in e for e in errors))

if __name__ == "__main__":
    unittest.main()
