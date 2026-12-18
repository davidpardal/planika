# -*- coding: utf-8 -*-
"""Panel de administración (site/panel.html + panel.js, supabase/panel.sql, función panel-visitas).

- Comprobaciones estáticas: página privada (noindex, fuera del sitemap, sin analítica), solo la clave pública, sin
  diálogos del navegador, la función no lleva secretos y todos los sitios usan el mismo tope de 20 de lanzamiento.
- La función de Analytics con Node (tests/js/panel_visitas.test.mjs, sin salir a internet).
- El panel en Chromium contra el Supabase simulado (tests/js/e2e_panel.py). Como test_planes_integridad: en cada PR
  con PLANIKA_REQUIRE_BROWSER=1 falla si no hay navegador; en la actualización diaria se salta.
El SQL se prueba en un Postgres de verdad (PGlite) con tests/js/sql_panel.mjs.
"""
import os
import re
import shutil
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_planes_integridad import chromium_ok  # noqa: E402


def read(*p):
    with open(os.path.join(ROOT, *p), encoding="utf-8") as fh:
        return fh.read()


class TestPanelEstatico(unittest.TestCase):
    def test_page_is_private(self):
        html = read("site", "panel.html")
        self.assertIn('<meta name="robots" content="noindex,nofollow">', html)
        self.assertIn('src="panel.js"', html)
        for bad in ("gtag", "googletagmanager", "consent.js", "app.js", "sync.js"):
            self.assertNotIn(bad, html, "el panel no carga " + bad)
        sitemap_lines = [l for l in read("planes", "publish.py").splitlines() if "entries.append" in l]
        self.assertFalse([l for l in sitemap_lines if "panel" in l], "el panel no va al sitemap")
        self.assertNotIn("panel", read("planes", "seo.py"))

    def test_only_public_key_and_no_browser_dialogs(self):
        js = read("site", "panel.js")
        self.assertIn("sb_publishable_", js)
        self.assertNotRegex(js, r"service_role|sb_secret_")
        self.assertNotRegex(js, r"\b(confirm|alert|prompt)\(", "confirmaciones dentro de la página, nunca diálogos")
        self.assertIn("is_admin", js)
        self.assertIn("admin_decide", js)

    def test_no_admin_emails_in_the_public_repo(self):
        """El repositorio es público: quién tiene acceso se decide en Supabase (tabla admins), no aquí."""
        sql = re.sub(r"^--.*$", "", read("supabase", "panel.sql"), flags=re.M)
        self.assertNotRegex(sql, r"insert into public\.admins")
        self.assertNotRegex(sql, r"[\w.+-]+@[\w-]+\.[a-z]{2,}")
        js = read("site", "panel.js")
        self.assertIn("create_user: false", js, "el panel no crea cuentas")
        self.assertNotRegex(js, r"create_user: true")

    def test_contacts_are_private_and_without_emails_in_the_repo(self):
        """Pestaña «Contactos»: los datos se cargan en Supabase desde fuera; aquí solo el esquema, cerrado a todos."""
        for f in (("supabase", "contactos.sql"), ("supabase", "migrations", "20261209090000_panel_contactos.sql"),
                  ("supabase", "migrations", "20261214120000_panel_contactos_embudo.sql")):
            sql = read(*f)
            self.assertNotRegex(re.sub(r"^--.*$", "", sql, flags=re.M), r"[\w.+-]+@[\w-]+\.[a-z]{2,}", "sin correos: el repositorio es público")
            if "embudo" not in f[-1]:  # la del embudo solo añade columnas a la tabla ya cerrada
                self.assertIn("enable row level security", sql)
                self.assertIn("revoke all on public.outreach_contacts from anon, authenticated", sql)
            self.assertIn("perform public._admin_only()", sql)
            self.assertIn("revoke all on function public.admin_outreach() from public, anon", sql)
        self.assertIn("rpc('admin_outreach')", read("site", "panel.js"))
        self.assertIn('data-tab="contactos"', read("site", "panel.html"))
        self.assertIn("contactos.sql", read("tests", "js", "sql_panel.mjs"))

    def test_function_has_no_secrets(self):
        d = os.path.join(ROOT, "supabase", "functions", "panel-visitas")
        for fn in os.listdir(d):
            src = read("supabase", "functions", "panel-visitas", fn)
            self.assertNotIn("BEGIN PRIVATE KEY", src)
            self.assertNotRegex(src, r"sb_secret_|service_role")
        self.assertIn("Deno.env.get('GA_SERVICE_ACCOUNT')", read("supabase", "functions", "panel-visitas", "index.ts"))
        self.assertIn("rpc/is_admin", read("supabase", "functions", "panel-visitas", "ga.mjs"))

    def test_launch_rule_and_offer_everywhere(self):
        sql = read("supabase", "panel.sql")
        self.assertRegex(sql, r"greatest\(0, 20 - ")
        self.assertRegex(sql, r"< 20 or ")
        self.assertIn("LAUNCH = 20", read("tests", "js", "mock_supabase.mjs"))
        # Lo público ya no habla de «los 20 primeros» (envíos antiguos): destacar un evento es gratis hasta nueva fecha.
        self.assertIn("gratis hasta nueva fecha", read("planes", "publish.py"))
        self.assertIn("gratis hasta nueva fecha", read("site", "promociona-tu-evento.html"))
        self.assertIn("no tiene coste hasta nueva fecha", read("site", "aviso-legal.html"))
        for f in (("planes", "publish.py"), ("site", "promociona-tu-evento.html"), ("site", "aviso-legal.html"),
                  ("supabase", "correos_organizadores.sql")):
            self.assertNotIn("20 primeros eventos aprobados", read(*f))

    def test_notification_email_points_to_panel(self):
        self.assertIn("https://planikaapp.com/panel.html", read("supabase", "aviso_envios.sql"))
        self.assertFalse(os.path.exists(os.path.join(ROOT, "tools", "organizadores.py")), "el flujo de issues/PR ya no existe")
        self.assertFalse(os.path.exists(os.path.join(ROOT, ".github", "workflows", "organizadores.yml")))

    def test_confirmation_email_is_tested_and_announced(self):
        self.assertIn("node sql_correos.mjs", read(".github", "workflows", "pruebas.yml"))
        sql = read("supabase", "correos_organizadores.sql")
        self.assertIn("David y Ion", sql)
        self.assertIn("https://planikaapp.com/email-logo.png", sql)
        self.assertTrue(os.path.exists(os.path.join(ROOT, "site", "email-logo.png")), "el logotipo de la firma está publicado")
        self.assertIn("https://www.instagram.com/planikaapp/", sql)
        for page in (read("planes", "publish.py"), read("site", "promociona-tu-evento.html")):
            self.assertIn("Te llega un correo de confirmación", page)
            self.assertIn("Tu envío está en revisión", page)
        self.assertIn("correo automático de confirmación", read("site", "privacidad.html"))
        self.assertIn("otro con el enlace cuando se publica", read("site", "privacidad.html"))
        for page in (read("planes", "publish.py"), read("site", "promociona-tu-evento.html")):
            self.assertIn("Te avisamos por correo con el enlace", page)
        wf = read(".github", "workflows", "update.yml")
        self.assertIn("python3 tools/avisar_publicados.py", wf)
        self.assertRegex(wf, r"avisar-organizadores:\n    needs: deploy")
        job = wf[wf.index("avisar-organizadores:"):wf.index("python3 tools/avisar_publicados.py")]
        self.assertIn("pip install -r requirements.txt", job, "planes/ necesita las dependencias (requests…)")

    def test_hourly_publish_only_reads_public_data(self):
        wf = read(".github", "workflows", "aprobados.yml")
        self.assertIn("submissions_changed_at", wf)
        self.assertIn("gh workflow run update.yml", wf)
        self.assertNotRegex(wf, r"service_role|sb_secret_")
        self.assertIn('PLANIKA_ORGANIZADORES_SUPABASE: "1"', read(".github", "workflows", "update.yml"))


class TestPanelVisitas(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "sin Node")
    def test_function_with_node(self):
        # --test-reporter=tap: el formato de salida no depende de la versión de Node (en update.yml sale otro)
        r = subprocess.run(["node", "--test", "--test-reporter=tap", "--test-timeout=20000", os.path.join(ROOT, "tests", "js", "panel_visitas.test.mjs")],
                           capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])
        self.assertRegex(r.stdout, r"# pass [1-9]\d*")
        self.assertRegex(r.stdout, r"# fail 0")


class TestPanelNavegador(unittest.TestCase):
    def test_panel_in_chromium(self):
        if not chromium_ok():
            if os.environ.get("PLANIKA_REQUIRE_BROWSER"):
                self.fail("PLANIKA_REQUIRE_BROWSER: hace falta Playwright con Chromium y Node")
            self.skipTest("sin Playwright con Chromium o sin Node")
        r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "js", "e2e_panel.py")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-4000:] + r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
