"""Motor de planes hechos («Hazme un plan», site/motor.js): sus pruebas en Node (tests/js/motor.test.mjs), cómo lo carga
la web y que lo que guarda sea un plan normal de «Mis planes». La prueba en Chromium está en test_hazme.py."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from planes import static  # noqa: E402


def read(*p):
    with open(os.path.join(ROOT, *p), encoding="utf-8") as fh:
        return fh.read()


class TestMotor(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "sin Node")
    def test_engine_in_node(self):
        r = subprocess.run(["node", "--test", os.path.join(ROOT, "tests", "js", "motor.test.mjs")], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])

    def test_engine_is_pure(self):
        """El motor no toca la página ni guarda nada: solo recibe planes y devuelve opciones."""
        js = read("site", "motor.js")
        for bad in ("document.", "localStorage", "sessionStorage", "fetch(", "XMLHttpRequest", "Math.random"):
            self.assertNotIn(bad, js, bad)

    def test_home_loads_engine_before_app_with_version(self):
        index = read("site", "index.html")
        self.assertLess(index.index('src="motor.js'), index.index('src="app.js'))
        with tempfile.TemporaryDirectory() as tmp:
            with open(os.path.join(tmp, "index.html"), "w", encoding="utf-8") as fh:
                fh.write('<script defer src="motor.js"></script><script defer src="app.js"></script>')
            for name in ("motor.js", "app.js"):
                with open(os.path.join(tmp, name), "w") as fh:
                    fh.write(name)
            static.stamp_index(tmp)
            with open(os.path.join(tmp, "index.html"), encoding="utf-8") as fh:
                self.assertRegex(fh.read(), r'src="motor\.js\?v=[0-9a-f]{10}"')

    def test_saves_a_normal_plan(self):
        """Plan nuevo: se guarda con cleanPlan como cualquier plan ([[id, día]], sin planes propios inventados), sin
        recortar nada y, si el navegador no lo guarda, se deshace."""
        app = read("site", "app.js")
        fn = lambda name: re.search(r"function %s\([^)]*\) \{(.*?)\n  \}" % name, app, re.S).group(1)
        self.assertIn("items.push([it.id, d.day])", fn("expItems"))
        new = fn("expSaveNew")
        self.assertIn("addPlan(cleanPlan({ n: name, i: items, o: [] }))", new)
        self.assertIn("makeRoom()", new)
        self.assertIn("items.length > PLAN_MAX.i", new)
        self.assertNotIn(".slice(0, PLAN_MAX", new)  # nunca se recorta en silencio
        self.assertIn("if (!savePlan()) {", new)
        self.assertIn("store.p = store.p.filter(function (q) { return q !== p; })", new)
        self.assertNotIn("estEnd", new)  # las horas de fin estimadas no se guardan

    def test_add_to_existing_plan_only_appends(self):
        """Plan que ya existe: solo se añaden planes de la agenda al final; nombre, planes propios y compartir no se
        tocan; se vuelve a comprobar al confirmar; y si no se guarda, vuelve a como estaba."""
        app = read("site", "app.js")
        add = re.search(r"function expAddTo\(id\) \{(.*?)\n  \}", app, re.S).group(1)
        self.assertIn("var pv = expPreview(p, op);", add)
        self.assertIn("expPvKey(pv) !== exp.save.pv", add)
        self.assertIn("planOver(p) || pv.full || !pv.add.length", add)
        self.assertIn("p.i = before.concat(pv.add);", add)
        self.assertIn("p.i = before; setActive(prev); savePlan();", add)
        for bad in ("p.o =", "p.o.push", "p.n =", "p.s =", "p.lk", ".slice(0, PLAN_MAX"):
            self.assertNotIn(bad, add, bad)
        self.assertIn("function persist() {", app)
        self.assertIn("return ok;", re.search(r"function savePlan\(\) \{(.*?)\n  \}", app, re.S).group(1))

    def test_entry_points_only_with_engine(self):
        index, app = read("site", "index.html"), read("site", "app.js")
        self.assertIn('data-menu="hazme" class="sm-hazme" hidden', index)
        self.assertIn('id="plansHazme" hidden', index)
        self.assertIn("if (p.get('hazme') && MOTOR) openExp();", app)


if __name__ == "__main__":
    unittest.main()
