# -*- coding: utf-8 -*-
"""Datos troceados para la web (core.js + detalles por bloques) y una página estática por plan con schema.org/Event."""
import html
import json
import os
import re
import unicodedata
from urllib.parse import quote, urlsplit
from datetime import datetime

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover - Python < 3.9
    ZoneInfo = None

from . import seo, temporada
from .classify import CATEGORIES, ORGANIZER_ONLY, classify as classify_category
from .marca import evbrand
from .util import SMALL_WORDS, clean_title, country, display_title, is_permanent, iso, norm, series_split, today

SITE_URL = (os.environ.get("PLANIKA_SITE_URL") or "https://planikaapp.com").rstrip("/")
# GA4 se carga desde consent.js únicamente tras aceptación explícita.
# i18n.js: idioma de la interfaz (menús, botones y pie) en las páginas generadas; el contenido sigue en español
BEACON = '<script defer src="/consent.js"></script><script defer src="/i18n.js"></script>'
CHUNK = 250  # planes por bloque de detalles
CORE_CHUNK = 1000  # planes en core.js; el resto va en data/c/<n>.js y se carga tras el primer pintado
CAT_NAME = {k: n for k, n, _ in CATEGORIES}
CAT_ICON = {k: i for k, _, i in CATEGORIES}
CAT_KEYS = [k for k, _, _ in CATEGORIES]
# App instalable en todas las páginas: quien llega a una ficha desde Google también puede instalarla, y lo
# que visita queda guardado para verlo sin conexión (site/sw.js). Va con la analítica en la cabecera.
PWA_HEAD = ('<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png">'
            '<script>if("serviceWorker"in navigator)addEventListener("load",function(){navigator.serviceWorker.register("/sw.js")})</script>')
BEACON += PWA_HEAD
LD_TYPE = {"musica": "MusicEvent", "escena": "TheaterEvent", "expos": "ExhibitionEvent", "cine": "ScreeningEvent",
           "deporte": "SportsEvent", "gastro": "FoodEvent", "infantil": "ChildrensEvent", "fiestas": "Festival",
           "charlas": "EducationEvent"}
DIAS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"]
_COMBINING = re.compile("[\u0300-\u036f]")
_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")


# ---------------------------------------------------------------- utilidades

def event_slug(title):
    """Mismo algoritmo que slug() de app.js: la web calcula el nombre del archivo sin que viaje en los datos."""
    s = _COMBINING.sub("", unicodedata.normalize("NFD", str(title or ""))).lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:60].strip("-")


def event_file(e):
    s = event_slug(e["title"])
    return "%s%s.html" % (s + "-" if s else "", e["id"])


# Fichas contrastadas con la inscripción de Fartleck para la edición indicada.
# El identificador de destino permite que cambie el título sin romper el enlace antiguo.
_RACE_ALIASES = {
    "xvii-carrera-popular-villa-de-muel-cc10011710ec09.html": ("95c16c77d32179", "2027-01-10"),
    "iii-carrera-global-humanitaria-4k-8k-por-los-derechos-de-la-31898c23aa8949.html": ("15c53a758eb7f2", "2027-01-17"),
    "xi-5k-10k-frio-extremo-2027-monreal-del-campo-15a3ea66449408.html": ("23998cf3e0069f", "2027-02-06"),
    "i-zaragoza-late-corre-y-anda-por-tu-corazon-5f5122f4aee7b4.html": ("e794025ff5670e", "2027-02-14"),
    "xi-5k-10k-ciudad-de-carinena-8ab16452c8b307.html": ("0b398761d12f36", "2027-02-21"),
    "xvi-5k-10k-ciudad-de-teruel-8c63be68887dde.html": ("4ec92b339da514", "2027-02-28"),
    "xliv-subida-al-santuario-de-rodanas-0cf31e33124da1.html": ("db3de06f37cd17", "2027-03-07"),
    "xvi-5k-10k-fraga-memorial-joaquin-calucho-49b007138e9013.html": ("dfccbd654b8874", "2027-03-21"),
}


def _race_alias_targets(events, t0, cancelled=None):
    from .src_organizadores import NAME
    keys = set(_RACE_ALIASES.values())
    candidates = {(e["id"], e["start"]): e for e in events
                  if (e["id"], e["start"]) in keys and e.get("source") == NAME and e["start"] >= t0
                  and not (cancelled or {}).get(e["id"])
                  and urlsplit(safe_url(e.get("tickets_url"))).hostname in ("fartlecksport.com", "www.fartlecksport.com")}
    return {old: candidates[key] for old, key in _RACE_ALIASES.items() if key in candidates}


def public_race_list(events, t0, cancelled=None):
    """No quitar la copia de entrada si falta la ficha vigente y verificable del organizador."""
    aliases = _race_alias_targets(events, t0, cancelled)
    if not aliases:
        return events
    removed = {(fn.rsplit("-", 1)[-1][:-5], event["start"]) for fn, event in aliases.items()}
    return [e for e in events if (e["id"], e["start"]) not in removed]


def unique_ids(events):
    """Quita planes con id repetido (rompen favoritos, enlaces y páginas); se queda con el primero."""
    seen = set()
    out = []
    for e in events:
        if e["id"] in seen or not _ID_RE.match(e["id"]):
            continue
        seen.add(e["id"])
        out.append(e)
    return out


def next_session(e, t0):
    if not e.get("sessions"):
        return e["start"]
    for d in e["sessions"]:
        if d >= t0:
            return d
    return e["sessions"][-1]


def _span(e):
    try:
        return (datetime.strptime(e["end"], "%Y-%m-%d") - datetime.strptime(e["start"], "%Y-%m-%d")).days
    except ValueError:
        return 0


def default_order(events, t0=None):
    """Orden de la lista por defecto de la web: así la primera pantalla solo necesita el bloque 0 de detalles."""
    t0 = t0 or iso(today())

    def key(e):
        # Las visitas permanentes van al final: no tapan los planes con fecha.
        perm = 1 if is_permanent(e) else 0
        return (perm, max(next_session(e, t0), t0), 0 if e.get("sessions") else min(99, _span(e)), e.get("time") or "99")
    return sorted(events, key=key)


def safe_url(u):
    u = (u or "").strip()
    try:
        parts = urlsplit(u)
        if parts.scheme in ("https", "http") and parts.hostname and parts.port != 0 and not re.search(r"\s", parts.netloc):
            return u
    except ValueError:
        pass
    return ""


def _shown_title(e):
    """Título limpio para la web (r[18]) solo cuando difiere del que ya viaja: e["title"] no se cambia porque de él
    sale el nombre del archivo de la ficha (slug() de app.js), que Google ya tiene indexado."""
    t = display_title(e)
    return "" if t == (e.get("title_es") or e["title"]) else t


def _trim(row):
    while row and row[-1] in ("", 0, None):
        row.pop()
    return row


def fmt_day(day):
    d = datetime.strptime(day, "%Y-%m-%d")
    return "%s %d %s %d" % (DIAS[d.weekday()], d.day, MESES[d.month - 1], d.year)


def _dshort(day):
    d = datetime.strptime(day, "%Y-%m-%d")
    return "%d %s" % (d.day, MESES[d.month - 1])


def short_when(e, t0):
    """Fecha corta para títulos: "21 nov", "21 nov–3 dic", "hasta el 15 ene"; vacío en visitas permanentes."""
    if is_permanent(e):
        return ""
    if e.get("sessions"):
        return _dshort(next_session(e, t0))
    if e["end"] != e["start"]:
        if e["start"] < t0:
            return "hasta el " + _dshort(e["end"])
        if e["start"][:7] == e["end"][:7]:  # mismo mes: «4–8 dic», no «4 dic–8 dic»
            return "%d–%s" % (int(e["start"][8:10]), _dshort(e["end"]))
        return "%s–%s" % (_dshort(e["start"]), _dshort(e["end"]))
    return _dshort(e["start"])


_CLIP_TAIL = re.compile(r"(?:\s+(?:%s))+$" % "|".join(sorted(SMALL_WORDS, key=len, reverse=True)), re.I)


def clip(s, n):
    """Recorta en una palabra sin pasar de n caracteres (con "…"), sin dejar un paréntesis o unas comillas
    abiertos ni una palabra suelta al final («Concierto de la Orquesta de…» -> «Concierto de la Orquesta…»)."""
    s = " ".join(str(s or "").split())
    if len(s) <= n:
        return s
    cut = s[: n - 1].rsplit(" ", 1)[0] if " " in s[: n - 1] else ""
    if cut.count("(") > cut.count(")") and cut.rfind("(") > 8:  # «Museo San Telmo (exposición…» -> «Museo San Telmo…»
        cut = cut[:cut.rfind("(")]
    # Comillas abiertas: se quitan solo si queda casi todo (lo entrecomillado suele ser el título de verdad)
    for o, c in (("«", "»"), ("“", "”"), ('"', None)):
        open_ = cut.count(o) % 2 if c is None else cut.count(o) > cut.count(c)
        if open_ and cut.rfind(o) >= 0.6 * n:
            cut = cut[:cut.rfind(o)]
    cut = _CLIP_TAIL.sub("", cut.rstrip(" ,.;:-–·+&/")).rstrip(" ,.;:-–·+&/")
    first = cut[:1]
    if (first in "\"'" and cut.count(first) % 2) or (first in "«“" and not any(x in cut for x in "»”")):
        cut = cut[1:]  # comillas abiertas al principio que ya no se cierran
    return (cut or s[: n - 1]) + "…"


TITLE_MAX = 65   # caracteres del título de la ficha sin " | Planika" (Google corta hacia los 60-65)
NAME_MIN = 30    # el nombre del plan es lo que se busca: no se recorta por debajo de esto


def title_when(e, t0):
    """Fecha del <title>: «sáb 27 feb» (con el día de la semana, que es lo que se mira al elegir plan),
    «21 nov–3 dic», «hasta el 15 ene»; vacío en visitas permanentes."""
    s = short_when(e, t0)
    if s and "–" not in s and not s.startswith("hasta"):
        day = next_session(e, t0) if e.get("sessions") else e["start"]
        s = "%s %s" % (DIAS[datetime.strptime(day, "%Y-%m-%d").weekday()], s)
    return s


# Primera palabra de los nombres de ciclo, club o tipo de acto: «Curso de Derechos Humanos: "Islam y democracia"»,
# «Documental: "Gaza"», «Conferència "Egipte…"». Lo concreto es lo que va detrás.
_GENERIC = set("""curso cursos ciclo cicle club taller talleres tallers concierto conciertos concert concerts conferencia
conferencias documental documentales exposicion exposicio exposiciones expo festival fest jaialdia tertulia tertulias
visita visitas charla charlas xerrada xerrades cine cinema cineforum ballet teatro teatre proyeccion presentacion
presentacio mesa jornada jornadas jornades encuentro encuentros seminario temporada programa muestra mostra feria fira
mercado mercat ruta recital espectaculo espectacle obra opera musical danza dansa monologo monologos lectura
cuentacuentos contacontes ipuin kontzertua kontzertuak erakusketa hitzaldia tailerra zinema antzerkia bisita gala
homenaje candlelight cinefórum""".split())
_OPEN_Q = {'"': '"', "«": "»", "“": "”", "'": "'’", "‘": "’'", "`": "´'"}


def _series_label(prefix, place):
    """¿Lo de antes de los dos puntos o de las comillas es un ciclo, un club o el tipo de acto, y no un artista?
    «Ciclo Bernaola 2026-2027», «Club de lectura infantil», «CANDLELIGHT Vitoria-Gasteiz», «Documental» sí;
    «Jordi Meca», «Ainara Ortega & Joaquín Chacón» no (es lo que se busca)."""
    words = re.findall(r"[^\W\d_]+", prefix)
    if not words:
        return True
    if re.search(r"\b(?:19|20)\d\d\b", prefix) or (place and norm(place) in norm(prefix)) or norm(words[0]) in _GENERIC:
        return True
    return any(w.islower() and w not in SMALL_WORDS for w in words)


def _quoted(name):
    """«Conferència "Egipte. Deir El-Medina"» -> ("Conferència", "Egipte. Deir El-Medina", resto)."""
    for i, ch in enumerate(name):
        if ch in _OPEN_Q and (i == 0 or name[i - 1] in " :"):
            for j in range(i + 1, len(name)):
                if name[j] in _OPEN_Q[ch] and (j + 1 == len(name) or not name[j + 1].isalpha()):
                    q = name[i + 1:j].strip()
                    return (name[:i].strip(" :-–"), q, name[j + 1:].strip()) if len(q) >= 4 else None
            return None
    return None


def _short_names(name, place):
    """Nombres más cortos y concretos para el <title> cuando el entero no cabe, del mejor al peor."""
    out = []
    parts = series_split(name)
    if parts and _series_label(parts[0], place) and not parts[1][:1].islower():
        out.append(parts[1])
    q = _quoted(name)
    if q and _series_label(q[0], place) and not q[1][:1].islower():
        post = q[2]
        out.append(q[1] + (" " + post if re.fullmatch(r"\([^()]{2,40}\)", post) else ""))
        out.append(q[1])
    out = [clean_title(x) for x in out]  # «EIDOLON. ENTRE LA REALIDAD Y LOS SUEÑOS» -> «Eidolon. Entre la Realidad…»
    return [x for x in out if x and x != name]


def title_year(e, t0):
    """Año de la (última) fecha del título: «2027» en «sáb 27 feb 2027»; vacío en visitas permanentes."""
    if is_permanent(e):
        return ""
    return (next_session(e, t0) if e.get("sessions") else e["end"])[:4]


def seo_title(e, t0, place, full=False):
    """Título de la ficha: «Ara Malikian en Vitoria-Gasteiz · sáb 27 feb 2027» (más " | Planika"), en unos 60 caracteres.

    Lo que se busca es el nombre y la ciudad («ara malikian vitoria»), así que van primero y nunca se cortan a
    media palabra. Muchas búsquedas llevan el año («encendido luces pamplona 2026»), así que la fecha lo lleva
    si cabe (y si el nombre no lo lleva ya). Si no cabe todo, por orden: se quita el día de la semana; luego el
    año; de «Ciclo Bernaola 2026-2027: Trío Zukan» queda «Trío Zukan»; se recorta el final del nombre (no por
    debajo de NAME_MIN); y, en último caso, se quita la fecha. La ciudad no se repite si el nombre ya la lleva
    («Feria de Navidad de Bilbao»).
    full: el nombre no se recorta nunca (planes que solo se distinguen por el final del nombre)."""
    when, day, year = title_when(e, t0), short_when(e, t0), title_year(e, t0)
    place = " ".join(str(place or "").split())
    parts = [p.strip() for p in place.split(" / ") if p.strip()]  # «Pamplona / Iruña»: vale cualquiera de las dos

    def tails(name):
        # La ciudad no se repite si el nombre ya la lleva como palabra (sí «Durangoko Azoka … en Durango»)
        named = any(re.search(r"(?<!\w)%s(?!\w)" % re.escape(norm(p)), norm(name)) for p in parts)
        where = (" en " + place) if place and not named else ""
        y = (" " + year) if year and day and year not in name else ""
        whens = [when + y, day + y, when, day] if y else [when, day]  # con y sin día de la semana y año
        return where, [where + ((" · " + w) if w else "") for w in whens]

    name = " ".join(display_title(e).split())
    where, ts = tails(name)
    if full:
        return name + ts[0]
    for tail in ts:
        if len(name) + len(tail) <= TITLE_MAX:
            return name + tail
    alts = _short_names(name, place)
    for alt in alts:
        where, ts = tails(alt)
        for tail in ts:
            if len(alt) + len(tail) <= TITLE_MAX:
                return alt + tail
    if alts:  # tampoco cabe: se recorta el nombre concreto, no el del ciclo
        name = alts[-1]
    where, ts = tails(name)
    room = TITLE_MAX - len(ts[-1])
    if room < NAME_MIN:
        return clip(name, max(NAME_MIN, TITLE_MAX - len(where))) + where
    short = clip(name, room)
    out = short + next(tail for tail in ts if len(short) + len(tail) <= TITLE_MAX)  # el último siempre cabe
    # Si así se pierde el año («encendido luces pamplona 2026»), mejor recortar un poco más el nombre y conservarlo,
    # siempre que el nombre recortado siga diciendo lo suficiente
    y = (" " + year) if year and day and year not in name else ""
    if y and year not in out:
        for tail in (where + " · " + when + y, where + " · " + day + y):
            if TITLE_MAX - len(tail) >= NAME_MIN + 10:
                return clip(name, TITLE_MAX - len(tail)) + tail
    return out


def price_num(e):
    from .util import price_num as _pn
    return _pn(e)


# ---------------------------------------------------------------- datos troceados

def write_publication_index(out_dir, events, days):
    """Índice del panel con IDs y rutas de fichas públicas, sin datos de los envíos."""
    from .src_organizadores import NAME
    paths = {e["id"]: "e/" + event_file(e) for e in events if e.get("source") == NAME}
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "publicaciones.json"), "w", encoding="utf-8") as fh:
        json.dump({"days": days, "paths": paths}, fh, ensure_ascii=False, separators=(",", ":"))


def write_data(out_dir, payload, qualities=None):
    """Escribe core.js (lo necesario para filtrar, ordenar, calendario y mapa) y d/<n>.js (descripción, enlaces, imagen).

    payload["events"] debe venir ya ordenado (rank.home_order o default_order): las primeras tarjetas de la portada
    salen del bloque 0 de detalles. qualities: {id: nota 0-10} de rank.qualities (si no llega, se calcula); viaja en
    r[19] para que la web ordene por relevancia sin descargar los detalles. Devuelve (bytes de core.js, número de bloques)."""
    events = payload["events"]
    if qualities is None:
        from . import rank
        qualities = rank.qualities(events)
    src_names = []
    for e in events:
        if e["source"] not in src_names:
            src_names.append(e["source"])
    rows = []
    for e in events:
        flags = (1 if e.get("free") else 0) | (2 if safe_url(e.get("tickets_url")) else 0) | (4 if e.get("xmas") else 0) | (8 if e.get("featured") else 0)
        rows.append(_trim([
            e["id"], e["title"], CAT_KEYS.index(e["category"]) if e["category"] in CAT_KEYS else len(CAT_KEYS) - 1,
            e.get("subtype") or "", e["start"], e["end"], e.get("time") or "", e["province_code"],
            e.get("city") or "", e.get("venue") or "",
            None if e.get("lat") is None else round(e["lat"], 5), None if e.get("lon") is None else round(e["lon"], 5),
            e.get("price") or "", flags, e.get("audience") or "", src_names.index(e["source"]),
            e.get("sessions") or 0, e.get("title_es") or "", _shown_title(e), qualities.get(e["id"], 0)]))
    version = payload["updated_at"]
    core = {k: payload[k] for k in ("updated_at", "from", "to", "days", "provinces", "sources")}
    # Siempre la lista del código: los índices de cada plan (CAT_KEYS) salen de ella, aunque events.json sea de antes
    # Reutilizar la selección en cada visita hasta la próxima publicación.
    featured = [e["id"] for e in events if e.get("featured")]
    if featured and os.environ.get("PLANIKA_ORGANIZADORES_SUPABASE") == "1":
        from .src_organizadores import rotation
        core["rotation"] = rotation(featured)
    core["categories"] = [{"key": k, "name": n, "icon": i} for k, n, i in CATEGORIES]
    core.update({"v": version, "chunk": CHUNK, "srcNames": src_names, "events": rows[:CORE_CHUNK],
                 "total": len(rows), "coreChunk": CORE_CHUNK,
                 "coreChunks": (len(rows) + CORE_CHUNK - 1) // CORE_CHUNK})
    os.makedirs(out_dir, exist_ok=True)
    core_path = os.path.join(out_dir, "core.js")
    with open(core_path, "w", encoding="utf-8") as fh:
        # Si un bloque de detalles llega antes que app.js, se guarda en cola
        fh.write("window.PLANIKA_D=window.PLANIKA_D||function(v,n,r){(window.PLANIKA_Q=window.PLANIKA_Q||[]).push([v,n,r])};\n")
        fh.write("window.PLANIKA_C=window.PLANIKA_C||function(v,n,r){(window.PLANIKA_CQ=window.PLANIKA_CQ||[]).push([v,n,r])};\n")
        fh.write("window.PLANES_CORE=")
        json.dump(core, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";\n")
    c_dir = os.path.join(out_dir, "c")
    os.makedirs(c_dir, exist_ok=True)
    for fn in os.listdir(c_dir):
        if fn.endswith(".js"):
            os.remove(os.path.join(c_dir, fn))
    for n in range(1, core["coreChunks"]):
        with open(os.path.join(c_dir, "%d.js" % n), "w", encoding="utf-8") as fh:
            fh.write("PLANIKA_C(%s,%d," % (json.dumps(version), n))
            json.dump(rows[n * CORE_CHUNK:(n + 1) * CORE_CHUNK], fh, ensure_ascii=False, separators=(",", ":"))
            fh.write(");\n")
    d_dir = os.path.join(out_dir, "d")
    os.makedirs(d_dir, exist_ok=True)
    for fn in os.listdir(d_dir):
        if fn.endswith(".js"):
            os.remove(os.path.join(d_dir, fn))
    n_chunks = 0
    for n, i in enumerate(range(0, len(events), CHUNK)):
        det = [_trim([e.get("description") or "", safe_url(e.get("url")), safe_url(e.get("tickets_url")),
                      safe_url(e.get("image")), e.get("address") or ""]) for e in events[i:i + CHUNK]]
        with open(os.path.join(d_dir, "%d.js" % n), "w", encoding="utf-8") as fh:
            fh.write("PLANIKA_D(%s,%d," % (json.dumps(version), n))
            json.dump(det, fh, ensure_ascii=False, separators=(",", ":"))
            fh.write(");\n")
        n_chunks += 1
    return os.path.getsize(core_path), n_chunks


# ---------------------------------------------------------------- schema.org/Event

def _ld_date(e, day):
    t = e.get("time") or ""
    if not re.match(r"^\d\d:\d\d$", t) or ZoneInfo is None:
        return day
    try:
        tz = ZoneInfo("Atlantic/Canary" if e["province_code"] in ("35", "38") else "Europe/Madrid")
        return datetime.strptime(day + " " + t, "%Y-%m-%d %H:%M").replace(tzinfo=tz).isoformat()
    except Exception:  # noqa: BLE001 - sin base de zonas horarias se publica solo la fecha
        return day


_ONLINE_RX = re.compile(r"\b(online|en linea|virtual|streaming|en directo por internet)\b")


def is_online(e):
    """Evento en línea solo si la fuente lo dice en lugar/ciudad/dirección; no se presupone."""
    return bool(_ONLINE_RX.search(norm(" ".join(filter(None, [e.get("venue"), e.get("city"), e.get("address")])))))


def event_jsonld(e, canonical, t0=None):
    t0 = t0 or iso(today())
    if is_permanent(e):
        return place_jsonld(e, canonical)
    start = next_session(e, t0)
    end = start if e.get("sessions") else e["end"]
    place = {"@type": "Place", "name": e.get("venue") or e.get("city") or e.get("province") or "España",
             "address": {"@type": "PostalAddress", "addressCountry": country(e.get("province_code"))}}
    if e.get("address"):
        place["address"]["streetAddress"] = e["address"]
    if e.get("city"):
        place["address"]["addressLocality"] = e["city"]
    if e.get("province"):
        place["address"]["addressRegion"] = e["province"]
    if e.get("lat") is not None and e.get("lon") is not None:
        place["geo"] = {"@type": "GeoCoordinates", "latitude": e["lat"], "longitude": e["lon"]}
    online = is_online(e)
    if online:
        location = {"@type": "VirtualLocation"}
        virtual_url = safe_url(e.get("tickets_url")) or safe_url(e.get("url"))
        if virtual_url:
            location["url"] = virtual_url
    else:
        location = place
    ld = {"@context": "https://schema.org", "@type": LD_TYPE.get(e["category"], "Event"),
          "name": display_title(e), "startDate": _ld_date(e, start), "endDate": end,
          "eventStatus": "https://schema.org/EventScheduled",
          "eventAttendanceMode": "https://schema.org/%sEventAttendanceMode" % ("Online" if online else "Offline"),
          "location": location, "url": canonical}
    if e.get("description"):
        ld["description"] = e["description"]
    if safe_url(e.get("image")):
        ld["image"] = [safe_url(e["image"])]
    official = safe_url(e.get("url"))
    if official and official != canonical:
        ld["sameAs"] = official
    if e.get("organizer"):
        ld["organizer"] = {"@type": "Organization", "name": e["organizer"]}
    # Google pide Person o PerformingGroup. Solo se marca cuando la fuente declara el tipo;
    # los demás nombres sí se muestran en la ficha, sin inventar su naturaleza.
    typed = e.get("performer_types") or {}
    performers = [{"@type": typed[name], "name": name} for name in e.get("performers") or []
                  if typed.get(name) in ("Person", "PerformingGroup")]
    if performers:
        ld["performer"] = performers
    if e.get("free"):
        ld["isAccessibleForFree"] = True
    tickets = safe_url(e.get("tickets_url"))
    p = price_num(e)
    if e.get("free") or p is not None:
        # offers solo con precio real (0 si es gratis; omitido si no consta) y sin "availability":
        # las fuentes no dicen si quedan entradas y no se inventa.
        offer = {"@type": "Offer", "url": tickets or official or canonical, "priceCurrency": "EUR",
                 "price": "0" if e.get("free") else ("%.2f" % p).rstrip("0").rstrip(".")}
        ld["offers"] = offer
    return ld


PLACE_TYPE = {"aventura": "SportsActivityLocation", "bienestar": "DaySpa", "experiencias": "TouristAttraction",
              "escapadas": "LodgingBusiness"}


def place_jsonld(e, canonical):
    """Las visitas permanentes (museos, monumentos, espacios naturales) no son eventos: Google pide no marcarlas
    como Event. Se describen como TouristAttraction con su dirección y coordenadas."""
    addr = {"@type": "PostalAddress", "addressCountry": country(e.get("province_code"))}
    if e.get("address"):
        addr["streetAddress"] = e["address"]
    if e.get("city"):
        addr["addressLocality"] = e["city"]
    if e.get("province"):
        addr["addressRegion"] = e["province"]
    kind = (PLACE_TYPE.get(e.get("category"), "EntertainmentBusiness") if e.get("category") in ORGANIZER_ONLY
            else "TouristAttraction")  # locales de ocio que publican sus dueños; museos y monumentos
    ld = {"@context": "https://schema.org", "@type": kind, "name": display_title(e),
          "url": canonical, "address": addr}
    if e.get("lat") is not None and e.get("lon") is not None:
        ld["geo"] = {"@type": "GeoCoordinates", "latitude": e["lat"], "longitude": e["lon"]}
    if e.get("description"):
        ld["description"] = e["description"]
    if safe_url(e.get("image")):
        ld["image"] = [safe_url(e["image"])]
    if safe_url(e.get("url")):
        ld["sameAs"] = safe_url(e["url"])
    if e.get("free"):
        ld["isAccessibleForFree"] = True
    return ld


def stamp_index(site_dir):
    """Pone ?v=<huella> en los recursos que carga la portada (estilos, datos y app).

    Si el navegador guarda en caché un index.html de una versión y un app.js de otra, la app se rompe
    (p. ej. busca un elemento que ya no existe y la lista no se pinta). Con la huella en la URL, cada
    index.html carga siempre los archivos de su misma versión."""
    import hashlib
    path = os.path.join(site_dir, "index.html")
    try:
        with open(path, encoding="utf-8") as fh:
            page = fh.read()
    except OSError:
        return False
    out = page
    for name in ("styles.css", "i18n.js", "sync.js", "motor.js", "rank.js", "app.js", "data/core.js", "data/d/0.js"):
        try:
            with open(os.path.join(site_dir, name), "rb") as fh:
                v = hashlib.sha1(fh.read()).hexdigest()[:10]
        except OSError:
            continue
        out = re.sub(r'((?:href|src)=")%s(?:\?v=[^"]*)?"' % re.escape(name), r'\g<1>%s?v=%s"' % (name, v), out)
    if out != page:
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(out)
    return out != page


# ---------------------------------------------------------------- una página por plan

_EVENT_PAGE = """<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>%(page_title)s</title><meta name="description" content="%(desc)s">
<link rel="canonical" href="%(canonical)s">
<meta property="og:site_name" content="Planika"><meta property="og:locale" content="es_ES"><meta property="og:type" content="website">
<meta name="robots" content="%(robots)s">
<meta property="og:title" content="%(seo_title)s"><meta property="og:description" content="%(desc)s">
<meta property="og:url" content="%(canonical)s"><meta property="og:image" content="%(og_image)s">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="%(seo_title)s"><meta name="twitter:description" content="%(desc)s"><meta name="twitter:image" content="%(og_image)s"><meta name="theme-color" content="#ffd23f">
<link rel="stylesheet" href="../styles.css"><link rel="icon" href="../icon.svg" type="image/svg+xml">
<script type="application/ld+json">%(jsonld)s</script>
%(analytics)s
</head><body>
<header class="hero evhero"><div class="wrap">""" + evbrand("../") + """
<p class="tagline">%(cat)s en %(province)s</p></div></header>
<main class="wrap">
%(crumbs)s
<article class="card pop%(pop)d evpage">%(img)s<div class="body">
<div class="badges"><span class="badge">%(cat)s</span>%(price)s</div>
<h1>%(title)s</h1>
<div class="when">📅 %(when)s</div>%(sessions)s
<div class="where">📍 %(where)s</div>
%(facts)s
<div class="actions">%(actions)s</div>
%(body)s
%(answer)s
%(faq)s
<div class="src">Fuente: %(source)s%(srclink)s. %(updated)sComprueba siempre fechas y precios en la web del organizador. %(report)s</div>
</div></article>
<nav class="foot evnav"><h2 class="sticker">Más planes</h2>%(related)s
<p>%(season_link)s%(city_link)s<a href="../p/%(prov_file)s">Todos los planes en %(province)s</a> · %(prov_cat_link)s<a href="../t/%(cat_key)s.html">%(cat)s en toda España</a> · <a href="../promociona-tu-evento.html">Publica tu evento gratis</a> · <a href="../">Buscar en Planika</a> · <a href="../privacidad.html">Privacidad y cookies</a> · <a href="../privacidad.html#cookies" data-privacy-settings>Configurar cookies</a> · <a href="../aviso-legal.html">Aviso legal</a> · <a href="https://www.instagram.com/planikaapp/" target="_blank" rel="noopener">Instagram</a></p></nav>
</main></body></html>
"""


def _pop(eid):
    h = 0
    for ch in str(eid):
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % 4


def permanent_label(e):
    """Lo que se pone en lugar de la fecha: «Todo el año» en locales de ocio (escape rooms, parques de bolas…),
    «Visita permanente» en museos, monumentos y espacios naturales."""
    return "Todo el año" if e.get("category") in ORGANIZER_ONLY else "Visita permanente"


def _when(e, t0):
    if is_permanent(e):
        return permanent_label(e)
    t = (" · " + e["time"]) if e.get("time") else ""
    if e.get("sessions"):
        return fmt_day(next_session(e, t0)) + t
    if e["end"] != e["start"]:
        if e["start"] < t0:
            return "Hasta el " + fmt_day(e["end"]) + t
        return "%s – %s%s" % (fmt_day(e["start"]), fmt_day(e["end"]), t)
    return fmt_day(e["start"]) + t


def _gcal(e, t0):
    from urllib.parse import quote
    start = next_session(e, t0)
    end = start if e.get("sessions") else e["end"]
    if is_permanent(e):
        # Un recordatorio de un día, no un bloque de un año en el calendario.
        start = end = t0
    if re.match(r"^\d\d:\d\d$", e.get("time") or ""):
        hh = int(e["time"][:2]) + 2
        s = start.replace("-", "") + "T" + e["time"].replace(":", "") + "00"
        d2 = datetime.strptime(start, "%Y-%m-%d")
        if hh >= 24:
            hh -= 24
            d2 = d2.fromordinal(d2.toordinal() + 1)
        f = d2.strftime("%Y%m%d") + "T%02d%s00" % (hh, e["time"][3:])
    else:
        s = start.replace("-", "")
        d2 = datetime.strptime(end, "%Y-%m-%d")
        f = d2.fromordinal(d2.toordinal() + 1).strftime("%Y%m%d")
    loc = ", ".join(x for x in (e.get("venue"), e.get("address"), e.get("city"), e.get("province")) if x)
    return ("https://calendar.google.com/calendar/render?action=TEMPLATE&text=%s&dates=%s/%s&location=%s&ctz=Europe/Madrid"
            % (quote(display_title(e)), s, f, quote(loc)))


def meta_description(e, t0):
    """Meta description de la ficha: nombre, ciudad y fecha completa con año delante (es lo que se busca:
    «encendido luces pamplona 2026», «cuando es…», «a que hora…»), precio solo si consta y, si queda sitio,
    el principio de la descripción de la fuente. Sin inventar nada: sin precio no se dice gratis."""
    title = " ".join(display_title(e).split())
    place = e.get("city") or e.get("province") or ""
    head = title
    if place and not any(norm(p) in norm(title) for p in place.split(" / ")):
        head += " en " + place
    parts = [head, _when(e, t0)]
    venue = " · ".join(x for x in (e.get("venue"), e.get("address")) if x)
    if venue and norm(venue) not in norm(head):
        parts.append(venue)
    if e.get("free"):
        parts.append("Gratis")
    elif e.get("price"):
        parts.append(" ".join(str(e["price"]).split()))
    desc = " ".join(str(e.get("description") or "").split())
    if desc and norm(desc[:40]) not in norm(" ".join(parts)):
        parts.append(desc)
    elif not desc:
        parts.append("Fechas, lugar y enlace a la web oficial en Planika.")
    return clip(". ".join(p.rstrip(".") for p in parts if p) + ".", 158)


def _answer(e, t0):
    """Respuesta directa «cuándo y dónde», como se busca («cuando es…», «a que hora…» en Search Console):
    una frase con fecha, hora, lugar y precio solo si constan. Sin inventar: sin hora ni precio, no se dicen."""
    if is_permanent(e):
        return ""
    where = " · ".join(x for x in (e.get("venue"), e.get("city"), e.get("province")) if x)
    out = "%s es el %s" % (display_title(e), _when(e, t0))
    if where:
        out += " en " + where
    if e.get("free"):
        out += ". Es gratis"
    elif e.get("price"):
        out += ". Precio: " + " ".join(str(e["price"]).split())
    return out + "."


def whatsapp_button(e, when, label="Compartir por WhatsApp"):
    """Comparte la ficha pública desde la página del evento o las tarjetas de una agenda."""
    canonical = "%s/e/%s" % (SITE_URL, event_file(e))
    place = e.get("city") or e.get("province") or "España"
    message = "%s · %s · %s\n%s" % (display_title(e), when, place, canonical)
    return ('<a class="btn share-wa" href="https://wa.me/?text=%s" target="_blank" '
            'rel="noopener noreferrer" aria-label="Compartir por WhatsApp">%s</a>'
            % (quote(message, safe=""), html.escape(label)))



def event_faq(e, t0):
    """Preguntas frecuentes de la ficha, solo con datos que constan (fecha, precio, lugar, entradas).
    El mismo texto se pinta visible y se declara en FAQPage; sin precio no se inventa: se dice que
    el organizador no lo ha publicado. Los locales permanentes no llevan FAQ de evento."""
    if is_permanent(e):
        return []
    title = display_title(e)
    where = " · ".join(x for x in (e.get("venue"), e.get("address"), e.get("city")) if x)
    faq = [("¿Cuándo es %s?" % title, "%s es el %s." % (title, _when(e, t0)))]
    if e.get("free"):
        faq.append(("¿Cuánto cuesta %s?" % title, "%s es gratis." % title))
    elif e.get("price"):
        faq.append(("¿Cuánto cuesta %s?" % title,
                    "Precio: %s. Comprueba el precio final en la web oficial del organizador."
                    % " ".join(str(e["price"]).split())))
    else:
        faq.append(("¿Cuánto cuesta %s?" % title,
                    "El organizador no ha publicado el precio; consúltalo en su web oficial."))
    if where:
        faq.append(("¿Dónde se celebra %s?" % title, "Se celebra en %s." % where))
    if safe_url(e.get("tickets_url")):
        faq.append(("¿Hay que reservar para %s?" % title,
                    "Las entradas se venden en el enlace oficial de esta ficha; confirma allí la disponibilidad."))
    return faq


def event_page(e, related=(), t0=None, prov_slug="", city=None, title_place=None, updated="", indexable=None, title_full=False, stale_from="",
               season=None, prov_cat=False, show_range=False, heading=None):
    """city: (nombre, archivo sin .html) si la ciudad tiene página propia. title_place: lugar para el <title>
    (se usa la sala cuando hay varios planes con el mismo nombre y fecha en la misma ciudad). title_full: el
    <title> lleva el nombre entero (planes que solo se distinguen por el final del nombre)."""
    t0 = t0 or iso(today())
    esc = html.escape
    title = display_title(e)
    canonical = "%s/e/%s" % (SITE_URL, event_file(e))
    if indexable is None:
        indexable = seo.is_indexable(e)
    cat = "%s %s" % (CAT_ICON.get(e["category"], "✨"), CAT_NAME.get(e["category"], "Otros planes"))
    where = " · ".join(x for x in (e.get("venue"), e.get("address"), e.get("city"),
                                   e.get("province") if e.get("province") != e.get("city") else "") if x)
    when = _when(e, t0)
    place = e.get("city") or e.get("province") or "España"
    # Dos exposiciones de la misma sala pueden terminar el mismo día pero empezar en fechas distintas.
    meta_day = e["start"] if show_range else t0
    heading = heading or seo_title(e, meta_day, title_place or place, title_full)
    desc = meta_description(e, meta_day)
    image = safe_url(e.get("image"))
    tickets, url = safe_url(e.get("tickets_url")), safe_url(e.get("url"))
    actions = []
    if tickets:
        label = "Reservar" if is_permanent(e) and e.get("source") == "Organizadores" else "Comprar entradas"
        actions.append('<a class="btn primary" href="%s" target="_blank" rel="noopener">🎫 %s</a>' % (esc(tickets), label))
    destination = where if e.get("venue") or e.get("address") else ""
    if e.get("lat") is not None and e.get("lon") is not None:
        destination = "%s,%s" % (e["lat"], e["lon"])
    if destination:
        actions.append('<a class="btn" href="https://www.google.com/maps/dir/?api=1&amp;destination=%s" '
                       'target="_blank" rel="noopener noreferrer">Cómo llegar ↗</a>' % quote(destination, safe=""))
    actions.append(whatsapp_button(e, when))
    if url and url != tickets:
        actions.append('<a class="btn" href="%s" target="_blank" rel="noopener">Más info ↗</a>' % esc(url))
    actions.append('<a class="btn" href="%s" target="_blank" rel="noopener">＋ Google Calendar</a>' % esc(_gcal(e, t0)))
    actions.append('<a class="btn" href="../?e=%s">Abrir en Planika</a>' % esc(e["id"]))
    # Lo añade a «Mis planes» en la app (se guarda en el móvil); nofollow: no es una página para buscadores
    actions.append('<a class="btn" href="../?add=%s" rel="nofollow">＋ Mi plan</a>' % esc(e["id"]))
    sessions = ""
    if e.get("sessions"):
        up = [d for d in e["sessions"] if d >= t0] or e["sessions"][-1:]
        sessions = '<div class="sessions">Fechas: %s%s</div>' % (
            ", ".join(fmt_day(d) for d in up[:12]), (" y %d más" % (len(up) - 12)) if len(up) > 12 else "")
    # Gratis, precio conocido o precio no indicado: la falta de precio no se da por gratis
    price = '<span class="badge free">Gratis</span>' if e.get("free") else (
        '<span class="badge">%s</span>' % esc(e["price"]) if e.get("price") else '<span class="badge noprice">Precio no indicado</span>')
    if is_permanent(e):
        price += '<span class="badge">Permanente</span>'
    facts = []
    description = e.get("description") or ""
    credits = []
    if e.get("organizer"):
        credits.append("Organizador: " + e["organizer"])
    if e.get("performers"):
        credits.append("Artistas: " + ", ".join(e["performers"]))
    for label, field in (("Público", "audience"), ("Idioma", "language")):
        value = (e.get(field) or "").strip()
        if value:
            facts.append("<span><b>%s</b> %s</span>" % (label, esc(value)))
            prefix = value.rstrip(".")
            if description == prefix or description.startswith(prefix + ". "):
                description = description[len(prefix):].lstrip(". ")
    cards = []
    for r in related:
        thumb = safe_url(r.get("image"))
        visual = ('<img src="%s" alt="" loading="lazy" decoding="async" onerror="this.remove()">' % esc(thumb)
                  if thumb else "")
        meta = " · ".join(filter(None, (_when(r, t0), r.get("city"), "Gratis" if r.get("free") else "")))
        cards.append('<li><a href="%s">%s<span>%s<small>%s</small></span></a></li>' %
                     (esc(event_file(r)), visual, esc(display_title(r)), esc(meta)))
    rel = '<ul class="nearby">%s</ul>' % "".join(cards) if cards else ""
    ld_event = event_jsonld(e, canonical, t0)
    ld_event.pop("@context", None)
    crumbs = [{"@type": "ListItem", "position": 1, "name": "Inicio", "item": SITE_URL + "/"}]
    if prov_slug:
        crumbs.append({"@type": "ListItem", "position": 2, "name": e.get("province") or "Provincia",
                       "item": "%s/p/%s.html" % (SITE_URL, prov_slug)})
    if city:
        crumbs.append({"@type": "ListItem", "position": len(crumbs) + 1, "name": city[0],
                       "item": "%s/c/%s.html" % (SITE_URL, city[1])})
    crumbs.append({"@type": "ListItem", "position": len(crumbs) + 1, "name": title, "item": canonical})
    faq = event_faq(e, t0)
    graph = [ld_event, {"@type": "BreadcrumbList", "itemListElement": crumbs}]
    if faq:
        graph.append({"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q,
             "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq]})
    ld_doc = {"@context": "https://schema.org", "@graph": graph}
    faq_html = ('<section class="faq"><h2>Preguntas frecuentes</h2>%s</section>'
                % "".join("<h3>%s</h3><p>%s</p>" % (esc(q), esc(a)) for q, a in faq)) if faq else ""
    ld = json.dumps(ld_doc, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    return _EVENT_PAGE % dict(
        title=esc(title), seo_title=esc(heading), page_title=esc(_page_title(heading)), desc=esc(desc), canonical=esc(canonical),
        robots="index,follow,max-image-preview:large" if indexable else "noindex,follow",
        updated=(('<span class="upd">Datos de la fuente del %s. Consulta la agenda oficial para confirmar. </span>' % esc(fmt_day(stale_from)))
                 if stale_from else ('<span class="upd">Agenda actualizada el %s. </span>' % esc(updated)) if updated else ""),
        report=report_link(e, canonical),
        city_link=('<a href="../c/%s.html">Planes en %s</a> · ' % (esc(city[1]), esc(city[0]))) if city else "",
        season_link=('<a href="../%s"><b>%s: día y hora por ciudad</b></a> · ' % (esc(season[0]), esc(season[1]))) if season else "",
        prov_cat_link=('<a href="../p/%s-%s.html">%s en %s</a> · ' % (esc(prov_slug), esc(e["category"]), esc(cat), esc(e.get("province") or "España")))
        if prov_cat and prov_slug else "",
        og_image=esc(image or SITE_URL + "/og.jpg"), jsonld=ld, analytics=BEACON, cat=esc(cat), cat_key=esc(e["category"]),
        crumbs=('<nav class="crumbs" aria-label="Migas de pan"><a href="../">Inicio</a> › '
                + ('<a href="../p/%s.html">%s</a> › ' % (esc(prov_slug), esc(e.get("province") or "Provincia")) if prov_slug else '')
                + ('<a href="../c/%s.html">%s</a> › ' % (esc(city[1]), esc(city[0])) if city else '')
                + '<span aria-current="page">%s</span></nav>' % esc(title)),
        province=esc(e.get("province") or "España"), prov_file=esc(prov_slug) + ".html", pop=_pop(e["id"]),
        img=('<img src="%s" alt="%s" fetchpriority="high" decoding="async" onerror="this.remove()">' % (esc(image), esc(title))) if image else "",
        price=price, when=esc(when), sessions=sessions, where=esc(where or place),
        faq=faq_html,
        answer=('<details><summary>Resumen del plan</summary><p class="answer">%s</p></details>' % esc(_answer(e, t0))) if _answer(e, t0) else "",
        facts=('<div class="evfacts">%s</div>' % "".join(facts)) if facts else "",
        body=(('<p class="desc">%s</p>' % esc(description)) if description else "") +
             "".join('<p class="desc">%s</p>' % esc(credit) for credit in credits),
        actions="".join(actions), source=esc(e["source"]), related=rel,
        srclink=(' · <a href="%s" target="_blank" rel="noopener">%s ↗</a>' % (
            esc(url or tickets), "ver la fuente" if e.get("source") == "Selección Planika" else "ver en la web oficial"))
                 if (url or tickets) else "")


REPORT_EMAIL = "planikaapp.com@gmail.com"


def report_link(e, canonical):
    """«¿Ves un error? Avísanos»: correo con el plan y su ficha ya escritos (sin formularios ni datos guardados)."""
    from urllib.parse import quote
    subject = "Error en un plan de Planika: %s" % display_title(e)
    body = "Ficha: %s\nFuente: %s\n\nQué está mal (fecha, hora, precio, lugar, cancelado…):\n" % (canonical, e.get("source") or "")
    return '<a href="mailto:%s?subject=%s&amp;body=%s" rel="nofollow">¿Ves un error? Avísanos</a>' % (
        REPORT_EMAIL, quote(subject[:150], safe=""), quote(body, safe=""))


def _page_title(heading):
    # La marca ya está en og:site_name. Se añade al título cuando cabe sin recortar el nombre o la fecha.
    branded = heading + " | Planika"
    return branded if len(branded) <= 70 else heading


def _event_digest(e, t0, indexable, heading=None, show_range=False):
    """Huella de lo que muestra la ficha del propio plan (no de la lista de "Más planes", que rota a diario)."""
    keys = ("title", "title_es", "start", "end", "time", "venue", "address", "city", "province", "description",
            "price", "free", "image", "url", "tickets_url", "category", "source", "audience", "language", "lat", "lon")
    core = [e.get(k) for k in keys] + [_when(e, t0), [d for d in e.get("sessions") or [] if d >= t0], indexable,
                                       display_title(e), title_when(e, t0), meta_description(e, t0), _answer(e, t0)]
    if e.get("organizer") or e.get("performers"):
        core.append([e.get("organizer"), e.get("performers"), e.get("performer_types")])
    # Evitar cambiar el lastmod de fichas cuya cabecera no cambia con la nueva política de títulos.
    if heading and (show_range or _page_title(heading) == heading):
        core.append(_page_title(heading))
    return seo.digest(json.dumps(core, ensure_ascii=False, sort_keys=True))


def _similar_pages(events, t0):
    """Mantén todos los enlaces. Para fichas equivalentes, solo la más completa entra en el sitemap."""
    copies, ranges = {}, {}
    for e in events:
        if is_permanent(e) or e.get("sessions") or not e.get("venue") or not e.get("city"):
            continue
        key = (e["source"], e["province_code"], e["city"], norm(e["venue"]), display_title(e), e["end"])
        if e["start"] < t0 <= e["end"]:
            ranges.setdefault(key, []).append(e)
        if len(e.get("description") or "") >= 100 and not e.get("featured") and e["source"] != "Organizadores":
            copies.setdefault(key + (e["start"], e["description"], e["category"]), []).append(e)
    duplicates = set()
    for items in copies.values():
        if len(items) < 2 or any(len({e[k] for e in items if e.get(k)}) > 1 for k in ("time", "price", "address")):
            continue
        best = max(items, key=lambda e: (seo.quality_score(e), bool(e.get("time")), bool(e.get("price")), e["id"]))
        duplicates.update(e["id"] for e in items if e is not best)
    different_starts = {e["id"] for items in ranges.values() if len({r["start"] for r in items}) > 1 for e in items}
    return duplicates, different_starts


def write_event_pages(site_dir, events, prov_slugs, cities=None, updated="", stale=None):
    """Una página por plan en site/e/. prov_slugs: código de provincia -> nombre de archivo (sin .html) de su página.
    cities: (código de provincia, ciudad normalizada) -> (nombre, archivo) de las ciudades con página propia.

    Devuelve [(ruta, indexable, huella)]."""
    from .util import norm
    t0 = iso(today())
    cities = cities or {}
    # Planes que compartirían título: primero se prueba con el nombre entero (cursos que solo se distinguen por
    # el nivel del final: «…iniciació», «…avançat»); si aún coinciden (mismo nombre, fecha y ciudad), con la sala.
    from collections import Counter
    def where(e):
        return e.get("city") or e.get("province") or "España"
    duplicates, ranges = _similar_pages(events, t0)
    duplicates.update(temporada.parade_duplicates(events))
    headings = {e["id"]: seo_title(e, t0, where(e)) for e in events}
    seen_titles = Counter(headings.values())
    seen_full = Counter(seo_title(e, t0, where(e), True) for e in events if seen_titles[headings[e["id"]]] > 1)
    # Fichas de un encendido de luces, una cabalgata o Nochevieja: enlace a la página con todas las ciudades
    season_of = {}
    for k, its in temporada.active(events, t0).items():
        for x in its:
            season_of.setdefault(x["id"], (temporada.PAGES[k][0], temporada.PAGES[k][1]))
    out_dir = os.path.join(site_dir, "e")
    os.makedirs(out_dir, exist_ok=True)
    for fn in os.listdir(out_dir):
        if fn.endswith(".html"):
            os.remove(os.path.join(out_dir, fn))
    groups = {}
    for e in events:
        groups.setdefault((e["province_code"], e["category"]), []).append(e)
    # Relacionados por fecha próxima, no por orden de llegada de la fuente: así cada ficha enlaza a las
    # siguientes con fecha futura y Google las descubre antes de que el plan pase («descubiertas sin indexar»).
    for items in groups.values():
        items.sort(key=lambda e: (is_permanent(e), next_session(e, t0) if e.get("sessions") else max(e["start"], t0),
                                  e.get("time") or "99", e.get("title") or ""))
    pos, local, local_pos = {}, {}, {}
    for items in groups.values():
        for idx, e in enumerate(items):
            pos[e["id"]] = idx
            if e.get("city"):
                bucket = local.setdefault((e["province_code"], e["category"], norm(e["city"])), [])
                local_pos[e["id"]] = len(bucket)
                bucket.append(e)
    pages = []
    for e in events:
        same = groups[(e["province_code"], e["category"])]
        i = pos[e["id"]]
        related, seen = [], {e["id"]}
        nearby = local.get((e["province_code"], e["category"], norm(e.get("city") or "")), [])
        j = local_pos.get(e["id"], 0)
        for r in nearby[j + 1:j + 7] + nearby[:6] + same[i + 1:i + 7] + same[:6]:
            if r["id"] not in seen:
                seen.add(r["id"])
                related.append(r)
        related = related[:6]
        fn = event_file(e)
        place = e.get("city") or e.get("province") or "España"
        title_place, title_full = None, False
        heading = headings[e["id"]]
        show_range = e["id"] in ranges
        if seen_titles[heading] > 1:
            title_full = True
            if seen_full[seo_title(e, t0, place, True)] > 1:
                title_place = e.get("venue") or e.get("address") or None
        if title_full or show_range:
            heading = seo_title(e, e["start"] if show_range else t0, title_place or place, title_full)
        indexable = seo.is_indexable(e) and e["id"] not in duplicates
        city = cities.get((e["province_code"], norm(e.get("city") or "")))
        with open(os.path.join(out_dir, fn), "w", encoding="utf-8") as fh:
            fh.write(event_page(e, related, t0, prov_slugs.get(e["province_code"], ""), city=city,
                                heading=heading, updated=updated, indexable=indexable,
                                show_range=show_range, stale_from=e.get("reused_from") or (stale or {}).get(e.get("source"), ""),
                                season=season_of.get(e["id"]), prov_cat=len(same) >= 5))
        pages.append(("e/" + fn, indexable, _event_digest(e, t0, indexable, heading, show_range)))
    return pages


# ---------------------------------------------------------------- fichas que desaparecen

GONE_DAYS = 60  # plazo de conservación de fichas; con valor histórico verificable, pueden seguir indexables
HISTORY_MAX_PER_HUB = 12  # archivo pequeño: no llenar una agenda de planes pasados

_GONE_PAGE = """<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>%(seo_title)s (%(state)s) · Planika</title><meta name="description" content="%(desc)s">
<meta name="robots" content="%(robots)s">
<link rel="canonical" href="%(canonical)s">%(refresh)s
<meta name="theme-color" content="#ffd23f">
<link rel="stylesheet" href="../styles.css"><link rel="icon" href="../icon.svg" type="image/svg+xml">
%(analytics)s
</head><body>
<header class="hero evhero"><div class="wrap">""" + evbrand("../") + """
<p class="tagline">%(cat)s en %(province)s</p></div></header>
<main class="wrap">
<article class="card evpage"><div class="body">
<div class="badges"><span class="badge">%(cat)s</span><span class="badge">%(badge)s</span></div>
<h1>%(title)s</h1>
<div class="when">📅 %(when)s</div>
<div class="where">📍 %(where)s</div>
<p class="desc">%(msg)s</p>
%(history)s
<div class="actions">%(actions)s</div>
</div></article>
<nav class="foot evnav"><h2 class="sticker">%(rel_title)s</h2>%(related)s
<p>%(links)s</p></nav>
</main></body></html>
"""


def ficha_meta(e, indexable=False):
    """Lo mínimo para rehacer la ficha; guarda contexto solo de citas de temporada con valor histórico."""
    m = {"id": e["id"], "t": e.get("title_es") or e["title"], "s": e["start"], "e": e["end"], "k": e["category"],
         "pc": e["province_code"], "p": e.get("province") or "", "c": e.get("city") or "", "v": e.get("venue") or ""}
    desc, url = (e.get("description") or "").strip(), safe_url(e.get("url"))
    if (indexable and len(desc) >= 120 and url and e.get("city") and (e.get("venue") or e.get("address"))
            and not e.get("sessions") and e["start"] == e["end"]):
        season = next((k for k in temporada.ORDER if temporada.matches(k, e)), None)
        if season and temporada.in_season(season, e["start"]):
            m["a"] = {"desc": desc, "url": url, "season": season, "time": e.get("time") or ""}
    return {k: v for k, v in m.items() if v != ""}


def _gone_when(m):
    if m["s"] == m["e"]:
        return fmt_day(m["s"])
    return "del %s al %s" % (fmt_day(m["s"]), fmt_day(m["e"]))


def gone_page(fn, m, t0, upcoming=(), prov_slug="", city=None, moved_to=None, historic=False, hub_paths=None):
    """m["x"]: «cancelado» o «aplazado» si la fuente lo marcó así antes de quitarlo."""
    """Ficha de un plan que ya no está en la agenda: aviso, planes parecidos próximos y enlaces, con noindex.
    Si el plan sigue en la agenda con otra dirección (cambió el título), redirige a su ficha nueva."""
    from .util import norm
    esc = html.escape
    title = clean_title(m["t"], m.get("v") or "", m.get("c") or "")
    # Las fichas anteriores a la corrección del clasificador conservan solo el título
    # y el tipo antiguo. Si el título identifica inequívocamente un concierto y no
    # indica público infantil/familiar, usa música para el contexto y recomendaciones.
    # No modifica el dato archivado ni inventa la audiencia del evento.
    kind = m["k"]
    if (kind == "infantil" and m["e"] < t0 and not moved_to
            and re.search(r"\b(concierto|concert|kontzertu|recital)\b", norm(title))
            and classify_category([], title) == "musica"):
        kind = "musica"
    cat = "%s %s" % (CAT_ICON.get(kind, "✨"), CAT_NAME.get(kind, "Otros planes"))
    where = " · ".join(x for x in (m.get("v"), m.get("c"), m.get("p") if m.get("p") != m.get("c") else "") if x) or "España"
    canonical, refresh = "%s/e/%s" % (SITE_URL, fn), ""
    if moved_to:
        state, badge = "ha cambiado", "Ficha actualizada"
        msg = "La ficha de este plan ha cambiado de dirección."
        canonical = "%s/e/%s" % (SITE_URL, moved_to)
        refresh = '\n<meta http-equiv="refresh" content="0; url=%s">' % esc(moved_to)
        actions = '<a class="btn primary" href="%s">Ver la ficha actualizada</a>' % esc(moved_to)
    elif m.get("x") == "cancelado":
        state, badge = "cancelado", "Cancelado"
        msg = ("La fuente de la que tomamos este plan indica que se ha cancelado. Abajo tienes planes parecidos "
               "en los próximos días.")
        actions = '<a class="btn primary" href="../">Buscar planes en Planika</a>'
    elif m.get("x") == "aplazado":
        state, badge = "aplazado", "Aplazado"
        msg = ("La fuente de la que tomamos este plan indica que se ha aplazado y aún no da fecha nueva. "
               "Consulta la web del organizador.")
        actions = '<a class="btn primary" href="../">Buscar planes en Planika</a>'
    elif m["e"] < t0:
        state, badge = "ya pasó", "Ya pasó"
        msg = "Este plan ya pasó. Abajo tienes planes parecidos en los próximos días."
        actions = '<a class="btn primary" href="../">Buscar planes en Planika</a>'
    else:
        state, badge = "ya no está en la agenda", "Ya no está en la agenda"
        msg = ("Este plan ya no aparece en la agenda de la que lo tomamos: puede que se haya cancelado, cambiado de fecha "
               "o que la fuente lo haya retirado. Consulta la web del organizador antes de ir.")
        actions = '<a class="btn primary" href="../">Buscar planes en Planika</a>'
    # Parecidos: misma ciudad y tipo, luego misma provincia y tipo, luego misma provincia.
    pool, seen = [], set()
    ncity = norm(m.get("c") or "")
    for test in (lambda e: e["category"] == kind and norm(e.get("city") or "") == ncity and ncity,
                 lambda e: e["category"] == kind, lambda e: True):
        for e in upcoming:
            if len(pool) >= 6:
                break
            if e["province_code"] == m["pc"] and e["id"] not in seen and test(e):
                seen.add(e["id"])
                pool.append(e)
    related = ""
    if pool:
        related = "<ul>%s</ul>" % "".join('<li><a href="%s">%s</a> · %s%s</li>' % (
            esc(event_file(r)), esc(display_title(r)), esc(_when(r, t0)),
            (" · " + esc(r["city"])) if r.get("city") else "") for r in pool)
    links = []
    # Los hubs locales y temáticos retienen la demanda cuando una ficha caduca.
    # Enlaza únicamente destinos indexables que se generaron en esta ejecución.
    def hub(path, label):
        if hub_paths is None or path in hub_paths:
            links.append('<a href="../%s">%s</a>' % (esc(path), esc(label)))

    if hub_paths is not None:
        if city:
            hub("c/%s-%s.html" % (city[1], kind), "%s en %s" % (CAT_NAME.get(kind, "Planes"), city[0]))
        if prov_slug:
            hub("p/%s-%s.html" % (prov_slug, kind), "%s en %s" % (CAT_NAME.get(kind, "Planes"), m.get("p") or "la provincia"))
    if city:
        hub("c/%s.html" % city[1], "Planes en %s" % city[0])
    if prov_slug:
        hub("p/%s.html" % prov_slug, "Todos los planes en %s" % (m.get("p") or "la provincia"))
    hub("t/%s.html" % kind, "%s en toda España" % cat)
    links.append('<a href="../">Buscar en Planika</a>')
    # Título con ciudad y fecha con año, como la ficha viva: quien busca «encendido luces pamplona 2026»
    # tras el día sigue encontrando qué fue y cuándo, aunque la ficha ya sea noindex.
    gone_place = m.get("c") or m.get("p") or ""
    seo_t = title + ((" en " + gone_place) if gone_place and not any(norm(p) in norm(title) for p in gone_place.split(" / ")) else "")
    seo_t = clip(seo_t, 48) + " · " + _gone_when(m)
    # Solo páginas de archivo con contexto real, nunca fichas canceladas, movidas o de fecha futura.
    a = m.get("a") or {}
    history = ""
    if historic and state == "ya pasó" and a.get("desc") and safe_url(a.get("url")):
        history = ('<section><h2>Información de la edición pasada</h2>%s<p class="desc">%s</p>'
                   '<p><a href="%s" rel="noopener">Consultar la fuente original</a>. '
                   'Los horarios y recorridos de futuras ediciones pueden cambiar.</p></section>') % (
                       '<p>Hora anunciada: %s</p>' % esc(a["time"]) if a.get("time") else "",
                       esc(a["desc"]), esc(safe_url(a["url"])))
    return _GONE_PAGE % dict(
        robots="index,follow,max-image-preview:large" if history else "noindex,follow", history=history,
        title=esc(title), seo_title=esc(seo_t), state=state, badge=badge, msg=esc(msg), canonical=esc(canonical), refresh=refresh,
        desc=esc(clip("%s. %s. %s" % (seo_t, where, msg), 158)), analytics=BEACON, cat=esc(cat),
        province=esc(m.get("p") or "España"), when=esc(_gone_when(m)), where=esc(where), actions=actions,
        rel_title="Planes parecidos próximos" if pool else "Más planes", related=related, links=" · ".join(links))


def write_gone_pages(site_dir, events, state_path, prov_slugs, cities=None, t0=None, cancelled=None, archive_path=None,
                     *, indexable_paths=(), history_parents=(), historical=None):
    """Mantiene GONE_DAYS días las fichas de los planes que han salido de la agenda (ya pasaron, se cancelaron o
    cambiaron de dirección), para que quien llegue desde Google o un enlace compartido no se encuentre un 404.
    El estado (fichas publicadas y fecha en que desaparecieron) se guarda en state_path entre ejecuciones.
    Devuelve el número de fichas de este tipo escritas."""
    from datetime import timedelta
    from .util import norm
    t0 = t0 or iso(today())
    cities = cities or {}
    try:
        with open(state_path, encoding="utf-8") as fh:
            old = json.load(fh)
    except (OSError, ValueError):
        old = {}
    current = {event_file(e): e for e in events}
    by_id = {e["id"]: fn for fn, e in current.items()}
    # Mismo plan con otro id (algunas fuentes lo cambian de un día a otro, o se unió con su duplicado de otra fuente):
    # mismo nombre, mismo día y misma provincia.
    # Solo si la clave es única a ambos lados: hay muchos planes distintos con el mismo nombre el mismo día
    # (p. ej. los «Taller de pilates» de cada centro cívico de Barcelona) y no se debe mandar a otro.
    by_key, dup = {}, set()
    for fn, e in current.items():
        k = (norm(e.get("title_es") or e["title"]), e["start"], e["province_code"])
        if k in by_key:
            dup.add(k)
        by_key[k] = fn
    old_keys = {}
    for m in old.values():
        k = (norm(m.get("t") or ""), m.get("s"), m.get("pc"))
        old_keys[k] = old_keys.get(k, 0) + 1
    for k, c in old_keys.items():
        if c > 1:
            dup.add(k)
    for k in dup:
        by_key.pop(k, None)
    limit = iso(datetime.strptime(t0, "%Y-%m-%d") - timedelta(days=GONE_DAYS))
    archive = load_archive(archive_path) if archive_path else None
    upcoming = sorted((e for e in events if not is_permanent(e) and e["end"] >= t0),
                      key=lambda e: (max(e["start"], t0), e.get("time") or "99"))
    indexed = set(indexable_paths)
    parents = set(history_parents)
    state = {fn: ficha_meta(e, "e/" + fn in indexed) for fn, e in current.items()}
    out_dir = os.path.join(site_dir, "e")
    n = 0
    aliases = _race_alias_targets(events, t0, cancelled)
    legacy_ids = {(fn.rsplit("-", 1)[-1][:-5], e["start"]): e for fn, e in aliases.items()}
    for fn, meta in old.items():
        replacement = legacy_ids.get((meta.get("id"), meta.get("s")))
        if replacement is not None and fn.endswith(".html") and _ID_RE.fullmatch(fn[:-5]):
            aliases.setdefault(fn, replacement)
    for fn, event in aliases.items():
        if fn in current:
            continue
        meta = ficha_meta(event)
        prior = old.get(fn) or dict(meta, id=fn.rsplit("-", 1)[-1][:-5])
        state[fn] = dict(prior, g=prior.get("g") or t0)
        if archive is not None:
            archive.pop(fn, None)
        city = cities.get((meta["pc"], norm(meta.get("c") or "")))
        page = gone_page(fn, meta, t0, upcoming, prov_slugs.get(meta["pc"], ""), city, moved_to=event_file(event),
                         hub_paths=parents if parents else None)
        with open(os.path.join(out_dir, fn), "w", encoding="utf-8") as fh:
            fh.write(page)
        n += 1
    # Prioriza las ediciones más recientes y limita el archivo enlazado desde cada hub.
    for fn, m in sorted(old.items(), key=lambda pair: (pair[1].get("e", ""), pair[0]), reverse=True):
        if fn in current or fn in aliases or not (fn.endswith(".html") and _ID_RE.match(fn[:-5])):
            continue
        gone = m.get("g") or t0
        if gone < limit:
            # Pasado el plazo deja de ser una página: queda en el archivo y la dirección la resuelve 404.html
            if archive is not None:
                archive[fn] = dict(m, g=gone)
            continue
        m = dict(m, g=gone)
        if (cancelled or {}).get(m.get("id")):  # la fuente lo marcó como cancelado o aplazado: se recuerda
            m["x"] = cancelled[m["id"]]
        state[fn] = m
        moved = None if m.get("x") else (by_id.get(m.get("id")) or by_key.get((norm(m.get("t") or ""), m.get("s"), m.get("pc"))))
        city = cities.get((m.get("pc"), norm(m.get("c") or "")))
        # No se recuperan como indexables fichas antiguas sin datos archivados. Noindex sigue
        # siendo la regla para cancelaciones, retiradas, duplicados y eventos ordinarios.
        parent = None
        a = m.get("a") or {}
        if historical is not None and not moved and not m.get("x") and m["e"] < t0 and a.get("season") in temporada.PAGES:
            if len(a.get("desc") or "") >= 120 and safe_url(a.get("url")):
                options = [temporada.PAGES[a["season"]][0]]
                if city:
                    options.append("c/%s.html" % city[1])
                options.append("p/%s.html" % prov_slugs.get(m.get("pc"), ""))
                parent = next((p for p in options if p in parents and len(historical.get(p, ())) < HISTORY_MAX_PER_HUB), None)
        page = gone_page(fn, m, t0, upcoming, prov_slugs.get(m.get("pc"), ""), city, moved, historic=bool(parent),
                         hub_paths=parents if parents else None)
        with open(os.path.join(out_dir, fn), "w", encoding="utf-8") as fh:
            fh.write(page)
        if parent:
            historical.setdefault(parent, []).append((fn, m))
        n += 1
    _write_lines(state_path, state)
    if archive is not None:
        for fn in current:  # un plan que vuelve a la agenda tiene otra vez su página
            archive.pop(fn, None)
        _write_lines(archive_path, archive)
        write_archive_index(site_dir, archive, prov_slugs)
    return n


def _write_lines(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:  # una ficha por línea: el diff diario en git es pequeño
        fh.write("{\n" + ",\n".join("%s:%s" % (json.dumps(k, ensure_ascii=False), json.dumps(data[k], ensure_ascii=False, sort_keys=True))
                                     for k in sorted(data)) + "\n}\n")
    os.replace(tmp, path)


# ---------------------------------------------------------------- archivo de fichas antiguas
# Pasados GONE_DAYS días, la ficha de un plan que ya no está deja de ser una página (no engorda la web), pero su
# dirección sigue funcionando: 404.html (GitHub Pages la sirve para cualquier dirección que no existe) lee
# e/_idx/<2 primeras cifras del id>.json y muestra el plan con «Ya pasó», «Cancelado» o «Aplazado» y enlaces a
# planes parecidos. Para Google sigue siendo un 404, que es lo correcto para un plan que ya no existe.

_ARCHIVE_KEYS = ("id", "t", "s", "e", "k", "pc", "p", "c", "x")


def load_archive(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def write_archive_index(site_dir, archive, prov_slugs):
    """e/_idx/<xx>.json: las fichas archivadas repartidas por las 2 primeras cifras de su id (archivos pequeños)."""
    out_dir = os.path.join(site_dir, "e", "_idx")
    if os.path.isdir(out_dir):
        for f in os.listdir(out_dir):
            os.remove(os.path.join(out_dir, f))
    shards = {}
    for fn, m in archive.items():
        mid = m.get("id") or fn[-19:-5]
        row = {k: m[k] for k in _ARCHIVE_KEYS if m.get(k) not in (None, "") and k != "id"}
        if prov_slugs.get(m.get("pc")):
            row["ps"] = prov_slugs[m["pc"]]
        shards.setdefault(mid[:2], {})[fn] = row
    if shards:
        os.makedirs(out_dir, exist_ok=True)
    for key, rows in shards.items():
        with open(os.path.join(out_dir, "%s.json" % key), "w", encoding="utf-8") as fh:
            json.dump(rows, fh, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return len(shards)
