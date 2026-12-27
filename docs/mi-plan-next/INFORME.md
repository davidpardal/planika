# «Mi Plan» next — auditoría, simulación y hoja de ruta

Fecha: 1 de diciembre de 2026 · Rama: `feature/mi-plan-next-simulation` · Base: `main` en `9c8210e` («Planes propios: hora de fin opcional (#132)»)

## Resumen

- **La simulación** está en `prototypes/mi-plan-next/`: una app móvil navegable con datos ficticios, dos dispositivos a la vez, un «servidor» en memoria y los 8 escenarios pedidos, guiados y comprobados automáticamente. No toca `site/`, ni Supabase, ni la red.
- **Lo más grave del producto actual** no es visual: los planes personales solo viven en el `localStorage` del navegador (se pierden al cambiar de móvil o borrar datos) y en los planes compartidos **gana el último que guarda**, así que dos personas editando a la vez pueden perder cambios sin enterarse.
- **El SQL del repositorio no coincide con el desplegado.** `supabase/planes_compartidos.sql` describe la versión del 25/11; en Supabase ya está la migración `shared_plans_lock` (1/12) con columnas, parámetros y una función que el repo no tiene. El JavaScript actual llama a la versión desplegada.
- **Orden recomendado:** primero fiabilidad (copia en la nube, versiones, papelera, conflictos sin pérdida), después colaboración (roles, propuestas, votos) y, al final, el asistente de planificación. Monetizar solo si los datos de uso lo justifican.

## 1. Auditoría del repositorio

### Qué hay

| Pieza | Qué es | Notas |
|---|---|---|
| `fetch_events.py` + `planes/` | Descarga y normaliza más de 30 agendas públicas (un adaptador por fuente), clasifica y genera la web estática | Python 3.12; 184 pruebas en `tests/` (todas pasan, ejecutadas el 1/12) |
| `site/` | Web estática (GitHub Pages, dominio planikaapp.com) | `app.js` (1.864 líneas, un único IIFE), `styles.css`, `sw.js` (PWA sin conexión), `i18n.js` |
| `.github/workflows/update.yml` | Actualización diaria (04:15 UTC) **y en cada push a `main`**: pruebas, descarga, commit de datos y publicación | Un merge a `main` dispara una publicación completa |
| `supabase/` | SQL de planes compartidos y de organizadores | Documentación, no migraciones aplicables (ver 1.3) |

### «Mi Plan» hoy (`site/app.js`, líneas ~1022–1761)

- **Almacenamiento:** `localStorage['planika_plans'] = { a: idActivo, p: [planes] }`, con migración desde el antiguo `planika_plan`. Sin cuentas.
- **Modelo:** claves de una letra (`n` nombre, `i` eventos como `[idEvento, día]`, `o` planes propios `{d, t, f, x}`, `s/v/h/k/lk/ow/st/lq` para el modo compartido). Límites: 20 planes, 40 eventos y 20 planes propios por plan, 60/80 caracteres.
- **Lo que ya funciona bien:** varios planes; planes propios con hora de inicio y fin; editar notas; duplicar; borrar con confirmación; «Pasados» automáticos; aviso de solape (menos de 90 min entre eventos, o empezar antes de que acabe un plan propio); estimación de paseo entre salas, que descarta las coordenadas aproximadas; exportar `.ics` con aviso 2 h antes; Google Calendar uno a uno; compartir por WhatsApp / Web Share; mapa filtrado por plan; pegar enlaces (para el caso del iPhone, donde la PWA y Safari no comparten datos).
- **Compartir, dos mecanismos:**
  1. `?miplan=<base64>`: una foto del plan dentro del enlace (estática).
  2. `?plan=<id de 22 caracteres>`: plan «en vivo» en Supabase mediante RPC (`shared_plan_create/get/save/lock`). Se consulta cada 20 s con el plan abierto, al volver a la pestaña y al recuperar la conexión. El bloqueo usa una clave secreta guardada **solo** en el móvil de quien lo creó (el servidor guarda su hash).

### Diferencias entre el JavaScript, el SQL del repo y lo desplegado

Lo comprobé con **consultas de solo lectura** al catálogo de Postgres (`pg_proc`, `information_schema`) y a la lista de migraciones del proyecto `rqjrrdtdscvcimwzrwxj`. No leí datos de usuarios ni cambié nada.

| | Repo (`planes_compartidos.sql`) | Desplegado (1/12/2026) | `app.js` llama a… |
|---|---|---|---|
| Migraciones | 2 (25/11) | + `20261201150654 shared_plans_lock` | — |
| Tabla `shared_plans` | id, plan, version, fechas | + `owner_hash`, `locked` | — |
| `shared_plan_create` | `(p_id, p_plan)` | `(p_id, p_plan, p_owner)` | `p_owner` ✔ desplegado |
| `shared_plan_save` | `(p_id, p_plan)` | `(p_id, p_plan, p_key)`; error `PT423` si está bloqueado | `p_key` y 423 ✔ desplegado |
| `shared_plan_get` | 4 columnas | + `plan_locked`, `plan_owned` | las usa ✔ desplegado |
| `shared_plan_lock` | no existe | existe | la usa ✔ desplegado |
| `_shared_plan_key_hash` | no existe | existe | — |

**Conclusión:** el código del cliente y la base de datos están de acuerdo, pero desde el repo no se puede reconstruir la base de datos. Además, en el proyecto hay migraciones de cuentas (`cuentas_favoritos_perfil`, `minimizar_datos_google`, `limpiar_altas_sin_confirmar`, del 23/11) que la web ya no usa desde que se quitó el login. No revisé esas tablas: conviene confirmar si siguen guardando datos personales.

### Problemas, riesgos y deuda técnica

Por orden de impacto para el usuario:

1. **Pérdida de planes personales.** Lo que no se ha compartido existe solo en el navegador: si borras datos, cambias de móvil o usas la app instalada en el iPhone (con almacenamiento aparte de Safari), desaparece. No hay copia de seguridad ni forma de exportar e importar el plan entero.
2. **Pérdida silenciosa en planes compartidos.** `shared_plan_save` no recibe la versión de la que partías. Si tienes cambios sin subir, `livePull` se salta la versión del servidor y `livePush` sube tu plan entero encima: los cambios de la otra persona desaparecen sin aviso. El propio comentario del código lo reconoce («se queda el último cambio»).
3. **Los eventos guardan solo su id.** Cuando un evento sale de la agenda (cancelado, pasado o regenerado), el plan muestra «Este plan ya no está en la agenda» y se pierde hasta el título. Afecta también a los planes pasados, que deberían quedar como recuerdo.
4. **Sin historial ni papelera.** Un borrado o una edición equivocada no se pueden deshacer. Los planes compartidos se eliminan a los 6 meses sin cambios (`pg_cron`), también los que sirven de recuerdo.
5. **Propiedad frágil.** La clave de bloqueo solo vive en un móvil: si lo pierdes, pierdes el control del plan. Quien tiene el enlace edita todo, y no hay roles intermedios ni forma de saber quién cambió qué.
6. **Estados de sincronización invisibles.** No se distingue entre «guardado solo aquí», «subiendo», «sin conexión» y «error». Los fallos de red se ignoran en silencio (`catch` vacío).
7. **Deuda técnica:**
   - `app.js` es un único archivo de 1.864 líneas, con claves de una letra y HTML en cadenas de texto.
   - «Mi Plan» no tiene ninguna prueba automatizada (las 184 son del pipeline Python).
   - El SQL no está versionado como migraciones.
   - `shared_plan_ping` permite a cualquiera contar los planes.
   - No hay límite de peticiones para crear planes.
8. **Riesgo operativo:** cualquier push a `main` lanza la descarga completa y la publicación. Por eso esta rama no debe fusionarse sin revisar y por eso el prototipo vive fuera de `site/`.

## 2. La simulación

### Qué reutiliza

- **Identidad visual:** los tokens de `site/styles.css` (tinta `#1a1033`, amarillo, rosa, turquesa, lila, `--hot`), bordes de 2–3 px, sombras duras, los cuatro colores de tarjeta, el logo SVG y la tipografía del sistema.
- **Ideas y reglas del código actual:**
  - Distancia de Haversine × 1,3 y paseo a 4,8 km/h.
  - Planes propios con hora de fin.
  - `.ics` con TZID Europe/Madrid y enlaces a Google Calendar.
  - Varios planes, «Pasados», duplicar, borrar con confirmación.
  - Detección de solapes.
  - Compartir por enlace y bloqueo por roles, que en la demo evoluciona a permisos.

### Qué añade

| Archivo | Contenido |
|---|---|
| `src/core.js` | Modelo de plan v2; roles y permisos; `MockCloud` («servidor» en memoria con versiones, historial, invitaciones, vista pública y validación por rol); `Device` (caché local, cambios pendientes, sin conexión, error, conflictos); `merge3` (fusión a tres bandas); planificador por reglas; exportación `.ics`, Google Calendar, texto y JSON; importación validada |
| `src/demo.js` | 6 personas, 16 eventos ficticios de Vitoria-Gasteiz y Bilbao (fechas relativas al próximo fin de semana), 4 planes de partida, 3 dispositivos y los 8 escenarios como guiones con sus comprobaciones |
| `src/ui.js`, `src/styles.css`, `src/index.html` | App mobile-first: navegación inferior (Explorar, Mis planes, ＋, Actividad, Cuenta), detalle del plan con pestañas (Itinerario, Calendario por horas, Propuestas, Personas), paneles inferiores y panel de simulación |
| `build.mjs` | Junta todo en `dist/index.html` (autocontenido, ~190 KB, sin dependencias) |
| `tests/core.test.js` | 15 pruebas de Node (`node --test`) |
| `tests/browser_check.py` | Prueba en Chromium: los 8 escenarios desde el panel, conflicto resuelto a mano, recorrido táctil a 390×844, errores de consola, peticiones externas, desbordes y capturas |

### Decisiones de diseño

- **Las actividades tienen id propio** (no índices) y **copian los datos del evento** al añadirse: lo que salga de la agenda sigue en tu plan.
- **Sin conexión primero.** Toda edición se guarda en el dispositivo, cuenta como pendiente y se sube sola. El estado siempre está a la vista y es uno de estos: sincronizado, subiendo, cambios pendientes, sin conexión, error o conflicto.
- **Conflictos sin pérdida silenciosa.** Se fusiona campo a campo. Lo que solo cambió en un lado se aplica solo. Votos y comentarios se suman. Si los dos lados cambian lo mismo, o uno borra lo que el otro editó, se pregunta: «Quedarme con la mía», «Usar la otra» o «Conservar ambas». La opción descartada queda en el historial.
- **Restaurar no borra:** crea una versión nueva. Eliminar manda el plan a una Papelera de 30 días.
- **Roles:** Propietario, Editor, Participante (propone, vota y comenta) y Solo lectura. Se comprueban en el dispositivo **y en el «servidor»**, como haría una RPC o RLS real.
- **El asistente se presenta como demostración:** reglas sencillas, no IA ni mapas reales.

### Cómo ejecutarla

```bash
git checkout feature/mi-plan-next-simulation
node prototypes/mi-plan-next/build.mjs          # genera dist/index.html
open prototypes/mi-plan-next/dist/index.html    # o: python3 -m http.server 8766 -d prototypes/mi-plan-next/dist
node --test prototypes/mi-plan-next/tests/core.test.js
python3 prototypes/mi-plan-next/tests/browser_check.py   # opcional: pip install playwright
```

En pantallas de 1000 px o más se ven dos móviles y el panel lateral. En el móvil, el botón «🧪 Simulación» abre el panel. Cada escenario se prepara con un toque (reinicia la demo), se avanza con «Siguiente paso» o haciéndolo a mano en el móvil, y al terminar enseña sus comprobaciones ✓/✗.

## 3. Comparativa

| Mi Plan actual | Mi Plan mejorado | Beneficio para el usuario |
|---|---|---|
| Planes solo en el navegador | Copia en la nube con cuenta (opcional) y caché local | No pierdes tus planes al cambiar de móvil o borrar datos |
| Sin estado de sincronización | Estado siempre visible (sincronizado, pendiente, sin conexión, error, conflicto) | Sabes si lo tuyo está a salvo |
| Sin conexión: funciona en local, pero los compartidos fallan en silencio | Cola de cambios que se sube sola al volver | Puedes planificar en el tren o en el monte |
| Compartidos: gana el último que guarda | Fusión campo a campo y conflictos explícitos | Nadie pierde cambios sin enterarse |
| Sin historial ni papelera | Versiones con restauración y Papelera de 30 días | Un error se deshace en dos toques |
| Exportar: `.ics` y Google Calendar | `.ics`, Google Calendar, texto, vista imprimible, JSON del plan y copia de todo | Tus datos son tuyos y los llevas a donde quieras |
| Importar: solo pegando enlaces | Importar una copia `.json` sin sobrescribir nada | Recuperas todo en un móvil nuevo aunque no tengas cuenta |
| Eventos guardados solo por id | Se guarda una copia del evento | Un plan pasado sigue diciendo qué hiciste |
| Máx. 20 planes; sin archivar | Próximos, Pasados y Archivados | Orden sin tener que borrar |
| Tarjeta: nombre, fechas y nº de planes | Fechas, actividades, personas, estado, próxima actividad y propuestas | Ves de un vistazo lo que importa |
| Enlace: o editan todo, o nadie (bloqueo) | 4 roles e invitaciones por rol | Cada persona hace lo que le toca |
| Sin autoría ni registro | «Añadida por…», cambios recientes, pestaña Actividad | Sabes quién propuso y quién cambió qué |
| Sin propuestas | Propuestas con votos y comentarios; aceptar o descartar | Decidir en pareja, en familia o con amigos sin un chat eterno |
| Vista pública = el mismo plan editable | Enlace público de solo lectura, sin nombres, notas ni comentarios | Compartir en redes sin exponer a nadie |
| Aviso: menos de 90 min entre eventos | Solapes reales con duración, tiempo de desplazamiento, días cargados | Avisos que aciertan más |
| Sin sugerencias | Otra sesión del mismo evento, alternativa parecida, mover lo flexible, mejor orden, ideas para huecos libres | El plan se arregla con un toque, no a mano |
| Lista por días | Itinerario, calendario por horas y reordenar | Ves el día entero y lo reorganizas rápido |
| Borrar = `confirm()` del navegador | Confirmación propia, Papelera y deshacer | Menos sustos |

## 4. Arquitectura futura

### Autenticación

- **Supabase Auth** con Google, Apple (la App Store pide Apple o una alternativa equivalente si hay login de terceros) y enlace mágico.
- **Usuarios anónimos de Supabase** desde el primer uso. Así hay copia en la nube sin pedir nada, y luego se «vincula» una identidad. No cambia nada para quien no quiere cuenta.
- La web sigue funcionando sin cuenta. Al entrar por primera vez, se suben los planes de `planika_plans`.

### Base de datos (Postgres en Supabase, región UE)

```
plans(id uuid, owner_id, name, emoji, kind, archived_at, deleted_at, public_token, version int, updated_at)
plan_members(plan_id, user_id, role check in (owner, editor, participant, viewer), added_by, added_at)
plan_items(id uuid, plan_id, kind, event_id, snapshot jsonb, day date, start time, "end" time, flexible bool,
           note, status check in (ok, proposed, rejected), created_by, version int, updated_at, deleted_at)
item_votes(item_id, user_id, value smallint)          item_comments(id, item_id, user_id, text, created_at)
plan_activity(id, plan_id, user_id, action, payload jsonb, created_at)
plan_versions(plan_id, version, snapshot jsonb, user_id, device, note, created_at)   -- 30 días
plan_invites(token_hash, plan_id, role, created_by, expires_at, max_uses, uses)
```

- **RLS en todas las tablas**, con una función `plan_role(plan_id)` (`security definer`, `stable`). Políticas: ver si hay rol; editar si es `owner` o `editor`; proponer, votar y comentar si es `participant` o más, y solo sobre lo propio.
- **Escrituras** mediante una RPC `apply_ops(plan_id, base_version, ops jsonb[])` que valida rol y tamaño, aplica campo a campo y devuelve `{version, conflicts[]}`. Es lo mismo que hace `MockCloud.push` en la demo.
- **Migraciones** en `supabase/migrations/` con la CLI de Supabase, para que el repo sea la fuente de verdad. Un paso de CI compara con el proyecto (`supabase db diff`).

### Sincronización multidispositivo

- **Local:** IndexedDB (más capacidad y fiabilidad que `localStorage`) con dos almacenes: el estado (`plans`) y la cola de operaciones pendientes (`outbox`).
- **Subida:** al editar, se guarda en local, se encola y se envía con reintentos y espera creciente. El `service worker` ya existe y puede añadir Background Sync donde esté disponible.
- **Bajada:** `pull(since_version)` al abrir, al volver a la pestaña y al recuperar la conexión, más **Supabase Realtime** (`postgres_changes` filtrado por `plan_id`) para el «en vivo». Hoy se consulta cada 20 s.
- **Por qué no un CRDT (Yjs/Automerge):** el volumen es pequeño (decenas de actividades) y lo que más importa es que el usuario entienda qué pasó. La fusión por campo con detección de conflictos cubre los casos reales con mucha menos complejidad. Se puede revisar si llega la edición simultánea de textos largos.

### Versiones, conflictos y recuperación

- **Versión por plan y por actividad.** Cada operación lleva el valor base del campo que cambia: si no coincide con el del servidor, es un conflicto y se devuelve con los dos valores.
- **`plan_versions`** se llena con un trigger y, como mucho, una foto cada 5 minutos por plan. Restaurar es otra operación más, que crea una versión nueva.
- **Borrado blando** (`deleted_at`) y purga a los 30 días con `pg_cron`, igual que la limpieza actual de 6 meses. Esa limpieza **solo debería aplicarse** a los planes sin dueño.
- **Exportar e importar JSON** con formato versionado (`planika-mis-planes`, v2), como en la demo.

### Colaboración y permisos

- **Invitaciones con token** de un solo uso o de varios usos, que caducan, y con un rol. Se guarda solo el hash del token.
- **Vista pública** mediante una RPC que devuelve una versión limpia: sin miembros, notas, votos, comentarios ni propuestas.
- **Migración de los planes compartidos actuales:**
  - Quien tenga la clave `k` demuestra la propiedad y pasa a ser propietario.
  - Quien abra un enlace `?plan=` antiguo entra como editor (lo que tiene hoy) o como participante, según decida el propietario.
  - Los enlaces antiguos siguen funcionando: redirigen o dan acceso de solo lectura.

### Planificación inteligente

1. **Primero, reglas en el cliente** (como en la demo): no cuestan dinero, son instantáneas y funcionan sin conexión.
2. **Después, tiempos de viaje reales** con una API de rutas, según coste:
   - OSRM u OpenRouteService autoalojados (gratis).
   - Google Routes (de pago).
   Con caché por par de salas.
3. **Recomendaciones** a partir del catálogo de Planika, que ya está clasificado y geolocalizado, filtradas por fechas, ubicación y tipo de plan.
4. **Un LLM** (el proyecto ya usa Claude para clasificar) solo para lenguaje natural, como «organízame el sábado con niños», y siempre proponiendo cambios que el usuario aplica.

### Privacidad (RGPD)

Con cuentas, Planika pasa a tratar datos personales:

- Actualizar `privacidad.html`.
- Permitir exportar y borrar la cuenta.
- Mantener la región UE.
- No guardar más de lo necesario (el nombre y el correo bastan).
- Revisar las tablas de cuentas que quedaron del 23/11.

## 5. Hoja de ruta

Estimaciones para una persona con ayuda de Claude, a confirmar tras la Fase 1a. «Esfuerzo» incluye pruebas y revisión.

### Fase 1 — Fiabilidad y sincronización (prioridad 1)

| | |
|---|---|
| **1a · Arreglos rápidos sin cuentas** | Pasar el SQL a `supabase/migrations` y alinearlo con lo desplegado. Copiar los datos del evento en cada actividad. `p_base_version` en `shared_plan_save` (409 si no coincide) y fusión en el cliente: acaba con la pérdida silenciosa. Exportar e importar JSON. Estado de sincronización visible. Separar la lógica de «Mi Plan» en un módulo con pruebas |
| **1b · Copia en la nube** | Supabase Auth (anónimo + Google, Apple y correo), tablas v2 con RLS, IndexedDB y cola de pendientes, `pull`/`push`, migración de `planika_plans`, Papelera y versiones |
| Dificultad | 1a baja-media · 1b alta (autenticación, modelo, migración, sin conexión) |
| Dependencias | Decidir el modelo de cuenta (¿anónima por defecto?). Proyecto Supabase en la cuenta de Planika (ya está). Política de privacidad |
| Riesgos | Migrar sin perder planes locales ni enlaces compartidos. Fricción del login. Compatibilidad entre la PWA del iPhone y Safari (con cuenta deja de importar). Que el workflow de `main` publique a medias |
| Esfuerzo | 1a: 4–6 días · 1b: 3–4 semanas |

### Fase 2 — Colaboración

| | |
|---|---|
| Alcance | Roles e invitaciones, propuestas con votos y comentarios, autoría y registro de cambios, Realtime, vista pública de solo lectura, avisos dentro de la app y, más adelante, notificaciones push (la PWA ya está instalada) |
| Dificultad | Media-alta |
| Dependencias | Fase 1b (identidades y RLS) |
| Riesgos | Hay que probar bien los permisos (pruebas de RLS por rol), los abusos (límites de invitaciones y spam en comentarios) y la complejidad de la interfaz (mantener «Personal» sin ruido) |
| Esfuerzo | 3–4 semanas |

### Fase 3 — Planificación inteligente

| | |
|---|---|
| Alcance | Reglas de la demo con duración por tipo de evento, sesiones alternativas desde los datos reales (`sessions`), API de rutas con caché, recomendaciones por hueco, ubicación y preferencias. Después, opcional, un asistente con LLM |
| Dificultad | Media (reglas) · alta (rutas y LLM con buena calidad) |
| Dependencias | Copia del evento (1a). Datos de duración y sesiones en el pipeline. Elegir proveedor de rutas |
| Riesgos | Sugerencias malas restan confianza (empezar con pocas reglas seguras). Coste de la API. Coordenadas aproximadas (el código actual ya las detecta) |
| Esfuerzo | 2–3 semanas sin LLM; +1–2 con LLM |

### Fase 4 — Escalabilidad y monetización (solo si hay validación)

| | |
|---|---|
| Condición para empezar | Medirlo con los eventos de analítica que ya existen (`plan_add`, `plan_share`, `plan_live_open`…). Por ejemplo, durante 8 semanas: ≥ 15 % de visitantes recurrentes con algún plan, ≥ 25 % de planes compartidos y retención de 4 semanas mejor en quien usa planes |
| Alcance posible | App en tiendas (TWA o Capacitor; ya hay recursos en `docs/app-stores.md`), plantillas de planes, planes patrocinados o destacados de organizadores dentro del asistente (en línea con «Publica tu evento»), entradas con afiliación. Siempre marcado como patrocinado |
| Dificultad | Variable |
| Riesgos | Monetizar antes de tener uso. Perder confianza si las recomendaciones parecen anuncios. Costes de Supabase al crecer (vigilar Realtime y almacenamiento) |
| Esfuerzo | Por definir tras la validación |

## 6. Propuesta de Pull Request (no fusionar)

**Título:** `Prototipo: simulación interactiva de «Mi Plan» next (aislada, sin producción)`

**Descripción:**

> Simulación navegable de la futura experiencia «Mi Plan»: sincronización y recuperación, gestión avanzada de planes, colaboración con roles, planificación inteligente por reglas y exportación. Todo vive en `prototypes/mi-plan-next/` y en `docs/mi-plan-next/`. **No modifica `site/`, `supabase/`, el pipeline ni los workflows.** Datos ficticios, sin red ni credenciales.
>
> ⚠️ No fusionar a `main`: el workflow `update.yml` publica en cada push a `main`. Es una rama de referencia para revisar y probar.

**Archivos:**

```
docs/mi-plan-next/INFORME.md                     auditoría, comparativa, arquitectura, hoja de ruta
prototypes/mi-plan-next/README.md                cómo ejecutar
prototypes/mi-plan-next/package.json             scripts (sin dependencias)
prototypes/mi-plan-next/build.mjs                genera dist/index.html
prototypes/mi-plan-next/src/{core,demo,ui}.js    núcleo, datos/escenarios, interfaz
prototypes/mi-plan-next/src/{index.html,styles.css}
prototypes/mi-plan-next/dist/index.html          demo autocontenida
prototypes/mi-plan-next/tests/core.test.js       15 pruebas (node --test)
prototypes/mi-plan-next/tests/browser_check.py   prueba en Chromium
prototypes/mi-plan-next/capturas/*.jpg           14 capturas
prototypes/mi-plan-next/.gitignore
```

**Pruebas (ejecutadas el 1/12/2026):**

- [x] `python3 -m unittest discover -s tests`: 184 pruebas, OK (las existentes, sin cambios).
- [x] `node --test prototypes/mi-plan-next/tests/core.test.js`: 15/15. Cubre los 8 escenarios, la fusión, el control de versión, los permisos, sin conexión y error, borrar datos locales, el historial, el planificador, `.ics`, la importación, la vista pública y que no haya llamadas de red ni credenciales.
- [x] `python3 prototypes/mi-plan-next/tests/browser_check.py` (Chromium, 1440×940 y 390×844 táctil): 8/8 escenarios, conflicto resuelto a mano, sin conexión → sincronizado, `.ics` en pantalla, nota guardada; 0 errores de consola, 0 peticiones externas, sin desbordes horizontales y sin botones de menos de 32 px.
- [ ] Revisión manual en un iPhone y un Android reales (no se ha hecho).

**Capturas:** `prototypes/mi-plan-next/capturas/` (escritorio con dos dispositivos: escenarios 4, 5, 6 y 8; móvil: Mis planes, plan, asistente, calendario, propuestas, compartir, sin conexión, cuenta y panel).

## 7. Qué no he podido verificar

- **La web publicada en un navegador real.** Analicé su código, no su comportamiento en producción.
- **El contenido de las tablas de Supabase.** No he leído datos ni políticas RLS de otras tablas; solo las definiciones de las funciones `shared_plan_*` y las columnas de `shared_plans`.
- **Dispositivos reales.** Las pruebas son en Chromium headless con emulación móvil.
- **Los tiempos de desplazamiento** de la demo son una aproximación (línea recta × 1,3 y velocidades medias), no rutas reales.

**Producción no se ha modificado:** ningún cambio en `main`, `site/`, la web ni Supabase (solo consultas de lectura al catálogo).
