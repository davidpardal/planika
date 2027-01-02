"""Reels de los destacados aprobados en el panel: cuáles se hacen, textos, pie del post y página que se graba."""
import json
import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from planes import reel_destacado as R, util  # noqa: E402

TODAY = date(2026, 12, 7)


def ev(sid, day="2026-12-11", end=None, featured=True, source="Organizadores", **kw):
    title = kw.pop("title", "Orgasmos 2, la comedia")
    base = dict(end=end or day, time="21:00", category="escena", city="Logroño", province_code="26",
                venue="Sala Gonzalo de Berceo", url="https://organizador.example/%s" % sid, price="15")
    base.update(kw)
    e = util.event(source, sid, title, day, **base)
    if featured:
        e["featured"] = True
    return e


def place(sid, **kw):
    return ev(sid, day="2026-12-07", end="2027-12-01", time="", subtype=util.PERMANENT_SUBTYPE, category="ocio",
              city="Zaragoza", province_code="50", venue="Escape Lab", price="Desde 18 €", **kw)


class TestReelDestacado(unittest.TestCase):
    def test_pending(self):
        a, b, c = ev("a"), ev("b", day="2026-12-20"), place("c")
        evs = [b, a, c, ev("viejo", day="2026-12-01"), ev("sin", featured=False), ev("agenda", source="Agenda")]
        self.assertEqual([e["id"] for e in R.pending(evs, [], TODAY)], [c["id"], a["id"], b["id"]])  # locales, luego por fecha
        self.assertEqual([e["id"] for e in R.pending(evs, [{"file": "x.mp4", "sub": a["id"]}], TODAY)], [c["id"], b["id"]])
        self.assertEqual(len(R.pending(evs, [], TODAY, limit=1)), 1)
        # un evento de varios días que ya ha empezado sigue a tiempo
        self.assertEqual(len(R.pending([ev("d", day="2026-12-05", end="2026-12-08")], [], TODAY)), 1)

    def test_textos(self):
        self.assertEqual(R.when_long(ev("a"), TODAY), "Viernes 11 de diciembre · 21:00")
        self.assertEqual(R.when_short(ev("a"), TODAY), "Viernes 11 dic")
        rango = ev("r", day="2027-01-15", end="2027-01-17", time="")
        self.assertEqual(R.when_long(rango, TODAY), "Del 15 al 17 de enero de 2027")
        self.assertEqual(R.when_short(rango, TODAY), "15–17 ene")
        cruza = ev("x", day="2026-12-30", end="2027-01-02", time="")
        self.assertEqual(R.when_long(cruza, TODAY), "Del 30 de diciembre al 2 de enero de 2027")
        self.assertEqual(R.when_long(place("p"), TODAY), "Abierto todo el año")
        self.assertEqual(R.when_short(place("p"), TODAY), "Todo el año")
        self.assertEqual(R.price(ev("a")), "15 €")                      # cifra sola: con su «€»
        self.assertEqual(R.price(ev("g", free=True, price="")), "Gratis")
        self.assertEqual(R.price(ev("c", price="Consultar")), "")

    def test_config(self):
        cfg = R.config(ev("a"), TODAY)
        self.assertEqual([w["t"] for w in cfg["hook"]], ["Viernes", "11", "dic", "en", "Logroño"])
        self.assertEqual([r["em"] for r in cfg["rows"]], ["🗓️", "🕘", "📍", "💶"])
        self.assertEqual(cfg["rows"][2]["tx"], "Sala Gonzalo de Berceo, Logroño")
        self.assertLess(cfg["rows"][-1]["t"] + 1.5, cfg["tEnd"])        # da tiempo a leer la ficha
        self.assertEqual([r["em"] for r in R.config(place("p"), TODAY)["rows"]], ["🗓️", "📍", "💶"])  # un local: sin hora
        largo = R.config(ev("l", title="Un título larguísimo " * 8), TODAY)
        self.assertLessEqual(len(largo["title"]), 89)
        self.assertTrue(largo["title"].endswith("…"))

    def test_plantillas_por_envio(self):
        elegidas = set()
        for i in range(30):
            e = ev(str(i))
            cfg = R.config(e, TODAY)
            plantilla = cfg["template"]
            elegidas.add(plantilla)
            # Editar el título o reintentar mañana conserva la elección.
            self.assertEqual(R.config(dict(e, title="Otro título"), date(2026, 12, 8))["template"], plantilla)
            self.assertEqual(R.entry(e, TODAY, R.file_base(e))["template"], plantilla)
            self.assertIn('"template": "' + plantilla + '"', R.page(cfg))
            self.assertEqual(R.poster_time(cfg), 8.5)
        self.assertEqual(elegidas, {"clasica", "entrada", "cartel"})

    def test_entrada_antigua_sin_plantilla(self):
        e = place("antiguo")
        self.assertEqual(R.pending([e], [{"sub": e["id"]}], TODAY), [])

    def test_caption_y_entrada(self):
        e = ev("a", tickets_url="https://entradas.example/1")
        cap = R.caption(e, TODAY)
        self.assertTrue(cap.startswith("⭐ Plan destacado en Logroño: Orgasmos 2, la comedia"))
        self.assertIn("🗓️ Viernes 11 de diciembre · 21:00", cap)
        self.assertIn("y las entradas en planikaapp.com", cap)
        self.assertIn("#QueHacerEnLogrono", cap)
        self.assertIn("#Teatro", cap)
        r = R.entry(e, TODAY, R.file_base(e))
        self.assertEqual(r["sub"], e["id"])
        self.assertEqual((r["kind"], r["until"], r["made"]), ("destacado", "2026-12-11", "2026-12-07"))
        self.assertTrue(r["file"].startswith("destacado-orgasmos-2-la-comedia-") and r["file"].endswith(".mp4"))
        self.assertEqual(R.entry(place("p"), TODAY, "x")["until"], "2027-01-06")  # un local: 30 días
        self.assertEqual(r["tag"], "")

    def test_instagram_del_organizador(self):
        e = dict(ev("a"), instagram="utopian.getxo")
        self.assertEqual(R.config(e, TODAY)["rows"][-1], dict(em="📸", tx="@utopian.getxo", t=R.config(e, TODAY)["rows"][-1]["t"]))
        self.assertIn("🙌 Organiza: @utopian.getxo", R.caption(e, TODAY))
        self.assertEqual(R.entry(e, TODAY, "x")["tag"], "@utopian.getxo")
        self.assertLess(R.config(e, TODAY)["rows"][-1]["t"] + 1.5, R.T_END)  # con cinco filas también da tiempo
        from planes import instagram
        page = instagram.index_page([], {}, "hoy", [dict(R.entry(e, TODAY, "x"), file="reels/x.mp4")])
        self.assertIn("etiqueta a <b>@utopian.getxo</b>", page)

    def test_page(self):
        cfg = dict(R.config(ev("a"), TODAY), title="</script><script>alert(1)</script>")
        doc = R.page(cfg)
        self.assertNotIn("</script><script>alert", doc)                  # el texto va como dato, no como HTML
        self.assertIn("function setT(t)", doc)
        cfg = json.loads(doc.split("const C = ", 1)[1].split(";\nconst $", 1)[0].replace("<\\/", "</"))
        self.assertEqual(cfg["tag"], "⭐ PLAN DESTACADO")


if __name__ == "__main__":
    unittest.main()
