-- Quien pide el enlace por email y nunca entra deja un usuario sin confirmar (su email). Se borra a los 7 días.
create extension if not exists pg_cron;
select cron.schedule(
  'planika-limpiar-sin-confirmar',
  '17 3 * * *',
  $$delete from auth.users where email_confirmed_at is null and last_sign_in_at is null and created_at < now() - interval '7 days'$$
);
