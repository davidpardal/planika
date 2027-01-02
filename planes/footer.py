"""Pie común de las páginas interiores. Los enlaces propios de cada agenda se sirven en el HTML."""
from datetime import date
from html import escape

FEATURED = (
    ("planes-hoy.html", "Qué hacer hoy"),
    ("planes-este-fin-de-semana.html", "Planes este fin de semana"),
    ("planes-gratis.html", "Planes gratis"),
)
BLOG = (
    ("blog/que-hacer-en-madrid-este-fin-de-semana.html", "Madrid este finde"),
    ("blog/planes-gratis-con-ninos.html", "Planes gratis con niños"),
    ("blog/publicar-evento-gratis-organizadores.html", "Guía para organizadores"),
)


def link(path, label, count=None):
    """El número pertenece al mismo enlace y no ocupa otra celda en la cuadrícula."""
    badge = ' <small>(%s)</small>' % escape(str(count)) if count is not None else ""
    return '<a href="%s">%s%s</a>' % (escape(path), escape(label), badge)


def _group(icon, label, links, more=""):
    return ('<details><summary><span aria-hidden="true">%s</span> %s</summary>'
            '<div class="foot-links">%s%s</div></details>' % (icon, label, "".join(links), more))


def render(up="", *, featured=None, provinces=(), cities=(), types=(), local=False, newsletter=False):
    """Conservar el contexto y evitar incrustar todos los municipios en cada ficha.

    En una ficha o una página sin directorio, el enlace lleva al apartado correspondiente
    de la portada. Con JS se completa la lista al abrirla, sin abandonar la página.
    """
    home = up or "./"
    year = date.today().year
    years = "2026–%d" % year if year > 2026 else "2026"

    def directory(icon, title, links, target, label):
        more = ""
        if local or not links:
            more = '<a data-directory="%s" href="%s#%s">%s</a>' % (target, home, target, label)
        return _group(icon, title, links, more)

    if featured is None:
        featured = [link(up + path, name) for path, name in FEATURED]
    groups = (
        _group("⭐", "Planes destacados", featured),
        directory("📍", "Explorar por provincia", provinces, "seoLinks", "Todas las provincias"),
        directory("🏙️", "Explorar por ciudad", cities, "agendaCiudades", "Todas las ciudades"),
        directory("🎭", "Tipos de planes", types, "tiposPlan", "Todos los tipos de plan"),
        _group("📝", "Blog de Planika", [link(up + path, name) for path, name in BLOG]),
    )
    rss = link(up + "feeds/boletin.xml", "RSS del boletín") if newsletter else link(up + "feeds/todos.xml", "RSS")
    return f"""<footer class="wrap foot home-foot" data-i18n aria-label="Otras páginas">
<div class="foot-grid">
<div class="foot-groups">{"".join(groups)}</div>
<div class="foot-info">
<a class="btn foot-publish" href="{up}promociona-tu-evento.html#publicar"><span aria-hidden="true">📣</span> Publica tu evento <span aria-hidden="true">→</span></a>
<div class="foot-meta">
<a href="https://www.instagram.com/planikaapp/" target="_blank" rel="noopener">Instagram</a>
{rss}<a href="{up}fuentes.html">Fuentes de datos</a><a href="https://github.com/davidpardal/planika">Código</a>
</div>
<div class="foot-meta foot-legal">
<a href="{up}privacidad.html">Privacidad</a><a href="{up}privacidad.html#cookies" data-privacy-settings>Configurar cookies</a><a href="{up}aviso-legal.html">Aviso legal</a>
</div>
<p>Comprueba siempre fechas, horarios y precios en la fuente original.</p>
</div></div>
<p data-planika-copyright>© <span id="footYears">{years}</span> <a href="{home}">Planika</a></p>
</footer>"""
