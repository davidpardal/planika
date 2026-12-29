#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Descarga las agendas públicas, normaliza los eventos y genera los datos de la web (site/data/).

Uso:
    python3 fetch_events.py                 # próximos 180 días, todas las fuentes
    python3 fetch_events.py --days 90       # horizonte de 90 días
    python3 fetch_events.py --sources madrid,euskadi
    python3 fetch_events.py --rebuild       # sin descargar: regenera la web desde events.json y mezcla data/curated.json y data/destacados.json
"""
import argparse
import importlib
import json
import os
import sys
import time
from datetime import date, datetime, timedelta

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)

# El estado completo de eventos vive fuera de site/ (en data/, junto a health.json):
# es un archivo interno del pipeline y no debe publicarse en la web (pesa ~9 MB).
EVENTS_FILE = os.path.join(ROOT, "data", "events.json")

from planes import boletin, classify, llm, partidos, publish, quality, rank, salas, static, util  # noqa: E402
from planes.classify import CATEGORIES  # noqa: E402
from planes.util import PROVINCIAS, iso, norm, today  # noqa: E402

SOURCES = ["madrid", "esmadrid", "barcelona", "diba", "euskadi", "catalunya", "cyl", "gva", "malaga", "andalucia", "aaiicc", "clm",
           "galicia", "zaragoza", "cartagena", "murcia", "vitoria", "jimmyjazz", "tribe", "municipios", "tenerife_deporte", "deporte_pro", "sportsdb",
           "ticketmaster", "burdeos", "toulouse", "gijon", "vigo", "organizadores", "destacados", "curated"]


def load_dotenv(path):
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def log(msg):
    print("[%s] %s" % (datetime.now().strftime("%H:%M:%S"), msg), flush=True)


RETRY_WAIT = 120  # segundos mínimos entre el primer fallo de una fuente y su segundo intento


def transient(exc):
    """Corte de red o error del servidor (5xx, 429): vale la pena volver a intentarlo más tarde."""
    import requests
    if isinstance(exc, (requests.ConnectionError, requests.Timeout, requests.exceptions.ChunkedEncodingError)):
        return True
    resp = getattr(exc, "response", None)
    return isinstance(exc, requests.HTTPError) and resp is not None and (resp.status_code >= 500 or resp.status_code == 429)


def load_previous(path):
    """Eventos de la ejecución anterior agrupados por fuente, para cubrir fallos puntuales."""
    out = {"by_source": {}, "date": ""}
    try:
        with open(path, encoding="utf-8") as fh:
            prev = json.load(fh)
    except (OSError, ValueError):
        return out
    for e in prev.get("events", []):
        out["by_source"].setdefault(e.get("source", ""), []).append(e)
    out["date"] = (prev.get("downloaded_at") or prev.get("updated_at") or "")[:10]
    return out


def recover_events(previous, affected, fresh, first, last, excluded=()):
    """Solo fichas aún vigentes de fuentes fallidas, sin reiniciar su antigüedad en cada ejecución."""
    ids = {e["id"] for e in fresh}.union(excluded)
    reused = []
    for source in affected:
        for e in previous["by_source"].get(source, []):
            if e["id"] in ids or e["end"] < iso(first) or e["start"] > iso(last):
                continue
            stamp = e.get("reused_from") or previous["date"]
            try:
                age = (first - date.fromisoformat(stamp)).days
            except (TypeError, ValueError):
                continue
            if 0 <= age <= 7:
                reused.append(dict(e, reused_from=stamp))
                ids.add(e["id"])
    return reused


def apply_eslava_correction(events, first, last=None):
    """Reúne la ficha de esMADRID y el envío de la productora bajo la URL original."""
    original_id, submission_id = "7ee7609faf4c16", "b5d1929418c5d6"
    sessions = ["2026-12-27", "2027-01-02", "2027-01-03", "2027-01-04"]
    start, end = sessions[0], sessions[-1]
    matches = [
        e for e in events
        if e["id"] in (original_id, submission_id) and "2026-12-01" <= e["start"] <= end
    ]
    for e in matches:
        events.remove(e)
    if end < iso(first) or (last and start > iso(last)):
        return
    e = next((e for e in matches if e["id"] == submission_id), matches[0] if matches else None)
    if e is None:
        e = util.event("Teatro Eslava", original_id, "Los Reyes Magos y las Cartas Perdidas", start,
                       province_code="28", city="Madrid", category="infantil")
    e.update(
        id=original_id, start=start, end=end, time="", sessions=sessions,
        source="Teatro Eslava", venue="Teatro Eslava", address="Calle del Arenal, 11",
        url="https://www.losreyesmagosylascartasperdidas.es/",
        image="https://teatroeslava.com/wp-content/uploads/2026/12/Los-Reyes-Magos-y-las-Cartas-Perdidas-1.jpg",
        price="Desde 14,90 €", free=False,
        tickets_url="https://feverup.com/m/853394",
        description="Teatro musical interactivo para toda la familia en Teatro Eslava. "
                    "El 27 de diciembre hay funciones a las 13:00 y 18:00. "
                    "El 2, 3 y 4 de enero hay funciones a las 11:00, 13:00, 16:00 y 18:00. "
                    "Consulta la disponibilidad en el enlace de entradas.",
    )
    e.pop("reused_from", None)
    events.append(e)


def collect_events(mod, evs, previous, first, last, affected=None, excluded=()):
    """Una agenda vacía válida no es un fallo. El resto de fuentes conserva su política anterior."""
    kept = [e for e in evs if e["end"] >= iso(first) and e["start"] <= iso(last)]
    names = getattr(mod, "SOURCE_NAMES", None) or [mod.NAME]
    if affected is None:
        present = {e["source"] for e in kept}
        affected = [] if getattr(mod, "EMPTY_IS_VALID", False) else [n for n in names if n not in present]
    reused = recover_events(previous, [n for n in names if n in affected], evs, first, last, excluded)
    return kept + reused


def dedupe(events):
    """Une el mismo plan repetido: mismo título, día y provincia, y además misma localidad y sala compatible
    (la misma, o una de las dos fuentes no la da). Se queda el destacado o, a igualdad de prioridad, el más completo. Se rellenan sus huecos (entradas,
    imagen, hora, descripción…) con los del otro, para no perder enlaces. El mismo título el mismo día en otra
    localidad u otra sala es otro plan (los «Cuentacuentos» de cada biblioteca, una exposición en dos sedes).
    Devuelve (planes, unidos, mismos títulos que se dejan separados por estar en otro sitio)."""
    groups = {}
    for i, ev in enumerate(events):
        groups.setdefault((norm(ev["title"])[:60], ev["start"], ev["province_code"]), []).append(i)
    drop, apart = set(), 0
    for idxs in groups.values():
        if len(idxs) < 2:
            continue
        reps = []
        for i in sorted(idxs, key=lambda i: (util.featured_priority(events[i]), _score(events[i])), reverse=True):
            for r in reps:
                if _same_spot(events[r], events[i]):
                    _fill(events[r], events[i])
                    drop.add(i)
                    break
            else:
                apart += 1 if reps else 0
                reps.append(i)
    return [e for i, e in enumerate(events) if i not in drop], len(drop), apart


def _score(ev):
    return sum(1 for k in ("tickets_url", "image", "time", "venue", "description", "price") if ev.get(k))


def _same_spot(a, b):
    """Misma localidad (o una de las dos sin localidad) y sala compatible."""
    ca, cb = norm(a.get("city")), norm(b.get("city"))
    return (not ca or not cb or ca == cb) and _same_place(a, b)


def _fill(keep, lose, keys=None):
    for k in keys or _FILL:
        if not keep.get(k) and lose.get(k):
            keep[k] = lose[k]


# Palabras que no distinguen un plan de otro al comparar títulos de fuentes distintas
_TITLE_STOP = set("""entradas entrada sala en de del la el los las y con a al por para gira tour concierto
    presenta presentacion fin nuevo nueva show ciclo zikloa cicle vol enero febrero marzo abril mayo junio julio agosto septiembre
    octubre noviembre diciembre""".split())
_FILL = ("lat", "lon", "image", "description", "tickets_url", "price", "time", "address", "url",
         "featured", "instagram")


def _title_words(e):
    venue = set(norm(e.get("venue")).split()) | set(norm(e.get("city")).split())
    return {w for w in norm(e["title"]).split() if len(w) > 1 and not w.isdigit() and w not in _TITLE_STOP and w not in venue}


def _richness(e):
    return sum(1 for k in ("tickets_url", "image", "time", "venue", "description", "price", "lat") if e.get(k))


def dedupe_venue(events):
    """Une el mismo plan publicado por dos fuentes con títulos distintos (la web de la sala y la agenda de
    Euskadi: «Bengo & Tatta» y «BENGO + TATTA (Jimmy Jazz Gasteiz)»): mismo día, provincia, localidad y
    sala, y casi las mismas palabras. Solo entre fuentes distintas: dentro de una fuente, dos planes
    parecidos el mismo día en la misma sala son planes distintos (dos niveles de un mismo taller).
    Primero los destacados, después la ficha más completa. Devuelve (planes, número unido)."""
    from itertools import combinations
    groups = {}
    for i, e in enumerate(events):
        v = norm(e.get("venue"))
        if v:
            groups.setdefault((e["start"], e["province_code"], norm(e.get("city")), v), []).append(i)
    drop = set()
    for idxs in groups.values():
        for a, b in combinations(idxs, 2):
            ea, eb = events[a], events[b]
            if a in drop or b in drop or ea.get("source") == eb.get("source"):
                continue
            wa, wb = _title_words(ea), _title_words(eb)
            if not wa or not wb:
                continue
            common = len(wa & wb)
            # Las palabras del título más corto están casi todas en el otro (el largo suele añadir teloneros o gira)
            if common / min(len(wa), len(wb)) >= 0.75:
                rank_a = (util.featured_priority(ea), _richness(ea))
                rank_b = (util.featured_priority(eb), _richness(eb))
                keep, lose = (a, b) if rank_a >= rank_b else (b, a)
                _fill(events[keep], events[lose])
                drop.add(lose)
    return [e for i, e in enumerate(events) if i not in drop], len(drop)


def _same_place(a, b):
    """Misma sala o, si una fuente no la da, se acepta (la localidad ya coincide)."""
    va, vb = _venue_words(a), _venue_words(b)
    return not va or not vb or bool(va & vb)


_VENUE_STOP = set("centro civico cultural casa de del la el los las sala teatro auditorio biblioteca museo municipal kultur etxea".split())


def _venue_words(e):
    city = set(norm(e.get("city")).split())  # «Matadero Madrid» y «MAD (Madrid Artes Digitales)» no coinciden por «Madrid»
    return {w for w in norm(e.get("venue")).split() if len(w) > 2 and w not in _VENUE_STOP and w not in city}


# Tipo de plan y temporada: no bastan para decir que dos títulos son el mismo plan
_TYPES = set("""taller talleres tailerra exposicion exposiciones exposicio exposicions erakusketa visita visitas visites guiada
    guiadas guiades bisita concert concerts kontzertua espectacle espectaculo espectaculos ikuskizuna festival festivales fira
    feria ferias azoka festa fiesta fiestas jaia obra teatre teatro antzerkia cine cinema zinema mostra muestra jornada jornadas
    curso curs ikastaroa conferencia conferencies hitzaldia cuentacuentos contacontes ipuin""".split())
_GENERIC = _TYPES | set("""actividad activitat jarduera familiar familia infantil musica musical navidad nadal gabon eguberri
    reyes reis magos carnaval inauteriak halloween olentzero nochevieja cap any ano""".split())


def _days(e):
    try:
        return (datetime.strptime(e["end"], "%Y-%m-%d") - datetime.strptime(e["start"], "%Y-%m-%d")).days
    except (TypeError, ValueError):
        return 0


def dedupe_overlap(events):
    """Une el mismo plan publicado por dos fuentes con fechas que se solapan: Open Data Euskadi da una
    exposición del 25 sep al 31 dic y el Ayuntamiento de Vitoria la publica solo el 28 nov, o la agenda de
    Cataluña empieza una exposición el 1 sep y la de Barcelona el 19. Mismo título (o casi: 60 % de palabras
    en común y al menos dos), misma provincia y localidad, sala compatible y fuentes distintas: dentro de una
    misma fuente, el mismo título en fechas solapadas son grupos u horarios distintos (talleres de Barcelona).
    Primero los destacados, después el de más días o el más completo. Devuelve (planes, número unido)."""
    from itertools import combinations
    groups = {}
    for i, e in enumerate(events):
        if e.get("subtype") == "Permanente":
            continue
        groups.setdefault((e["province_code"], norm(e.get("city"))), []).append(i)
    drop = set()
    for idxs in groups.values():
        if len(idxs) < 2:
            continue
        words = {i: _title_words(events[i]) for i in idxs}
        spec = {i: words[i] - _GENERIC for i in idxs}
        # Solo se comparan los que comparten alguna palabra del título
        by_word = {}
        for i in idxs:
            for w in spec[i]:
                by_word.setdefault(w, []).append(i)
        seen = set()
        for bucket in by_word.values():
            if len(bucket) > 200:  # palabra demasiado común en esa localidad para servir de pista
                continue
            for a, b in combinations(bucket, 2):
                if (a, b) in seen:
                    continue
                seen.add((a, b))
                ea, eb = events[a], events[b]
                if a in drop or b in drop or ea.get("source") == eb.get("source"):
                    continue
                if ea["start"] > eb["end"] or eb["start"] > ea["end"]:
                    continue
                # Las palabras que distinguen («Hip-hop», «Picasso»), no las del tipo de plan («Taller», «Exposició»)
                sa, sb = spec[a], spec[b]
                same = norm(ea["title"]) == norm(eb["title"])
                if not same and (min(len(words[a]), len(words[b])) < 2 or len(sa & sb) / len(sa | sb) < 0.6):
                    continue
                # «Taller per a nadons» y «Concert per a nadons»: cada uno dice un tipo de plan distinto
                ta, tb = words[a] & _TYPES, words[b] & _TYPES
                if ta and tb and not ta & tb:
                    continue
                if not _same_place(ea, eb):
                    continue
                da, db = _days(ea), _days(eb)
                rank_a = (util.featured_priority(ea), da, _richness(ea))
                rank_b = (util.featured_priority(eb), db, _richness(eb))
                keep, lose = (a, b) if rank_a >= rank_b else (b, a)
                for k in _FILL + ("venue",):
                    # La hora de un día suelto no es la de toda la temporada
                    if k == "time" and da != db:
                        continue
                    if not events[keep].get(k) and events[lose].get(k):
                        events[keep][k] = events[lose][k]
                drop.add(lose)
    return [e for i, e in enumerate(events) if i not in drop], len(drop)


def dedupe_same_words(events):
    """Une el mismo plan de dos fuentes cuyos títulos solo cambian en artículos, preposiciones o el nombre de la
    localidad («Fira de Nadal a Mataró» y «Fira de Nadal de Mataró»): mismas palabras (al menos dos), misma
    provincia y localidad, fechas que se solapan, las dos con sala y salas compatibles. Lo que dedupe_overlap no
    compara porque, quitando el tipo de plan («fira», «nadal»), no queda ninguna palabra que distinga.
    Devuelve (planes, número unido)."""
    groups = {}
    for i, e in enumerate(events):
        if e.get("subtype") == "Permanente" or not e.get("venue"):
            continue
        w = _title_words(e)
        if len(w) >= 2:
            groups.setdefault((e["province_code"], norm(e.get("city")), frozenset(w)), []).append(i)
    drop = set()
    for idxs in groups.values():
        for x in range(len(idxs)):
            for y in range(x + 1, len(idxs)):
                a, b = idxs[x], idxs[y]
                ea, eb = events[a], events[b]
                if a in drop or b in drop or ea.get("source") == eb.get("source"):
                    continue
                if ea["start"] > eb["end"] or eb["start"] > ea["end"] or not _same_place(ea, eb):
                    continue
                da, db = _days(ea), _days(eb)
                rank_a = (util.featured_priority(ea), da, _richness(ea))
                rank_b = (util.featured_priority(eb), db, _richness(eb))
                keep, lose = (a, b) if rank_a >= rank_b else (b, a)
                _fill(events[keep], events[lose], [k for k in _FILL if k != "time" or da == db])
                drop.add(lose)
    return [e for i, e in enumerate(events) if i not in drop], len(drop)


def fill_venue_coords(events):
    """Planes sin coordenadas en una sala que otra fuente ya sitúa en el mapa (misma provincia, localidad y
    nombre de sala): se toman de ahí. Devuelve cuántos se han completado."""
    known = {}
    for e in events:
        if e.get("lat") is not None and e.get("lon") is not None and e.get("venue"):
            known.setdefault((e["province_code"], norm(e.get("city")), norm(e["venue"])), (e["lat"], e["lon"]))
    n = 0
    for e in events:
        if e.get("lat") is None and e.get("venue"):
            c = known.get((e["province_code"], norm(e.get("city")), norm(e["venue"])))
            if c:
                e["lat"], e["lon"] = c
                n += 1
    return n


def write_site(args, site_dir, payload):
    """Todo lo que se deriva de events.json: datos troceados para la web, feeds RSS y páginas estáticas."""
    # Conserva el dato bruto para poder recuperar la ficha municipal si falta la del organizador.
    events = static.public_race_list(static.unique_ids(payload["events"]), iso(today()), payload.get("cancelled"))
    events = static.default_order(events)
    for e in events:
        e["xmas"] = classify.is_xmas(e)
    # Portada general: destacados primero. Dentro de cada grupo, fecha y relevancia (planes/rank.py).
    # core.js va en ese orden para que las primeras tarjetas salgan del bloque 0 de detalles; el resto (feeds,
    # páginas, boletín) sigue en el orden por fecha de siempre.
    qualities = rank.qualities(events)
    home = rank.home_order(events, qualities)
    core_size, chunks = static.write_data(args.out, dict(payload, events=home), qualities)
    old = os.path.join(args.out, "events.js")  # formato anterior (un único archivo de varios MB)
    if os.path.exists(old):
        os.remove(old)
    log("Escrito %s (%.0f KB) y %d bloques de detalles en data/d/" % (os.path.join(args.out, "core.js"), core_size / 1024, chunks))
    if not args.no_pages:
        feeds = publish.write_feeds(os.path.join(site_dir, "feeds"), events)
        pages = publish.write_pages(site_dir, events, payload.get("sources") or [], payload.get("updated_at") or "",
                                    state_path=os.path.join(ROOT, "data", "sitemap_state.json"),
                                    fichas_path=os.path.join(ROOT, "data", "fichas_publicadas.json"),
                                    cancelled=payload.get("cancelled") or {},
                                    archive_path=os.path.join(ROOT, "data", "fichas_archivo.json"))
        static.write_publication_index(args.out, events, payload.get("days") or util.AGENDA_DAYS)
        publish.prerender_index(site_dir, home)  # primeros planes en HTML estático en la portada (orden de la portada)
        ed = boletin.write(site_dir, events, today())  # boletín «Planes del finde» (web, email y feed)
        if ed:
            log("Boletín del finde %s: %d planes, %d en la selección" % (boletin.iso(ed["fri"]), ed["total"],
                len(ed["top"]) + len(ed["free"]) + len(ed["kids"]) + sum(len(c[4]) for c in ed["cities"])))
        static.stamp_index(site_dir)  # versiones en las URL de estilos, datos y app de la portada
        indexables = publish.LAST_RUN["indexables"]
        log("Generados %d feeds RSS y %d páginas estáticas (%d fichas indexables de %d); %d fichas de planes que ya no están, con aviso"
            % (len(feeds), len(pages), indexables, len(events), publish.LAST_RUN["gone"]))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--days", type=int, default=util.AGENDA_DAYS, help="horizonte en días (por defecto %(default)s)")
    ap.add_argument("--sources", default=",".join(SOURCES), help="fuentes separadas por comas")
    ap.add_argument("--out", default=os.path.join(ROOT, "site", "data"), help="carpeta de salida")
    ap.add_argument("--llm", choices=["off", "otros", "all"], default=os.environ.get("PLANIKA_LLM", "off"),
                    help="clasificar con Claude los eventos dudosos (otros) o todos; requiere ANTHROPIC_API_KEY")
    ap.add_argument("--no-pages", action="store_true", help="no generar páginas estáticas ni feeds")
    ap.add_argument("--rebuild", action="store_true",
                    help="no descargar nada: regenerar datos troceados, feeds y páginas desde events.json")
    args = ap.parse_args()
    site_dir = os.path.dirname(os.path.abspath(args.out))
    os.makedirs(os.path.dirname(EVENTS_FILE), exist_ok=True)

    if args.rebuild:
        with open(EVENTS_FILE, encoding="utf-8") as fh:
            payload = json.load(fh)
        # Regenerar también mezcla las visitas permanentes, para poder refrescar
        # la web sin volver a descargar las agendas (y sin dejarlas caducar).
        # Lo mismo con las citas con fecha comprobadas a mano (data/destacados.json) y los eventos de organizadores.
        from planes import src_curated, src_destacados, src_organizadores
        sources = list(payload.get("sources") or [])
        counts = {}
        for key, mod in (("organizadores", src_organizadores), ("destacados", src_destacados), ("curated", src_curated)):
            payload["events"] = mod.replace_events(payload.get("events") or [], log)
            counts[key] = sum(1 for e in payload["events"] if e.get("source") == mod.NAME)
            sources = [s for s in sources if s.get("key") != key]
            sources.append({"key": key, "name": mod.NAME, "home": mod.HOME, "count": counts[key],
                            "seconds": 0, "error": "", "stale_from": ""})
        n_curated = counts["curated"]
        apply_eslava_correction(payload["events"], today())
        util.canon_cities(payload["events"])
        moved = salas.apply(payload["events"])
        payload["sources"] = sources
        payload["provinces"] = [{"code": c, "name": n, "ccaa": a} for c, n, a in PROVINCIAS]  # por si se ha añadido alguna
        payload["categories"] = [{"key": k, "name": n, "icon": i} for k, n, i in CATEGORIES]  # y lo mismo con los tipos
        # Regenerar las páginas no equivale a volver a descargar las agendas.
        payload.setdefault("downloaded_at", payload.get("updated_at"))
        payload["updated_at"] = util.stamp()
        with open(EVENTS_FILE, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        write_site(args, site_dir, payload)
        log("Rebuild: %d planes, %d visitas permanentes, %d citas comprobadas, %d planes situados en su sala"
            % (len(payload["events"]), n_curated, counts["destacados"], moved))
        return

    load_dotenv(os.path.join(ROOT, ".env"))
    previous = load_previous(EVENTS_FILE)
    t0 = today()
    t_max = t0 + timedelta(days=args.days)
    all_events = []
    source_meta = []

    def run_source(name, mod, retry_later):
        """Descarga una fuente. retry_later: lista donde dejar la fuente si falla por un corte de red pasajero."""
        started = time.time()
        error = ""
        affected, excluded = None, ()
        try:
            if name in ("ticketmaster", "sportsdb"):
                evs = mod.fetch(log, days=args.days)
            elif name == "esmadrid":
                evs = mod.fetch(log, previous=previous["by_source"].get(mod.NAME, []))
            else:
                evs = mod.fetch(log)
        except util.PartialFeed as exc:
            evs, affected, error = exc.events, exc.affected, str(exc)
            excluded = exc.excluded
            log("%s: %s" % (mod.NAME, error))
        except Exception as exc:  # noqa: BLE001 - una fuente caída no debe tumbar el resto
            log("%s: ERROR %s: %s" % (mod.NAME, exc.__class__.__name__, exc))
            if retry_later is not None and transient(exc):
                log("  -> %s: se reintenta al final, cuando hayan terminado las demás fuentes" % mod.NAME)
                retry_later.append((name, mod, time.time()))
                return
            evs = []
            error = "%s: %s" % (exc.__class__.__name__, str(exc)[:120])
            affected = getattr(mod, "SOURCE_NAMES", None) or [mod.NAME]
        kept = collect_events(mod, evs, previous, t0, t_max, affected, excluded)
        # Sin provincia resoluble (eventos en línea, sin lugar o fuera de España) no encajan en la web
        no_prov = [e for e in kept if not e["province_code"]]
        if no_prov:
            log("  -> %d descartados sin provincia (p. ej. %s)" % (len(no_prov), ", ".join(sorted({e["city"] or "sin ciudad" for e in no_prov})[:4])))
            kept = [e for e in kept if e["province_code"]]
        dates = [e["reused_from"] for e in kept if e.get("reused_from")]
        stale = min(dates, default="")
        if dates:
            log("  -> %d planes recuperados, el más antiguo del %s" % (len(dates), stale))
        all_events.extend(kept)
        source_meta.append({"key": name, "name": mod.NAME, "home": mod.HOME, "count": len(kept),
                            "seconds": round(time.time() - started, 1), "error": error, "stale_from": stale,
                            "reused_count": len(dates), "partial": bool(affected and evs)})
        log("  -> %d dentro del horizonte (%.1fs)" % (len(kept), time.time() - started))

    retry = []
    for name in [s.strip() for s in args.sources.split(",") if s.strip()]:
        try:
            mod = importlib.import_module("planes.src_%s" % name)
        except ImportError:
            log("fuente desconocida: %s" % name)
            continue
        run_source(name, mod, retry)
    # Segundo intento de las fuentes que cortaron la conexión (la Junta de Andalucía lo hace algunas mañanas):
    # unos minutos después suelen responder; si no, se reutiliza la última descarga buena.
    for name, mod, failed_at in retry:
        time.sleep(max(0.0, RETRY_WAIT - (time.time() - failed_at)))
        log("Segundo intento: %s" % mod.NAME)
        run_source(name, mod, None)

    if any(s["key"] in ("esmadrid", "organizadores") for s in source_meta):
        apply_eslava_correction(all_events, t0, t_max)

    renamed = util.canon_cities(all_events)
    if renamed:
        log("Nombres de localidad unificados: %d planes" % renamed)
    before = len(all_events)
    all_events, same_title, apart = dedupe(all_events)
    log("Mismo título, día y sitio: %d unidos; %d con el mismo título y día que se dejan separados por ser en otra localidad o sala"
        % (same_title, apart))
    all_events, same_venue = dedupe_venue(all_events)
    all_events, same_span = dedupe_overlap(all_events)
    if same_span:
        log("Mismo plan en dos fuentes con fechas solapadas: %d unidos" % same_span)
    all_events, same_words = dedupe_same_words(all_events)
    if same_words:
        log("Mismo plan en dos fuentes con el título casi igual: %d unidos" % same_words)
    # Cancelados y aplazados que la fuente marca en el título: fuera de la agenda; su ficha avisa (quality.py)
    all_events, cancelled = quality.drop_cancelled(all_events)
    if cancelled:
        log("Cancelados o aplazados según la fuente: %d (fuera de la agenda, con aviso en su ficha)" % len(cancelled))
    links_budget = int(os.environ.get("PLANIKA_LINKS_BUDGET") or 0)
    if links_budget > 0:
        quality.check_tickets(all_events, os.path.join(ROOT, "data", "links.json"), links_budget, log)
    all_events, same_match = partidos.dedupe_matches(all_events)
    if same_match:
        log("Mismo partido en dos fuentes: %d unidos" % same_match)
    # Salas: las agendas que dan el centro del municipio (Euskadi y Navarra) pasan al punto de la sala
    geo_budget = float(os.environ.get("PLANIKA_GEO_BUDGET") or 0)
    sala_cache = salas.load()
    if geo_budget > 0:
        found, missed, left = salas.geocode(all_events, log, cache=sala_cache, budget=geo_budget)
        log("Salas buscadas en OpenStreetMap: %d encontradas, %d sin resultado, %d pendientes" % (found, missed, left))
    moved = salas.apply(all_events, sala_cache)
    located = fill_venue_coords(all_events)
    if same_venue or located or moved:
        log("Misma sala y día en dos fuentes: %d unidos; %d planes situados en su sala; %d situados en el mapa por otra fuente"
            % (same_venue, moved, located))
    all_events, merged = publish.group_sessions(all_events)
    all_events = static.unique_ids(all_events)
    all_events.sort(key=lambda e: (e["start"], e["time"] or "99", e["title"]))
    log("Total: %d planes (%d duplicados eliminados, %d funciones agrupadas en sesiones)" % (len(all_events), before - len(all_events) - merged, merged))
    if args.llm != "off":
        llm.enrich(all_events, log, mode=args.llm)

    os.makedirs(args.out, exist_ok=True)
    payload = {
        "updated_at": util.stamp(),
        "from": iso(t0), "to": iso(t_max), "days": args.days,
        "categories": [{"key": k, "name": n, "icon": i} for k, n, i in CATEGORIES],
        "provinces": [{"code": c, "name": n, "ccaa": a} for c, n, a in PROVINCIAS],
        "sources": source_meta,
        "alerts": [],
        "events": all_events,
        "cancelled": cancelled,  # {id: «cancelado» | «aplazado»}: para el aviso de su ficha
    }
    with open(EVENTS_FILE, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))

    # Salud de las fuentes (histórico + alertas)
    alerts = publish.update_health(os.path.join(ROOT, "data", "health.json"), source_meta)
    for a in alerts:
        log("ALERTA fuente -> " + a)
        print("::warning title=Fuente con problemas::" + a, flush=True)
    write_site(args, site_dir, payload)

    # Resumen por provincia y categoría
    by_prov = {}
    by_cat = {}
    for e in all_events:
        by_prov[e["province"] or "(sin provincia)"] = by_prov.get(e["province"] or "(sin provincia)", 0) + 1
        by_cat[e["category"]] = by_cat.get(e["category"], 0) + 1
    log("Por provincia: " + ", ".join("%s %d" % kv for kv in sorted(by_prov.items(), key=lambda x: -x[1])))
    log("Por tipo: " + ", ".join("%s %d" % kv for kv in sorted(by_cat.items(), key=lambda x: -x[1])))


if __name__ == "__main__":
    main()
