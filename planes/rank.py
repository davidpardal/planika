"""Relevancia de los planes: qué sale primero en la portada y en la fila «⭐ Destacados».

Dos piezas, las dos a partir de los datos (sin listas fijas de provincias ni de países):

- quality(e): nota de 0 a 10 de lo completa y comprensible que es la ficha (descripción, imagen, hora, lugar,
  coordenadas, precio, enlace, título descriptivo y, fuera de España, si está traducida). Se calcula al generar los
  datos, que es cuando se tienen la descripción y la imagen, y viaja en core.js (r[19]) para que la web no tenga que
  descargar los detalles para ordenar.
- order(items, ctx) y pick(items, ctx, n): el orden de la lista y la selección de destacados. La lista sigue yendo por
  días (el más cercano primero); dentro de cada día manda la relevancia (nota, plan de un solo día, país del contexto)
  con diversidad: en cada tramo de 12 tarjetas ninguna fuente, ciudad, provincia, serie («Durangoko Azoka 2026: …»),
  tipo de plan ni título repetido acapara la pantalla. Nada se borra: lo de otros países sigue en el catálogo y sale
  cuando se busca, se elige ese lugar o la ubicación está cerca; en la portada general va detrás de lo de España.

site/rank.js hace exactamente lo mismo en el navegador; tests/test_rank.py comprueba que los dos ordenan igual.
"""
import re
import unicodedata
from collections import defaultdict

from .util import country, display_title, is_permanent

# Penalización por país fuera del contexto: más que cualquier diferencia de nota (0-10), así lo de fuera va detrás
# de todo lo de España en el mismo día, pero sigue en la lista.
FOREIGN = 20
WINDOW = 12            # tramo de tarjetas en el que se mira la diversidad
HEAD = 60              # posiciones de cada día que se eligen con diversidad (el resto, por relevancia)
LIMIT = 300            # a partir de aquí ya no se diversifica (nadie llega tan abajo sin filtrar)
LOOK = 250             # candidatos que se miran para cada posición
# Máximo por tramo y peso de saltárselo (se elige el candidato que menos pesa; a igualdad, el más relevante)
CAPS = (("dup", 1, 4), ("ser", 1, 3), ("src", 3, 2), ("city", 2, 2), ("prov", 3, 1), ("cat", 3, 1))
# En Destacados, además, como mucho 3 del mismo día: la fila enseña los próximos días, no repite la lista de hoy
PICK_CAPS = (("dup", 1, 4), ("ser", 1, 3), ("src", 2, 2), ("city", 2, 2), ("day", 3, 2), ("prov", 2, 1), ("cat", 2, 1))
PICK_MIN_Q = 5         # nota mínima para entrar en Destacados por selección automática
PICK_POOL = 30         # candidatos de cada día para Destacados (los primeros de ese día, ya variados)
PICK_DAYS = 7          # sin fechas elegidas, los destacados son de los próximos 7 días

GENERIC_VENUES = {"lieu", "lugar", "varios", "varios lugares", "por determinar", "sin determinar", "a determinar",
                  "tbd", "online", "on line", "consultar", "ver descripcion", "ver programa"}
# Palabras muy frecuentes de cada idioma: bastan para ver si una descripción de fuera de España está sin traducir
_ES_WORDS = re.compile(r"\b(el|los|las|del|y|con|una|para|por|que|este|esta|se|al|como|sus|entre)\b", re.I)
_FR_WORDS = re.compile(r"\b(le|les|des|du|et|au|aux|pour|avec|une|est|sur|dans|vous|nous|cette|ce|qui|leur)\b", re.I)
_SERIES = re.compile(r"^(.{6,60}?)\s*(?::|\s[-–|]\s)\s*\S")


def norm(s):
    """Igual que norm() de app.js: sin tildes y en minúsculas."""
    s = unicodedata.normalize("NFD", str(s or ""))
    return "".join(ch for ch in s if not 0x300 <= ord(ch) <= 0x36F).lower()


def series(title):
    """Serie a la que pertenece un plan por su título: «Durangoko Azoka 2026: Presentación…» -> «durangoko azoka 2026»."""
    m = _SERIES.match(str(title or ""))
    return " ".join(norm(m.group(1)).split()) if m else ""


def generic_titles(events):
    """Títulos que se repiten en 4 o más ciudades («Visita guiada», «Mercado de Navidad»): sin la ciudad no dicen qué es."""
    cities = defaultdict(set)
    for e in events:
        cities[" ".join(norm(display_title(e)).split())].add(norm(e.get("city") or e.get("province_code")))
    return frozenset(t for t, c in cities.items() if len(c) >= 4)


def descriptive(e, title=None, generic=frozenset()):
    """¿El título dice qué es? Al menos dos palabras y 8 letras, que no sea solo la sala o la ciudad ni un genérico."""
    t = title if title is not None else display_title(e)
    n = " ".join(norm(t).split())
    if len(re.findall(r"\w+", t)) < 2 or len(t.strip()) < 8:
        return False
    if n in generic or n in (norm(e.get("venue")).strip(), norm(e.get("city")).strip()):
        return False
    return True


def foreign_text(text):
    """Texto (de un plan de fuera de España) que no está en español: más palabras francesas que españolas."""
    t = text or ""
    fr, es = len(_FR_WORDS.findall(t)), len(_ES_WORDS.findall(t))
    return fr >= 2 and fr > es


# Idioma de los planes de fuera de España según su país (igual que LANG_OF de app.js)
LANG_OF = {"FR": ("fr", "francés"), "PT": ("pt", "portugués"), "IT": ("it", "italiano"), "DE": ("de", "alemán"),
           "GB": ("en", "inglés"), "IE": ("en", "inglés"), "AD": ("ca", "catalán")}


def text_lang(e):
    """Textos de un plan de fuera de España que siguen en su idioma: para no presentarlos como texto en español.
    Devuelve {} o {"code", "t" (título sin traducir), "d" (descripción sin traducir), "note" (aviso para la tarjeta)}."""
    lang = LANG_OF.get(country(e.get("province_code")))
    if not lang:
        return {}
    t = not e.get("title_es")
    desc = e.get("description") or ""
    d = bool(desc) and (foreign_text(desc) if lang[0] == "fr" else t)
    note = ("Texto en %s, sin traducir" if t and d else "Título en %s, sin traducir" if t else
            "Descripción en %s, sin traducir" if d else "") % lang[1] if (t or d) else ""
    return {"code": lang[0], "t": t, "d": d, "note": note}


def quality(e, generic=frozenset()):
    """Nota de 0 a 10: lo completa, clara y comprensible que es la ficha. No inventa nada: solo mira lo que hay."""
    q = 0
    n = len(" ".join((e.get("description") or "").split()))
    q += 2 if n >= 80 else 1 if n >= 30 else 0
    q += 1 if e.get("image") else 0
    q += 1 if (e.get("time") or is_permanent(e)) else 0
    venue = " ".join(norm(e.get("venue")).split())
    q += 1 if (venue and venue not in GENERIC_VENUES) or (e.get("address") or "").strip() else 0
    q += 1 if e.get("lat") is not None and e.get("lon") is not None else 0
    q += 1 if e.get("free") or (e.get("price") or "").strip() else 0
    q += 1 if re.match(r"^https?://", (e.get("url") or e.get("tickets_url") or "").strip(), re.I) else 0
    q += 2 if descriptive(e, generic=generic) else 0
    if country(e.get("province_code")) != "ES":
        if not e.get("title_es"):
            q -= 2
        if foreign_text(e.get("description")):
            q -= 1
    return max(0, min(10, q))


def span_days(e):
    from datetime import date
    try:
        return (date.fromisoformat(e["end"]) - date.fromisoformat(e["start"])).days
    except (KeyError, ValueError):
        return 0


def item(e, day, q):
    """Lo que el ranking necesita de un plan (mismos campos que rankItem() de app.js)."""
    t = display_title(e)
    return {"id": e["id"], "day": day, "q": q, "cc": country(e.get("province_code")), "src": e.get("source") or "",
            "city": norm(e.get("city")).strip(), "prov": e.get("province_code") or "", "cat": e.get("category") or "",
            "ser": series(t), "dup": " ".join(norm(t).split()) + "|" + norm(e.get("city")).strip(),
            "one": 1 if (e.get("sessions") or span_days(e) == 0) else 0, "span": span_days(e),
            "time": e.get("time") or "99", "ft": 1 if e.get("featured") else 0}


def score(it, ctx):
    s = it["q"] + it["one"]
    if it["span"] > 30 and not it["one"]:
        s -= 1  # exposición de meses: menos «plan para hoy» que lo que solo pasa ese día
    if ctx.get("country") and it["cc"] != ctx["country"]:
        s -= FOREIGN
    return s


def _key(it, s):
    return (-s, it["time"], it["id"])


def _diversify(cands, caps, n, ctx, window=WINDOW):
    """Elige n de cands (ya ordenados por relevancia) sin que una misma clave pase de su máximo en cada tramo."""
    caps = [c for c in caps if ctx.get("national") or c[0] != "prov"]
    home = ctx.get("country")

    def band(c):  # la variedad nunca pasa lo de fuera delante de lo del país de la agenda
        return 1 if home and c["cc"] != home else 0
    out, pool = [], list(cands)
    while pool and len(out) < n:
        recent = out[-(window - 1):] if window > 1 else []
        counts = {k: defaultdict(int) for k, _, _ in caps}
        for r in recent:
            for k, _, _ in caps:
                if r[k]:
                    counts[k][r[k]] += 1
        best, best_w, b0 = 0, None, band(pool[0])
        for i, c in enumerate(pool[:LOOK]):
            if band(c) != b0:
                break
            w = sum(weight for k, cap, weight in caps if c[k] and counts[k][c[k]] >= cap)
            if best_w is None or w < best_w:
                best, best_w = i, w
                if w == 0:
                    break
        out.append(pool.pop(best))
    return out + pool


def order(items, ctx):
    """Orden de la lista: por días y, dentro de cada día, por relevancia con diversidad. items: dicts de item()."""
    days = defaultdict(list)
    for it in items:
        days[it["day"]].append(it)
    out = []
    for day in sorted(days):
        b = sorted(days[day], key=lambda it: _key(it, score(it, ctx)))
        if len(out) < LIMIT:
            b = _diversify(b, CAPS, min(HEAD, len(b)), ctx)
        out.extend(b)
    return out


def pick(items, ctx, n=10):
    """Selección automática para «⭐ Destacados»: los mejores de los próximos días, variados. Solo fichas completas
    (nota >= 5), sin visitas permanentes y, si el contexto tiene país (portada general), solo de ese país."""
    today = ctx.get("today") or ""
    tomorrow = ctx.get("tomorrow") or ""

    def s(it):
        return score(it, ctx) + (2 if it["day"] == today else 1 if it["day"] == tomorrow else 0)
    days = defaultdict(list)
    for it in items:
        if it["q"] >= PICK_MIN_Q and it["day"] < "9999" and (not ctx.get("country") or it["cc"] == ctx["country"]):
            days[it["day"]].append(it)
    # Primero los mejores y variados de cada día (como en la lista); luego, de entre todos, la fila
    pool = []
    for day in sorted(days):
        b = sorted(days[day], key=lambda it: (-s(it), it["time"], it["id"]))
        pool.extend(_diversify(b, CAPS, min(PICK_POOL, len(b)), ctx)[:PICK_POOL])
    pool.sort(key=lambda it: (-s(it), it["day"], it["time"], it["id"]))
    return _diversify(pool, PICK_CAPS, n, ctx, window=n)[:n]


def qualities(events):
    """{id: nota} de todo el catálogo (los títulos genéricos salen del propio catálogo)."""
    generic = generic_titles(events)
    return {e["id"]: quality(e, generic) for e in events}


def home_order(events, qualities, t0=None):
    """Orden de la portada general (España primero, variado) para core.js y el HTML estático: los primeros bloques de
    detalles son justo los de las primeras tarjetas. events: lista ya en static.default_order; qualities: {id: nota}."""
    from .static import iso, next_session, today
    t0 = t0 or iso(today())
    items, by_id = [], {}
    for e in events:
        day = "9999-12-31" if is_permanent(e) else max(next_session(e, t0), t0)
        items.append(item(e, day, qualities.get(e["id"], 0)))
        by_id[e["id"]] = e
    return [by_id[it["id"]] for it in order(items, {"country": home_country(events), "national": True})]


def home_country(events):
    """País de la agenda: el de la mayoría de los planes (igual que HOME_CC de app.js)."""
    n = defaultdict(int)
    for e in events:
        n[country(e.get("province_code"))] += 1
    return max(sorted(n), key=lambda c: n[c]) if n else "ES"
