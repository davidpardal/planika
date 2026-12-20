"""Dibuja los carruseles de Instagram (planes/instagram.py) y los deja en site/ig/ para guardarlos desde el móvil: una
carpeta por carrusel con las diapositivas en JPEG (1080×1350) y site/ig/index.html con el texto del post. Con --reels,
añade los reels de esa carpeta (la rama «reels» del repositorio: reels.json + vídeos MP4 y su portada en JPEG).

    python3 tools/instagram.py site [--reels /tmp/reels]
    python3 tools/instagram.py --reels /tmp/reels --confirm-published x.mp4 https://www.instagram.com/reel/ABC123/

reels.json: {"reels": [{"file": "x.mp4", "poster": "x.jpg", "title": "…", "caption": "…", "kind": "viral|explicacion|destacado",
"made": "AAAA-MM-DD", "until": "AAAA-MM-DD" (opcional: a partir del día siguiente ya no sale)}]}

Tras cotejar el vídeo con la publicación de @planikaapp, --confirm-published guarda su enlace y fecha de
verificación en el registro. El historial y los archivos de origen se conservan. El reel sale de la cola en el
siguiente despliegue que incluya el reels.json actualizado.

Necesita Playwright con Chromium. En el workflow diario corre después de guardar los datos y no bloquea la
publicación si falla. site/ig/ no va a git (.gitignore): se publica con la web y se rehace cada día.
"""
import argparse
import json
import os
import re
import shutil
import sys
import tempfile
from datetime import date
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from planes import instagram  # noqa: E402
from planes.util import iso, now_madrid, today  # noqa: E402


def load_events():
    with open(os.path.join(ROOT, "data", "events.json"), encoding="utf-8") as fh:
        data = json.load(fh)
    return data["events"] if isinstance(data, dict) else data


def reel_shortcode(url):
    if not isinstance(url, str):
        return None
    try:
        link = urlsplit(url)
    except ValueError:
        return None
    if link.scheme != "https" or link.netloc not in {"www.instagram.com", "instagram.com"}:
        return None
    match = re.fullmatch(r"/(?:reel|reels|p)/([A-Za-z0-9_-]+)/?", link.path)
    return match[1] if match else None


def confirmed_shortcode(reel):
    publication = reel.get("instagram_publication")
    if not isinstance(publication, dict):
        return None
    try:
        date.fromisoformat(publication.get("verified_on"))
    except (TypeError, ValueError):
        return None
    return reel_shortcode(publication.get("permalink"))


def confirm_published(src, filename, permalink):
    """Registra el enlace de una publicación que el operador ya verificó."""
    code = reel_shortcode(permalink)
    if not code:
        raise ValueError("Se necesita el enlace directo a la publicación de Instagram.")
    index = os.path.join(src, "reels.json")
    with open(index, encoding="utf-8") as fh:
        data = json.load(fh)
    items = data["reels"]
    matches = [reel for reel in items if reel.get("file") == filename]
    if len(matches) != 1:
        raise ValueError("El archivo debe identificar exactamente un vídeo de reels.json.")
    reel = matches[0]
    if any(other is not reel and confirmed_shortcode(other) == code for other in items):
        raise ValueError("La publicación ya está asociada a otro vídeo.")
    existing = confirmed_shortcode(reel)
    if existing == code:
        return
    if existing:
        raise ValueError("El vídeo ya tiene otra publicación confirmada.")
    reel["instagram_publication"] = {
        "permalink": urlsplit(permalink)._replace(query="", fragment="").geturl(),
        "verified_on": iso(today()),
    }
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=src, delete=False) as fh:
            temporary = fh.name
            json.dump(data, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        os.replace(temporary, index)
    finally:
        if temporary and os.path.exists(temporary):
            os.unlink(temporary)


def load_reels(src, out, now=None):
    """Copia a out/reels/ los reels vigentes de src y devuelve sus datos (rutas relativas a site/ig/), los más nuevos primero."""
    now = now or iso(today())
    try:
        with open(os.path.join(src, "reels.json"), encoding="utf-8") as fh:
            items = json.load(fh).get("reels") or []
    except (OSError, ValueError):
        return []
    os.makedirs(os.path.join(out, "reels"), exist_ok=True)
    keep = []
    for r in sorted(items, key=lambda r: r.get("made") or "", reverse=True):
        if confirmed_shortcode(r):
            continue
        f = os.path.basename(str(r.get("file") or ""))
        if not f.endswith(".mp4") or not os.path.exists(os.path.join(src, f)) or (r.get("until") and r["until"] < now):
            continue
        shutil.copy(os.path.join(src, f), os.path.join(out, "reels", f))
        poster = os.path.basename(str(r.get("poster") or ""))
        if poster and os.path.exists(os.path.join(src, poster)):
            shutil.copy(os.path.join(src, poster), os.path.join(out, "reels", poster))
        else:
            poster = ""
        keep.append(dict(r, file="reels/" + f, poster=("reels/" + poster) if poster else ""))
    return keep


def main(site_dir, reels_dir=""):
    from playwright.sync_api import sync_playwright
    eds = instagram.editions(load_events(), today())
    out = os.path.join(site_dir, "ig")
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    files = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1080, "height": 1350}, device_scale_factor=1)
        for ed in eds:
            d = os.path.join(out, ed["slug"])
            os.makedirs(d, exist_ok=True)
            files[ed["slug"]] = []
            for k, doc in enumerate(instagram.slides(ed), 1):
                page.set_content(doc, wait_until="load")
                page.evaluate("document.fonts.ready")
                fn = "%s/%s-%d.jpg" % (ed["slug"], ed["slug"], k)
                page.screenshot(path=os.path.join(out, fn), type="jpeg", quality=90)
                files[ed["slug"]].append(fn)
            print("Instagram: %s, %d diapositivas" % (ed["city"], len(files[ed["slug"]])))
        browser.close()
    reels = load_reels(reels_dir, out) if reels_dir else []
    upd = now_madrid().strftime("%d/%m/%Y a las %H:%M")
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(instagram.index_page(eds, files, upd, reels))
    print("Instagram: %d carruseles y %d reels en %s" % (len(eds), len(reels), out))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("site", nargs="?", default=os.path.join(ROOT, "site"))
    ap.add_argument("--reels", default="", help="carpeta con reels.json y los vídeos (la rama «reels»)")
    ap.add_argument("--confirm-published", nargs=2, metavar=("ARCHIVO", "ENLACE"),
                    help="registrar una publicación de @planikaapp ya verificada")
    args = ap.parse_args()
    if args.confirm_published:
        if not args.reels:
            ap.error("--confirm-published requiere --reels")
        try:
            confirm_published(args.reels, *args.confirm_published)
        except (OSError, ValueError) as exc:
            ap.error(str(exc))
    else:
        main(args.site, args.reels)
