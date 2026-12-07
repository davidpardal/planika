"""Marca de Planika en todas las páginas: el logotipo (el calendario con los tres puntos y el nombre) enlazado a la
portada, el mismo dibujo que en site/index.html. Un solo sitio para el dibujo, así ninguna página se queda sin él ni
con uno distinto (tests/test_marca.py lo comprueba en todas las plantillas y páginas fijas)."""

LOGO = '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><rect x="5.5" y="9.5" width="53" height="48" rx="11" fill="#fff" stroke="#1a1033" stroke-width="3"/><path d="M5.5 26V20.5a11 11 0 0 1 11-11h31a11 11 0 0 1 11 11V26z" fill="#ff3d81" stroke="#1a1033" stroke-width="3"/><circle cx="20" cy="41" r="5" fill="#ffd23f" stroke="#1a1033" stroke-width="2.5"/><circle cx="32" cy="41" r="5" fill="#4fd6c8" stroke="#1a1033" stroke-width="2.5"/><circle cx="44" cy="41" r="5" fill="#a78bfa" stroke="#1a1033" stroke-width="2.5"/><rect x="16" y="2" width="6" height="13" rx="3" fill="#1a1033"/><rect x="42" y="2" width="6" height="13" rx="3" fill="#1a1033"/></svg>'


def brand(home):
    """Cabecera de las páginas: icono y «Planika», enlazados a la portada (home: ruta a la portada)."""
    return ('<div class="brand"><a class="brandlink" href="%s">%s<span class="brandname" translate="no">Planika</span></a></div>'
            % (home, LOGO))


def evbrand(home):
    """Cabecera compacta de las fichas de cada plan."""
    return '<a class="evbrand" href="%s">%s<span translate="no">Planika</span></a>' % (home, LOGO)
