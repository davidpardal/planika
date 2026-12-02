# -*- coding: utf-8 -*-
"""Cuentas y copia en la nube (site/sync.js + supabase/migrations): comprobaciones estáticas y, si hay Node, las
pruebas de sincronización contra un Supabase simulado (tests/js/sync.test.mjs). La prueba del SQL en un Postgres
real (tests/js/sql_check.mjs, con PGlite) y la de navegador (tests/js/e2e_cuentas.py) se lanzan a mano."""
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding="utf-8") as fh:
        return fh.read()


class TestCuentas(unittest.TestCase):
    def test_home_loads_sync_before_app(self):
        index = read("site", "index.html")
        self.assertLess(index.index('src="sync.js'), index.index('src="app.js'))
        for el in ('id="acctDlg"', 'id="cloudLine"', 'id="planHist"', 'data-menu="acct"'):
            self.assertIn(el, index)

    def test_sync_only_uses_the_public_key(self):
        js = read("site", "sync.js")
        self.assertIn("sb_publishable_", js)
        self.assertNotRegex(js, r"service_role|sb_secret_")
        self.assertIn("PlanikaSync", read("site", "app.js"))

    def test_plan_limits_match_everywhere(self):
        """El tope de cada plan es el mismo en la web (avisa al llegar), en sync.js y en el servidor (_user_plan_valid)."""
        app = re.search(r"PLAN_MAX = \{ i: (\d+), o: (\d+) \}", read("site", "app.js"))
        sync = re.search(r"LIMIT = \{ i: (\d+), o: (\d+) \}", read("site", "sync.js"))
        sql = read("supabase", "migrations", "20261202080246_cuentas_mis_planes.sql")
        srv = (re.search(r"p->'i', '\[\]'::jsonb\)\) <= (\d+)", sql).group(1), re.search(r"p->'o', '\[\]'::jsonb\)\) <= (\d+)", sql).group(1))
        self.assertTrue(app and sync)
        self.assertEqual(app.groups(), sync.groups())
        self.assertEqual(app.groups(), srv)
        # y la web ya no deja pasar del tope: avisa
        self.assertIn("p.i.length >= PLAN_MAX.i", read("site", "app.js"))
        self.assertIn("plan.o.length >= PLAN_MAX.o", read("site", "app.js"))

    def test_migrations_keep_anonymous_users(self):
        sql = read("supabase", "migrations", "20261202080246_cuentas_mis_planes.sql")
        # la limpieza de «altas sin confirmar» no debe borrar a quien usa Planika sin correo
        self.assertRegex(sql, r"planika-limpiar-sin-confirmar[\s\S]*is_anonymous = false")
        self.assertIn("enable row level security", sql)
        self.assertNotRegex(sql.lower(), r"grant [^;]*(insert|update|delete)[^;]*user_plan")  # se escribe solo con funciones
        names = sorted(os.listdir(os.path.join(ROOT, "supabase", "migrations")))
        self.assertEqual(names, sorted(names, key=lambda n: n.split("_")[0]))
        self.assertTrue(all(re.match(r"^\d{14}_[a-z_]+\.sql$", n) for n in names), names)

    def test_privacy_page_explains_the_account(self):
        from planes import legal
        page = legal.privacy_page({"nombre": "", "nif": "", "domicilio": "", "email": "hola@example.com"})
        self.assertIn('id="cuenta"', page)
        self.assertIn("cuenta anónima", page)
        self.assertIn("planika_auth", page)

    @unittest.skipUnless(shutil.which("node"), "sin Node")
    def test_sync_against_mock_supabase(self):
        r = subprocess.run(["node", "--test", "--test-timeout=20000", os.path.join(ROOT, "tests", "js", "sync.test.mjs")],
                           capture_output=True, text=True, timeout=180)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
