"""Datos de prueba de la agenda visual de Mi Plan: unos planes reales de Vitoria con coordenadas, una exposición de
varios días, una obra con dos funciones y planes propios con y sin hora de fin. Lo usan e2e_agenda.py y las capturas.
"""
import json
import os
import shutil
import sys
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from planes import static, util  # noqa: E402
from planes.classify import CATEGORIES  # noqa: E402


def days():
    """Sábado que viene (d0), domingo (d1), lunes libre (d2) y martes (d3)."""
    t = date.today()
    d0 = t + timedelta(days=(5 - t.weekday()) % 7 or 7)
    return [(d0 + timedelta(days=k)).isoformat() for k in range(4)]


def build_agenda_site(tmp):
    """Copia site/ a tmp con los datos de prueba. Devuelve {clave: id del evento}."""
    skip = {"p", "e", "c", "t", "feeds", "boletin", "capturas", "ig", "data"}
    shutil.copytree(os.path.join(ROOT, "site"), tmp, ignore=lambda d, names: [n for n in names if d == os.path.join(ROOT, "site") and n in skip])
    d0, d1, d2, d3 = days()
    end = (date.fromisoformat(d0) + timedelta(days=20)).isoformat()
    spec = [  # clave, título, día, hora, sitio, lat, lon, categoría, extra
        ("mercado", "Mercado de artesanía", d0, "11:00", "Plaza de los Fueros", 42.84671, -2.67163, "gastro", {}),
        ("catedral", "Visita a la Catedral de Santa María", d0, "12:00", "Catedral de Santa María", 42.85102, -2.67272, "naturaleza", {}),
        ("concierto", "Concierto de Navidad", d0, "19:00", "Teatro Principal", 42.84578, -2.67281, "musica", {}),
        ("jazz", "Jam session de jazz", d0, "19:15", "Jimmy Jazz", 42.85300, -2.68300, "musica", {}),
        ("belenes", "Exposición de belenes", d0, "", "Montehermoso", 42.84950, -2.67480, "exposiciones", {"end": end}),
        ("cascanueces", "El Cascanueces", d1, "18:00", "Teatro Principal", 42.84578, -2.67281, "teatro", {}),
    ]
    evs, ids = [], {}
    for i, (k, title, d, h, venue, lat, lon, cat, extra) in enumerate(spec):
        e = util.event("Agenda de prueba", "ag%d" % i, title, d, time=h, province_code="01", city="Vitoria-Gasteiz",
                       venue=venue, lat=lat, lon=lon, category=cat, url="https://example.org/ag%d" % i, **extra)
        if k == "cascanueces":  # dos funciones: domingo y martes
            e["sessions"] = [d1, d3]
            e["end"] = d3
        evs.append(e)
        ids[k] = e["id"]
    t = date.today()
    payload = {"updated_at": util.stamp(), "from": t.isoformat(), "to": (t + timedelta(days=30)).isoformat(), "days": 30,
               "categories": [{"key": k, "name": n, "icon": i} for k, n, i in CATEGORIES],
               "provinces": [{"code": c, "name": n, "ccaa": a} for c, n, a in util.PROVINCIAS], "sources": [],
               "events": static.default_order(evs)}
    static.write_data(os.path.join(tmp, "data"), payload)
    return ids


def agenda_plan(ids, pid="p1"):
    """Un puente en Vitoria: sábado lleno, domingo tranquilo, lunes libre y martes con cena."""
    d0, d1, d2, d3 = days()
    return {"id": pid, "n": "Puente en Vitoria",
            "i": [[ids["mercado"], d0], [ids["catedral"], d0], [ids["concierto"], d0], [ids["jazz"], d0],
                  [ids["belenes"], d0], [ids["cascanueces"], d1]],
            "o": [{"id": "o1", "d": d0, "t": "14:00", "f": "16:00", "x": "Comer en el Toloño"},
                  {"id": "o2", "d": d1, "t": "10:30", "x": "Brunch en casa"},
                  {"id": "o3", "d": d3, "t": "21:00", "f": "23:30", "x": "Cena con amigos"}]}


def seed_script(store, extra=""):
    """Script de arranque que deja store en localStorage la primera vez (luego respeta lo que haga la página)."""
    seed = "".join("localStorage.setItem(%s, %s);" % (json.dumps(k), json.dumps(v if isinstance(v, str) else json.dumps(v)))
                   for k, v in store.items())
    return ("try { if (!sessionStorage.seeded) { %s sessionStorage.seeded = 1; }"
            " localStorage.setItem('planika_analytics_consent', 'rejected'); %s } catch (e) {}" % (seed, extra))
