-- Panel de Planika, pestaña «Contactos»: a quién hemos escrito para que publique en Planika (locales y ayuntamientos),
-- cuántos correos se han mandado, quién ha respondido y quién no (migración «panel_contactos»).
--
-- - outreach_contacts: una fila por organización (el dominio de su correo; en correos gratuitos, la dirección). La
--   rellena a mano una sincronización con el Gmail de Planika y la hoja de contactos, que se ejecuta como SQL desde
--   fuera (borra y vuelve a escribir todo): aquí no hay ni un correo, el repositorio es público.
-- - Cerrada a todo el mundo (RLS sin políticas y sin permisos): solo se lee con admin_outreach(), que comprueba que la
--   sesión es de administración (is_admin, supabase/panel.sql).
-- - «Ha publicado» no se guarda: se calcula al leer, si hay un envío de «Publica tu evento» (no descartado) desde una de
--   sus direcciones o desde su dominio.

create table if not exists public.outreach_contacts (
  key text primary key check (key = lower(key)),
  name text not null,
  kind text not null default 'local' check (kind in ('local', 'ayuntamiento')),
  tipo text,
  city text,
  province text,
  emails text[] not null default '{}',
  channel text not null check (channel in ('email', 'formulario')),
  first_at timestamptz not null,
  emails_sent integer not null default 0 check (emails_sent >= 0),
  last_sent_at timestamptz,
  last_reply_at timestamptz,
  status text not null check (status in ('sin_respuesta', 'automatica', 'rebote', 'respondio', 'baja')),
  pending_reply boolean not null default false,
  note text,
  synced_at timestamptz not null default now()
);
alter table public.outreach_contacts enable row level security;
revoke all on public.outreach_contacts from anon, authenticated;

-- Columnas del embudo (migración «panel_contactos_embudo»): las saca la sincronización de la conversación de cada contacto.
--   accepted       si / dudoso / no: respondió a nuestro primer contacto (sí / con dudas o preguntas / no le interesa)
--   info_sent      le mandamos la información después de su respuesta (info_sent_at: cuándo)
--   replied_after  volvió a contestar después de recibir la información
--   wants          si / no: ha dicho que quiere publicar (o que no)
--   waiting        lo han pasado a otra persona o departamento y no hay más
alter table public.outreach_contacts
  add column if not exists accepted text check (accepted in ('si', 'dudoso', 'no')),
  add column if not exists info_sent boolean not null default false,
  add column if not exists info_sent_at timestamptz,
  add column if not exists replied_after boolean not null default false,
  add column if not exists wants text check (wants in ('si', 'no')),
  add column if not exists waiting boolean not null default false;

-- «Lo que ha enviado»: sus envíos de «Publica tu evento» (por su dirección o su dominio, nunca por un dominio de correo
-- gratuito), con lo que rellenaron; «submission» es el estado del más avanzado (aprobado antes que pendiente).
create or replace function public.admin_outreach()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._admin_only();
  return jsonb_build_object(
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'kind', c.kind, 'tipo', c.tipo, 'city', c.city,
               'province', c.province, 'emails', to_jsonb(c.emails), 'channel', c.channel, 'first_at', c.first_at,
               'emails_sent', c.emails_sent, 'last_sent_at', c.last_sent_at, 'last_reply_at', c.last_reply_at,
               'status', c.status, 'pending_reply', c.pending_reply, 'note', c.note,
               'accepted', c.accepted, 'info_sent', c.info_sent, 'info_sent_at', c.info_sent_at,
               'replied_after', c.replied_after, 'wants', c.wants, 'waiting', c.waiting,
               'submission', (select s.status from public.event_submissions s
                              where s.status <> 'discarded' and s.email <> ''
                                and (lower(s.email) = any (c.emails)
                                     or (position('@' in c.key) = 0 and split_part(lower(s.email), '@', 2) = c.key))
                              order by (s.status = 'approved') desc, s.created_at desc limit 1),
               'submissions', coalesce((
                 select jsonb_agg(jsonb_build_object('id', s.id, 'created_at', s.created_at, 'status', s.status,
                          'featured', s.featured, 'plan', s.plan,
                          'data', jsonb_build_object('title', s.data->>'title', 'kind', s.data->>'kind', 'start', s.data->>'start',
                                    'end', s.data->>'end', 'time', s.data->>'time', 'city', s.data->>'city',
                                    'category', s.data->>'category', 'description', left(s.data->>'description', 400)))
                        order by s.created_at desc)
                 from public.event_submissions s
                 where s.email <> ''
                   and (lower(s.email) = any (c.emails)
                        or (position('@' in c.key) = 0 and split_part(lower(s.email), '@', 2) = c.key))), '[]'::jsonb))
             order by c.first_at desc, c.name)
      from public.outreach_contacts c), '[]'::jsonb),
    'synced_at', (select max(synced_at) from public.outreach_contacts),
    'now', now());
end $$;
revoke all on function public.admin_outreach() from public, anon;
grant execute on function public.admin_outreach() to authenticated;
