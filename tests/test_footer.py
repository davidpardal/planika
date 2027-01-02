"""El pie compacto de la portada se conserva en todas las plantillas públicas."""
import json
import re
import tempfile
import unittest
from datetime import date
from pathlib import Path
from urllib.parse import urljoin

from planes import boletin, footer, publish, static, util
from test_seo import _Day, build, rich

SITE = Path(__file__).resolve().parents[1] / "site"


def visible_footer(page):
    # La agenda de mañana vive en una plantilla inerte hasta las 7 h.
    today = page.split('<template id="next-day"')[0]
    return re.search(r'<footer\b.*?</footer>', today, re.S).group()


class TestFooter(unittest.TestCase):
    def test_interior_pages_match_home(self):
        titles = re.findall(r"<summary>(.*?)</summary>", visible_footer((SITE / "index.html").read_text(encoding="utf-8")))
        self.assertEqual(len(titles), 5)
        with _Day("2027-01-02"), tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            events = [rich(i, free=True) for i in range(25)]
            build(tmp, events)
            boletin.write(tmp, events, date(2027, 1, 2), config={})
            for path in root.rglob("*.html"):
                rel = path.relative_to(root).as_posix()
                if rel in ("index.html", "boletin/email.html"):
                    continue
                page = path.read_text(encoding="utf-8")
                if "<body" not in page or 'http-equiv="refresh"' in page:
                    continue
                with self.subTest(path=rel):
                    foot = visible_footer(page)
                    self.assertIn("</main>", page.split("<footer")[0])
                    self.assertEqual(foot.count("<details>"), 5)
                    self.assertEqual(re.findall(r"<summary>(.*?)</summary>", foot), titles)
                    self.assertIn('data-privacy-settings', foot)
                    self.assertIn('data-planika-copyright', foot)
                    links = [urljoin("/" + rel, href) for href in re.findall(r'href="([^"]+)"', foot)]
                    self.assertEqual(len(links), len(set(links)))
                    self.assertIn("/promociona-tu-evento.html#publicar", links)
                    self.assertIn("/privacidad.html#cookies", links)
                    for link in links:
                        if link.startswith("/") and not link.startswith("/#") and link != "/":
                            self.assertTrue((root / link.split("#")[0][1:]).is_file(), link)
            page = (root / "planes-hoy.html").read_text(encoding="utf-8")
            self.assertIn("foot-groups", visible_footer(page.split('<template id="next-day"')[1]))
            page = (root / "e" / static.event_file(events[0])).read_text(encoding="utf-8")
            self.assertLess(page.index('class="evnav"'), page.index("<footer"))
            for link in ("../p/bizkaia.html", "../c/bilbao.html", "../t/musica.html", "../p/bizkaia-musica.html"):
                self.assertIn('href="%s"' % link, visible_footer(page))
            for path in ("feeds/boletin.xml", "boletin/email.html"):
                content = (root / path).read_text(encoding="utf-8")
                self.assertNotIn("foot-groups", content)
                self.assertIn("utm_source=boletin", content)

    def test_directories_match_home_even_without_javascript(self):
        with _Day("2027-01-02"), tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            home = root / "index.html"
            home.write_bytes((SITE / "index.html").read_bytes())
            events = [rich(i) for i in range(20)]
            events.append(dict(rich(21), subtype=util.PERMANENT_SUBTYPE, source="Organizadores"))
            publish.prerender_index(tmp, events)
            dirs = json.loads((root / "data/directorios.json").read_text(encoding="utf-8"))
            self.assertIn(["c/bilbao.html", "Bilbao"], dirs["agendaCiudades"])
            self.assertIn("t/experiencias-todo-el-ano.html", [r[0] for r in dirs["tiposPlan"]])
            for key, rows in dirs.items():
                nav = home.read_text(encoding="utf-8").split('<nav id="%s"' % key)[1].split("</nav>")[0]
                self.assertEqual(re.findall(r'href="([^"]+)"', nav), [r[0] for r in rows])
                self.assertIn('href="../#%s"' % key, footer.render("../"))

    def test_expired_event_keeps_only_available_local_links(self):
        old = dict(t="Concierto", k="musica", c="Bilbao", pc="48", p="Bizkaia", s="2026-10-10", e="2026-10-10")
        page = static.gone_page("concierto.html", old, "2027-01-02", prov_slug="bizkaia", city=("Bilbao", "bilbao"),
                                hub_paths={"p/bizkaia.html", "t/musica.html"})
        foot = visible_footer(page)
        self.assertIn('href="../p/bizkaia.html"', foot)
        self.assertIn('href="../t/musica.html"', foot)
        self.assertNotIn('href="../c/bilbao.html"', foot)
        self.assertIn('href="../#agendaCiudades"', foot)
