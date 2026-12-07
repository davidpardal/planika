"""Relevancia de la portada (planes/rank.py y site/rank.js): nota de las fichas, España primero, variedad de fuentes,
ciudades y series, sin duplicados ni caducados, lo de fuera sigue disponible y marcado, y Python y la web ordenan igual.

Las pruebas de Node (tests/js/rank.test.mjs) se lanzan desde aquí; si no hay Node, se saltan (en el PR hay Node).
"""
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from planes import publish, rank, static, util  # noqa: E402

T0 = "2026-12-12"
DESC = "Concierto de la orquesta con obras de Mozart y Beethoven en el auditorio, con entradas a la venta en taquilla."


def ev(n, **kw):
    """Plan completo (nota 10) en España; kw cambia lo que haga falta."""
    base = dict(title="Plan número %d de la agenda" % n, date=T0, time="18:00", province_code="48", city="Ciudad %d" % n,
                venue="Sala %d" % n, lat=43.26, lon=-2.93, category="musica", url="https://example.org/%d" % n,
                description=DESC, image="https://example.org/%d.jpg" % n, price="10 €")
    base.update(kw)
    source = base.pop("source", "Fuente %d" % n)
    title, day = base.pop("title"), base.pop("date")
    title_es = base.pop("title_es", None)
    e = util.event(source, "x%d" % n, title, day, **base)
    if title_es:
        e["title_es"] = title_es
    return e


def items_for(events, t0=T0):
    q = rank.qualities(events)
    return [rank.item(e, "9999-12-31" if util.is_permanent(e) else max(static.next_session(e, t0), t0), q[e["id"]]) for e in events]


class TestQuality(unittest.TestCase):
    def test_complete_spanish_plan_is_ten(self):
        self.assertEqual(rank.quality(ev(1)), 10)

    def test_missing_data_lowers_the_note(self):
        full = rank.quality(ev(1))
        self.assertEqual(rank.quality(ev(1, description="")), full - 2)
        self.assertEqual(rank.quality(ev(1, image="")), full - 1)
        self.assertEqual(rank.quality(ev(1, time="")), full - 1)
        self.assertEqual(rank.quality(ev(1, lat=None, lon=None)), full - 1)
        self.assertEqual(rank.quality(ev(1, price="")), full - 1)
        self.assertEqual(rank.quality(ev(1, venue="Lieu")), full - 1)  # lugar genérico, sin dirección

    def test_non_descriptive_titles(self):
        self.assertEqual(rank.quality(ev(1, title="Concierto")), 8)  # una palabra
        self.assertEqual(rank.quality(ev(1, title="Sala 1", venue="Sala 1")), 8)  # solo el nombre de la sala
        generic = rank.generic_titles([ev(i, title="Visita guiada", city="C%d" % i) for i in range(4)])
        self.assertIn("visita guiada", generic)
        self.assertEqual(rank.quality(ev(9, title="Visita guiada"), generic), 8)

    def test_text_language_of_foreign_plans(self):
        fr = dict(province_code="FR31", city="Toulouse", source="OpenAgenda Toulouse")
        french = "Le marché de Noël revient sur la place avec des artisans et des animations pour les enfants."
        self.assertEqual(rank.text_lang(ev(1, title="Le marché de Noël", description=french, **fr))["note"], "Texto en francés, sin traducir")
        self.assertEqual(rank.text_lang(ev(1, title="Le marché de Noël", **fr))["note"], "Título en francés, sin traducir")
        got = rank.text_lang(ev(1, title="Le marché de Noël", title_es="El mercado de Navidad", description=french, **fr))
        self.assertEqual((got["t"], got["d"], got["note"]), (False, True, "Descripción en francés, sin traducir"))
        self.assertEqual(rank.text_lang(ev(1, title="Le marché de Noël", title_es="El mercado de Navidad", **fr))["note"], "")
        self.assertEqual(rank.text_lang(ev(1, title="Durangoko Azoka", description="Azoka Durangon egingo da.")), {})  # en España, nada

    def test_untranslated_foreign_plans_are_penalised(self):
        fr = dict(province_code="FR31", city="Toulouse", source="OpenAgenda Toulouse")
        self.assertEqual(rank.quality(ev(1, title="Le marché de Noël des artisans", title_es="El mercado navideño de los artesanos", **fr)), 10)
        self.assertEqual(rank.quality(ev(1, title="Le marché de Noël des artisans", **fr)), 8)
        french = "Le marché de Noël revient sur la place avec des artisans et des animations pour les enfants."
        self.assertEqual(rank.quality(ev(1, title="Le marché de Noël des artisans", description=french, **fr)), 7)
        # Lo mismo en España no resta: catalán, euskera y gallego no son «sin traducir»
        self.assertEqual(rank.quality(ev(1, description="Les festes de Nadal tornen a la plaça amb les parades i els tallers per a la mainada.")), 10)

    def test_note_stays_between_0_and_10(self):
        e = ev(1, title="X", description="", image="", time="", venue="", lat=None, lon=None, price="", url="", province_code="FR31")
        self.assertEqual(rank.quality(e), 0)


class TestOrder(unittest.TestCase):
    def test_spain_first_but_foreign_kept(self):
        fr = [ev(i, province_code="FR33", city="Burdeos", source="OpenAgenda Burdeos", title="Concert numéro %d" % i, time="08:00",
                 title_es="Concierto número %d" % i) for i in range(10)]
        es = [ev(100 + i, description="", image="", time="") for i in range(10)]  # peores fichas, pero de aquí
        out = rank.order(items_for(fr + es), {"country": "ES", "national": True})
        self.assertEqual(len(out), 20)
        self.assertEqual({it["cc"] for it in out[:10]}, {"ES"})
        self.assertEqual({it["cc"] for it in out[10:]}, {"FR"})

    def test_one_source_or_city_does_not_monopolise(self):
        big = [ev(i, source="Open Data Euskadi", city="Durango", title="Durangoko Azoka 2026: acto %d" % i) for i in range(40)]
        provs = ["01", "08", "28", "41", "46", "50", "15", "33", "30", "07"]
        rest = [ev(100 + i, image="", province_code=provs[i % 10], category=["musica", "teatro", "infantil"][i % 3]) for i in range(30)]
        top = rank.order(items_for(big + rest), {"country": "ES", "national": True})[:12]
        self.assertLessEqual(sum(1 for it in top if it["src"] == "Open Data Euskadi"), 1)  # serie: de una en una
        others = [ev(200 + i, source="Ajuntament de Barcelona", city="Barcelona", province_code="08") for i in range(40)]
        top = rank.order(items_for(others + rest), {"country": "ES", "national": True})[:12]
        self.assertLessEqual(sum(1 for it in top if it["src"] == "Ajuntament de Barcelona"), 2)  # ciudad: 2 por tramo
        self.assertLessEqual(max(sum(1 for it in top if it["prov"] == p) for p in {it["prov"] for it in top}), 3)

    def test_duplicates_are_not_together(self):
        dup = [ev(i, title="Mercado de Navidad de Vitoria", city="Vitoria-Gasteiz", source="Fuente %d" % i) for i in range(3)]
        top = rank.order(items_for(dup + [ev(100 + i, image="") for i in range(15)]), {"country": "ES", "national": True})[:12]
        self.assertEqual(sum(1 for it in top if it["dup"].startswith("mercado de navidad de vitoria")), 1)

    def test_days_stay_in_order_and_today_first(self):
        tomorrow = (date.fromisoformat(T0) + timedelta(days=1)).isoformat()
        out = rank.order(items_for([ev(1, date=tomorrow), ev(2, description=""), ev(3, date=tomorrow), ev(4, image="")]),
                         {"country": "ES", "national": True})
        self.assertEqual([it["day"] for it in out], [T0, T0, tomorrow, tomorrow])

    def test_no_country_context_lets_foreign_compete(self):
        fr = ev(1, province_code="FR31", city="Toulouse", title="Les Voyages de l'Aéroflorale", title_es="Los viajes de la Aéroflorale")
        es = ev(2, description="", image="")
        self.assertEqual(rank.order(items_for([es, fr]), {"country": "", "national": False})[0]["id"], fr["id"])

    def test_pick(self):
        tomorrow = (date.fromisoformat(T0) + timedelta(days=1)).isoformat()
        evs = ([ev(i, source="Ajuntament de Barcelona", city="Barcelona", province_code="08") for i in range(12)]
               + [ev(100 + i, date=tomorrow) for i in range(8)]
               + [ev(200, description="", image="", time=""),  # nota 6: entra; con 4 no
                  ev(201, description="", image="", time="", price="", lat=None, lon=None),
                  ev(202, province_code="FR31", city="Toulouse", title_es="Plan de fuera")])
        ctx = {"country": "ES", "national": True, "today": T0, "tomorrow": tomorrow}
        picks = rank.pick(items_for(evs), ctx, 10)
        ids = {p["id"] for p in picks}
        self.assertEqual(len(picks), 10)
        self.assertNotIn(evs[-2]["id"], ids)  # ficha incompleta
        self.assertNotIn(evs[-1]["id"], ids)  # de fuera en la portada general
        self.assertLessEqual(sum(1 for p in picks if p["src"] == "Ajuntament de Barcelona"), 2)
        self.assertLessEqual(sum(1 for p in picks if p["day"] == T0), 3)
        self.assertEqual(picks[0]["day"], T0)


class TestPipeline(unittest.TestCase):
    def test_core_rows_carry_the_note(self):
        tmp = tempfile.mkdtemp()
        try:
            evs = [ev(1), ev(2, description="", image="")]
            payload = {"updated_at": "2026-12-12T08:00", "from": T0, "to": T0, "days": 1, "provinces": [], "sources": [],
                       "events": static.default_order(evs, T0)}
            static.write_data(tmp, payload)
            with open(os.path.join(tmp, "core.js"), encoding="utf-8") as fh:
                core = json.loads(re.search(r"window\.PLANES_CORE=(.*);\s*$", fh.read(), re.M).group(1))
            notes = {r[0]: (r[19] if len(r) > 19 else 0) for r in core["events"]}
            self.assertEqual(notes, {evs[0]["id"]: 10, evs[1]["id"]: 7})
        finally:
            shutil.rmtree(tmp)

    def test_home_order_and_prerendered_cards(self):
        """La portada estática (lo que ven Google y el móvil antes de cargar): España primero, sin caducados,
        lo de fuera con su país y su título original, y un único H1."""
        yesterday = (date.fromisoformat(T0) - timedelta(days=1)).isoformat()
        fr = [ev(i, province_code="FR33", city="Burdeos", source="OpenAgenda Burdeos", time="07:00",
                 title="Marché de Noël numéro %d" % i, title_es="Mercado de Navidad número %d" % i) for i in range(12)]
        es = [ev(100 + i, time="20:00", image="") for i in range(12)]
        old = ev(300, date=yesterday, title="Plan que ya pasó ayer")
        museo = ev(400, title="Museo de Bellas Artes", subtype=util.PERMANENT_SUBTYPE)  # visita permanente: cuenta en el número
        untranslated = ev(500, province_code="FR31", city="Toulouse", source="OpenAgenda Toulouse", title="Concert de jazz au Capitole",
                          description="Le concert de jazz revient avec des musiciens et une soirée pour les amateurs.")
        events = static.default_order(fr + es + [old, museo, untranslated], T0)
        home = rank.home_order(events, rank.qualities(events), T0)
        tmp = tempfile.mkdtemp()
        try:
            shutil.copy(os.path.join(ROOT, "site", "index.html"), tmp)
            for e in home:
                e.setdefault("province", util.PROV_BY_CODE.get(e["province_code"], {}).get("name", ""))
                e.setdefault("ccaa", util.PROV_BY_CODE.get(e["province_code"], {}).get("ccaa", ""))
            publish.prerender_index(tmp, home, t0=T0, n=24)
            with open(os.path.join(tmp, "index.html"), encoding="utf-8") as fh:
                page = fh.read()
            cards = re.search(r'<section id="list" class="list" aria-live="polite">(.*?)</section>', page, re.S).group(1)
            titles = re.findall(r"<h3[^>]*><a [^>]*>(.*?)</a></h3>", cards)
            self.assertEqual(len(titles), 24)
            self.assertTrue(all(t.startswith("Plan número") for t in titles[:12]), titles[:12])
            self.assertTrue(all(t.startswith(("Mercado de Navidad", "Concert de jazz")) for t in titles[12:]), titles[12:])
            self.assertIn('<h3 lang="fr"><a', cards)  # sin traducir: con su idioma
            self.assertIn("🗣 Texto en francés, sin traducir", cards)
            self.assertNotIn("Plan que ya pasó ayer", cards)
            self.assertIn("Burdeos · Gironda · Francia", cards)
            self.assertIn('Título original: <span lang="fr">Marché de Noël numéro', cards)
            self.assertEqual(page.count("<h1"), 1)
            # El número es el de la app al cargar: lo que sigue en pie, visitas permanentes incluidas (12 + 12 + 1 + 1)
            self.assertIn('<h2 class="count" id="count" aria-live="polite">26 planes</h2>', page)
        finally:
            shutil.rmtree(tmp)


@unittest.skipUnless(shutil.which("node"), "sin Node")
class TestSameOrderInTheBrowser(unittest.TestCase):
    def test_node_unit_tests(self):
        r = subprocess.run(["node", "--test", os.path.join(ROOT, "tests", "js", "rank.test.mjs")], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])

    def test_python_and_rank_js_agree(self):
        rnd = random.Random(7)
        days = [T0, "2026-12-13", "2026-12-14", "9999-12-31"]
        items = []
        for i in range(400):
            src = rnd.choice(["A", "B", "C", "Ajuntament", "OpenAgenda"])
            city = rnd.choice(["bilbao", "durango", "barcelona", "toulouse", "vitoria-gasteiz"])
            items.append({"id": "i%03d" % i, "day": rnd.choice(days), "q": rnd.randint(0, 10), "cc": "FR" if city == "toulouse" else "ES",
                          "src": src, "city": city, "prov": "FR31" if city == "toulouse" else rnd.choice(["48", "08", "01"]),
                          "cat": rnd.choice(["musica", "teatro", "infantil"]), "ser": rnd.choice(["", "", "", "durangoko azoka 2026"]),
                          "dup": "t%d|%s" % (rnd.randint(0, 60), city), "one": rnd.randint(0, 1), "span": rnd.choice([0, 3, 40]),
                          "time": rnd.choice(["99", "10:00", "18:30", "21:00"]), "ft": 0})
        ctxs = [{"country": "ES", "national": True, "today": T0, "tomorrow": "2026-12-13"},
                {"country": "", "national": False, "today": T0, "tomorrow": "2026-12-13"},
                {"country": "ES", "national": False, "today": "2026-12-13", "tomorrow": "2026-12-14"}]
        js = ("const R = require(%s); const d = JSON.parse(require('fs').readFileSync(0, 'utf8'));"
              "console.log(JSON.stringify(d.ctxs.map(c => [R.order(d.items, c).map(x => x.id), R.pick(d.items, c, 10).map(x => x.id)])));"
              % json.dumps(os.path.join(ROOT, "site", "rank.js")))
        r = subprocess.run(["node", "-e", js], input=json.dumps({"items": items, "ctxs": ctxs}), capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        got = json.loads(r.stdout)
        for ctx, (order_js, pick_js) in zip(ctxs, got):
            self.assertEqual([it["id"] for it in rank.order(items, ctx)], order_js, ctx)
            self.assertEqual([it["id"] for it in rank.pick(items, ctx, 10)], pick_js, ctx)


if __name__ == "__main__":
    unittest.main()
