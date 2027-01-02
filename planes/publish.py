# -*- coding: utf-8 -*-
"""Salidas derivadas: agrupación de sesiones, salud de fuentes, feeds RSS, páginas estáticas y sitemap."""
import html
import json
import os
import re
from datetime import datetime, timedelta

from . import legal, rank, seo, static, temporada
from .classify import CATEGORIES, ORGANIZER_ONLY
from .marca import brand
from .util import AGENDA_DAYS, PROVINCIAS, country, display_title, featured_priority, is_permanent, iso, norm, now_madrid, stamp, today

SITE_URL = static.SITE_URL  # configurable con la variable de entorno PLANIKA_SITE_URL
CAT_NAME = {k: n for k, n, _ in CATEGORIES}
CAT_ICON = {k: i for k, _, i in CATEGORIES}


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", norm(s)).strip("-")

# ---------------------------------------------------------------- sesiones


def group_sessions(events):
    """Une las funciones repetidas de un mismo plan (mismo título, lugar y provincia) en una sola tarjeta."""
    groups = {}
    singles = []
    for e in events:
        if e.get("sessions"):
            singles.append(e)
            continue
        if e["start"] != e["end"]:
            singles.append(e)
            continue
        key = (norm(e["title"])[:60], norm(e.get("venue") or e.get("city"))[:40], e["province_code"])
        groups.setdefault(key, []).append(e)
    out = list(singles)
    merged = 0
    for key, items in groups.items():
        if len(items) < 2:
            out.extend(items)
            continue
        items.sort(key=lambda x: (x["start"], x["time"]))
        sessions = []
        for it in items:
            if it["start"] not in sessions:
                sessions.append(it["start"])
        if len(sessions) < 2:
            out.extend(items)
            continue
        base = dict(max(items, key=featured_priority))
        base["sessions"] = sessions
        base["start"], base["end"] = sessions[0], sessions[-1]
        for k in ("tickets_url", "image", "description", "price"):
            if not base.get(k):
                base[k] = next((it[k] for it in items if it.get(k)), base.get(k))
        out.append(base)
        merged += len(items) - 1
    return out, merged

# ---------------------------------------------------------------- salud de fuentes


def update_health(path, source_meta):
    try:
        with open(path, encoding="utf-8") as fh:
            health = json.load(fh)
    except (OSError, ValueError):
        health = {"history": {}}
    hist = health.setdefault("history", {})
    day = iso(today())
    alerts = []
    for s in source_meta:
        h = hist.setdefault(s["key"], [])
        h = [x for x in h if x["date"] != day][-29:]
        prev = [x["count"] for x in h[-7:]]
        h.append({"date": day, "count": s["count"], "error": s.get("error", ""),
                  "reused_count": s.get("reused_count", 0), "stale_from": s.get("stale_from", "")})
        hist[s["key"]] = h
        if s["key"] in ("ticketmaster", "lorca", "organizadores"):
            continue  # opcional, fuente parada conocida o que depende de los envíos
        if s.get("error") or s.get("stale_from"):
            status = "descarga parcial" if s.get("partial") else "sin datos nuevos"
            detail = " · " + s["error"] if s.get("error") else ""
            if s.get("stale_from"):
                detail += " · %d planes recuperados (el más antiguo del %s)" % (s.get("reused_count", s["count"]), s["stale_from"])
            alerts.append("%s: %s%s" % (s["name"], status, detail))
            continue
        if prev:
            ref = sorted(prev)[len(prev) // 2]
            if s["count"] == 0 and ref > 0:
                alerts.append("%s: 0 eventos (antes %d)%s" % (s["name"], ref, " · " + s["error"] if s.get("error") else ""))
            elif ref >= 20 and s["count"] < ref * 0.4:
                alerts.append("%s: %d eventos, un %d%% menos que los últimos días (%d)" % (s["name"], s["count"], round(100 - 100.0 * s["count"] / ref), ref))
    health["updated_at"] = stamp()
    health["alerts"] = alerts
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(health, fh, ensure_ascii=False, indent=1)
    return alerts

# ---------------------------------------------------------------- RSS


def _when_short(e):
    if is_permanent(e):
        return static.permanent_label(e)
    return e["start"] if e["start"] == e["end"] else "%s – %s" % (e["start"], e["end"])


def _rss(title, link, desc, items):
    def item(e):
        when = _when_short(e)
        where = " · ".join(x for x in (e.get("venue"), e.get("city"), e.get("province")) if x)
        body = "%s%s. %s%s" % (when, " " + e["time"] if e.get("time") else "", where, (". " + e["description"]) if e.get("description") else "")
        return ("<item><title>%s</title><link>%s</link><guid isPermaLink=\"false\">%s</guid><category>%s</category>"
                "<description>%s</description></item>") % (
            html.escape(display_title(e)), html.escape(e.get("url") or e.get("tickets_url") or SITE_URL + "/?e=" + e["id"]),
            e["id"], html.escape(CAT_NAME.get(e["category"], "Otros")), html.escape(body))
    return ("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<rss version=\"2.0\"><channel><title>%s</title><link>%s</link>"
            "<description>%s</description><language>es</language><lastBuildDate>%s</lastBuildDate>%s</channel></rss>\n") % (
        html.escape(title), html.escape(link), html.escape(desc),
        now_madrid().strftime("%a, %d %b %Y %H:%M:%S %z"), "".join(item(e) for e in items))


def write_feeds(out_dir, events, days=30):
    os.makedirs(out_dir, exist_ok=True)
    limit = iso(today() + timedelta(days=days))
    # El feed nacional es la agenda de los próximos días: las visitas permanentes
    # (sin fecha) no deben ocupar esos 150 huecos. Sí entran en el feed de su
    # provincia, detrás de lo fechado, para que una provincia sin agenda no quede vacía.
    soon = [e for e in events if e["start"] <= limit and not is_permanent(e)]
    soon.sort(key=lambda e: (max(e["start"], iso(today())), e.get("time") or ""))
    permanents = [e for e in events if is_permanent(e)]
    permanents.sort(key=lambda e: e["title"])
    written = []
    with open(os.path.join(out_dir, "todos.xml"), "w", encoding="utf-8") as fh:
        fh.write(_rss("Planika · próximos planes en España", SITE_URL, "Planes de los próximos %d días" % days, soon[:150]))
    written.append("todos.xml")
    for code, name, _ in PROVINCIAS:
        dated = [e for e in soon if e["province_code"] == code]
        extra = [e for e in permanents if e["province_code"] == code]
        items = (dated + extra)[:120]
        if not items:
            continue
        fn = "provincia-%s.xml" % code
        with open(os.path.join(out_dir, fn), "w", encoding="utf-8") as fh:
            fh.write(_rss("Planika · %s" % name, "%s/?prov=%s" % (SITE_URL, code), "Planes de ocio en %s los próximos %d días" % (name, days), items))
        written.append(fn)
    for key, name, _ in CATEGORIES:
        items = [e for e in soon if in_cat(e, key)][:120]
        if not items:
            continue
        fn = "tipo-%s.xml" % key
        with open(os.path.join(out_dir, fn), "w", encoding="utf-8") as fh:
            fh.write(_rss("Planika · %s" % name, "%s/?cat=%s" % (SITE_URL, key), "%s en toda España los próximos %d días" % (name, days), items))
        written.append(fn)
    return written

# ---------------------------------------------------------------- páginas estáticas


_PAGE = """<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>%(seo_title)s · Planika</title><meta name="description" content="%(desc)s">
<meta name="robots" content="%(robots)s">
<link rel="canonical" href="%(canonical)s">
<meta property="og:site_name" content="Planika"><meta property="og:locale" content="es_ES"><meta property="og:type" content="website">
<meta property="og:title" content="%(seo_title)s"><meta property="og:description" content="%(desc)s"><meta property="og:url" content="%(canonical)s">
<meta property="og:image" content="%(site)s/og.jpg"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="%(seo_title)s"><meta name="twitter:description" content="%(desc)s"><meta name="twitter:image" content="%(site)s/og.jpg"><meta name="theme-color" content="#ffd23f">
<link rel="stylesheet" href="%(up)sstyles.css?v=2"><link rel="icon" href="%(up)sicon.svg" type="image/svg+xml">
%(rss_link)s<script type="application/ld+json">%(jsonld)s</script>
%(analytics)s
<script defer src="%(up)sagenda-actions.js"></script>
<script defer src="%(up)scalendar.js?v=2"></script>
</head><body>
<header class="hero"><div class="wrap">""" + brand("%(home)s") + """
<h1 class="tagline">%(h1)s</h1><p class="lead">%(lead)s</p>
<p class="meta">%(cta)s%(rss_btn)s%(updated)s</p></div></header>
<main class="wrap">%(crumbs)s
%(intro)s
<h2 style="margin:22px 0 10px">%(list_title)s</h2>
%(cards)s
%(more)s
<nav class="foot" style="border:0;margin-top:30px"><h2>Otras páginas</h2>%(links)s
<p>Blog: <a href="%(up)sblog/que-hacer-en-madrid-este-fin-de-semana.html">Qué hacer en Madrid este fin de semana</a> · <a href="%(up)sblog/planes-gratis-con-ninos.html">Planes gratis con niños</a> · <a href="%(up)sblog/publicar-evento-gratis-organizadores.html">Publicar tu evento gratis</a></p>
<p><a href="%(up)spromociona-tu-evento.html">¿Organizas un evento o tienes un local de ocio? Publícalo gratis en Planika</a> · <a href="%(up)sprivacidad.html">Privacidad y cookies</a> · <a href="%(up)sprivacidad.html#cookies" data-privacy-settings>Configurar cookies</a> · <a href="%(up)saviso-legal.html">Aviso legal</a> · <a href="https://www.instagram.com/planikaapp/" target="_blank" rel="noopener">Instagram</a></p></nav>
</main></body></html>
"""


# «Publica tu evento»: formulario propio (los envíos se guardan en Supabase con submit_event, avisan por correo y se
# aprueban en el panel, planikaapp.com/panel.html), precios de los destacados, un ejemplo real y cifras del día.
PROMO_API = "https://rqjrrdtdscvcimwzrwxj.supabase.co/rest/v1/rpc/submit_event"
PROMO_KEY = "sb_publishable_1gASlwY1wubC872dD5SJMw_4txaahRF"  # clave pública: solo llama a funciones con validación
# Precios (diciembre de 2026): tarifas al mes, las mismas para eventos y locales, y oferta de lanzamiento arriba del
# todo: publicar y destacar es gratis hasta nueva fecha (LAUNCH_FREE = False cuando acabe). Las claves («local_basico»…)
# son las que admite submit_event (supabase/eventos_organizadores.sql); «destacado», «destacado_instagram»,
# «local_bienvenida», «gratis» y «bono» quedan de envíos anteriores.
LAUNCH_FREE = True
PRICES = [  # (opción del formulario, nombre, precio al mes, qué incluye)
    ("local_basico", "Básico", "9,95 €", "1 evento promocionado, destacado en cabecera de los planes de vuestra ciudad."),
    ("local_plus", "Plus", "14,95 €", "1 evento promocionado + Reel de Instagram + story."),
    ("local_premium", "Premium", "50 €", "5 eventos promocionados, con un Reel y una story por evento."),
]

_PROMO = """<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Publica tu evento o tu local de ocio gratis · Planika</title><meta name="description" content="¿Organizas conciertos, teatro o talleres, o tienes un escape room, una bolera o un parque de bolas? Publícalo en Planika: ficha propia, destacada en tu provincia y tu categoría, con enlace a tu web. Ahora, gratis por el lanzamiento; después, desde 9,95 € al mes.">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="%(site)s/promociona-tu-evento.html">
<meta property="og:site_name" content="Planika"><meta property="og:locale" content="es_ES"><meta property="og:type" content="website">
<meta property="og:title" content="Publica tu evento o tu local de ocio gratis en Planika"><meta property="og:description" content="Ficha propia, destacada en tu provincia y tu categoría, con enlace a tus entradas. Gratis por el lanzamiento; después, desde 9,95 € al mes."><meta property="og:url" content="%(site)s/promociona-tu-evento.html">
<meta property="og:image" content="%(site)s/og.jpg"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Publica tu evento gratis · Planika"><meta name="twitter:description" content="Ficha propia, en tu provincia y tu categoría, con enlace a tus entradas. Gratis por el lanzamiento y sin registro."><meta name="twitter:image" content="%(site)s/og.jpg"><meta name="theme-color" content="#ffd23f">
<link rel="stylesheet" href="styles.css"><link rel="icon" href="icon.svg" type="image/svg+xml">
<style>
.pr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:18px}
.pr{background:var(--white);border:var(--b);border-radius:var(--r);box-shadow:6px 6px 0 var(--ink);padding:16px 16px 14px}
.pr.on{background:var(--yellow)}
.pr h3{margin:0 0 2px;font-size:18px}.pr .eur{font-size:34px;font-weight:900;letter-spacing:-.02em;margin:2px 0 6px}.pr .eur small{font-size:16px;font-weight:700;letter-spacing:0}
.pr p{margin:0;font-size:14px;line-height:1.45}
.launch{margin:12px 0 4px;padding:12px 14px;border:var(--b);border-radius:var(--r-in);background:#e3faf6;font-weight:800}
.pf{display:grid;gap:14px;background:var(--white);border:var(--b);border-radius:var(--r);box-shadow:6px 6px 0 var(--ink);padding:18px}
.pf label{display:grid;gap:5px;font-weight:800;font-size:14px}
.pf label small{font-weight:600;color:#5b556d}
.pf input,.pf select,.pf textarea{font:inherit;font-size:16px;padding:10px 12px;border:var(--b);border-radius:var(--r-in);background:#fff;color:var(--ink);width:100%%;box-sizing:border-box}
.pf textarea{min-height:120px;resize:vertical}
.pf .two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.pf .opts{display:grid;gap:8px}
.pf .opt{display:flex;gap:10px;align-items:center;font-weight:700;border:var(--b);border-radius:var(--r-in);padding:9px 12px;background:#fff}
.pf .opt input,.pf .chk input{width:auto;margin:0}
.pf .chk{display:flex;gap:10px;align-items:flex-start;font-weight:600}
.pf details{border:var(--b);border-radius:var(--r-in);padding:10px 12px;background:#fffdf3}
.pf details[open]{display:grid;gap:14px}
.pf summary{font-weight:900;cursor:pointer;list-style-position:inside}
#pfAddrMain:empty,#pfAddrMore:empty{display:none}
.pf summary small{font-weight:600;color:#5b556d}
.pf .free{margin:0;padding:10px 12px;border:var(--b);border-radius:var(--r-in);background:#e3faf6;font-weight:800}
.pf .free small{display:block;font-weight:600;margin-top:3px}
.pf .hp{position:absolute;left:-5000px;width:1px;height:1px;overflow:hidden}
.pf .msg{margin:0;padding:12px 14px;border-radius:var(--r-in);font-weight:800}
.pf .msg.ok{background:#e3faf6;border:2px solid #1fa99b}.pf .msg.err{background:#ffe3ee;border:2px solid #ff3d81}
.find{display:flex;gap:10px;flex-wrap:wrap}.find input{flex:1 1 220px;font:inherit;font-size:16px;padding:10px 12px;border:var(--b);border-radius:var(--r-in)}
@media (max-width:420px){.pf .two{grid-template-columns:1fr}}
</style>
<script type="application/ld+json">%(jsonld)s</script>
%(analytics)s
</head><body>
<header class="hero"><div class="wrap">""" + brand("./") + """
<h1 class="tagline">Publica tu evento gratis</h1>
%(launch)s
<p class="lead">%(n_events)s planes de %(n_provs)d provincias · Sin registro · <a href="#precios">Ver condiciones</a></p></div></header>
<main class="wrap">
<section class="pf" id="publicar" style="margin:20px auto">
<h2 style="margin:0">Pega el enlace de tu evento</h2>
<p>Usa la ficha pública del evento o la página de entradas. Comprueba los datos antes de enviar.</p>
<label>Enlace del evento<input type="url" required id="sourceUrl" placeholder="https://…" autocapitalize="off" spellcheck="false"></label>
<button class="btn primary" type="button" id="readLink">Rellenar formulario</button>
<small>Solo enlaces públicos. Consultaremos la página para leer el evento. Algunas webs bloquean la lectura.</small>
<details><summary>Usar un cartel o pegar texto</summary>
<p>El cartel se lee en tu dispositivo y no se adjunta.</p>
<label>Elegir cartel <small>JPG, PNG o WebP · Hasta 8 MB</small>
<input id="poster" type="file" accept="image/jpeg,image/png,image/webp"></label>
<label>Texto del evento<textarea id="sourceText" placeholder="Pega aquí el anuncio completo"></textarea></label>
<button class="btn" type="button" id="readText">Extraer datos</button></details>
<p id="importStatus" role="status"></p>
<a href="#pf">Rellenar a mano ↓</a>
</section>
<details style="margin:16px auto"><summary>¿Ya está en la agenda? Buscar mi plan</summary>
<p>Muchos eventos llegan solos desde las agendas de ayuntamientos y diputaciones. Búscalo antes de enviarlo: si ya está y ves algo mal, mándanos la corrección con el formulario.</p>
<form class="find" action="./" method="get" role="search"><input type="search" name="q" placeholder="Nombre del evento o del local" aria-label="Buscar tu evento" required><button class="btn" type="submit">Buscar</button></form>
</details>
<h2 style="margin:20px 0 10px">Revisa y envía tu plan</h2>
<form class="pf" id="pf" novalidate>
%(plan_block)s
<fieldset style="border:0;padding:0;margin:0"><legend style="font-weight:900;margin-bottom:8px">¿Qué publicas?</legend><div class="opts">
<label class="opt"><input type="radio" name="kind" value="evento" checked> Un evento con fecha</label>
<label class="opt"><input type="radio" name="kind" value="lugar"> <span>Un local abierto todo el año <small style="font-weight:600">(escape room, parque de bolas, multiaventura, spa, bodega, glamping…)</small></span></label></div></fieldset>
<label><span data-ev>Nombre del evento *</span><span data-lu hidden>Nombre del local *</span><input name="title" required minlength="3" maxlength="140" autocomplete="off"></label>
<div class="two" data-ev><label>Fecha *<input type="date" name="start" required min="%(today)s"></label><label>Hora<input type="time" name="time"></label></div>
<p class="src" id="pfSchedule" role="status" hidden></p>
<label data-lu hidden>Horario <small>(p. ej. de martes a domingo, de 11:00 a 21:00)</small><input name="horario" maxlength="200"></label>
<div class="two"><label>Provincia *<select name="province_code" required><option value="">Elige…</option>%(prov_opts)s</select></label><label>Ciudad o pueblo *<input name="city" required minlength="2" maxlength="80"></label></div>
<label data-ev>Lugar * <small>(sala, teatro, plaza…)</small><input name="venue" required minlength="2" maxlength="120"></label>
<div id="pfAddrMain"></div>
<label><span data-ev>Tipo de plan</span><span data-lu hidden>Tipo de local *</span><select name="category"><option value="">Elige…</option>%(cat_opts)s</select></label>
<label>Web del evento, entradas o perfil oficial <small>Si añades las entradas o Instagram en los detalles, puedes dejarlo en blanco.</small><input type="url" name="url" maxlength="400" placeholder="https://"></label>
<label>Descripción <small>Si la dejas vacía, usaremos el nombre y la ubicación.</small><textarea name="description" minlength="20" maxlength="2000"></textarea></label>
<label>Tu correo * <small>(solo para avisarte; no se publica)</small><input type="email" name="email" required maxlength="160" autocomplete="email"></label>
<details id="pfMore"><summary>Añadir más detalles <small>(opcional: precio, entradas, imagen, Instagram…)</small></summary>
<label data-ev>Último día <small>(solo si dura varios días)</small><input type="date" name="end" min="%(today)s"></label>
<div id="pfAddrMore"><label id="pfAddr"><span data-ev>Dirección</span><span data-lu hidden>Dirección *</span><input name="address" maxlength="160"></label></div>
<label>Precio <small>(p. ej. «12 €», «desde 8 €» o «Gratis»)</small><input name="price" maxlength="80"></label>
<label><span data-ev>Enlace de entradas</span><span data-lu hidden>Enlace de reservas</span><input type="url" name="tickets_url" maxlength="400" placeholder="https://"></label>
<label>Imagen <small>(enlace a una foto o cartel)</small><input type="url" name="image" maxlength="400" placeholder="https://"></label>
<label>Organizador<input name="organizer" maxlength="120" autocomplete="organization"></label>
<label>Instagram <small>(vuestro usuario, para etiquetaros en el reel y el post de Instagram)</small><input name="instagram" maxlength="120" placeholder="@vuestrousuario" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
</details>
<div class="hp" aria-hidden="true"><label>Web<input name="hp" tabindex="-1" autocomplete="off"></label></div>
<label class="chk"><input type="checkbox" name="ok" required> <span>Confirmo que puedo publicar este evento o local y su imagen, que los datos son correctos y que he leído la <a href="privacidad.html#organizadores">política de privacidad</a>.</span></label>
<p class="msg" id="pfMsg" role="status" hidden></p>
<button class="btn primary" type="submit" id="pfSend">Enviar a revisión</button>
</form>
<h2 style="margin:22px 0 10px">Así quedará tu evento</h2>
<p>Una ficha propia que Google entiende (fecha, lugar y entradas), y tu evento en los listados de su provincia, su ciudad y su tipo de plan. Este es un plan publicado hoy:</p>
%(example)s
<h2 id="locales" style="margin:26px 0 10px">¿Tienes un local de ocio?</h2>
<p>Escape rooms, boleras, karts, parques de bolas, multiaventura, spas, bodegas, glampings… Tu local sale en tu provincia y tu ciudad, con «Todo el año», tu horario y tu web, en su tipo de plan. Para destacarlo, mira las <a href="#precios">tarifas</a>:</p>
<p>%(local_cats)s</p>
<p><a class="btn primary" href="?tipo=lugar#publicar">Publicar mi local</a></p>
<h2 id="precios" style="margin:26px 0 10px">Precios <small style="font-weight:600">(al mes)</small></h2>
<p>%(price_intro)s</p>
<div class="pr-grid">%(prices)s</div>
<p class="src">Precios con IVA incluido. Mientras dure la oferta de lanzamiento no se cobra nada; antes de cobrar, te escribimos. Pagar solo cambia el orden dentro de Planika y siempre se marca como «Destacado»: la posición en Google no se puede comprar.</p>

<h2 style="margin:26px 0 10px">Cómo funciona</h2>
<ol>
<li><strong>Rellenas el formulario</strong> con los datos de tu evento o tu local. Te llega un correo de confirmación.</li>
<li><strong>Revisamos tu plan</strong> en 24–48 horas habitualmente. Si solo cambia la fecha de un evento ya aprobado, podrás recibir un enlace para confirmar la publicación.</li>
<li><strong>Publicamos los envíos aprobados</strong> en su provincia, ciudad y tipo de plan. Si tu evento es a más de %(agenda_days)d días, esperará a entrar en ese plazo. Te avisamos por correo con el enlace.</li>
</ol>
<h2 style="margin:26px 0 10px">Preguntas frecuentes</h2>
%(faq)s
<p class="src">Al enviar el formulario confirmas que tienes derecho a publicar el evento y su imagen. La exactitud de fechas, horarios y precios es responsabilidad del organizador.</p>
<nav class="foot" style="border:0;margin-top:30px"><h2>Otras páginas</h2><p><a href="./">Inicio</a> · <a href="planes-este-fin-de-semana.html">Planes este fin de semana</a> · <a href="t/musica.html">Conciertos</a> · <a href="fuentes.html">Fuentes</a> · <a href="privacidad.html">Privacidad y cookies</a> · <a href="privacidad.html#cookies" data-privacy-settings>Configurar cookies</a> · <a href="aviso-legal.html">Aviso legal</a> · <a href="https://www.instagram.com/planikaapp/" target="_blank" rel="noopener">Instagram</a></p></nav>
</main>
<script defer src="import-plan.js?v=5"></script>
<script src="publication-window.js"></script>
<script>
(function () {
  var f = document.getElementById('pf'), msg = document.getElementById('pfMsg'), btn = document.getElementById('pfSend');
  var KEYS = ['title', 'start', 'end', 'time', 'horario', 'province_code', 'city', 'venue', 'address', 'category', 'price', 'url', 'tickets_url', 'image', 'description', 'organizer', 'instagram', 'email', 'hp'];
  var Q = new URLSearchParams(location.search), more = document.getElementById('pfMore'), addr = document.getElementById('pfAddr');
  // Medición (solo si hay consentimiento de analítica): quién empieza el formulario, dónde se queda y quién lo envía
  function track(name, params) { try { if (window.gtag) gtag('event', name, params || {}); } catch (e) {} }
  // Evento con fecha o local abierto todo el año: cambian los campos obligatorios. La dirección es obligatoria
  // para un local (va a la vista); para un evento es opcional (va a «Añadir más detalles»).
  function kind() { return (f.querySelector('input[name=kind]:checked') || {}).value || 'evento'; }
  var schedule = document.getElementById('pfSchedule');
  var fmtPublication = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' });
  function scheduledText(start) {
    var windowDates = window.PlanikaPublication;
    var first = windowDates && windowDates.firstDate(start, %(agenda_days)d);
    return first && first > windowDates.today()
      ? 'Si lo aprobamos, podrá aparecer en la agenda a partir del ' + fmtPublication.format(new Date(first + 'T00:00:00Z')) + '.'
      : '';
  }
  function updateSchedule() {
    schedule.textContent = kind() === 'evento' ? scheduledText(f.elements.start.value) : '';
    schedule.hidden = !schedule.textContent;
  }
  f.elements.start.addEventListener('change', updateSchedule);
  function setKind() {
    var lu = kind() === 'lugar';
    f.querySelectorAll('[data-ev]').forEach(function (el) { el.hidden = lu; });
    f.querySelectorAll('[data-lu]').forEach(function (el) { el.hidden = !lu; });
    // Los campos ocultos del otro tipo no deben bloquear la validación.
    ['start', 'time', 'end', 'venue'].forEach(function (name) { f.elements[name].disabled = lu; });
    f.elements.horario.disabled = !lu;
    f.elements.start.required = !lu; f.elements.venue.required = !lu;
    f.elements.address.required = lu; f.elements.address.minLength = lu ? 5 : 0; f.elements.category.required = lu;
    document.getElementById(lu ? 'pfAddrMain' : 'pfAddrMore').appendChild(addr);
    updateSchedule();
  }
  f.querySelectorAll('input[name=kind]').forEach(function (r) { r.addEventListener('change', setKind); });
  if (Q.get('tipo') === 'lugar') f.querySelector('input[name=kind][value=lugar]').checked = true;
  // Desde los correos a locales: el tipo de local ya elegido (escape room, bodega)
  var CAT_FROM = { escape: 'ocio', bodega: 'experiencias' }, cat0 = CAT_FROM[Q.get('utm_content')];
  if (cat0 && Q.get('tipo') === 'lugar') f.elements.category.value = cat0;
  setKind();
  // Solo hitos y tipo. Nunca se envían los valores de los campos a Analytics.
  var started = false, contactReached = false, attempted = false;
  function startForm() {
    if (!started) { started = true; track('publica_form_inicio', { tipo: kind() }); }
  }
  f.addEventListener('input', function (ev) {
    startForm();
    if (!contactReached && ev.target === f.elements.email) {
      contactReached = true;
      track('publica_form_contacto', { tipo: kind() });
    }
  });
  more.addEventListener('toggle', function () { if (more.open) track('publica_form_detalles', { tipo: kind() }); });
  function show(text, ok) { msg.textContent = text; msg.className = 'msg ' + (ok ? 'ok' : 'err'); msg.hidden = false; msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  var pin = Q.get('opcion') && f.querySelector('input[name=plan][value="' + Q.get('opcion') + '"]');
  if (pin) { if (pin.type === 'radio') pin.checked = true; }
  else if (Q.get('opcion') && f.elements.plan && f.elements.plan.type === 'hidden' && /^local_(basico|plus|premium)$/.test(Q.get('opcion'))) f.elements.plan.value = Q.get('opcion');
  // «Gratis» en el precio marca el plan como gratis (antes era una casilla aparte)
  var FREE = /^\\s*(gratis|gratuit[oa]s?|entrada (libre|gratuita)|acceso (libre|gratuito)|libre|0\\s*(€|euros?)?)(?!\\w|[,.]\\d)/i;
  var ONLY_FREE = /^\\s*(gratis|gratuit[oa]s?|entrada (libre|gratuita)|acceso (libre|gratuito)|libre|0\\s*(€|euros?)?)\\s*\\.?\\s*$/i;
  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (btn.disabled) return;
    startForm();
    if (!attempted) {
      attempted = true;
      track('publica_form_intento', { tipo: kind() });
    }
    if (!f.checkValidity()) {
      var bad = f.querySelector(':invalid:not(fieldset)');
      if (bad && more.contains(bad)) more.open = true;  // un campo opcional mal escrito (p. ej. un enlace sin https://)
      track('publica_form_error', { campo: bad ? bad.name : '', origen: 'navegador', tipo: kind() });
      f.reportValidity(); return;
    }
    var p = {};
    KEYS.forEach(function (k) { p[k] = (f.elements[k].value || '').trim(); });
    p.free = FREE.test(p.price);
    if (ONLY_FREE.test(p.price)) p.price = '';
    var pl = f.elements.plan;
    p.plan = (pl && pl.type === 'hidden' ? pl.value : (f.querySelector('input[name=plan]:checked') || {}).value) || 'local_basico';
    p.kind = kind();
    p.confirm_repeat = true;
    if (!p.url) {
      var handle = p.instagram.replace(/^@/, '');
      p.url = p.tickets_url || (/^[a-zA-Z0-9._]{1,30}$/.test(handle) ? 'https://www.instagram.com/' + handle + '/' : '');
      if (!p.url) {
        show('Añade una web pública, un enlace de entradas o tu usuario de Instagram en los detalles.', false);
        f.elements.url.focus(); return;
      }
    }
    if (!p.description) p.description = p.title + ' en ' + (p.venue || p.address) + ', ' + p.city + '. Consulta la información actualizada del organizador en el enlace oficial.';
    if (p.kind === 'lugar') { p.start = p.end = p.time = ''; p.venue = p.title; } else p.horario = '';
    if (p.end && p.end < p.start) { more.open = true; track('publica_form_error', { campo: 'end', origen: 'navegador', tipo: p.kind }); show('El último día no puede ser anterior a la fecha de inicio.', false); return; }
    btn.disabled = true; btn.textContent = 'Enviando…';
    fetch(%(api)s, { method: 'POST', headers: { apikey: %(key)s, 'Content-Type': 'application/json' }, body: JSON.stringify({ p: p }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error((r.j && r.j.message) || 'error');
        started = contactReached = attempted = false;
        f.reset(); more.open = false; setKind();
        show('¡Recibido! (referencia ' + r.j + '). Tu envío está en revisión. Si recibes un enlace para confirmar una nueva fecha, úsalo en 24 horas. ' +
          (scheduledText(p.start) || 'Si lo aprobamos, se incluirá en la agenda.') +
          ' Te avisaremos por correo cuando esté visible.', true);
        track('publica_evento_enviado', { plan: p.plan, tipo: p.kind });
      })
      .catch(function (e) {
        var m = String(e && e.message || ''), F = { title: 'el nombre', url: 'la web', tickets_url: 'el enlace de entradas', image: 'el enlace de la imagen',
          description: 'la descripción (mínimo 20 letras)', email: 'el correo', venue: 'el lugar', city: 'la ciudad', time: 'la hora', 'fechas fuera de rango': 'las fechas',
          address: 'la dirección', horario: 'el horario', 'categoría': 'el tipo de local', instagram: 'el usuario de Instagram' };
        var bad = Object.keys(F).filter(function (k) { return m.indexOf(k) === 0; })[0];
        track('publica_form_error', { campo: bad || (/demasiados/.test(m) ? 'limite' : 'otro'), origen: 'servidor', tipo: kind() });
        if (/envío duplicado/.test(m)) { show('Ya hemos recibido esta misma ficha. No hace falta enviarla otra vez.', false); return; }
        show(/demasiados/.test(m) ? 'Has enviado muchos hoy. Prueba mañana.'
          : bad ? 'Revisa ' + F[bad] + '.'
          : /no válid/.test(m) ? 'Revisa el formulario: ' + m + '.'
          : 'No se ha podido enviar. Comprueba la conexión y vuelve a probar.', false);
      })
      .then(function () { btn.disabled = false; btn.textContent = 'Enviar a revisión'; });
  });
})();
</script>
</body></html>
"""

_FAQ = [
    ("¿Cuánto cuesta publicar un evento en Planika?",
     "Ahora, por la oferta de lanzamiento, publicar y destacar es gratis hasta nueva fecha. Después, las tarifas son al mes, las mismas para eventos y locales: Básico (9,95 €, 1 evento promocionado), Plus (14,95 €, con Reel de Instagram y story) y Premium (50 €, 5 eventos con Reel y story cada uno)."),
    ("¿Qué es un evento destacado?",
     "Sale el primero (como mucho tres destacados a la vez) en los listados de su provincia y su categoría, y en «Hoy» y «Este finde» los días que toca, con la etiqueta «Destacado», hasta el día del evento."),
    ("¿Puedo publicar mi escape room, parque de bolas, spa, bodega o glamping?",
     "Sí. Elige «Un local abierto todo el año» en el formulario. Tu local sale con «Todo el año», tu horario y tu web en su provincia, su ciudad y su tipo: escape rooms y ocio, parques infantiles y de bolas, aventura y turismo activo, spas y bienestar, bodegas y experiencias o escapadas y glamping. Para destacarlo, las tarifas son las mismas que para los eventos, y ahora, por el lanzamiento, es gratis hasta nueva fecha."),
    ("¿Cuándo se publica mi evento?",
     "Solemos revisar los envíos en 24–48 horas. Los eventos se pueden publicar cuando falten %d días o menos. Te avisaremos por correo cuando tu ficha esté visible." % AGENDA_DAYS),
    ("¿Puedo poner mi enlace de venta de entradas?",
     "Sí. La ficha de tu evento incluye un botón de entradas con tu enlace, y otro para que el público lo añada a su calendario."),
    ("¿Saldrá mi evento el primero en Google?",
     "Nadie puede garantizar la primera posición, y en Google no se puede pagar por ella. Lo que sí hacemos es dar a tu evento una ficha con los datos estructurados que Google usa para mostrar eventos, que es donde un evento local tiene opciones reales de salir arriba: en su propio nombre y en búsquedas de su zona."),
    ("¿Puedo corregir o retirar mi evento?",
     "Sí: vuelve a enviar el formulario con los datos correctos y empieza la descripción por «Corrección» o «Retirar». Lo cambiamos en la siguiente actualización diaria."),
]


def _promo_page(events=(), t0=None):
    t0 = t0 or iso(today())
    dated = [e for e in events if not is_permanent(e) and e["end"] >= t0]
    ld = {"@context": "https://schema.org", "@type": "FAQPage",
          "mainEntity": [{"@type": "Question", "name": q,
                          "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in _FAQ]}
    faq_html = "".join("<h3>%s</h3><p>%s</p>" % (html.escape(q), html.escape(a)) for q, a in _FAQ)
    # Ejemplo real: un plan de los próximos días con la información completa (descripción, lugar, hora, precio…)
    soon = iso(datetime.strptime(t0, "%Y-%m-%d") + timedelta(days=10))
    good = [e for e in dated if t0 <= max(e["start"], t0) <= soon and seo.quality_score(e) >= 5 and e.get("description")]
    good.sort(key=lambda e: (e["start"] < t0, e["start"], e["id"]))
    example = ('<div class="list" style="max-width:420px">%s</div>' % _card(good[0], "", t0, show_actions=False)) if good else ""
    def card(k, n, p, d):
        top = k == "local_basico"
        return ('<div class="pr%s"><h3>%s</h3><div class="eur">%s <small>/mes</small></div><p>%s</p><p style="margin-top:10px"><a class="btn%s" href="?opcion=%s#publicar">Lo quiero</a></p></div>'
                % (" on" if top else "", html.escape(n), html.escape(p), html.escape(d), " primary" if top else "", k))
    prices = "".join(card(*x) for x in PRICES)
    launch = ('<p class="launch">🚀 Oferta de lanzamiento: publicar y destacar es gratis hasta nueva fecha.</p>'
              if LAUNCH_FREE else "")
    # En el formulario: durante la oferta de lanzamiento no se elige tarifa (se envía «local_basico», que sale
    # destacado y no se cobra; con «?opcion=» desde las tarifas, la elegida); cuando acabe, vuelven las opciones.
    if LAUNCH_FREE:
        plan_block = ('<input type="hidden" name="plan" value="local_basico">'
                      '<p class="free">🚀 Gratis por el lanzamiento: se publica y se destaca sin coste.'
                      '<small>No te pedimos datos de pago. Si algún día hubiera que pagar, te escribimos antes y decides tú.</small></p>')
    else:
        plan_block = ('<fieldset style="border:0;padding:0;margin:0"><legend style="font-weight:900;margin-bottom:8px">¿Qué quieres?</legend><div class="opts">%s</div></fieldset>'
                      % "".join('<label class="opt"><input type="radio" name="plan" value="%s"%s> %s · %s al mes</label>'
                                % (k, " checked" if i == 0 else "", html.escape(n), html.escape(p)) for i, (k, n, p, _) in enumerate(PRICES)))
    prov_opts = "".join('<option value="%s">%s</option>' % (c, html.escape(n))
                        for c, n, _ in sorted(PROVINCIAS, key=lambda x: norm(x[1])) if c.isdigit())
    cat_opts = "".join('<option value="%s">%s %s</option>' % (k, icon, html.escape(name))
                       for k, name, icon in CATEGORIES if k != "otros") + '<option value="otros">✨ Otros planes</option>'
    local_cats = " · ".join("<strong>%s %s</strong>" % (CAT_ICON[k], html.escape(CAT_NAME[k])) for k in ORGANIZER_ONLY) + \
        " (los parques también salen en el filtro «Con niños»)."
    return _PROMO % dict(site=SITE_URL, analytics=static.BEACON, faq=faq_html, example=example, prices=prices, local_cats=local_cats,
                         launch=launch,
                         price_intro=("Durante el lanzamiento, publicar y destacar cuesta 0 €. Estas tarifas mensuales se aplicarán cuando termine la oferta. Te avisaremos antes y tú decides."
                                      if LAUNCH_FREE else "Tarifas mensuales para destacar eventos y locales."),
                         plan_block=plan_block, prov_opts=prov_opts, cat_opts=cat_opts, today=t0, agenda_days=AGENDA_DAYS,
                         n_events=fmt_n(len(dated)), n_provs=len({e["province_code"] for e in dated}),
                         api=json.dumps(PROMO_API), key=json.dumps(PROMO_KEY),
                         jsonld=json.dumps(ld, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c"))

_SOURCES = """<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fuentes de datos · Planika</title><meta name="description" content="De dónde salen los planes de Planika: portales de datos abiertos, agendas oficiales y APIs públicas, con el número de planes de cada fuente.">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="%(site)s/fuentes.html">
<meta property="og:site_name" content="Planika"><meta property="og:locale" content="es_ES"><meta property="og:type" content="website">
<meta property="og:title" content="Fuentes de datos de Planika"><meta property="og:description" content="Portales de datos abiertos, agendas oficiales y APIs públicas de las que sale la agenda de Planika."><meta property="og:url" content="%(site)s/fuentes.html">
<meta property="og:image" content="%(site)s/og.jpg"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Fuentes de datos · Planika"><meta name="twitter:description" content="Portales de datos abiertos, agendas oficiales y APIs públicas de las que sale la agenda de Planika."><meta name="twitter:image" content="%(site)s/og.jpg"><meta name="theme-color" content="#ffd23f">
<link rel="stylesheet" href="styles.css"><link rel="icon" href="icon.svg" type="image/svg+xml">
%(analytics)s
</head><body>
<header class="hero"><div class="wrap">""" + brand("./") + """
<h1 class="tagline">Fuentes de datos</h1>
<p class="lead">Los datos proceden de portales de datos abiertos y APIs públicas, más una selección de visitas permanentes (museos, monumentos, espacios naturales y salas) con enlace a su web oficial y unas pocas grandes citas con fecha comprobada a mano en webs públicas («Selección Planika»).</p>
<p class="meta"><a class="btn primary" href="./">Explorar Planika</a>%(updated)s</p></div></header>
<main class="wrap">
<h2 style="margin:22px 0 10px">%(n)d fuentes, %(total)s planes</h2>
<ul id="sources">%(items)s</ul>
<p>Cada plan enlaza al organizador. Comprueba siempre fechas, horarios y precios en la fuente original.</p>
<p>Mapas y ubicación de las salas: datos © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">colaboradores de OpenStreetMap</a> (licencia ODbL).</p>
<nav class="foot" style="border:0;margin-top:30px"><h2>Otras páginas</h2><p><a href="./">Inicio</a> · <a href="promociona-tu-evento.html">Publica tu evento</a> · <a href="privacidad.html">Privacidad y cookies</a> · <a href="privacidad.html#cookies" data-privacy-settings>Configurar cookies</a> · <a href="aviso-legal.html">Aviso legal</a> · <a href="https://www.instagram.com/planikaapp/" target="_blank" rel="noopener">Instagram</a> · <a href="https://github.com/davidpardal/planika">Código en GitHub</a></p></nav>
</main></body></html>
"""


def _sources_page(sources, updated_at=""):
    # Solo fuentes con planes; los errores de descarga no se muestran al público (van a las alertas y al historial de salud).
    sources = [s for s in sources if int(s.get("count") or 0) > 0]
    items = []
    for s in sources:
        items.append("<li><a href=\"%s\" target=\"_blank\" rel=\"noopener\">%s</a> · %d planes</li>"
                     % (html.escape(s.get("home") or "#", quote=True), html.escape(s.get("name") or ""), int(s.get("count") or 0)))
    total = sum(int(s.get("count") or 0) for s in sources)
    upd = ""
    if updated_at:
        upd = " &nbsp; Actualizado el %s" % html.escape(_upd_text(updated_at, hour=True))
    return _SOURCES % dict(site=SITE_URL, analytics=static.BEACON, items="".join(items), n=len(sources),
                           total="{:,}".format(total).replace(",", "."), updated=upd)


# ---------------------------------------------------------------- piezas comunes de los hubs

# Cómo busca la gente cada tipo de plan (títulos y H1 de las páginas por tipo).
CAT_INTENT = {
    "musica": "Conciertos", "escena": "Teatro y danza", "expos": "Exposiciones", "cine": "Cine",
    "deporte": "Deporte", "gastro": "Ferias, mercados y gastronomía", "infantil": "Planes con niños",
    "navidad": "Planes de Navidad", "fiestas": "Fiestas y tradiciones", "naturaleza": "Rutas y visitas guiadas",
    "charlas": "Charlas, libros y talleres", "ocio": "Escape rooms y ocio", "parques": "Parques infantiles y de bolas",
    "aventura": "Aventura y turismo activo", "bienestar": "Spas y bienestar", "experiencias": "Bodegas y experiencias",
    "escapadas": "Escapadas y glamping",
    "otros": "Otros planes",
}
# «¿Tienes …? Publícalo gratis» en las páginas de los tipos que llenan los propios locales
LOCAL_ASK = {"ocio": "un escape room, una bolera o un karting", "parques": "un parque de bolas o un parque infantil",
             "infantil": "un parque de bolas o un parque infantil", "aventura": "una empresa de multiaventura o turismo activo",
             "bienestar": "un spa o un balneario", "experiencias": "una bodega o un taller de experiencias",
             "escapadas": "un glamping, unas cabañas o un alojamiento con experiencia"}
# Atajos al principio de las páginas de provincia y de ciudad: lo que más se busca después de «agenda de X»
QUICK = [("hoy", "Hoy"), ("fin-de-semana", "Este fin de semana"), ("gratis", "Gratis"), ("infantil", "Con niños"), ("musica", "Conciertos"),
         ("escena", "Teatro y danza"), ("expos", "Exposiciones"), ("navidad", "Navidad")]


def _quick(prefix, has):
    """«Atajos: Este fin de semana · Gratis · Con niños…» con las subpáginas que existen (has(suf) -> bool)."""
    links = ['<a href="%s-%s.html">%s</a>' % (prefix, suf, lab) for suf, lab in QUICK if has(suf)]
    return '<p class="hint quick">Atajos: %s</p>' % " · ".join(links) if links else ""


def _hub_texts(name, n, mes):
    """Título, H1 y descripción de provincia y ciudad. La intención que trae clics es «planes en X» /
    «qué hacer en X hoy / este fin de semana» (24/12/2026: «planes vitoria» sin impresiones con el título
    antiguo «Agenda de…»); «agenda» queda en la descripción como variante secundaria."""
    return ("Planes en %s hoy y este fin de semana (%s)" % (name, mes),
            "Planes en %s" % name,
            "Planes en %s hoy y este fin de semana: %s planes y actividades de la agenda cultural y de ocio "
            "(conciertos, teatro, exposiciones, ferias, con niños y gratis), con fecha, lugar y enlace oficial."
            % (name, fmt_n(n)))


SEO_INTRO = {
    "gratis": "No hace falta gastar para salir de casa. En esta sección reunimos planes gratis en toda "
              "España para hoy y para este fin de semana: conciertos al aire libre, exposiciones con "
              "entrada libre, fiestas populares, mercados, rutas guiadas y actividades infantiles sin "
              "coste. Cada plan indica ciudad, fecha, hora y lugar, y enlaza con la información oficial "
              "del organizador para que confirmes si hace falta reserva previa, porque muchos planes "
              "gratuitos tienen aforo limitado. Filtra por tu ciudad para ver solo lo que tienes cerca "
              "y guarda tus favoritos para organizar el fin de semana. La lista se actualiza a diario "
              "con planes nuevos, así que si hoy no encuentras nada que te encaje, vuelve mañana: "
              "siempre hay algo gratis que hacer cerca de ti.",
    "infantil": "¿Qué hacer con niños hoy o este fin de semana sin volverse loco buscando? Aquí tienes "
                "planes en familia en toda España: teatro infantil, magia, talleres, cuentacuentos, "
                "deporte y actividades al aire libre pensadas para peques de todas las edades. Cada "
                "ficha indica la ciudad, la fecha, la hora, el precio y, cuando el organizador lo "
                "publica, la edad recomendada, para que elijas en segundos el plan que encaja con tu "
                "familia. Filtra por ciudad para ver solo los planes cercanos y por precio si buscas "
                "actividades infantiles gratis. Enlazamos siempre con la fuente oficial para confirmar "
                "horarios y reservar. La agenda se actualiza a diario, así que guarda esta página y "
                "consúltala cada semana antes de planificar el fin de semana en familia.",
    "fin-de-semana": "Este fin de semana no te quedes en casa. En Planika tienes la agenda completa de "
                     "planes en España para el sábado y el domingo: conciertos, teatro, monólogos, "
                     "fiestas populares, deporte, mercados y planes con niños, ordenados por ciudad y "
                     "fecha. Elige tu ciudad, filtra por precio —también hay planes gratis este fin de "
                     "semana— o por tipo de plan, y en cada ficha encontrarás hora, lugar y enlace "
                     "oficial para comprar entradas o reservar. Si vas en familia, entra en la sección "
                     "con niños; si buscas ahorrar, en la de planes gratis. La agenda se actualiza a "
                     "diario hasta el mismo viernes, así que vuelve a mirar antes de salir: muchos "
                     "planes se anuncian a última hora y las entradas vuelan.",
}


def _city_intro(name):
    """Texto introductorio de ciudad del plan SEO, con el nombre real de cada ciudad."""
    return ("<p class=\"intro\">¿Buscas planes en %s para hoy o para este fin de semana? En Planika "
            "reunimos la agenda de ocio de %s actualizada a diario: conciertos, teatro, exposiciones, "
            "fiestas populares, deporte y actividades para hacer con niños, con la fecha, la hora, el "
            "lugar y el precio de cada plan en una sola ficha. Filtra por día si quieres salir hoy "
            "mismo, por precio si buscas planes gratis en %s, o por tipo de plan si ya sabes lo que te "
            "apetece. Cada ficha enlaza con la fuente oficial del organizador para que confirmes "
            "horarios y compres tus entradas sin intermediarios. Guarda tus favoritos, compártelos con "
            "quien quieras y vuelve cada semana: la agenda de %s se renueva constantemente con planes "
            "nuevos.</p>" % (html.escape(name), html.escape(name), html.escape(name), html.escape(name)))


FIRST_PAGE = 60      # tarjetas en la primera página de cada hub
ARCHIVE_PAGE = 150   # planes por página en el listado completo de cada provincia
CITY_MIN = 6         # planes con fecha para generar la página de ciudad; indexable desde 15 (seo.THRESHOLDS)
SUB_MIN = {"hoy": 3, "fin-de-semana": 3, "gratis": 3}  # generación de subpáginas de intención; las de tipo, 5
SUB_LABEL = {"hoy": "Planes hoy", "fin-de-semana": "Planes este fin de semana", "gratis": "Planes gratis"}
CITY_BIG = 150       # planes con fecha para considerar una ciudad gran polo (hoy/finde indexa desde 8; si no, 5)
ROBOTS_INDEX = "index,follow,max-image-preview:large"
ROBOTS_NOINDEX = "noindex,follow"
FESTIVAL_RX = re.compile(r"\b(festival|festivala|festivalak|festivales|festivals)\b")
_MES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"]


# Secciones de temporada de la página de Navidad. Solo se muestran con al menos 3 planes; se buscan en todos
# los planes (un belén puede estar clasificado como exposición) y, si hace falta, dentro de unas fechas.
_XMAS = re.compile(r"\b(navidad|navidenos?|navidenas?|nadal|nadalencs?|gabon|gabonetako|christmas|xmas|reyes magos|olentzero)")
XMAS_SECTIONS = [
    ("mercados", "Mercados de Navidad", re.compile(
        r"\b(mercados? de navidad|mercadillos? navidenos?|mercado navideno|feria de navidad|mercats? de nadal|mercat nadalenc|"
        r"fira de nadal|fires de nadal|christmas market|gabonetako azoka|gabon azoka)"), None, False),
    ("belenes", "Belenes", re.compile(
        r"\b(belenes|belen (de navidad|monumental|viviente|napolitano|municipal|artesanal|tradicional|en movimiento)|"
        r"pessebres?|jaiotzak?|naixement)\b"), None, False),
    ("olentzero-y-reyes", "Olentzero, Papá Noel y Reyes Magos", re.compile(
        r"\b(cabalgatas?|cavalcadas?|reyes magos|reis mags|reis d.orient|olentzero|mari domingi|papa noel|pare noel|erregeak)"), None, False),
    ("luces", "Encendido de luces", re.compile(r"\b(encendido|alumbrado|iluminacion|enllumenat|argiztapen)"), None, True),
    ("nochevieja", "Nochevieja y Año Nuevo", re.compile(
        r"\b(nochevieja|fin de ano|cap d.any|urtezahar|campanadas|san silvestre|sant silvestre|ano nuevo|any nou|urte berri)"),
     ("12-26", "01-01"), False),
]


# Cómo se nombra cada sección en el título (corto) y en la descripción de la página.
XMAS_LABELS = {"mercados": ("mercados", "mercados de Navidad"), "belenes": ("belenes", "belenes"),
               "olentzero-y-reyes": ("cabalgatas", "Olentzero, Papá Noel y Reyes Magos"),
               "luces": ("luces", "encendido de luces"), "nochevieja": ("Nochevieja", "Nochevieja")}


def xmas_sections(events, t0):
    """[(ancla, título, planes)] con los planes de cada tema navideño que aún no han terminado."""
    out = []
    for key, title, rx, window, needs_xmas in XMAS_SECTIONS:
        items = []
        for e in events:
            if is_permanent(e) or e["end"] < t0:
                continue
            text = norm(e.get("title_es") or e["title"])
            if not rx.search(text):
                continue
            if needs_xmas and not (e["category"] == "navidad" or _XMAS.search(text)):
                continue
            if window:
                # Ventana de fechas que cruza el año (26 dic - 1 ene): el plan tiene que tocarla.
                days = e.get("sessions") or [e["start"], e["end"]]
                if not any(d[5:] >= window[0] or d[5:] <= window[1] for d in days):
                    continue
            items.append(e)
        if len(items) >= 3:
            out.append((key, title, items))
    return out


def season_year(t0):
    """Año de la temporada de Navidad: en enero todavía es la del año anterior."""
    y, m = int(t0[:4]), int(t0[5:7])
    return y - 1 if m == 1 else y


# ---------------------------------------------------------------- puente de diciembre

_DIAS_LARGOS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
PUENTE_DESDE = "10-01"  # la página del puente se indexa desde el 1 de octubre hasta su último día
PUENTE_MIN = 20         # con menos planes publicados, la página no se indexa ni se enlaza


def puente_diciembre(year):
    """(primer día, último día) del puente de la Constitución (6 dic) y la Inmaculada (8 dic) de `year`.
    Se alarga hasta el fin de semana pegado: si el 6 cae en domingo o lunes, empieza el sábado; si el 8 cae
    en viernes o sábado, acaba el domingo. 2026: sábado 5 – martes 8."""
    from datetime import date
    a, b = date(year, 12, 6), date(year, 12, 8)
    a -= timedelta(days={6: 1, 0: 2}.get(a.weekday(), 0))
    b += timedelta(days={4: 2, 5: 1}.get(b.weekday(), 0))
    return a, b


def puente_estado(t0):
    """(año, primer día, último día, en temporada). Fuera de temporada, el año es el del último puente ya pasado."""
    y = int(t0[:4])
    a, b = puente_diciembre(y)
    if "%d-%s" % (y, PUENTE_DESDE) <= t0 <= iso(b):
        return y, a, b, True
    if t0 < "%d-%s" % (y, PUENTE_DESDE):
        y -= 1
        a, b = puente_diciembre(y)
    return y, a, b, False


def puente_planes(events, t0):
    """Planes del puente si estamos en temporada y hay al menos PUENTE_MIN; si no, lista vacía.
    Decide a la vez si la página del puente se indexa y si se enlaza (hubs y portada)."""
    _, a, b, season = puente_estado(t0)
    if not season:
        return []
    items = [e for e in events if in_window(e, iso(a), iso(b))]
    return items if len(items) >= PUENTE_MIN else []


def puente_rango(a, b):
    """«del sábado 5 al martes 8 de diciembre»."""
    return "del %s %d al %s %d de diciembre" % (_DIAS_LARGOS[a.weekday()], a.day, _DIAS_LARGOS[b.weekday()], b.day)


def in_cat(e, key):
    """¿Va el plan en la página del tipo `key`? Navidad incluye los planes con tema navideño de cualquier tipo."""
    return e["category"] == key or (key == "navidad" and bool(e.get("xmas")))


def fmt_n(n):
    return "{:,}".format(n).replace(",", ".")


def _join_es(xs):
    xs = [x for x in xs if x]
    return xs[0] if len(xs) == 1 else (", ".join(xs[:-1]) + " y " + xs[-1] if xs else "")


def _itemlist(items, limit=20):
    """ItemList con los primeros planes de la página, enlazando a la ficha de cada plan."""
    els = [{"@type": "ListItem", "position": i, "url": "%s/e/%s" % (SITE_URL, static.event_file(e)),
            "name": display_title(e)} for i, e in enumerate(items[:limit], 1)]
    return {"@type": "ItemList", "numberOfItems": len(items), "itemListElement": els}


def _jsonld(items, crumbs, faq=None):
    graph = [_itemlist(items)]
    if faq:
        graph.append({"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq]})
    if crumbs:
        graph.append({"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": i, "name": n, "item": SITE_URL + "/" + u}
            for i, (n, u) in enumerate(crumbs, 1)]})
    return json.dumps({"@context": "https://schema.org", "@graph": graph},
                      ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")


def _crumbs_html(crumbs, up):
    """crumbs: [(nombre, ruta desde la raíz)]; el último es la página actual."""
    if len(crumbs) < 2:
        return ""
    parts = ['<a href="%s">%s</a>' % (html.escape(up + u if u else (up or "./")), html.escape(n)) for n, u in crumbs[:-1]]
    parts.append('<span aria-current="page">%s</span>' % html.escape(crumbs[-1][0]))
    return '<nav class="crumbs hub" aria-label="Migas de pan">%s</nav>' % " › ".join(parts)


def _card_actions(e, link, when, up, t0):
    """Enlaces de la tarjeta estática. Se pueden usar antes de cargar JavaScript."""
    esc = html.escape
    tickets = static.safe_url(e.get("tickets_url"))
    official = static.safe_url(e.get("url"))
    buttons = []
    if tickets:
        label = "Reservar" if is_permanent(e) and e.get("source") == "Organizadores" else "Entradas"
        buttons.append('<a class="btn primary" href="%s" target="_blank" rel="noopener">🎫 %s</a>' % (esc(tickets), label))
    if official and official != tickets:
        buttons.append('<a class="btn" href="%s" target="_blank" rel="noopener">Más info</a>' % esc(official))
    buttons.append(static.calendar_button(e, t0))
    buttons.append('<a class="btn" href="%s" data-share-card>Compartir</a>' % esc(link))
    buttons.append(static.whatsapp_button(e, when, "WhatsApp"))
    buttons.append('<a class="btn" href="%s?add=%s" rel="nofollow">＋ Mi plan</a>' % (up or "./", esc(e["id"])))
    return '<div class="actions hub-actions">%s</div>' % "".join(buttons)


def _card(e, up="../", t0=None, *, show_actions=True):
    t0 = t0 or iso(today())
    when = static._when(e, t0)
    if e.get("sessions") and not is_permanent(e):
        more = len([d for d in e["sessions"] if d >= t0]) - 1
        if more > 0:
            when += " (+%d fechas)" % more
    # Fuera de España, el país (la «comunidad» de esas provincias es el país: «Francia»), para que se vea dónde es
    abroad = e.get("ccaa") if country(e.get("province_code")) != "ES" else ""
    where = " · ".join(x for x in (e.get("venue"), e.get("city"), e.get("province"), abroad) if x)
    link = up + "e/" + static.event_file(e)  # la ficha propia del plan: enlazado interno para buscadores
    badges = ("<span class=\"badge featured\">⭐ Destacado</span>" if e.get("featured") else "") + (
        "<span class=\"badge free\">Gratis</span>" if e.get("free") else "") + (
        "<span class=\"badge\">Permanente</span>" if is_permanent(e) and not e.get("flexible") and e.get("category") not in ORGANIZER_ONLY else "")
    if is_permanent(e) and e.get("source") == "Organizadores" and not e.get("free"):
        badges += '<span class="badge">%s</span>' % html.escape(e.get("price") or "Precio no indicado")
    desc = static.clip(e.get("description") or "", 220)
    lg = rank.text_lang(e)  # de fuera de España y sin traducir: con su idioma, no como texto en español
    orig = ("<div class=\"where orig\">Título original: <span lang=\"%s\">%s</span></div>" % (lg.get("code", "und"), html.escape(e["title"]))
            if e.get("title_es") else "") + ("<div class=\"where orig lang-note\">🗣 %s</div>" % lg["note"] if lg.get("note") else "")
    return ("<article class=\"card\"><div class=\"body\"><div class=\"badges\"><span class=\"badge\">%s %s</span>%s</div>"
            "<h3%s><a href=\"%s\">%s</a></h3>%s<div class=\"when\">📅 %s%s</div>"
            "<div class=\"where\">📍 %s</div>%s%s%s</div></article>") % (
        CAT_ICON.get(e["category"], "✨"), html.escape(CAT_NAME.get(e["category"], "Otros")),
        badges,
        (" lang=\"%s\"" % lg["code"]) if lg.get("t") else "", html.escape(link), html.escape(display_title(e)),
        orig,
        html.escape(when), "",
        html.escape(where), ("<p class=\"desc\"%s>%s</p>" % ((" lang=\"%s\"" % lg["code"]) if lg.get("d") else "", html.escape(desc))) if desc else "",
        _card_actions(e, link, when, up, t0) if show_actions else "",
        ("<div class=\"src\">Fuente: %s</div>" % html.escape(e["source"])) if e.get("source") else "")


def _hidden_categories(events):
    # Los tipos exclusivos de organizadores solo tienen página si se ha publicado algún plan.
    present = {e["category"] for e in events}
    return set(ORGANIZER_ONLY) - present


def _footer_directories(page, events, t0):
    """Enlaces reales en la portada, también sin JS. Usar las mismas rutas que write_pages."""
    codes = {e["province_code"] for e in events}
    provinces = ['<a href="p/%s.html">%s</a>' % (slug(name), html.escape(name))
                 for code, name, _ in sorted(PROVINCIAS, key=lambda p: norm(p[1])) if code in codes]
    cities = ['<a href="c/%s.html">%s</a>' % (html.escape(city_file), html.escape(name))
              for name, city_file in sorted(find_cities(events, t0).values(), key=lambda city: norm(city[0]))]
    hidden = _hidden_categories(events)
    types = ['<a href="t/%s.html">%s %s</a>' % (key, icon, html.escape(name))
             for key, name, icon in CATEGORIES if key not in hidden]
    for nav_id, links in (("seoLinks", provinces), ("agendaCiudades", cities), ("tiposPlan", types)):
        page = re.sub(r'(<nav id="%s"[^>]*>).*?(</nav>)' % nav_id,
                      lambda m: m.group(1) + "".join(links) + m.group(2), page, count=1, flags=re.S)
    return page


def prerender_index(site_dir, events, t0=None, n=24):
    """Pinta en la portada (index.html) los primeros planes de la lista y el recuento, en HTML estático.
    Sin esto la portada llega vacía hasta que se descargan los datos (core.js, varios MB): los buscadores
    ven una página sin planes y en el móvil el contenido tarda en aparecer. La app sustituye esta lista
    por la suya en cuanto carga. Los eventos llegan ya en el orden de la portada (rank.home_order), el mismo que la
    app calcula con rank.js: primero los destacados, después el resto."""
    t0 = t0 or iso(today())
    path = os.path.join(site_dir, "index.html")
    try:
        with open(path, encoding="utf-8") as fh:
            page = fh.read()
    except OSError:
        return False
    items = [e for e in events if e["end"] >= t0 and (e.get("featured") or not is_permanent(e))]
    cards = "".join(_card(e, "", t0).replace('<article class="card">', '<article class="card pop%d">' % (i % 4), 1)
                    for i, e in enumerate(items[:n]))
    out = re.sub(r'(<section id="list" class="list" aria-live="polite">).*?(</section>)',
                 lambda m: m.group(1) + cards + m.group(2), page, count=1, flags=re.S)
    # El mismo número que calcula la app al cargar (current(): lo que sigue en pie, visitas permanentes incluidas),
    # para que no salte de una cifra a otra
    standing = sum(1 for e in events if is_permanent(e) or e["end"] >= t0)
    out = re.sub(r'(<h2 class="count" id="count" aria-live="polite">).*?(</h2>)',
                 lambda m: m.group(1) + "%s planes" % fmt_n(standing) + m.group(2), out, count=1, flags=re.S)
    # Enlace a la página del puente de diciembre solo en temporada: la portada es lo que Google visita cada día,
    # así descubre la página a tiempo (si no, solo la enlazan las páginas de provincia).
    puente = '<a href="puente-diciembre.html">Puente de diciembre</a>' if puente_planes(events, t0) else ""
    out = re.sub(r'(<span id="puenteLink">).*?(</span>)', lambda m: m.group(1) + puente + m.group(2), out, count=1, flags=re.S)
    season = "".join(season_links(events, t0))
    out = re.sub(r'(<span id="temporadaLinks">).*?(</span>)', lambda m: m.group(1) + season + m.group(2), out, count=1, flags=re.S)
    out = re.sub(r'(<span[^>]*id="temporadaMenu">).*?(</span>)', lambda m: m.group(1) + season + m.group(2), out, count=1, flags=re.S)
    out = _footer_directories(out, events, t0)
    if out != page:
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(out)
    return out != page


def _cards(items, up, t0=None):
    return "<div class=\"list\">%s</div>" % "".join(_card(e, up, t0) for e in items[:FIRST_PAGE])


def _carnival_links(items, t0):
    """Acceso directo a programas de carnaval vigentes o que empiezan en diez semanas."""
    until = iso(datetime.fromisoformat(t0) + timedelta(days=70))
    selected = {}
    for e in items:
        if e.get("category") != "fiestas" or not (t0 <= e["end"] and e["start"] <= until):
            continue
        if not re.search(r"\b(?:carnaval(?:es)?|carnestoltes|inauteriak)\b", norm(e["title"])):
            continue
        if not is_permanent(e) and seo.is_indexable(e):
            selected[e["id"]] = e
    if not selected:
        return ""
    ordered = sorted(selected.values(), key=lambda e: (e["start"], display_title(e), e["id"]))
    return '<section><h2>Carnavales próximos</h2>%s</section>' % _compact(ordered[:4], "../", t0)


def _vitoria_upcoming(items, t0):
    """Enlaza funciones próximas que quedan fuera del primer listado."""
    cutoff = iso(datetime.fromisoformat(t0) + timedelta(days=28))
    candidates = [e for e in items[FIRST_PAGE:]
                  if t0 <= e["start"] <= cutoff and not is_permanent(e)
                  and static.safe_url(e.get("tickets_url"))]
    upcoming = sorted(candidates, key=lambda e: (e["start"], e.get("time") or "", display_title(e)))[:6]
    if not upcoming:
        return ""
    return '<section><h2>Próximos espectáculos con entradas en Vitoria-Gasteiz</h2>%s</section>' % _compact(upcoming, "../", t0)


def _compact(items, up, t0):
    """Lista ligera (título, fecha y lugar) para las páginas del listado completo."""
    rows = []
    for e in items:
        where = e.get("city") or e.get("province") or ""
        rows.append("<li><a href=\"%se/%s\">%s</a> · %s%s</li>" % (
            up, html.escape(static.event_file(e)), html.escape(display_title(e)),
            html.escape(static._when(e, t0)), (" · " + html.escape(where)) if where else ""))
    return "<ul class=\"compact\">%s</ul>" % "".join(rows)


def _intro(items, scope, t0, cities=True, soon=True):
    """Resumen con datos reales de la página: cuántos planes hay, de qué tipo, dónde y cuántos son gratis.
    Así cada hub tiene un texto propio y no una plantilla que solo cambia el nombre."""
    from collections import Counter
    dated = [e for e in items if not is_permanent(e)]
    # Lo permanente son museos y monumentos, o locales de ocio que publican sus dueños (escape rooms, parques de bolas…)
    flexible = sum(1 for e in items if e.get("flexible"))
    places = sum(1 for e in items if is_permanent(e) and not e.get("flexible") and e["category"] in ORGANIZER_ONLY)
    perm = len(items) - len(dated) - places - flexible
    out = []
    parts = ["%s planes con fecha" % fmt_n(len(dated))] if dated or not (places or flexible) else []
    if flexible:
        parts.append("%s %s" % (fmt_n(flexible), "plan de fecha flexible" if flexible == 1 else "planes de fecha flexible"))
    if perm:
        parts.append("%s visitas permanentes (museos, monumentos y espacios naturales)" % fmt_n(perm))
    if places:
        parts.append("%s %s" % (fmt_n(places), "local abierto todo el año" if places == 1 else "locales abiertos todo el año"))
    first = "Hay %s %s" % (_join_es(parts), scope)
    out.append(first + ".")
    cats = Counter(e["category"] for e in dated).most_common(3)
    if len(cats) > 1:
        out.append("Lo que más hay: %s." % _join_es(["%s (%s)" % (CAT_NAME.get(k, k).lower(), fmt_n(n)) for k, n in cats]))
    if cities:
        cc = Counter(e.get("city") for e in dated if e.get("city")).most_common(3)
        if len(cc) > 1:
            out.append("Localidades con más agenda: %s." % _join_es(["%s (%s)" % (c, fmt_n(n)) for c, n in cc]))
    vv = [(v, n) for v, n in Counter(e.get("venue") for e in dated if e.get("venue")).most_common(3) if n >= 3]
    if vv:
        out.append("Lugares con más fechas: %s." % _join_es([v for v, _ in vv]))
    free = sum(1 for e in dated if e.get("free"))
    if free:
        out.append("%s son gratis." % fmt_n(free))
    week = iso(datetime.strptime(t0, "%Y-%m-%d") + timedelta(days=7))
    n_soon = sum(1 for e in dated if in_window(e, t0, week)) if soon else 0
    if n_soon:
        out.append("%s se celebran en los próximos 7 días." % fmt_n(n_soon))
    return "<p class=\"intro\">%s</p>" % html.escape(" ".join(out))


def _examples(items, t0, n=3):
    """«Título (día, ciudad)» de los primeros planes, para respuestas con datos reales."""
    out = []
    for e in sorted(items, key=lambda x: (_first_day(x, t0), x.get("time") or "99", x.get("title") or ""))[:n]:
        when = static._when(e, t0)
        out.append("%s (%s%s)" % (display_title(e), when, (", " + e["city"]) if e.get("city") else ""))
    return _join_es(out)


def _prov_faq(name, items, t0, base, has_sub):
    """Preguntas frecuentes de la página de provincia, como se busca («qué hacer hoy en X», «planes gratis
    en X»…), respondidas solo con los planes publicados: recuentos y ejemplos con fecha. Devuelve
    (html, [(pregunta, respuesta en texto plano)]) para pintarlas y declararlas en FAQPage."""
    dated = [e for e in items if not is_permanent(e)]
    if len(dated) < 5:
        return "", []
    fri, sun = weekend_window(datetime.strptime(t0, "%Y-%m-%d").date())
    wa, wb = iso(fri), iso(sun)
    today = [e for e in dated if in_window(e, t0, t0)]
    weekend = [e for e in dated if in_window(e, wa, wb)]
    free = [e for e in dated if e.get("free")]
    kids = [e for e in dated if e["category"] == "infantil"]
    faq = []
    if today:
        faq.append(("¿Qué hacer hoy en %s?" % name,
                    "Hoy hay %s planes en %s. Entre ellos: %s." % (fmt_n(len(today)), name, _examples(today, t0)),
                    "hoy" if has_sub("hoy") else ""))
    else:
        faq.append(("¿Qué hacer hoy en %s?" % name,
                    "Hoy no hay planes con fecha publicados en %s. Los próximos son: %s." % (name, _examples(dated, t0)), ""))
    if weekend:
        faq.append(("¿Qué planes hay este fin de semana en %s?" % name,
                    "Este fin de semana (%s) hay %s planes en %s. Entre ellos: %s."
                    % (_short_range(wa, wb), fmt_n(len(weekend)), name, _examples(weekend, t0)),
                    "fin-de-semana" if has_sub("fin-de-semana") else ""))
    if free:
        faq.append(("¿Hay planes gratis en %s?" % name,
                    "Sí: %s planes gratis próximos en %s. Entre ellos: %s."
                    % (fmt_n(len(free)), name, _examples(free, t0)), "gratis" if has_sub("gratis") else ""))
    if len(kids) >= 3:
        faq.append(("¿Qué planes hay con niños en %s?" % name,
                    "Hay %s planes infantiles y familiares próximos en %s. Entre ellos: %s."
                    % (fmt_n(len(kids)), name, _examples(kids, t0)), "infantil" if has_sub("infantil") else ""))
    labels = {"hoy": "Planes hoy", "fin-de-semana": "Planes este fin de semana", "gratis": "Planes gratis", "infantil": "Planes con niños"}
    blocks = []
    for q, a, sub in faq:
        link = (' <a href="%s-%s.html">%s en %s</a>.' % (base, sub, labels[sub], html.escape(name))) if sub else ""
        blocks.append("<h3>%s</h3><p>%s%s</p>" % (html.escape(q), html.escape(a), link))
    return ('<section class="faq"><h2 style="margin:26px 0 10px">Preguntas frecuentes sobre planes en %s</h2>%s</section>'
            % (html.escape(name), "".join(blocks))), [(q, a) for q, a, _ in faq]


def _featured_section(name, items, t0):
    """Destacados de la provincia con fecha y enlace a su ficha, antes del listado general. Sin destacados
    no se pinta: el listado ya va ordenado por fecha y no se inventa un «destacado» que no lo es."""
    feat = [e for e in items if e.get("featured") and not is_permanent(e)][:6]
    if not feat:
        return ""
    return ('<section class="featured"><h2 style="margin:22px 0 10px">Destacados en %s</h2>%s</section>'
            % (html.escape(name), _compact(feat, "../", t0)))


def _intent_blocks(name, items, t0, base, has_sub):
    """Bloques hoy / este fin de semana / gratis / con niños arriba del hub, con recuento real, 3 ejemplos
    enlazados a su ficha y enlace a la subpágina de intención si existe. Solo bloques con planes: nada
    inventado ni permanente diluyendo lo próximo."""
    dated = [e for e in items if not is_permanent(e) and e["end"] >= t0]
    if len(dated) < 5:
        return ""
    fri, sun = weekend_window(datetime.strptime(t0, "%Y-%m-%d").date())
    groups = [("Hoy en %s" % name, [e for e in dated if in_window(e, t0, t0)], "hoy"),
              ("Este fin de semana en %s" % name, [e for e in dated if in_window(e, iso(fri), iso(sun))],
               "fin-de-semana"),
              ("Planes gratis en %s" % name, [e for e in dated if e.get("free")], "gratis"),
              ("Planes con niños en %s" % name, [e for e in dated if e["category"] == "infantil"], "infantil")]
    out = []
    for title, group, sub in groups:
        if not group:
            continue
        group = sorted(group, key=lambda e: (_first_day(e, t0), e.get("time") or "99", e.get("title") or ""))
        link = (' <a href="%s-%s.html">Ver todos (%s)</a>' % (base, sub, fmt_n(len(group)))) if sub and has_sub(sub) else ""
        out.append('<section class="intent"><h2 style="margin:22px 0 10px">%s (%s)</h2>%s%s</section>'
                   % (html.escape(title), fmt_n(len(group)), _compact(group[:3], "../", t0),
                      ('<p class="hint">%s</p>' % link) if link else ""))
    return "".join(out)


def _soon_links(items, t0, up, limit=60):
    """Enlaces compactos a las fichas con fecha futura más próximas que no salen ya en las tarjetas.

    Los hubs solo pintan FIRST_PAGE tarjetas; el resto de fichas quedaba enlazado solo desde el listado
    paginado de provincia (profundo) o desde la app (invisible para Google), y 6.852 páginas constaban
    «descubiertas sin indexar» en Search Console (12/12/2026). Esta lista ligera, ordenada por fecha,
    pone las próximas en la página del hub sin sobrecargarla: título, fecha y ciudad, máx. `limit`."""
    shown = {e["id"] for e in items[:FIRST_PAGE]}
    dated = [e for e in items if not is_permanent(e) and e["end"] >= t0 and e["id"] not in shown]
    dated.sort(key=lambda e: (_first_day(e, t0), e.get("time") or "99", e.get("title") or ""))
    if not dated:
        return ""
    return ('<section class="soon"><h2 style="margin:26px 0 10px">Planes próximos con fecha (%s)</h2>%s</section>'
            % (fmt_n(len(dated)), _compact(dated[:limit], up, t0)))


def _season_faq(key, items, t0, yr):
    """Respuesta directa a lo que se busca en temporada («que dia es la cabalgata de reyes», 103 impresiones
    en posición 9,2; «encendido luces pamplona 2026», ~1.100 impresiones casi sin clics — GSC 12/12/2026).
    Solo con los planes publicados: día y hora más frecuentes y rango, sin inventar horarios."""
    from collections import Counter
    if len(items) < 5:
        return "", []
    days = Counter(_first_day(e, t0) for e in items)
    day, n_day = days.most_common(1)[0]
    times = Counter(hour for e in items if (hour := temporada.published_time(e)))
    no_time = len(items) - sum(times.values())
    faq = []
    if key == "cabalgatas":
        q_day = "¿Qué día es la cabalgata de Reyes %d?" % yr
        a_day = ("En las %s cabalgatas publicadas en Planika, el día más frecuente es el %s (%s de %s)."
                 % (fmt_n(len(items)), _day_long(day), fmt_n(n_day), fmt_n(len(items))))
        if len(days) > 1:
            a_day += " El calendario va del %s al %s." % (_day_long(min(days)), _day_long(max(days)))
        a_day += " Consulta el día exacto de tu ciudad en la lista."
        q_time, what = "¿A qué hora es la cabalgata de Reyes?", "cabalgatas"
    elif key == "luces":
        q_day = "¿Cuándo se encienden las luces de Navidad %d?" % yr
        nxt = sorted(items, key=lambda e: (_first_day(e, t0), e.get("time") or "99"))[:3]
        a_day = ("Los próximos encendidos publicados son: %s. En total hay %s encendidos entre el %s y el %s; "
                 "busca tu ciudad en la lista de arriba."
                 % (_examples(nxt, t0), fmt_n(len(items)), _day_long(min(days)), _day_long(max(days))))
        q_time, what = "¿A qué hora se encienden las luces de Navidad?", "encendidos"
    else:
        q_day = "¿Qué hacer en Nochevieja %d?" % yr
        a_day = ("Hay %s planes de Nochevieja y Año Nuevo publicados, entre ellos: %s."
                 % (fmt_n(len(items)), _examples(items, t0)))
        q_time, what = "¿A qué hora empiezan los planes de Nochevieja?", "planes"
    faq.append((q_day, a_day))
    if times:
        hour, n_hour = times.most_common(1)[0]
        a_time = ("La hora más frecuente es %s (%s de %s %s con hora publicada)."
                  % (hour, fmt_n(n_hour), fmt_n(sum(times.values())), what))
        if len(times) > 1:
            a_time += " Las horas van de las %s a las %s." % (min(times), max(times))
        if no_time:
            a_time += " En %s casos todavía no consta la hora." % fmt_n(no_time)
        a_time += " Consulta el horario de tu ciudad en la lista."
        faq.append((q_time, a_time))
    blocks = "".join("<h3>%s</h3><p>%s</p>" % (html.escape(q), html.escape(a)) for q, a in faq)
    return ('<section class="faq"><h2 style="margin:26px 0 10px">Preguntas frecuentes</h2>%s</section>' % blocks), faq


def _p(links):
    links = [l for l in links if l]
    return ("<p>%s</p>" % " · ".join(links)) if links else ""


def _render(site_dir, path, up, *, seo_title, h1, desc, items, crumbs, params, t0, updated,
            intro="", cards=None, list_title=None, more="", links="", rss="", robots="index,follow,max-image-preview:large",
            tail="", write=True, faq=None, drain=False, cta=None):
    if drain:  # enlaces a fichas próximas que no caben en las tarjetas (ver _soon_links)
        more = more + _soon_links(items, t0, up)
    if rss and not os.path.exists(os.path.normpath(os.path.join(site_dir, os.path.dirname(path), rss))):
        rss = ""  # sin planes en los próximos 30 días no hay feed: no se enlaza
    agenda_view = (path.startswith(("p/", "t/")) or (path.startswith("c/") and "city=" in params)
                   or path in ("planes-hoy.html", "planes-este-fin-de-semana.html", "planes-gratis.html"))
    rendered_cards = cards if cards is not None else ("<!--city-cards-->" if agenda_view else _cards(items, up, t0))
    page = _PAGE % dict(
        cta=cta or '<a class="btn primary" href="%s?%s">Abrir en la app con filtros y calendario</a>' % (up or "./", html.escape(params)),
        seo_title=html.escape(seo_title), h1=html.escape(h1), desc=html.escape(desc), lead=html.escape(desc),
        robots=robots, canonical="%s/%s" % (SITE_URL, path), site=SITE_URL, up=up, home=up or "./",
        rss_link=('<link rel="alternate" type="application/rss+xml" title="RSS %s" href="%s">\n' % (html.escape(h1), rss)) if rss else "",
        rss_btn=(' &nbsp; <a class="btn" href="%s">RSS</a>' % rss) if rss else "",
        updated=(' &nbsp; <span class="upd">Actualizado el %s</span>' % html.escape(updated)) if updated else "",
        jsonld=_jsonld(items, crumbs, faq), analytics=static.BEACON, params=html.escape(params),
        crumbs=_crumbs_html(crumbs, up), intro=intro,
        list_title=list_title or "Próximos planes (%s)" % fmt_n(len(items)),
        cards=rendered_cards, more=more, links=links)
    if agenda_view:
        from urllib.parse import parse_qsl
        fields = "".join('<input type="hidden" name="%s" value="%s">' %
                         (html.escape(k), html.escape(v)) for k, v in parse_qsl(params) if k != "q")
        filters = dict(parse_qsl(params))
        if "city" not in filters:
            local = "prov" in filters
            key, label = ("city", "Todos los municipios") if local else ("prov", "Todas las provincias")
            places = {}
            for event in items:
                value = event.get("city" if local else "province_code")
                if value:
                    name, count = places.get(value, (event.get("city" if local else "province") or value, 0))
                    places[value] = name, count + 1
            if places:
                options = "".join('<option value="%s">%s (%s)</option>' %
                                  (html.escape(value), html.escape(name), fmt_n(count))
                                  for value, (name, count) in sorted(places.items(), key=lambda pair: norm(pair[1][0])))
                fields += ('<select name="%s" aria-label="%s"><option value="">%s</option>%s</select>'
                           % (key, "Municipio" if local else "Provincia", label, options))
        search = ('<form class="city-find" action="%s" method="get" role="search">' % (up or "./") + fields +
                  '<input type="search" name="q" aria-label="Buscar en esta agenda" placeholder="Artista, plan o lugar…">'
                  '<button class="btn primary" type="submit">Buscar</button></form>')
        pictures = [static.safe_url(e.get("image")) for e in items[:FIRST_PAGE]]
        cover = next((pic for pic in pictures if pic), "")
        photo = ('<img src="%s" alt="" fetchpriority="high" onerror="this.remove()">' % html.escape(cover)) if cover else ""
        page = page.replace("<body>", '<body class="city-view">', 1)
        page = page.replace('<h1 class="tagline">', '<div class="city-cover">' + photo + '<h1 class="tagline">', 1)
        page = page.replace("</h1>", "</h1></div>" + search, 1)
        if cards is None:
            rows = []
            for item, pic in zip(items, pictures):
                row = _card(item, up, t0)
                if pic:
                    thumb = ('<img class="city-thumb" src="%s" alt="" loading="lazy" decoding="async" onerror="this.remove()">' % html.escape(pic))
                    row = row.replace('<div class="body">', thumb + '<div class="body">', 1)
                rows.append(row)
            page = page.replace(rendered_cards, '<div class="list">' + "".join(rows) + '</div>', 1)
    if tail:
        page = page.replace("</body>", tail + "\n</body>", 1)
    if write:
        with open(os.path.join(site_dir, path), "w", encoding="utf-8") as fh:
            fh.write(page)
    return page


SWITCH_HOUR = "07:00"  # hora de Madrid a la que las páginas «hoy» y «fin de semana» pasan al día siguiente

_NEXT_DAY_JS = """<script>(function(){var T=document.getElementById('next-day');if(!T||!window.Intl||!T.content)return;var o={};
try{new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).forEach(function(x){o[x.type]=x.value;});}catch(e){return;}
var now=o.year+'-'+o.month+'-'+o.day+'T'+o.hour+':'+o.minute,m=document.querySelector('main.wrap');if(now<T.getAttribute('data-at')||!m)return;
if(now>=T.getAttribute('data-stale')){m.innerHTML='<p class="intro">Estamos actualizando esta página. Mientras tanto, tienes todos los planes al día en la <a href="./">app de Planika</a>.</p>';return;}
var f=T.content;document.title=T.getAttribute('data-title');
[['lead','p.lead'],['meta','p.meta'],['cover','.city-cover'],['search','form.city-find']].forEach(function(k){var n=f.querySelector('[data-k="'+k[0]+'"]'),el=document.querySelector(k[1]);if(n&&el)el.outerHTML=n.innerHTML;});
var mm=f.querySelector('[data-k="main"]');if(mm)m.innerHTML=mm.innerHTML;})();</script>"""


def next_day_block(page, day):
    """Guarda la versión de `day` (la página entera ya generada) dentro de un <template> que el navegador
    activa solo a las 07:00 de ese día (hora de Madrid). Así la página «hoy» cambia de día a su hora
    aunque la actualización diaria se retrase. Si la página tiene ya más de un día de retraso, avisa y
    manda a la app, que filtra por fecha en el propio móvil."""
    title = re.search(r"<title>(.*?)</title>", page, re.S).group(1)
    lead = re.search(r'<p class="lead">.*?</p>', page, re.S).group(0)
    meta = re.search(r'<p class="meta">.*?</p>', page, re.S).group(0)
    main = re.search(r'<main class="wrap">(.*)</main>', page, re.S).group(1)
    header = ""
    for key, pattern in (("cover", r'<div class="city-cover">.*?</h1></div>'),
                         ("search", r'<form class="city-find".*?</form>')):
        match = re.search(pattern, page, re.S)
        if match:
            header += '<div data-k="%s">%s</div>' % (key, match.group())
    stale = iso(datetime.strptime(day, "%Y-%m-%d") + timedelta(days=1))
    return ('<template id="next-day" data-at="%sT%s" data-stale="%sT%s" data-title="%s">'
            '<div data-k="lead">%s</div><div data-k="meta">%s</div>%s<div data-k="main">%s</div></template>\n%s'
            % (day, SWITCH_HOUR, stale, SWITCH_HOUR, title.replace('"', "&quot;"), lead, meta, header, main, _NEXT_DAY_JS))


_MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


def fmt_es(d):
    return "%d de %s" % (d.day, _MESES[d.month - 1])


def weekend_window(t0_date):
    """(viernes, domingo) del fin de semana en curso o, si aún no ha empezado, del próximo; en fin de semana arranca hoy."""
    wd = t0_date.weekday()
    fri = t0_date - timedelta(days=wd - 4) if wd >= 4 else t0_date + timedelta(days=4 - wd)
    sun = fri + timedelta(days=2)
    return max(fri, t0_date), sun


def in_window(e, a, b):
    """¿Ocurre el plan entre a y b (ISO)? Con funciones sueltas cuenta cada fecha; los rangos largos (exposiciones…) no."""
    if is_permanent(e):
        return False
    if e.get("sessions"):
        return any(a <= d <= b for d in e["sessions"])
    if e["start"] > b or e["end"] < a:
        return False
    return e["start"] >= a or (datetime.strptime(e["end"], "%Y-%m-%d") - datetime.strptime(e["start"], "%Y-%m-%d")).days <= 14


def _short_range(a, b):
    a, b = datetime.strptime(a, "%Y-%m-%d"), datetime.strptime(b, "%Y-%m-%d")
    if a == b:
        return "%d %s" % (a.day, _MES_CORTO[a.month - 1])
    if a.month == b.month:
        return "%d–%d %s" % (a.day, b.day, _MES_CORTO[a.month - 1])
    return "%d %s–%d %s" % (a.day, _MES_CORTO[a.month - 1], b.day, _MES_CORTO[b.month - 1])


# Rutas con visibilidad en Search Console. Se conservan mientras tengan agenda local vigente.
CITY_AGENDA_PRIORITY = {
    ("20", "irun"): ("Irún", "musica"),
    ("30", "cartagena"): ("Cartagena", "expos"),
}
CITY_CATEGORY_TITLES = {
    ("irun", "musica"): "Conciertos en Irún: agenda y próximas fechas",
    ("vitoria-gasteiz", "escena"): "Cartelera de teatro en Vitoria-Gasteiz: próximas funciones",
    ("donostia-san-sebastian", "escena"): "Teatro en Donostia / San Sebastián: cartelera y próximas funciones",
}


def find_cities(events, t0=None):
    """Ciudades con agenda vigente y sin una provincia del mismo nombre.
    Devuelve {(código de provincia, ciudad normalizada): (nombre, archivo sin .html)}."""
    from collections import Counter, defaultdict
    t0 = t0 or iso(today())
    prov = {c: n for c, n, _ in PROVINCIAS}
    count, names = Counter(), defaultdict(Counter)
    for e in events:
        if is_permanent(e) or e["end"] < t0 or not e.get("city"):
            continue
        k = (e["province_code"], norm(e["city"]))
        count[k] += 1
        names[k][e["city"]] += 1
    out = {}
    for (code, ncity), n in count.items():
        pname = norm(prov.get(code, ""))
        priority = CITY_AGENDA_PRIORITY.get((code, ncity))
        minimum = 1 if priority else CITY_MIN
        if n < minimum or not ncity or ncity == pname or ncity in pname or pname in ncity:
            continue
        name = priority[0] if priority else names[(code, ncity)].most_common(1)[0][0]
        out[(code, ncity)] = (name, slug(name))
    return out


def _upd_text(updated_at, hour=False):
    """"24 nov 2026" (hour: "24 nov 2026 a las 6:50"). updated_at va en hora de Madrid."""
    try:
        d = datetime.strptime((updated_at or "")[:10], "%Y-%m-%d")
    except ValueError:
        d = datetime.combine(today(), datetime.min.time())
    out = "%d %s %d" % (d.day, _MES_CORTO[d.month - 1], d.year)
    m = re.match(r"\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})", updated_at or "")
    return out + (" a las %d:%s" % (int(m.group(1)), m.group(2)) if hour and m else "")


# ---------------------------------------------------------------- todas las páginas

LAST_RUN = {"gone": 0}  # cifras de la última generación, para el registro de fetch_events.py


# ---------------------------------------------------------------- temporada: día y hora por ciudad

SEASON_TEXT = {
    # clave: (emoji, título SEO, intro, «qué» para la descripción)
    "luces": ("✨", "Encendido de luces de Navidad %d: fechas y horas por ciudad",
              "Día y hora del encendido de las luces de Navidad %d en %s, según las agendas oficiales que recoge Planika.",
              "encendido de luces de Navidad"),
    "cabalgatas": ("👑", "Cabalgata de Reyes %d: qué día es y horarios por ciudad",
                   "Día y hora de las cabalgatas de Reyes %d en %s, según las agendas oficiales que recoge Planika.",
                   "cabalgatas de Reyes"),
    "nochevieja": ("🥂", "Nochevieja %d y Año Nuevo %d: qué hacer por ciudad",
                   "Fiestas, conciertos y carreras de San Silvestre de Nochevieja %d y Año Nuevo %d en %s, según las agendas oficiales que recoge Planika.",
                   "planes de Nochevieja y Año Nuevo"),
}


def _first_day(e, t0):
    up = [d for d in (e.get("sessions") or []) if d >= t0]
    return up[0] if up else max(e["start"], t0)


def _day_long(d):
    dt = datetime.strptime(d, "%Y-%m-%d")
    return "%s %d de %s" % (_DIAS_LARGOS[dt.weekday()].capitalize(), dt.day, _MESES[dt.month - 1])


def _timetable(items, t0, up=""):
    """Horario por día: hora, ciudad, plan y lugar, con enlace a la ficha. Sin hora publicada, se dice."""
    out, last = [], None
    for e in items:
        d = _first_day(e, t0)
        if d != last:
            if last is not None:
                out.append("</ul>")
            out.append('<h3 class="tt-day">%s</h3><ul class="tt">' % html.escape(_day_long(d)))
            last = d
        where = e.get("city") or e.get("province") or ""
        venue = e.get("venue") or ""
        hour = temporada.published_time(e)
        out.append('<li><span class="tt-h%s">%s</span><span class="tt-w"><a href="%se/%s"><b>%s</b> · %s</a>%s</span></li>' % (
            "" if hour else " none", html.escape(hour or "Sin hora publicada"), up, html.escape(static.event_file(e)),
            html.escape(where), html.escape(display_title(e)),
            (" · " + html.escape(venue)) if venue and norm(venue) != norm(where) else ""))
    if last is not None:
        out.append("</ul>")
    return '<section class="timetable"><h2 style="margin:22px 0 6px">Día y hora por ciudad</h2>%s</section>' % "".join(out)


# Pregunta por ciudad, como se busca: «cuándo encienden las luces de navidad en pamplona», «a qué hora encienden las
# luces de navidad en sevilla», «cabalgata de reyes madrid horario» (Search Console, noviembre de 2026)
SEASON_Q = {
    "luces": "¿Cuándo se encienden las luces de Navidad en %s?",
    "cabalgatas": "¿Cuándo es la cabalgata de Reyes en %s?",
}


def _by_city(items, t0, question, up=""):
    """Respuesta directa por ciudad (por orden alfabético, para encontrar la tuya): día, hora y lugar de cada plan,
    con enlace a la ficha. Solo con los datos del plan: sin hora publicada, se dice."""
    cities = {}
    for e in items:
        c = e.get("city") or e.get("province") or ""
        if c:
            cities.setdefault(c, []).append(e)
    out, anchors = [], []
    for i, c in enumerate(sorted(cities, key=norm), 1):
        anchor = "ciudad-%d-%s" % (i, slug(c))
        anchors.append('<a href="#%s">%s</a>' % (anchor, html.escape(c)))
        rows = []
        for e in cities[c]:
            hour, venue = temporada.published_time(e), e.get("venue") or ""
            if norm(venue) in norm(display_title(e)):
                venue = ""  # agendas que repiten el nombre del plan como lugar
            rows.append('<li><a href="%se/%s">%s</a>: %s%s%s</li>' % (
                up, html.escape(static.event_file(e)), html.escape(display_title(e)), html.escape(_day_long(_first_day(e, t0))),
                (" a las " + html.escape(hour)) if hour else " (hora aún sin publicar)",
                (", " + html.escape(venue)) if venue and norm(venue) != norm(c) else ""))
        out.append('<div id="%s"><h3 class="bc-q">%s</h3><ul class="bc-a">%s</ul></div>' %
                   (anchor, html.escape(question % c), "".join(rows)))
    return '<section class="timetable bycity"><h2 style="margin:22px 0 6px">Por ciudad</h2>%s%s</section>' % (
        '<nav aria-label="Buscar por ciudad">%s</nav>' % _p(anchors), "".join(out))


def season_links(events, t0, up=""):
    """Enlaces a las páginas de temporada que hoy se publican (portada, hubs y menú)."""
    on = temporada.active(events, t0)
    return ['<a href="%s%s">%s</a>' % (up, temporada.PAGES[k][0], temporada.PAGES[k][1]) for k in temporada.ORDER if k in on]


def _experiences(site_dir, events, t0, updated):
    """Solo lugares publicados por organizadores. No se presupone disponibilidad."""
    from .src_organizadores import NAME
    fn = "t/experiencias-todo-el-ano.html"
    places = {e["id"]: e for e in events if e.get("source") == NAME and is_permanent(e)}
    items = sorted(places.values(), key=lambda e: (not e.get("featured"), norm(display_title(e))))
    esc = html.escape

    def options(field, names):
        keys = {e.get(field) for e in items if e.get(field)}
        return "".join('<option value="%s">%s</option>' % (esc(k), esc(names.get(k, k)))
                       for k in sorted(keys, key=lambda k: norm(names.get(k, k))))

    tools = """<p>Consulta horarios, precios y plazas con cada local antes de ir.</p>
<form class="xp-tools" id="xpTools" role="search" hidden>
<label>Nombre o ciudad<input name="q" type="search" placeholder="Busca un local o una ciudad"></label>
<label>Provincia<select name="prov"><option value="">Todas las provincias</option>%s</select></label>
<label>Tipo de experiencia<select name="tipo"><option value="">Todos los tipos</option>%s</select></label>
<label>Reserva<select name="reserva"><option value="">Todas las opciones</option>
<option value="1">Con enlace de reserva</option></select></label>
<button type="reset" class="btn">Limpiar filtros</button></form>""" % (options("province", {}), options("category", CAT_NAME))
    cards = []
    for i, e in enumerate(items):
        color = ("yellow", "lilac", "teal", "pink")[i % 4]
        attrs = ('data-prov="%s" data-tipo="%s" data-reserva="%s" data-search="%s" style="--xp-color:var(--%s)"' %
                 (esc(e.get("province") or ""), esc(e["category"]), "1" if static.safe_url(e.get("tickets_url")) else "0",
                  esc(" ".join(filter(None, [display_title(e), e.get("city"), e.get("venue"), e.get("province")]))), color))
        image = static.safe_url(e.get("image"))
        photo = ('<img loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="%s">' % esc(image)
                 if image.startswith("https://") else "")
        card = _card(e, "../", t0).replace('<article class="card">', '<article class="card" %s>%s' % (attrs, photo), 1)
        cards.append(card)
    count = "1 experiencia" if len(items) == 1 else "%d experiencias" % len(items)
    return _render(site_dir, fn, "../", seo_title="Experiencias y locales de ocio por provincia",
                   h1="Experiencias", desc="Encuentra actividades sin fecha fija y locales de ocio por ciudad o provincia. Consulta los precios y reserva directamente con el organizador.",
                   items=items, crumbs=[("Inicio", ""), ("Experiencias", fn)], params="", t0=t0, updated=updated,
                   intro=tools if items else "<p>Ahora mismo no hay locales publicados.</p>",
                   list_title='<span id="xpCount" aria-live="polite">%s</span>' % count,
                   cards='<div class="list" id="xpCards">%s</div>' % "".join(cards),
                   more='<p id="xpEmpty" hidden>No hay coincidencias. Prueba otra provincia o limpia los filtros.</p>',
                   links='<p><a href="../">Explorar toda la agenda</a></p>',
                   cta='<a class="btn primary" href="../promociona-tu-evento.html?tipo=lugar#publicar">Publicar mi local</a>',
                   robots="index,follow,max-image-preview:large" if items else "noindex,follow",
                   tail='<script defer src="../experiencias.js"></script>' if items else "")



BLOG = [
    ("que-hacer-en-madrid-este-fin-de-semana",
     "Qué hacer en Madrid este fin de semana: planes por presupuesto | Planika",
     "Qué hacer en Madrid este fin de semana sin perderte: planes gratis, con niños y de pago, "
     "con fecha, hora y enlace oficial, actualizados a diario.",
     "Qué hacer en Madrid este fin de semana: planes por presupuesto",
     [("Empieza por lo que hay hoy",
       "La agenda de Madrid cambia cada día, así que el primer paso es mirar los "
       "<a href=\"../p/madrid.html\">planes en Madrid hoy</a>: conciertos, teatro, exposiciones y "
       "fiestas con su fecha, su hora y el enlace oficial del organizador. Filtra por el día que "
       "te encaje y guarda tus favoritos para montar el fin de semana en minutos."),
      ("Presupuesto cero: planes gratis en Madrid",
       "Madrid tiene cada semana conciertos al aire libre, exposiciones con entrada libre y "
       "actividades de barrio sin coste. En los <a href=\"../p/madrid-gratis.html\">planes gratis "
       "en Madrid</a> los tienes reunidos y actualizados a diario; confirma en la ficha si hace "
       "falta reserva previa, porque lo gratuito con aforo vuela."),
      ("Con niños: planes en familia",
       "Si vas en familia, entra en los <a href=\"../p/madrid-infantil.html\">planes con niños en "
       "Madrid</a>: teatro infantil, magia, talleres y cuentacuentos con la edad recomendada "
       "cuando el organizador la publica, para elegir sin volverte loco."),
      ("Y si te apetece gastar un poco",
       "Para conciertos y teatro con entrada, cada ficha enlaza con la venta oficial, sin "
       "intermediarios: comparas precio y horario y compras donde lo vende el organizador. "
       "Vuelve el viernes a mirar la agenda: muchos planes se anuncian a última hora.")]),
    ("planes-gratis-con-ninos",
     "Planes gratis con niños: cómo encontrarlos cada semana | Planika",
     "Cómo encontrar planes gratis con niños cada semana sin pagar entradas: dónde mirar, "
     "qué confirmar antes de ir y cómo organizar el fin de semana en familia.",
     "Planes gratis con niños: cómo encontrarlos cada semana sin pagar entradas",
     [("Dónde mirar cada semana",
       "El truco no es buscar más, es mirar en el sitio adecuado: en los "
       "<a href=\"../planes-gratis.html\">planes gratis</a> de Planika reunimos cada día "
       "conciertos, exposiciones con entrada libre, fiestas populares y actividades infantiles "
       "sin coste en toda España, y en los <a href=\"../t/infantil.html\">planes con niños</a> "
       "tienes solo los pensados para peques, con fecha, hora y precio en cada ficha."),
      ("Cruza los dos filtros",
       "Entra en tu ciudad, filtra por gratis y por infantil, y quédate con tres o cuatro "
       "opciones para el fin de semana. Guarda tus favoritos y compártelos con quien venga: "
       "decidir entre cuatro planes es fácil; entre cuarenta, no."),
      ("Antes de salir, confirma",
       "Muchos planes gratuitos tienen aforo limitado o piden reserva previa. Cada ficha enlaza "
       "con la información oficial del organizador: confirma allí horario, edad recomendada y si "
       "hay que apuntarse. Dos minutos de comprobación ahorran el paseo en balde."),
      ("Vuelve cada semana",
       "La agenda se actualiza a diario con planes nuevos, así que guarda esta página y "
       "consúltala antes de planificar el fin de semana en familia: siempre hay algo gratis que "
       "hacer cerca de ti.")]),
    ("publicar-evento-gratis-organizadores",
     "Cómo publicar tu evento gratis y llenar tu sala | Planika",
     "Guía para organizadores: publica tu evento gratis en Planika, consigue tu ficha con "
     "enlace a tus entradas y destaca tu plan en tu provincia y tu categoría.",
     "Cómo publicar tu evento gratis y llenar tu sala: guía para organizadores",
     [("Publica tu evento gratis en dos minutos",
       "Si organizas conciertos, teatro, talleres o tienes un local de ocio, puedes "
       "<a href=\"../promociona-tu-evento.html\">publica tu evento gratis</a> en Planika sin "
       "registro: nombre, fecha, lugar, precio y enlace a tus entradas. Lo revisamos a mano y "
       "suele estar en la web en 24-48 horas."),
      ("Tu ficha, en tu provincia y tu categoría",
       "Cada evento tiene su ficha propia con horario, web y enlace de reservas, y sale en los "
       "planes de tu ciudad, tu provincia y tu tipo de plan. Quien busca qué hacer este fin de "
       "semana te encuentra a ti, no a un intermediario."),
      ("Destaca tu evento en Planika",
       "Durante el lanzamiento, publicar y destacar es gratis hasta nueva fecha. Al "
       "<a href=\"../promociona-tu-evento.html\">destaca tu evento en Planika</a> sales arriba "
       "de la lista con la etiqueta «Destacado» y, en las opciones con reel, te hacemos un reel "
       "con tu plan para nuestro Instagram. Antes de cobrar nada, te escribiremos."),
      ("Consejos que llenan salas",
       "Pon la hora exacta, el precio desde y una descripción corta que diga qué se va a "
       "encontrar el público. Enlaza siempre tu venta oficial y actualiza la ficha si cambia "
       "algo: reenviando el formulario con «Corrección» al principio de la descripción.")]),
]


def _blog_pages(site_dir):
    """Escribe site/blog/*.html y devuelve [(ruta, html)] para el sitemap. Artículos evergreen del
    plan SEO: enlazan a las agendas vivas, sin planes ni precios concretos que caduquen."""
    os.makedirs(os.path.join(site_dir, "blog"), exist_ok=True)
    out = []
    for slug, title, desc, h1, sections in BLOG:
        for mad, alt in (("../p/madrid-gratis.html", "../planes-gratis.html"),
                         ("../p/madrid-infantil.html", "../t/infantil.html"),
                         ("../p/madrid.html", "../planes-este-fin-de-semana.html")):
            if not os.path.exists(os.path.join(site_dir, mad[3:])):
                sections = [(h, p.replace(mad, alt)) for h, p in sections]
        fn = "blog/%s.html" % slug
        canonical = "%s/%s" % (SITE_URL, fn)
        body = "".join("<h2>%s</h2><p>%s</p>" % (html.escape(h), p) for h, p in sections)
        ld = json.dumps({"@context": "https://schema.org", "@type": "Article", "headline": h1,
                         "description": desc, "inLanguage": "es", "mainEntityOfPage": canonical,
                         "author": {"@type": "Organization", "name": "Planika", "url": SITE_URL + "/"}},
                        ensure_ascii=False).replace("<", "\\u003c")
        page = ("<!doctype html>\n<html lang=\"es\"><head><meta charset=\"utf-8\">"
                "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
                "<title>%s</title><meta name=\"description\" content=\"%s\">"
                "<link rel=\"canonical\" href=\"%s\">"
                "<meta name=\"robots\" content=\"index,follow,max-image-preview:large\">"
                "<meta property=\"og:title\" content=\"%s\"><meta property=\"og:description\" content=\"%s\">"
                "<meta property=\"og:url\" content=\"%s\"><meta property=\"og:image\" content=\"%s/og.jpg\">"
                "<meta name=\"theme-color\" content=\"#ffd23f\">"
                "<link rel=\"stylesheet\" href=\"../styles.css\"><link rel=\"icon\" href=\"../icon.svg\" type=\"image/svg+xml\">"
                "<script type=\"application/ld+json\">%s</script>%s</head><body>"
                "<header class=\"hero\"><div class=\"wrap\">__BRAND__<p class=\"tagline\">Blog</p></div></header>"
                "<main class=\"wrap\"><nav class=\"crumbs\" aria-label=\"Migas de pan\">"
                "<a href=\"../\">Inicio</a> › <span aria-current=\"page\">%s</span></nav>"
                "<article><h1>%s</h1><p class=\"lead\">%s</p>%s</article>"
                "<nav class=\"foot\"><p><a href=\"../\">Buscar planes en Planika</a> · "
                "<a href=\"../planes-este-fin-de-semana.html\">Planes este fin de semana</a> · "
                "<a href=\"../planes-gratis.html\">Planes gratis</a> · "
                "<a href=\"../promociona-tu-evento.html\">Publica tu evento gratis</a> · "
                "<a href=\"../privacidad.html\">Privacidad y cookies</a> · "
                "<a href=\"../privacidad.html#cookies\" data-privacy-settings>Configurar cookies</a> · "
                "<a href=\"../aviso-legal.html\">Aviso legal</a></p></nav>"
                "</main></body></html>\n"
                % (html.escape(title), html.escape(desc), canonical, html.escape(title),
                   html.escape(desc), canonical, SITE_URL, ld, static.BEACON,
                   html.escape(h1), html.escape(h1), html.escape(desc), body)).replace("__BRAND__", brand("../"))
        with open(os.path.join(site_dir, fn), "w", encoding="utf-8") as fh:
            fh.write(page)
        out.append((fn, page))
    return out


def write_pages(site_dir, events, sources=None, updated_at="", state_path=None, fichas_path=None, cancelled=None,
                archive_path=None):
    """Genera hubs, fichas, sitemaps y robots.txt. state_path: archivo donde se guarda la huella de cada URL
    para que el lastmod del sitemap solo cambie cuando cambia la página (None: sin memoria entre ejecuciones).
    fichas_path: archivo con las fichas publicadas, para mantener con aviso las de planes que salen de la agenda
    (None: no se mantienen). cancelled: {id: «cancelado» | «aplazado»} de los planes que la fuente marca así.
    archive_path: archivo de las fichas que ya superan ese plazo (su dirección la resuelve 404.html)."""
    t0 = iso(today())
    upd = _upd_text(updated_at)
    entries = [("", "paginas", seo.digest((updated_at or t0)[:10]))]  # la portada cambia con cada actualización de datos
    pages = []

    def upcoming(items):
        # Primero la agenda con fecha; después las visitas permanentes.
        # Los destacados (aprobados en el panel: lanzamiento o de pago) van primero; después la agenda con fecha y al final lo permanente.
        return sorted(items, key=lambda e: (0 if e.get("featured") else 1, 1 if is_permanent(e) else 0, max(e["start"], t0),
                                            e.get("time") or "99", e.get("title") or ""))

    # Estado de indexación con histéresis, junto al de sitemaps (data/seo_index_state.json en producción).
    index_state_path = (os.path.join(os.path.dirname(state_path), "seo_index_state.json")
                        if state_path else None)
    index_state = seo.load_state(index_state_path)

    def idx(path, count, kind, force=False):
        """Indexable según umbral+histéresis; force conserva rutas prioritarias con visibilidad en GSC."""
        if force:
            index_state[path] = {"i": 1, "n": count, "d": t0}
            return True
        return seo.index_state(path, count, index_state, t0, kind)

    generated = []

    def done(path, page, group="paginas", indexable=True):
        generated.append(path)
        if indexable:  # pages = indexables; noindex nunca entra en el sitemap
            pages.append(path)
            entries.append((path, group, seo.digest(page)))

    for sub_dir in ("p", "t", "c"):
        d = os.path.join(site_dir, sub_dir)
        os.makedirs(d, exist_ok=True)
        for fn in os.listdir(d):  # las páginas que hoy no tocan no se quedan publicadas con datos viejos
            if fn.endswith(".html"):
                os.remove(os.path.join(d, fn))
    fri, sun = weekend_window(today())
    wa, wb = iso(fri), iso(sun)
    wrange = _short_range(wa, wb)
    cities = find_cities(events, t0)
    by_code = {}
    for e in events:
        by_code.setdefault(e["province_code"], []).append(e)
    prov_pages = [(code, name, ccaa, upcoming(by_code[code])) for code, name, ccaa in PROVINCIAS if by_code.get(code)]
    # Ciudades con página propia: sus planes y sus subpáginas de intención (finde, gratis y tipo de plan),
    # porque se busca «qué hacer en Bilbao este fin de semana» o «conciertos en Vitoria», no por provincia.
    city_items = {
        (code, city): upcoming([e for e in by_code[code] if norm(e.get("city") or "") == city
                                and (is_permanent(e) or e["end"] >= t0)])
        for code, city in cities
    }
    city_subs = {}
    for k, items in city_items.items():
        priority_category = CITY_AGENDA_PRIORITY.get(k, ("", ""))[1]
        for suf, sub in (("hoy", [e for e in items if in_window(e, t0, t0)]),
                         ("fin-de-semana", [e for e in items if in_window(e, wa, wb)]),
                         ("gratis", [e for e in items if e.get("free") and not is_permanent(e)])):
            if len(sub) >= SUB_MIN[suf]:
                city_subs[k + (suf,)] = sub
        for key, _, _ in CATEGORIES:
            sub = [e for e in items if in_cat(e, key)]
            if key == priority_category:
                sub = [e for e in sub if not is_permanent(e)]
                minimum = 1
            else:
                minimum = 5
            if len(sub) >= minimum and key != "otros":  # «Otros planes en Getxo» no es algo que se busque
                city_subs[k + (key,)] = sub
    mes = "%s %s" % (_MESES[int(t0[5:7]) - 1], t0[:4])
    prov_slug = {code: slug(name) for code, name, _ in PROVINCIAS}
    prov_name = {code: name for code, name, _ in PROVINCIAS}
    # Páginas combinadas provincia × tipo ("Conciertos en Álava"): solo con suficientes planes.
    combos = {}
    for code, name, ccaa, items in prov_pages:
        for key, _, _ in CATEGORIES:
            sub = [e for e in items if in_cat(e, key)]
            if len(sub) >= 5:
                combos[(code, key)] = sub
    # Subpáginas de intención por provincia: fin de semana y gratis (solo con al menos 3 planes).
    extras = {}
    for code, name, ccaa, items in prov_pages:
        we = [e for e in items if in_window(e, wa, wb)]
        fr = [e for e in items if e.get("free") and not is_permanent(e)]
        if len(we) >= 3:
            extras[(code, "fin-de-semana")] = we
        if len(fr) >= 3:
            extras[(code, "gratis")] = fr
    # Indexabilidad de cada landing (umbral + histéresis), calculada una sola vez para que
    # meta robots, sitemap y enlazado interno digan lo mismo.
    def _dated(items):
        return sum(1 for e in items if not is_permanent(e) and e["end"] >= t0)

    city_index = {}
    for k, (cname, cfile) in cities.items():
        city_index[k] = idx("c/%s.html" % cfile, _dated(city_items[k]), "ciudad",
                            force=k in CITY_AGENDA_PRIORITY)
    city_sub_index = {}
    for (code, ncity, suf), sub in city_subs.items():
        cfile = cities[(code, ncity)][1]
        if suf in ("hoy", "fin-de-semana"):
            kind = "ciudad-temporal-grande" if _dated(city_items[(code, ncity)]) >= CITY_BIG else "ciudad-temporal"
        elif suf == "gratis":
            kind = "gratis"
        else:
            kind = "ciudad-categoria"
        force = CITY_AGENDA_PRIORITY.get((code, ncity), ("", ""))[1] == suf
        city_sub_index[(code, ncity, suf)] = idx("c/%s-%s.html" % (cfile, suf), len(sub), kind, force=force)
    combo_index = {(code, key): idx("p/%s-%s.html" % (prov_slug[code], key), len(sub), "provincia-categoria")
                   for (code, key), sub in combos.items()}
    extra_index = {(code, suf): idx("p/%s-%s.html" % (prov_slug[code], suf), len(sub),
                                    "provincia-temporal" if suf == "fin-de-semana" else "gratis")
                   for (code, suf), sub in extras.items()}
    # Experiencias permanentes por ciudad: capa propia, separada de la agenda con fecha.
    from .src_organizadores import NAME as _ORG_NAME
    xp_by_city = {}
    for e in events:
        if e.get("source") == _ORG_NAME and is_permanent(e) and e.get("city"):
            xp_by_city.setdefault((e["province_code"], norm(e["city"])), []).append(e)
    xp_cities = {}
    for k, items in xp_by_city.items():
        if len(items) < 4:  # bajo 4 ni se genera; 4-7 noindex, desde 8 index (seo.THRESHOLDS)
            continue
        cname, cfile = cities.get(k) or (items[0]["city"], slug(items[0]["city"]))
        xp_cities[k] = (cname, cfile, upcoming(items))
    xp_index = {k: idx("c/%s-experiencias.html" % cfile, len(items), "experiencias-ciudad")
                for k, (cname, cfile, items) in xp_cities.items()}

    nat_links = ['<a href="%splanes-hoy.html">Qué hacer hoy</a>', '<a href="%splanes-este-fin-de-semana.html">Planes este fin de semana</a>',
                 '<a href="%splanes-gratis.html">Planes gratis</a>']
    # Puente de diciembre: página propia desde octubre hasta el último día del puente, enlazada desde todos los hubs.
    p_year, p_a, p_b, p_season = puente_estado(t0)
    pa, pb = iso(p_a), iso(p_b)
    puente_items = upcoming(puente_planes(events, t0))
    puente_on = bool(puente_items)
    puente_index = idx("puente-diciembre.html", len(puente_items), "temporada") if puente_on else False
    if puente_on and puente_index:
        nat_links.insert(2, '<a href="%spuente-diciembre.html">Puente de diciembre</a>')
    # Temporada de Navidad (luces, cabalgatas, Nochevieja): enlazadas desde todos los hubs mientras se publican
    season_on = temporada.active(events, t0)
    for k in reversed(temporada.ORDER):
        if k in season_on:
            nat_links.insert(3 if puente_on else 2, '<a href="%%s%s">%s</a>' % (temporada.PAGES[k][0], temporada.PAGES[k][1]))
    festivals = [e for e in upcoming(events) if not is_permanent(e) and FESTIVAL_RX.search(norm(e.get("title_es") or e["title"]))]
    if len(festivals) >= 20:
        nat_links.append('<a href="%sfestivales.html">Festivales</a>')

    def nat(up):
        return [l % up for l in nat_links]

    hidden = _hidden_categories(events)

    def type_links(up):
        return ['<a href="%st/%s.html">%s</a>' % (up, k, html.escape(CAT_INTENT[k])) for k, _, _ in CATEGORIES if k not in hidden]

    def prov_links(up, sub=None):
        out = []
        for code, name, _, items in prov_pages:
            if sub and (code, sub) in extras:
                out.append('<a href="%sp/%s-%s.html">%s</a> (%s)' % (up, prov_slug[code], sub, html.escape(name), fmt_n(len(extras[(code, sub)]))))
            elif not sub:
                out.append('<a href="%sp/%s.html">%s</a> (%s)' % (up, prov_slug[code], html.escape(name), fmt_n(len(items))))
        return out

    def city_links(up, code=None, sub=None):
        """Enlaces a las ciudades (de una provincia si se da `code`); con `sub`, a su subpágina si la tiene."""
        out = []
        for (c, nc), (n, f) in sorted(cities.items(), key=lambda x: x[1][0]):
            if code not in (None, c):
                continue
            if sub and (c, nc, sub) in city_subs and city_sub_index.get((c, nc, sub)):
                out.append('<a href="%sc/%s-%s.html">%s en %s</a> (%s)' % (up, f, sub, html.escape(SUB_LABEL.get(sub) or CAT_INTENT[sub]),
                                                                          html.escape(n), fmt_n(len(city_subs[(c, nc, sub)]))))
            elif not sub and (code is not None or city_index.get((c, nc))):
                # Desde su provincia (padre) se enlaza también la ciudad noindex; desde el resto, solo indexables.
                out.append('<a href="%sc/%s.html">Planes en %s</a>' % (up, f, html.escape(n)))
        return out

    # ---- provincias, con listado completo paginado (todas las fichas a 3 clics de la portada)
    for code, name, ccaa, items in prov_pages:
        base = prov_slug[code]
        fn = "p/%s.html" % base
        rest = items[FIRST_PAGE:]
        n_arch = (len(rest) + ARCHIVE_PAGE - 1) // ARCHIVE_PAGE
        arch = ["p/%s-pagina-%d.html" % (base, k) for k in range(2, n_arch + 2)]

        def pager(cur, up="../"):
            if not arch:
                return ""
            links = ['<a href="%s%s">1</a>' % (up, fn) if cur != 1 else "<strong>1</strong>"]
            for k, a in enumerate(arch, 2):
                links.append("<strong>%d</strong>" % k if k == cur else '<a href="%s%s">%d</a>' % (up, a, k))
            return ('<nav class="pages" aria-label="Páginas"><p>Todos los planes en %s (%s), por fecha: página %s</p></nav>'
                    % (html.escape(name), fmt_n(len(items)), " · ".join(links)))
        crumbs = [("Inicio", ""), (name, fn)]
        sib = [('<a href="%s-%s.html">%s en %s</a>' % (base, suf, lab, html.escape(name))) for suf, lab in
               (("fin-de-semana", "Planes este fin de semana"), ("gratis", "Planes gratis")) if (code, suf) in extras]
        sib += ['<a href="%s-%s.html">%s en %s</a>' % (base, k, html.escape(CAT_INTENT[k]), html.escape(name))
                for k, _, _ in CATEGORIES if (code, k) in combos]
        seo_t, h1, desc = _hub_texts(name, len(items), mes)
        quick = _quick(base, lambda suf: (code, suf) in extras or (code, suf) in combos)
        today_link = '<a href="../?prov=%s&amp;from=%s&amp;to=%s">Hoy</a>' % (code, t0, t0)
        quick = quick.replace("</p>", " · " + today_link + "</p>") if quick else '<p class="hint quick">%s</p>' % today_link
        region = ['<a href="%s.html">%s</a>' % (prov_slug[c], html.escape(n))
                  for c, n, area, _ in prov_pages if area == ccaa and c != code and area]
        related = ('<p class="hint">Más provincias de %s: %s</p>' % (html.escape(ccaa), " · ".join(region))) if region else ""
        details = (_intro(items, "en %s" % name, t0) + _intent_blocks(
            name, items, t0, base, lambda suf: (code, suf) in extras or (code, suf) in combos))
        faq_html, faq = _prov_faq(name, items, t0, base, lambda suf: (code, suf) in extras or (code, suf) in combos)
        page = _render(site_dir, fn, "../", seo_title=seo_t, h1=h1, desc=desc,
                       items=items, crumbs=crumbs, params="prov=%s" % code, t0=t0, updated=upd,
                       intro=quick + _featured_section(name, items, t0),
                       list_title="Próximos planes en %s (%s)" % (name, fmt_n(len(items))),
                       more=pager(1, "../") + related + details + faq_html, rss="../feeds/provincia-%s.xml" % code, faq=faq, drain=True,
                       links=_p(sib) + _p(city_links("../", code)) + _p(nat("../")) + _p(type_links("../")) + _p(prov_links("../")))
        done(fn, page, "provincias")
        for k, a in enumerate(arch, 2):
            chunk = rest[(k - 2) * ARCHIVE_PAGE:(k - 1) * ARCHIVE_PAGE]
            first, last = FIRST_PAGE + (k - 2) * ARCHIVE_PAGE + 1, FIRST_PAGE + (k - 2) * ARCHIVE_PAGE + len(chunk)
            page = _render(site_dir, a, "../", seo_title="Planes en %s · página %d" % (name, k), h1="Planes en %s · página %d" % (name, k),
                           desc="Planes en %s del %s al %s (de %s), ordenados por fecha." % (name, fmt_n(first), fmt_n(last), fmt_n(len(items))),
                           items=chunk, crumbs=crumbs + [("Página %d" % k, a)], params="prov=%s" % code, t0=t0, updated=upd,
                           cards=_compact(chunk, "../", t0), list_title="Planes del %s al %s" % (fmt_n(first), fmt_n(last)),
                           more=pager(k, "../"), links=_p(['<a href="%s.html">Planes en %s</a>' % (base, html.escape(name))] + sib))
            done(a, page, "provincias")

    # ---- provincia: este fin de semana y gratis
    for (code, suf), sub in extras.items():
        name, base = prov_name[code], prov_slug[code]
        fn = "p/%s-%s.html" % (base, suf)
        if suf == "fin-de-semana":
            ttl, h1 = "Qué hacer este fin de semana en %s (%s)" % (name, wrange), "Planes este fin de semana en %s" % name
            dsc = "Qué hacer este fin de semana en %s: %s planes del %s al %s." % (name, fmt_n(len(sub)), fmt_es(fri), fmt_es(sun))
            params = "prov=%s&from=%s&to=%s" % (code, wa, wb)
        else:
            ttl, h1 = "Planes gratis en %s: actividades gratuitas" % name, "Planes gratis en %s" % name
            dsc = "Planes gratis en %s: %s actividades gratuitas próximas, entre conciertos, exposiciones, talleres y fiestas." % (name, fmt_n(len(sub)))
            params = "prov=%s&free=1" % code
        other = "gratis" if suf == "fin-de-semana" else "fin-de-semana"
        links = ['<a href="%s.html">Todos los planes en %s</a>' % (base, html.escape(name))]
        if (code, other) in extras:
            links.append('<a href="%s-%s.html">%s en %s</a>' % (base, other, "Planes gratis" if other == "gratis" else "Planes este fin de semana", html.escape(name)))
        links.append('<a href="../%s">%s en toda España</a>' % ("planes-este-fin-de-semana.html" if suf == "fin-de-semana" else "planes-gratis.html",
                                                                  "Planes este fin de semana" if suf == "fin-de-semana" else "Planes gratis"))
        page = _render(site_dir, fn, "../", seo_title=ttl, h1=h1, desc=dsc, items=sub,
                       crumbs=[("Inicio", ""), (name, "p/%s.html" % base), (h1, fn)], params=params, t0=t0, updated=upd,
                       intro=_intro(sub, ("este fin de semana en %s" if suf == "fin-de-semana" else "gratis en %s") % name, t0, soon=suf != "fin-de-semana"),
                       rss="../feeds/provincia-%s.xml" % code,
                       more=("<p class=\"hint\">Se muestran %d de %s. <a href=\"../?%s\">Ver todos en la app</a>.</p>" % (FIRST_PAGE, fmt_n(len(sub)), html.escape(params))) if len(sub) > FIRST_PAGE else "",
                       links=_p(links) + _p(city_links("../", code, suf)), drain=True,
                       robots=ROBOTS_INDEX if extra_index[(code, suf)] else ROBOTS_NOINDEX)
        done(fn, page, "provincias", extra_index[(code, suf)])

    # ---- provincia × tipo
    for (code, key), sub in sorted(combos.items()):
        name, base = prov_name[code], prov_slug[code]
        fn = "p/%s-%s.html" % (base, key)
        intent = CAT_INTENT[key]
        ccaa = next(a for c, _, a, _ in prov_pages if c == code)
        sib = ['<a href="%s.html">Todos los planes en %s</a>' % (base, html.escape(name)),
               '<a href="../t/%s.html">%s en toda España</a>' % (key, html.escape(intent))]
        sib += ['<a href="%s-%s.html">%s en %s</a>' % (base, k2, html.escape(CAT_INTENT[k2]), html.escape(name))
                for k2, _, _ in CATEGORIES if k2 != key and (code, k2) in combos]
        page = _render(site_dir, fn, "../", seo_title="%s en %s: agenda y próximas fechas" % (intent, name), h1="%s en %s" % (intent, name),
                       desc="%s en %s (%s): %s planes próximos con fechas, lugar, entradas y calendario." % (intent, name, ccaa, fmt_n(len(sub))),
                       items=sub, crumbs=[("Inicio", ""), (name, "p/%s.html" % base), ("%s en %s" % (intent, name), fn)],
                       params="prov=%s&cat=%s" % (code, key), t0=t0, updated=upd, intro=_intro(sub, "de %s en %s" % (intent.lower(), name), t0)
                       + (_carnival_links(sub, t0) if key == "fiestas" else ""),
                       rss="../feeds/provincia-%s.xml" % code,
                       more=("<p class=\"hint\">Se muestran %d de %s. <a href=\"../?prov=%s&amp;cat=%s\">Ver todos en la app</a>.</p>" % (FIRST_PAGE, fmt_n(len(sub)), code, key)) if len(sub) > FIRST_PAGE else "",
                       links=_p(sib) + _p(city_links("../", code, key)), drain=True,
                       robots=ROBOTS_INDEX if combo_index[(code, key)] else ROBOTS_NOINDEX)
        done(fn, page, "provincias", combo_index[(code, key)])

    # ---- ciudades con mucha agenda y sin provincia del mismo nombre
    from urllib.parse import quote
    for (code, ncity), (cname, cfile) in sorted(cities.items(), key=lambda x: x[1][1]):
        items = city_items[(code, ncity)]
        pname, base = prov_name[code], prov_slug[code]
        fn = "c/%s.html" % cfile
        params = "prov=%s&city=%s" % (code, quote(cname))
        own = ['<a href="%s-%s.html">%s en %s</a>' % (cfile, suf, html.escape(SUB_LABEL.get(suf) or CAT_INTENT[suf]), html.escape(cname))
               for suf in ["hoy", "fin-de-semana", "gratis"] + [k for k, _, _ in CATEGORIES] if (code, ncity, suf) in city_subs]
        if (code, ncity) in xp_cities:
            own.append('<a href="%s-experiencias.html">Experiencias en %s</a>' % (cfile, html.escape(cname)))
        links = ['<a href="../p/%s.html">Todos los planes en %s</a>' % (base, html.escape(pname))]
        links += ['<a href="../p/%s-%s.html">%s en %s</a>' % (base, suf, lab, html.escape(pname)) for suf, lab in
                  (("fin-de-semana", "Planes este fin de semana"), ("gratis", "Planes gratis")) if (code, suf) in extras]
        seo_t, h1, desc = _hub_texts(cname, len(items), mes)
        quick = _quick(cfile, lambda suf: (code, ncity, suf) in city_subs)
        faq_html, faq = _prov_faq(cname, items, t0, cfile, lambda suf: (code, ncity, suf) in city_subs)
        extra_city = _carnival_links(items, t0)
        if cfile == "vitoria-gasteiz":
            extra_city += _vitoria_upcoming(items, t0)
        page = _render(site_dir, fn, "../", seo_title=seo_t, h1=h1, desc=desc,
                       items=items, crumbs=[("Inicio", ""), (pname, "p/%s.html" % base), (cname, fn)], params=params,
                       t0=t0, updated=upd,
                       intro=(quick + _featured_section(cname, items, t0)),
                       more=(extra_city + _city_intro(cname) + _intro(items, "en %s" % cname, t0, cities=False)
                              + _intent_blocks(cname, items, t0, cfile,
                                               lambda suf: (code, ncity, suf) in city_subs) + (("<p class=\"hint\">Se muestran %d de %s. <a href=\"../?%s\">Ver todos en la app</a>.</p>" % (FIRST_PAGE, fmt_n(len(items)), html.escape(params))) if len(items) > FIRST_PAGE else "") + faq_html),
                       links=_p(own) + _p(links) + _p([l for l in city_links("../") if 'c/%s.html"' % cfile not in l]),
                       faq=faq, drain=True,
                       robots=ROBOTS_INDEX if city_index[(code, ncity)] else ROBOTS_NOINDEX)
        done(fn, page, "ciudades", city_index[(code, ncity)])

    # ---- ciudad: este fin de semana, gratis y por tipo de plan
    for (code, ncity, suf), sub in sorted(city_subs.items(), key=lambda x: (cities[x[0][:2]][1], x[0][2])):
        cname, cfile = cities[(code, ncity)]
        pname, base = prov_name[code], prov_slug[code]
        fn = "c/%s-%s.html" % (cfile, suf)
        params = "prov=%s&city=%s" % (code, quote(cname))
        if suf == "hoy":
            ttl, h1 = "Qué hacer hoy en %s (%s)" % (cname, _short_range(t0, t0)), "Planes hoy en %s" % cname
            dsc = "Qué hacer hoy en %s: %s planes para hoy, %s, con hora, lugar y enlace oficial." % (
                cname, fmt_n(len(sub)), fmt_es(datetime.strptime(t0, "%Y-%m-%d").date()))
            params += "&from=%s&to=%s" % (t0, t0)
            scope, nat_fn, nat_lab = "hoy en %s" % cname, "planes-hoy.html", "Planes hoy"
        elif suf == "fin-de-semana":
            ttl, h1 = "Qué hacer este fin de semana en %s (%s)" % (cname, wrange), "Planes este fin de semana en %s" % cname
            dsc = "Qué hacer este fin de semana en %s: %s planes del %s al %s." % (cname, fmt_n(len(sub)), fmt_es(fri), fmt_es(sun))
            params += "&from=%s&to=%s" % (wa, wb)
            scope, nat_fn, nat_lab = "este fin de semana en %s" % cname, "planes-este-fin-de-semana.html", "Planes este fin de semana"
        elif suf == "gratis":
            ttl, h1 = "Planes gratis en %s: actividades gratuitas" % cname, "Planes gratis en %s" % cname
            dsc = "Planes gratis en %s: %s actividades gratuitas próximas, con fechas, lugar y enlace oficial." % (cname, fmt_n(len(sub)))
            params += "&free=1"
            scope, nat_fn, nat_lab = "gratis en %s" % cname, "planes-gratis.html", "Planes gratis"
        else:
            intent = CAT_INTENT[suf]
            ttl, h1 = "%s en %s: agenda y próximas fechas" % (intent, cname), "%s en %s" % (intent, cname)
            ttl = CITY_CATEGORY_TITLES.get((cfile, suf), ttl)
            dsc = "%s en %s (%s): %s planes próximos con fechas, lugar, entradas y calendario." % (intent, cname, pname, fmt_n(len(sub)))
            params += "&cat=%s" % suf
            scope, nat_fn, nat_lab = "de %s en %s" % (intent.lower(), cname), "t/%s.html" % suf, intent
        links = ['<a href="%s.html">Todos los planes en %s</a>' % (cfile, html.escape(cname))]
        links += ['<a href="%s-%s.html">%s en %s</a>' % (cfile, s2, html.escape(SUB_LABEL.get(s2) or CAT_INTENT[s2]), html.escape(cname))
                  for s2 in ["hoy", "fin-de-semana", "gratis"] + [k for k, _, _ in CATEGORIES] if s2 != suf and (code, ncity, s2) in city_subs]
        up_prov = (code, suf) in extras or (code, suf) in combos
        links2 = (['<a href="../p/%s-%s.html">%s en %s</a>' % (base, suf, html.escape(SUB_LABEL.get(suf) or CAT_INTENT[suf]), html.escape(pname))]
                  if up_prov else []) + ['<a href="../%s">%s en toda España</a>' % (nat_fn, html.escape(nat_lab))]
        page = _render(site_dir, fn, "../", seo_title=ttl, h1=h1, desc=dsc, items=sub,
                       crumbs=[("Inicio", ""), (pname, "p/%s.html" % base), (cname, "c/%s.html" % cfile), (h1, fn)],
                       params=params, t0=t0, updated=upd, intro=_intro(sub, scope, t0, cities=False, soon=suf != "fin-de-semana"),
                       more=("<p class=\"hint\">Se muestran %d de %s. <a href=\"../?%s\">Ver todos en la app</a>.</p>" % (FIRST_PAGE, fmt_n(len(sub)), html.escape(params))) if len(sub) > FIRST_PAGE else "",
                       links=_p(links) + _p(links2), drain=True,
                       robots=ROBOTS_INDEX if city_sub_index[(code, ncity, suf)] else ROBOTS_NOINDEX)
        done(fn, page, "ciudades", city_sub_index[(code, ncity, suf)])

    # ---- experiencias permanentes por ciudad (capa propia, sin mezclar con la agenda)
    for (code, ncity), (cname, cfile, items) in sorted(xp_cities.items(), key=lambda x: x[1][1]):
        pname, base = prov_name.get(code, ""), prov_slug.get(code, "")
        fn = "c/%s-experiencias.html" % cfile
        links = ['<a href="../t/experiencias-todo-el-ano.html">Experiencias en toda España</a>']
        if (code, ncity) in cities:
            links.insert(0, '<a href="%s.html">Todos los planes en %s</a>' % (cfile, html.escape(cname)))
        if base:
            links.append('<a href="../p/%s.html">Todos los planes en %s</a>' % (base, html.escape(pname)))
        page = _render(site_dir, fn, "../",
                       seo_title="Experiencias en %s todo el año: locales y actividades" % cname,
                       h1="Experiencias en %s" % cname,
                       desc="Experiencias y locales de ocio en %s abiertos todo el año: %s fichas con horario, "
                            "dirección y web. Consulta precios y reserva con cada local." % (cname, fmt_n(len(items))),
                       items=items, crumbs=[("Inicio", ""), (pname, "p/%s.html" % base), (cname, "c/%s.html" % cfile),
                                            ("Experiencias en %s" % cname, fn)],
                       params="prov=%s&city=%s" % (code, quote(cname)), t0=t0, updated=upd,
                       intro="<p class=\"intro\">Locales y actividades sin fecha fija en %s. Consulta horarios, "
                             "precios y plazas con cada local antes de ir.</p>" % html.escape(cname),
                       list_title="Experiencias todo el año en %s (%s)" % (cname, fmt_n(len(items))),
                       links=_p(links),
                       robots=ROBOTS_INDEX if xp_index[(code, ncity)] else ROBOTS_NOINDEX)
        done(fn, page, "experiencias", xp_index[(code, ncity)])

    # ---- tipos de plan en toda España
    for key, cname, icon in CATEGORIES:
        if key in hidden:
            continue
        items = upcoming([e for e in events if in_cat(e, key)])
        fn = "t/%s.html" % key
        intent = CAT_INTENT[key]
        combo = ['<a href="../p/%s-%s.html">%s en %s</a>' % (prov_slug[c], key, html.escape(intent), html.escape(n))
                 for c, n, _, _ in prov_pages if (c, key) in combos]
        seo_t, h1, desc = ("%s en España: agenda por provincia" % intent, "%s %s en España" % (icon, intent),
                           "%s en toda España: %s planes próximos por provincia, con fechas, entradas y calendario." % (intent, fmt_n(len(items))))
        if key in ORGANIZER_ONLY:  # locales abiertos todo el año, no una agenda
            seo_t = "%s en España: locales por provincia" % intent
            desc = "%s en toda España: %s, con horario, dirección y web, por provincia." % (
                intent, "1 local" if len(items) == 1 else "%s locales y planes" % fmt_n(len(items)))
        intro = _intro(items, "de Navidad en España" if key == "navidad" else "de %s en España" % intent.lower(), t0)
        if key == "infantil":
            seo_t = "Planes con niños hoy y este fin de semana | Planika"
            h1 = "%s Planes con niños hoy y este fin de semana" % icon
            desc = ("Planes en familia hoy y este finde: teatro infantil, talleres, magia y actividades "
                    "para niños cerca de ti, con fecha y precio.")
            intro = '<p class="intro">%s</p>' % SEO_INTRO["infantil"] + intro
        if key in LOCAL_ASK:  # estas listas las llenan los propios locales
            intro += ('<p class="hint">¿Tienes %s? <a href="../promociona-tu-evento.html?tipo=lugar#publicar">Publícalo gratis en Planika</a>.</p>'
                      % LOCAL_ASK[key])
        if key == "navidad":
            secs = xmas_sections(upcoming(events), t0)
            yr = season_year(t0)
            short = [XMAS_LABELS[k][0] for k, _, _ in secs if k != "luces"][:4]
            names = [XMAS_LABELS[k][1] for k, _, _ in secs]
            seo_t = "Navidad %d en España: %s" % (yr, _join_es(short) if short else "planes y agenda")
            h1 = "%s Planes de Navidad %d en España" % (icon, yr)
            desc = "Navidad %d en España: %s planes%s, por provincia y con fechas." % (
                yr, fmt_n(len(items)), (" entre " + _join_es(names)) if names else "")
            if secs:
                nav = " · ".join('<a href="#%s">%s (%s)</a>' % (k, html.escape(t), fmt_n(len(it))) for k, t, it in secs)
                blocks = []
                for k, t, it in secs:
                    byp = {}
                    for e in it:
                        byp[e["province_code"]] = byp.get(e["province_code"], 0) + 1
                    provs = " · ".join(
                        '<a href="../p/%s%s.html">%s</a> (%d)' % (
                            prov_slug[c], "-navidad" if (c, "navidad") in combos else "",
                            html.escape(prov_name.get(c, "España")), n)
                        for c, n in sorted(byp.items(), key=lambda x: -x[1])[:8] if c in prov_slug)
                    sk = {"luces": "luces", "olentzero-y-reyes": "cabalgatas", "nochevieja": "nochevieja"}.get(k)
                    tt = (' · <a href="../%s"><b>Día y hora por ciudad: %s</b></a>' % (temporada.PAGES[sk][0], html.escape(temporada.PAGES[sk][1].lower()))
                          if sk in season_on else "")
                    blocks.append('<section id="%s"><h2 style="margin:26px 0 10px">%s (%s)</h2><div class="list">%s</div>'
                                  '<p class="hint">Por provincia: %s%s</p></section>'
                                  % (k, html.escape(t), fmt_n(len(it)), "".join(_card(e, "../", t0) for e in it[:9]), provs, tt))
                intro += '<nav class="pages" aria-label="Secciones"><p>En esta página: %s</p></nav>%s' % (nav, "".join(blocks))
        page = _render(site_dir, fn, "../", seo_title=seo_t, h1=h1, desc=desc,
                       items=items, crumbs=[("Inicio", ""), (intent, fn)], params="cat=%s" % key, t0=t0, updated=upd,
                       intro='', rss="../feeds/tipo-%s.xml" % key,
                       more=intro + (("<p class=\"hint\">Se muestran %d de %s. <a href=\"../?cat=%s\">Ver todos en la app</a>.</p>" % (FIRST_PAGE, fmt_n(len(items)), key)) if len(items) > FIRST_PAGE else ""),
                       links=_p(combo) + _p(city_links("../", None, key)) + _p(type_links("../")) + _p(nat("../")) + _p(prov_links("../")), drain=True,
                       robots=ROBOTS_INDEX if idx(fn, len(items), "provincia-categoria") else ROBOTS_NOINDEX)
        done(fn, page, "categorias", index_state[fn]["i"] == 1)

    # ---- páginas nacionales por intención de búsqueda
    def dated_pages(day):
        """Las páginas que dependen del día: «hoy» y «este fin de semana»."""
        d = datetime.strptime(day, "%Y-%m-%d").date()
        f, s = weekend_window(d)
        a, b = iso(f), iso(s)
        return [
            ("planes-hoy.html", "Qué hacer hoy en España (%d %s)" % (d.day, _MES_CORTO[d.month - 1]), "Planes para hoy en España",
             [e for e in upcoming(events) if in_window(e, day, day)], "from=%s&to=%s" % (day, day), None, "hoy"),
            ("planes-este-fin-de-semana.html", "Qué hacer este fin de semana en España (%s)" % _short_range(a, b),
             "Planes este fin de semana en España",
             [e for e in upcoming(events) if in_window(e, a, b)], "from=%s&to=%s" % (a, b), "fin-de-semana", "este fin de semana"),
        ]

    t1 = iso(datetime.strptime(t0, "%Y-%m-%d") + timedelta(days=1))
    tomorrow = {x[0]: x for x in dated_pages(t1)}
    national = dated_pages(t0) + [
        ("planes-gratis.html", "Planes gratis hoy y este fin de semana | Planika", "Planes gratis en España",
         [e for e in upcoming(events) if e.get("free") and not is_permanent(e)], "free=1", "gratis", "gratis"),
    ]
    if len(festivals) >= 20:
        national.append(("festivales.html", "Festivales en España: próximas fechas", "Festivales en España", festivals, "q=festival", None, "de festivales"))

    def national_page(fn, ttl, h1, items, params, sub, scope, day, tail="", write=True, indexable=True):
        byp = {}
        for e in items:
            byp[e["province_code"]] = byp.get(e["province_code"], 0) + 1
        plinks = []
        for code, name, _, _ in prov_pages:
            if not byp.get(code):
                continue
            target = "p/%s-%s.html" % (prov_slug[code], sub) if sub and (code, sub) in extras else "p/%s.html" % prov_slug[code]
            plinks.append('<a href="%s">%s</a> (%s)' % (target, html.escape(name), fmt_n(byp[code])))
        seo_desc = {"planes-gratis.html": "Planes y eventos gratis en España hoy y este fin de semana. "
                                          "Filtra por ciudad y fecha y encuentra tu plan sin gastar un euro.",
                    "planes-este-fin-de-semana.html": "Agenda de este fin de semana en España: conciertos, "
                                                      "teatro, fiestas y planes gratis y con niños. Elige ciudad y fecha."}.get(fn)
        seo_intro = {"planes-gratis.html": SEO_INTRO["gratis"],
                     "planes-este-fin-de-semana.html": SEO_INTRO["fin-de-semana"]}.get(fn)
        choices = (("planes-hoy.html", "Hoy"), ("planes-este-fin-de-semana.html", "Fin de semana"),
                   ("planes-gratis.html", "Gratis"))
        shortcuts = '<nav class="quick" aria-label="Otras agendas">%s</nav>' % "".join(
            '<a href="%s">%s</a>' % (url, label) for url, label in choices if url != fn)
        details = (('<p class="intro">%s</p>' % seo_intro if seo_intro else "")
                              + _intro(items, "%s en España" % scope, day, soon=sub not in (None, "fin-de-semana") or fn == "festivales.html")) if items else "<p class=\"intro\">Ahora mismo no hay planes con estas condiciones; prueba con las provincias o los tipos de plan.</p>"
        compact = items and fn in dict(choices)
        page = _render(site_dir, fn, "", seo_title=ttl, h1=h1,
                       desc=seo_desc or "%s: %s planes %s en toda España, por provincia, con fechas, lugar y enlace oficial." % (h1, fmt_n(len(items)), scope),
                       items=items, crumbs=[("Inicio", ""), (h1, fn)], params=params, t0=day, updated=upd, tail=tail, write=write,
                       intro=shortcuts if compact else details,
                       more=(details if compact else "") + (("<p class=\"hint\">Se muestran %d de %s. <a href=\"./?%s\">Ver todos en la app</a>.</p>" % (FIRST_PAGE, fmt_n(len(items)), html.escape(params))) if len(items) > FIRST_PAGE else ""),
                       links=_p(["Por provincia: " + " · ".join(plinks)] if plinks else []) + _p(city_links("", None, sub) if sub else city_links("")) + _p([l for l in nat("") if fn not in l]) + _p(type_links("")), drain=True,
                       robots=ROBOTS_INDEX if indexable else ROBOTS_NOINDEX)
        return page

    for fn, ttl, h1, items, params, sub, scope in national:
        tail = ""
        nxt = tomorrow.get(fn)
        if nxt and nxt[4] != params:  # mañana cambia el día o el fin de semana: se prepara ya esa versión
            tail = next_day_block(national_page(*nxt, day=t1, write=False), t1)
        indexable = idx(fn, len(items), "temporada")
        done(fn, national_page(fn, ttl, h1, items, params, sub, scope, t0, tail=tail, indexable=indexable),
             "paginas", indexable)

    # ---- puente de diciembre: la URL es siempre la misma (sin año) para que gane fuerza de un año a otro.
    # Fuera de temporada se queda como página noindex que manda a la agenda, en vez de dar un 404.
    fn = "puente-diciembre.html"
    rango = puente_rango(p_a, p_b)
    params = "from=%s&to=%s" % (pa, pb)
    if puente_on:
        items = puente_items
        days, d = [], p_a
        while d <= p_b:
            di = iso(d)
            n = sum(1 for e in items if in_window(e, di, di))
            days.append('<a href="./?from=%s&amp;to=%s">%s %d</a> (%s)' % (di, di, _DIAS_LARGOS[d.weekday()].capitalize(), d.day, fmt_n(n)))
            d += timedelta(days=1)
        intro = _intro(items, rango, t0, soon=False)
        intro += '<nav class="pages" aria-label="Días del puente"><p>Por día: %s</p></nav>' % " · ".join(days)
        free = [e for e in items if e.get("free")]
        if free:
            intro += ('<p class="hint"><a href="./?%s&amp;free=1">Ver los %s planes gratis del puente en la app</a></p>'
                      % (html.escape(params), fmt_n(len(free))))
        xmas = [e for e in items if in_cat(e, "navidad")]
        # Primero lo más buscado (mercados, belenes, luces, cabalgatas) y después talleres y demás.
        xmas.sort(key=lambda e: 0 if any(rx.search(norm(e.get("title_es") or e["title"])) for _, _, rx, _, _ in XMAS_SECTIONS) else 1)
        if len(xmas) >= 3:
            intro += ('<section id="navidad"><h2 style="margin:26px 0 10px">Navidad en el puente (%s)</h2><div class="list">%s</div>'
                      '<p class="hint"><a href="t/navidad.html">Todos los planes de Navidad: mercados, belenes, luces y cabalgatas</a></p></section>'
                      % (fmt_n(len(xmas)), "".join(_card(e, "", t0) for e in xmas[:6])))
        byp = {}
        for e in items:
            byp.setdefault(e["province_code"], []).append(e)
        order = sorted(byp, key=lambda c: (-len(byp[c]), prov_name.get(c, "")))
        secs, rest = [], []
        for code in order:
            its, name = byp[code], prov_name.get(code, "España")
            if len(its) < 5:
                rest.append('<a href="./?prov=%s&amp;%s">%s</a> (%d)' % (code, html.escape(params), html.escape(name), len(its)))
                continue
            secs.append('<section id="%s"><h3 style="margin:22px 0 8px">Puente de diciembre en %s (%s)</h3>%s'
                        '<p class="hint"><a href="./?prov=%s&amp;%s">Ver los %s planes del puente en %s en la app</a> · '
                        '<a href="p/%s.html">Toda la agenda de %s</a></p></section>'
                        % (prov_slug[code], html.escape(name), fmt_n(len(its)), _compact(its[:8], "", t0), code, html.escape(params),
                           fmt_n(len(its)), html.escape(name), prov_slug[code], html.escape(name)))
        if rest:
            secs.append("<p>Otras provincias: %s</p>" % " · ".join(rest))
        page = _render(site_dir, fn, "", seo_title="Puente de diciembre %d: qué hacer del %d al %d de diciembre" % (p_year, p_a.day, p_b.day),
                       h1="Planes para el puente de diciembre %d" % p_year,
                       desc="Qué hacer en el puente de diciembre de %d, %s: %s planes en toda España por provincia%s, con fechas, lugar y enlace oficial."
                            % (p_year, rango, fmt_n(len(items)), (" (%s gratis)" % fmt_n(len(free))) if free else ""),
                       items=items, crumbs=[("Inicio", ""), ("Puente de diciembre", fn)], params=params, t0=t0, updated=upd,
                       intro=intro, cards="".join(secs), list_title="Planes del puente por provincia",
                       links=_p([l for l in nat("") if fn not in l]) + _p(type_links("")),
                       robots=ROBOTS_INDEX if puente_index else ROBOTS_NOINDEX)
        done(fn, page, "temporada", puente_index)
    else:
        if p_season:
            msg = ("Todavía hay pocos planes publicados para el puente de diciembre de %d (%s). Los iremos añadiendo cada día; "
                   "mientras tanto, mira qué hacer este fin de semana." % (p_year, rango))
        else:
            msg = ("El puente de diciembre de %d ya pasó. Publicaremos los planes del próximo puente a partir de octubre; "
                   "mientras tanto, mira qué hacer este fin de semana." % p_year)
        _render(site_dir, fn, "", seo_title="Puente de diciembre: planes y agenda", h1="Puente de diciembre", desc=msg,
                items=[], crumbs=[("Inicio", ""), ("Puente de diciembre", fn)], params="", t0=t0, updated=upd,
                robots="noindex,follow", intro="", cards=_p(nat("") + ['<a href="t/navidad.html">Planes de Navidad</a>']),
                list_title="Planes para hoy y los próximos días", links=_p(type_links("")))

    # ---- temporada de Navidad: día y hora por ciudad. Misma URL cada año; fuera de temporada o con pocos planes, noindex.
    for key in temporada.ORDER:
        fn, label, _, _, need = temporada.PAGES[key]
        icon, ttl, lead, what = SEASON_TEXT[key]
        yr = temporada.season_label_year(key, t0)
        years = (yr, yr + 1) if key == "nochevieja" else (yr,)
        dated_label = ("Nochevieja %d y Año Nuevo %d" % years if key == "nochevieja"
                       else "%s %d" % (label, yr))
        its = sorted(temporada.items(key, events, t0), key=lambda e: (_first_day(e, t0), temporada.published_time(e) or "99", norm(e.get("city") or "")))
        others = [l for l in season_links(events, t0) if fn not in l] + ['<a href="t/navidad.html">Todos los planes de Navidad</a>']
        crumbs = [("Inicio", ""), (label, fn)]
        if key in season_on:
            cities_ = []
            for e in its:
                c = e.get("city") or e.get("province")
                if c and c not in cities_:
                    cities_.append(c)
            where = ("%s ciudades" % fmt_n(len(cities_))) if len(cities_) > 4 else _join_es(cities_)
            intro = '<p class="intro">%s Se actualiza cada día: si tu ciudad aún no sale, vuelve en unos días.</p>' % html.escape(lead % (years + (where,)))
            faq_html, faq = _season_faq(key, its, t0, yr)
            schedule = _timetable(its, t0)
            if key in SEASON_Q:
                schedule += _by_city(its, t0, SEASON_Q[key])
            intro += faq_html + schedule if key == "cabalgatas" else schedule + faq_html
            page = _render(site_dir, fn, "", seo_title=ttl % years, h1="%s %s" % (icon, dated_label),
                           desc="%s: día y hora en %s%s, con lugar y enlace a la agenda oficial." % (
                               dated_label, _join_es(cities_[:4]) if len(cities_) <= 4 else ", ".join(cities_[:4]),
                               "" if len(cities_) <= 4 else " y %s ciudades más" % fmt_n(len(cities_) - 4)),
                           items=its, crumbs=crumbs, params="", t0=t0, updated=upd,
                           intro=intro, faq=faq,
                           list_title="Cada plan, con todos los detalles (%s)" % fmt_n(len(its)),
                           links=_p(list(dict.fromkeys(others + nat("")))) + _p(type_links("")) + _p(prov_links("")))
            done(fn, page, "temporada")
        else:
            if temporada.in_season(key, t0):
                msg = ("Todavía hay pocos %s publicados para %d. Los añadimos cada día en cuanto salen en las agendas oficiales; "
                       "mientras tanto, mira todos los planes de Navidad." % (what, yr))
            else:
                msg = "Esta página se publica cada año en temporada. Mientras tanto, mira qué hacer hoy y este fin de semana."
            _render(site_dir, fn, "", seo_title="%s: día y hora por ciudad" % label, h1="%s %s" % (icon, label), desc=msg,
                    items=its if temporada.in_season(key, t0) else [], crumbs=crumbs, params="", t0=t0, updated=upd,
                    robots="noindex,follow", intro="", list_title="Planes publicados",
                    cards=None if (its and temporada.in_season(key, t0)) else _p(nat("") + others),
                    links=_p(type_links("")))

    experiences = _experiences(site_dir, events, t0, upd)
    if 'content="noindex,follow"' not in experiences:
        done("t/experiencias-todo-el-ano.html", experiences, "experiencias")

    # ---- páginas fijas
    promo = _promo_page(events, t0)
    with open(os.path.join(site_dir, "promociona-tu-evento.html"), "w", encoding="utf-8") as fh:
        fh.write(promo)
    done("promociona-tu-evento.html", promo)
    src_page = _sources_page(sources or [], updated_at)
    with open(os.path.join(site_dir, "fuentes.html"), "w", encoding="utf-8") as fh:
        fh.write(src_page)
    entries.append(("fuentes.html", "paginas", seo.digest(src_page)))
    pages.append("fuentes.html")
    for fn, page in _blog_pages(site_dir):
        done(fn, page)
    for fn in legal.write_legal_pages(site_dir):
        with open(os.path.join(site_dir, fn), encoding="utf-8") as fh:
            done(fn, fh.read())

    # ---- fichas: todas se publican; al sitemap solo van las indexables
    # Fuentes que hoy no han respondido: sus fichas dicen de qué día son los datos, no «actualizada hoy»
    stale = {s["name"]: s["stale_from"] for s in (sources or []) if s.get("stale_from") and "reused_count" not in s}
    event_pages = static.write_event_pages(site_dir, events, prov_slug, cities, upd, stale=stale)
    if fichas_path:
        historical = {}
        LAST_RUN["gone"] = static.write_gone_pages(
            site_dir, events, fichas_path, prov_slug, cities, t0, cancelled=cancelled, archive_path=archive_path,
            indexable_paths=(path for path, indexable, _ in event_pages if indexable),
            history_parents=pages, historical=historical)
        # Enlace visible desde una landing indexable existente. Separado de la agenda futura,
        # sin Event ni disponibilidad: es un archivo de ediciones pasadas, no una promoción.
        for parent, records in historical.items():
            up = "../" if "/" in parent else ""
            links = "".join('<li><a href="%se/%s">%s — %s</a></li>' %
                            (up, html.escape(fn), html.escape(m["t"]), html.escape(m["e"]))
                            for fn, m in records)
            section = '<section class="faq"><h2>Ediciones anteriores</h2><p>Eventos ya finalizados; consulta los planes vigentes arriba.</p><ul>%s</ul></section>' % links
            parent_file = os.path.join(site_dir, parent)
            with open(parent_file, encoding="utf-8") as fh:
                parent_page = fh.read()
            parent_page = parent_page.replace("</main>", section + "</main>", 1)
            with open(parent_file, "w", encoding="utf-8") as fh:
                fh.write(parent_page)
            entries = [(p, group, seo.digest(parent_page) if p == parent else digest) for p, group, digest in entries]
            for fn, m in records:
                path = "e/" + fn
                entries.append((path, "fichas", seo.digest(json.dumps(m, ensure_ascii=False, sort_keys=True))))
                pages.append(path)
        LAST_RUN["historical_indexables"] = sum(len(records) for records in historical.values())
    LAST_RUN["indexables"] = sum(1 for _, indexable, _ in event_pages if indexable)
    for path, indexable, h in event_pages:
        if indexable:
            entries.append((path, "fichas", h))
    seo.save_index_state(index_state_path,
                         {k: v for k, v in index_state.items() if k in set(generated)})
    seo.write_sitemaps(site_dir, entries, SITE_URL, state_path)
    with open(os.path.join(site_dir, "robots.txt"), "w", encoding="utf-8") as fh:
        fh.write(seo.robots_txt(SITE_URL))
    return pages + [p for p, _, _ in event_pages]
