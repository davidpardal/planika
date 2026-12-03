# Motor de experiencias · «Hazme un plan» (versión 1)

Eliges **dónde, cuándo, con quién y a qué ritmo**. Planika arma el día, o el fin de semana, con planes reales de la agenda que encajan en horario y en distancia. Explica por qué ha elegido cada uno, enseña hasta 3 opciones y la que elijas se guarda en «Mis planes» como cualquier otro plan.

- Motor: `site/motor.js`. Es puro: no toca la página ni guarda nada.
- Interfaz: sección «Hazme un plan» de `site/app.js`, diálogo `#expDlg` de `site/index.html` y estilos `.exp-*`.

## 1. Auditoría

### Datos (data/events.json, 3 dic 2026 10:53)

14.013 planes del 3 dic 2026 al 1 jun 2027, de 27 fuentes. Ninguna fuente da error; esMADRID trae datos del día anterior.

| Lo que necesita el motor | Cobertura | Consecuencia |
|---|---|---|
| Hora de inicio | 77,7 % | Se pueden encadenar por hora. |
| **Hora de fin o duración** | **0 %** (no existe el campo) | La duración se **estima** por tipo de plan. Se enseña con «≈» y no se guarda. |
| Coordenadas | 91,4 % (exactas 83,9 %) | Los paseos se calculan. 20 puntos aproximados (el centro de una ciudad compartido por más de 3 salas) se tratan como «sin dirección exacta». |
| Sala | 59,8 % | Si no hay sala, se enseña la localidad. |
| Gratis sabido (sí/no) | 77,2 % (gratis: 30,4 %) | «Solo gratis» usa solo los marcados como gratis. |
| Público (`audience`) | 8,9 % | Para niños no basta: se mira también la categoría y el título (también en euskera, catalán, gallego e inglés). |
| Sesiones (varias fechas) | 1,3 % | — |
| Larga duración (más de 45 días) | 27,7 % | Exposiciones y similares van como «sin hora fija». |
| Permanentes (museos) | 173, ninguno con horario | Entran como «sin hora fija» con aviso de mirar el horario. |
| Imagen | 44,9 % | No hace falta para el motor. |

- **Horas de inicio:** el 52 % de los planes con hora empieza entre las 17 y las 20 h, el 21 % de 10 a 14 h y el 20 % de 20 a 24 h. Hay mucho de tarde y poco a mediodía: las mañanas se llenan con planes sin hora fija.
- **Concentración un sábado normal (12 dic):**

  | Localidad | Planes ese día | Con hora y sitio exacto |
  |---|---|---|
  | Barcelona | 1.025 | 708 |
  | Madrid | 581 | 184 |
  | Zaragoza | 152 | 99 |
  | Bilbao | 116 | 34 |
  | Vitoria | 66 | 25 |
  | Donostia | 69 | 18 |

  Solo 27 de las 318 localidades con planes ese día tienen 3 o más planes con hora y sitio exacto.
- **2.899 planes con hora y varios días en cartel** (teatro, música, cine, charlas): la agenda no dice si hay función cada día. El motor avisa: «confirma que hay función ese día».
- **Para niños:** 1.208 planes son de la categoría infantil y otros 267 lo dicen en el título (sobre todo teatro y charlas).

### Código que ya existía

- **Datos en el navegador:** `core.js` trae lo necesario: hora, coordenadas, categoría, precio, gratis, destacado y sesiones.
- **Disponibilidad:** `onDay()` (con lo que ya ha empezado hoy, `startedAgo`), `isPermanent()` y `approxPoint()`.
- **Distancias:** `km()` y `walkable()`, y las reglas de la agenda: 4,8 km/h y ×1,3.
- **Mis planes:** `cleanPlan`, `addPlan`, `makeRoom`, `PLAN_MAX`, `savePlan`, `openPlanId` y la agenda visual. El formato es `[[id, día]]`, igual en la nube y en los enlaces.
- **Lugares y ubicación:** índice de localidades (`fillWhere`/`PLACES`), «Cerca de mí» (`state.geo`, `state.radius`) y preferencias de lugar.
- **Interfaz y analítica:** traducciones (`tr`, `i18n.js` en 5 idiomas), ficha en ventana (`openModal`), avisos (`toast`) y `track()`.

## 2. Diseño

**Entrada**
- Días: uno, o sábado y domingo.
- Con quién: familia, pareja, amigos o por mi cuenta.
- Ritmo: 2, 3 o 4 planes al día.
- Solo gratis.
- Dónde: una localidad (su centro y un radio de 6 km) o «cerca de mí» (radio de hasta 10 km).
- Hoy, si es para hoy: para no proponer lo que ya ha empezado.

**Salida:** hasta 3 opciones distintas entre sí. Comparten menos de la mitad de los planes. Para cada plan da:
- hora, o franja si no tiene hora fija;
- fin estimado (≈);
- por qué: para niños, gratis, destacado, solo ese día o últimos días;
- aviso si hay que confirmar horario o función;
- cómo se llega desde el anterior: a pie (min), en transporte (km), en el mismo sitio o sin dirección exacta.

**Cómo elige**

1. **Candidatos del día.** Son los que la web da por disponibles ese día (`onDay`), más las visitas permanentes. Se quitan:
   - los que caen fuera del radio, o de otra localidad si no tienen coordenadas exactas;
   - lo que no encaja con quién vas:
     - en familia: nada que empiece después de las 20:30, nada para adultos ni con títulos duros, y cine, teatro, música y charlas solo si son para niños;
     - sin niños: nada infantil.
2. **Puntuación.** Suma cuánto encaja la categoría con quién vas (de 0 a 10), si es destacado, si es solo ese día, si son los últimos días y si tiene entradas. Resta:
   - si lleva mucho tiempo en cartel;
   - si es un taller que pide inscripción (salvo en familia);
   - si es un programa entero en vez de un plan concreto;
   - si no tiene sitio exacto;
   - la distancia al centro.
3. **Planes con hora.** Se encadenan por programación dinámica, ordenados por hora. El siguiente empieza después del fin estimado del anterior, más el trayecto y 15 min de margen. Se premia cubrir mañana, tarde y noche y no repetir categoría. Se penalizan los huecos de más de 3 h y los trayectos largos.
4. **Planes sin hora fija.** Exposiciones, mercados, belenes y museos rellenan los huecos hasta llegar al ritmo: antes del primero (si empieza después de las 12:30) o entre dos. Si la agenda trae una hora, no se ponen antes de ella. Si un día no tiene nada con hora, el día se arma solo con planes sin hora.
5. **Fin de semana.** El domingo se arma sin repetir lo del sábado de esa opción.

**Reglas para no inventar datos**
- La duración es una estimación por tipo de plan (`DUR` en motor.js): sale con «≈» y no se guarda.
- Los paseos se calculan en línea recta ×1,3 a 4,8 km/h, como en la agenda de Mi plan.
- En transporte solo se da la distancia.
- Sin coordenadas exactas, el trayecto es «desconocido» y se reservan 40 min.
- Los planes sin hora fija van «por la mañana / a mediodía / por la tarde», con aviso de mirar su horario.

**Qué guarda:** un plan normal de «Mis planes»: `{n: "Sábado en Bilbao", i: [[id, día], …], o: []}`.
- No hay formato nuevo, ni migración, ni cambios en Supabase.
- La única clave nueva en el navegador es `planika_hazme`, con dónde, con quién, ritmo y gratis de la última vez.

**Dónde está en la web**
- Menú lateral › Mi Planika › «✨ Hazme un plan».
- «Mis planes» › «✨ Hazme un plan».
- Enlace directo `?hazme=1`, para Instagram o las páginas de temporada.

## 3. Lo que se reutiliza

| Pieza que ya existía | Para qué en el motor |
|---|---|
| `onDay`, `startedAgo`, `isPermanent` | Qué se puede hacer ese día, con lo que ya ha empezado hoy. |
| `approxPoint`, la regla de `walkable` y 4,8 km/h ×1,3 | Qué coordenadas sirven para calcular el paseo, y cuánto se tarda. |
| `current()`, el índice de lugares y `state.prov/city/geo/radius` | Planes vigentes, localidades y «Dónde» por defecto. |
| `cleanPlan`, `addPlan`, `makeRoom`, `PLAN_MAX`, `savePlan`, `setActive`, `syncPlanBtns`, `openPlanId` | Guardar la opción como plan y abrirla en la agenda visual. |
| `openModal` | Tocar un plan abre su ficha. |
| `tr`, `num`, `dtf` y `i18n.js` | Interfaz en es, eu, ca, gl y en. |
| Estilos `.plan-item`, `.ag-day`, `.plan-walk`, `.segmented`, `.btn` | La propuesta se ve como la agenda de Mi plan. |
| `track()` | `exp_open`, `exp_make`, `exp_other`, `exp_save`, `menu_hazme`, `plans_hazme`. |

## 4. Validación con los datos reales

30 localidades × 5 días × 4 públicos × 3 ritmos = 1.800 ejecuciones (`node validate.js`; resultados del 3 dic):

| | Resultado |
|---|---|
| Llegan al ritmo pedido | 81,8 % (familia 76,0 %, el resto 83,8 %) |
| Con algún plan, pero menos de los pedidos | 16,7 % |
| Sin nada | 1,5 % (familia 4,0 %) |
| Conflictos de horario (empieza antes del fin estimado + trayecto) | **0** |
| Planes infantiles propuestos sin niños | **0** |
| En familia, planes después de las 20:30 | **0** |
| Trayectos sin coordenadas exactas | 14,3 % |
| Tiempo máximo por ejecución | 25 ms |

## 5. Límites conocidos

- **Sin duración ni horario de apertura en los datos.** La duración es una estimación por categoría. Un museo puede estar cerrado ese día: se avisa, pero no se sabe.
- **Obras con varias semanas en cartel.** La agenda no dice qué días hay función: se avisa de confirmarlo.
- **Para niños** se detecta por categoría y texto. El campo de público solo viene en el 8,9 %, así que se puede escapar algo, o colarse un falso positivo.
- **Cobertura desigual.** En las grandes ciudades hay de sobra. En localidades pequeñas, o en familia entre semana, a menudo hay menos planes de los pedidos: se dice y se proponen localidades a menos de 30 km.
- **Sin comidas ni descansos.** No hay datos de restaurantes. El hueco de mediodía se deja libre y no se inventa una «comida».
- **Transporte público:** solo se da la distancia; los tiempos no se calculan.

## 6. Versión 1.1: cambiar una actividad y añadir a un plan que ya existe

**↻ Cambiar actividad.** Está en cada actividad de la propuesta.

- `PlanikaMotor.alternatives()` busca otras actividades reales con los mismos criterios de la propuesta: localidad, día, compañía, ritmo y gratis.
- Ordena primero las de la misma categoría, después las de su grupo (espectáculos, cultura, peques, fiesta, aire libre, relax) y por último el resto. Entre iguales, las de hora más parecida.
- Excluye la actividad que se cambia y todo lo que ya está en la propuesta (también lo de otros días y los títulos repetidos).
- Para cada alternativa rehace el día con `schedule()`:
  - las de hora fija van a su hora;
  - las que no tienen hora se recolocan en los huecos;
  - los paseos se recalculan;
  - `clashFree()` comprueba que nada se pise.
- La propuesta no se toca hasta pulsar «Confirmar cambio». Antes hay una vista previa con la nueva marcada. «Cancelar» la deja como estaba.
- Si no hay ninguna que encaje, lo dice y repite los criterios.

**Guardar en un plan que ya existe.** «Guardar» deja crear un plan nuevo o elegir uno de tus planes vigentes que se puedan cambiar.

- Antes de añadir, `PlanikaMotor.addPreview()` enseña un resumen:
  - lo que se añade;
  - lo que ya estaba (no se duplica y se queda en su día);
  - lo que ya no se puede hacer ese día (`canGo`), que no se añade;
  - lo que el plan conserva.
- Si no cabe todo en `PLAN_MAX.i` (40), no se añade nada: o todos o ninguno, como al duplicar un día.
- Si el plan ya pasa del máximo, se avisa con el texto de siempre (`overText`).
- Al confirmar se vuelve a comprobar todo, porque el plan puede haber cambiado desde otro móvil. Solo se añaden planes de la agenda al final de `p.i`: los planes propios (`p.o`), el nombre y el estado compartido no se tocan.
- Se guarda con el `savePlan()` de siempre: navegador, `SYNC.touch()` y `liveSoon()`.
- `persist()`/`savePlan()` ahora devuelven si el navegador ha guardado. Si no (memoria llena o bloqueada), el plan vuelve a como estaba y se avisa.

**Validación con datos reales** (`node tools/motor/validar.js`):
- 665 actividades de 30 localidades;
- el 85,0 % tiene alternativas (4,4 de media; el 55,6 % de la misma categoría);
- 0 solapes, 0 repetidas, 0 actividades perdidas y 0 propuestas cambiadas sin confirmar;
- 26 ms como máximo.

## 7. Siguientes pasos

1. ~~Cambiar un plan de la propuesta~~ y ~~añadir a un plan que ya tienes~~: hechos en la versión 1.1.
2. **Duración y horario por fuente**, donde la fuente los dé (museos, cines), para afinar el fin y los días de cierre.
3. **Páginas de temporada con su «Hazme un plan»** (Navidad, puentes), con `?hazme=1` y el día ya elegido.
4. **Medir** con `exp_make`/`exp_save` qué se guarda, y ajustar las puntuaciones con datos reales de uso.
