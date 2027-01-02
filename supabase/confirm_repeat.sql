-- Run after panel.sql and correos_organizadores.sql.
create schema if not exists planika_review;
revoke all on schema planika_review from public, anon, authenticated;
create table planika_review.confirmations(
 submission uuid primary key references public.event_submissions(id) on delete cascade,
 token uuid unique default gen_random_uuid(), expires timestamptz not null default now()+interval '24 hours',
 snapshot jsonb not null, recipient text not null, used_at timestamptz
);
alter table planika_review.confirmations enable row level security;
revoke all on planika_review.confirmations from public, anon, authenticated;

create function planika_review.eligible(s public.event_submissions)
returns boolean language sql stable set search_path='' as $$
 select s.status='pending' and s.plan in ('gratis','local_basico')
 and s.data->>'kind'='evento' and s.data->>'time'<>''
 and s.data->>'start'=s.data->>'end' and s.data->>'url' like 'https://%'
 and s.data->>'start' between to_char(current_date+1,'YYYY-MM-DD') and to_char(current_date+180,'YYYY-MM-DD')
 and exists (select from public.event_submissions a
    where a.status='approved' and a.email=s.email and a.plan=s.plan
    and a.decided_at>now()-interval '180 days' and a.data->>'start'=a.data->>'end'
    and a.data->>'start'<s.data->>'start'
    and (a.data-'start'-'end')=(s.data-'start'-'end')
    and not exists(select from planika_review.confirmations c where c.submission=a.id and c.used_at is not null))
 and not exists (select from public.event_submissions b where b.id<>s.id and b.status in ('pending','approved')
    and b.data->>'start'=s.data->>'start' and lower(b.data->>'title')=lower(s.data->>'title')
    and lower(b.data->>'city')=lower(s.data->>'city'))
$$;
revoke all on function planika_review.eligible(public.event_submissions) from public,anon,authenticated;

create function public.confirm_repeat(p_token uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare c planika_review.confirmations; s public.event_submissions;
begin
 select * into c from planika_review.confirmations where token=p_token and expires>now() and used_at is null for update;
 if not found then return false; end if;
 select * into s from public.event_submissions where id=c.submission for update;
 if not found or s.data is distinct from c.snapshot or s.email is distinct from c.recipient
    or planika_review.eligible(s) is not true then return false; end if;
 update public.event_submissions set status='approved',decided_at=now(),changed_at=clock_timestamp(),
 featured=(s.plan<>'gratis' or (select count(*) from public.event_submissions where status='approved')<20) where id=s.id;
 update planika_review.confirmations set token=null,used_at=now(),snapshot='{}',recipient='' where submission=s.id;
 return true;
end $$;
revoke all on function public.confirm_repeat(uuid) from public;
grant execute on function public.confirm_repeat(uuid) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.submit_event(p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e text; s date; en date; t text; pc text; cat text; pl text; newid uuid; d jsonb; k text; hor text := ''; addr text; ig text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 12000 then
    raise exception 'datos no válidos' using errcode = '22023';
  end if;
  if coalesce(p ->> 'hp', '') <> '' then
    return 'ok';  -- campo trampa relleno: bot, se ignora en silencio
  end if;
  e := lower(public._sub_text(p, 'email', 160, 6));
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'email no válido' using errcode = '22023';
  end if;
  -- evento: con fecha; lugar: local o actividad abierta todo el año (escape room, parque de bolas…), sin fecha
  k := coalesce(nullif(public._sub_text(p, 'kind', 10), ''), 'evento');
  if k not in ('evento', 'lugar') then
    raise exception 'kind no válido' using errcode = '22023';
  end if;
  if k = 'evento' then
    begin
      s := (p ->> 'start')::date;
      en := coalesce(nullif(p ->> 'end', '')::date, s);
    exception when others then
      raise exception 'fecha no válida' using errcode = '22023';
    end;
    if s is null or s < current_date or s > current_date + 400 or en < s or en > s + 180 then
      raise exception 'fechas fuera de rango' using errcode = '22023';
    end if;
    t := public._sub_text(p, 'time', 5);
    if t <> '' and t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'hora no válida' using errcode = '22023';
    end if;
    addr := public._sub_text(p, 'address', 160);
  else
    t := '';
    hor := public._sub_text(p, 'horario', 200);
    addr := public._sub_text(p, 'address', 160, 5);  -- un local necesita su dirección
  end if;
  pc := public._sub_text(p, 'province_code', 2, 2);
  if pc !~ '^[0-9]{2}$' or pc::integer < 1 or pc::integer > 53 then
    raise exception 'provincia no válida' using errcode = '22023';
  end if;
  cat := public._sub_text(p, 'category', 20);
  if (cat = '' and k = 'lugar')
     or (cat <> '' and cat not in ('musica', 'escena', 'expos', 'cine', 'deporte', 'gastro', 'infantil', 'navidad',
                                   'fiestas', 'naturaleza', 'charlas', 'ocio', 'parques', 'aventura', 'bienestar',
                                   'experiencias', 'escapadas', 'otros')) then
    raise exception 'categoría no válida' using errcode = '22023';
  end if;
  pl := coalesce(nullif(public._sub_text(p, 'plan', 30), ''), 'gratis');
  if pl not in ('gratis', 'destacado', 'destacado_instagram', 'bono',
                'local_basico', 'local_plus', 'local_premium', 'local_bienvenida') then
    raise exception 'opción no válida' using errcode = '22023';
  end if;
  -- Instagram (opcional), para etiquetar al organizador en el reel y el post: se guarda sin «@» y en minúsculas;
  -- también vale el enlace al perfil (https://www.instagram.com/usuario/)
  ig := lower(public._sub_text(p, 'instagram', 120));
  ig := regexp_replace(ig, '^(https?://)?(www\.)?(instagram\.com/)?@?', '');
  ig := regexp_replace(ig, '[/?#].*$', '');
  if ig <> '' and (ig !~ '^[a-z0-9._]{1,30}$' or ig ~ '^\.|\.$|\.\.') then
    raise exception 'instagram no válido' using errcode = '22023';
  end if;
  if p ? 'free' and jsonb_typeof(p -> 'free') not in ('boolean', 'null') then
    raise exception 'free no válido' using errcode = '22023';
  end if;
  d := jsonb_build_object(
    'kind', k,
    'title', public._sub_text(p, 'title', 140, 3),
    'start', s::text, 'end', en::text, 'time', t, 'horario', hor,
    'city', public._sub_text(p, 'city', 80, 2),
    'province_code', pc,
    'venue', public._sub_text(p, 'venue', 120, 2),
    'address', addr,
    'category', cat,
    'price', public._sub_text(p, 'price', 80),
    'free', coalesce((p ->> 'free')::boolean, false),
    'url', public._sub_url(p, 'url', true),
    'tickets_url', public._sub_url(p, 'tickets_url', false),
    'image', public._sub_url(p, 'image', false),
    'description', public._sub_text(p, 'description', 2000, 20),
    'organizer', public._sub_text(p, 'organizer', 120),
    'instagram', ig);
  if (select count(*) from public.event_submissions where email = e and created_at > now() - interval '1 day') >= 5
     or (select count(*) from public.event_submissions where created_at > now() - interval '1 day') >= 300 then
    raise exception 'demasiados envíos, prueba mañana' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext(e));
  if exists(select from public.event_submissions a where a.email=e and a.data=d
      and a.plan=pl and a.status in ('pending','approved')) then
    raise exception 'envío duplicado' using errcode='22023';
  end if;
  perform set_config('planika.autorepeat',case when p->>'confirm_repeat'='true' then 'yes' else 'no' end,true);
  insert into public.event_submissions (email, plan, data) values (e, pl, d) returning id into newid;
  return left(newid::text, 8);
end $function$
;
CREATE OR REPLACE FUNCTION public._confirm_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  link text; code uuid; same integer; addrs integer; d jsonb := new.data; lugar boolean; pagado boolean;
  citado text; hola text; cuando_k text; cuando text; donde text; opcion text; lanz text; pie text; body text; html text;
begin
  begin
    if coalesce(new.email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      return new;
    end if;
    -- Uno al día por dirección y 50 al día en total
    select count(*) into same from public.event_submissions
     where lower(email) = lower(new.email) and created_at > now() - interval '1 day' and id <> new.id;
    if same > 0 then
      return new;
    end if;
    select count(distinct lower(email)) into addrs from public.event_submissions where created_at > now() - interval '1 day';
    if addrs > 50 then
      return new;
    end if;

    lugar := d ->> 'kind' = 'lugar';
    pagado := coalesce(new.plan, 'gratis') <> 'gratis';
    citado := public._citado(public._mail_safe(d ->> 'title', 140));
    hola := public._mail_safe(d ->> 'organizer', 60);
    opcion := case new.plan when 'destacado' then 'Destacado' when 'destacado_instagram' then 'Destacado + Instagram'
                            when 'local_basico' then 'Básico (9,95 € al mes)' when 'local_plus' then 'Plus (14,95 € al mes)'
                            when 'local_premium' then 'Premium (50 € al mes)'
                            when 'local_bienvenida' then 'Bienvenida (15 días de prueba gratis)'
                            when 'bono' then 'Bono de 5 destacados' else 'Publicar gratis' end;
    if lugar then
      cuando_k := 'Horario';
      cuando := coalesce(nullif(public._mail_safe(d ->> 'horario', 200), ''), 'todo el año');
    else
      cuando_k := 'Cuándo';
      cuando := public._fecha_es(d ->> 'start')
        || case when coalesce(d ->> 'end', '') not in ('', coalesce(d ->> 'start', '')) and public._fecha_es(d ->> 'end') <> ''
                then ' al ' || public._fecha_es(d ->> 'end') else '' end
        || case when coalesce(d ->> 'time', '') ~ '^\d{2}:\d{2}$' then ', a las ' || (d ->> 'time') else '' end;
    end if;
    donde := concat_ws(', ', nullif(public._mail_safe(d ->> 'venue', 120), ''), nullif(public._mail_safe(d ->> 'city', 80), ''));
    -- Oferta de lanzamiento: publicar y destacar es gratis hasta nueva fecha (tarifas al mes, las mismas para todos)
    lanz := case
      when new.plan = 'local_bienvenida'
        then 'Has elegido la bienvenida: 15 días de prueba gratis, con un Reel y una story en Instagram. No tendrás que pagar nada.'
      when pagado
        then 'Sobre el pago: por la oferta de lanzamiento, publicar y destacar es gratis hasta nueva fecha, así que no tendrás que pagar nada.'
      else 'Además, por la oferta de lanzamiento, destacar es gratis hasta nueva fecha.' end;
    pie := 'Te llega este correo porque se ha enviado un evento con tu dirección en «Publica tu evento» de Planika. Si no has sido tú, ignóralo: no publicamos nada sin revisarlo.';

    body := concat_ws(E'\n',
      'Hola' || case when hola <> '' then ', ' || hola else '' end || ':',
      '',
      '¡Gracias por enviar ' || citado || ' a Planika! Lo hemos recibido y lo estamos revisando.',
      '',
      'Esto es lo que nos has mandado:',
      '- ' || cuando_k || ': ' || cuando,
      '- Dónde: ' || donde,
      '- Opción: ' || opcion,
      '',
      'Revisamos cada envío a mano, normalmente en 24–48 horas. Los eventos aprobados entran en la agenda cuando faltan 180 días o menos. Te avisamos cuando la ficha esté visible.',
      '',
      lanz,
      '',
      'Si ves algo mal o quieres añadir algo (entradas, una imagen, el precio), responde a este correo.',
      'Si nos mandas más eventos hoy, los revisamos todos igual: este correo solo te llega una vez al día.',
      '',
      public._firma_texto(),
      '',
      '—',
      pie);
    -- Lo mismo en HTML: todo lo del envío pasa por _html()
    html := public._html_correo(
      '<p style="margin:0 0 14px">Hola' || case when hola <> '' then ', ' || public._html(hola) else '' end || ':</p>'
      || '<p style="margin:0 0 14px">¡Gracias por enviar <b>' || public._html(citado) || '</b> a Planika! Lo hemos recibido y lo estamos revisando.</p>'
      || '<p style="margin:0 0 6px">Esto es lo que nos has mandado:</p>'
      || '<ul style="margin:0 0 14px;padding-left:20px">'
      || '<li><b>' || cuando_k || ':</b> ' || public._html(cuando) || '</li>'
      || '<li><b>Dónde:</b> ' || public._html(donde) || '</li>'
      || '<li><b>Opción:</b> ' || public._html(opcion) || '</li></ul>'
      || '<p style="margin:0 0 14px">Revisamos cada envío a mano, normalmente en <b>24–48 horas</b>. Los eventos aprobados entran en la agenda cuando faltan 180 días o menos. Te avisamos cuando la ficha esté visible.</p>'
      || '<p style="margin:0 0 14px;padding:10px 12px;background-color:#fff6d1;border:2px solid #1a1033;border-radius:10px">⭐ ' || public._html(lanz) || '</p>'
      || '<p style="margin:0 0 14px">Si ves algo mal o quieres añadir algo (entradas, una imagen, el precio), responde a este correo. Si nos mandas más eventos hoy, los revisamos todos igual: este correo solo te llega una vez al día.</p>',
      pie);
    if current_setting('planika.autorepeat',true)='yes' and planika_review.eligible(new::public.event_submissions) then
      delete from planika_review.confirmations where expires<now() and used_at is null;
      insert into planika_review.confirmations(submission,snapshot,recipient)
        values(new.id,new.data,new.email) returning token into code;
      link:='https://planikaapp.com/confirmar-fecha.html#'||code::text;
      body:=concat_ws(E'\n', 'Nueva fecha de '||citado, cuando, donde,
       'Si solicitaste esta fecha y los datos son correctos, confirma su publicación en 24 horas.',link,
       'Si no la confirmas, queda en revisión. Si no reconoces el envío, responde a este correo.');
      html:=public._html_correo('<p>Nueva fecha de '||public._html(citado)||'</p><p>'||
        public._html(cuando)||' · '||public._html(donde)||'</p><p>Si solicitaste esta fecha y los datos son correctos, tienes 24 horas para confirmarla.</p><p><a href="'||link||'">Revisar y confirmar fecha</a></p>',
        'Sin confirmación, queda en revisión. Si no reconoces el envío, responde a este correo.');
    end if;
    perform public._mail_send(new.email, case when lugar then 'Hemos recibido tu local en Planika' else 'Hemos recibido tu evento en Planika' end,
                              html, body, 'publica-tu-evento-confirmacion');
  exception when others then
    raise warning 'confirmación de envío: %', sqlerrm;  -- pase lo que pase con el correo, el envío se guarda
  end;
  return new;
end $function$
;