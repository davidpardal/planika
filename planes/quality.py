# -*- coding: utf-8 -*-
"""Calidad de los datos de los planes: cancelados y aplazados, y enlaces de entradas que ya no existen.

Cancelados y aplazados: solo cuando la fuente lo dice en el título con una marca explícita («ANULADO. …»,
«(suspendido) …», «… (Actividad cancelada)», «… *Suspès», «[Cancelado]»…), en castellano, catalán, euskera,
gallego, francés o inglés. Nunca por la descripción: «un espacio escénico suspendido entre siglos» o «han sido
suspendidos dos de los grupos» no cancelan el plan. «Aplazado al 28 de enero» (con la fecha nueva) sigue en pie.
Los cancelados salen de la agenda; su ficha sigue publicada con el aviso «Cancelado según la fuente»
(static.write_gone_pages), así que la dirección no se rompe.

Enlaces de entradas: se comprueban unos cuantos en cada publicación (presupuesto) y se guardan en caché. Solo se da
por roto un enlace que responde 404 o 410, o cuyo dominio no existe, dos veces seguidas en días distintos; un 403
(protección contra robots), un 5xx o un corte cuentan como «no se ha podido comprobar». Si está roto, el plan pierde
el botón «Entradas» y se queda el enlace a la fuente.
"""
import json
import os
import re
import time
from datetime import timedelta

from .util import iso, today

# Marcas, por idioma. Las de aplazamiento van aparte: con fecha nueva el plan sigue en pie.
_CANCEL_WORDS = (r"anulad[oa]s?|cancelad[oa]s?|suspendid[oa]s?|desconvocad[oa]s?"  # es, gl
                 r"|susp[eè]s|suspesa|cancel[·.l]?lad[ao]|cancel[·.l]?lat|anul[·.l]?lad[ao]|anul[·.l]?lat"  # ca
                 r"|bertan behera"  # eu
                 r"|annul[ée]e?s?|suspendue?s?"  # fr
                 r"|cancell?ed|called off")  # en
_POSTPONE_WORDS = r"aplazad[oa]s?|ajornad[ao]|ajornat|aprazad[oa]s?|atzeratu[a]?|report[ée]e?s?|postponed"
_MARK = r"(?:%s|%s)" % (_CANCEL_WORDS, _POSTPONE_WORDS)
_LEAD = r"(?:actividad|actividade|activitat|evento|event|concierto|concert|función|funció|sesión|sessió|espectáculo|partido)\s+"
_PATTERNS = [
    # Al principio: «ANULADO. Exposición…», «(suspendido) Loraldia…», «CANCELADO: …», «[Cancelado] …»
    re.compile(r"^\s*[(\[*]?\s*(?:%s)?(%s)\s*[)\]*]?\s*(?:[.:|\-–—]|[)\]*]|$)" % (_LEAD, _MARK), re.I),
    # Entre paréntesis o corchetes en cualquier sitio: «(Actividad cancelada)», «(CANCELADO)», «(aplazado al 28 de enero…)»
    re.compile(r"[(\[]\s*(?:%s)?(%s)\b[^)\]]*[)\]]" % (_LEAD, _MARK), re.I),
    # Al final tras un asterisco, guion o barra: «Taller "Glitch Cam" *Suspès», «Concierto - CANCELADO»
    re.compile(r"(?:\*|\s[\-–—|]|:)\s*(%s)\s*[.!]?\s*$" % _MARK, re.I),
]
# «Aplazado al 28 de enero», «ajornat al 12 de març», «reporté au 3 mars»: el plan lleva ya la fecha nueva
_NEW_DATE = re.compile(r"(?:%s)\s+(?:al|a|para el|hasta el|fins al|au|to|until)\s+\d" % _POSTPONE_WORDS, re.I)
_POSTPONE_RE = re.compile(_POSTPONE_WORDS, re.I)


def cancel_status(ev):
    """«cancelado», «aplazado» o "" según las marcas explícitas del título."""
    title = ev.get("title") or ""
    for rx in _PATTERNS:
        m = rx.search(title)
        if m:
            if _POSTPONE_RE.fullmatch(m.group(1)):
                return "" if _NEW_DATE.search(title) else "aplazado"
            return "cancelado"
    return ""


def drop_cancelled(events):
    """Separa los cancelados y aplazados sin fecha nueva. Devuelve (planes, {id: estado})."""
    keep, gone = [], {}
    for e in events:
        st = cancel_status(e)
        if st:
            gone[e["id"]] = st
        else:
            keep.append(e)
    return keep, gone


# ---------------------------------------------------------------- enlaces de entradas

RECHECK_DAYS = 14   # un enlace que funciona se vuelve a mirar pasado este tiempo
BAD_TO_BREAK = 2    # respuestas «no existe» seguidas (en días distintos) para darlo por roto
_UA = "Mozilla/5.0 (compatible; PlanikaBot/1.0; +https://planikaapp.com/fuentes.html)"


def _probe(url, timeout=8):
    """Código HTTP (int), «dns» si el dominio no existe o «err» si no se ha podido comprobar."""
    import requests
    try:
        r = requests.head(url, allow_redirects=True, timeout=timeout, headers={"User-Agent": _UA})
        if r.status_code in (400, 403, 405, 501):  # hay servidores que no aceptan HEAD: se prueba con GET
            r = requests.get(url, allow_redirects=True, timeout=timeout, headers={"User-Agent": _UA}, stream=True)
            r.close()
        return r.status_code
    except requests.exceptions.ConnectionError as exc:
        text = str(exc)
        if "NameResolutionError" in text or "Name or service not known" in text or "nodename nor servname" in text:
            return "dns"
        return "err"
    except Exception:  # noqa: BLE001 - un enlace raro no debe parar la publicación
        return "err"


def is_bad(status):
    return status in (404, 410, "dns")


def load_cache(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def save_cache(path, cache):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:  # una línea por enlace: el diff diario en git es pequeño
        fh.write("{\n" + ",\n".join("%s:%s" % (json.dumps(k, ensure_ascii=False), json.dumps(cache[k], sort_keys=True))
                                     for k in sorted(cache)) + "\n}\n")
    os.replace(tmp, path)


def check_tickets(events, cache_path, budget, log, probe=None, t0=None, deadline_s=120, workers=8):
    """Comprueba hasta `budget` enlaces de entradas (primero los nuevos, luego los más antiguos) y quita el botón
    «Entradas» de los planes cuyo enlace está roto. Devuelve (comprobados, rotos)."""
    probe = probe or _probe
    t0 = t0 or iso(today())
    cache = load_cache(cache_path)
    urls = sorted({e["tickets_url"] for e in events if re.match(r"^https?://", e.get("tickets_url") or "")})
    present = set(urls)
    cache = {u: v for u, v in cache.items() if u in present}  # fuera los que ya no usa ningún plan
    limit = iso(_date(t0) - timedelta(days=RECHECK_DAYS))
    new = [u for u in urls if u not in cache]
    # Un «no existe» se confirma al día siguiente; los demás se repasan cuando la comprobación tiene más de 14 días
    confirm = [u for u in urls if u in cache and cache[u].get("bad", 0) == 1 and cache[u].get("d") != t0]
    old = sorted((u for u in urls if u in cache and u not in confirm and cache[u].get("d", "") < limit),
                 key=lambda u: cache[u].get("d", ""))
    todo = new + confirm + old
    todo = todo[:max(0, int(budget))]
    checked = 0
    if todo:
        from concurrent.futures import ThreadPoolExecutor, as_completed
        started = time.time()
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = {pool.submit(probe, u): u for u in todo}
            for fut in as_completed(futs):
                u = futs[fut]
                try:
                    st = fut.result()
                except Exception:  # noqa: BLE001
                    st = "err"
                prev = cache.get(u, {})
                bad = prev.get("bad", 0)
                if is_bad(st):
                    bad = bad + 1 if prev.get("d") != t0 else max(bad, 1)
                elif st != "err":
                    bad = 0
                cache[u] = {"d": t0, "s": st, "bad": bad}
                checked += 1
                if time.time() - started > deadline_s:
                    for f in futs:
                        f.cancel()
                    break
    broken = {u for u, v in cache.items() if v.get("bad", 0) >= BAD_TO_BREAK}
    n = 0
    for e in events:
        if e.get("tickets_url") in broken:
            e["tickets_url"] = ""
            n += 1
    save_cache(cache_path, cache)
    log("Enlaces de entradas: %d comprobados hoy, %d rotos (%d planes sin botón «Entradas»), %d en caché"
        % (checked, len(broken), n, len(cache)))
    return checked, len(broken)


def _date(s):
    from datetime import datetime
    return datetime.strptime(s, "%Y-%m-%d").date()
