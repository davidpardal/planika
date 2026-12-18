import json
import unittest
from unittest.mock import patch

from fetch_events import recover_events
from planes import src_diba, src_esmadrid, util


class PartialFeeds(unittest.TestCase):
    def test_expiry(self):
        old = dict(id="x", start="2026-01-01", end="2026-02-01")
        prev = dict(date="2026-01-01", by_source={"a": [old]})
        self.assertEqual(recover_events(prev, "a", [old], "2026-01-08", "2026-03-01")[0], [])
        saved, stamp = recover_events(prev, "a", [], "2026-01-08", "2026-03-01")
        self.assertEqual(stamp, "2026-01-01")
        prev = dict(date="2026-01-08", by_source={"a": saved})
        self.assertEqual(recover_events(prev, "a", [], "2026-01-09", "2026-03-01")[0], [])

    def test_agenda(self):
        card = dict(title="Teatro", contentId="teatro", startDate=util.iso(util.today()))
        payload = json.dumps(dict(urlKey="Events", initialData=dict(items=[card])), separators=(",", ":"))
        html = 'self.__next_f.push([1,' + json.dumps(payload) + '])'
        with patch.object(src_esmadrid, "http_get") as get:
            get.return_value.content = ("<html>" + html).encode()
            with self.assertRaises(util.PartialFeed) as result:
                src_esmadrid.fetch(lambda _: None)
        self.assertEqual(result.exception.events[0]["url"], src_esmadrid.HOME + "/teatro")

    def test_diba(self):
        with patch.object(src_diba, "http_json", side_effect=[ValueError(), {"elements": [{}]}, {}]), \
                patch.object(src_diba, "parse", return_value=[{"id": "ok"}]):
            with self.assertRaises(util.PartialFeed) as result:
                src_diba.fetch(lambda _: None)
        self.assertEqual(result.exception.events, [{"id": "ok"}])
        self.assertIn("escenari", str(result.exception))
