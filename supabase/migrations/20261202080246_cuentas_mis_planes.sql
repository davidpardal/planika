-- Cuentas de Planika: «Mis planes», favoritos y preferencias en la nube, en todos tus dispositivos.
--
-- Cómo funciona:
-- - La copia en la nube la activa cada persona («Activar la copia en la nube» o entrar con su correo). Al activarla,
--   la web crea una cuenta ANÓNIMA (Supabase Auth): no pide nada. Para usarla en otro móvil se le añade un correo
--   (enlace mágico o código). Sin activarla, nada sale del navegador.
-- - Todo se guarda primero en el navegador y se sube después: funciona sin conexión.
-- - Cada plan lleva versión. Guardar exige la versión de la que partías (control optimista): si otro dispositivo
--   guardó antes, el servidor no pisa nada y devuelve lo que hay para que el navegador junte los cambios.
-- - Se conservan las 20 últimas versiones de cada plan (las de más de 30 días se limpian, salvo las 3 últimas) y se
--   pueden restaurar.
-- - Borrar un plan lo manda a la papelera: se puede recuperar durante 30 días.
-- - Seguridad por fila: cada persona solo ve lo suyo. Se escribe solo con las funciones de abajo.

-- ---------------------------------------------------------------- planes
create table public.user_plans (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,24}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 24000),
  version integer not null default 1,
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  device text check (device is null or char_length(device) <= 40),
  primary key (user_id, id)
);
comment on table public.user_plans is 'Planes de «Mis planes» de cada persona (el mismo formato que guarda la web). Borrado = papelera 30 días.';

create table public.user_plan_versions (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  version integer not null,
  data jsonb not null,
  deleted_at timestamptz,
  saved_at timestamptz not null default now(),
  device text,
  primary key (user_id, id, version)
);
comment on table public.user_plan_versions is 'Versiones anteriores de cada plan, para recuperarlas. Las 20 últimas por plan; se limpian a los 30 días.';

alter table public.user_plans enable row level security;
alter table public.user_plan_versions enable row level security;
revoke all on table public.user_plans from anon, authenticated;
revoke all on table public.user_plan_versions from anon, authenticated;
grant select on table public.user_plans to authenticated;
grant select on table public.user_plan_versions to authenticated;
create policy "planes: ver los propios" on public.user_plans
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "versiones: ver las propias" on public.user_plan_versions
  for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- preferencias
alter table public.profiles
  add column if not exists prefs jsonb check (prefs is null or (jsonb_typeof(prefs) = 'object' and octet_length(prefs::text) <= 2000)),
  add column if not exists last_seen timestamptz;
comment on column public.profiles.prefs is 'Preferencias de la web (lugar, tipos de plan y filtros con los que se abre).';
comment on column public.profiles.last_seen is 'Última sincronización: las cuentas anónimas sin uso en 12 meses se borran.';

-- ---------------------------------------------------------------- funciones
create or replace function public._user_plan_valid(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and jsonb_typeof(p) = 'object'
    and octet_length(p::text) <= 24000
    and jsonb_typeof(coalesce(p->'n', '""'::jsonb)) = 'string' and char_length(coalesce(p->>'n', '')) <= 60
    and jsonb_typeof(coalesce(p->'i', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(p->'i', '[]'::jsonb)) <= 40
    and jsonb_typeof(coalesce(p->'o', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(p->'o', '[]'::jsonb)) <= 20
$$;
revoke all on function public._user_plan_valid(jsonb) from public, anon, authenticated;

-- Cada cambio guardado queda como versión; se conservan las 20 últimas de cada plan
create or replace function public._user_plan_keep_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.user_plan_versions (user_id, id, version, data, deleted_at, device)
    values (new.user_id, new.id, new.version, new.data, new.deleted_at, new.device)
    on conflict (user_id, id, version) do nothing;
  delete from public.user_plan_versions v
   where v.user_id = new.user_id and v.id = new.id and v.version <= new.version - 20;
  return null;
end $$;
revoke all on function public._user_plan_keep_version() from public, anon, authenticated;
create trigger user_plan_keep_version after insert or update on public.user_plans
  for each row execute function public._user_plan_keep_version();

-- Todo lo de la persona de una vez (planes, también los de la papelera; favoritos; preferencias)
create or replace function public.my_sync()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Hace falta una sesión' using errcode = '42501';
  end if;
  -- última conexión: como mucho una escritura al día por persona (no en cada sincronización)
  insert into public.profiles (user_id, last_seen) values (v_uid, now())
    on conflict (user_id) do update set last_seen = now()
    where public.profiles.last_seen is null or public.profiles.last_seen < now() - interval '1 day';
  return jsonb_build_object(
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'data', p.data, 'version', p.version,
                                                           'deleted_at', p.deleted_at, 'updated_at', p.updated_at))
                         from public.user_plans p where p.user_id = v_uid), '[]'::jsonb),
    'favorites', coalesce((select jsonb_agg(f.event_id order by f.created_at) from public.favorites f where f.user_id = v_uid), '[]'::jsonb),
    'prefs', (select pr.prefs from public.profiles pr where pr.user_id = v_uid),
    'prefs_at', (select pr.updated_at from public.profiles pr where pr.user_id = v_uid),
    'now', now());
end $$;

-- Guardar un plan (o mandarlo a la papelera con p_deleted). p_base: la versión de la que parte el cambio (0 si es
-- nuevo). Si no coincide con la del servidor no se guarda nada: devuelve ok = false y lo que hay, para fusionar.
create or replace function public.user_plan_save(p_id text, p_data jsonb, p_base integer, p_deleted boolean default false, p_device text default null)
returns table (ok boolean, plan_version integer, plan_data jsonb, plan_deleted_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); r public.user_plans%rowtype;
begin
  if v_uid is null then
    raise exception 'Hace falta una sesión' using errcode = '42501';
  end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,24}$' then
    raise exception 'id no válido' using errcode = '22023';
  end if;
  if not public._user_plan_valid(p_data) then
    raise exception 'plan no válido' using errcode = '22023';
  end if;
  p_device := left(p_device, 40);
  select * into r from public.user_plans p where p.user_id = v_uid and p.id = p_id for update;
  if not found then
    if (select count(*) from public.user_plans p where p.user_id = v_uid) >= 200 then
      raise exception 'Has llegado al máximo de 200 planes' using errcode = '54000';
    end if;
    insert into public.user_plans (user_id, id, data, version, deleted_at, device)
      values (v_uid, p_id, p_data, 1, case when p_deleted then now() end, p_device)
      returning * into r;
    return query select true, r.version, r.data, r.deleted_at;
    return;
  end if;
  if r.version <> coalesce(p_base, 0) then
    return query select false, r.version, r.data, r.deleted_at;
    return;
  end if;
  if r.data = p_data and (r.deleted_at is not null) = coalesce(p_deleted, false) then
    return query select true, r.version, r.data, r.deleted_at;  -- sin cambios: no crea versión
    return;
  end if;
  update public.user_plans p
     set data = p_data, version = r.version + 1, updated_at = now(), device = p_device,
         deleted_at = case when p_deleted then coalesce(r.deleted_at, now()) end
   where p.user_id = v_uid and p.id = p_id
   returning * into r;
  return query select true, r.version, r.data, r.deleted_at;
end $$;

-- Versiones guardadas de un plan, de la más nueva a la más antigua (sin el contenido, para listarlas)
create or replace function public.user_plan_history(p_id text)
returns table (plan_version integer, saved_at timestamptz, deleted boolean, n_items integer, name text, device text)
language sql stable security definer set search_path = '' as $$
  select v.version, v.saved_at, v.deleted_at is not null,
         coalesce(jsonb_array_length(v.data->'i'), 0) + coalesce(jsonb_array_length(v.data->'o'), 0),
         left(v.data->>'n', 60), v.device
    from public.user_plan_versions v
   where v.user_id = auth.uid() and v.id = p_id
   order by v.version desc
$$;

-- Restaurar una versión: se guarda como versión nueva (no se borra nada) y sale de la papelera
create or replace function public.user_plan_restore(p_id text, p_version integer, p_device text default null)
returns table (plan_version integer, plan_data jsonb)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_data jsonb; r public.user_plans%rowtype;
begin
  if v_uid is null then
    raise exception 'Hace falta una sesión' using errcode = '42501';
  end if;
  select v.data into v_data from public.user_plan_versions v where v.user_id = v_uid and v.id = p_id and v.version = p_version;
  if v_data is null then
    raise exception 'Esa versión ya no está' using errcode = 'PT404';
  end if;
  insert into public.user_plans as p (user_id, id, data, version, deleted_at, device)
    values (v_uid, p_id, v_data, coalesce((select max(x.version) from public.user_plan_versions x where x.user_id = v_uid and x.id = p_id), 0) + 1, null, left(p_device, 40))
    on conflict (user_id, id) do update
      set data = excluded.data, version = p.version + 1, deleted_at = null, updated_at = now(), device = excluded.device
    returning * into r;
  return query select r.version, r.data;
end $$;

-- Favoritos: aplica lo añadido y lo quitado en este dispositivo y devuelve la lista completa
create or replace function public.my_favorites_apply(p_add text[], p_remove text[])
returns text[]
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Hace falta una sesión' using errcode = '42501';
  end if;
  if coalesce(array_length(p_add, 1), 0) > 2000 or coalesce(array_length(p_remove, 1), 0) > 2000 then
    raise exception 'demasiados cambios' using errcode = '22023';
  end if;
  delete from public.favorites f where f.user_id = v_uid and f.event_id = any (coalesce(p_remove, '{}'));
  insert into public.favorites (user_id, event_id)
    select v_uid, e from unnest(coalesce(p_add, '{}')) e
     where char_length(e) between 1 and 64 and not (e = any (coalesce(p_remove, '{}')))
    on conflict do nothing;
  return coalesce((select array_agg(f.event_id order by f.created_at) from public.favorites f where f.user_id = v_uid), '{}');
end $$;

-- Preferencias (lugar, tipos de plan y filtros). null las borra.
create or replace function public.my_prefs_save(p_prefs jsonb)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Hace falta una sesión' using errcode = '42501';
  end if;
  if p_prefs is not null and (jsonb_typeof(p_prefs) <> 'object' or octet_length(p_prefs::text) > 2000) then
    raise exception 'preferencias no válidas' using errcode = '22023';
  end if;
  insert into public.profiles (user_id, prefs, updated_at, last_seen) values (v_uid, p_prefs, now(), now())
    on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now(), last_seen = now()
    returning updated_at into v_at;
  return v_at;
end $$;

revoke all on function public.my_sync() from public, anon;
revoke all on function public.user_plan_save(text, jsonb, integer, boolean, text) from public, anon;
revoke all on function public.user_plan_history(text) from public, anon;
revoke all on function public.user_plan_restore(text, integer, text) from public, anon;
revoke all on function public.my_favorites_apply(text[], text[]) from public, anon;
revoke all on function public.my_prefs_save(jsonb) from public, anon;
grant execute on function public.my_sync() to authenticated;
grant execute on function public.user_plan_save(text, jsonb, integer, boolean, text) to authenticated;
grant execute on function public.user_plan_history(text) to authenticated;
grant execute on function public.user_plan_restore(text, integer, text) to authenticated;
grant execute on function public.my_favorites_apply(text[], text[]) to authenticated;
grant execute on function public.my_prefs_save(jsonb) to authenticated;

-- ---------------------------------------------------------------- limpieza (pg_cron)
-- Las cuentas anónimas no tienen correo confirmado: la limpieza de altas sin confirmar NO debe tocarlas
-- (borraría los planes de quien usa Planika sin correo).
select cron.schedule('planika-limpiar-sin-confirmar', '17 3 * * *',
  $$delete from auth.users where email_confirmed_at is null and last_sign_in_at is null and is_anonymous = false and created_at < now() - interval '7 days'$$);
-- Papelera: los planes borrados hace más de 30 días desaparecen; las versiones de más de 30 días también,
-- salvo las 3 últimas de cada plan vivo
select cron.schedule('planika-mis-planes-papelera-30-dias', '33 3 * * *',
  $$delete from public.user_plans where deleted_at < now() - interval '30 days';
    delete from public.user_plan_versions v
     where not exists (select 1 from public.user_plans p where p.user_id = v.user_id and p.id = v.id)
        or (v.saved_at < now() - interval '30 days'
            and v.version <= (select p.version from public.user_plans p where p.user_id = v.user_id and p.id = v.id) - 3)$$);
-- Cuentas anónimas sin usar en 12 meses (sin correo no hay forma de recuperarlas): se borran con sus datos
select cron.schedule('planika-anonimos-inactivos-12-meses', '47 3 * * *',
  $$delete from auth.users u
     where u.is_anonymous
       and coalesce((select p.last_seen from public.profiles p where p.user_id = u.id), u.last_sign_in_at, u.created_at)
           < now() - interval '12 months'$$);
