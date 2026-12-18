"""Agendas públicas: paginación, descargas parciales y caducidad de copias sin red."""
import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from fetch_events import collect_events, load_previous
from planes import publish, src_esmadrid as madrid, src_municipios as municipios, util

FIRST = date(2026, 12, 18)
LAST = date(2027, 6, 16)
CARD = {"@nodeType": "event", "slug": "teatro", "title": "Teatro", "published": "true",
        "startDate": "2026-12-17T00:00:00.000+01:00", "endDate": "2026-12-30T00:00:00.000+01:00",
        "calendar": "BEGIN:VEVENT\r\nUID:pexp-109417-1@madrid-destino.com\r\nEND:VEVENT",
        "coordinates": {"lat": "40.43828", "lon": "-3.70518"}, "image": {"@link": "/public/dam/sala.jpg"},
        "subcategories": [{"title": "Artes escénicas"}]}


def old(source, key, **kw):
    return dict(id=key, source=source, start="2026-12-01", end="2027-01-10", **kw)


class Madrid(unittest.TestCase):
    def test_paginated_catalog_and_legacy_id(self):
        pages = [{"results": [CARD, dict(CARD, slug="oculto", published="false")], "offset": 0, "total": 3},
                 {"results": [dict(CARD, slug="concierto", calendar="", title="Concierto")], "offset": 2, "total": 3}]
        with patch.object(madrid, "http_json", side_effect=pages) as get:
            items = madrid.fetch(lambda _: None)
        self.assertEqual(get.call_args.kwargs["params"]["offset"], 2)
        self.assertEqual(len(items), 2)
        ev = items[0]
        self.assertEqual(ev["id"], util.make_id(madrid.NAME, "109417"))
        self.assertEqual(ev["category"], "escena")
        self.assertEqual(ev["start"], "2026-12-17")
        self.assertEqual(ev["url"], madrid.HOME + "/teatro")
        self.assertEqual(ev["image"], madrid.CMS + "/public/dam/sala.jpg")
        self.assertEqual(ev["lat"], 40.43828)
        self.assertFalse(ev["time"])

    def test_migration_without_uid_preserves_favorites_and_verified_venue(self):
        cached = old(madrid.NAME, "legacy", url="https://www.esmadrid.com/agenda/teatro",
                     lat=40.43828, lon=-3.70518, venue="Teatro de Madrid", price="3 €", time="21:00")
        item = dict(CARD, calendar="")
        with patch.object(madrid, "http_json", return_value={"results": [item], "total": 1, "offset": 0}):
            ev, = madrid.fetch(lambda _: None, previous=[cached])
        self.assertEqual((ev["id"], ev["venue"]), ("legacy", "Teatro de Madrid"))
        self.assertFalse(ev["price"] or ev["time"])
        self.assertFalse(madrid.parse_item(dict(item, coordinates={}), cached)["venue"])
        self.assertNotEqual(madrid.parse_item(item, dict(cached, end="2026-10-01"))["id"], "legacy")

    def test_partial_catalog_never_restores_explicitly_retired_events(self):
        cached = old(madrid.NAME, "withdrawn", url="https://www.esmadrid.com/agenda/baja")
        page = {"results": [CARD, dict(CARD, slug="baja", published="false")], "offset": 0, "total": 3}
        with patch.object(madrid, "http_json", side_effect=[page, TimeoutError()]), self.assertRaises(util.PartialFeed) as r:
            madrid.fetch(lambda _: None, previous=[cached])
        exc = r.exception
        previous = {"date": "2026-12-17", "by_source": {madrid.NAME: [cached, old(madrid.NAME, "included")]}}
        kept = collect_events(madrid, exc.events, previous, FIRST, LAST, exc.affected, exc.excluded)
        self.assertEqual([e["id"] for e in kept], [util.make_id(madrid.NAME, "109417"), "included"])

    def test_unusable_items(self):
        for changes in ({"eventStatus": "finished"}, {"published": False}, {"slug": "../x"},
                        {"startDate": None}, {"@nodeType": "poi"}):
            self.assertIsNone(madrid.parse_item(dict(CARD, **changes)))

    def test_interrupted_and_repeated_pages(self):
        first = {"results": [CARD], "offset": 0, "total": 2}
        for second in (TimeoutError(), dict(first, offset=1), first, {}, dict(first, offset=1, results=[])):
            with patch.object(madrid, "http_json", side_effect=[first, second]), self.assertRaises(util.PartialFeed) as r:
                madrid.fetch(lambda _: None)
            self.assertEqual(len(r.exception.events), 1)
            self.assertEqual(r.exception.affected, {madrid.NAME})

    def test_html_redirect_does_not_mask_failure(self):
        with patch.object(madrid, "http_json", side_effect=TimeoutError()), patch.object(madrid, "http_get") as legacy:
            legacy.return_value.content = b"<!DOCTYPE html><html></html>"
            with self.assertRaises(TimeoutError):
                madrid.fetch(lambda _: None)


class Municipal(unittest.TestCase):
    def test_partial_failure_only_restores_affected_sites(self):
        a, b, c = municipios.SOURCE_NAMES[:3]
        row = dict(id=1, title="Danza", start_date="2026-12-24 18:30:00")
        data = [{"events": [row], "total_pages": 2}, TimeoutError(), {"events": []}, {"events": [row]}]
        with patch.object(municipios, "SITES", municipios.SITES[:3]), patch.object(municipios, "http_json", side_effect=data), \
                self.assertRaises(util.PartialFeed) as r:
            municipios.fetch(lambda _: None)
        exc = r.exception
        self.assertIn("página 2", str(exc))
        self.assertEqual(exc.affected, {a})
        self.assertEqual([e["source"] for e in exc.events], [a, c])
        prev = {"date": "2026-12-17", "by_source": {a: [old(a, "old"), exc.events[0]], b: [old(b, "gone")], c: [old(c, "other")]}}
        kept = collect_events(municipios, exc.events, prev, FIRST, LAST, exc.affected)
        self.assertEqual(len(kept), 3)
        self.assertEqual(kept[-1]["id"], "old")
        self.assertEqual(kept[-1]["reused_from"], "2026-12-17")
        self.assertNotIn("reused_from", kept[0])
        self.assertEqual(collect_events(municipios, [], prev, FIRST, LAST), [])

    def test_bad_json_is_not_an_empty_agenda(self):
        for bad in ({}, {"events": None}, {"events": [], "total": 1}):
            with patch.object(municipios, "http_json", return_value=bad), self.assertRaises(util.PartialFeed):
                municipios.fetch_site(*municipios.SITES[0])

    def test_expiry_survives_multiple_runs(self):
        name = madrid.NAME
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "events.json")
            rows = [old(name, "valid"), old(name, "expired", reused_from="2026-12-10"),
                    old(name, "future", reused_from="2026-12-19"), old(name, "bad", reused_from="??"),
                    dict(old(name, "ended"), end="2026-12-17"), dict(old(name, "far"), start="2027-08-01")]
            path.write_text(json.dumps(dict(downloaded_at="2026-12-11T08:00", updated_at="2026-12-17T09:00", events=rows)))
            kept = collect_events(madrid, [], load_previous(path), FIRST, LAST)
            self.assertEqual([e["id"] for e in kept], ["valid"])
            self.assertEqual(kept[0]["reused_from"], "2026-12-11")
            path.write_text(json.dumps(dict(updated_at="2026-12-18T08:00", events=kept)))
            self.assertFalse(collect_events(madrid, [], load_previous(path), date(2026, 12, 19), LAST))

    def test_partial_health_even_when_no_cache(self):
        src = dict(key="municipios", name=municipios.NAME, count=100, error="Teruel, página 2", partial=True)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "health.json")
            with patch.object(publish, "today", return_value=FIRST):
                alerts = publish.update_health(path, [src])
                self.assertIn("Teruel", alerts[0])
                self.assertIn("parcial", alerts[0])
                alerts = publish.update_health(path, [dict(src, reused_count=2, stale_from="2026-12-15")])
            self.assertIn("2 planes recuperados", alerts[0])
            self.assertEqual(json.loads(path.read_text())["history"]["municipios"][0]["reused_count"], 2)
