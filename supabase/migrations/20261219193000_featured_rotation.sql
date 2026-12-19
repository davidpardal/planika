-- Solo agregados diarios. Sin acceso directo desde la API.
create schema if not exists planika_metrics;
revoke all on schema planika_metrics from public, anon, authenticated;
create table if not exists planika_metrics.daily (
  day date not null, event_id text not null, slug text not null,
  action text not null, n bigint not null default 1,
  primary key(day,event_id,action)
);
alter table planika_metrics.daily enable row level security;
revoke all on planika_metrics.daily from public, anon, authenticated;

create or replace function public.record_planika_metrics(p_batch jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_batch) is distinct from 'array' or jsonb_array_length(p_batch)>30
     or pg_column_size(p_batch)>16384 then raise exception 'Invalid batch'; end if;
  insert into planika_metrics.daily as d(day,event_id,slug,action)
  select (now() at time zone 'Europe/Madrid')::date, right(path,14), min(path), kind
  from jsonb_to_recordset(p_batch) as a(path text,kind text)
  where path ~ '^([a-z0-9-]{1,60}-)?[a-f0-9]{14}$'
    and kind in ('visible','detail','ticket','info','favorite','share','calendar',
                 'feat_visible','feat_open','feat_ticket','feat_info')
  group by right(path,14),kind order by 2,4
  on conflict(day,event_id,action) do update set n=d.n+1,slug=excluded.slug;
end $$;
revoke all on function public.record_planika_metrics(jsonb) from public,authenticated;
grant execute on function public.record_planika_metrics(jsonb) to anon;

create or replace function public.admin_planika_metrics(p_days integer default 28)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if public.is_admin() is not true then raise exception 'Forbidden' using errcode='42501'; end if;
  if p_days is null or p_days not in (7,28,90) then raise exception 'Invalid period'; end if;
  return (select coalesce(jsonb_agg(r),'[]'::jsonb) from (
    select event_id, (array_agg(slug order by day desc))[1] as slug,
      sum(n) filter(where action='visible') as visible,
      sum(n) filter(where action='detail') as detail,
      sum(n) filter(where action='ticket') as ticket,
      sum(n) filter(where action='info') as info,
      sum(n) filter(where action='favorite') as favorite,
      sum(n) filter(where action='share') as share,
      sum(n) filter(where action='calendar') as calendar,
      sum(n) filter(where action='feat_visible') as feat_visible,
      sum(n) filter(where action='feat_open') as feat_open,
      sum(n) filter(where action='feat_ticket') as feat_ticket,
      sum(n) filter(where action='feat_info') as feat_info
    from planika_metrics.daily
    where day >= (now() at time zone 'Europe/Madrid')::date - (p_days-1)
    group by event_id order by sum(n) filter(where action in ('ticket','info')) desc nulls last,event_id
  ) r);
end $$;
revoke all on function public.admin_planika_metrics(integer) from public,anon;
grant execute on function public.admin_planika_metrics(integer) to authenticated;

-- Solo devuelve una selección de IDs públicos para rotar, nunca cifras ni datos de contacto.
-- El generador aporta los destacados vigentes. Se favorece a los menos vistos en 7 días.
create function public.planika_rotation(p_ids text[])
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  if cardinality(p_ids) > 500 or pg_column_size(p_ids)>16384 then raise exception 'Invalid ids'; end if;
  return (
    with eligible as (
      select distinct left(encode(extensions.digest('Organizadores|org-'||left(s.id::text,8),'sha1'),'hex'),14) as id
      from public.event_submissions s where s.status='approved' and s.featured
    ), totals as (
      select e.id, coalesce(sum(d.n),0) as impressions
      from eligible e left join planika_metrics.daily d on d.event_id=e.id
        and d.action='feat_visible' and d.day >= (now() at time zone 'Europe/Madrid')::date-6
      group by e.id
    )
    select coalesce(array_agg(id order by id),'{}'::text[]) from totals
    where id=any(p_ids) and impressions < (select avg(impressions) from totals where impressions>0)
  );
end $$;
revoke all on function public.planika_rotation(text[]) from public, authenticated;
grant execute on function public.planika_rotation(text[]) to anon;
