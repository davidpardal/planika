# Supabase de Planika

`migrations/` contiene, en orden, todas las migraciones aplicadas al proyecto (región UE, eu-west-1) relacionadas con
cuentas y «Mis planes», con el mismo SQL que se aplicó. Las de «Publica tu evento» están resumidas en su estado final en
`eventos_organizadores.sql`.

- `aviso_envios.sql`: con cada envío de «Publica tu evento», un correo a planikaapp.com@gmail.com (Brevo vía pg_net; la
  clave y el remitente van en Supabase Vault, nunca aquí). Se prueba con `node tests/js/sql_aviso.mjs`.
- Antes de aplicar una migración nueva, pruébala: `cd tests/js && npm i --no-save @electric-sql/pglite@0.2 && node sql_check.mjs` (Postgres en memoria con PGlite).
- Cuentas y copia en la nube: ver [`docs/cuentas.md`](../docs/cuentas.md).
