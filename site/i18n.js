/* Planika: idiomas de la interfaz (español, euskera, catalán, gallego e inglés).
   Se traduce lo que es de Planika (menús, filtros, botones, avisos y fechas); los planes se ven en su idioma original.
   El idioma sale de ?lang=, de la elección guardada o del navegador. Los buscadores ven siempre el español:
   la web es una sola URL por página y su contenido indexado no cambia. */
(function () {
  'use strict';
  var LANGS = [['es', 'Español'], ['eu', 'Euskara'], ['ca', 'Català'], ['gl', 'Galego'], ['en', 'English']];
  var IDX = { eu: 0, ca: 1, gl: 2, en: 3 };
  var LOCALES = { es: 'es-ES', eu: 'eu-ES', ca: 'ca-ES', gl: 'gl-ES', en: 'en-GB' };
  var BOT = /bot\b|bot\/|crawl|spider|slurp|lighthouse|inspectiontool|mediapartners|facebookexternalhit|embedly|headless/i;

  function pick() {
    var q = '';
    try { q = new URLSearchParams(location.search).get('lang') || ''; } catch (e) { /* */ }
    if (LOCALES[q]) { try { localStorage.setItem('planika_lang', q); } catch (e) { /* */ } return q; }
    try { var s = localStorage.getItem('planika_lang'); if (LOCALES[s]) return s; } catch (e) { /* */ }
    if (BOT.test(navigator.userAgent || '')) return 'es';
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'es'];
    for (var i = 0; i < list.length; i++) {
      var l = String(list[i]).toLowerCase().split('-')[0];
      if (l === 'va') return 'ca';  // valenciano
      if (LOCALES[l]) return l;
    }
    return 'es';
  }
  var L = pick();

  /*DICT*/
  var K = {
"Todas las provincias": [
"Probintzia guztiak",
"Totes les províncies",
"Todas as provincias",
"All provinces"
],
"Todas las ciudades": [
"Hiri guztiak",
"Totes les ciutats",
"Todas as cidades",
"All cities"
],
"Experiencias todo el año": [
"Esperientziak urte osoan",
"Experiències tot l’any",
"Experiencias todo o ano",
"Year-round experiences"
],
"Experiencias en toda España": [
"Esperientziak Espainia osoan",
"Experiències a tot Espanya",
"Experiencias en toda España",
"Experiences across Spain"
],
"Explorar por provincia": [
"Arakatu probintziaka",
"Explora per província",
"Explorar por provincia",
"Explore by province"
],
"Explorar por ciudad": [
"Arakatu hirika",
"Explora per ciutat",
"Explorar por cidade",
"Explore by city"
],
"Tipos de planes": [
"Plan motak",
"Tipus de plans",
"Tipos de plans",
"Types of activities"
],
"Blog de Planika": [
"Planikaren bloga",
"Blog de Planika",
"Blog de Planika",
"Planika blog"
],
"Madrid este finde": [
"Madril asteburu honetan",
"Madrid aquest cap de setmana",
"Madrid esta fin de semana",
"Madrid this weekend"
],
"Planes gratis con niños": [
"Doako planak haurrekin",
"Plans gratis amb nens",
"Plans de balde con nenos",
"Free activities with kids"
],
"Guía para organizadores": [
"Antolatzaileentzako gida",
"Guia per a organitzadors",
"Guía para organizadores",
"Guide for organisers"
],
"Abre el archivo en tu calendario.": [
"Ireki fitxategia zure egutegian.",
"Obre el fitxer al calendari.",
"Abre o ficheiro no teu calendario.",
"Open the file in your calendar."
],
"Añadir al calendario": [
"Gehitu egutegira",
"Afegeix al calendari",
"Engadir ao calendario",
"Add to calendar"
],
"Recordatorio": [
"Abisua",
"Recordatori",
"Lembrete",
"Reminder"
],
"Según mi calendario": [
"Nire egutegiaren arabera",
"Segons el meu calendari",
"Segundo o meu calendario",
"Calendar default"
],
"Ese día a las 9:00": [
"Egun horretan 09:00etan",
"Aquell dia a les 9:00",
"Ese día ás 9:00",
"That day at 9 am"
],
"El día anterior a las 9:00": [
"Bezperan 09:00etan",
"El dia abans a les 9:00",
"O día anterior ás 9:00",
"The day before at 9 am"
],
"1 hora antes": [
"Ordubete lehenago",
"1 hora abans",
"1 hora antes",
"1 hour before"
],
"30 minutos antes": [
"30 minutu lehenago",
"30 minuts abans",
"30 minutos antes",
"30 minutes before"
],
"2 horas antes": [
"2 ordu lehenago",
"2 hores abans",
"2 horas antes",
"2 hours before"
],
"1 día antes": [
"Egun bat lehenago",
"1 dia abans",
"1 día antes",
"1 day before"
],
"Sin aviso": [
"Abisurik gabe",
"Sense avís",
"Sen aviso",
"No reminder"
],
"Otros calendarios": [
"Beste egutegi batzuk",
"Altres calendaris",
"Outros calendarios",
"Other calendars"
],
"Añadir a Google Calendar": [
"Gehitu Google Calendar-era",
"Afegeix a Google Calendar",
"Engadir a Google Calendar",
"Add to Google Calendar"
],
"Añadir a Calendario de Apple": [
"Gehitu Apple egutegira",
"Afegeix al Calendari d’Apple",
"Engadir ao Calendario de Apple",
"Add to Apple Calendar"
],
"Descargar para mi calendario": [
"Deskargatu nire egutegirako",
"Descarrega per al meu calendari",
"Descargar para o meu calendario",
"Download for my calendar"
],
"Abre el archivo y confirma el aviso en tu calendario.": [
"Ireki fitxategia eta berretsi abisua egutegian.",
"Obre el fitxer i confirma l’avís al calendari.",
"Abre o ficheiro e confirma o aviso no calendario.",
"Open the file and confirm the reminder in your calendar."
],
"Los calendarios web usan sus propios avisos.": [
"Webeko egutegiek beren abisuak erabiltzen dituzte.",
"Els calendaris web fan servir els seus propis avisos.",
"Os calendarios web usan os seus propios avisos.",
"Web calendars use their own reminders."
],
"+{n} fechas": [
"+{n} data",
"+{n} dates",
"+{n} datas",
"+{n} dates"
],
"1 día": [
"Egun 1",
"1 dia",
"1 día",
"1 day"
],
"30 días": [
"30 egun",
"30 dies",
"30 días",
"30 days"
],
"7 días": [
"7 egun",
"7 dies",
"7 días",
"7 days"
],
"A mi calendario": [
"Nire egutegira",
"Al meu calendari",
"Ao meu calendario",
"To my calendar"
],
"Abrir en Planika": [
"Ireki Planikan",
"Obre a Planika",
"Abrir en Planika",
"Open in Planika"
],
"Activado": [
"Aktibatuta",
"Activat",
"Activado",
"On"
],
"Activar": [
"Aktibatu",
"Activa",
"Activar",
"Turn on"
],
"Actualizado": [
"Eguneratua",
"Actualitzat",
"Actualizado",
"Updated"
],
"Actualizado ayer a las {h}": [
"Eguneratua: atzo, {h}",
"Actualitzat ahir a les {h}",
"Actualizado onte ás {h}",
"Updated yesterday at {h}"
],
"Actualizado el {d} a las {h}": [
"Eguneratua: {d}, {h}",
"Actualitzat el {d} a les {h}",
"Actualizado o {d} ás {h}",
"Updated on {d} at {h}"
],
"Actualizado hoy a las {h}": [
"Eguneratua: gaur, {h}",
"Actualitzat avui a les {h}",
"Actualizado hoxe ás {h}",
"Updated today at {h}"
],
"Además, {x}.": [
"Gainera, {x}.",
"A més, {x}.",
"Ademais, {x}.",
"Also, {x}."
],
"Al lado: 1 o 2 min a pie": [
"Ondoan: oinez 1 edo 2 min",
"Al costat: 1 o 2 min a peu",
"Ao lado: 1 ou 2 min a pé",
"Next door: 1–2 min walk"
],
"Artista, obra, lugar, ciudad…": [
"Artista, lana, lekua, hiria…",
"Artista, obra, lloc, ciutat…",
"Artista, obra, lugar, cidade…",
"Artist, show, venue, town…"
],
"Aviso legal": [
"Lege-oharra",
"Avís legal",
"Aviso legal",
"Legal notice"
],
"Añade algo a tu plan primero": [
"Gehitu zerbait zure planera lehenik",
"Afegeix primer alguna cosa al teu pla",
"Engade primeiro algo ao teu plan",
"Add something to your plan first"
],
"Añadido a tu plan ({d})": [
"Zure planera gehituta ({d})",
"Afegit al teu pla ({d})",
"Engadido ao teu plan ({d})",
"Added to your plan ({d})"
],
"Añadir planes": [
"Gehitu planak",
"Afegeix plans",
"Engadir plans",
"Add plans"
],
"Aún no tienes guardados: pulsa ☆ en un plan": [
"Oraindik ez duzu ezer gordeta: sakatu ☆ plan batean",
"Encara no tens res desat: prem ☆ en un pla",
"Aínda non tes gardados: preme ☆ nun plan",
"Nothing saved yet: tap ☆ on a plan"
],
"Borrar filtros": [
"Ezabatu iragazkiak",
"Esborra els filtres",
"Borrar filtros",
"Clear filters"
],
"Buscando…": [
"Bilatzen…",
"Cercant…",
"Buscando…",
"Locating…"
],
"Buscar": [
"Bilatu",
"Cerca",
"Buscar",
"Search"
],
"Buscar en Planika": [
"Bilatu Planikan",
"Cerca a Planika",
"Buscar en Planika",
"Search Planika"
],
"Buscar planes en Planika": [
"Bilatu planak Planikan",
"Cerca plans a Planika",
"Buscar plans en Planika",
"Search plans on Planika"
],
"Búsqueda avanzada": [
"Bilaketa aurreratua",
"Cerca avançada",
"Busca avanzada",
"Advanced search"
],
"Cada punto es un plan con ubicación conocida; los números agrupan planes cercanos. Haz zoom o pulsa un grupo para desplegarlo.": [
"Puntu bakoitza kokapen ezaguneko plan bat da; zenbakiek gertuko planak taldekatzen dituzte. Egin zoom edo sakatu talde bat zabaltzeko.",
"Cada punt és un pla amb ubicació coneguda; els números agrupen plans propers. Fes zoom o prem un grup per desplegar-lo.",
"Cada punto é un plan con localización coñecida; os números agrupan plans próximos. Fai zoom ou preme un grupo para despregalo.",
"Each dot is a plan with a known location; numbers group nearby plans. Zoom in or tap a group to expand it."
],
"Calendario": [
"Egutegia",
"Calendari",
"Calendario",
"Calendar"
],
"Calendario: elige tus días": [
"Egutegia: aukeratu zure egunak",
"Calendari: tria els teus dies",
"Calendario: escolle os teus días",
"Calendar: pick your days"
],
"Cargando el mapa…": [
"Mapa kargatzen…",
"Carregant el mapa…",
"Cargando o mapa…",
"Loading the map…"
],
"Cargando el plan… vuelve a pulsar en un momento": [
"Plana kargatzen… sakatu berriro pixka bat barru",
"Carregant el pla… torna a prémer d'aquí a un moment",
"Cargando o plan… volve premer nun momento",
"Loading the plan… tap again in a moment"
],
"Cerca de mí": [
"Nire inguruan",
"A prop meu",
"Preto de min",
"Near me"
],
"Cerrar": [
"Itxi",
"Tanca",
"Pechar",
"Close"
],
"Cerrar menú": [
"Itxi menua",
"Tanca el menú",
"Pechar menú",
"Close menu"
],
"Charlas, libros y talleres": [
"Hitzaldiak, liburuak eta tailerrak",
"Xerrades, llibres i tallers",
"Charlas, libros e obradoiros",
"Talks, books and workshops"
],
"Charlas, libros y talleres en toda España": [
"Hitzaldiak, liburuak eta tailerrak Espainia osoan",
"Xerrades, llibres i tallers a tot Espanya",
"Charlas, libros e obradoiros en toda España",
"Talks, books and workshops across Spain"
],
"Charlas, libros y talleres en {x}": [
"{x}: hitzaldiak, liburuak eta tailerrak",
"Xerrades, llibres i tallers a {x}",
"Charlas, libros e obradoiros en {x}",
"Talks, books and workshops in {x}"
],
"Cine": [
"Zinema",
"Cinema",
"Cine",
"Cinema"
],
"Cine en toda España": [
"Zinema Espainia osoan",
"Cinema a tot Espanya",
"Cine en toda España",
"Cinema across Spain"
],
"Cine en {x}": [
"{x}: zinema",
"Cinema a {x}",
"Cine en {x}",
"Cinema in {x}"
],
"Ciudad": [
"Herria",
"Ciutat",
"Cidade",
"Town"
],
"Cobertura por provincia": [
"Estaldura probintziaka",
"Cobertura per província",
"Cobertura por provincia",
"Coverage by province"
],
"Compartir": [
"Partekatu",
"Comparteix",
"Compartir",
"Share"
],
"Compartir (WhatsApp…)": [
"Partekatu (WhatsApp…)",
"Comparteix (WhatsApp…)",
"Compartir (WhatsApp…)",
"Share (WhatsApp…)"
],
"Compartir por WhatsApp": [
"Partekatu WhatsApp bidez",
"Comparteix per WhatsApp",
"Compartir por WhatsApp",
"Share on WhatsApp"
],
"Compartir este plan": [
"Partekatu plan hau",
"Comparteix aquest pla",
"Compartir este plan",
"Share this plan"
],
"Comprueba siempre fechas, horarios y precios en la fuente original.": [
"Egiaztatu beti datak, ordutegiak eta prezioak jatorrizko iturrian.",
"Comprova sempre dates, horaris i preus a la font original.",
"Comproba sempre datas, horarios e prezos na fonte orixinal.",
"Always check dates, times and prices at the original source."
],
"Comunidad": [
"Erkidegoa",
"Comunitat",
"Comunidade",
"Region"
],
"Con niños": [
"Haurrekin",
"Amb nens",
"Con nenos",
"With kids"
],
"Con venta de entradas": [
"Sarrera-salmentarekin",
"Amb venda d'entrades",
"Con venda de entradas",
"With tickets on sale"
],
"Conciertos": [
"Kontzertuak",
"Concerts",
"Concertos",
"Concerts"
],
"Conciertos en toda España": [
"Kontzertuak Espainia osoan",
"Concerts a tot Espanya",
"Concertos en toda España",
"Concerts across Spain"
],
"Conciertos en {x}": [
"{x}: kontzertuak",
"Concerts a {x}",
"Concertos en {x}",
"Concerts in {x}"
],
"Configurar cookies": [
"Konfiguratu cookieak",
"Configura les galetes",
"Configurar cookies",
"Cookie settings"
],
"Contacto y promoción": [
"Harremanak eta sustapena",
"Contacte i promoció",
"Contacto e promoción",
"Contact and promotion"
],
"Copia el enlace:": [
"Kopiatu esteka:",
"Copia l'enllaç:",
"Copia a ligazón:",
"Copy the link:"
],
"Copiar enlace": [
"Kopiatu esteka",
"Copia l'enllaç",
"Copiar ligazón",
"Copy link"
],
"Cualquiera": [
"Edozein",
"Qualsevol",
"Calquera",
"Any"
],
"Cuándo": [
"Noiz",
"Quan",
"Cando",
"When"
],
"Código": [
"Kodea",
"Codi",
"Código",
"Code"
],
"Código en GitHub": [
"Kodea GitHub-en",
"Codi a GitHub",
"Código en GitHub",
"Code on GitHub"
],
"De {n}, solo los que tienen ubicación": [
"{n} guztietatik, kokapena dutenak bakarrik",
"De {n}, només els que tenen ubicació",
"De {n}, só os que teñen localización",
"Of {n}, only those with a location"
],
"Deporte": [
"Kirola",
"Esport",
"Deporte",
"Sport"
],
"Deporte en toda España": [
"Kirola Espainia osoan",
"Esport a tot Espanya",
"Deporte en toda España",
"Sport across Spain"
],
"Deporte en {x}": [
"{x}: kirola",
"Esport a {x}",
"Deporte en {x}",
"Sport in {x}"
],
"Descargar el plan (.ics)": [
"Deskargatu plana (.ics)",
"Descarrega el pla (.ics)",
"Descargar o plan (.ics)",
"Download the plan (.ics)"
],
"Desde": [
"Noiztik",
"Des de",
"Desde",
"From"
],
"Dinos dónde, cuándo y con quién: te montamos el día": [
"Esan non, noiz eta norekin: guk antolatuko dizugu eguna",
"Digues-nos on, quan i amb qui: et muntem el dia",
"Dinos onde, cando e con quen: montámosche o día",
"Tell us where, when and who with: we'll plan your day"
],
"Distancia": [
"Distantzia",
"Distància",
"Distancia",
"Distance"
],
"Dónde": [
"Non",
"On",
"Onde",
"Where"
],
"El mapa no ha podido cargarse (sin conexión a la librería de mapas).": [
"Ezin izan da mapa kargatu (ez dago konexiorik mapen liburutegiarekin).",
"No s'ha pogut carregar el mapa (sense connexió amb la biblioteca de mapes).",
"Non se puido cargar o mapa (sen conexión coa biblioteca de mapas).",
"The map couldn't load (no connection to the map library)."
],
"Empezar": [
"Hasi",
"Començar",
"Comezar",
"Start"
],
"Empieza a la vez que el anterior": [
"Aurrekoaren ordu berean hasten da",
"Comença alhora que l'anterior",
"Comeza á vez que o anterior",
"Starts at the same time as the previous one"
],
"Empieza por aquí": [
"Hasi hemendik",
"Comença per aquí",
"Comeza por aquí",
"Start here"
],
"Empieza solo {n} min después del anterior": [
"Aurrekoa baino {n} min geroago bakarrik hasten da",
"Comença només {n} min després de l'anterior",
"Comeza só {n} min despois do anterior",
"Starts only {n} min after the previous one"
],
"En curso": [
"Martxan",
"En curs",
"En curso",
"Ongoing"
],
"En el mapa solo salen los planes de tu plan": [
"Mapan zure planeko planak bakarrik agertzen dira",
"Al mapa només surten els plans del teu pla",
"No mapa só saen os plans do teu plan",
"The map now shows only the plans in your plan"
],
"En el mismo sitio": [
"Leku berean",
"Al mateix lloc",
"No mesmo sitio",
"Same place"
],
"En tu plan": [
"Zure planean",
"Al teu pla",
"No teu plan",
"In your plan"
],
"En {x}": [
"{x}",
"A {x}",
"En {x}",
"In {x}"
],
"Enlace de tu plan copiado": [
"Zure planaren esteka kopiatuta",
"Enllaç del teu pla copiat",
"Ligazón do teu plan copiada",
"Your plan link copied"
],
"Enlace del plan copiado": [
"Planaren esteka kopiatuta",
"Enllaç del pla copiat",
"Ligazón do plan copiada",
"Plan link copied"
],
"Entrada gratuita": [
"Sarrera doan",
"Entrada gratuïta",
"Entrada de balde",
"Free entry"
],
"Entradas": [
"Sarrerak",
"Entrades",
"Entradas",
"Tickets"
],
"Entradas:": [
"Sarrerak:",
"Entrades:",
"Entradas:",
"Tickets:"
],
"Escribe tu localidad": [
"Idatzi zure herria",
"Escriu la teva població",
"Escribe a túa localidade",
"Type your town"
],
"Ese enlace de plan no se puede leer": [
"Planaren esteka hori ezin da irakurri",
"Aquest enllaç de pla no es pot llegir",
"Esa ligazón de plan non se pode ler",
"That plan link can't be read"
],
"Ese plan ya no está en la agenda": [
"Plan hori jada ez dago agendan",
"Aquest pla ja no és a l'agenda",
"Ese plan xa non está na axenda",
"That plan is no longer listed"
],
"Este día": [
"Egun honetan",
"Aquest dia",
"Este día",
"This day"
],
"Este fin de semana": [
"Asteburu honetan",
"Aquest cap de setmana",
"Esta fin de semana",
"This weekend"
],
"Este plan ya no está en la agenda": [
"Plan hau jada ez dago agendan",
"Aquest pla ja no és a l'agenda",
"Este plan xa non está na axenda",
"This plan is no longer listed"
],
"Explorar": [
"Arakatu",
"Explora",
"Explorar",
"Explore"
],
"Exposiciones": [
"Erakusketak",
"Exposicions",
"Exposicións",
"Exhibitions"
],
"Exposiciones en toda España": [
"Erakusketak Espainia osoan",
"Exposicions a tot Espanya",
"Exposicións en toda España",
"Exhibitions across Spain"
],
"Exposiciones en {x}": [
"{x}: erakusketak",
"Exposicions a {x}",
"Exposicións en {x}",
"Exhibitions in {x}"
],
"Exposiciones y museos": [
"Erakusketak eta museoak",
"Exposicions i museus",
"Exposicións e museos",
"Exhibitions and museums"
],
"Exposiciones y museos en toda España": [
"Erakusketak eta museoak Espainia osoan",
"Exposicions i museus a tot Espanya",
"Exposicións e museos en toda España",
"Exhibitions and museums across Spain"
],
"Exposiciones y museos en {x}": [
"{x}: erakusketak eta museoak",
"Exposicions i museus a {x}",
"Exposicións e museos en {x}",
"Exhibitions and museums in {x}"
],
"Fechas:": [
"Datak:",
"Dates:",
"Datas:",
"Dates:"
],
"Fechas…": [
"Datak…",
"Dates…",
"Datas…",
"Dates…"
],
"Ferias, mercados y gastronomía": [
"Azokak, merkatuak eta gastronomia",
"Fires, mercats i gastronomia",
"Feiras, mercados e gastronomía",
"Fairs, markets and food"
],
"Ferias, mercados y gastronomía en toda España": [
"Azokak, merkatuak eta gastronomia Espainia osoan",
"Fires, mercats i gastronomia a tot Espanya",
"Feiras, mercados e gastronomía en toda España",
"Fairs, markets and food across Spain"
],
"Ferias, mercados y gastronomía en {x}": [
"{x}: azokak, merkatuak eta gastronomia",
"Fires, mercats i gastronomia a {x}",
"Feiras, mercados e gastronomía en {x}",
"Fairs, markets and food in {x}"
],
"Festivales": [
"Jaialdiak",
"Festivals",
"Festivais",
"Festivals"
],
"Festivales en España": [
"Jaialdiak Espainian",
"Festivals a Espanya",
"Festivais en España",
"Festivals in Spain"
],
"Fiestas y tradiciones": [
"Jaiak eta ohiturak",
"Festes i tradicions",
"Festas e tradicións",
"Festivities and traditions"
],
"Fiestas y tradiciones en toda España": [
"Jaiak eta ohiturak Espainia osoan",
"Festes i tradicions a tot Espanya",
"Festas e tradicións en toda España",
"Festivities and traditions across Spain"
],
"Fiestas y tradiciones en {x}": [
"{x}: jaiak eta ohiturak",
"Festes i tradicions a {x}",
"Festas e tradicións en {x}",
"Festivities and traditions in {x}"
],
"Filtros": [
"Iragazkiak",
"Filtres",
"Filtros",
"Filters"
],
"Fin de semana": [
"Asteburua",
"Cap de setmana",
"Fin de semana",
"Weekend"
],
"Fuente:": [
"Iturria:",
"Font:",
"Fonte:",
"Source:"
],
"Fuentes": [
"Iturriak",
"Fonts",
"Fontes",
"Sources"
],
"Fuentes de datos": [
"Datu-iturriak",
"Fonts de dades",
"Fontes de datos",
"Data sources"
],
"Gastronomía, ferias y mercados": [
"Gastronomia, azokak eta merkatuak",
"Gastronomia, fires i mercats",
"Gastronomía, feiras e mercados",
"Food, fairs and markets"
],
"Gastronomía, ferias y mercados en toda España": [
"Gastronomia, azokak eta merkatuak Espainia osoan",
"Gastronomia, fires i mercats a tot Espanya",
"Gastronomía, feiras e mercados en toda España",
"Food, fairs and markets across Spain"
],
"Gastronomía, ferias y mercados en {x}": [
"{x}: gastronomia, azokak eta merkatuak",
"Gastronomia, fires i mercats a {x}",
"Gastronomía, feiras e mercados en {x}",
"Food, fairs and markets in {x}"
],
"Gratis": [
"Doan",
"Gratuït",
"De balde",
"Free"
],
"Gratis, sin tienda de apps y funciona sin conexión": [
"Doan, aplikazio-dendarik gabe eta konexiorik gabe dabil",
"Gratis, sense botiga d'apps i funciona sense connexió",
"De balde, sen tenda de apps e funciona sen conexión",
"Free, no app store, works offline"
],
"Guardados": [
"Gordetakoak",
"Desats",
"Gardados",
"Saved"
],
"Guardar en favoritos": [
"Gorde gogokoetan",
"Desa als preferits",
"Gardar en favoritos",
"Save to favourites"
],
"Hasta": [
"Noiz arte",
"Fins a",
"Ata",
"To"
],
"Hasta el {d}": [
"{d} arte",
"Fins al {d}",
"Ata o {d}",
"Until {d}"
],
"Hazme plan": [
"Egin plana",
"Fes-me un pla",
"Faime un plan",
"Plan my day"
],
"Horario": [
"Ordutegia",
"Horari",
"Horario",
"Time of day"
],
"Hoy": [
"Gaur",
"Avui",
"Hoxe",
"Today"
],
"Idioma": [
"Hizkuntza",
"Idioma",
"Idioma",
"Language"
],
"Infantil y familiar": [
"Haurrak eta familia",
"Infantil i familiar",
"Infantil e familiar",
"Kids and family"
],
"Infantil y familiar en toda España": [
"Haurrak eta familia Espainia osoan",
"Infantil i familiar a tot Espanya",
"Infantil e familiar en toda España",
"Kids and family across Spain"
],
"Infantil y familiar en {x}": [
"{x}: haurrak eta familia",
"Infantil i familiar a {x}",
"Infantil e familiar en {x}",
"Kids and family in {x}"
],
"Inicio": [
"Hasiera",
"Inici",
"Inicio",
"Home"
],
"Instala Planika": [
"Instalatu Planika",
"Instal·la Planika",
"Instala Planika",
"Install Planika"
],
"Instala Planika en tu móvil": [
"Instalatu Planika zure mugikorrean",
"Instal·la Planika al mòbil",
"Instala Planika no teu móbil",
"Install Planika on your phone"
],
"Lista": [
"Zerrenda",
"Llista",
"Lista",
"List"
],
"Los datos proceden de portales de datos abiertos y APIs públicas.": [
"Datuak datu irekien atarietatik eta API publikoetatik datoz.",
"Les dades provenen de portals de dades obertes i API públiques.",
"Os datos proceden de portais de datos abertos e API públicas.",
"Data comes from open data portals and public APIs."
],
"Mapa": [
"Mapa",
"Mapa",
"Mapa",
"Map"
],
"Mapa de planes": [
"Planen mapa",
"Mapa de plans",
"Mapa de plans",
"Map of plans"
],
"Mañana (antes de 14:00)": [
"Goiza (14:00 baino lehen)",
"Matí (abans de les 14:00)",
"Mañá (antes das 14:00)",
"Morning (before 14:00)"
],
"Menú": [
"Menua",
"Menú",
"Menú",
"Menu"
],
"Menú de Planika": [
"Planikaren menua",
"Menú de Planika",
"Menú de Planika",
"Planika menu"
],
"Mes anterior": [
"Aurreko hilabetea",
"Mes anterior",
"Mes anterior",
"Previous month"
],
"Mes siguiente": [
"Hurrengo hilabetea",
"Mes següent",
"Mes seguinte",
"Next month"
],
"Mi Planika": [
"Nire Planika",
"La meva Planika",
"A miña Planika",
"My Planika"
],
"Mi plan": [
"Nire plana",
"El meu pla",
"O meu plan",
"My plan"
],
"Migas de pan": [
"Nabigazio-bidea",
"Ruta de navegació",
"Ruta de navegación",
"Breadcrumbs"
],
"Mis favoritos": [
"Nire gogokoak",
"Els meus preferits",
"Os meus favoritos",
"My favourites"
],
"Mostrar más": [
"Erakutsi gehiago",
"Mostra'n més",
"Amosar máis",
"Show more"
],
"Mostrar más ({a} de {b} restantes)": [
"Erakutsi gehiago ({a}; {b} falta dira)",
"Mostra'n més ({a} de {b} restants)",
"Amosar máis ({a} de {b} restantes)",
"Show more ({a} of {b} remaining)"
],
"Más info": [
"Informazio gehiago",
"Més info",
"Máis info",
"More info"
],
"Más información:": [
"Informazio gehiago:",
"Més informació:",
"Máis información:",
"More information:"
],
"Más planes": [
"Plan gehiago",
"Més plans",
"Máis plans",
"More plans"
],
"Más tipos": [
"Mota gehiago",
"Més tipus",
"Máis tipos",
"More types"
],
"Música y conciertos": [
"Musika eta kontzertuak",
"Música i concerts",
"Música e concertos",
"Music and concerts"
],
"Música y conciertos en toda España": [
"Musika eta kontzertuak Espainia osoan",
"Música i concerts a tot Espanya",
"Música e concertos en toda España",
"Music and concerts across Spain"
],
"Música y conciertos en {x}": [
"{x}: musika eta kontzertuak",
"Música i concerts a {x}",
"Música e concertos en {x}",
"Music and concerts in {x}"
],
"Nada registrado ese día con los filtros actuales.": [
"Ez dago ezer egun horretan uneko iragazkiekin.",
"No hi ha res aquest dia amb els filtres actuals.",
"Non hai nada ese día cos filtros actuais.",
"Nothing listed that day with the current filters."
],
"Nada registrado esos días con los filtros actuales.": [
"Ez dago ezer egun horietan uneko iragazkiekin.",
"No hi ha res aquests dies amb els filtres actuals.",
"Non hai nada eses días cos filtros actuais.",
"Nothing listed on those days with the current filters."
],
"Naturaleza, rutas y visitas": [
"Natura, ibilbideak eta bisitak",
"Natura, rutes i visites",
"Natureza, rutas e visitas",
"Nature, routes and tours"
],
"Naturaleza, rutas y visitas en toda España": [
"Natura, ibilbideak eta bisitak Espainia osoan",
"Natura, rutes i visites a tot Espanya",
"Natureza, rutas e visitas en toda España",
"Nature, routes and tours across Spain"
],
"Naturaleza, rutas y visitas en {x}": [
"{x}: natura, ibilbideak eta bisitak",
"Natura, rutes i visites a {x}",
"Natureza, rutas e visitas en {x}",
"Nature, routes and tours in {x}"
],
"Navegación": [
"Nabigazioa",
"Navegació",
"Navegación",
"Navigation"
],
"Navidad": [
"Gabonak",
"Nadal",
"Nadal",
"Christmas"
],
"Navidad en toda España": [
"Gabonak Espainia osoan",
"Nadal a tot Espanya",
"Nadal en toda España",
"Christmas across Spain"
],
"Navidad en {x}": [
"{x}: gabonak",
"Nadal a {x}",
"Nadal en {x}",
"Christmas in {x}"
],
"Ningún lugar con planes empieza por «{x}»": [
"Ez dago «{x}» hizkiekin hasten den lekurik",
"Cap lloc amb plans comença per «{x}»",
"Ningún lugar con plans comeza por «{x}»",
"No place with plans starts with «{x}»"
],
"No hay planes con esos filtros. Prueba a ampliar las fechas o quitar algún filtro.": [
"Ez dago planik iragazki horiekin. Zabaldu datak edo kendu iragazkiren bat.",
"No hi ha plans amb aquests filtres. Prova d'ampliar les dates o treure algun filtre.",
"Non hai plans con eses filtros. Proba a ampliar as datas ou quitar algún filtro.",
"No plans match those filters. Try widening the dates or removing a filter."
],
"No hemos podido usar tu ubicación.": [
"Ezin izan dugu zure kokapena erabili.",
"No hem pogut fer servir la teva ubicació.",
"Non puidemos usar a túa localización.",
"We couldn't use your location."
],
"No se ha podido obtener tu ubicación": [
"Ezin izan da zure kokapena lortu",
"No s'ha pogut obtenir la teva ubicació",
"Non se puido obter a túa localización",
"Couldn't get your location"
],
"Noche (desde 20:00)": [
"Gaua (20:00etatik aurrera)",
"Nit (des de les 20:00)",
"Noite (desde as 20:00)",
"Evening (from 20:00)"
],
"Nombre del plan": [
"Planaren izena",
"Nom del pla",
"Nome do plan",
"Plan name"
],
"Otras fechas:": [
"Beste data batzuk:",
"Altres dates:",
"Outras datas:",
"Other dates:"
],
"Otras páginas": [
"Beste orri batzuk",
"Altres pàgines",
"Outras páxinas",
"Other pages"
],
"Otros planes": [
"Beste plan batzuk",
"Altres plans",
"Outros plans",
"Other plans"
],
"Otros planes en toda España": [
"Beste plan batzuk Espainia osoan",
"Altres plans a tot Espanya",
"Outros plans en toda España",
"Other plans across Spain"
],
"Otros planes en {x}": [
"{x}: beste plan batzuk",
"Altres plans a {x}",
"Outros plans en {x}",
"Other plans in {x}"
],
"Para adultos": [
"Helduentzat",
"Per a adults",
"Para adultos",
"For adults"
],
"Permanente": [
"Iraunkorra",
"Permanent",
"Permanente",
"Permanent"
],
"Plan que ya no está": [
"Jada ez dagoen plana",
"Pla que ja no hi és",
"Plan que xa non está",
"Plan no longer listed"
],
"Planes a tu alrededor": [
"Zure inguruko planak",
"Plans al teu voltant",
"Plans ao teu arredor",
"Plans around you"
],
"Planes cerca de mí": [
"Planak nire inguruan",
"Plans a prop meu",
"Plans preto de min",
"Plans near me"
],
"Planes con niños": [
"Haurrekin egiteko planak",
"Plans amb nens",
"Plans con nenos",
"Plans with kids"
],
"Planes con niños en toda España": [
"Haurrekin egiteko planak Espainia osoan",
"Plans amb nens a tot Espanya",
"Plans con nenos en toda España",
"Plans with kids across Spain"
],
"Planes con niños en {x}": [
"{x}: haurrekin egiteko planak",
"Plans amb nens a {x}",
"Plans con nenos en {x}",
"Plans with kids in {x}"
],
"Planes de Navidad": [
"Gabonetako planak",
"Plans de Nadal",
"Plans de Nadal",
"Christmas plans"
],
"Planes de Navidad en toda España": [
"Gabonetako planak Espainia osoan",
"Plans de Nadal a tot Espanya",
"Plans de Nadal en toda España",
"Christmas plans across Spain"
],
"Planes de Navidad en {x}": [
"{x}: gabonetako planak",
"Plans de Nadal a {x}",
"Plans de Nadal en {x}",
"Christmas plans in {x}"
],
"Planes de ocio en toda España": [
"Aisialdi-planak Espainia osoan",
"Plans d'oci a tot Espanya",
"Plans de lecer en toda España",
"Things to do across Spain"
],
"Planes destacados": [
"Plan nabarmenak",
"Plans destacats",
"Plans destacados",
"Featured plans"
],
"Planes destacados:": [
"Plan nabarmenak:",
"Plans destacats:",
"Plans destacados:",
"Featured plans:"
],
"Planes en toda España": [
"Planak Espainia osoan",
"Plans a tot Espanya",
"Plans en toda España",
"Plans across Spain"
],
"Planes en {x}": [
"{x}: planak",
"Plans a {x}",
"Plans en {x}",
"Plans in {x}"
],
"Planes hoy": [
"Gaurko planak",
"Plans avui",
"Plans hoxe",
"Plans today"
],
"Planes hoy en {x}": [
"{x}: gaurko planak",
"Plans avui a {x}",
"Plans hoxe en {x}",
"Plans today in {x}"
],
"Planes este fin de semana": [
"Asteburuko planak",
"Plans aquest cap de setmana",
"Plans esta fin de semana",
"Plans this weekend"
],
"Planes este fin de semana en España": [
"Asteburuko planak Espainian",
"Plans aquest cap de setmana a Espanya",
"Plans esta fin de semana en España",
"Plans this weekend in Spain"
],
"Planes este fin de semana en toda España": [
"Asteburuko planak Espainia osoan",
"Plans aquest cap de setmana a tot Espanya",
"Plans esta fin de semana en toda España",
"Plans this weekend across Spain"
],
"Planes este fin de semana en {x}": [
"{x}: asteburuko planak",
"Plans aquest cap de setmana a {x}",
"Plans esta fin de semana en {x}",
"Plans this weekend in {x}"
],
"Planes gratis": [
"Doako planak",
"Plans gratuïts",
"Plans de balde",
"Free plans"
],
"Planes gratis en toda España": [
"Doako planak Espainia osoan",
"Plans gratuïts a tot Espanya",
"Plans de balde en toda España",
"Free plans across Spain"
],
"Planes gratis en {x}": [
"{x}: doako planak",
"Plans gratuïts a {x}",
"Plans de balde en {x}",
"Free plans in {x}"
],
"Planes para este fin de semana": [
"Asteburu honetarako planak",
"Plans per a aquest cap de setmana",
"Plans para esta fin de semana",
"Plans for this weekend"
],
"Planes para hoy en España": [
"Gaurko planak Espainian",
"Plans per avui a Espanya",
"Plans para hoxe en España",
"Plans for today in Spain"
],
"Planes parecidos próximos": [
"Antzeko plan hurbilak",
"Plans semblants propers",
"Plans parecidos próximos",
"Similar upcoming plans"
],
"Planika, inicio": [
"Planika, hasiera",
"Planika, inici",
"Planika, inicio",
"Planika, home"
],
"Ponle nombre: Sábado en Bilbao": [
"Jarri izena: Larunbata Bilbon",
"Posa-li nom: Dissabte a Bilbao",
"Ponlle nome: Sábado en Bilbao",
"Name it: Saturday in Bilbao"
],
"Por provincia": [
"Probintziaka",
"Per província",
"Por provincia",
"By province"
],
"Precio máx. (€)": [
"Gehieneko prezioa (€)",
"Preu màx. (€)",
"Prezo máx. (€)",
"Max. price (€)"
],
"Precio:": [
"Prezioa:",
"Preu:",
"Prezo:",
"Price:"
],
"Privacidad": [
"Pribatutasuna",
"Privadesa",
"Privacidade",
"Privacy"
],
"Privacidad y cookies": [
"Pribatutasuna eta cookieak",
"Privadesa i galetes",
"Privacidade e cookies",
"Privacy and cookies"
],
"Provincia": [
"Probintzia",
"Província",
"Provincia",
"Province"
],
"Publica tu evento": [
"Argitaratu zure ekitaldia",
"Publica el teu esdeveniment",
"Publica o teu evento",
"Publish your event"
],
"Publica tu evento gratis": [
"Argitaratu zure ekitaldia doan",
"Publica el teu esdeveniment gratis",
"Publica o teu evento de balde",
"Publish your event for free"
],
"Puede que se haya cancelado o que ya haya pasado": [
"Baliteke bertan behera geratu izana edo dagoeneko pasatu izana",
"Potser s'ha cancel·lat o ja ha passat",
"Pode que se cancelase ou que xa pasase",
"It may have been cancelled or already happened"
],
"Puente de diciembre": [
"Abenduko zubia",
"Pont de desembre",
"Ponte de decembro",
"December long weekend"
],
"Encendido de luces de Navidad": [
"Gabonetako argiak piztea",
"Encesa de llums de Nadal",
"Acendido das luces de Nadal",
"Christmas lights switch-on"
],
"Cabalgatas de Reyes": [
"Errege Magoen kabalkadak",
"Cavalcades de Reis",
"Cabalgatas de Reis",
"Three Kings parades"
],
"Nochevieja y Año Nuevo": [
"Urtezahar eta Urteberri",
"Cap d'Any i Any Nou",
"Noitevella e Aninovo",
"New Year's Eve and New Year"
],
"Páginas por provincia y tipo de plan:": [
"Orriak probintziaka eta plan motaka:",
"Pàgines per província i tipus de pla:",
"Páxinas por provincia e tipo de plan:",
"Pages by province and type of plan:"
],
"Público": [
"Publikoa",
"Públic",
"Público",
"Audience"
],
"Quitado de tu plan": [
"Zure planetik kenduta",
"Tret del teu pla",
"Quitado do teu plan",
"Removed from your plan"
],
"Quitar": [
"Kendu",
"Treu",
"Quitar",
"Remove"
],
"Quitar del plan": [
"Kendu planetik",
"Treu del pla",
"Quitar do plan",
"Remove from plan"
],
"Quitar día": [
"Kendu eguna",
"Treu el dia",
"Quitar día",
"Remove day"
],
"Quitar días": [
"Kendu egunak",
"Treu els dies",
"Quitar días",
"Remove days"
],
"Quitar el lugar (toda España)": [
"Kendu lekua (Espainia osoa)",
"Treu el lloc (tot Espanya)",
"Quitar o lugar (toda España)",
"Clear the place (all of Spain)"
],
"Qué": [
"Zer",
"Què",
"Que",
"What"
],
"Qué hacer hoy": [
"Zer egin gaur",
"Què fer avui",
"Que facer hoxe",
"What to do today"
],
"RSS del boletín": [
"Buletinaren RSSa",
"RSS del butlletí",
"RSS do boletín",
"Newsletter RSS"
],
"Radio en km": [
"Erradioa km-tan",
"Radi en km",
"Radio en km",
"Radius in km"
],
"Rutas y visitas guiadas": [
"Ibilbideak eta bisita gidatuak",
"Rutes i visites guiades",
"Rutas e visitas guiadas",
"Routes and guided tours"
],
"Rutas y visitas guiadas en toda España": [
"Ibilbideak eta bisita gidatuak Espainia osoan",
"Rutes i visites guiades a tot Espanya",
"Rutas e visitas guiadas en toda España",
"Routes and guided tours across Spain"
],
"Rutas y visitas guiadas en {x}": [
"{x}: ibilbideak eta bisita gidatuak",
"Rutes i visites guiades a {x}",
"Rutas e visitas guiadas en {x}",
"Routes and guided tours in {x}"
],
"Sin conexión: ves los planes de tu última visita": [
"Konexiorik gabe: zure azken bisitako planak ikusten ari zara",
"Sense connexió: veus els plans de la darrera visita",
"Sen conexión: ves os plans da túa última visita",
"Offline: you're seeing plans from your last visit"
],
"Sin filtro de lugar": [
"Lekuaren iragazkirik gabe",
"Sense filtre de lloc",
"Sen filtro de lugar",
"No place filter"
],
"Sin límite": [
"Mugarik gabe",
"Sense límit",
"Sen límite",
"No limit"
],
"Solo favoritos": [
"Gogokoak bakarrik",
"Només preferits",
"Só favoritos",
"Favourites only"
],
"Síguenos en Instagram": [
"Jarrai gaitzazu Instagramen",
"Segueix-nos a Instagram",
"Síguenos en Instagram",
"Follow us on Instagram"
],
"Tarde (14:00 a 20:00)": [
"Arratsaldea (14:00-20:00)",
"Tarda (de 14:00 a 20:00)",
"Tarde (das 14:00 ás 20:00)",
"Afternoon (14:00 to 20:00)"
],
"Te han compartido este plan.": [
"Plan hau partekatu dizute.",
"T'han compartit aquest pla.",
"Compartiron contigo este plan.",
"Someone shared this plan with you."
],
"Teatro y danza": [
"Antzerkia eta dantza",
"Teatre i dansa",
"Teatro e danza",
"Theatre and dance"
],
"Teatro y danza en toda España": [
"Antzerkia eta dantza Espainia osoan",
"Teatre i dansa a tot Espanya",
"Teatro e danza en toda España",
"Theatre and dance across Spain"
],
"Teatro y danza en {x}": [
"{x}: antzerkia eta dantza",
"Teatre i dansa a {x}",
"Teatro e danza en {x}",
"Theatre and dance in {x}"
],
"Tipo de plan": [
"Plan mota",
"Tipus de pla",
"Tipo de plan",
"Type of plan"
],
"Toda España": [
"Espainia osoa",
"Tot Espanya",
"Toda España",
"All of Spain"
],
"Toda España · escribe un lugar": [
"Espainia osoa · idatzi leku bat",
"Tot Espanya · escriu un lloc",
"Toda España · escribe un lugar",
"All of Spain · type a place"
],
"Todas": [
"Guztiak",
"Totes",
"Todas",
"All"
],
"Todo": [
"Dena",
"Tot",
"Todo",
"All"
],
"Todo el día": [
"Egun osoa",
"Tot el dia",
"Todo o día",
"All day"
],
"Todos": [
"Guztiak",
"Tots",
"Todos",
"All"
],
"Todos los planes en toda España": [
"Plan guztiak Espainia osoan",
"Tots els plans a tot Espanya",
"Todos os plans en toda España",
"All plans across Spain"
],
"Todos los planes en {x}": [
"{x}: plan guztiak",
"Tots els plans a {x}",
"Todos os plans en {x}",
"All plans in {x}"
],
"Todos los tipos de plan": [
"Plan mota guztiak",
"Tots els tipus de pla",
"Todos os tipos de plan",
"All types of plan"
],
"Tu navegador no permite obtener la ubicación": [
"Zure nabigatzaileak ez du kokapena lortzen uzten",
"El teu navegador no permet obtenir la ubicació",
"O teu navegador non permite obter a localización",
"Your browser can't get your location"
],
"Tu ubicación": [
"Zure kokapena",
"La teva ubicació",
"A túa localización",
"Your location"
],
"Usa tu ubicación": [
"Erabili zure kokapena",
"Fes servir la teva ubicació",
"Usa a túa localización",
"Use your location"
],
"Usando tu ubicación": [
"Zure kokapena erabiltzen",
"Amb la teva ubicació",
"Usando a túa localización",
"Using your location"
],
"Usar mi ubicación": [
"Erabili nire kokapena",
"Fes servir la meva ubicació",
"Usar a miña localización",
"Use my location"
],
"Ver en el mapa": [
"Ikusi mapan",
"Mostra al mapa",
"Ver no mapa",
"See on the map"
],
"Ver en la lista": [
"Ikusi zerrendan",
"Mostra a la llista",
"Ver na lista",
"See in the list"
],
"Ver ficha": [
"Ikusi fitxa",
"Mostra la fitxa",
"Ver ficha",
"View details"
],
"Ver las fuentes de datos": [
"Ikusi datu-iturriak",
"Mostra les fonts de dades",
"Ver as fontes de datos",
"See the data sources"
],
"Verlos en la lista": [
"Ikusi zerrendan",
"Mostra'ls a la llista",
"Velos na lista",
"See them in the list"
],
"Visita permanente": [
"Bisita iraunkorra",
"Visita permanent",
"Visita permanente",
"Permanent visit"
],
"Visita permanente, sin una fecha única. Este aviso es un recordatorio de un día.": [
"Bisita iraunkorra, data jakinik gabe. Ohar hau egun bateko oroigarria da.",
"Visita permanent, sense una data única. Aquest avís és un recordatori d'un dia.",
"Visita permanente, sen unha data única. Este aviso é un recordatorio dun día.",
"Permanent visit with no single date. This entry is a one-day reminder."
],
"a menos de {n} km": [
"{n} km baino gutxiagora",
"a menys de {n} km",
"a menos de {n} km",
"within {n} km"
],
"a {n} km": [
"{n} km-ra",
"a {n} km",
"a {n} km",
"{n} km away"
],
"a {n} km: mejor en transporte": [
"{n} km-ra: hobe garraioan",
"a {n} km: millor en transport",
"a {n} km: mellor en transporte",
"{n} km away: better by transport"
],
"al {d}": [
"– {d}",
"al {d}",
"ao {d}",
"to {d}"
],
"con venta de entradas": [
"sarrera-salmentarekin",
"amb venda d'entrades",
"con venda de entradas",
"with tickets on sale"
],
"de {n}": [
"guztira {n}",
"de {n}",
"de {n}",
"of {n}"
],
"del {d}": [
"{d}",
"del {d}",
"do {d}",
"from {d}"
],
"desde hoy": [
"gaurtik",
"des d'avui",
"desde hoxe",
"from today"
],
"en curso": [
"martxan",
"en curs",
"en curso",
"ongoing"
],
"en el mapa": [
"mapan",
"al mapa",
"no mapa",
"on the map"
],
"en los próximos 30 días": [
"hurrengo 30 egunetan",
"els propers 30 dies",
"nos próximos 30 días",
"in the next 30 days"
],
"en los próximos 7 días": [
"hurrengo 7 egunetan",
"els propers 7 dies",
"nos próximos 7 días",
"in the next 7 days"
],
"en {x}": [
"{x}",
"a {x}",
"en {x}",
"in {x}"
],
"este fin de semana": [
"asteburu honetan",
"aquest cap de setmana",
"esta fin de semana",
"this weekend"
],
"hasta {n} €": [
"gehienez {n} €",
"fins a {n} €",
"ata {n} €",
"up to {n} €"
],
"hoy": [
"gaur",
"avui",
"hoxe",
"today"
],
"infantil y familiar": [
"haurrak eta familia",
"infantil i familiar",
"infantil e familiar",
"kids and family"
],
"para adultos": [
"helduentzat",
"per a adults",
"para adultos",
"for adults"
],
"plan": [
"plan",
"pla",
"plan",
"plan"
],
"planes": [
"plan",
"plans",
"plans",
"plans"
],
"por la mañana": [
"goizez",
"al matí",
"pola mañá",
"in the morning"
],
"por la noche": [
"gauez",
"a la nit",
"pola noite",
"in the evening"
],
"por la tarde": [
"arratsaldez",
"a la tarda",
"pola tarde",
"in the afternoon"
],
"sin datos": [
"daturik ez",
"sense dades",
"sen datos",
"no data"
],
"solo favoritos": [
"gogokoak bakarrik",
"només preferits",
"só favoritos",
"favourites only"
],
"solo tu plan": [
"zure plana bakarrik",
"només el teu pla",
"só o teu plan",
"your plan only"
],
"toda España": [
"Espainia osoa",
"tot Espanya",
"toda España",
"all of Spain"
],
"unos {n} min a pie": [
"oinez {n} min inguru",
"uns {n} min a peu",
"uns {n} min a pé",
"about a {n} min walk"
],
"vía Planika": [
"Planikaren bidez",
"via Planika",
"vía Planika",
"via Planika"
],
"y": [
"eta",
"i",
"e",
"and"
],
"y {n} más": [
"eta beste {n}",
"i {n} més",
"e {n} máis",
"and {n} more"
],
"{n} días": [
"{n} egun",
"{n} dies",
"{n} días",
"{n} days"
],
"{n} días elegidos: {x}": [
"{n} egun aukeratuta: {x}",
"{n} dies triats: {x}",
"{n} días escollidos: {x}",
"{n} days selected: {x}"
],
"{n} plan de larga duración (exposiciones, temporadas…)": [
"iraupen luzeko {n} plan (erakusketak, denboraldiak…)",
"{n} pla de llarga durada (exposicions, temporades…)",
"{n} plan de longa duración (exposicións, tempadas…)",
"{n} long-running plan (exhibitions, seasons…)"
],
"{n} planes de larga duración (exposiciones, temporadas…)": [
"iraupen luzeko {n} plan (erakusketak, denboraldiak…)",
"{n} plans de llarga durada (exposicions, temporades…)",
"{n} plans de longa duración (exposicións, tempadas…)",
"{n} long-running plans (exhibitions, seasons…)"
],
"{n} planes del {a} al {b}": [
"{n} plan ({a} – {b})",
"{n} plans del {a} al {b}",
"{n} plans do {a} ao {b}",
"{n} plans from {a} to {b}"
],
"{n} visita permanente": [
"{n} bisita iraunkor",
"{n} visita permanent",
"{n} visita permanente",
"{n} permanent visit"
],
"{n} visitas permanentes": [
"{n} bisita iraunkor",
"{n} visites permanents",
"{n} visitas permanentes",
"{n} permanent visits"
],
"¡Planika instalada! Ya la tienes en tu pantalla de inicio": [
"Planika instalatuta! Hasierako pantailan duzu jada",
"Planika instal·lada! Ja la tens a la pantalla d'inici",
"Planika instalada! Xa a tes na pantalla de inicio",
"Planika installed! It's now on your home screen"
],
"¿Buscas algo concreto?": [
"Zerbait zehatza bilatzen?",
"Busques alguna cosa concreta?",
"Buscas algo concreto?",
"Looking for something specific?"
],
"¿Buscas un plan?": [
"Plan baten bila?",
"Busques un pla?",
"Buscas un plan?",
"Looking for a plan?"
],
"¿Organizas un evento? Publícalo gratis en Planika": [
"Ekitaldi bat antolatzen duzu? Argitaratu doan Planikan",
"Organitzes un esdeveniment? Publica'l gratis a Planika",
"Organizas un evento? Publícao de balde en Planika",
"Organising an event? Publish it for free on Planika"
],
"Ábrelo en Planika:": [
"Ireki Planikan:",
"Obre'l a Planika:",
"Ábreo en Planika:",
"Open it in Planika:"
],
"… y {n} más. Pulsa «Ver en la lista» para verlos todos.": [
"… eta beste {n}. Sakatu «Ikusi zerrendan» guztiak ikusteko.",
"… i {n} més. Prem «Mostra a la llista» per veure'ls tots.",
"… e {n} máis. Preme «Ver na lista» para velos todos.",
"… and {n} more. Tap «See in the list» to see them all."
],
"Mis planes": [
"Nire planak",
"Els meus plans",
"Os meus plans",
"My plans"
],
"Crea varios planes y comparte cada uno con quien vaya.": [
"Sortu hainbat plan eta partekatu bakoitza joango denarekin.",
"Crea diversos plans i comparteix-ne cadascun amb qui hi vagi.",
"Crea varios plans e comparte cada un con quen vaia.",
"Make several plans and share each one with whoever is going."
],
"Nuevo plan": [
"Plan berria",
"Pla nou",
"Plan novo",
"New plan"
],
"¿A qué plan lo añades?": [
"Zein planetara gehitu nahi duzu?",
"A quin pla l'afegeixes?",
"A que plan o engades?",
"Which plan should it go in?"
],
"Nuevo plan con este": [
"Plan berria honekin",
"Pla nou amb aquest",
"Plan novo con este",
"New plan with this one"
],
"Duplicar": [
"Bikoiztu",
"Duplica",
"Duplicar",
"Duplicate"
],
"Borrar plan": [
"Ezabatu plana",
"Esborra el pla",
"Borrar plan",
"Delete plan"
],
"Guardar en Mis planes": [
"Gorde nire planetan",
"Desa als meus plans",
"Gardar nos meus plans",
"Save to My plans"
],
"Guardado en Mis planes": [
"Nire planetan gordeta",
"Desat als meus plans",
"Gardado nos meus plans",
"Saved to My plans"
],
"Plan sin nombre": [
"Izenik gabeko plana",
"Pla sense nom",
"Plan sen nome",
"Untitled plan"
],
"En {n} planes": [
"{n} planetan",
"En {n} plans",
"En {n} plans",
"In {n} plans"
],
"Quitado de «{p}»": [
"«{p}» planetik kenduta",
"Tret de «{p}»",
"Quitado de «{p}»",
"Removed from “{p}”"
],
"Añadido a «{p}» ({d})": [
"«{p}» planera gehituta ({d})",
"Afegit a «{p}» ({d})",
"Engadido a «{p}» ({d})",
"Added to “{p}” ({d})"
],
"Ya tienes {n} planes: borra alguno para crear otro": [
"Dagoeneko {n} plan dituzu: ezabatu bat beste bat sortzeko",
"Ja tens {n} plans: esborra'n algun per crear-ne un altre",
"Xa tes {n} plans: borra algún para crear outro",
"You already have {n} plans: delete one to make another"
],
"1 plan": [
"Plan 1",
"1 pla",
"1 plan",
"1 plan"
],
"{n} planes": [
"{n} plan",
"{n} plans",
"{n} plans",
"{n} plans"
],
"Vacío": [
"Hutsik",
"Buit",
"Baleiro",
"Empty"
],
"Ya está: tócalo para quitarlo": [
"Hemen dago jada: sakatu kentzeko",
"Ja hi és: toca'l per treure'l",
"Xa está: tócao para quitalo",
"Already in: tap to remove it"
],
"Aún no tienes ningún plan. Crea uno o pulsa «＋ Mi plan» en cualquier plan de la agenda.": [
"Oraindik ez duzu planik. Sortu bat edo sakatu «＋ Nire plana» agendako edozein planetan.",
"Encara no tens cap pla. Crea'n un o prem «＋ El meu pla» en qualsevol pla de l'agenda.",
"Aínda non tes ningún plan. Crea un ou preme «＋ O meu plan» en calquera plan da axenda.",
"You have no plans yet. Make one or tap «＋ My plan» on any plan in the listings."
],
"Pasados ({n})": [
"Iraganak ({n})",
"Passats ({n})",
"Pasados ({n})",
"Past ({n})"
],
"{p} (copia)": [
"{p} (kopia)",
"{p} (còpia)",
"{p} (copia)",
"{p} (copy)"
],
"¿Borrar el plan «{p}»?": [
"«{p}» plana ezabatu?",
"Vols esborrar el pla «{p}»?",
"Borrar o plan «{p}»?",
"Delete the plan “{p}”?"
],
"En el mapa solo salen los planes de «{p}»": [
"Mapan «{p}» planekoak bakarrik agertzen dira",
"Al mapa només surten els plans de «{p}»",
"No mapa só saen os plans de «{p}»",
"The map only shows what is in “{p}”"
],
"Con aviso 2 horas antes de cada plan": [
"Abisua plan bakoitza baino 2 ordu lehenago",
"Amb avís 2 hores abans de cada pla",
"Con aviso 2 horas antes de cada plan",
"With a reminder 2 hours before each plan"
],
"Todo el plan de una vez: iPhone, Android, Apple Calendar y Outlook": [
"Plan osoa batera: iPhone, Android, Apple Calendar eta Outlook",
"Tot el pla d'una vegada: iPhone, Android, Apple Calendar i Outlook",
"Todo o plan dunha vez: iPhone, Android, Apple Calendar e Outlook",
"The whole plan at once: iPhone, Android, Apple Calendar and Outlook"
],
"En Android: abre el archivo descargado y elige Google Calendar": [
"Androiden: ireki deskargatutako fitxategia eta aukeratu Google Calendar",
"A Android: obre el fitxer baixat i tria Google Calendar",
"En Android: abre o ficheiro descargado e escolle Google Calendar",
"On Android: open the downloaded file and choose Google Calendar"
],
"O con Google Calendar, un toque por plan": [
"Edo Google Calendar-ekin, ukitu bat plan bakoitzeko",
"O amb Google Calendar, un toc per pla",
"Ou con Google Calendar, un toque por plan",
"Or with Google Calendar, one tap per plan"
],
"Con Google Calendar, un toque por plan": [
"Google Calendar-ekin, ukitu bat plan bakoitzeko",
"Amb Google Calendar, un toc per pla",
"Con Google Calendar, un toque por plan",
"With Google Calendar, one tap per plan"
],
"Calendario del móvil (.ics)": [
"Mugikorreko egutegia (.ics)",
"Calendari del mòbil (.ics)",
"Calendario do móbil (.ics)",
"Phone calendar (.ics)"
],
"Síguenos en Instagram: @planikaapp": [
"Jarraitu gaitzazu Instagramen: @planikaapp",
"Segueix-nos a Instagram: @planikaapp",
"Síguenos en Instagram: @planikaapp",
"Follow us on Instagram: @planikaapp"
],
"Pegar un enlace de Planika": [
"Itsatsi Planikako esteka bat",
"Enganxa un enllaç de Planika",
"Pegar unha ligazón de Planika",
"Paste a Planika link"
],
"Pega aquí el enlace que te han mandado": [
"Itsatsi hemen bidali dizuten esteka",
"Enganxa aquí l'enllaç que t'han enviat",
"Pega aquí a ligazón que che mandaron",
"Paste the link you were sent here"
],
"Enlace de Planika": [
"Planikako esteka",
"Enllaç de Planika",
"Ligazón de Planika",
"Planika link"
],
"Abrir": [
"Ireki",
"Obre",
"Abrir",
"Open"
],
"Ese enlace no es de un plan de Planika": [
"Esteka hori ez da Planikako plan batena",
"Aquest enllaç no és d'un pla de Planika",
"Esa ligazón non é dun plan de Planika",
"That link isn't a Planika plan"
],
"¿Usas Planika desde la pantalla de inicio? Copia este enlace y pégalo allí, en «Mis planes».": [
"Planika hasierako pantailatik erabiltzen duzu? Kopiatu esteka hau eta itsatsi han, «Nire planak» atalean.",
"Fas servir Planika des de la pantalla d'inici? Copia aquest enllaç i enganxa'l allà, a «Els meus plans».",
"Usas Planika desde a pantalla de inicio? Copia esta ligazón e pégaa alí, en «Os meus plans».",
"Using Planika from your home screen? Copy this link and paste it there, in «My plans»."
],
"Enlace copiado": [
"Esteka kopiatuta",
"Enllaç copiat",
"Ligazón copiada",
"Link copied"
],
"Plan compartido: quien tenga el enlace lo ve y lo edita, y los cambios les llegan a todos.": [
"Partekatutako plana: esteka duenak ikusi eta editatu dezake, eta aldaketak guztiei iristen zaizkie.",
"Pla compartit: qui tingui l'enllaç el veu i l'edita, i els canvis arriben a tothom.",
"Plan compartido: quen teña a ligazón veo e edítao, e os cambios chéganlles a todos.",
"Shared plan: anyone with the link can see and edit it, and changes reach everyone."
],
"Es un plan en vivo: guárdalo y verás los cambios que hagan los demás.": [
"Zuzeneko plana da: gorde ezazu eta besteen aldaketak ikusiko dituzu.",
"És un pla en directe: desa-ho i veuràs els canvis que facin els altres.",
"É un plan en directo: gárdao e verás os cambios que fagan os demais.",
"It's a live plan: save it and you'll see the changes others make."
],
"Compartido": [
"Partekatua",
"Compartit",
"Compartido",
"Shared"
],
"«{p}» se ha actualizado": [
"«{p}» eguneratu da",
"«{p}» s'ha actualitzat",
"«{p}» actualizouse",
"«{p}» has been updated"
],
"¿Borrar «{p}» de tu móvil? Quien tenga el enlace lo seguirá teniendo.": [
"«{p}» zure mugikorretik ezabatu? Esteka duenak izaten jarraituko du.",
"Vols esborrar «{p}» del mòbil? Qui tingui l'enllaç el continuarà tenint.",
"Borrar «{p}» do teu móbil? Quen teña a ligazón seguirá téndoo.",
"Delete «{p}» from your phone? Anyone with the link will still have it."
],
"Ese plan compartido ya no existe": [
"Partekatutako plan hori ez da existitzen",
"Aquest pla compartit ja no existeix",
"Ese plan compartido xa non existe",
"That shared plan no longer exists"
],
"No se ha podido cargar el plan compartido. Prueba en un rato.": [
"Ezin izan da partekatutako plana kargatu. Saiatu geroxeago.",
"No s'ha pogut carregar el pla compartit. Prova-ho d'aquí a una estona.",
"Non se puido cargar o plan compartido. Proba nun anaco.",
"The shared plan couldn't be loaded. Try again in a while."
],
"Escape rooms y ocio": [
"Escape room-ak eta aisialdia",
"Escape rooms i oci",
"Escape rooms e lecer",
"Escape rooms and leisure"
],
"Escape rooms y ocio en toda España": [
"Escape room-ak eta aisialdia Espainia osoan",
"Escape rooms i oci a tot Espanya",
"Escape rooms e lecer en toda España",
"Escape rooms and leisure across Spain"
],
"Escape rooms y ocio en {x}": [
"{x}: escape room-ak eta aisialdia",
"Escape rooms i oci a {x}",
"Escape rooms e lecer en {x}",
"Escape rooms and leisure in {x}"
],
"Parques infantiles y de bolas": [
"Haur-parkeak eta bola-parkeak",
"Parcs infantils i de boles",
"Parques infantís e de bólas",
"Indoor play and soft play"
],
"Parques infantiles y de bolas en toda España": [
"Haur-parkeak eta bola-parkeak Espainia osoan",
"Parcs infantils i de boles a tot Espanya",
"Parques infantís e de bólas en toda España",
"Indoor play and soft play across Spain"
],
"Parques infantiles y de bolas en {x}": [
"{x}: haur-parkeak eta bola-parkeak",
"Parcs infantils i de boles a {x}",
"Parques infantís e de bólas en {x}",
"Indoor play and soft play in {x}"
],
"Experiencias": ["Esperientziak", "Experiències", "Experiencias", "Experiences"],
"Explora locales y actividades sin fecha fija": ["Ezagutu data finkorik gabeko lekuak eta jarduerak", "Explora locals i activitats sense data fixa", "Explora locais e actividades sen data fixa", "Explore venues and activities without a fixed date"],
"Reservar": ["Erreserbatu", "Reserva", "Reservar", "Book"],
"Fecha flexible": ["Data malgua", "Data flexible", "Data flexible", "Flexible date"],
"Todo el año": [
"Urte osoan",
"Tot l'any",
"Todo o ano",
"All year round"
],
"Aventura y turismo activo": [
"Abentura eta turismo aktiboa",
"Aventura i turisme actiu",
"Aventura e turismo activo",
"Adventure and outdoor activities"
],
"Aventura y turismo activo en toda España": [
"Abentura eta turismo aktiboa Espainia osoan",
"Aventura i turisme actiu a tot Espanya",
"Aventura e turismo activo en toda España",
"Adventure and outdoor activities across Spain"
],
"Aventura y turismo activo en {x}": [
"{x}: abentura eta turismo aktiboa",
"Aventura i turisme actiu a {x}",
"Aventura e turismo activo en {x}",
"Adventure and outdoor activities in {x}"
],
"Spas y bienestar": [
"Spa-ak eta ongizatea",
"Spas i benestar",
"Spas e benestar",
"Spas and wellness"
],
"Spas y bienestar en toda España": [
"Spa-ak eta ongizatea Espainia osoan",
"Spas i benestar a tot Espanya",
"Spas e benestar en toda España",
"Spas and wellness across Spain"
],
"Spas y bienestar en {x}": [
"{x}: spa-ak eta ongizatea",
"Spas i benestar a {x}",
"Spas e benestar en {x}",
"Spas and wellness in {x}"
],
"Bodegas y experiencias": [
"Upategiak eta esperientziak",
"Cellers i experiències",
"Adegas e experiencias",
"Wineries and experiences"
],
"Bodegas y experiencias en toda España": [
"Upategiak eta esperientziak Espainia osoan",
"Cellers i experiències a tot Espanya",
"Adegas e experiencias en toda España",
"Wineries and experiences across Spain"
],
"Bodegas y experiencias en {x}": [
"{x}: upategiak eta esperientziak",
"Cellers i experiències a {x}",
"Adegas e experiencias en {x}",
"Wineries and experiences in {x}"
],
"Escapadas y glamping": [
"Ihesaldiak eta glampinga",
"Escapades i glamping",
"Escapadas e glamping",
"Getaways and glamping"
],
"Escapadas y glamping en toda España": [
"Ihesaldiak eta glampinga Espainia osoan",
"Escapades i glamping a tot Espanya",
"Escapadas e glamping en toda España",
"Getaways and glamping across Spain"
],
"Escapadas y glamping en {x}": [
"{x}: ihesaldiak eta glampinga",
"Escapades i glamping a {x}",
"Escapadas e glamping en {x}",
"Getaways and glamping in {x}"
],
"Destacado": [
"Nabarmendua",
"Destacat",
"Destacado",
"Featured"
],
"Destacados": [
"Nabarmenduak",
"Destacats",
"Destacados",
"Featured"
],
"Ver todos los destacados": [
"Ikusi nabarmendutako guztiak",
"Veure tots els destacats",
"Ver todos os destacados",
"View all featured events"
],
"Volver al carrusel": [
"Itzuli karruselera",
"Torna al carrusel",
"Volver ao carrusel",
"Back to carousel"
],
"Destacados anteriores": [
"Aurreko nabarmenduak",
"Destacats anteriors",
"Destacados anteriores",
"Previous featured"
],
"Más destacados": [
"Nabarmendu gehiago",
"Més destacats",
"Máis destacados",
"More featured"
],
"Plan propio": [
"Plan propioa",
"Pla propi",
"Plan propio",
"Own plan"
],
"Plan propio: comer, quedar en el bar…": [
"Plan propioa: bazkaldu, tabernan geratu…",
"Pla propi: dinar, quedar al bar…",
"Plan propio: xantar, quedar no bar…",
"Own plan: lunch, meet at the bar…"
],
"Día del plan propio": [
"Plan propioaren eguna",
"Dia del pla propi",
"Día do plan propio",
"Own plan day"
],
"Hora del plan propio": [
"Plan propioaren ordua",
"Hora del pla propi",
"Hora do plan propio",
"Own plan time"
],
"Otro día": [
"Beste egun bat",
"Un altre dia",
"Outro día",
"Another day"
],
"Otro día…": [
"Beste egun bat…",
"Un altre dia…",
"Outro día…",
"Another day…"
],
"Editar plan propio": [
"Editatu plan propioa",
"Edita el pla propi",
"Editar plan propio",
"Edit own plan"
],
"Quitar plan propio": [
"Kendu plan propioa",
"Treu el pla propi",
"Quitar plan propio",
"Remove own plan"
],
"Día": [
"Eguna",
"Dia",
"Día",
"Day"
],
"Hora": [
"Ordua",
"Hora",
"Hora",
"Time"
],
"Guardar": [
"Gorde",
"Desa",
"Gardar",
"Save"
],
"Cancelar": [
"Utzi",
"Cancel·la",
"Cancelar",
"Cancel"
],
"1 plan propio": [
"Plan propio 1",
"1 pla propi",
"1 plan propio",
"1 own plan"
],
"{n} planes propios": [
"{n} plan propio",
"{n} plans propis",
"{n} plans propios",
"{n} own plans"
],
"Tu plan está vacío. Pulsa «＋ Mi plan» en cualquier plan de la lista o de su ficha, o apunta abajo un plan propio (comer, quedar…). Todo sale aquí, ordenado por hora.": [
"Zure plana hutsik dago. Sakatu «＋ Nire plana» zerrendako edo fitxako edozein planetan, edo idatzi behean plan propio bat (bazkaldu, geratu…). Dena hemen agertuko da, orduaren arabera ordenatuta.",
"El teu pla és buit. Prem «＋ El meu pla» en qualsevol pla de la llista o de la seva fitxa, o apunta a sota un pla propi (dinar, quedar…). Tot surt aquí, ordenat per hora.",
"O teu plan está baleiro. Preme «＋ O meu plan» en calquera plan da lista ou da súa ficha, ou apunta abaixo un plan propio (xantar, quedar…). Todo sae aquí, ordenado por hora.",
"Your plan is empty. Tap «＋ My plan» on any plan in the list or on its page, or jot down your own plan below (lunch, meeting up…). Everything shows up here, sorted by time."
],
"Tus preferencias": [
"Zure hobespenak",
"Les teves preferències",
"As túas preferencias",
"Your preferences"
],
"Guardar como mis preferencias": [
"Gorde nire hobespen gisa",
"Desa-ho com a les meves preferències",
"Gardar como as miñas preferencias",
"Save as my preferences"
],
"Guardar estos filtros como preferencias": [
"Gorde iragazki hauek hobespen gisa",
"Desa aquests filtres com a preferències",
"Gardar estes filtros como preferencias",
"Save these filters as my preferences"
],
"Volver a mis preferencias": [
"Itzuli nire hobespenetara",
"Torna a les meves preferències",
"Volver ás miñas preferencias",
"Back to my preferences"
],
"Al entrar verás: {x}": [
"Sartzean hau ikusiko duzu: {x}",
"Quan entris veuràs: {x}",
"Ao entrar verás: {x}",
"Next time you open Planika: {x}"
],
"Preferencias quitadas": [
"Hobespenak kenduta",
"Preferències esborrades",
"Preferencias quitadas",
"Preferences removed"
],
"Guardado": [
"Gordeta",
"Desat",
"Gardado",
"Saved"
],
"Quitar mis preferencias": [
"Kendu nire hobespenak",
"Treu les meves preferències",
"Quitar as miñas preferencias",
"Remove my preferences"
],
"Elige un lugar o un tipo de plan y guárdalo como tus preferencias": [
"Aukeratu leku bat edo plan mota bat eta gorde zure hobespen gisa",
"Tria un lloc o un tipus de pla i desa'l com a les teves preferències",
"Escolle un lugar ou un tipo de plan e gárdao como as túas preferencias",
"Pick a place or a type of plan and save it as your preferences"
],
"Pulsa «＋ Mi plan» en lo que te guste": [
"Sakatu «＋ Nire plana» gustatzen zaizunean",
"Prem «＋ El meu pla» en el que t'agradi",
"Preme «＋ O meu plan» no que che guste",
"Tap «＋ My plan» on anything you like"
],
"1 plan guardado": [
"Plan 1 gordeta",
"1 pla desat",
"1 plan gardado",
"1 saved plan"
],
"{n} planes guardados": [
"{n} plan gordeta",
"{n} plans desats",
"{n} plans gardados",
"{n} saved plans"
],
"Solo yo puedo cambiarlo": [
"Nik bakarrik alda dezaket",
"Només jo el puc canviar",
"Só eu podo cambialo",
"Only I can change it"
],
"Es un plan en vivo de solo lectura: guárdalo y verás los cambios de quien lo creó.": [
"Irakurtzeko soilik den zuzeneko plana da: gorde eta sortzailearen aldaketak ikusiko dituzu.",
"És un pla en directe només de lectura: desa'l i veuràs els canvis de qui l'ha creat.",
"É un plan en vivo só de lectura: gárdao e verás os cambios de quen o creou.",
"This is a read-only live plan: save it to see the creator's changes."
],
"Solo tú puedes cambiarlo: los demás lo ven y les llegan tus cambios.": [
"Zuk bakarrik alda dezakezu: besteek ikusten dute eta zure aldaketak iristen zaizkie.",
"Només tu el pots canviar: els altres el veuen i els arriben els teus canvis.",
"Só ti podes cambialo: os demais véno e chéganlles os teus cambios.",
"Only you can change it: others can see it and get your changes."
],
"Solo lectura: quien lo creó no permite cambios. Pulsa «Hacer mi copia» para tener tu versión.": [
"Irakurtzeko soilik: sortzaileak ez du aldaketarik onartzen. Sakatu «Egin nire kopia» zure bertsioa izateko.",
"Només lectura: qui l'ha creat no permet canvis. Prem «Fes la meva còpia» per tenir la teva versió.",
"Só lectura: quen o creou non permite cambios. Preme «Facer a miña copia» para ter a túa versión.",
"Read-only: the creator doesn't allow changes. Tap «Make my copy» to get your own version."
],
"Hacer mi copia": [
"Egin nire kopia",
"Fes la meva còpia",
"Facer a miña copia",
"Make my copy"
],
"Bloqueado": [
"Blokeatuta",
"Bloquejat",
"Bloqueado",
"Locked"
],
"Solo lectura": [
"Irakurtzeko soilik",
"Només lectura",
"Só lectura",
"Read-only"
],
"Bloqueado: solo tú puedes cambiarlo": [
"Blokeatuta: zuk bakarrik alda dezakezu",
"Bloquejat: només tu el pots canviar",
"Bloqueado: só ti podes cambialo",
"Locked: only you can change it"
],
"Desbloqueado: quien tenga el enlace puede cambiarlo": [
"Desblokeatuta: esteka duenak alda dezake",
"Desbloquejat: qui tingui l'enllaç el pot canviar",
"Desbloqueado: quen teña a ligazón pode cambialo",
"Unlocked: anyone with the link can change it"
],
"Solo quien creó el plan puede bloquearlo": [
"Plana sortu zuenak bakarrik blokea dezake",
"Només qui va crear el pla el pot bloquejar",
"Só quen creou o plan pode bloquealo",
"Only the plan's creator can lock it"
],
"No se ha podido cambiar. Prueba en un rato.": [
"Ezin izan da aldatu. Saiatu geroago.",
"No s'ha pogut canviar. Prova-ho d'aquí a una estona.",
"Non se puido cambiar. Proba nun anaco.",
"Couldn't change it. Try again in a while."
],
"«{p}» es de solo lectura: no se han guardado tus cambios": [
"«{p}» irakurtzeko soilik da: ez dira zure aldaketak gorde",
"«{p}» és només de lectura: no s'han desat els teus canvis",
"«{p}» é só de lectura: non se gardaron os teus cambios",
"«{p}» is read-only: your changes weren't saved"
],
"🔒 «{p}» ahora es de solo lectura": [
"🔒 «{p}» orain irakurtzeko soilik da",
"🔒 «{p}» ara és només de lectura",
"🔒 «{p}» agora é só de lectura",
"🔒 «{p}» is now read-only"
],
"«{p}» se puede volver a editar": [
"«{p}» berriro edita daiteke",
"«{p}» es pot tornar a editar",
"«{p}» pódese volver editar",
"«{p}» can be edited again"
],
"Al compartirlo, solo tú podrás cambiarlo": [
"Partekatzean, zuk bakarrik aldatu ahal izango duzu",
"Quan el comparteixis, només tu el podràs canviar",
"Ao compartilo, só ti poderás cambialo",
"Once shared, only you will be able to change it"
],
"Al compartirlo, quien tenga el enlace podrá cambiarlo": [
"Partekatzean, esteka duenak aldatu ahal izango du",
"Quan el comparteixis, qui tingui l'enllaç el podrà canviar",
"Ao compartilo, quen teña a ligazón poderá cambialo",
"Once shared, anyone with the link will be able to change it"
],
"Se compartirá bloqueado": [
"Blokeatuta partekatuko da",
"Es compartirà bloquejat",
"Compartirase bloqueado",
"Will be shared locked"
],
"Hora de fin": [
"Amaiera-ordua",
"Hora de fi",
"Hora de fin",
"End time"
],
"Hora de fin del plan propio": [
"Plan propioaren amaiera-ordua",
"Hora de fi del pla propi",
"Hora de fin do plan propio",
"Own plan end time"
],
"Empieza antes de que acabe el anterior ({h})": [
"Aurrekoa amaitu baino lehen hasten da ({h})",
"Comença abans que acabi l'anterior ({h})",
"Comeza antes de que remate o anterior ({h})",
"Starts before the previous one ends ({h})"
],
"Pon también la hora de inicio": [
"Jarri hasiera-ordua ere",
"Posa també l'hora d'inici",
"Pon tamén a hora de inicio",
"Add the start time too"
],
"Tu cuenta": [
"Zure kontua",
"El teu compte",
"A túa conta",
"Your account"
],
"Tu cuenta y copia en la nube": [
"Zure kontua eta hodeiko kopia",
"El teu compte i còpia al núvol",
"A túa conta e copia na nube",
"Your account and cloud backup"
],
"Versiones anteriores": [
"Aurreko bertsioak",
"Versions anteriors",
"Versións anteriores",
"Previous versions"
],
"Activar la copia en la nube": [
"Aktibatu hodeiko kopia",
"Activa la còpia al núvol",
"Activar a copia na nube",
"Turn on cloud backup"
],
"Ahora": [
"Orain",
"Ara",
"Agora",
"Now"
],
"Borrar mi copia en la nube": [
"Ezabatu nire hodeiko kopia",
"Esborra la meva còpia al núvol",
"Borrar a miña copia na nube",
"Delete my cloud backup"
],
"Borrar mi cuenta y mis datos": [
"Ezabatu nire kontua eta datuak",
"Esborra el meu compte i les meves dades",
"Borrar a miña conta e os meus datos",
"Delete my account and data"
],
"Cambios pendientes de guardar": [
"Gordetzeko dauden aldaketak",
"Canvis pendents de desar",
"Cambios pendentes de gardar",
"Changes waiting to be saved"
],
"Cargando…": [
"Kargatzen…",
"Carregant…",
"Cargando…",
"Loading…"
],
"Cerrar sesión en este dispositivo": [
"Itxi saioa gailu honetan",
"Tanca la sessió en aquest dispositiu",
"Pechar sesión neste dispositivo",
"Sign out on this device"
],
"Copia en la nube desactivada": [
"Hodeiko kopia desaktibatuta",
"Còpia al núvol desactivada",
"Copia na nube desactivada",
"Cloud backup is off"
],
"Cuenta borrada": [
"Kontua ezabatu da",
"Compte esborrat",
"Conta borrada",
"Account deleted"
],
"Cómo guardamos tus datos": [
"Nola gordetzen ditugun zure datuak",
"Com desem les teves dades",
"Como gardamos os teus datos",
"How we store your data"
],
"El enlace no es válido o ha caducado. Pide otro desde «Tu cuenta».": [
"Esteka ez da baliozkoa edo iraungi egin da. Eskatu beste bat «Zure kontua» atalean.",
"L'enllaç no és vàlid o ha caducat. Demana'n un altre des de «El teu compte».",
"A ligazón non é válida ou caducou. Pide outra desde «A túa conta».",
"The link isn't valid or has expired. Ask for a new one from «Your account»."
],
"Entrar": [
"Sartu",
"Entra",
"Entrar",
"Sign in"
],
"Enviar": [
"Bidali",
"Envia",
"Enviar",
"Send"
],
"Escribe tu correo y te mandamos un enlace y un código para entrar. Así tus planes, favoritos y preferencias te siguen a cualquier móvil.": [
"Idatzi zure posta elektronikoa eta sartzeko esteka eta kode bat bidaliko dizugu. Horrela, zure planak, gogokoak eta hobespenak edozein mugikorretan izango dituzu.",
"Escriu el teu correu i t'enviarem un enllaç i un codi per entrar. Així els teus plans, preferits i preferències et segueixen a qualsevol mòbil.",
"Escribe o teu correo e mandámosche unha ligazón e un código para entrar. Así os teus plans, favoritos e preferencias acompáñante en calquera móbil.",
"Enter your email and we'll send you a link and a code to sign in. Your plans, favourites and preferences will follow you to any phone."
],
"Ese correo no parece válido": [
"Posta elektroniko hori ez dirudi baliozkoa",
"Aquest correu no sembla vàlid",
"Ese correo non parece válido",
"That email doesn't look valid"
],
"Ese código no es correcto o ha caducado": [
"Kode hori ez da zuzena edo iraungi egin da",
"Aquest codi no és correcte o ha caducat",
"Ese código non é correcto ou caducou",
"That code is wrong or has expired"
],
"Guardado en la nube": [
"Hodeian gordeta",
"Desat al núvol",
"Gardado na nube",
"Saved in the cloud"
],
"Guardado en la nube a las {h}": [
"Hodeian gordeta ({h})",
"Desat al núvol a les {h}",
"Gardado na nube ás {h}",
"Saved in the cloud at {h}"
],
"Guardando en la nube…": [
"Hodeian gordetzen…",
"Desant al núvol…",
"Gardando na nube…",
"Saving to the cloud…"
],
"Has entrado como": [
"Honela sartu zara:",
"Has entrat com a",
"Entraches como",
"Signed in as"
],
"Hay cambios que aún no se han guardado en la nube y se perderían. ¿Cerrar sesión igualmente?": [
"Oraindik hodeian gorde ez diren aldaketak daude eta galdu egingo lirateke. Saioa itxi hala ere?",
"Hi ha canvis que encara no s'han desat al núvol i es perdrien. Vols tancar la sessió igualment?",
"Hai cambios que aínda non se gardaron na nube e perderíanse. Pechar sesión igualmente?",
"Some changes haven't been saved to the cloud yet and would be lost. Sign out anyway?"
],
"Los planes que borras se guardan aquí 30 días.": [
"Ezabatzen dituzun planak 30 egunez gordetzen dira hemen.",
"Els plans que esborres es guarden aquí 30 dies.",
"Os plans que borras gárdanse aquí 30 días.",
"Plans you delete are kept here for 30 days."
],
"Necesitas conexión para ver las versiones anteriores": [
"Konexioa behar duzu aurreko bertsioak ikusteko",
"Necessites connexió per veure les versions anteriors",
"Necesitas conexión para ver as versións anteriores",
"You need a connection to see previous versions"
],
"No se ha podido borrar. Prueba en un rato.": [
"Ezin izan da ezabatu. Saiatu berriro geroago.",
"No s'ha pogut esborrar. Torna-ho a provar d'aquí a una estona.",
"Non se puido borrar. Proba nun anaco.",
"Couldn't delete it. Try again in a while."
],
"No se ha podido enviar el correo. Prueba en un rato.": [
"Ezin izan da mezua bidali. Saiatu berriro geroago.",
"No s'ha pogut enviar el correu. Torna-ho a provar d'aquí a una estona.",
"Non se puido enviar o correo. Proba nun anaco.",
"Couldn't send the email. Try again in a while."
],
"No se ha podido guardar en la nube. Se reintentará.": [
"Ezin izan da hodeian gorde. Berriro saiatuko da.",
"No s'ha pogut desar al núvol. Es tornarà a provar.",
"Non se puido gardar na nube. Volverase intentar.",
"Couldn't save to the cloud. It will try again."
],
"No se ha podido recuperar. Prueba en un rato.": [
"Ezin izan da berreskuratu. Saiatu berriro geroago.",
"No s'ha pogut recuperar. Torna-ho a provar d'aquí a una estona.",
"Non se puido recuperar. Proba nun anaco.",
"Couldn't restore it. Try again in a while."
],
"Papelera": [
"Zakarrontzia",
"Paperera",
"Papeleira",
"Bin"
],
"Plan recuperado": [
"Plana berreskuratu da",
"Pla recuperat",
"Plan recuperado",
"Plan restored"
],
"Recuperar": [
"Berreskuratu",
"Recupera",
"Recuperar",
"Restore"
],
"Restaurar": [
"Leheneratu",
"Restaura",
"Restaurar",
"Restore"
],
"Restaurar crea una versión nueva: no se borra ninguna.": [
"Leheneratzean bertsio berri bat sortzen da: ez da bat ere ezabatzen.",
"Restaurar crea una versió nova: no se n'esborra cap.",
"Restaurar crea unha versión nova: non se borra ningunha.",
"Restoring creates a new version: none are deleted."
],
"Se han juntado cambios hechos en otro dispositivo": [
"Beste gailu batean egindako aldaketak batu dira",
"S'han ajuntat canvis fets en un altre dispositiu",
"Xuntáronse cambios feitos noutro dispositivo",
"Changes made on another device have been merged"
],
"Sesión cerrada en este dispositivo": [
"Saioa itxi da gailu honetan",
"Sessió tancada en aquest dispositiu",
"Sesión pechada neste dispositivo",
"Signed out on this device"
],
"Sin conexión: se guardará en la nube al volver": [
"Konexiorik gabe: hodeian gordeko da konexioa itzultzean",
"Sense connexió: es desarà al núvol quan torni",
"Sen conexión: gardarase na nube ao volver",
"Offline: it will be saved to the cloud when you're back online"
],
"Sincronizar ahora": [
"Sinkronizatu orain",
"Sincronitza ara",
"Sincronizar agora",
"Sync now"
],
"Te hemos enviado un correo a {e}. Abre el enlace en este dispositivo o escribe aquí el código:": [
"Mezu bat bidali dizugu helbide honetara: {e}. Ireki esteka gailu honetan edo idatzi kodea hemen:",
"T'hem enviat un correu a {e}. Obre l'enllaç en aquest dispositiu o escriu aquí el codi:",
"Enviámosche un correo a {e}. Abre a ligazón neste dispositivo ou escribe aquí o código:",
"We've sent an email to {e}. Open the link on this device or enter the code here:"
],
"Tu correo": [
"Zure posta elektronikoa",
"El teu correu",
"O teu correo",
"Your email"
],
"Tus planes en todos tus móviles": [
"Zure planak zure mugikor guztietan",
"Els teus plans a tots els teus mòbils",
"Os teus plans en todos os teus móbiles",
"Your plans on all your phones"
],
"Tus planes se guardan en este navegador": [
"Zure planak nabigatzaile honetan gordetzen dira",
"Els teus plans es desen en aquest navegador",
"Os teus plans gárdanse neste navegador",
"Your plans are saved in this browser"
],
"Tus planes solo se guardan en este navegador.": [
"Zure planak nabigatzaile honetan bakarrik gordetzen dira.",
"Els teus plans només es desen en aquest navegador.",
"Os teus plans só se gardan neste navegador.",
"Your plans are only saved in this browser."
],
"Tus planes, favoritos y preferencias se guardan en tu cuenta. Entra con este correo en otro móvil o navegador y los tendrás allí.": [
"Zure planak, gogokoak eta hobespenak zure kontuan gordetzen dira. Sartu posta elektroniko honekin beste mugikor edo nabigatzaile batean eta han izango dituzu.",
"Els teus plans, preferits i preferències es desen al teu compte. Entra amb aquest correu en un altre mòbil o navegador i els tindràs allà.",
"Os teus plans, favoritos e preferencias gárdanse na túa conta. Entra con este correo noutro móbil ou navegador e terás todo alí.",
"Your plans, favourites and preferences are saved in your account. Sign in with this email on another phone or browser and you'll have them there."
],
"Usar otro correo": [
"Erabili beste posta elektroniko bat",
"Fes servir un altre correu",
"Usar outro correo",
"Use another email"
],
"Versiones anteriores de «{p}»": [
"«{p}» planaren aurreko bertsioak",
"Versions anteriors de «{p}»",
"Versións anteriores de «{p}»",
"Previous versions of «{p}»"
],
"Versión restaurada": [
"Bertsioa leheneratu da",
"Versió restaurada",
"Versión restaurada",
"Version restored"
],
"Vuelve a entrar con tu correo para sincronizar": [
"Sartu berriro zure posta elektronikoarekin sinkronizatzeko",
"Torna a entrar amb el teu correu per sincronitzar",
"Volve entrar co teu correo para sincronizar",
"Sign in again with your email to sync"
],
"Ya está: tus planes están en tu cuenta": [
"Eginda: zure planak zure kontuan daude",
"Fet: els teus plans són al teu compte",
"Feito: os teus plans están na túa conta",
"Done: your plans are in your account"
],
"Ya tienes una copia en la nube ligada a este navegador. Añade tu correo para no perderla si cambias de móvil o borras los datos, y para usarla en otros dispositivos.": [
"Nabigatzaile honi lotutako hodeiko kopia bat duzu jada. Gehitu zure posta elektronikoa mugikorrez aldatzen baduzu edo datuak ezabatzen badituzu ez galtzeko, eta beste gailu batzuetan erabiltzeko.",
"Ja tens una còpia al núvol lligada a aquest navegador. Afegeix el teu correu per no perdre-la si canvies de mòbil o esborres les dades, i per fer-la servir en altres dispositius.",
"Xa tes unha copia na nube ligada a este navegador. Engade o teu correo para non perdela se cambias de móbil ou borras os datos, e para usala noutros dispositivos.",
"You already have a cloud backup tied to this browser. Add your email so you don't lose it if you change phones or clear your data, and to use it on other devices."
],
"borrado": [
"ezabatuta",
"esborrat",
"borrado",
"deleted"
],
"¿Borrar tu cuenta? Se borran para siempre tus planes, favoritos y preferencias, en la nube y en este dispositivo.": [
"Zure kontua ezabatu? Zure planak, gogokoak eta hobespenak betiko ezabatuko dira, hodeian eta gailu honetan.",
"Vols esborrar el teu compte? S'esborraran per sempre els teus plans, preferits i preferències, al núvol i en aquest dispositiu.",
"Borrar a túa conta? Bórranse para sempre os teus plans, favoritos e preferencias, na nube e neste dispositivo.",
"Delete your account? Your plans, favourites and preferences will be deleted for good, in the cloud and on this device."
],
"¿Cerrar sesión? Tus planes siguen en tu cuenta y se quitan de este dispositivo.": [
"Saioa itxi? Zure planak zure kontuan jarraituko dute eta gailu honetatik kenduko dira.",
"Vols tancar la sessió? Els teus plans continuen al teu compte i es treuen d'aquest dispositiu.",
"Pechar sesión? Os teus plans seguen na túa conta e quítanse deste dispositivo.",
"Sign out? Your plans stay in your account and are removed from this device."
],
"Úsalos en otro móvil": [
"Erabili beste mugikor batean",
"Fes-los servir en un altre mòbil",
"Úsaos noutro móbil",
"Use them on another phone"
],
"La copia en la nube no está disponible ahora": [
"Hodeiko kopia ez dago erabilgarri orain",
"La còpia al núvol no està disponible ara",
"A copia na nube non está dispoñible agora",
"Cloud backup isn't available right now"
],
"La copia en la nube no está disponible ahora. Tus planes siguen en este navegador.": [
"Hodeiko kopia ez dago erabilgarri orain. Zure planak nabigatzaile honetan jarraitzen dute.",
"La còpia al núvol no està disponible ara. Els teus plans continuen en aquest navegador.",
"A copia na nube non está dispoñible agora. Os teus plans seguen neste navegador.",
"Cloud backup isn't available right now. Your plans are still in this browser."
],
"Guarda tus planes en la nube": [
"Gorde zure planak hodeian",
"Desa els teus plans al núvol",
"Garda os teus plans na nube",
"Save your plans to the cloud"
],
"Ahora tus planes, favoritos y preferencias solo están en este navegador. Activa la copia en la nube para no perderlos si cambias de móvil y, con tu correo, usarlos en otros.": [
"Orain zure planak, gogokoak eta hobespenak nabigatzaile honetan bakarrik daude. Aktibatu hodeiko kopia mugikorrez aldatzen baduzu ez galtzeko eta, zure posta elektronikoarekin, beste batzuetan erabiltzeko.",
"Ara els teus plans, preferits i preferències només són en aquest navegador. Activa la còpia al núvol per no perdre'ls si canvies de mòbil i, amb el teu correu, fer-los servir en altres.",
"Agora os teus plans, favoritos e preferencias só están neste navegador. Activa a copia na nube para non perdelos se cambias de móbil e, co teu correo, usalos noutros.",
"Right now your plans, favourites and preferences are only in this browser. Turn on cloud backup so you don't lose them if you change phones and, with your email, use them on other devices."
],
"¿Ya la tienes en otro móvil? Entra con tu correo:": [
"Beste mugikor batean baduzu jada? Sartu zure posta elektronikoarekin:",
"Ja la tens en un altre mòbil? Entra amb el teu correu:",
"Xa a tes noutro móbil? Entra co teu correo:",
"Already using it on another phone? Sign in with your email:"
],
"Copia en la nube activada": [
"Hodeiko kopia aktibatuta",
"Còpia al núvol activada",
"Copia na nube activada",
"Cloud backup turned on"
],
"Necesitas conexión para activarla": [
"Konexioa behar duzu aktibatzeko",
"Necessites connexió per activar-la",
"Necesitas conexión para activala",
"You need a connection to turn it on"
],
"«{p}» no se ha podido guardar en la nube. Tus cambios siguen en este dispositivo.": [
"Ezin izan da «{p}» hodeian gorde. Zure aldaketak gailu honetan jarraitzen dute.",
"No s'ha pogut desar «{p}» al núvol. Els teus canvis continuen en aquest dispositiu.",
"Non se puido gardar «{p}» na nube. Os teus cambios seguen neste dispositivo.",
"“{p}” couldn't be saved to the cloud. Your changes are still on this device."
],
"«{p}» no cabe al juntar los cambios de tus dispositivos: como mucho {i} planes y {o} planes propios. Quita alguno y se guardará.": [
"«{p}» ez da sartzen zure gailuetako aldaketak batzean: gehienez {i} plan eta {o} plan propio. Kendu batzuk eta gordeko da.",
"«{p}» no hi cap en ajuntar els canvis dels teus dispositius: com a màxim {i} plans i {o} plans propis. Treu-ne algun i es desarà.",
"«{p}» non cabe ao xuntar os cambios dos teus dispositivos: como moito {i} plans e {o} plans propios. Quita algún e gardarase.",
"“{p}” doesn't fit when combining the changes from your devices: at most {i} plans and {o} own plans. Remove some and it will be saved."
],
"«{p}» ya tiene {n} planes: crea otro plan para seguir": [
"«{p}»-k {n} plan ditu jada: sortu beste plan bat jarraitzeko",
"«{p}» ja té {n} plans: crea un altre pla per continuar",
"«{p}» xa ten {n} plans: crea outro plan para seguir",
"“{p}” already has {n} plans: create another plan to keep going"
],
"«{p}» ya tiene {n} planes propios: crea otro plan para seguir": [
"«{p}»-k {n} plan propio ditu jada: sortu beste plan bat jarraitzeko",
"«{p}» ja té {n} plans propis: crea un altre pla per continuar",
"«{p}» xa ten {n} plans propios: crea outro plan para seguir",
"“{p}” already has {n} own plans: create another plan to keep going"
],
"Este plan tiene {a} planes y {b} planes propios, y caben como mucho {i} y {o}. No se ha borrado nada: quita lo que sobre para guardarlo en la nube, compartirlo y añadir más.": [
"Plan honek {a} plan eta {b} plan propio ditu, eta gehienez {i} eta {o} sartzen dira. Ez da ezer ezabatu: kendu soberan dagoena hodeian gordetzeko, partekatzeko eta gehiago gehitzeko.",
"Aquest pla té {a} plans i {b} plans propis, i n'hi caben com a màxim {i} i {o}. No s'ha esborrat res: treu el que sobri per desar-lo al núvol, compartir-lo i afegir-ne més.",
"Este plan ten {a} plans e {b} plans propios, e caben como moito {i} e {o}. Non se borrou nada: quita o que sobre para gardalo na nube, compartilo e engadir máis.",
"This plan has {a} plans and {b} own plans, and at most {i} and {o} fit. Nothing has been deleted: remove what's left over to save it to the cloud, share it and add more."
],
"«{p}» tiene más de lo que cabe en la nube (como mucho {i} planes y {o} planes propios): quita lo que sobre y se guardará.": [
"«{p}»-k hodeian sartzen dena baino gehiago du (gehienez {i} plan eta {o} plan propio): kendu soberan dagoena eta gordeko da.",
"«{p}» té més del que cap al núvol (com a màxim {i} plans i {o} plans propis): treu el que sobri i es desarà.",
"«{p}» ten máis do que cabe na nube (como moito {i} plans e {o} plans propios): quita o que sobre e gardarase.",
"“{p}” has more than fits in the cloud (at most {i} plans and {o} own plans): remove what's left over and it will be saved."
],
"1 propio": [
"1 propio",
"1 propi",
"1 propio",
"1 own"
],
"{n} propios": [
"{n} propio",
"{n} propis",
"{n} propios",
"{n} own"
],
"A las {a}": [
"{a}etan",
"A les {a}",
"Ás {a}",
"At {a}"
],
"Cambiar": [
"Aldatu",
"Canvia",
"Cambiar",
"Change"
],
"Cambiar a otro día": [
"Beste egun batera aldatu",
"Canvia a un altre dia",
"Cambiar a outro día",
"Move to another day"
],
"Cambiar de día": [
"Eguna aldatu",
"Canvia de dia",
"Cambiar de día",
"Change day"
],
"Copiado 1 plan propio al {d}": [
"Plan propio 1 kopiatu da: {d}",
"S'ha copiat 1 pla propi al {d}",
"Copiouse 1 plan propio ao {d}",
"1 own plan copied to {d}"
],
"Copiados {n} planes propios al {d}": [
"{n} plan propio kopiatu dira: {d}",
"S'han copiat {n} plans propis al {d}",
"Copiáronse {n} plans propios ao {d}",
"{n} own plans copied to {d}"
],
"Copiar": [
"Kopiatu",
"Copia",
"Copiar",
"Copy"
],
"Copiar tu plan propio de este día al": [
"Egun honetako zure plan propioa kopiatu egun honetara:",
"Copia el teu pla propi d'aquest dia al",
"Copiar o teu plan propio deste día ao",
"Copy your own plan from this day to"
],
"Copiar tus {n} planes propios de este día al": [
"Egun honetako zure {n} plan propioak kopiatu egun honetara:",
"Copia els teus {n} plans propis d'aquest dia al",
"Copiar os teus {n} plans propios deste día ao",
"Copy your {n} own plans from this day to"
],
"De {a} a {b}": [
"{a}etatik {b}etara",
"De {a} a {b}",
"De {a} a {b}",
"From {a} to {b}"
],
"Del {a} al {b}": [
"{a} - {b}",
"Del {a} al {b}",
"Do {a} ao {b}",
"From {a} to {b}"
],
"Desde las {a}; el último empieza a las {b}": [
"{a}etatik aurrera; azkena {b}etan hasten da",
"Des de les {a}; l'últim comença a les {b}",
"Desde as {a}; o último comeza ás {b}",
"From {a}; the last one starts at {b}"
],
"Duplicar día": [
"Eguna bikoiztu",
"Duplica el dia",
"Duplicar día",
"Duplicate day"
],
"Días del plan": [
"Planaren egunak",
"Dies del pla",
"Días do plan",
"Days of the plan"
],
"Elige otro día": [
"Aukeratu beste egun bat",
"Tria un altre dia",
"Escolle outro día",
"Choose another day"
],
"Ese día no hay «{t}»": [
"Egun horretan ez dago «{t}»",
"Aquest dia no hi ha «{t}»",
"Ese día non hai «{t}»",
"«{t}» isn't on that day"
],
"Hay avisos": [
"Oharrak daude",
"Hi ha avisos",
"Hai avisos",
"There are warnings"
],
"Libre": [
"Libre",
"Lliure",
"Libre",
"Free"
],
"Los planes de la agenda no se copian: cada uno va una vez en cada plan.": [
"Agendako planak ez dira kopiatzen: bakoitza behin doa plan bakoitzean.",
"Els plans de l'agenda no es copien: cadascun va una vegada a cada pla.",
"Os plans da axenda non se copian: cada un vai unha vez en cada plan.",
"Plans from the listings aren't copied: each one goes once per plan."
],
"Los planes de la agenda solo traen la hora de inicio: no sabemos cuánto duran. Los huecos libres exactos salen tras tus planes propios con «Hasta».": [
"Agendako planek hasiera-ordua baino ez dute: ez dakigu zenbat irauten duten. Tarte libre zehatzak «Noiz arte» duten zure plan propioen ondoren agertzen dira.",
"Els plans de l'agenda només porten l'hora d'inici: no sabem quant duren. Els buits lliures exactes surten després dels teus plans propis amb «Fins a».",
"Os plans da axenda só traen a hora de inicio: non sabemos canto duran. Os ocos libres exactos saen tras os teus plans propios con «Ata».",
"Plans from the listings only have a start time: we don't know how long they last. Exact free gaps show after your own plans with «To»."
],
"No caben: «{p}» tendría {n} planes propios y el máximo es {m}. No se ha copiado nada.": [
"Ez dira sartzen: «{p}» planak {n} plan propio izango lituzke eta gehienez {m} dira. Ez da ezer kopiatu.",
"No hi caben: «{p}» tindria {n} plans propis i el màxim és {m}. No s'ha copiat res.",
"Non caben: «{p}» tería {n} plans propios e o máximo é {m}. Non se copiou nada.",
"They don't fit: «{p}» would have {n} own plans and the maximum is {m}. Nothing was copied."
],
"No da tiempo a llegar a pie: {n} min entre uno y otro y unos {w} min andando": [
"Ez dago oinez iristeko denborarik: {n} min batetik bestera eta oinez {w} min inguru",
"No dona temps d'arribar a peu: {n} min entre l'un i l'altre i uns {w} min caminant",
"Non dá tempo a chegar a pé: {n} min entre un e outro e uns {w} min camiñando",
"No time to get there on foot: {n} min between them and about a {w} min walk"
],
"Pasado al {d}": [
"Hona aldatuta: {d}",
"Passat al {d}",
"Pasado ao {d}",
"Moved to {d}"
],
"Sin hora: todo el día": [
"Ordurik gabe: egun osoa",
"Sense hora: tot el dia",
"Sen hora: todo o día",
"No time: all day"
],
"{d} hasta el siguiente": [
"{d} hurrengora arte",
"{d} fins al següent",
"{d} ata o seguinte",
"{d} until the next one"
],
"{d} libres": [
"{d} libre",
"{d} lliures",
"{d} libres",
"{d} free"
],
"{n} días libres": [
"{n} egun libre",
"{n} dies lliures",
"{n} días libres",
"{n} free days"
],
"{n} h": [
"{n} h",
"{n} h",
"{n} h",
"{n} h"
],
"{n} min": [
"{n} min",
"{n} min",
"{n} min",
"{n} min"
],
"Desde las {a}; al menos hasta las {b}": [
"{a}etatik aurrera; gutxienez {b} arte",
"Des de les {a}; com a mínim fins a les {b}",
"Desde as {a}; polo menos ata as {b}",
"From {a}; until at least {b}"
],
"1 sin hora": [
"1 ordurik gabe",
"1 sense hora",
"1 sen hora",
"1 with no time"
],
"{n} sin hora": [
"{n} ordurik gabe",
"{n} sense hora",
"{n} sen hora",
"{n} with no time"
],
"Empieza antes de que acabe «{p}» ({h})": [
"«{p}» amaitu baino lehen hasten da ({h})",
"Comença abans que acabi «{p}» ({h})",
"Comeza antes de que remate «{p}» ({h})",
"Starts before «{p}» ends ({h})"
],
"Más fechas": [
"Data gehiago",
"Més dates",
"Máis datas",
"More dates"
],
"Menos fechas": [
"Data gutxiago",
"Menys dates",
"Menos datas",
"Fewer dates"
],
"Hazme un plan": [
"Egidazu plan bat",
"Fes-me un pla",
"Faime un plan",
"Make me a plan"
],
"Dinos dónde, cuándo y con quién: armamos el día con planes de la agenda que encajan en horario y distancia.": [
"Esan non, noiz eta norekin: agendako planekin osatuko dugu eguna, ordutegian eta distantzian bat datozenekin.",
"Digues-nos on, quan i amb qui: muntem el dia amb plans de l'agenda que encaixen en horari i distància.",
"Dinos onde, cando e con quen: armamos o día con plans da axenda que encaixan en horario e distancia.",
"Tell us where, when and who with: we'll build your day from agenda plans that fit in time and distance."
],
"Mañana": [
"Bihar",
"Demà",
"Mañá",
"Tomorrow"
],
"Este finde": [
"Asteburu honetan",
"Aquest cap de setmana",
"Esta fin de semana",
"This weekend"
],
"Con quién": [
"Norekin",
"Amb qui",
"Con quen",
"Who with"
],
"En familia": [
"Familian",
"En família",
"En familia",
"With family"
],
"En pareja": [
"Bikotean",
"En parella",
"En parella",
"As a couple"
],
"Con amigos": [
"Lagunekin",
"Amb amics",
"Con amigos",
"With friends"
],
"Por mi cuenta": [
"Nire kabuz",
"Pel meu compte",
"Pola miña conta",
"On my own"
],
"Ritmo": [
"Erritmoa",
"Ritme",
"Ritmo",
"Pace"
],
"Tranquilo · 2": [
"Lasai · 2",
"Tranquil · 2",
"Tranquilo · 2",
"Relaxed · 2"
],
"Normal · 3": [
"Normala · 3",
"Normal · 3",
"Normal · 3",
"Normal · 3"
],
"A tope · 4": [
"Bete-betean · 4",
"A fons · 4",
"A tope · 4",
"Full on · 4"
],
"Entradas por persona y día": [
"Sarrerak pertsonako eta eguneko",
"Entrades per persona i dia",
"Entradas por persoa e día",
"Tickets per person per day"
],
"Contamos el precio más alto de cada rango. Excluimos tarifas sin máximo claro.": [
"Tarte bakoitzeko preziorik altuena hartzen dugu. Gehieneko prezio argirik gabeko tarifak baztertzen ditugu.",
"Comptem el preu més alt de cada interval. Excloem tarifes sense un màxim clar.",
"Contamos o prezo máis alto de cada intervalo. Excluímos tarifas sen máximo claro.",
"We use the highest price in each range and exclude prices without a clear maximum."
],
"Solo con fecha y hora concretas": [
"Data eta ordu zehatzak dituztenak soilik",
"Només amb data i hora concretes",
"Só con data e hora concretas",
"Only with a specific date and time"
],
"Faltan precios para calcular el total.": [
"Prezio batzuk falta dira guztizkoa kalkulatzeko.",
"Falten preus per calcular el total.",
"Faltan prezos para calcular o total.",
"Some prices are missing. Total unavailable."
],
"Entradas por persona: hasta {x}": [
"Sarrerak pertsonako: {x} arte",
"Entrades per persona: fins a {x}",
"Entradas por persoa: ata {x}",
"Tickets per person: up to {x}"
],
"Hasta {x} de {y} por persona": [
"Gehienez {x}, pertsonako {y} aurrekontutik",
"Fins a {x} de {y} per persona",
"Ata {x} de {y} por persoa",
"Up to {x} of {y} per person"
],
"Según tarifas publicadas. Transporte y extras aparte.": [
"Argitaratutako prezioen arabera. Garraioa eta gehigarriak aparte.",
"Segons les tarifes publicades. Transport i extres a part.",
"Segundo as tarifas publicadas. Transporte e extras á parte.",
"Based on published prices. Transport and extras excluded."
],
"Quitar límite de precio": [
"Kendu prezio-muga",
"Treu el límit de preu",
"Quitar o límite de prezo",
"Remove price limit"
],
"Incluir horarios por confirmar": [
"Sartu baieztatu gabeko ordutegiak",
"Inclou horaris per confirmar",
"Incluír horarios por confirmar",
"Include unconfirmed times"
],
"Tiempo libre ≈ {x}": [
"Denbora librea ≈ {x}",
"Temps lliure ≈ {x}",
"Tempo libre ≈ {x}",
"Free time ≈ {x}"
],
"Solo planes gratis": [
"Doako planak bakarrik",
"Només plans gratuïts",
"Só plans de balde",
"Free plans only"
],
"Armar mi plan": [
"Nire plana osatu",
"Muntar el meu pla",
"Armar o meu plan",
"Build my plan"
],
"A mediodía": [
"Eguerdian",
"Al migdia",
"Ao mediodía",
"Around midday"
],
"De {a} a ≈{b}": [
"{a} – ≈{b}",
"De {a} a ≈{b}",
"De {a} a ≈{b}",
"From {a} to ≈{b}"
],
"Elige dónde": [
"Aukeratu non",
"Tria on",
"Escolle onde",
"Choose where"
],
"Elige un día a partir de hoy": [
"Aukeratu gaurtik aurrerako egun bat",
"Tria un dia a partir d'avui",
"Escolle un día a partir de hoxe",
"Choose a day from today on"
],
"Ese día no hay nada más que encaje sin repetir.": [
"Egun horretan ez dago errepikatu gabe bat datorren beste ezer.",
"Aquell dia no hi ha res més que encaixi sense repetir.",
"Ese día non hai nada máis que encaixe sen repetir.",
"Nothing else fits that day without repeating."
],
"Está varios días en cartel: confirma que hay función ese día": [
"Hainbat egunetan dago kartelean: egiaztatu egun horretan emanaldia dagoela",
"És diversos dies en cartell: confirma que hi ha funció aquell dia",
"Está varios días en cartel: confirma que hai función ese día",
"It runs on several days: check there is a show that day"
],
"Finde": [
"Asteburua",
"Cap de setmana",
"Fin de semana",
"Weekend"
],
"Guardado en «{p}»": [
"«{p}» planean gordeta",
"Desat a «{p}»",
"Gardado en «{p}»",
"Saved to «{p}»"
],
"Incluir planes de pago": [
"Ordaindu beharreko planak ere bai",
"Incloure plans de pagament",
"Incluír plans de pago",
"Include paid plans"
],
"No hemos encontrado planes que encajen en {x} para ese día con lo que has elegido.": [
"Ez dugu aurkitu egun horretarako aukeratu duzunarekin bat datorren planik ({x}).",
"No hem trobat plans que encaixin a {x} per a aquell dia amb el que has triat.",
"Non atopamos plans que encaixen en {x} para ese día co que escolliches.",
"We found no plans in {x} for that day that fit what you chose."
],
"Opción {a} de {b}": [
"{a}. aukera ({b} guztira)",
"Opció {a} de {b}",
"Opción {a} de {b}",
"Option {a} of {b}"
],
"Otra opción": [
"Beste aukera bat",
"Una altra opció",
"Outra opción",
"Another option"
],
"Para ese día hay poco en {x} con lo que has elegido: esto es lo que encaja.": [
"Egun horretarako gutxi dago aukeratu duzunarekin ({x}): hau da bat datorrena.",
"Per a aquell dia hi ha poca cosa a {x} amb el que has triat: això és el que encaixa.",
"Para ese día hai pouco en {x} co que escolliches: isto é o que encaixa.",
"There isn't much in {x} that day for what you chose: this is what fits."
],
"Por la mañana": [
"Goizean",
"Al matí",
"Pola mañá",
"In the morning"
],
"Por la tarde": [
"Arratsaldean",
"A la tarda",
"Pola tarde",
"In the afternoon"
],
"Prueba en:": [
"Saiatu hemen:",
"Prova a:",
"Proba en:",
"Try:"
],
"Sin dirección exacta: mira cómo llegar": [
"Helbide zehatzik gabe: begiratu nola iritsi",
"Sense adreça exacta: mira com arribar-hi",
"Sen enderezo exacto: mira como chegar",
"No exact address: check how to get there"
],
"Sin hora fija (la agenda indica las {h}): mira su horario": [
"Ordu finkorik gabe (agendak {h} dio): begiratu ordutegia",
"Sense hora fixa (l'agenda indica les {h}): mira'n l'horari",
"Sen hora fixa (a axenda indica ás {h}): mira o seu horario",
"No fixed time (the agenda says {h}): check its hours"
],
"Sin hora fija: mira su horario antes de ir": [
"Ordu finkorik gabe: begiratu ordutegia joan aurretik",
"Sense hora fixa: mira'n l'horari abans d'anar-hi",
"Sen hora fixa: mira o seu horario antes de ir",
"No fixed time: check its hours before going"
],
"cerca de ti": [
"zure inguruan",
"a prop teu",
"preto de ti",
"near you"
],
"{n} km a pie": [
"{n} km oinez",
"{n} km a peu",
"{n} km a pé",
"{n} km on foot"
],
"≈ Hora de fin estimada según el tipo de plan: la agenda solo trae la hora de inicio. Los paseos se calculan en línea recta desde la dirección de cada plan.": [
"≈ Amaiera-ordua plan motaren arabera kalkulatua: agendak hasiera-ordua baino ez du ematen. Oinezko ibilbideak plan bakoitzaren helbidetik lerro zuzenean kalkulatzen dira.",
"≈ Hora de final estimada segons el tipus de pla: l'agenda només porta l'hora d'inici. Els passejos es calculen en línia recta des de l'adreça de cada pla.",
"≈ Hora de fin estimada segundo o tipo de plan: a axenda só trae a hora de inicio. Os paseos calcúlanse en liña recta desde o enderezo de cada plan.",
"≈ End time estimated by type of plan: the agenda only gives the start time. Walks are worked out in a straight line from each plan's address."
],
"Para niños": [
"Haurrentzat",
"Per a infants",
"Para nenos",
"For kids"
],
"Solo ese día": [
"Egun horretan bakarrik",
"Només aquell dia",
"Só ese día",
"That day only"
],
"Últimos días": [
"Azken egunak",
"Últims dies",
"Últimos días",
"Last days"
],
"{s} y hasta ≈{b}": [
"{s}, ≈{b} arte",
"{s} i fins a ≈{b}",
"{s} e ata ≈{b}",
"{s} until ≈{b}"
],
"1 ya estaba": [
"1 lehendik zegoen",
"1 ja hi era",
"1 xa estaba",
"1 was already there"
],
"Actividad cambiada": [
"Jarduera aldatuta",
"Activitat canviada",
"Actividade cambiada",
"Activity changed"
],
"Añadido 1 plan a «{p}»": [
"Plan 1 gehitu da «{p}» planera",
"S'ha afegit 1 pla a «{p}»",
"Engadiuse 1 plan a «{p}»",
"1 plan added to «{p}»"
],
"Añadidos {n} planes a «{p}»": [
"{n} plan gehitu dira «{p}» planera",
"S'han afegit {n} plans a «{p}»",
"Engadíronse {n} plans a «{p}»",
"{n} plans added to «{p}»"
],
"Añadir 1 a «{p}»": [
"Gehitu 1 «{p}» planera",
"Afegeix-ne 1 a «{p}»",
"Engadir 1 a «{p}»",
"Add 1 to «{p}»"
],
"Añadir a «{p}»": [
"Gehitu «{p}» planera",
"Afegir a «{p}»",
"Engadir a «{p}»",
"Add to «{p}»"
],
"Añadir {n} a «{p}»": [
"Gehitu {n} «{p}» planera",
"Afegeix-ne {n} a «{p}»",
"Engadir {n} a «{p}»",
"Add {n} to «{p}»"
],
"Cambiar actividad": [
"Aldatu jarduera",
"Canviar activitat",
"Cambiar actividade",
"Change activity"
],
"Cambiar «{t}» por:": [
"Aldatu «{t}» honekin:",
"Canviar «{t}» per:",
"Cambiar «{t}» por:",
"Swap «{t}» for:"
],
"Confirmar cambio": [
"Berretsi aldaketa",
"Confirmar el canvi",
"Confirmar o cambio",
"Confirm change"
],
"Crear un plan nuevo: «{p}»": [
"Sortu plan berri bat: «{p}»",
"Crear un pla nou: «{p}»",
"Crear un plan novo: «{p}»",
"Create a new plan: «{p}»"
],
"El plan ha cambiado mientras tanto: revisa el resumen.": [
"Planak aldaketak izan ditu bitartean: berrikusi laburpena.",
"El pla ha canviat mentrestant: revisa el resum.",
"O plan cambiou mentres tanto: revisa o resumo.",
"The plan changed in the meantime: check the summary."
],
"Elegir otra": [
"Aukeratu beste bat",
"Triar-ne una altra",
"Escoller outra",
"Pick another"
],
"Elegir otro plan": [
"Aukeratu beste plan bat",
"Triar un altre pla",
"Escoller outro plan",
"Pick another plan"
],
"Ese cambio ya no encaja: elige otra": [
"Aldaketa horrek ez du jada bat egiten: aukeratu beste bat",
"Aquest canvi ja no encaixa: tria'n una altra",
"Ese cambio xa non encaixa: escolle outra",
"That change no longer fits: pick another"
],
"Ese plan ya no está o no se puede cambiar.": [
"Plan hori ez dago jada edo ezin da aldatu.",
"Aquest pla ja no hi és o no es pot canviar.",
"Ese plan xa non está ou non se pode cambiar.",
"That plan is gone or can't be changed."
],
"Esta propuesta ya no se puede rehacer: vuelve a armar el plan.": [
"Proposamen hau ezin da berregin: osatu plana berriro.",
"Aquesta proposta ja no es pot refer: torna a muntar el pla.",
"Esta proposta xa non se pode refacer: volve armar o plan.",
"This proposal can't be rebuilt: build the plan again."
],
"Mismo tipo": [
"Mota berekoa",
"Mateix tipus",
"Mesmo tipo",
"Same type"
],
"No caben: el plan tendría {n} planes y el máximo es {m}.": [
"Ez dira sartzen: planak {n} plan izango lituzke eta gehienez {m} dira.",
"No hi caben: el pla tindria {n} plans i el màxim és {m}.",
"Non caben: o plan tería {n} plans e o máximo é {m}.",
"They don't fit: the plan would have {n} plans and the limit is {m}."
],
"No caben: «{p}» tendría {n} planes y el máximo es {m}. No se añadiría nada: crea un plan nuevo o quita alguno.": [
"Ez dira sartzen: «{p}» planak {n} plan izango lituzke eta gehienez {m} dira. Ez litzateke ezer gehituko: sortu plan berri bat edo kendu batzuk.",
"No hi caben: «{p}» tindria {n} plans i el màxim és {m}. No s'afegiria res: crea un pla nou o treu-ne algun.",
"Non caben: «{p}» tería {n} plans e o máximo é {m}. Non se engadiría nada: crea un plan novo ou quita algún.",
"They don't fit: «{p}» would have {n} plans and the limit is {m}. Nothing would be added: create a new plan or remove some."
],
"No hay nada nuevo que añadir a «{p}».": [
"Ez dago ezer berririk «{p}» planera gehitzeko.",
"No hi ha res de nou per afegir a «{p}».",
"Non hai nada novo que engadir a «{p}».",
"There's nothing new to add to «{p}»."
],
"No hay otra actividad que encaje en ese hueco con lo que has elegido ({c}) sin pisarse con las demás. Prueba «Otra opción» o cambia los criterios.": [
"Ez dago tarte horretan aukeratu duzunarekin ({c}) besteekin talka egin gabe bat datorren beste jarduerarik. Probatu «Beste aukera bat» edo aldatu irizpideak.",
"No hi ha cap altra activitat que encaixi en aquest buit amb el que has triat ({c}) sense trepitjar-se amb les altres. Prova «Una altra opció» o canvia els criteris.",
"Non hai outra actividade que encaixe nese oco co que escolliches ({c}) sen pisarse coas demais. Proba «Outra opción» ou cambia os criterios.",
"No other activity fits that slot with what you chose ({c}) without clashing with the rest. Try «Another option» or change the criteria."
],
"No se añaden porque ya no se pueden hacer ese día:": [
"Ez dira gehitzen, egun horretan ezin direlako egin:",
"No s'afegeixen perquè ja no es poden fer aquell dia:",
"Non se engaden porque xa non se poden facer ese día:",
"Not added because they can no longer be done that day:"
],
"No se ha podido guardar en este dispositivo: no se ha creado el plan.": [
"Ezin izan da gailu honetan gorde: ez da plana sortu.",
"No s'ha pogut desar en aquest dispositiu: no s'ha creat el pla.",
"Non se puido gardar neste dispositivo: non se creou o plan.",
"Couldn't save on this device: the plan wasn't created."
],
"No se ha podido guardar en este dispositivo: «{p}» se queda como estaba.": [
"Ezin izan da gailu honetan gorde: «{p}» lehen bezala geratzen da.",
"No s'ha pogut desar en aquest dispositiu: «{p}» es queda com estava.",
"Non se puido gardar neste dispositivo: «{p}» queda como estaba.",
"Couldn't save on this device: «{p}» stays as it was."
],
"Nuevo": [
"Berria",
"Nou",
"Novo",
"New"
],
"O añádelo a uno de tus planes (lo que ya tiene se queda como está):": [
"Edo gehitu zure planetako batera (lehendik duena bere horretan geratzen da):",
"O afegeix-lo a un dels teus plans (el que ja té es queda com està):",
"Ou engádeo a un dos teus plans (o que xa ten queda como está):",
"Or add it to one of your plans (what's already there stays as it is):"
],
"Otro tipo": [
"Beste mota bat",
"Un altre tipus",
"Outro tipo",
"Other type"
],
"Parecido": [
"Antzekoa",
"Semblant",
"Parecido",
"Similar"
],
"Plan que ya no está en la agenda": [
"Agendan jada ez dagoen plana",
"Pla que ja no és a l'agenda",
"Plan que xa non está na axenda",
"Plan no longer in the agenda"
],
"Se añadirá 1 plan:": [
"Plan 1 gehituko da:",
"S'afegirà 1 pla:",
"Engadirase 1 plan:",
"1 plan will be added:"
],
"Se añadirán {n} planes:": [
"{n} plan gehituko dira:",
"S'afegiran {n} plans:",
"Engadiranse {n} plans:",
"{n} plans will be added:"
],
"Vista previa del cambio": [
"Aldaketaren aurrebista",
"Previsualització del canvi",
"Vista previa do cambio",
"Preview of the change"
],
"Volver a la propuesta": [
"Itzuli proposamenera",
"Tornar a la proposta",
"Volver á proposta",
"Back to the proposal"
],
"Ya estaban en el plan (no se duplican):": [
"Lehendik zeuden planean (ez dira bikoizten):",
"Ja eren al pla (no es dupliquen):",
"Xa estaban no plan (non se duplican):",
"Already in the plan (not duplicated):"
],
"está el {d} y se queda ese día": [
"{d}(e)an dago eta egun horretan geratzen da",
"hi és el {d} i es queda aquell dia",
"está o {d} e queda ese día",
"it's on {d} and stays on that day"
],
"mismo día": [
"egun berean",
"mateix dia",
"mesmo día",
"same day"
],
"solo gratis": [
"doakoak bakarrik",
"només gratuïts",
"só de balde",
"free only"
],
"{n} ya estaban": [
"{n} lehendik zeuden",
"{n} ja hi eren",
"{n} xa estaban",
"{n} were already there"
],
"«{a}» por «{b}». Horarios, huecos y paseos ya recalculados; aún no se ha cambiado nada.": [
"«{a}» ordez «{b}». Ordutegiak, tarteak eta ibilbideak birkalkulatuta; oraindik ez da ezer aldatu.",
"«{a}» per «{b}». Horaris, buits i passejos ja recalculats; encara no s'ha canviat res.",
"«{a}» por «{b}». Horarios, ocos e paseos xa recalculados; aínda non se cambiou nada.",
"«{a}» for «{b}». Times, gaps and walks already recalculated; nothing has changed yet."
],
"«{p}» conserva lo que tiene: {a} y {b}, con sus horas y notas.": [
"«{p}» planak duena gordetzen du: {a} eta {b}, beren ordu eta oharrekin.",
"«{p}» conserva el que té: {a} i {b}, amb les seves hores i notes.",
"«{p}» conserva o que ten: {a} e {b}, coas súas horas e notas.",
"«{p}» keeps what it has: {a} and {b}, with their times and notes."
],
"¿Dónde lo guardas?": [
"Non gordeko duzu?",
"On el deses?",
"Onde o gardas?",
"Where do you save it?"
],
"Planes y eventos en España hoy y este fin de semana": [
"Planak eta ekitaldiak Espainian gaur eta asteburu honetan",
"Plans i esdeveniments a Espanya avui i aquest cap de setmana",
"Plans e eventos en España hoxe e esta fin de semana",
"Plans and events in Spain today and this weekend"
],
"Buscando tu ubicación…": [
"Zure kokapena bilatzen…",
"Buscant la teva ubicació…",
"Buscando a túa localización…",
"Finding your location…"
],
"Reintentar": [
"Saiatu berriro",
"Torna-ho a provar",
"Tentar de novo",
"Try again"
],
"Tienes la ubicación bloqueada para Planika en el navegador.": [
"Kokapena blokeatuta duzu Planikarentzat nabigatzailean.",
"Tens la ubicació bloquejada per a Planika al navegador.",
"Tes a localización bloqueada para Planika no navegador.",
"Location is blocked for Planika in your browser."
],
"Tu navegador no permite usar la ubicación.": [
"Zure nabigatzaileak ez du kokapena erabiltzen uzten.",
"El teu navegador no permet fer servir la ubicació.",
"O teu navegador non permite usar a localización.",
"Your browser doesn't allow using your location."
],
"Usando tu ubicación en lugar de «{x}»": [
"Zure kokapena erabiltzen «{x}» ordez",
"Amb la teva ubicació en lloc de «{x}»",
"Usando a túa localización en lugar de «{x}»",
"Using your location instead of “{x}”"
],
"Usando «{x}» en lugar de tu ubicación": [
"«{x}» erabiltzen zure kokapenaren ordez",
"Amb «{x}» en lloc de la teva ubicació",
"Usando «{x}» en lugar da túa localización",
"Using “{x}” instead of your location"
],
"Título original:": [
"Jatorrizko izenburua:",
"Títol original:",
"Título orixinal:",
"Original title:"
],
"Francia": [
"Frantzia",
"França",
"Francia",
"France"
],
"No has dado permiso para usar tu ubicación.": [
"Ez duzu baimenik eman zure kokapena erabiltzeko.",
"No has donat permís per fer servir la teva ubicació.",
"Non deches permiso para usar a túa localización.",
"You haven't allowed access to your location."
],
"Texto en {l}, sin traducir": [
"Testua {l}, itzuli gabe",
"Text en {l}, sense traduir",
"Texto en {l}, sen traducir",
"Text in {l}, not translated"
],
"Título en {l}, sin traducir": [
"Izenburua {l}, itzuli gabe",
"Títol en {l}, sense traduir",
"Título en {l}, sen traducir",
"Title in {l}, not translated"
],
"Descripción en {l}, sin traducir": [
"Deskribapena {l}, itzuli gabe",
"Descripció en {l}, sense traduir",
"Descrición en {l}, sen traducir",
"Description in {l}, not translated"
],
"francés": [
"frantsesez",
"francès",
"francés",
"French"
],
"portugués": [
"portugesez",
"portuguès",
"portugués",
"Portuguese"
],
"italiano": [
"italieraz",
"italià",
"italiano",
"Italian"
],
"alemán": [
"alemanez",
"alemany",
"alemán",
"German"
],
"inglés": [
"ingelesez",
"anglès",
"inglés",
"English"
],
"catalán": [
"katalanez",
"català",
"catalán",
"Catalan"
]
};
  /*END*/
  /*HTML*/
  var H = {
"lead": [
"Aisi planak Espainia osoan: kontzertuak, antzerkia, erakusketak, kirola, azokak eta jaiak, agenda publikoetatik bilduta. Iragazi probintziaren eta plan motaren arabera, begiratu egutegia eta gorde plana zure agendan.",
"Plans d'oci a tot Espanya: concerts, teatre, exposicions, esport, fires i festes recollits d'agendes públiques. Filtra per província i tipus de pla, mira el calendari i desa el pla a la teva agenda.",
"Plans de lecer en toda España: concertos, teatro, exposicións, deporte, feiras e festas recollidos de axendas públicas. Filtra por provincia e tipo de plan, mira o calendario e garda o plan na túa axenda.",
"Leisure plans all over Spain: concerts, theatre, exhibitions, sport, fairs and festivities gathered from public listings. Filter by province and type of plan, check the calendar and save plans to your calendar."
],
"cal_hint": [
"Zenbaki handia egun horretan <strong>hasten</strong> diren planak dira; txikia, martxan jarraitzen dutenak (erakusketak, zikloak…). Sakatu egun bat edo gehiago (ez dute jarraian egon behar) haien planak ikusteko; sakatu berriro kentzeko.",
"El número gran són els plans que <strong>comencen</strong> aquell dia; el petit, els que continuen en curs (exposicions, cicles…). Prem un o més dies (no cal que siguin seguits) per veure'n els plans; torna a prémer per treure'l.",
"O número grande son os plans que <strong>comezan</strong> ese día; o pequeno, os que seguen en curso (exposicións, ciclos…). Preme un ou varios días (non fai falta que sexan seguidos) para ver os seus plans; volve premer para quitalo.",
"The big number is the plans that <strong>start</strong> that day; the small one, those still running (exhibitions, series…). Tap one or more days (they don't need to be consecutive) to see their plans; tap again to remove it."
],
"install_ios": [
"iPhone edo iPadean, <strong>Safari</strong>-tik:",
"A l'iPhone o l'iPad, des de <strong>Safari</strong>:",
"No iPhone ou iPad, desde <strong>Safari</strong>:",
"On iPhone or iPad, in <strong>Safari</strong>:"
],
"install_ios_steps": [
"<li>Sakatu helbidearen ondoko <strong>⋯</strong> eta gero <strong>Partekatu</strong> <span aria-hidden=\"true\">(aurreko bertsioetan, Partekatu botoia: gora begira dagoen gezia duen laukia)</span>.</li><li>Aukeratu <strong>Gehitu hasierako pantailan</strong>.</li><li>Utzi aktibatuta <strong>Ireki web-aplikazio gisa</strong> eta sakatu <strong>Gehitu</strong>. Planika bere ikonoarekin agertuko da, beste aplikazio bat bezala.</li>",
"<li>Prem <strong>⋯</strong> al costat de l'adreça i després <strong>Comparteix</strong> <span aria-hidden=\"true\">(en versions anteriors, el botó Comparteix: el quadrat amb la fletxa cap amunt)</span>.</li><li>Tria <strong>Afegeix a la pantalla d'inici</strong>.</li><li>Deixa activat <strong>Obre com a app web</strong> i prem <strong>Afegeix</strong>. Planika apareixerà amb la seva icona, com una app més.</li>",
"<li>Preme <strong>⋯</strong> xunto ao enderezo e despois <strong>Compartir</strong> <span aria-hidden=\"true\">(en versións anteriores, o botón Compartir: o cadrado coa frecha cara arriba)</span>.</li><li>Escolle <strong>Engadir á pantalla de inicio</strong>.</li><li>Deixa activado <strong>Abrir como app web</strong> e preme <strong>Engadir</strong>. Planika aparecerá coa súa icona, como unha app máis.</li>",
"<li>Tap <strong>⋯</strong> next to the address, then <strong>Share</strong> <span aria-hidden=\"true\">(in older versions, the Share button: the square with an arrow pointing up)</span>.</li><li>Choose <strong>Add to Home Screen</strong>.</li><li>Leave <strong>Open as Web App</strong> on and tap <strong>Add</strong>. Planika will appear with its icon, like any other app.</li>"
],
"install_ios_app": [
"Instagramen barruan zaude? Ireki lehenik orria Safarin (··· menua → «Ireki nabigatzailean»).",
"Ets dins d'Instagram? Obre abans la pàgina a Safari (menú ··· → «Obre al navegador»).",
"Estás dentro de Instagram? Abre antes a páxina en Safari (menú ··· → «Abrir no navegador»).",
"Inside Instagram? Open the page in Safari first (··· menu → «Open in browser»)."
],
"install_other": [
"Ireki nabigatzailearen menua <strong>⋮</strong>, aukeratu <strong>Gehitu hasierako pantailan</strong> (edo <strong>Instalatu aplikazioa</strong>) eta gero <strong>Instalatu</strong>. Planika bere ikonoarekin agertuko da, beste aplikazio bat bezala.",
"Obre el menú del navegador <strong>⋮</strong>, tria <strong>Afegeix a la pantalla d'inici</strong> (o <strong>Instal·la l'aplicació</strong>) i després <strong>Instal·la</strong>. Planika apareixerà amb la seva icona, com una app més.",
"Abre o menú do navegador <strong>⋮</strong>, escolle <strong>Engadir á pantalla de inicio</strong> (ou <strong>Instalar app</strong>) e despois <strong>Instalar</strong>. Planika aparecerá coa súa icona, como unha app máis.",
"Open the browser menu <strong>⋮</strong>, choose <strong>Add to Home screen</strong> (or <strong>Install app</strong>) and then <strong>Install</strong>. Planika will appear with its icon, like any other app."
]
};
  /*END*/

  function fill(s, v) {
    return v ? String(s).replace(/\{(\w+)\}/g, function (m, n) { return v[n] != null ? v[n] : m; }) : s;
  }
  function t(s, v) {
    var r = s;
    if (L !== 'es') { var k = K[s]; if (k && k[IDX[L]]) r = k[IDX[L]]; }
    return fill(r, v);
  }

  // Claves con un hueco {x} («Todos los planes en {x}») para textos de las páginas ya generadas
  var PATS = null;
  function patterns() {
    if (PATS) return PATS;
    PATS = [];
    Object.keys(K).forEach(function (k) {
      if (!/^[^{}]*\{x\}[^{}]*$/.test(k)) return;
      var rx = new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace('\\{x\\}', '{x}').replace('{x}', '(.+?)') + '$');
      PATS.push([rx, k]);
    });
    return PATS;
  }
  function lookup(core) {
    var k = K[core];
    if (k) return k[IDX[L]] || null;
    var ps = patterns();
    for (var i = 0; i < ps.length; i++) {
      var m = ps[i][0].exec(core);
      if (m && K[ps[i][1]][IDX[L]]) return fill(K[ps[i][1]][IDX[L]], { x: m[1] });
    }
    return null;
  }
  var EDGE = /^([^\p{L}\p{N}¿¡«"(]*)([\s\S]*?)([^\p{L}\p{N}.…?!)»"]*)$/u;
  function trText(s) {
    var core = s.trim();
    if (!core) return null;
    var r = lookup(core);
    if (r == null) {  // emoji o símbolos a los lados: «📸 Síguenos en Instagram», «Más info ↗»
      var m = EDGE.exec(core);
      if (m && (m[1] || m[3]) && m[2]) { var r2 = lookup(m[2]); if (r2 != null) r = m[1] + r2 + m[3]; }
    }
    if (r == null) return null;
    return s.match(/^\s*/)[0] + r + s.match(/\s*$/)[0];
  }
  var ROOTS = '[data-i18n], nav.foot, nav.crumbs, .actions, .lang-row';
  var SKIP = 'ul, .list, script, style, [data-noi18n]';
  var ATTRS = ['placeholder', 'aria-label', 'title'];
  function apply(scope) {
    if (L === 'es') return;
    scope = scope || document;
    scope.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      var h = H[el.getAttribute('data-i18n-html')];
      if (h && h[IDX[L]]) el.innerHTML = h[IDX[L]];
    });
    var roots = [].slice.call(scope.querySelectorAll(ROOTS));
    roots.forEach(function (root) {
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n, nodes = [];
      while ((n = w.nextNode())) nodes.push(n);
      nodes.forEach(function (node) {
        var p = node.parentElement;
        if (!p || p.closest(SKIP)) return;
        var r = trText(node.nodeValue);
        if (r != null) node.nodeValue = r;
      });
      [root].concat([].slice.call(root.querySelectorAll('*'))).forEach(function (el) {
        if (el.closest(SKIP)) return;
        ATTRS.forEach(function (a) {
          var v = el.getAttribute(a);
          if (v) { var r = lookup(v.trim()); if (r != null) el.setAttribute(a, r); }
        });
      });
    });
  }

  // Selector: <select class="lang-sel">; en las páginas generadas se añade al pie automáticamente
  function selectors() {
    if (!document.querySelector('.lang-sel')) {
      var navs = document.querySelectorAll('nav.foot, footer .foot-info');
      var host = navs[navs.length - 1];
      if (host) {
        var p = document.createElement('p'); p.className = 'lang-row';
        p.innerHTML = '<label>🌐 <select class="lang-sel" aria-label="Idioma"></select></label>';
        host.appendChild(p);
      }
    }
    document.querySelectorAll('.lang-sel').forEach(function (sel) {
      sel.innerHTML = LANGS.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === L ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('');
      sel.setAttribute('aria-label', t('Idioma'));
      sel.addEventListener('change', function () {
        try { localStorage.setItem('planika_lang', this.value); } catch (e) { /* */ }
        try { if (window.gtag) window.gtag('event', 'lang_change', { lang: this.value }); } catch (e) { /* */ }
        var u = new URL(location.href); u.searchParams.delete('lang');
        location.replace(u.href);
      });
    });
  }

  // Fechas y números. Algunos navegadores (Chrome en Android, entre otros) no traen los datos de euskera ni de
  // gallego y escribirían «Sat, Dec 5»: en ese caso se usan los nombres de aquí.
  var NAMES = {
    eu: { wd: ['ig.', 'al.', 'ar.', 'az.', 'og.', 'or.', 'lr.'], wdl: ['igandea', 'astelehena', 'asteartea', 'asteazkena', 'osteguna', 'ostirala', 'larunbata'],
      mo: ['urt.', 'ots.', 'mar.', 'api.', 'mai.', 'eka.', 'uzt.', 'abu.', 'ira.', 'urr.', 'aza.', 'abe.'],
      mol: ['urtarrila', 'otsaila', 'martxoa', 'apirila', 'maiatza', 'ekaina', 'uztaila', 'abuztua', 'iraila', 'urria', 'azaroa', 'abendua'] },
    gl: { wd: ['dom.', 'luns', 'mar.', 'mér.', 'xov.', 'ven.', 'sáb.'], wdl: ['domingo', 'luns', 'martes', 'mércores', 'xoves', 'venres', 'sábado'],
      mo: ['xan.', 'feb.', 'mar.', 'abr.', 'maio', 'xuño', 'xul.', 'ago.', 'set.', 'out.', 'nov.', 'dec.'],
      mol: ['xaneiro', 'febreiro', 'marzo', 'abril', 'maio', 'xuño', 'xullo', 'agosto', 'setembro', 'outubro', 'novembro', 'decembro'] }
  };
  function native(loc) {
    try { return Intl.DateTimeFormat.supportedLocalesOf([loc]).length > 0; } catch (e) { return false; }
  }
  var NATIVE = native(LOCALES[L]);
  function own(o) {
    var n = NAMES[L];
    return { format: function (d) {
      var day = d.getDate(), m = d.getMonth(), y = d.getFullYear(), w = d.getDay();
      if (L === 'eu') {  // «lr., abe. 5», «abenduaren 5a, larunbata», «abendua 2026»
        if (o.weekday === 'long') return n.mol[m] + 'ren ' + day + 'a, ' + n.wdl[w];
        if (!o.day) return n.mol[m] + (o.year ? ' ' + y : '');
        return (o.weekday ? n.wd[w] + ', ' : '') + n.mo[m] + ' ' + day;
      }
      if (o.weekday === 'long') return n.wdl[w] + ', ' + day + ' de ' + n.mol[m] + (o.year ? ' de ' + y : '');
      if (!o.day) return n.mol[m] + (o.year ? ' de ' + y : '');
      return (o.weekday ? n.wd[w] + ', ' : '') + day + ' ' + n.mo[m];
    } };
  }
  function dtf(o) { return NATIVE || !NAMES[L] ? new Intl.DateTimeFormat(LOCALES[L], o) : own(o); }
  function num(n) { return Number(n).toLocaleString(NATIVE ? LOCALES[L] : 'es-ES'); }

  window.PLANIKA_I18N = { lang: L, locale: LOCALES[L], t: t, apply: apply, langs: LANGS, dtf: dtf, num: num };
  if (L !== 'es') document.documentElement.lang = L;
  function start() { selectors(); apply(document); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
