# SEO técnico de Planika

Cómo se generan las páginas para buscadores y por qué. El código está en `planes/publish.py` (hubs),
`planes/static.py` (fichas), `planes/seo.py` (indexabilidad, sitemaps y robots.txt) y `tools/seo_check.py`
(comprobación del sitio generado, que también corre en el workflow sin bloquear la publicación).

## Arquitectura

| Página | URL | Intención |
|---|---|---|
| Portada (app) | `/` | planes en España |
| Hoy, fin de semana, gratis | `/planes-hoy.html`, `/planes-este-fin-de-semana.html`, `/planes-gratis.html` | qué hacer hoy / este finde / gratis |
| Festivales | `/festivales.html` (solo con 20 o más) | festivales en España |
| Puente de diciembre | `/puente-diciembre.html` (indexable del 1 de octubre al último día del puente, con 20 o más planes) | planes para el puente de diciembre |
| Tipo de plan | `/t/<tipo>.html` | conciertos, teatro, exposiciones, planes con niños… en España |
| Provincia | `/p/<provincia>.html` + `/p/<provincia>-pagina-N.html` | qué hacer en X (listado completo, 150 por página) |
| Provincia: finde, gratis | `/p/<provincia>-fin-de-semana.html`, `-gratis.html` (3 o más planes) | planes este finde / gratis en X |
| Provincia × tipo | `/p/<provincia>-<tipo>.html` (5 o más planes) | conciertos en X, teatro en X… |
| Ciudad | `/c/<ciudad>.html` (40 o más planes con fecha y sin provincia del mismo nombre) | qué hacer en Bilbao, Donostia, Vitoria, Getxo, Mérida… |
| Ciudad: finde, gratis | `/c/<ciudad>-fin-de-semana.html`, `-gratis.html` (3 o más planes) | qué hacer este finde en Bilbao / planes gratis en Vitoria |
| Ciudad × tipo | `/c/<ciudad>-<tipo>.html` (5 o más planes; sin «otros») | conciertos en Bilbao, teatro en Vitoria… |
| Ficha | `/e/<titulo>-<id>.html` | el plan concreto |

Cada hub tiene título, H1 y descripción propios, un texto de introducción calculado con los datos de la página
(cuántos planes, de qué tipo, en qué localidades y lugares, cuántos gratis), migas de pan visibles y en
JSON-LD (`BreadcrumbList`) y un `ItemList` con los primeros planes. Todas las fichas quedan a 3 clics de la portada.

La gente busca por ciudad («qué hacer en Bilbao este fin de semana»), no por provincia: por eso cada ciudad con
página propia tiene sus subpáginas de intención, enlazadas desde su ciudad, desde la misma página de la provincia
(finde, gratis, tipo), desde el tipo de plan en España y desde las páginas nacionales de finde y gratis.
Las páginas principales de provincia y ciudad llevan el mes en el título («Qué hacer en Bilbao: planes y eventos
(noviembre 2026)»).

## Títulos de las fichas

El nombre, la localidad y la fecha tienen prioridad. Se añade « | Planika» si el título completo cabe en 70 caracteres. Si dos planes coinciden tras abreviar, se prueba con el nombre entero y después con la sala. Si dos exposiciones en una sala ya han empezado y terminan el mismo día, se muestra también la fecha de inicio para distinguirlas.

Las URL con parámetros (`/?e=`, `/?prov=`…) son la app con filtros; tienen canonical a `/` y `robots.txt`
no las deja rastrear (`Disallow: /?`), como recomienda Google para la navegación facetada.

## Fichas indexables

Todas las fichas se publican, pero solo se indexan las que tienen información suficiente
(`seo.quality_score` ≥ 2): descripción (≥ 40 caracteres suma 1; ≥ 120, 2), lugar o dirección, hora, imagen y
precio o entradas. Las demás llevan `noindex,follow` y no van al sitemap: siguen siendo útiles para quien
llega desde la app, y Google dedica el rastreo a las páginas con contenido. Cuando la fuente completa los datos,
la ficha pasa a indexable sola.

Si una misma fuente envía varias fichas de un plan con idéntico título visible, texto descriptivo de al menos 100 caracteres, categoría, localidad, sala y fechas, solo se indexa la más completa. Se mantienen los enlaces y fichas de las demás. No se agrupan si hay horas, precios o direcciones contradictorios, ni se aplica este criterio a destacados, envíos de organizadores, visitas permanentes o planes con varias sesiones.

## Eventos pasados

La ficha existe mientras el plan está en la agenda (por fecha o en curso). Cuando sale de la agenda, su URL
**se mantiene 60 días** con `noindex,follow`, fuera del sitemap y sin datos estructurados de evento
(`static.write_gone_pages`). Excepción selectiva: una cita de temporada de un solo día, previamente indexable,
con al menos 120 caracteres de descripción, ciudad, lugar/dirección y fuente original, puede conservar
`index,follow` mientras haya una landing indexable que enlace su edición pasada. Máximo 12 históricos por landing;
no se aplica a cancelados, aplazados, fichas movidas, retiradas antes de la fecha o registros antiguos sin esos datos.
El archivo muestra la información de la edición pasada sin marcarla como un evento futuro y sin inventar próximas fechas.
El resto conserva la política habitual:

- **Ya pasó** (su fecha de fin es anterior a hoy): aviso, cuándo y dónde fue, y hasta 6 planes parecidos
  próximos (misma ciudad y tipo; si no, misma provincia y tipo; si no, misma provincia), más enlaces a su ciudad,
  provincia y tipo de plan.
- **Ya no está en la agenda** (aún no había terminado): puede que se haya cancelado, cambiado de fecha o que la
  fuente lo haya retirado; se pide comprobarlo en la web del organizador.
- **Ha cambiado de dirección** (el mismo plan sigue en la agenda con otro id, o con el mismo nombre, día y
  provincia): `meta refresh` inmediato y `canonical` a la ficha nueva. Algunas fuentes (Ajuntament de Barcelona,
  Axenda de Cultura de Galicia) cambian el id de parte de sus planes de un día a otro.

Pasados los 60 días, la URL deja de existir y GitHub Pages responde **404**, que es la señal correcta; la página
404 propone buscar planes parecidos con las palabras del nombre. No se redirige a hubs: una redirección masiva a
una página distinta Google la trata como soft 404.

El estado (fichas publicadas y fecha en que cada una salió de la agenda) se guarda entre ejecuciones en
`data/fichas_publicadas.json`, una ficha por línea para que el diff diario sea pequeño.

## Puente de diciembre

`/puente-diciembre.html` reúne los planes del puente de la Constitución y la Inmaculada. Las fechas se calculan
cada año (`publish.puente_diciembre`): del 6 al 8 de diciembre, alargado hasta el fin de semana pegado (2026:
sábado 5 – martes 8). Lleva resumen con datos, planes por día, planes gratis, Navidad en el puente (primero
mercados, belenes, luces y cabalgatas) y una sección por provincia con 5 o más planes. Del 1 de octubre al
último día del puente es indexable y se enlaza desde todos los hubs; el resto del año la URL sigue existiendo,
con `noindex`, un aviso y enlaces a la agenda, para no perder lo ganado de un año a otro.

## Cabalgatas de Reyes

Si una misma fuente publica cabalgatas de la misma localidad, fecha y hora con la misma salida específica
(calle, avenida, plaza…), solo la ficha más completa se incluye en el horario y en el sitemap. Se conserva
la URL de la otra ficha; nunca se agrupan distintos barrios por el mero horario o ciudad. Se muestra la hora
indicada explícitamente como salida/inicio en la descripción solo si es inequívoca y no hay otros horarios.
En caso de duda se mantiene «sin hora publicada». El índice por ciudad enlaza a cada bloque sin JavaScript.

## Sitemaps

`/sitemap.xml` es un índice segmentado: `sitemap-paginas.xml`, `sitemap-provincias.xml`,
`sitemap-ciudades.xml`, `sitemap-categorias.xml`, `sitemap-temporada.xml`, `sitemap-experiencias.xml` y
`sitemap-fichas.xml` (cada uno se trocea a partir de 45.000 URL). Ninguna URL con `noindex` entra en el sitemap.
El `lastmod` de cada URL solo cambia cuando cambia su contenido: se guarda una huella por URL en
`data/sitemap_state.json`. En las fichas la huella es de los datos del propio plan (no de la lista
"Más planes", que rota cada día).

## Umbrales de indexación e histéresis (24/12/2026)

Las rutas se mantienen (`/c/`, `/p/`, `/t/`, `/e/`): GitHub Pages no hace 301 reales y migrar a `/{ciudad}/`
perdería indexación. Umbrales en `planes/seo.py` (`THRESHOLDS`, entrar/salir): ciudad 15/6, ciudad o provincia
+ categoría 10/5, ciudad hoy/fin de semana 8/3 en grandes polos (≥150 planes) y 5/3 en medias, provincia
fin de semana 8/3, gratis 5/3, experiencias por ciudad 8/4, temporada 10/5. Bajo el umbral la landing se
genera igual con `noindex,follow` y canonical autorreferencial (nunca a la portada), fuera del sitemap y
enlazada solo desde su página padre. Histéresis: una landing indexada solo pasa a `noindex` tras 14 días
seguidos bajo el umbral de salida; el estado vive en `data/seo_index_state.json`. Ciudad-hoy es
`/c/{ciudad}-hoy.html` y experiencias permanentes por ciudad `/c/{ciudad}-experiencias.html` (se generan
desde 3 y 4 planes respectivamente). Los filtros de la app viven en parámetros sobre `/` (canonical a la
portada) y `robots.txt` los bloquea por nombre real (`q`, `prov`, `city`, `from`, `to`, `dias`, `pmax`,
`view`, `near`, `lang`…); no existen `lat/lng/radio/desde/hasta`. La zona privada lleva `noindex` y no se
bloquea en robots, para que Google pueda leerlo. Multiidioma SEO (URLs + hreflang) queda como fase 2 sin
decidir: hoy los 5 idiomas son solo interfaz JS y los buscadores ven español.

## Datos estructurados

- Fichas: `Event` (o su subtipo: `MusicEvent`, `TheaterEvent`…), con `Offer` solo si hay precio o entradas
  reales y sin `availability` (las fuentes no lo dan). Ticketmaster aporta el promotor y los artistas musicales
  cuando vienen expresamente en la API; se muestran también en la ficha. No se infiere su identidad a partir del título.
  Si la fuente marca el evento como online, `location`
  es `VirtualLocation` con la URL real de entradas/oficial y `OnlineEventAttendanceMode`. Visitas
  permanentes: `TouristAttraction`, nunca `Event`.
- Hubs: `ItemList` + `BreadcrumbList`. Portada: `WebSite` + `Organization`.

## Avisos a buscadores

- **Google**: el sitemap (`/sitemap.xml`) se da de alta en Search Console con el dominio verificado (registro TXT
  en el DNS). Google no usa IndexNow ni el antiguo «ping» de sitemaps.
- **Bing, Copilot, ChatGPT Search, Yandex…**: `tools/indexnow.py` envía por IndexNow las URL cuyo `lastmod` es de
  hoy o de ayer, en un paso del workflow que corre después de publicar (`indexnow`, nunca bloquea). La clave es
  `site/<clave>.txt`: es pública a propósito (sirve para comprobar que el aviso viene del dominio).

## Comprobación local

Tras generar el sitio completo, ejecuta `python3 tools/seo_check.py site`. En una copia recién clonada faltan las fichas de `site/e/`, que se crean al generar el sitio. La auditoría comprueba también que el sitemap tenga URLs, que las fechas de modificación existan en el calendario y que cada página incluida tenga título. Acepta fechas o fechas con hora y zona horaria.

Los recuentos de títulos y descripciones repetidos, descripciones ausentes, longitudes y campos de eventos en JSON-LD sirven para priorizar revisiones. Se calculan sobre páginas indexables del sitemap. Los intervalos de 30 a 70 caracteres para títulos y de 70 a 160 para descripciones son orientativos. Un campo ausente (por ejemplo, el artista o la oferta) no implica que deba añadirse sin confirmación de la fuente.
