# Cuentas y copia en la nube

«Mis planes», los favoritos y las preferencias se guardan en el navegador (como siempre). La **copia en la nube la
activa cada persona** en «Tu cuenta» (menú «Mi Planika» o la línea ☁️ de «Mis planes»): con «Activar la copia en la
nube» se crea una **cuenta anónima** y se sube lo de ese navegador; también se activa al entrar con un correo. Hasta
entonces no se crea ninguna cuenta ni sale nada del navegador (la clave `planika_cloud` recuerda que está activada).
Para usarlos en otro móvil se añade un correo: llega un enlace y un código de 6 cifras. El código sirve también en la
app de la pantalla de inicio del iPhone, que no abre los enlaces del correo.

Lo de otros dispositivos se trae al abrir la web y al volver a ella (pestaña o app), no con un sondeo periódico, y
`my_sync` apunta la última conexión como mucho una vez al día.

**Nada se da por guardado si la nube no lo tiene.** El «baseline» de cada plan (`planika_sync`) es siempre lo último
que aceptó el servidor:

- Si el servidor rechaza un plan (HTTP 400, 413 o 422), el baseline no cambia: el cambio sigue pendiente, el estado
  pasa a `rejected` («no se ha podido guardar en la nube») y se reintenta en cada vuelta.
- Si al juntar los cambios de dos dispositivos el plan pasaría de lo que admite la nube (40 planes y 20 planes
  propios), la fusión no recorta nada ni se sube. Cada lado conserva lo suyo y el estado pasa a `conflict` («no cabe:
  quita alguno»). En cuanto el plan cabe, se junta y se guarda.
- Los errores de red siguen como antes (`offline`), igual que los del servidor (`error`, se reintenta).
- Un plan que ya tiene más de 40 planes o 20 planes propios (guardado por versiones anteriores, o llegado de un
  enlace) no se recorta: se guarda entero, la ventana del plan avisa de lo que sobra y no se envía a la nube (estado
  `rejected`, tipo `over`) ni se comparte en vivo hasta que quepa. La web no deja añadir más a un plan lleno.

| Pieza | Qué hace |
|---|---|
| `site/sync.js` | Sesión (anónima o con correo), sincronización local primero, fusión de cambios, papelera y versiones |
| `site/app.js` | «Tu cuenta», la línea de estado en «Mis planes», «Versiones anteriores» y los avisos a `sync.js` |
| `supabase/migrations/20261202080246_cuentas_mis_planes.sql` | Tablas `user_plans` y `user_plan_versions`, `profiles.prefs`, funciones `my_sync`, `user_plan_save`, `user_plan_history`, `user_plan_restore`, `my_favorites_apply`, `my_prefs_save` y limpiezas programadas |

## Cómo se evita perder datos

- **Control de versión:** `user_plan_save` solo guarda si partes de la última versión. Si no, no pisa nada: devuelve
  lo que hay y el navegador junta los cambios (por actividad y por plan propio). Si los dos dispositivos cambian lo
  mismo, se queda lo de este y lo otro sigue en las versiones anteriores; si los dos cambian el mismo plan propio,
  se guardan los dos.
- **Versiones:** cada cambio guardado crea una versión (las 20 últimas por plan; las de más de 30 días se limpian, salvo las 3 últimas). Restaurar crea otra.
- **Papelera:** borrar un plan lo deja 30 días en «Tu cuenta → Papelera».
- **Sin conexión:** los cambios esperan en el navegador y se suben al volver.
- **Limpiezas (pg_cron):** la de «altas sin confirmar» ya **no** toca las cuentas anónimas; las anónimas sin uso en
  12 meses se borran; la papelera y las versiones viejas, a los 30 días.

## Puesta en marcha en Supabase (una vez)

En el panel del proyecto (cuenta planikaapp.com@gmail.com):

1. **Authentication → Sign In / Providers**
   - *Allow anonymous sign-ins*: activado.
   - *Email*: activado, con *Confirm email* activado.
2. **Authentication → URL Configuration**
   - *Site URL*: `https://planikaapp.com`
   - *Redirect URLs*: `https://planikaapp.com/**`
3. **Authentication → Emails → SMTP Settings**: SMTP propio. **Imprescindible:** el correo de prueba de Supabase solo
   envía a miembros del equipo del proyecto y con un límite de unos pocos correos por hora. Con Resend: servidor
   `smtp.resend.com`, puerto `465`, usuario `resend`, contraseña = la clave de API de Resend (la misma que
   `planika_resend_api_key` en Vault), remitente `hola@planikaapp.com` (dominio verificado en Resend, con sus registros
   DKIM y del subdominio `send` en el DNS de OVH), nombre «Planika». Brevo cerró la cuenta de Planika el 7 de
   diciembre de 2026: ya no se usa.
4. **Authentication → Emails → Templates**: que lleven el código `{{ .Token }}` además del enlace. Plantillas en
   [`docs/cuentas-correos.md`](cuentas-correos.md) para *Magic Link*, *Confirm signup* y *Change Email Address*.
5. **Authentication → Rate Limits**: con SMTP propio, subir *emails per hour* (p. ej. 100). *Anonymous sign-ins*
   (30 por hora e IP por defecto) vale.
6. **Migración:** `supabase/migrations/20261202080246_cuentas_mis_planes.sql` (aplicada el 2 de diciembre de 2026).

Si las cuentas anónimas están desactivadas o la migración no está aplicada, la web sigue funcionando como antes:
todo se queda en el navegador y la línea ☁️ lo dice.

## Pruebas

```bash
python3 -m unittest discover -s tests                     # incluye tests/test_cuentas.py (usa Node si está)
node --test tests/js/sync.test.mjs                        # sincronización contra un Supabase simulado
(cd tests/js && npm i --no-save @electric-sql/pglite@0.2 && node sql_check.mjs)   # el SQL en Postgres (PGlite)
python3 tests/js/e2e_cuentas.py                           # la web en Chromium, dos «móviles» (pip install playwright)
```

## Límites y costes

- Cada persona que guarda algo cuenta como usuario activo en Supabase (plan gratuito: 50.000 al mes).
- Por persona: 200 planes (contando la papelera), 2.000 favoritos; cada plan, hasta 40 planes de la agenda y 20 propios.
