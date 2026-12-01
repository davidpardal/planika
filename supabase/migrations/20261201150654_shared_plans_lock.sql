-- Planes compartidos de solo lectura: quien crea el plan guarda una clave en su móvil (aquí solo su huella SHA-256)
-- y puede bloquearlo. Bloqueado, solo se guarda con esa clave; los demás lo ven y reciben los cambios.
-- Compatible con la web anterior: p_owner y p_key son opcionales y shared_plan_get solo añade columnas.
alter table public.shared_plans
  add column if not exists owner_hash text,
  add column if not exists locked boolean not null default false;

create or replace function public._shared_plan_key_hash(p_key text)
returns text language sql immutable set search_path to '' as $$
  select case when p_key ~ '^[A-Za-z0-9_-]{22}$' then encode(sha256(convert_to(p_key, 'UTF8')), 'hex') end
$$;
revoke all on function public._shared_plan_key_hash(text) from public, anon, authenticated;

drop function if exists public.shared_plan_create(text, jsonb);
create function public.shared_plan_create(p_id text, p_plan jsonb, p_owner text default null)
returns table(plan_version integer, plan_updated timestamptz)
language plpgsql security definer set search_path to '' as $$
begin
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'id no válido' using errcode = '22023';
  end if;
  if not public._shared_plan_valid(p_plan) then
    raise exception 'plan no válido' using errcode = '22023';
  end if;
  insert into public.shared_plans (id, plan, owner_hash)
    values (p_id, public._shared_plan_clean(p_plan), public._shared_plan_key_hash(p_owner));
  return query select s.version, s.updated_at from public.shared_plans s where s.id = p_id;
exception when unique_violation then
  raise exception 'id en uso' using errcode = '23505';
end $$;

drop function if exists public.shared_plan_save(text, jsonb);
create function public.shared_plan_save(p_id text, p_plan jsonb, p_key text default null)
returns table(plan_version integer, plan_updated timestamptz)
language plpgsql security definer set search_path to '' as $$
declare v_owner text; v_locked boolean;
begin
  if not public._shared_plan_valid(p_plan) then
    raise exception 'plan no válido' using errcode = '22023';
  end if;
  select s.owner_hash, s.locked into v_owner, v_locked from public.shared_plans s where s.id = p_id;
  if found and v_locked and (v_owner is null or public._shared_plan_key_hash(p_key) is distinct from v_owner) then
    raise exception 'plan bloqueado por quien lo creó' using errcode = 'PT423';  -- HTTP 423 (Locked)
  end if;
  return query
    update public.shared_plans s
       set plan = public._shared_plan_clean(p_plan), version = s.version + 1, updated_at = now()
     where s.id = p_id
     returning s.version, s.updated_at;
end $$;

drop function if exists public.shared_plan_get(text[]);
create function public.shared_plan_get(p_ids text[])
returns table(plan_id text, plan jsonb, plan_version integer, plan_updated timestamptz, plan_locked boolean, plan_owned boolean)
language sql stable security definer set search_path to '' as $$
  select s.id, s.plan, s.version, s.updated_at, s.locked, s.owner_hash is not null
    from public.shared_plans s where s.id = any (p_ids[1:20])
$$;

-- Bloquear o desbloquear. Un plan sin dueño (creado antes de esto) pasa a ser de quien lo bloquee primero.
create function public.shared_plan_lock(p_id text, p_key text, p_locked boolean)
returns table(plan_version integer, plan_locked boolean)
language plpgsql security definer set search_path to '' as $$
declare v_owner text; v_hash text := public._shared_plan_key_hash(p_key);
begin
  if v_hash is null then
    raise exception 'clave no válida' using errcode = '22023';
  end if;
  select s.owner_hash into v_owner from public.shared_plans s where s.id = p_id for update;
  if not found then
    raise exception 'el plan no existe' using errcode = 'PT404';
  end if;
  if v_owner is not null and v_owner <> v_hash then
    raise exception 'solo quien lo creó puede bloquearlo' using errcode = 'PT403';
  end if;
  return query
    update public.shared_plans s
       set owner_hash = v_hash, locked = coalesce(p_locked, false), version = s.version + 1, updated_at = now()
     where s.id = p_id
     returning s.version, s.locked;
end $$;

revoke all on function public.shared_plan_create(text, jsonb, text) from public;
revoke all on function public.shared_plan_save(text, jsonb, text) from public;
revoke all on function public.shared_plan_get(text[]) from public;
revoke all on function public.shared_plan_lock(text, text, boolean) from public;
grant execute on function public.shared_plan_create(text, jsonb, text) to anon, authenticated;
grant execute on function public.shared_plan_save(text, jsonb, text) to anon, authenticated;
grant execute on function public.shared_plan_get(text[]) to anon, authenticated;
grant execute on function public.shared_plan_lock(text, text, boolean) to anon, authenticated;
