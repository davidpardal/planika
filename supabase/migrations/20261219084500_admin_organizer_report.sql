-- Only aggregate interactions for approved listings. Keep contact details in admin_overview.
create function public.admin_organizer_report(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Europe/Madrid')::date;
begin
  if public.is_admin() is not true then raise exception 'Forbidden' using errcode='42501'; end if;
  if p_days is null or p_days not in (7,28,90) then raise exception 'Invalid period'; end if;
  return jsonb_build_object(
    'end_day',today,'start_day',today-p_days+1,'previous_start',today-2*p_days+1,'previous_end',today-p_days,
    'first_day',(select min(day) from planika_metrics.daily),
    'rows',(select coalesce(jsonb_agg(r),'[]'::jsonb) from (
      select s.id, d.action, sum(d.n) filter(where d.day>today-p_days) as current_n,
        sum(d.n) filter(where d.day<=today-p_days) as previous_n
      from public.event_submissions s join planika_metrics.daily d
        on d.event_id=left(encode(extensions.digest('Organizadores|org-'||left(s.id::text,8),'sha1'),'hex'),14)
      where s.status='approved' and d.day between today-2*p_days+1 and today
      group by s.id,d.action
    ) r));
end $$;
revoke all on function public.admin_organizer_report(integer) from public,anon;
grant execute on function public.admin_organizer_report(integer) to authenticated;
