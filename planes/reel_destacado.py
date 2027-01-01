# -*- coding: utf-8 -*-
"""Reel de cada evento destacado que se aprueba en el panel («Ok» en planikaapp.com/panel.html).

tools/reels_destacados.py lo dibuja en la actualización de la web y lo deja en la rama «reels», de donde sale en
planikaapp.com/ig/ con su texto para publicarlo desde el móvil. Aquí está todo lo que no necesita navegador: qué
destacados llevan reel, los textos, la página HTML que se graba fotograma a fotograma y el texto del post.

Igual que los carruseles: no se inventa nada (día, hora, lugar y precio tal como los mandó el organizador y se
aprobaron) y no se usan fotos del organizador; el reel es de texto, con los colores de Planika.
"""
import json
import re
from datetime import date, timedelta

from .classify import CATEGORIES
from .instagram import LILAC, LOGO, PINK, TEAL, YELLOW, _hashtag, short_city, slugify, where
from .instagram import price as _price
from .util import PERMANENT_SUBTYPE, display_title, iso

SOURCE = "Organizadores"   # lo aprobado en el panel (planes/src_organizadores.py)
KIND = "destacado"         # en reels.json; planikaapp.com/ig lo enseña como «Destacado»
MAX_PER_RUN = 4            # como mucho, reels nuevos en cada actualización (cada uno tarda menos de 1 min)
PLACE_DAYS = 30            # un local destacado sale 30 días (src_organizadores.PLACE_FEATURED_DAYS)
FPS = 30
W, H = 1080, 1920

# Línea de tiempo (segundos): gancho con el día y la ciudad, ficha del plan y cierre con la web.
T_CARD, T_END, TOTAL = 2.6, 8.9, 11.6

CAT = {k: (n, i) for k, n, i in CATEGORIES}
CAT_COLOR = {"musica": PINK, "escena": LILAC, "expos": TEAL, "cine": YELLOW, "deporte": TEAL, "gastro": YELLOW,
             "infantil": YELLOW, "navidad": PINK, "fiestas": PINK, "naturaleza": TEAL, "charlas": LILAC, "ocio": LILAC,
             "parques": YELLOW, "aventura": TEAL, "bienestar": LILAC, "experiencias": PINK, "escapadas": TEAL, "otros": YELLOW}
CAT_TAG = {"musica": "#Conciertos", "escena": "#Teatro", "expos": "#Exposiciones", "cine": "#Cine", "deporte": "#Deporte",
           "gastro": "#Gastronomia", "infantil": "#PlanesConNiños", "navidad": "#Navidad", "fiestas": "#Fiestas",
           "naturaleza": "#Naturaleza", "charlas": "#Talleres", "ocio": "#EscapeRoom", "parques": "#PlanesConNiños",
           "aventura": "#TurismoActivo", "bienestar": "#Bienestar", "experiencias": "#Enoturismo",
           "escapadas": "#Glamping"}
_DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


def is_place(e):
    """Local abierto todo el año (escape room, parque de bolas…): sin día."""
    return e.get("subtype") == PERMANENT_SUBTYPE


def pending(events, reels, today, limit=MAX_PER_RUN):
    """Destacados aprobados en el panel que todavía no tienen reel (reels.json: campo «sub»), y que no han pasado."""
    done = {r.get("sub") for r in reels if r.get("sub")}
    now = iso(today)
    out = [e for e in events if e.get("source") == SOURCE and e.get("featured") and not e.get("unavailable")
           and e.get("id") not in done
           and (is_place(e) or (e.get("end") or e.get("start") or "") >= now)]
    out.sort(key=lambda e: ("" if is_place(e) else e.get("start") or "", e.get("id") or ""))
    return out[:limit]


def _d(s):
    return date.fromisoformat(s)


def _day(d, today, month=True):
    s = "%s %d" % (_DIAS[d.weekday()], d.day)
    if month:
        s += " de " + _MES[d.month - 1]
    return s + (" de %d" % d.year if d.year != today.year else "")


def when_long(e, today):
    """«Sábado 13 de diciembre · 21:00», «Del 15 al 17 de enero de 2027», «Abierto todo el año»."""
    if is_place(e):
        return "Fecha flexible" if e.get("flexible") else "Abierto todo el año"
    a, b = _d(e["start"]), _d(e.get("end") or e["start"])
    if a == b:
        s = _day(a, today)
    else:
        year = " de %d" % b.year if b.year != today.year else ""
        if (a.year, a.month) == (b.year, b.month):
            s = "Del %d al %d de %s%s" % (a.day, b.day, _MES[a.month - 1], year)
        else:
            s = "Del %d de %s al %d de %s%s" % (a.day, _MES[a.month - 1], b.day, _MES[b.month - 1], year)
    return s + (" · " + e["time"] if e.get("time") else "")


def when_short(e, today):
    """Para el gancho, en grande: «Sábado 13 dic», «15–17 ene», «Todo el año»."""
    if is_place(e):
        return "Fecha flexible" if e.get("flexible") else "Todo el año"
    a, b = _d(e["start"]), _d(e.get("end") or e["start"])
    if a == b:
        return "%s %d %s" % (_DIAS[a.weekday()], a.day, _MES[a.month - 1][:3])
    if (a.year, a.month) == (b.year, b.month):
        return "%d–%d %s" % (a.day, b.day, _MES[a.month - 1][:3])
    return "%d %s–%d %s" % (a.day, _MES[a.month - 1][:3], b.day, _MES[b.month - 1][:3])


def price(e):
    """Como en los carruseles; una cifra sola («15») sale con su «€»."""
    p = _price(e)
    if re.fullmatch(r"\d+(?:[.,]\d+)?", p):
        p += " €"
    return p


def handle(e):
    """«@usuario» de Instagram del organizador (lo escribe en el formulario), para etiquetarlo; si no lo dio, nada."""
    ig = re.sub(r"[^a-z0-9._]", "", str(e.get("instagram") or "").lower())
    return "@" + ig if ig else ""


def title_size(t):
    n = len(t)
    return 118 if n <= 16 else 104 if n <= 26 else 92 if n <= 40 else 80 if n <= 60 else 70


def config(e, today):
    """Todo lo que la página necesita para dibujar el reel (se pasa como JSON y se pinta con textContent)."""
    cat = e.get("category") if e.get("category") in CAT else "otros"
    cname, icon = CAT[cat]
    title = display_title(e)
    if len(title) > 90:
        title = title[:88].rstrip(" ,.;:–-") + "…"
    city = short_city(e.get("city") or e.get("province") or "")
    hook = [{"t": w} for w in when_short(e, today).split()]
    hook[-1]["br"] = 1
    hook += [{"t": w, "y": 1} for w in ("en " + city).split()] if city else []
    rows = [{"em": "🗓️", "tx": when_long(dict(e, time=""), today)}]
    if e.get("time") and not is_place(e):
        rows.append({"em": "🕘", "tx": e["time"]})
    if where(e):
        rows.append({"em": "📍", "tx": where(e).replace(" · ", ", ")})
    if price(e):
        rows.append({"em": "🆓" if e.get("free") else "💶", "tx": price(e)})
    if handle(e):
        rows.append({"em": "📸", "tx": handle(e)})
    t0 = T_CARD + 0.95
    for k, r in enumerate(rows):
        r["t"] = round(t0 + 0.55 * k, 3)
    return {
        "tag": "⭐ PLAN DESTACADO",
        "hook": hook, "words": [round(0.4 + 0.13 * i, 3) for i in range(len(hook))],
        "hsub": "%s %s" % (icon, cname), "hsubT": round(0.55 + 0.13 * len(hook), 3),
        "icon": icon, "cat": cname, "color": CAT_COLOR.get(cat, YELLOW),
        "title": title, "tsize": title_size(title), "rows": rows,
        "tCard": T_CARD, "tEnd": T_END, "total": TOTAL,
        "end": ["Toda la información en", "planikaapp.com", "📌 Guárdalo · @planikaapp"],
    }


def poster_time(cfg):
    """Fotograma de portada: la ficha entera, antes del cierre."""
    return round(cfg["tEnd"] - 0.4, 2)


def caption(e, today):
    """Texto del post: el plan con su día, lugar y precio, y hashtags de la ciudad y del tipo de plan."""
    title = display_title(e)
    city = short_city(e.get("city") or e.get("province") or "")
    lines = ["⭐ Plan destacado%s: %s" % (" en " + city if city else "", title), "", "🗓️ " + when_long(e, today)]
    if where(e):
        lines.append("📍 " + where(e))
    if price(e):
        lines.append(("🆓 " if e.get("free") else "💶 ") + price(e))
    if handle(e):
        lines.append("🙌 Organiza: " + handle(e))
    lines += ["", "Toda la información%s en planikaapp.com" % (" y las entradas" if e.get("tickets_url") else ""),
              "📌 Guárdalo y compártelo con quien se venga.", ""]
    tags = ["#Planika"]
    for part in (e.get("city") or "").split(" / "):
        h = _hashtag(part)
        if h:
            tags += ["#%s" % h, "#Planes%s" % h, "#QueHacerEn%s" % h]
    if CAT_TAG.get(e.get("category")):
        tags.append(CAT_TAG[e["category"]])
    lines.append(" ".join(dict.fromkeys(tags)))
    return "\n".join(lines)


def file_base(e):
    """Nombre de los archivos en la rama «reels»: único por envío aprobado."""
    slug = slugify(display_title(e))[:48].rstrip("-") or "plan"
    return "destacado-%s-%s" % (slug, re.sub(r"[^a-z0-9]", "", str(e.get("id") or "").lower())[-6:] or "x")


def entry(e, today, base):
    """Entrada de reels.json; deja de salir en /ig cuando el plan pasa (un local, a los 30 días)."""
    until = iso(today + timedelta(days=PLACE_DAYS)) if is_place(e) else (e.get("end") or e.get("start"))
    city = short_city(e.get("city") or "")
    return {"file": base + ".mp4", "poster": base + ".jpg", "kind": KIND, "made": iso(today), "until": until,
            "title": "Destacado: %s%s" % (display_title(e), " (%s)" % city if city and city.lower() not in display_title(e).lower() else ""),
            "caption": caption(e, today), "sub": e.get("id"), "tag": handle(e)}


def page(cfg):
    """Página de 1080×1920 con setT(t): cada fotograma se dibuja llamando a setT y haciendo una captura."""
    data = json.dumps(cfg, ensure_ascii=False).replace("</", "<\\/")
    return TEMPLATE.replace("/*LOGO*/", LOGO % (150, 150)).replace("/*CONFIG*/{}", data)


TEMPLATE = r"""<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#1a1033;font-family:"Inter Display","Inter",sans-serif;color:#fff}
#dots{position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.07) 3px,transparent 3.5px);background-size:44px 44px}
.blob{position:absolute;border-radius:50%;filter:blur(90px)}
#b1{width:700px;height:700px;background:#ff3d81;opacity:.75;left:-260px;top:-120px}
#b2{width:620px;height:620px;background:#ffd23f;opacity:.45;right:-240px;top:760px}
#b3{width:660px;height:660px;background:#4fd6c8;opacity:.5;left:-200px;top:1380px}
#tag{position:absolute;left:0;right:0;top:170px;text-align:center;z-index:3}
#tag span{display:inline-block;background:#fff;color:#1a1033;border:5px solid #0d0820;border-radius:999px;padding:12px 34px;font-weight:900;font-size:40px;letter-spacing:.05em;box-shadow:7px 7px 0 #ff3d81}
#hook{position:absolute;left:70px;right:60px;top:520px;z-index:5}
#hook .w{display:inline-block;font-weight:900;font-size:138px;line-height:1.02;letter-spacing:-.045em;margin-right:30px;transform-origin:30% 80%}
#hook .y{color:#ffd23f}
#hsub{position:absolute;left:70px;right:60px;top:1260px;font-weight:800;font-size:58px;color:#cfc8ea;z-index:5}
#card{position:absolute;left:56px;right:56px;top:380px;z-index:6;background:#fff;color:#1a1033;border:6px solid #0d0820;border-radius:40px;box-shadow:14px 14px 0 #0d0820;opacity:0}
#band{height:196px;border-radius:33px 33px 0 0;border-bottom:6px solid #0d0820;display:flex;align-items:center;gap:28px;padding:0 36px}
#band .em{flex:none;width:132px;height:132px;border-radius:50%;background:#fff;border:5px solid #0d0820;display:flex;align-items:center;justify-content:center;font-size:74px}
#band .cat{font-weight:900;font-size:54px;letter-spacing:-.02em}
#stk{position:absolute;right:-18px;top:-50px;background:#ff3d81;color:#fff;border:5px solid #0d0820;border-radius:999px;padding:12px 30px;font-weight:900;font-size:42px;letter-spacing:.04em;box-shadow:6px 6px 0 #0d0820;transform-origin:50% 50%}
#title{padding:48px 48px 12px;font-weight:900;line-height:1.03;letter-spacing:-.035em;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
#rows{padding:16px 48px 60px}
.row{display:flex;align-items:flex-start;gap:24px;margin-top:34px;opacity:0}
.row .e{flex:none;width:80px;font-size:62px;line-height:1.1;text-align:center}
.row .t{font-weight:800;font-size:54px;line-height:1.16;color:#2a2440;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#foot{position:absolute;left:0;right:0;bottom:130px;text-align:center;font-weight:800;font-size:44px;color:#cfc8ea;z-index:5;opacity:0}
#end{position:absolute;inset:0;z-index:20;background:#ff3d81;clip-path:circle(0% at 50% 100%)}
#end .x{position:absolute;left:60px;right:60px;text-align:center;opacity:0}
#logo{top:560px}
#l1{top:830px;font-weight:800;font-size:58px;color:#1a1033}
#l2{top:920px;font-weight:900;font-size:124px;letter-spacing:-.05em;color:#fff;-webkit-text-stroke:0;text-shadow:8px 8px 0 #1a1033}
#l3{top:1200px}
#l3 span{display:inline-block;background:#fff;color:#1a1033;border:5px solid #0d0820;border-radius:999px;padding:16px 38px;font-weight:900;font-size:52px;box-shadow:8px 8px 0 #0d0820}
</style></head><body>
<div id="dots"></div><div class="blob" id="b1"></div><div class="blob" id="b2"></div><div class="blob" id="b3"></div>
<div id="tag"><span id="tagt"></span></div>
<div id="hook"></div><div id="hsub"></div>
<div id="card"><div id="stk">⭐ DESTACADO</div><div id="band"><div class="em" id="icon"></div><div class="cat" id="cat"></div></div>
<div id="title"></div><div id="rows"></div></div>
<div id="foot">📌 Guárdalo para no perdértelo</div>
<div id="end"><div class="x" id="logo">/*LOGO*/</div><div class="x" id="l1"></div><div class="x" id="l2"></div><div class="x" id="l3"><span id="l3s"></span></div></div>
<script>
const C = /*CONFIG*/{};
const $ = id => document.getElementById(id);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, a, d) => clamp((t - a) / d);
const outCubic = x => 1 - Math.pow(1 - x, 3);
const inCubic = x => x * x * x;
const outBack = x => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
$("tagt").textContent = C.tag;
$("hsub").textContent = C.hsub;
$("icon").textContent = C.icon;
$("cat").textContent = C.cat;
$("band").style.background = C.color;
$("title").textContent = C.title;
$("title").style.fontSize = C.tsize + "px";
$("l1").textContent = C.end[0]; $("l2").textContent = C.end[1]; $("l3s").textContent = C.end[2];
const words = C.hook.map(w => { const s = document.createElement("span"); s.className = "w" + (w.y ? " y" : ""); s.textContent = w.t;
  $("hook").appendChild(s); if (w.br) $("hook").appendChild(document.createElement("br")); return s; });
const rows = C.rows.map(r => { const d = document.createElement("div"); d.className = "row";
  const e = document.createElement("div"); e.className = "e"; e.textContent = r.em;
  const x = document.createElement("div"); x.className = "t"; x.textContent = r.tx;
  d.appendChild(e); d.appendChild(x); $("rows").appendChild(d); return d; });
function setT(t) {
  $("b1").style.transform = "translate(" + 40 * Math.sin(t * 0.7) + "px," + 30 * Math.cos(t * 0.5) + "px)";
  $("b2").style.transform = "translate(" + -35 * Math.sin(t * 0.6) + "px," + 40 * Math.sin(t * 0.4) + "px)";
  $("b3").style.transform = "translate(" + 30 * Math.cos(t * 0.5) + "px," + -30 * Math.sin(t * 0.6) + "px)";
  // gancho: el día y la ciudad, palabra a palabra
  const out = inCubic(prog(t, C.tCard - 0.4, 0.4));
  const tp = prog(t, 0.1, 0.4);
  $("tag").style.opacity = clamp(tp * 3) * (1 - out);
  $("tag").style.transform = "translateY(" + -out * 120 + "px) scale(" + (0.5 + 0.5 * outBack(tp)) + ")";
  words.forEach((w, i) => { const p = prog(t, C.words[i], 0.32);
    w.style.opacity = clamp(p * 3); w.style.transform = "scale(" + (0.35 + 0.65 * outBack(p)) + ") rotate(" + (1 - p) * -6 + "deg)"; });
  $("hook").style.opacity = 1 - out; $("hook").style.transform = "translateY(" + -out * 240 + "px)";
  const hs = prog(t, C.hsubT, 0.35);
  $("hsub").style.opacity = outCubic(hs) * (1 - out); $("hsub").style.transform = "translateY(" + (1 - outCubic(hs)) * 40 + "px)";
  // ficha del plan
  const cp = prog(t, C.tCard, 0.6), ce = outCubic(cp);
  $("card").style.top = Math.max(300, Math.round((1920 - $("card").offsetHeight) / 2 - 60)) + "px";
  $("card").style.opacity = cp > 0 ? 1 : 0;
  $("card").style.transform = "translateY(" + (1 - ce) * 1500 + "px) rotate(" + (1 - ce) * -5 + "deg)";
  const tt = prog(t, C.tCard + 0.35, 0.4);
  $("title").style.opacity = tt; $("title").style.transform = "translateY(" + (1 - outCubic(tt)) * 30 + "px)";
  const sp = prog(t, C.tCard + 0.6, 0.4);
  $("stk").style.opacity = clamp(sp * 3); $("stk").style.transform = "scale(" + (0.2 + 0.8 * outBack(sp)) + ") rotate(" + (6 + (1 - sp) * 30) + "deg)";
  rows.forEach((r, i) => { const p = prog(t, C.rows[i].t, 0.38);
    r.style.opacity = clamp(p * 2); r.style.transform = "translateX(" + (1 - outCubic(p)) * -70 + "px)"; });
  const fp = prog(t, C.rows[C.rows.length - 1].t + 0.5, 0.4);
  $("foot").style.opacity = outCubic(fp);
  // cierre: la web
  const ep = outCubic(prog(t, C.tEnd, 0.5));
  $("end").style.clipPath = "circle(" + ep * 160 + "% at 50% 100%)";
  [["logo", 0.35], ["l1", 0.5], ["l2", 0.65], ["l3", 1.15]].forEach(([id, d]) => { const p = prog(t, C.tEnd + d, 0.4);
    $(id).style.opacity = clamp(p * 3); $(id).style.transform = "scale(" + (0.4 + 0.6 * outBack(p)) + ")"; });
}
setT(0);
</script></body></html>"""
