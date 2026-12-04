"""Toulouse (Francia), del 5 al 8 de diciembre: con las sesiones exactas de OpenAgenda (timings), sin inventar fechas,
sin trámites ni servicios, en Alto Garona (Francia) y en castellano cuando hay traducción."""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from planes import src_burdeos as bx, src_toulouse as tl, util  # noqa: E402

STATUS_OK = '{"id": 1, "label": {"fr": "Programmé"}}'
ONSITE = '{"id": 1, "label": {"fr": "Sur place"}}'


def row(uid, title, begins, **kw):
    """begins: comienzos de sesión con zona horaria; la exportación trae timings como texto JSON."""
    r = {"uid": uid, "originagenda_uid": "777", "title_fr": title, "description_fr": "Descripción", "status": STATUS_OK,
         "attendancemode": ONSITE, "timings": json.dumps([{"begin": b, "end": b} for b in begins]),
         "firstdate_begin": begins[0] if begins else None, "lastdate_end": begins[-1] if begins else None,
         "location_name": "Les Abattoirs", "location_city": "Toulouse", "location_address": "76 allées Charles de Fitte 31300 Toulouse",
         "location_countrycode": "FR", "location_coordinates": {"lon": 1.4291, "lat": 43.6009}, "conditions_fr": "",
         "keywords_fr": None, "links": None}
    r.update(kw)
    return r


def daily(first, last, hour="10:00:00+01:00", skip=()):
    """Una sesión diaria entre dos fechas (YYYY-MM-DD), salvo los días de skip."""
    from datetime import date, timedelta
    d, end, out = date.fromisoformat(first), date.fromisoformat(last), []
    while d <= end:
        if d.isoformat() not in skip:
            out.append("%sT%s" % (d.isoformat(), hour))
        d += timedelta(days=1)
    return out


class SourceTest(unittest.TestCase):
    def setUp(self):
        self.saved = tl._ES
        tl._ES = {}

    def tearDown(self):
        tl._ES = self.saved

    def test_single_session_in_paris_time(self):
        (e,) = tl.to_events([row("1", "Changeline", ["2026-12-05T19:30:00+01:00"], keywords_fr='["hyperpop"]',
                                 links='[{"link": "https://www.lerextoulouse.com/changeline"}]', conditions_fr="À partir de 20.5 €")])
        self.assertEqual((e["start"], e["end"], e["time"]), ("2026-12-05", "2026-12-05", "19:30"))
        self.assertEqual((e["city"], e["province_code"], e["province"], e["ccaa"]), ("Toulouse", "FR31", "Alto Garona", "Francia"))
        self.assertEqual(util.country(e["province_code"]), "FR")
        self.assertEqual((e["price"], e["free"]), ("À partir de 20.5 €", False))
        self.assertEqual(e["url"], "https://www.lerextoulouse.com/changeline")
        self.assertEqual(e["source"], tl.NAME)

    def test_utc_session_becomes_paris_hour(self):
        (e,) = tl.to_events([row("2", "Concert", ["2026-12-05T23:30:00+00:00"])])
        self.assertEqual((e["start"], e["time"]), ("2026-12-06", "00:30"))

    def test_url_falls_back_to_openagenda(self):
        (e,) = tl.to_events([row("3", "Club des lecteurs", ["2026-12-05T10:00:00+01:00"])])
        self.assertEqual(e["url"], "https://openagenda.com/agendas/777/events/3")

    def test_only_window_days_of_a_long_series(self):
        # Taller los sábados de octubre a enero: solo el sábado del puente, con su hora
        begins = ["2026-10-17T10:30:00+02:00", "2026-11-28T14:15:00+01:00", "2026-12-05T14:15:00+01:00",
                  "2026-12-05T16:15:00+01:00", "2026-12-12T14:15:00+01:00", "2027-01-02T16:15:00+01:00"]
        (e,) = tl.to_events([row("4", "Atelier Impression 3D !", begins)])
        self.assertEqual((e["start"], e["end"], e["time"]), ("2026-12-05", "2026-12-05", "14:15"))
        self.assertNotIn("sessions", e)

    def test_loose_days_are_listed(self):
        # Abre sábado, domingo y martes (el lunes cierra): días sueltos, no del 5 al 8
        begins = daily("2026-12-05", "2026-12-08", skip=("2026-12-07",))
        (e,) = tl.to_events([row("5", "Les Voyages de l'Aéroflorale II", begins)])
        self.assertEqual((e["start"], e["end"], e["time"]), ("2026-12-05", "2026-12-08", "10:00"))
        self.assertEqual(e["sessions"], ["2026-12-05", "2026-12-06", "2026-12-08"])

    def test_consecutive_days_are_a_range(self):
        (e,) = tl.to_events([row("6", "Master-class, Carole Petitdemange",
                                 ["2026-12-07T09:00:00+01:00", "2026-12-07T14:00:00+01:00", "2026-12-08T09:00:00+01:00"])])
        self.assertEqual((e["start"], e["end"], e["time"]), ("2026-12-07", "2026-12-08", "09:00"))
        self.assertNotIn("sessions", e)

    def test_midnight_means_all_day(self):
        (e,) = tl.to_events([row("7", "L'âge d'or des mariniers du Canal à Toulouse",
                                 daily("2026-12-05", "2026-12-08", hour="00:00:00+01:00"))])
        self.assertEqual((e["start"], e["end"], e["time"]), ("2026-12-05", "2026-12-08", ""))

    def test_exhibition_keeps_its_period(self):
        # Por el título, por las palabras clave o por el comienzo de la descripción
        cases = [row("8", "Exposition Pokémon x ESA", daily("2026-10-02", "2027-05-31")),
                 row("9", "La Part des anges", daily("2026-10-03", "2027-02-22"), keywords_fr='["exposition", "beaux-arts"]'),
                 row("10", "Dans la forêt", daily("2026-11-19", "2027-02-26"), description_fr="Une exposition en écho au projet…")]
        got = [(e["start"], e["end"], e["time"], e["category"]) for e in tl.to_events(cases)]
        self.assertEqual(got, [("2026-10-02", "2027-05-31", "", "expos"), ("2026-10-03", "2027-02-22", "", "expos"),
                               ("2026-11-19", "2027-02-26", "", "expos")])

    def test_visit_or_sparse_programme_is_not_continuous(self):
        # Visita guiada semanal a una exposición y un programa mensual que menciona una exposición: solo sus días
        weekly = ["2026-11-%02dT14:30:00+01:00" % d for d in (8, 15, 22, 29)] + ["2026-12-06T14:30:00+01:00", "2026-12-13T14:30:00+01:00"]
        visit = row("11", "Visite guidée de l'exposition \"L'art malgré tout\"", weekly)
        programme = row("12", "Décembre au MdRD", ["2026-12-05T11:00:00+01:00", "2026-12-05T14:00:00+01:00", "2026-12-30T15:00:00+01:00"],
                        description_fr="Vous pourrez découvrir le 4 décembre notre nouvelle exposition temporaire")
        got = [(e["start"], e["end"], e["time"]) for e in tl.to_events([visit, programme])]
        self.assertEqual(got, [("2026-12-06", "2026-12-06", "14:30"), ("2026-12-05", "2026-12-05", "11:00")])

    def test_no_session_in_window_skipped(self):
        self.assertEqual(tl.to_events([row("13", "Lectures pour les 0-3 ans", ["2026-12-02T10:30:00+01:00", "2026-12-09T10:30:00+01:00"]),
                                       row("14", "Concert", ["2026-12-12T20:00:00+01:00"])]), [])

    def test_services_cancelled_online_and_other_cities_skipped(self):
        when = ["2026-12-05T10:00:00+01:00"]
        rows = [row("20", "Repair Café", when), row("21", "Bavardages en français", when), row("22", "Écrivain public", when),
                row("23", "Trajectoire vers l'emploi", when), row("24", "Café des parents", when),
                row("25", "Concert", when, status='{"id": 6, "label": {"fr": "Annulé"}}'),
                row("26", "Conférence", when, attendancemode='{"id": 2, "label": {"fr": "En ligne"}}'),
                row("27", "Marché de Noël", when, location_city="Blagnac")]
        self.assertEqual(tl.to_events(rows), [])

    def test_family_audience(self):
        (e,) = tl.to_events([row("30", "Visite en famille", ["2026-12-06T11:00:00+01:00"])])
        self.assertEqual(e["audience"], "Familias")

    def test_spanish_translation_applied_only_if_french_unchanged(self):
        tl._ES = {"40": {"fr": "Visite guidée du monument", "es": "Visita guiada al monumento",
                         "fr_desc": "Goûtez au charme médiéval du Couvent des Jacobins à Toulouse",
                         "es_desc": "Disfruta del encanto medieval del Convento de los Jacobinos.", "fr_price": "8€", "es_price": "8 €"}}
        base = row("40", "Visite guidée du monument", ["2026-12-05T16:00:00+01:00"], conditions_fr="8€ | 6€",
                   description_fr="Goûtez au charme médiéval du Couvent des Jacobins à Toulouse à travers une excursion commentée")
        (e,) = tl.to_events([base])
        self.assertEqual((e["title"], e["title_es"]), ("Visite guidée du monument", "Visita guiada al monumento"))
        self.assertEqual((e["description"], e["price"]), ("Disfruta del encanto medieval del Convento de los Jacobinos.", "8 €"))
        (e,) = tl.to_events([dict(base, title_fr="Visite guidée du cloître")])
        self.assertNotIn("title_es", e)
        self.assertEqual(e["price"], "8€")
        # La tabla de Toulouse no se mezcla con la de Burdeos
        self.assertNotIn("40", bx.translations())

    def test_window_and_province(self):
        self.assertEqual(tl.WINDOW, bx.WINDOW)
        self.assertEqual(util.PROV_BY_CODE["FR31"], {"code": "FR31", "name": "Alto Garona", "ccaa": "Francia"})


class TranslationFileTest(unittest.TestCase):
    def test_file_covers_titles_and_short_prices(self):
        tl._ES = None
        table = tl.translations()
        self.assertGreaterEqual(len(table), 60)
        for uid, tr in table.items():
            self.assertTrue(tr["fr"] and tr["es"] and tr["es_desc"], uid)
            self.assertLessEqual(len(tr["es_price"]), 41, uid)
            self.assertLessEqual(len(tr["es_desc"]), 220, uid)
            # Precio traducido solo si hay precio en francés (y nunca un enlace como precio)
            self.assertFalse(tr["es_price"] and not tr["fr_price"], uid)
            self.assertFalse(tr["es_price"].startswith("http"), uid)

    def test_fetch_source_is_registered(self):
        import fetch_events
        self.assertIn("toulouse", fetch_events.SOURCES)
        self.assertLess(fetch_events.SOURCES.index("toulouse"), fetch_events.SOURCES.index("curated"))


if __name__ == "__main__":
    unittest.main()
