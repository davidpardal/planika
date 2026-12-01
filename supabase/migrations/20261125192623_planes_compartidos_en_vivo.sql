-- Planes compartidos en vivo de «Mis planes». Sin cuentas: quien tiene el enlace (id secreto, 128 bits) lo ve y
-- lo edita. Solo se accede con las funciones de abajo; la tabla no tiene políticas, así que nadie puede listarla.
create table if not exists public.shared_plans (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  plan jsonb not null check (octet_length(plan::text) <= 16000),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.shared_plans is 'Planes compartidos en vivo de «Mis planes» (nombre, planes de la agenda con su día y notas). Quien tiene el enlace los ve y los edita. Se borran 6 meses después del último cambio.';
create index if not exists shared_plans_updated_at_idx on public.shared_plans (updated_at);
alter table public.shared_plans enable row level security;
revoke all on public.shared_plans from anon, authenticated;

create or replace function public._shared_plan_valid(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object'
    and octet_length(p::text) <= 16000
    and jsonb_typeof(coalesce(p->'n', '""'::jsonb)) = 'string' and char_length(coalesce(p->>'n', '')) <= 60
    and jsonb_typeof(coalesce(p->'i', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(p->'i', '[]'::jsonb)) <= 40
    and jsonb_typeof(coalesce(p->'o', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(p->'o', '[]'::jsonb)) <= 20
$$;

create or replace function public._shared_plan_clean(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('n', coalesce(p->'n', '""'::jsonb), 'i', coalesce(p->'i', '[]'::jsonb), 'o', coalesce(p->'o', '[]'::jsonb))
$$;

create or replace function public.shared_plan_create(p_plan jsonb)
returns table (plan_id text, plan_version integer, plan_updated timestamptz)
language plpgsql security definer set search_path = '' as $$
declare new_id text;
begin
  if not public._shared_plan_valid(p_plan) then
    raise exception 'plan no válido' using errcode = '22023';
  end if;
  new_id := translate(rtrim(encode(extensions.gen_random_bytes(16), 'base64'), '='), '+/', '-_');
  insert into public.shared_plans (id, plan) values (new_id, public._shared_plan_clean(p_plan));
  return query select s.id, s.version, s.updated_at from public.shared_plans s where s.id = new_id;
end $$;

create or replace function public.shared_plan_get(p_ids text[])
returns table (plan_id text, plan jsonb, plan_version integer, plan_updated timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.plan, s.version, s.updated_at from public.shared_plans s where s.id = any (p_ids[1:20])
$$;

create or replace function public.shared_plan_save(p_id text, p_plan jsonb)
returns table (plan_version integer, plan_updated timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if not public._shared_plan_valid(p_plan) then
    raise exception 'plan no válido' using errcode = '22023';
  end if;
  return query
    update public.shared_plans s
       set plan = public._shared_plan_clean(p_plan), version = s.version + 1, updated_at = now()
     where s.id = p_id
     returning s.version, s.updated_at;
end $$;

-- Para la actualización diaria de la web: mantiene el proyecto activo (el plan gratis se pausa tras una semana sin uso)
create or replace function public.shared_plan_ping()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.shared_plans
$$;

revoke all on function public._shared_plan_valid(jsonb) from public, anon, authenticated;
revoke all on function public._shared_plan_clean(jsonb) from public, anon, authenticated;
revoke all on function public.shared_plan_create(jsonb) from public;
revoke all on function public.shared_plan_get(text[]) from public;
revoke all on function public.shared_plan_save(text, jsonb) from public;
revoke all on function public.shared_plan_ping() from public;
grant execute on function public.shared_plan_create(jsonb) to anon, authenticated;
grant execute on function public.shared_plan_get(text[]) to anon, authenticated;
grant execute on function public.shared_plan_save(text, jsonb) to anon, authenticated;
grant execute on function public.shared_plan_ping() to anon, authenticated;

-- Se borran 6 meses después del último cambio
select cron.schedule('planika-planes-compartidos-6-meses', '27 3 * * *',
  $$delete from public.shared_plans where updated_at < now() - interval '6 months'$$);
