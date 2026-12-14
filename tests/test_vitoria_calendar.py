import unittest
from unittest.mock import patch

from planes import src_vitoria as vg


class CalendarTests(unittest.TestCase):
    def setUp(self):
        self.row = dict(titulo="Concierto", fechaInicio=vg.today().strftime("%Y%m%d"),
                        url=vg.ORIGIN + "/ficha", horaInicio="18:30", destinatario="Infantil",
                        idiomaCelebracion="eu", localizacion="Mendizorrotza")

    def test_details(self):
        page = """<li class="card-event__info-public">Infantil. Desde 2 años</li>
        <p>Precio: 5 €</p><a href="https://example.org/t">Compra de entradas</a>"""
        rows = [(self.row, False)] * 2 + [(dict(self.row, isCancelado=True, horaInicio="20:00"), False)]
        with patch.object(vg, "http_text", return_value=page) as get:
            result = vg.build_events(rows, print)
        get.assert_called_once()
        self.assertEqual(len(result), 1)
        event = result[0]
        self.assertEqual(event["time"], "18:30")
        self.assertEqual(event["price"], "5 €")
        self.assertEqual(event["tickets_url"], "https://example.org/t")
        self.assertIn("Desde 2 años. Euskera", event["description"])
        self.assertEqual(event["category"], "infantil")

    def test_missing_page(self):
        with patch.object(vg, "http_text", side_effect=TimeoutError):
            event, = vg.build_events([(self.row, False)], print)
        self.assertEqual(event["venue"], "Mendizorrotza")
        self.assertFalse(event["free"])

    def test_split(self):
        def response(more):
            return dict(actividades=dict(hayMasDatos=more, resultados=[self.row]), exposiciones=dict(resultados=[]))
        with patch.object(vg, "http_json", side_effect=[response(True), response(False), response(False)]) as get:
            rows = list(vg.calendar_rows(vg.today(), vg.today() + vg.timedelta(days=1), print))
        self.assertEqual(len(rows), 2)
        self.assertEqual(get.call_count, 3)

    def test_rss_fallback(self):
        with patch.object(vg, "http_json", side_effect=TimeoutError), patch.object(vg, "fetch_rss", return_value=[{}]):
            self.assertEqual(vg.fetch(lambda _: None), [{}])
