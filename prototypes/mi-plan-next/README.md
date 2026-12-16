# «Mi Plan» next · simulación interactiva

Prototipo **aislado** de la futura experiencia «Mi Plan» de Planika. Datos ficticios, todo en memoria: **no** usa `site/`,
ni Supabase, ni la red, ni credenciales. El informe completo (auditoría, comparativa, arquitectura y hoja de ruta) está en
[`docs/mi-plan-next/INFORME.md`](../../docs/mi-plan-next/INFORME.md).

## Ejecutar

```bash
node prototypes/mi-plan-next/build.mjs                       # genera dist/index.html (autocontenido)
open prototypes/mi-plan-next/dist/index.html                 # o bien:
python3 -m http.server 8766 -d prototypes/mi-plan-next/dist  # http://localhost:8766
```

Pantalla ancha (≥ 1000 px): dos móviles y el panel de simulación. Móvil: botón «🧪 Simulación».

## Probar

```bash
node --test prototypes/mi-plan-next/tests/core.test.js     # 15 pruebas: escenarios, fusión, permisos, sync…
python3 prototypes/mi-plan-next/tests/browser_check.py     # Chromium (pip install playwright): escenarios, consola, móvil, capturas
```

## Piezas

| Archivo | Qué hace |
|---|---|
| `src/core.js` | Modelo v2, roles, `MockCloud` (servidor simulado con versiones e historial), `Device` (local, pendientes, sin conexión), `merge3`, planificador por reglas, exportación |
| `src/demo.js` | Personas, eventos y planes ficticios; los 8 escenarios con sus comprobaciones |
| `src/ui.js` · `src/styles.css` · `src/index.html` | App móvil y panel de simulación (estilo de `site/styles.css`) |
| `build.mjs` | Junta todo en `dist/index.html` |

## Escenarios

1. Plan personal · 2. Cambio de dispositivo · 3. Sin conexión · 4. Colaboración en pareja · 5. Conflicto de edición ·
6. Planificación inteligente · 7. Recuperación · 8. Compartir (vista pública). Cada uno se prepara desde el panel, se
avanza paso a paso (o a mano en el móvil) y termina con sus comprobaciones ✓/✗.
