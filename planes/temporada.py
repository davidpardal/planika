"""Páginas de temporada de Navidad con la fecha y la hora de cada ciudad: encendido de luces, cabalgatas de Reyes
y Nochevieja. Es lo que más se busca esos días («a qué hora encienden las luces en Pamplona», «cabalgata de Reyes
Madrid horario») y Planika ya tiene esos planes de las agendas oficiales; aquí se juntan por día y hora.

La URL no lleva año, para que gane fuerza de un año a otro. Fuera de temporada, o con pocos planes publicados, la
página se queda como noindex y no se enlaza.
"""
import re

from .util import featured_priority, is_permanent, norm

_XMAS = re.compile(r"\b(navidad|navidenos?|navidenas?|nadal|nadalencs?|gabon|gabonetako|christmas|xmas)")
_LUCES = re.compile(r"\b(encendido|alumbrado|iluminacion|enllumenat|encesa|argiztapen\w*|piztea)\b")
_CABALGATA = re.compile(r"\b(cabalgatas?|cavalcadas?|kabalkada)\b")
_REYES = re.compile(r"\b(reyes|reis|erregeen|erregeak|errege magoak)\b")
_NOCHEVIEJA = re.compile(
    r"\b(nochevieja|fin de ano|cap d.any|urtezahar|campanadas|san silvestre|sant silvestre|ano nuevo|any nou|urte berri)")

# clave: (archivo, título corto, desde (MM-DD), hasta (MM-DD), mínimo de planes)
PAGES = {
    "luces": ("encendido-luces-navidad.html", "Encendido de luces de Navidad", "11-01", "12-15", 10),
    "cabalgatas": ("cabalgatas-reyes.html", "Cabalgatas de Reyes", "11-15", "01-06", 10),
    "nochevieja": ("nochevieja.html", "Nochevieja y Año Nuevo", "11-15", "01-01", 10),
}
ORDER = ("luces", "cabalgatas", "nochevieja")


def _days(e):
    return e.get("sessions") or [e["start"], e["end"]]


def matches(key, e):
    """¿Es `e` un plan de la página `key`?"""
    if is_permanent(e):
        return False
    text = norm(e.get("title_es") or e["title"])
    if key == "luces":
        # El encendido es en noviembre o diciembre y con tema navideño (no «iluminación» de cualquier cosa)
        return (bool(_LUCES.search(text)) and (e["category"] == "navidad" or bool(_XMAS.search(text)))
                and e["start"][5:7] in ("11", "12"))
    if key == "cabalgatas":
        # De Reyes: lo dice el título o es del 2 al 6 de enero (no la de Papá Noel de diciembre)
        if not _CABALGATA.search(text):
            return False
        return bool(_REYES.search(text)) or any("01-02" <= d[5:] <= "01-06" for d in _days(e))
    if key == "nochevieja":
        # Del 26 de diciembre al 1 de enero (no un ciclo de conciertos «Fin de año musical» de octubre)
        return bool(_NOCHEVIEJA.search(text)) and any(d[5:] >= "12-26" or d[5:] <= "01-01" for d in _days(e))
    return False


def in_season(key, t0):
    _, _, a, b, _ = PAGES[key]
    md = t0[5:]
    return a <= md <= b if a <= b else (md >= a or md <= b)


def season_label_year(key, t0):
    """Año del título: «Encendido de luces 2026», «Cabalgatas de Reyes 2027», «Nochevieja 2026»."""
    y, m = int(t0[:4]), int(t0[5:7])
    if key == "cabalgatas":
        return y + 1 if m >= 11 else y
    return y - 1 if m == 1 else y


# Solo una salida inequívoca (no "recorrido urbano" ni el mero nombre del plan).
_ROUTE = re.compile(r"\bsalida (?:desde |en |de )?(?:la |el )?(?:calle|avenida|plaza|paseo|glorieta|parque) .+")
_PARADE_GENERIC = set("gran cabalgata cabalgatas de del la el los las ss mm sus majestades reyes magos oriente".split())


def parade_duplicates(events):
    """Agrupa cabalgatas de una misma fuente con la misma salida, fecha y hora.
    No confunde cabalgatas distintas de barrio por compartir ciudad u horario.
    Devuelve {id duplicado: id conservado}; las fichas siguen siendo accesibles.
    """
    groups = {}
    for e in events:
        if (not matches("cabalgatas", e) or e.get("sessions") or e["start"] != e["end"]
                or not e.get("time") or not e.get("city") or not e.get("source")
                or e.get("source") == "Organizadores" or e.get("featured")):
            continue
        # La primera oración de la salida debe coincidir completa, no solo el nombre de la ciudad.
        route = next((m.group() for part in re.split(r"[.;]", e.get("description") or "")
                      if (m := _ROUTE.search(norm(part)))), "")
        if len(route) < 50:
            continue
        key = (e["source"], e["province_code"], norm(e["city"]), e["start"], e["time"], route)
        groups.setdefault(key, []).append(e)
    duplicates = {}
    for same in groups.values():
        if len(same) < 2:
            continue
        if any(len({norm(e.get(k)) for e in same if e.get(k)}) > 1 for k in ("venue", "address", "price")):
            continue
        # Si los títulos nombran lugares distintos, no se agrupan aunque coincida la salida.
        names = {frozenset(w for w in norm(e.get("title_es") or e["title"]).split()
                           if w not in _PARADE_GENERIC and w not in norm(e["city"]).split() and not w.isdigit())
                 for e in same}
        if len(names - {frozenset()}) > 1:
            continue
        # No fusionar si se declaran condiciones de gratuidad incompatibles.
        if len({e.get("free") for e in same if e.get("free") is not None}) > 1:
            continue
        best = max(same, key=lambda e: (featured_priority(e), sum(bool(e.get(k)) for k in
                    ("description", "image", "venue", "address", "url", "price")), len(e.get("description") or ""), e["id"]))
        duplicates.update({e["id"]: best["id"] for e in same if e is not best})
    return duplicates


def items(key, events, t0):
    """Planes de la página que aún no han terminado (en temporada o no)."""
    selected = [e for e in events if e["end"] >= t0 and matches(key, e)]
    if key == "cabalgatas":
        # El programa general de Vitoria del 5/1/2027 comienza con la llegada en tren
        # a las 11:00. No es otra cabalgata: la salida municipal es a las 19:00.
        # Mantener su ficha y su presencia en la agenda; excluir solo de esta página.
        selected = [e for e in selected if not (e["id"] == "866b9eef235104" and e["start"] == "2027-01-05")]
        duplicates = parade_duplicates(selected)
        selected = [e for e in selected if e["id"] not in duplicates]
    return selected


_EXPLICIT_START = re.compile(
    r"(?i)(?:^|[.!;]\s*|\b)(?:hora de salida|hora de inicio|salida|inicio|comienzo|"
    r"sortida|inici)\s*(?::\s*|a las\s+|a les\s+|de les\s+)"
    r"([01]?\d|2[0-3])(?:[:.]([0-5]\d)|\s*h(?:oras?)?\b)(?!\d)")
_TIME_TOKEN = re.compile(r"(?<!\d)(?:[01]?\d|2[0-3])[:.][0-5]\d(?!\d)|(?<!\d)(?:[01]?\d|2[0-3])\s*h(?:oras?)?\b", re.I)


def published_time(e):
    """Hora indicada literalmente como salida/inicio, solo si no hay otros horarios.
    No deduce la hora de la recepción, un tramo del recorrido o una función distinta.
    """
    current = e.get("time") or ""
    if current:
        return current
    if e.get("sessions") or e.get("start") != e.get("end"):
        return ""
    description = e.get("description") or ""
    if re.search(r"\b(por confirmar|sin confirmar|pendiente|aproximad[ao]|provisional|prevista?)\b", norm(description)):
        return ""
    if len(_TIME_TOKEN.findall(description)) != 1:
        return ""
    m = _EXPLICIT_START.search(description)
    if not m:
        return ""
    return "%02d:%02d" % (int(m.group(1)), int(m.group(2) or 0))


def active(events, t0):
    """{clave: planes} de las páginas que hoy se publican indexables y se enlazan."""
    out = {}
    for key in ORDER:
        if not in_season(key, t0):
            continue
        its = items(key, events, t0)
        if len(its) >= PAGES[key][4]:
            out[key] = its
    return out
