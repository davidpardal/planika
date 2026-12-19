"""Fila «⭐ Destacados» de la portada en Chromium: salen TODOS los destacados que encajan con los filtros (no solo 3),
en orden aleatorio por carga y deslizando de lado. La lista general no repite los destacados.
Sin destacados o en calendario y mapa, la fila no aparece.

Uso: pip install playwright && python3 tests/js/e2e_destacados.py [carpeta para capturas]
"""
import os
import shutil
import sys
import tempfile
import threading
from datetime import date, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urljoin, urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agenda_fixture import ROOT, seed_script  # noqa: E402
from e2e_cuentas import free_port  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

sys.path.insert(0, ROOT)
from planes import static, util  # noqa: E402
from planes.classify import CATEGORIES  # noqa: E402

fails, errors = [], []


def check(ok, label):
    print(("✓ " if ok else "✗ ") + label)
    if not ok:
        fails.append(label)


def build_site(tmp):
    """30 planes normales y 9 destacados (como los 9 aprobados en el panel), en varias provincias."""
    skip = {"p", "e", "c", "t", "feeds", "boletin", "capturas", "ig", "data"}
    shutil.copytree(os.path.join(ROOT, "site"), tmp, ignore=lambda d, names: [n for n in names if d == os.path.join(ROOT, "site") and n in skip])
    t = date.today()
    day = lambda n: (t + timedelta(days=n)).isoformat()  # noqa: E731
    evs = []
    for i in range(30):
        evs.append(util.event("Agenda de prueba", "n%d" % i, "Plan normal %02d" % i, day(i % 10), time="18:00",
                              province_code=["01", "37", "28"][i % 3], city="Ciudad %d" % (i % 3), category="musica",
                              url="https://example.org/n%d" % i))
    feat = [("Orgasmos 2, la comedia en Logroño", 7, "26"), ("Encuentro literario en Salamanca", 16, "37"),
            ("Encuentro en Vive Radio Salamanca", 19, "37"), ("Torneo Kill Team", 22, "49"),
            ("Los Fantasmas de la Comedia", 23, "45"), ("Formación intensiva", 42, "29"),
            ("El Viaje Chamánico", 43, "15"), ("Presentación «La mujer del número 17»", 46, "37"),
            ("Presentación «La niña que aprendió a no necesitar»", 49, "37")]
    for i, (title, d, prov) in enumerate(feat):
        e = util.event("Organizadores", "org-f%d" % i, title, day(d), time="19:00", province_code=prov, city="Ciudad",
                       category="escena", url="https://example.org/f%d" % i)
        e["featured"] = True
        evs.append(e)
    payload = {"updated_at": util.stamp(), "from": t.isoformat(), "to": day(60), "days": 60,
               "categories": [{"key": k, "name": n, "icon": ic} for k, n, ic in CATEGORIES],
               "provinces": [{"code": c, "name": n, "ccaa": a} for c, n, a in util.PROVINCIAS], "sources": [],
               "events": static.default_order(evs)}
    static.write_data(os.path.join(tmp, "data"), payload)
    return [f[0] for f in feat]


def main():
    shots = sys.argv[1] if len(sys.argv) > 1 else ""
    if shots:
        os.makedirs(shots, exist_ok=True)
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, "site")
    feat = build_site(site)
    port = free_port()

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", port), partial(Quiet, directory=site))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d/" % port
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def page(width, height, mobile, url="", random_value=0.1):
                ctx = b.new_context(viewport={"width": width, "height": height}, is_mobile=mobile, has_touch=mobile, locale="es-ES",
                                    device_scale_factor=2 if mobile else 1)
                ctx.add_init_script(seed_script({}))
                ctx.add_init_script("""(() => {
                    let seed = Math.round(%s * 10000);
                    Math.random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
                })()""" % random_value)
                ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(base + url)
                pg.wait_for_selector("#list .card[data-id], #featTrack .card[data-id]", timeout=10000)
                pg.wait_for_timeout(300)
                return pg

            titles = lambda pg, sel: pg.eval_on_selector_all(sel, "els => els.map(e => e.textContent.trim())")  # noqa: E731

            # ---- Móvil: todos los destacados en orden aleatorio
            pg = page(390, 844, True)
            check(pg.is_visible("#featured"), "la fila «Destacados» sale en la portada")
            row = titles(pg, "#featTrack .card h3")
            check(sorted(row) == sorted(feat), "salen los 9 destacados en el carrusel (%d)" % len(row))
            check(row != feat, "el carrusel no sigue el orden de fechas")
            check(pg.inner_text("#featN") == "9 planes", "contador de la fila: 9 planes")
            check(all("DESTACADO" in t.upper() for t in titles(pg, "#featTrack .card .badge.featured")) and
                  pg.locator("#featTrack .card .badge.featured").count() == 9, "cada tarjeta lleva la etiqueta ⭐ Destacado")
            listed = titles(pg, "#list .card h3")
            check(listed and set(row).isdisjoint(listed), "la lista muestra planes sin repetir los del carrusel")
            check(pg.locator("#list .card .badge.featured").count() == 0, "sin destacados duplicados en la lista")
            over = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
            check(over <= 0, "móvil: la página no se sale de la pantalla (%d px)" % over)
            track = pg.evaluate("(() => { const t = document.getElementById('featTrack'); return [t.scrollWidth, t.clientWidth]; })()")
            check(track[0] > track[1], "la fila se desliza de lado (%d > %d)" % tuple(track))
            if shots:
                pg.evaluate("window.scrollTo(0, document.getElementById('count').getBoundingClientRect().top + scrollY - 70)")
                pg.wait_for_timeout(300)
                pg.screenshot(path=os.path.join(shots, "destacados-movil.png"))
            pg.click("#featAll")
            check(pg.get_attribute("#featAll", "aria-expanded") == "true" and pg.is_hidden("#featNav")
                  and pg.evaluate("getComputedStyle(document.getElementById('featTrack')).display === 'grid'")
                  and titles(pg, "#featTrack .card h3") == row, "ver todos: cuadrícula sin cambiar de orden")
            check(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), "cuadrícula sin desbordamiento")
            pg.click("#featAll")
            check(pg.get_attribute("#featAll", "aria-expanded") == "false", "volver al carrusel")
            # Deslizar con el dedo (scroll horizontal) llega al último
            pg.evaluate("document.getElementById('featTrack').scrollTo({ left: 99999 })")
            pg.wait_for_timeout(300)
            last = pg.evaluate("""(() => { const t = document.getElementById('featTrack'), r = t.getBoundingClientRect();
                const c = [...t.querySelectorAll('.card')].pop().getBoundingClientRect(); return c.right <= r.right + 2 && c.left >= r.left - 2; })()""")
            check(last, "deslizando se llega al último destacado")
            # Al pulsar el título va a su ficha, como en la lista
            href = pg.get_attribute("#featTrack .card h3 a", "href")
            check(href.startswith("e/") and href.endswith(".html"), "el título lleva a la ficha (%s)" % href)
            for section in ("#featured", "#list"):
                card = pg.locator(section + " .card").first
                share = card.get_by_role("link", name="Compartir por WhatsApp")
                icon = share.evaluate("el => getComputedStyle(el, '::before').backgroundImage")
                check("whatsapp-glyph.svg" in icon, "%s: el botón muestra el icono de WhatsApp" % section)
                dest = urlsplit(share.get_attribute("href") or "")
                text = parse_qs(dest.query).get("text", [""])[0]
                title = card.locator("h3").inner_text()
                link = urljoin(pg.url, card.locator("h3 a").get_attribute("href"))
                check(dest.scheme == "https" and dest.netloc == "wa.me" and text.startswith(title + " · ")
                      and text.endswith("\n" + link), "%s: WhatsApp comparte el título y el enlace directo" % section)

            # ---- Filtros: solo los destacados que encajan (Salamanca → 4)
            pg2 = page(390, 844, True, "?prov=37")
            row2 = titles(pg2, "#featTrack .card h3")
            check(len(row2) == 4 and all(t in feat for t in row2), "con la provincia de Salamanca: sus 4 destacados (%d)" % len(row2))
            pg3 = page(390, 844, True, "?prov=01")
            check(pg3.is_hidden("#featured"), "sin destacados en el filtro: no hay fila")

            only = page(390, 844, True, "?prov=49")
            check(titles(only, "#featTrack .card h3") == ["Torneo Kill Team"] and
                  only.locator("#list .card, #list .empty").count() == 0 and only.is_hidden("#more"),
                  "solo destacados: sin tarjetas duplicadas ni aviso de lista vacía")
            searched = page(390, 844, True, "?q=Torneo")
            check(searched.is_hidden("#featured") and titles(searched, "#list .card h3") == ["Torneo Kill Team"]
                  and searched.locator("#list .badge.featured").count() == 1, "búsqueda: destacado una vez y con etiqueta")

            # ---- Ordenador: botones para pasar
            d = page(1280, 900, False, random_value=0.9)
            desktop_order = titles(d, "#featTrack .card h3")
            check(sorted(desktop_order) == sorted(row) and desktop_order != row, "otra carga puede dar otro orden")
            check(d.is_visible("#featNav"), "ordenador: botones ‹ › visibles")
            check(d.is_disabled("#featPrev") and d.is_enabled("#featNext"), "al principio: ‹ desactivado, › activo")
            x0 = d.evaluate("document.getElementById('featTrack').scrollLeft")
            d.click("#featNext")
            d.wait_for_timeout(700)
            x1 = d.evaluate("document.getElementById('featTrack').scrollLeft")
            check(x1 > x0 and d.is_enabled("#featPrev"), "› pasa a los siguientes y activa ‹ (%d → %d)" % (x0, x1))
            d.click("#featPrev")
            d.wait_for_timeout(700)
            check(d.evaluate("document.getElementById('featTrack').scrollLeft") < x1, "‹ vuelve atrás")
            if shots:
                d.evaluate("window.scrollTo(0, document.getElementById('count').getBoundingClientRect().top + scrollY - 70)")
                d.wait_for_timeout(300)
                d.screenshot(path=os.path.join(shots, "destacados-ordenador.png"))
            # Calendario y mapa: sin fila
            d.click('#view [data-view="cal"]')
            d.wait_for_timeout(300)
            check(d.is_hidden("#featured"), "en el calendario no sale la fila")
            d.click('#view [data-view="list"]')
            d.wait_for_timeout(300)
            check(d.is_visible("#featured"), "al volver a la lista, vuelve la fila")
            check(titles(d, "#featTrack .card h3") == desktop_order, "la mezcla se mantiene dentro de la misma visita")

            # ---- Otro idioma: título traducido
            en = page(390, 844, True, "?lang=en")
            check("Featured" in en.inner_text("#featTitle"), "en inglés: «Featured» (%s)" % en.inner_text("#featTitle"))
            check(en.inner_text("#featAll").lower() == "view all featured events", "botón traducido")
            check(only.is_hidden("#featAll"), "sin botón con un solo destacado")
            # El tráfico externo está bloqueado. Capturamos el lote antes de enviarlo.
            ctx = b.new_context(locale="es-ES")
            ctx.route("**/*", lambda r, *_: r.abort() if "127.0.0.1" not in r.request.url else r.continue_())
            ctx.add_init_script(seed_script({}, """
                localStorage.setItem('planika_analytics_consent','accepted');
                window.batches = [];
                const send = window.fetch;
                window.fetch = function(url, opts) {
                    if (String(url).includes('record_planika_metrics')) {
                        window.batches.push(...JSON.parse(opts.body).p_batch);
                        return Promise.resolve(new Response(''));
                    }
                    return send.apply(window, arguments);
                };
            """))
            metrics = ctx.new_page()
            metrics.goto(base)
            metrics.locator("#featTrack .card").first.scroll_into_view_if_needed()
            metrics.wait_for_function("window.batches.some(x => x.kind === 'feat_visible')", timeout=10000)
            metrics.evaluate("""() => {
                const a = document.querySelector('#featTrack h3 a');
                a.addEventListener('click', e => e.preventDefault());
                a.click(); a.click();
            }""")
            kinds = metrics.evaluate("window.batches.map(x => x.kind)")
            check(kinds.count("feat_open") == 1 and "visible" in kinds and "detail" not in kinds,
                  "clic único del carrusel, sin simular una visita a la ficha")
            b.close()
    finally:
        httpd.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    check(not errors, "sin errores de JavaScript (%s)" % errors[:3])
    if fails:
        print("\nFALLOS:", len(fails))
        sys.exit(1)
    print("\nTodo OK")


if __name__ == "__main__":
    main()
