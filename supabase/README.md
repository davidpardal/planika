# Supabase de Planika

`migrations/` contiene, en orden, todas las migraciones aplicadas al proyecto (región UE, eu-west-1) relacionadas con
cuentas y «Mis planes», con el mismo SQL que se aplicó. Las de «Publica tu evento» están resumidas en su estado final en
`eventos_organizadores.sql`.

- `aviso_envios.sql`: `_mail_send()`, que manda los correos de la web por **Resend** (API vía pg_net; la clave
  `planika_resend_api_key` y el remitente `planika_mail_sender` van en Supabase Vault, nunca aquí), y con cada envío
  de «Publica tu evento», un correo a planikaapp.com@gmail.com. Se prueba con `node tests/js/sql_aviso.mjs`.
  Resend es solo para los correos de la web (transaccionales): nunca para escribir a locales ni para boletines. El
  plan gratis permite 100 correos al día, contando los de inicio de sesión.
- `correos_organizadores.sql`: correos automáticos a quien usa «Publica tu evento», por Resend (con `_mail_send`), en
  HTML y texto, firmados por David y Ion con el logotipo (`site/email-logo.png`, se genera con
  `tools/email_logo.py`), la web y el Instagram; «responder a» es el buzón de Planika.
  - «Hemos recibido tu evento», al enviar el formulario (trigger). Contra el abuso (el formulario no comprueba que el
    correo sea de quien lo escribe): uno al día por dirección, 50 al día en total, sin la descripción ni enlaces del
    envío, quitando lo que parezca un enlace y escapando el HTML.
  - «¡Tu evento ya está en Planika!», con el enlace de su ficha, cuando ya está en la web: tras cada publicación,
    `update.yml` (job `avisar-organizadores`) lanza `tools/avisar_publicados.py`, que llama a
    `organizer_published()`. Una vez por envío y solo con el enlace de SU ficha (el archivo acaba en el id del evento,
    que se calcula igual que en `planes/util.py`); si Resend falla, se reintenta en la siguiente publicación.
  - Se prueba con `node tests/js/sql_correos.mjs`.
- `panel.sql`: el panel de administración (planikaapp.com/panel.html), privado. Añade a `event_submissions` el estado
  (pendiente, aprobado, descartado) y si sale destacado; la tabla `admins` (correos con acceso: se rellena al aplicar,
  nunca en el repositorio, que es público; vacía, nadie entra) y las funciones
  `is_admin`, `admin_overview` y `admin_decide` (solo para esas cuentas, con el correo confirmado); `approved_events` y
  `submissions_changed_at` (públicas, sin correos) para publicar lo aprobado; y el borrado a los 6 meses (se quedan los
  aprobados vigentes, sin correo). Regla de destacados: los 20 primeros aprobados salen destacados; después, solo los
  que eligen una opción de pago. El formulario del panel no crea cuentas (`create_user: false`) ni dice qué correos
  tienen acceso; una cuenta sin permiso se cierra al entrar y la sesión caduca a los 7 días. Se prueba con
  `node tests/js/sql_panel.mjs` y `python3 tests/js/e2e_panel.py`.
- `contactos.sql`: pestaña «Contactos» del panel. La tabla `outreach_contacts` (a quién hemos escrito para que publique:
  locales y ayuntamientos, por correo o por su formulario web; correos mandados, si respondió, rebotó o no le
  interesa, y si hay una respuesta por contestar), cerrada a todos; se lee solo con `admin_outreach()`, que además
  dice si ya ha enviado su plan por «Publica tu evento» (por su dirección o su dominio). Los datos no están en el
  repositorio: se cargan desde fuera, sincronizando el Gmail de Planika y la hoja de contactos. Se prueba en
  `node tests/js/sql_panel.mjs`.
- `functions/panel-visitas/`: función de Supabase con las cifras de Google Analytics para la pestaña «Visitas» del
  panel. Comprueba el permiso con `is_admin` (se despliega con `verify_jwt = false`). Necesita dos secretos de Edge
  Functions: `GA_SERVICE_ACCOUNT` (la clave JSON de una cuenta de servicio de Google Cloud con la Google Analytics
  Data API activada, añadida como «Lector» en la propiedad de GA) y `GA_PROPERTY_ID` (el número de la propiedad, no el
  `G-…`). Sin ellos, el panel explica qué falta. Se prueba con `node --test tests/js/panel_visitas.test.mjs`.
- Publicar lo aprobado: `.github/workflows/aprobados.yml` mira cada 15 minutos `submissions_changed_at` y, si hay decisiones
  nuevas, lanza `update.yml`, que lee `approved_events` (`planes/src_organizadores.py`).
- Antes de aplicar una migración nueva, pruébala: `cd tests/js && npm i --no-save @electric-sql/pglite@0.2 && node sql_check.mjs` (Postgres en memoria con PGlite).
- Cuentas y copia en la nube: ver [`docs/cuentas.md`](../docs/cuentas.md).
