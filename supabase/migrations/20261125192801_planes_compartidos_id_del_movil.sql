-- El id lo genera el móvil (16 bytes aleatorios), para poder compartir el enlace al momento (el menú de compartir
-- del iPhone exige el toque del usuario y no puede esperar a la red); el plan se crea en paralelo.
drop function if exists public.shared_plan_create(jsonb);

create or replace function public.shared_plan_create(p_id text, p_plan jsonb)
returns table (plan_version integer, plan_updated timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'id no válido' using errcode = '22023';
  end if;
  if not public._shared_plan_valid(p_plan) then
    raise exception 'plan no válido' using errcode = '22023';
  end if;
  insert into public.shared_plans (id, plan) values (p_id, public._shared_plan_clean(p_plan));
  return query select s.version, s.updated_at from public.shared_plans s where s.id = p_id;
exception when unique_violation then
  raise exception 'id en uso' using errcode = '23505';
end $$;

revoke all on function public.shared_plan_create(text, jsonb) from public;
grant execute on function public.shared_plan_create(text, jsonb) to anon, authenticated;
