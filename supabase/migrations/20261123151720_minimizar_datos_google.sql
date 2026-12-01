-- Al entrar con Google, Google comparte nombre y foto. Planika solo necesita el email: se descartan al recibirlos.
create or replace function public.minimizar_datos_google() returns trigger
language plpgsql set search_path = '' as $$
declare quitar text[] := array['name','full_name','avatar_url','picture','given_name','family_name','nickname','preferred_username','user_name','locale'];
begin
  if tg_table_name = 'users' then
    new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - quitar;
  else
    new.identity_data := coalesce(new.identity_data, '{}'::jsonb) - quitar;
  end if;
  return new;
end $$;
revoke execute on function public.minimizar_datos_google() from public, anon, authenticated;
create trigger minimizar_datos_google before insert or update on auth.users
  for each row execute function public.minimizar_datos_google();
create trigger minimizar_datos_google before insert or update on auth.identities
  for each row execute function public.minimizar_datos_google();
