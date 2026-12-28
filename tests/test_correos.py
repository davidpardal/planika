# -*- coding: utf-8 -*-
"""«¡Tu evento ya está en Planika!»: tools/avisar_publicados.py, que tras publicar la web pasa a Supabase
(organizer_published) los envíos aprobados que ya tienen ficha y la ruta de esa ficha. Los correos en sí se prueban en
un Postgres de verdad con tests/js/sql_correos.mjs."""
import hashlib
import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from planes import src_organizadores, static, util  # noqa: E402

_spec = importlib.util.spec_from_file_location("avisar_publicados", os.path.join(ROOT, "tools", "avisar_publicados.py"))
avisar = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(avisar)


def row(sub, title, **d):
    base = {"title": title, "start": "2099-05-10", "end": "2099-05-10", "time": "20:30", "city": "Vitoria-Gasteiz",
            "province_code": "01", "venue": "Sala Jimmy Jazz", "description": "Concierto de presentación del nuevo disco.",
            "category": "musica", "url": "https://example.org/concierto", "free": False, "price": "12 €"}
    base.update(d)
    return {"sub_id": sub, "decided_at": "2099-04-03T10:00:00+00:00", "featured": True, "plan": "gratis", "data": base}


class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class TestAvisarPublicados(unittest.TestCase):
    def setUp(self):
        self.rows = [row("11111111-1111-4222-8333-444455556666", "Torneo Kill Team"),
                     row("bbbbbbbb-1111-4222-8333-444455556666", "Ya pasó", start="2000-01-01", end="2000-01-01"),
                     row("cccccccc-1111-4222-8333-444455556666", "Escape Room Prueba", kind="lugar", start="", end="",
                         address="Calle Mayor 1", category="ocio", horario="De martes a domingo")]
        # Los envíos sintéticos no deben depender de la agenda versionada.
        with patch.object(src_organizadores, "load", return_value=[]):
            self.events = src_organizadores.fetch(lambda m: None, rows=self.rows)

    def test_items_are_the_published_pages_of_each_submission(self):
        other = util.event("Otra fuente", "x", "Torneo Kill Team", "2099-05-10", province_code="01")
        its = avisar.items(self.rows + [row("dddddddd-0000-4000-8000-000000000000", "No publicado")], self.events + [other])
        self.assertEqual([i["id"] for i in its], [self.rows[0]["sub_id"], self.rows[2]["sub_id"]], "solo lo que sale en la web")
        by = {e["title"]: e for e in self.events}
        self.assertEqual(its[0]["path"], "e/" + static.event_file(by["Torneo Kill Team"]))
        self.assertRegex(its[0]["path"], r"^e/torneo-kill-team-[0-9a-f]{14}\.html$")
        self.assertRegex(its[1]["path"], r"^e/escape-room-prueba-[0-9a-f]{14}\.html$")
        # El mismo id que calcula Supabase (_org_event_id): sha1("Organizadores|org-" + 8 primeros)[:14]
        for it in its:
            expected = hashlib.sha1(("Organizadores|org-" + it["id"][:8]).encode()).hexdigest()[:14]
            self.assertTrue(it["path"].endswith("-" + expected + ".html"), it)

    def test_without_the_flag_it_never_goes_to_the_network(self):
        old = avisar.src_organizadores.approved
        avisar.src_organizadores.approved = lambda: self.fail("no debe consultar Supabase")
        env = os.environ.pop("PLANIKA_ORGANIZADORES_SUPABASE", None)
        try:
            self.assertEqual(avisar.main(["x"]), 0)
        finally:
            avisar.src_organizadores.approved = old
            if env is not None:
                os.environ["PLANIKA_ORGANIZADORES_SUPABASE"] = env

    def test_posts_the_items_to_organizer_published_with_the_public_key(self):
        seen = {}

        def fake(req, timeout=0):
            seen["url"], seen["key"], seen["body"] = req.full_url, req.headers.get("Apikey"), json.loads(req.data)
            return Resp(b"2")
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "events.json")
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"events": self.events}, fh)
            old = (avisar.src_organizadores.approved, avisar.urllib.request.urlopen, os.environ.get("PLANIKA_ORGANIZADORES_SUPABASE"))
            avisar.src_organizadores.approved = lambda: self.rows
            avisar.urllib.request.urlopen = fake
            os.environ["PLANIKA_ORGANIZADORES_SUPABASE"] = "1"
            try:
                self.assertEqual(avisar.main(["x", path]), 0)
            finally:
                avisar.src_organizadores.approved, avisar.urllib.request.urlopen = old[0], old[1]
                if old[2] is None:
                    os.environ.pop("PLANIKA_ORGANIZADORES_SUPABASE", None)
                else:
                    os.environ["PLANIKA_ORGANIZADORES_SUPABASE"] = old[2]
        self.assertTrue(seen["url"].endswith("/rest/v1/rpc/organizer_published"))
        self.assertTrue(seen["key"].startswith("sb_publishable_"))
        self.assertEqual([i["id"] for i in seen["body"]["p_items"]], [self.rows[0]["sub_id"], self.rows[2]["sub_id"]])
        self.assertNotIn("@", json.dumps(seen["body"]), "ni un correo sale de aquí")


if __name__ == "__main__":
    unittest.main()
