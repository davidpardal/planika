"""Calidad de los datos: duplicados (unir los mismos, no unir los distintos), cancelados y aplazados, planes pasados,
precios desconocidos o contradictorios, datos incompletos, enlaces de entradas rotos y transparencia de la ficha."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import fetch_events as fe  # noqa: E402
from planes import quality, static, util  # noqa: E402
from planes.util import iso, today  # noqa: E402

D = iso(today() + timedelta(days=3))


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def ev(source, title, start=D, end=None, **kw):
    kw.setdefault("province_code", "48")
    kw.setdefault("city", "Bilbao")
    return util.event(source, kw.pop("sid", title + source + start), title, start, end=end, **kw)


class DedupeTest(unittest.TestCase):
    def test_same_event_two_sources_kept_once_with_both_links(self):
        a = ev("Agenda A", "Concierto de Kalakan", venue="Bizkaia Aretoa", time="19:00", url="https://a.example/kalakan")
        b = ev("Agenda B", "Concierto de Kalakan", venue="Bizkaia Aretoa", tickets_url="https://tickets.example/kalakan",
               image="https://b.example/k.jpg", description="Concierto en la sala Mitxelena")
        out, joined, apart = fe.dedupe([a, b])
        self.assertEqual((len(out), joined, apart), (1, 1, 0))
        (e,) = out
        # Se queda el más completo y se rellenan sus huecos con el otro: no se pierde ningún enlace
        self.assertEqual(e["tickets_url"], "https://tickets.example/kalakan")
        self.assertEqual(e["url"], "https://a.example/kalakan")
        self.assertEqual((e["time"], e["image"]), ("19:00", "https://b.example/k.jpg"))

    def test_featured_survives_dedupe(self):
        a = ev("Agenda", "El Capitán Elefante + Silicone Head", venue="Azkena", time="21:00",
               price="18 €", tickets_url="https://tickets.example/elefante", image="https://a.example/e.jpg")
        b = ev("Organizadores", "El Capitán Elefante + Silicone Head", venue="Azkena Bilbo", time="21:00",
               url="https://azkena.example/elefante")
        b["featured"] = True
        b["instagram"] = "azkenabilbao"
        out, joined, apart = fe.dedupe([a, b])
        self.assertEqual((len(out), joined, apart), (1, 1, 0))
        self.assertTrue(out[0]["featured"])
        self.assertEqual(out[0]["id"], b["id"])
        self.assertEqual(out[0]["source"], "Organizadores")
        self.assertEqual(out[0]["tickets_url"], a["tickets_url"])
        self.assertEqual(out[0]["instagram"], "azkenabilbao")

    def test_same_title_other_town_or_venue_is_another_plan(self):
        a = ev("Agenda A", "Cuentacuentos", venue="Biblioteca de Deusto")
        b = ev("Agenda A", "Cuentacuentos", venue="Biblioteca de Otxarkoaga")       # otra sala, misma fuente
        c = ev("Agenda B", "Cuentacuentos", city="Getxo", venue="Biblioteca de Getxo")  # otra localidad
        d = ev("Agenda B", "Cuentacuentos", venue="")  # sin sala: se une al primero (misma localidad)
        out, joined, apart = fe.dedupe([a, b, c, d])
        self.assertEqual((len(out), joined, apart), (3, 1, 2))
        self.assertEqual(sorted(e["city"] + "|" + e["venue"] for e in out),
                         ["Bilbao|Biblioteca de Deusto", "Bilbao|Biblioteca de Otxarkoaga", "Getxo|Biblioteca de Getxo"])

    def test_two_venues_of_one_exhibition_are_kept(self):
        a = ev("OpenAgenda", "Białowieża, la forêt vivante", province_code="FR31", city="Toulouse", venue="Jardin Royal")
        b = ev("OpenAgenda", "Białowieża, la forêt vivante", province_code="FR31", city="Toulouse", venue="Bibliothèque Cartailhac")
        out, joined, apart = fe.dedupe([a, b])
        self.assertEqual((len(out), joined, apart), (2, 0, 1))

    def test_title_with_other_articles_joined_across_sources(self):
        a = ev("Agenda cultural de Catalunya", "Fira de Nadal a Mataró", province_code="08", city="Mataró",
               venue="Plaça de Santa Anna", end=iso(today() + timedelta(days=20)))
        b = ev("Diputació de Barcelona", "Fira de Nadal de Mataró", province_code="08", city="Mataró", venue="Plaça Santa Anna",
               tickets_url="https://firadenadal.example/")
        out, n = fe.dedupe_same_words([a, b])
        self.assertEqual((len(out), n), (1, 1))
        self.assertEqual(out[0]["tickets_url"], "https://firadenadal.example/")
        # Partial coincidences are not enough: other words, same source, another venue or no venue
        x = ev("Agenda cultural de Catalunya", "Fira de Nadal de Mataró", province_code="08", city="Mataró", venue="Plaça Santa Anna")
        y = ev("Agenda cultural de Catalunya", "Fira de Nadal a Mataró", province_code="08", city="Mataró", venue="Plaça Santa Anna")
        z = ev("Diputació de Barcelona", "Fira de Nadal", province_code="08", city="Mataró", venue="Plaça Santa Anna")
        w = ev("Diputació de Barcelona", "Fira de Nadal a Mataró", province_code="08", city="Mataró", venue="Pavelló Teresa Maria Roca")
        v = ev("Diputació de Barcelona", "Fira de Nadal a Mataró", province_code="08", city="Mataró", venue="")
        for pair in ([x, y], [x, w], [x, v]):
            self.assertEqual(fe.dedupe_same_words(pair)[1], 0, [e["title"] + "|" + e["venue"] for e in pair])
        # «Fira de Nadal» a secas en Mataró, en la misma plaza: el nombre de la localidad no distingue, es el mismo plan
        self.assertEqual(fe.dedupe_same_words([x, z])[1], 1)


class CancelledTest(unittest.TestCase):
    def test_explicit_marks_in_title(self):
        cases = {
            "ANULADO. Exposición de pintura: Instantes y memoria": "cancelado",
            "(suspendido) LA FRONTERA + LOS MISTERIOS": "cancelado",
            "El Cajón de Mía Crespo (Actividad cancelada)": "cancelado",
            'Taller "Glitch Cam" *Suspès': "cancelado",
            "Homenaje a «Together» (CANCELADO)": "cancelado",
            "[Cancelado] Taller de cerámica": "cancelado",
            "Kontzertua: bertan behera": "cancelado",
            "Concert annulé": "cancelado",
            "(APLAZADO) Entradas Álex Fernández": "aplazado",
            "Concierto La La Love You (aplazado al 28 de enero 2027 - Kursaal)": "",  # ya con la fecha nueva
            "El tiempo suspendido": "",            # título de una obra, no un aviso
            "Cómo desaparecer por completo": "",
            "Navidad en Irun (Programa completo)": "",
            "Hombres G (Entradas agotadas)": "",   # agotado no es cancelado
        }
        for title, want in cases.items():
            self.assertEqual(quality.cancel_status({"title": title}), want, title)

    def test_description_does_not_cancel(self):
        e = ev("Open Data Euskadi", "TERESA Y JUANA", description="En un espacio escénico suspendido entre siglos…")
        f = ev("Open Data Euskadi", "Zombie Jaialdia 2026", description="Los conciertos de dos grupos han sido suspendidos")
        keep, gone = quality.drop_cancelled([e, f])
        self.assertEqual((len(keep), gone), (2, {}))

    def test_cancelled_leave_listing_and_ficha_keeps_url_with_notice(self):
        live = ev("Ayuntamiento de Madrid", "Exposición de pintura: Instantes y memoria", province_code="28", city="Madrid")
        site = tempfile.mkdtemp()
        try:
            os.makedirs(os.path.join(site, "e"))
            state = os.path.join(site, "fichas.json")
            static.write_gone_pages(site, [live], state, {})  # publicada ayer, todavía sin la marca
            fn = static.event_file(live)
            # Hoy la fuente le pone «ANULADO.» delante (mismo id): sale de la agenda y su ficha avisa, en la misma dirección
            marked = dict(live, title="ANULADO. " + live["title"])
            keep, gone = quality.drop_cancelled([marked])
            self.assertEqual((keep, gone), ([], {live["id"]: "cancelado"}))
            self.assertEqual(static.write_gone_pages(site, keep, state, {}, cancelled=gone), 1)
            page = read(os.path.join(site, "e", fn))
            self.assertIn("Cancelado", page)
            self.assertIn("indica que se ha cancelado", page)
            self.assertIn('content="noindex,follow"', page)
            self.assertNotIn('http-equiv="refresh"', page)
            # Al día siguiente, aunque la fuente ya no lo traiga, el aviso se mantiene
            static.write_gone_pages(site, [], state, {})
            self.assertIn("indica que se ha cancelado", read(os.path.join(site, "e", fn)))
        finally:
            shutil.rmtree(site)


class PastTest(unittest.TestCase):
    def test_past_plan_page_kept_with_notice(self):
        old = util.event("Agenda", "x1", "Concierto de otoño", iso(today() - timedelta(days=30)), province_code="48", city="Bilbao")
        site = tempfile.mkdtemp()
        try:
            os.makedirs(os.path.join(site, "e"))
            state = os.path.join(site, "fichas.json")
            static.write_gone_pages(site, [old], state, {})
            fn = static.event_file(old)
            self.assertEqual(static.write_gone_pages(site, [], state, {}), 1)
            page = read(os.path.join(site, "e", fn))
            self.assertIn("Ya pasó", page)
            self.assertIn('content="noindex,follow"', page)
        finally:
            shutil.rmtree(site)

    def test_fetch_horizon_drops_ended_plans(self):
        # El filtro de fetch_events.run_source: se queda lo que termina hoy o después
        t0 = iso(today())
        evs = [ev("A", "Ayer", start=iso(today() - timedelta(days=1))), ev("A", "Hoy", start=t0),
               ev("A", "Expo en curso", start=iso(today() - timedelta(days=40)), end=iso(today() + timedelta(days=5)))]
        self.assertEqual([e["title"] for e in evs if e["end"] >= t0], ["Hoy", "Expo en curso"])


class ArchiveTest(unittest.TestCase):
    """Pasados 60 días, la ficha deja de ser una página pero su dirección sigue funcionando (404.html + e/_idx)."""

    def setUp(self):
        self.site = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.site, "e"))
        self.state = os.path.join(self.site, "fichas.json")
        self.arch = os.path.join(self.site, "archivo.json")

    def tearDown(self):
        shutil.rmtree(self.site)

    def gone(self, events, day, cancelled=None):
        return static.write_gone_pages(self.site, events, self.state, {"48": "planes-bizkaia"}, t0=day, cancelled=cancelled,
                                       archive_path=self.arch)

    def test_expired_page_goes_to_archive_and_index(self):
        e = util.event("Open Data Euskadi", "k1", "Concierto de Kalakan", "2026-10-01", province_code="48", city="Bilbao",
                       category="musica")
        fn = static.event_file(e)
        self.gone([e], "2026-10-01")
        self.gone([], "2026-10-02", cancelled={e["id"]: "cancelado"})
        self.assertTrue(os.path.exists(os.path.join(self.site, "e", fn)))  # 60 días con página y aviso
        self.gone([], "2026-12-15")  # pasado el plazo
        arch = json.loads(read(self.arch))
        self.assertEqual(list(arch), [fn])
        self.assertEqual((arch[fn]["t"], arch[fn]["x"]), ("Concierto de Kalakan", "cancelado"))
        idx = json.loads(read(os.path.join(self.site, "e", "_idx", e["id"][:2] + ".json")))
        self.assertEqual(idx[fn]["ps"], "planes-bizkaia")
        self.assertEqual((idx[fn]["s"], idx[fn]["k"], idx[fn]["x"]), ("2026-10-01", "musica", "cancelado"))
        # Si el plan vuelve a la agenda, vuelve a tener página y sale del archivo
        self.gone([e], "2026-12-16")
        self.assertEqual(json.loads(read(self.arch)), {})

    def test_404_page_shows_archived_plan(self):
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            self.skipTest("sin playwright")
        import threading
        from functools import partial
        from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
        shutil.copy(os.path.join(fe.ROOT, "site", "404.html"), os.path.join(self.site, "404.html"))
        os.makedirs(os.path.join(self.site, "e", "_idx"))
        fn = "concierto-de-kalakan-ab12cd34ef5678.html"
        with open(os.path.join(self.site, "e", "_idx", "ab.json"), "w", encoding="utf-8") as fh:
            json.dump({fn: {"t": "Concierto de Kalakan", "s": "2026-10-01", "e": "2026-10-01", "k": "musica", "c": "Bilbao",
                            "p": "Bizkaia", "pc": "48", "ps": "planes-bizkaia", "x": "cancelado"}}, fh)

        class Pages(SimpleHTTPRequestHandler):  # como GitHub Pages: 404.html para lo que no existe
            def send_error(self, code, message=None, explain=None):
                if code != 404:
                    return super().send_error(code, message, explain)
                body = read(os.path.join(self.directory, "404.html")).encode("utf-8")
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass

        srv = ThreadingHTTPServer(("127.0.0.1", 0), partial(Pages, directory=self.site))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p:
                b = p.chromium.launch()
                pg = b.new_page()
                pg.goto("http://127.0.0.1:%d/e/%s" % (srv.server_port, fn))
                pg.wait_for_function("document.getElementById('t').textContent === 'Concierto de Kalakan'", timeout=5000)
                msg = pg.inner_text("#m")
                links = pg.eval_on_selector_all(".more a", "as => as.map(a => a.getAttribute('href'))")
                pg.goto("http://127.0.0.1:%d/e/otro-plan-ffffffffffffff.html" % srv.server_port)
                pg.wait_for_timeout(500)
                generic = pg.inner_text("#t")
                b.close()
        finally:
            srv.shutdown()
        self.assertIn("se canceló", msg)
        self.assertIn("Bilbao", msg)
        self.assertIn("/p/planes-bizkaia.html", links)
        self.assertIn("/t/musica.html", links)
        self.assertEqual(generic, "Este plan ya ha pasado")  # sin archivo: el aviso genérico de siempre


class PriceTest(unittest.TestCase):
    def test_free_known_unknown(self):
        self.assertTrue(ev("A", "Gratis", price="Entrada libre")["free"])
        self.assertFalse(ev("A", "Pago", price="12 €")["free"])
        unknown = ev("A", "Sin precio")
        self.assertIsNone(unknown["free"])  # la falta de precio no se da por gratis
        self.assertIsNone(util.price_num(unknown))

    def test_contradictory_free_is_not_free(self):
        self.assertFalse(ev("A", "x", price="3euros - Menores de 13 gratis.")["free"])
        self.assertFalse(ev("A", "y", price="Precio: 19 euros/día.", free=True)["free"])  # la fuente dice gratis y da un precio
        self.assertFalse(ev("A", "z", price="De 0 a 18 €", free=True)["free"])
        self.assertTrue(ev("A", "d", price="Gratis. Donativo 5 €", free=True)["free"])  # donativo voluntario
        self.assertTrue(ev("A", "c", price="0 €", free=True)["free"])

    CASES = {"De 0 a 18 €": 18, "22 € (A las 18:00 AGOTADAS)": 22, "18:00": None, "20,50 / 38 €": 20.5,
             "Entrada general: 10 € Infantil (de 4 a 12 años): 5 €": 5, "Abonos desde 120 a 139": 120, "27€ / 13,5€": 13.5,
             "Preus: de 10 € a 29 €": 10, "Pista: 46,00 €": 46, "": None, "Consultar programación": None}

    def test_price_number(self):
        for text, want in self.CASES.items():
            self.assertEqual(util.price_num({"price": text}), want, text)
        self.assertEqual(util.price_num({"price": "", "free": True}), 0)

    def test_app_uses_the_same_price_number(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("sin node")
        src = read(os.path.join(fe.ROOT, "site", "app.js"))
        i = src.index("function priceNum(e)")
        depth, j = 0, i
        while True:
            depth += {"{": 1, "}": -1}.get(src[j], 0)
            if src[j] == "}" and depth == 0:
                break
            j += 1
        script = "const priceNum=(%s);const c=%s;console.log(JSON.stringify(Object.keys(c).map(k=>priceNum({price:k}))));" % (
            src[i:j + 1], json.dumps(self.CASES, ensure_ascii=False))
        out = subprocess.run([node, "-e", script], capture_output=True, text=True, check=True).stdout
        self.assertEqual(json.loads(out), list(self.CASES.values()))

    def test_ficha_says_price_not_given(self):
        e = ev("Agenda", "Plan sin precio", venue="Sala")
        self.assertIn("Precio no indicado", static.event_page(e))
        self.assertNotIn("Precio no indicado", static.event_page(ev("Agenda", "Plan gratis", price="Gratis")))
        self.assertNotIn("Precio no indicado", static.event_page(ev("Agenda", "Plan de pago", price="10 €")))
        ld = static.event_jsonld(e, "https://planikaapp.com/e/x.html", t0=iso(today()))
        self.assertNotIn("offers", ld)  # sin precio ni entradas: nada de «price: 0»


class IncompleteTest(unittest.TestCase):
    def test_minimum_and_missing_fields(self):
        self.assertIsNone(util.event("A", "1", "", D))       # sin título
        self.assertIsNone(util.event("A", "2", "Plan", ""))  # sin fecha
        e = util.event("A", "3", "Plan sin datos", D, province_code="48")
        for k in ("venue", "time", "price", "url", "tickets_url", "image", "description"):
            self.assertEqual(e[k], "", k)
        page = static.event_page(e)  # una ficha con lo mínimo se genera sin fallar
        self.assertIn("Plan sin datos", page)
        self.assertIn("Precio no indicado", page)
        out, joined, apart = fe.dedupe([e, dict(e, source="B", url="https://b.example/plan")])
        self.assertEqual((len(out), out[0]["url"]), (1, "https://b.example/plan"))


class TicketLinksTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.cache = os.path.join(self.dir, "links.json")

    def tearDown(self):
        shutil.rmtree(self.dir)

    def run_check(self, events, answers, day, budget=10):
        seen = []

        def probe(u):
            seen.append(u)
            return answers[u]
        quality.check_tickets(events, self.cache, budget, lambda m: None, probe=probe, t0=day)
        return seen

    def test_broken_only_after_two_404_on_different_days(self):
        events = [ev("A", "Uno", tickets_url="https://x.example/404"), ev("A", "Dos", tickets_url="https://x.example/ok"),
                  ev("A", "Tres", tickets_url="https://x.example/robots"), ev("A", "Cuatro", tickets_url="https://nope.invalid/")]
        ans = {"https://x.example/404": 404, "https://x.example/ok": 200, "https://x.example/robots": 403, "https://nope.invalid/": "dns"}
        self.run_check(events, ans, "2026-12-06")
        self.assertTrue(all(e["tickets_url"] for e in events))  # un solo fallo no basta
        self.assertEqual(self.run_check(events, ans, "2026-12-06"), [])  # el mismo día no se vuelve a mirar
        seen = self.run_check(events, ans, "2026-12-07")
        self.assertEqual(sorted(seen), ["https://nope.invalid/", "https://x.example/404"])  # solo se confirman los dudosos
        self.assertEqual([bool(e["tickets_url"]) for e in events], [False, True, True, False])
        cache = json.loads(read(self.cache))
        self.assertEqual(cache["https://x.example/robots"]["bad"], 0)  # un 403 no cuenta como roto

    def test_budget_and_cache_pruning(self):
        events = [ev("A", "P%d" % i, tickets_url="https://x.example/%d" % i) for i in range(5)]
        ans = {e["tickets_url"]: 200 for e in events}
        self.assertEqual(len(self.run_check(events, ans, "2026-12-06", budget=2)), 2)
        self.assertEqual(len(self.run_check(events, ans, "2026-12-06", budget=2)), 2)  # los que faltaban
        self.run_check(events[:1], ans, "2026-12-06", budget=0)
        self.assertEqual(list(json.loads(read(self.cache))), ["https://x.example/0"])


class TransparencyTest(unittest.TestCase):
    def test_source_update_and_report_link(self):
        e = ev("Open Data Euskadi", "Concierto", venue="Sala", url="https://www.euskadi.eus/x")
        page = static.event_page(e, updated="6 dic 2026")
        self.assertIn("Fuente: Open Data Euskadi", page)
        self.assertIn("Agenda actualizada el 6 dic 2026", page)
        m = re.search(r'href="(mailto:[^"]+)"[^>]*>¿Ves un error\? Avísanos<', page)
        self.assertTrue(m)
        self.assertIn("planikaapp.com%40gmail.com", m.group(1).replace("@", "%40"))
        self.assertIn(static.event_file(e).replace(".html", ""), m.group(1))
        # Si la fuente no ha respondido hoy, la ficha dice de qué día son los datos
        stale = static.event_page(e, updated="6 dic 2026", stale_from="2026-12-05")
        self.assertIn("Datos de la fuente del", stale)
        self.assertNotIn("Agenda actualizada el", stale)


if __name__ == "__main__":
    unittest.main()
