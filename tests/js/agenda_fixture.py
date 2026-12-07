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


def build_portada_site(tmp):
    """Copia site/ a tmp con una agenda pensada para probar la portada: una serie de 16 actos de la misma fuente y
    ciudad (Durangoko Azoka), 14 planes variados de España, 10 de Francia que empiezan antes (la mitad sin traducir),
    un plan que ya pasó, el mismo plan publicado por dos fuentes y dos destacados de pago. Todo empieza mañana (así ninguna hora «ya pasada»
    de hoy cambia el resultado). Devuelve {clave: id}."""
    skip = {"p", "e", "c", "t", "feeds", "boletin", "capturas", "ig", "data"}
    shutil.copytree(os.path.join(ROOT, "site"), tmp, ignore=lambda d, names: [n for n in names if d == os.path.join(ROOT, "site") and n in skip])
    t = date.today()
    d1, d2, d3, d4 = [(t + timedelta(days=k)).isoformat() for k in (1, 2, 3, 4)]
    desc = "Un plan de la agenda con su descripción completa, el horario, el precio y el enlace para saber más y reservar."
    evs, ids = [], {}

    def add(key, source, title, day, h, prov, city, cat, title_es=None, **kw):
        e = util.event(source, key, title, day, time=h, province_code=prov, city=city, venue="Sala " + key, lat=42.85, lon=-2.67,
                       category=cat, url="https://example.org/" + key, description=kw.pop("description", desc),
                       image="https://example.org/%s.jpg" % key, price="Gratis", free=True, **kw)
        if title_es:
            e["title_es"] = title_es
        evs.append(e)
        ids[key] = e["id"]
    for i in range(16):
        add("azoka%d" % i, "Open Data Euskadi", "Durangoko Azoka 2026: acto número %d" % i, d1, "10:%02d" % i, "48", "Durango", "charlas")
    spain = [("Ayuntamiento de Madrid", "28", "Madrid", "musica"), ("Ajuntament de Barcelona", "08", "Barcelona", "teatro"),
             ("Agenda Cultural de Andalucía", "41", "Sevilla", "exposiciones"), ("Ayuntamiento de Zaragoza", "50", "Zaragoza", "infantil"),
             ("Junta de Castilla y León", "47", "Valladolid", "escena"), ("Ayuntamiento de Vitoria-Gasteiz", "01", "Vitoria-Gasteiz", "gastro"),
             ("Agenda cultural de Catalunya", "17", "Girona", "cine")]
    for i in range(14):
        src, prov, city, cat = spain[i % len(spain)]
        add("es%d" % i, src, "Plan de %s número %d" % (city, i), d1, "19:%02d" % i, prov, city, cat)
    later = [(d2, "Ayuntamiento de Valencia", "46", "Valencia", "musica"), (d2, "Ayuntamiento de Málaga", "29", "Málaga", "teatro"),
             (d2, "Gobierno de Cantabria", "39", "Santander", "exposiciones"), (d2, "Xunta de Galicia", "15", "A Coruña", "infantil"),
             (d3, "Ayuntamiento de Oviedo", "33", "Oviedo", "escena"), (d3, "Ayuntamiento de Murcia", "30", "Murcia", "gastro"),
             (d3, "Consell de Mallorca", "07", "Palma", "cine"), (d4, "Ayuntamiento de Pamplona", "31", "Pamplona", "musica"),
             (d4, "Ayuntamiento de Logroño", "26", "Logroño", "teatro")]
    for i, (day, src, prov, city, cat) in enumerate(later):
        add("later%d" % i, src, "Plan de %s para otro día" % city, day, "18:%02d" % i, prov, city, cat)
    for i in range(10):
        prov, city = ("FR31", "Toulouse") if i % 2 else ("FR33", "Burdeos")
        add("fr%d" % i, "OpenAgenda " + city, "Concert de Noël numéro %d" % i, d1, "07:%02d" % i, prov, city, "musica",
            title_es=("Concierto de Navidad número %d" % i) if i < 5 else None)
    add("viejo", "Ayuntamiento de Madrid", "Plan que terminó ayer", (t - timedelta(days=2)).isoformat(), "18:00", "28", "Madrid", "musica",
        end=(t - timedelta(days=1)).isoformat())
    add("dupA", "Ayuntamiento de Bilbao", "Mercado de Navidad de Bilbao", d1, "11:00", "48", "Bilbao", "gastro")
    add("dupB", "Bilbao Kultura", "Mercado de Navidad de Bilbao", d1, "11:00", "48", "Bilbao", "gastro")
    add("finde", "Ayuntamiento de Madrid", "Plan del cuarto día en Madrid", d4, "12:00", "28", "Madrid", "infantil")
    # Dos destacados aprobados de pago (los únicos que salen en «⭐ Destacados»), el de más tarde primero en la lista
    for key in ("later4", "later0"):
        next(e for e in evs if e["id"] == ids[key])["featured"] = True
    payload = {"updated_at": util.stamp(), "from": t.isoformat(), "to": (t + timedelta(days=30)).isoformat(), "days": 30,
               "categories": [{"key": k, "name": n, "icon": i} for k, n, i in CATEGORIES],
               "provinces": [{"code": c, "name": n, "ccaa": a} for c, n, a in util.PROVINCIAS], "sources": []}
    from planes import rank  # noqa: E402
    events = static.default_order(evs)
    q = rank.qualities(events)
    static.write_data(os.path.join(tmp, "data"), dict(payload, events=rank.home_order(events, q)), q)
    return ids
