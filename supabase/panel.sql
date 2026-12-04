-- Panel de Planika (planikaapp.com/panel.html): aprobar o descartar los envíos de «Publica tu evento», ver quién los
-- manda, las cuentas y las visitas (migración «panel_envios_cuentas»). Se apoya en eventos_organizadores.sql y en las
-- migraciones de cuentas, y sustituye la revisión diaria por GitHub (event_submissions_pending y su incidencia).
--
-- - Cada envío tiene estado: pendiente, aprobado o descartado. Solo lo cambia una cuenta de administración (tabla
--   admins, por correo y con el correo confirmado) desde el panel, con admin_decide().
-- - Destacados: los 20 primeros aprobados salen todos destacados; después, solo los que eligieron una opción de
--   destacado. Se decide al aprobar y se guarda en el envío (featured).
-- - approved_events(): lo aprobado, para publicarlo (sin correos: es lo que ya sale en la web). Lo lee la
--   actualización de la web; submissions_changed_at() le dice cuándo hubo la última decisión para publicarla en la
--   siguiente hora.
-- - Lo pendiente y lo descartado ya no es público: event_submissions_pending() se borra.
-- - Retención: a los 6 meses se borran los envíos, salvo los aprobados que siguen publicados, que se quedan sin el
--   correo del organizador.

alter table public.event_submissions
  add column if not exists status text not null default 'pending',
  add column if not exists decided_at timestamptz,
  add column if not exists changed_at timestamptz,
  add column if not exists featured boolean not null default false;
alter table public.event_submissions drop constraint if exists event_submissions_status_check;
alter table public.event_submissions add constraint event_submissions_status_check check (status in ('pending', 'approved', 'discarded'));
create index if not exists event_submissions_status_idx on public.event_submissions (status, decided_at);

create table if not exists public.admins (email text primary key check (email = lower(email)));
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
-- Los correos con acceso NO van aquí (el repositorio es público): se añaden al aplicar la migración, a mano:
--   insert into public.admins (email) values ('…') on conflict do nothing;
-- Sin filas en admins nadie tiene acceso.

-- ¿La sesión es de administración? Cuenta con correo confirmado (no anónima) que está en admins.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join public.admins a on a.email = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null and not coalesce(u.is_anonymous, false));
$$;

create or replace function public._admin_only()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'solo para administración' using errcode = '42501';
  end if;
end $$;

-- Todo lo que enseña el panel menos las visitas (que vienen de Google Analytics por la función panel-visitas)
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._admin_only();
  return jsonb_build_object(
    'submissions', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'ref', left(s.id::text, 8), 'created_at', s.created_at, 'email', s.email,
               'plan', s.plan, 'status', s.status, 'decided_at', s.decided_at, 'featured', s.featured, 'data', s.data)
             order by s.created_at desc)
      from public.event_submissions s), '[]'::jsonb),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object('email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
               'last_seen', pr.last_seen, 'confirmed', u.email_confirmed_at is not null,
               'plans', (select count(*) from public.user_plans p where p.user_id = u.id and p.deleted_at is null),
               'favorites', (select count(*) from public.favorites f where f.user_id = u.id))
             order by greatest(u.last_sign_in_at, pr.last_seen, u.created_at) desc)
      from auth.users u left join public.profiles pr on pr.user_id = u.id
      where not coalesce(u.is_anonymous, false) and coalesce(u.email, '') <> ''), '[]'::jsonb),
    'anonymous', (select count(*) from auth.users u where coalesce(u.is_anonymous, false)),
    'anonymous_7d', (select count(*) from auth.users u left join public.profiles pr on pr.user_id = u.id
                     where coalesce(u.is_anonymous, false)
                       and greatest(u.last_sign_in_at, pr.last_seen, u.created_at) > now() - interval '7 days'),
    'launch_left', greatest(0, 20 - (select count(*) from public.event_submissions where status = 'approved')),
    'now', now());
end $$;

-- Aprobar, descartar o devolver a pendiente. Al aprobar se decide si sale destacado (20 primeros, o si lo eligió).
create or replace function public.admin_decide(p_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.event_submissions;
  approved_before integer;
begin
  perform public._admin_only();
  if p_status is null or p_status not in ('pending', 'approved', 'discarded') then
    raise exception 'estado no válido' using errcode = '22023';
  end if;
  select * into r from public.event_submissions where id = p_id for update;
  if not found then
    raise exception 'ese envío ya no existe' using errcode = 'P0002';
  end if;
  if r.status = p_status then  -- ya estaba así (doble toque, otra pestaña): no cambia nada, tampoco su destacado
    return jsonb_build_object('id', r.id, 'status', r.status, 'decided_at', r.decided_at, 'featured', r.featured);
  end if;
  if p_status = 'approved' then
    select count(*) into approved_before from public.event_submissions where status = 'approved' and id <> p_id;
    update public.event_submissions
       set status = 'approved', decided_at = now(), changed_at = clock_timestamp(),
           featured = (approved_before < 20 or plan <> 'gratis')
     where id = p_id returning * into r;
  else
    update public.event_submissions
       set status = p_status, decided_at = case when p_status = 'pending' then null else now() end,
           changed_at = clock_timestamp(), featured = false
     where id = p_id returning * into r;
  end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'decided_at', r.decided_at, 'featured', r.featured);
end $$;

-- Lo aprobado, para publicarlo en la web (sin correos)
create or replace function public.approved_events()
returns table (sub_id uuid, decided_at timestamptz, featured boolean, plan text, data jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, s.decided_at, s.featured, s.plan, s.data
  from public.event_submissions s where s.status = 'approved' order by s.decided_at, s.id
$$;

create or replace function public.submissions_changed_at()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select max(changed_at) from public.event_submissions
$$;

drop function if exists public.event_submissions_pending();

revoke all on function public.is_admin() from public, anon;
revoke all on function public._admin_only() from public, anon, authenticated;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_decide(uuid, text) from public, anon;
revoke all on function public.approved_events() from public;
revoke all on function public.submissions_changed_at() from public;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_decide(uuid, text) to authenticated;
grant execute on function public.approved_events() to anon, authenticated;
grant execute on function public.submissions_changed_at() to anon, authenticated;

-- Retención: lo publicado sigue mientras esté publicado (sin el correo); el resto se borra a los 6 meses
select cron.schedule('planika-envios-organizadores-6-meses', '41 3 * * *', $$
  delete from public.event_submissions
   where created_at < now() - interval '6 months'
     and not (status = 'approved'
              and (coalesce(data ->> 'kind', '') = 'lugar'
                   or coalesce(nullif(data ->> 'end', ''), data ->> 'start', '') >= current_date::text));
  update public.event_submissions set email = '' where created_at < now() - interval '6 months' and email <> '';
$$);
