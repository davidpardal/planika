-- Correos automáticos a quien usa «Publica tu evento» (migración «correos_organizadores»). Se apoya en
-- eventos_organizadores.sql y panel.sql, y usa la misma clave y remitente de Brevo (Vault) que aviso_envios.sql.
--
-- 1. «Hemos recibido tu evento»: al guardar un envío (trigger). Qué ha enviado (título, cuándo, dónde, opción), que lo
--    revisamos a mano y en cuánto se suele publicar, y lo que cuesta su opción (lanzamiento: destacar es gratis).
-- 2. «Tu evento ya está en Planika»: cuando su ficha ya está en la web. Tras cada publicación, la actualización de la
--    web (tools/avisar_publicados.py, en update.yml) llama a organizer_published() con los envíos aprobados que han
--    salido y la ruta de su ficha. Va con el enlace, si sale destacado (y si es gratis por el lanzamiento) o cómo
--    destacarlo. Uno por envío, nunca más (published_notified_at).
--
-- Los dos van en HTML y texto, firmados por David y Ion con el logotipo de Planika (site/email-logo.png), la web y el
-- Instagram; «responder a» es el buzón de Planika. pg_net es asíncrono: si Brevo falla o tarda, nada se pierde (el envío
-- se guarda; el de publicado se reintenta en la siguiente publicación). Sin clave en Vault no se manda nada.
--
-- Contra el abuso:
-- - El formulario no comprueba que el correo sea de quien lo escribe: el de recibido sale una vez al día por dirección
--   (el primer envío del día; el correo lo dice) y como mucho 50 al día en total (comparten el cupo diario de Brevo con
--   los correos de acceso).
-- - Nada de la descripción ni de los enlaces del envío; de lo que se cita se quita cualquier cosa con pinta de enlace
--   (http…, www…, dominio.com), los saltos de línea y los caracteres de control, y en el HTML todo va escapado. Los únicos
--   enlaces e imágenes de los correos son de Planika.
-- - organizer_published() se puede llamar con la clave pública, pero solo escribe a envíos aprobados y todavía sin
--   avisar, y solo con el enlace de SU ficha: el nombre del archivo tiene que acabar en el id del evento, que se calcula
--   aquí igual que en planes/util.py (sha1 de «Organizadores|org-» + 8 primeros del envío). Como mucho 100 al día.

create extension if not exists pgcrypto with schema extensions;

alter table public.event_submissions add column if not exists published_notified_at timestamptz;

-- ---------------------------------------------------------------- piezas comunes

-- Texto del envío apto para citarlo en un correo: una línea, sin enlaces ni caracteres de control, acortado
create or replace function public._mail_safe(t text, n integer)
returns text language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(t, ''),
    '[[:cntrl:]]+', ' ', 'g'),
    '(https?://|www\.)\S*', '[enlace]', 'gi'),
    '\S+\.(com|es|net|org|eu|io|info|biz|xyz|top|site|online|ru|cn|link|click|shop|app|me|co|ly|gl|to|cat|eus|gal)(/\S*)?(?=\s|$|[),.;:!?»"])', '[enlace]', 'gi'),
    '\s+', ' ', 'g')), n)
$$;

-- Texto → HTML escapado
create or replace function public._html(t text)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;')
$$;

-- Fecha ISO → «sábado 20 de diciembre»
create or replace function public._fecha_es(d text)
returns text language plpgsql immutable set search_path = '' as $$
declare dt date;
begin
  if coalesce(d, '') !~ '^\d{4}-\d{2}-\d{2}$' then return ''; end if;
  dt := d::date;
  return (array['lunes','martes','miércoles','jueves','viernes','sábado','domingo'])[extract(isodow from dt)::int]
    || ' ' || extract(day from dt)::int || ' de '
    || (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from dt)::int];
exception when others then
  return '';
end $$;

-- Título citado: «…», o “…” si ya lleva « »
create or replace function public._citado(t text)
returns text language sql immutable set search_path = '' as $$
  select case when t like '%«%' then '“' || t || '”' else '«' || t || '»' end
$$;

create or replace function public._firma_texto()
returns text language sql immutable set search_path = '' as $$
  select E'David y Ion\nPlanika · https://planikaapp.com\nInstagram: @planikaapp · https://www.instagram.com/planikaapp/'
$$;

create or replace function public._firma_html()
returns text language sql immutable set search_path = '' as $$
  select '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;border-top:2px solid #1a1033"><tr><td style="padding:14px 0 0">'
    || '<p style="margin:0 0 10px;font-weight:800;font-size:16px">David y Ion</p>'
    || '<a href="https://planikaapp.com" style="text-decoration:none"><img src="https://planikaapp.com/email-logo.png" width="220" height="56" alt="Planika" style="display:block;border:0;outline:none"></a>'
    || '<p style="margin:10px 0 0;font-size:14px">'
    || '<a href="https://planikaapp.com" style="color:#1a1033;font-weight:700">planikaapp.com</a>'
    || ' &nbsp;·&nbsp; <a href="https://www.instagram.com/planikaapp/" style="color:#ff3d81;font-weight:700;text-decoration:none">'
    || '<img src="https://planikaapp.com/instagram-glyph.png" width="14" height="14" alt="" style="vertical-align:-2px;border:0"> @planikaapp</a></p>'
    || '</td></tr></table>'
$$;

create or replace function public._html_correo(cuerpo text, pie text)
returns text language sql immutable set search_path = '' as $$
  select '<div style="font-family:-apple-system,BlinkMacSystemFont,''Segoe UI'',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1033;max-width:560px">'
    || cuerpo || public._firma_html()
    || '<p style="margin:24px 0 0;font-size:12px;color:#6b6480">' || public._html(pie) || '</p></div>'
$$;

-- Manda un correo por Brevo (pg_net, asíncrono). false si falta pg_net, Vault o la clave: no se ha mandado.
create or replace function public._brevo_send(p_to text, p_subject text, p_html text, p_text text, p_tag text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare k text; snd text;
begin
  if to_regclass('vault.decrypted_secrets') is null
     or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return false;
  end if;
  execute 'select max(decrypted_secret) filter (where name = $1), max(decrypted_secret) filter (where name = $2)
           from vault.decrypted_secrets where name in ($1, $2)'
    into k, snd using 'planika_brevo_api_key', 'planika_brevo_sender';
  if coalesce(k, '') = '' or coalesce(snd, '') = '' then
    return false;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
    using 'https://api.brevo.com/v3/smtp/email',
      jsonb_build_object(
        'sender', jsonb_build_object('name', 'Planika', 'email', snd),
        'to', jsonb_build_array(jsonb_build_object('email', p_to)),
        'replyTo', jsonb_build_object('email', 'planikaapp.com@gmail.com', 'name', 'Planika'),
        'subject', p_subject,
        'htmlContent', p_html,
        'textContent', p_text,
        'tags', jsonb_build_array(p_tag)),
      jsonb_build_object('api-key', k, 'Content-Type', 'application/json', 'accept', 'application/json');
  return true;
end $$;

-- ---------------------------------------------------------------- 1. «Hemos recibido tu evento»

create or replace function public._confirm_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  same integer; addrs integer; d jsonb := new.data; lugar boolean; pagado boolean;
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
    -- Eventos: oferta de lanzamiento, destacar es gratis hasta nueva fecha. Locales: tarifa al mes o 15 días de prueba.
    lanz := case
      when new.plan = 'local_bienvenida'
        then 'Has elegido la bienvenida: 15 días de prueba gratis, con un Reel y una story en Instagram. No tendrás que pagar nada.'
      when new.plan like 'local\_%'
        then 'Sobre la tarifa: todavía no se cobra desde la web. Antes de activarla te escribimos para contarte cómo pagarla.'
      when pagado
        then 'Sobre el pago: estamos de lanzamiento y destacar un evento es gratis hasta nueva fecha, así que no tendrás que pagar nada.'
      else 'Además, estamos de lanzamiento: destacar un evento es gratis hasta nueva fecha.' end;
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
      'Revisamos cada envío a mano para evitar errores y spam. Normalmente lo publicamos en 24–48 horas y te escribimos en cuanto esté en la web.',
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
      || '<p style="margin:0 0 14px">Revisamos cada envío a mano para evitar errores y spam. Normalmente lo publicamos en <b>24–48 horas</b> y te escribimos en cuanto esté en la web.</p>'
      || '<p style="margin:0 0 14px;padding:10px 12px;background:#fff6d1;border:2px solid #1a1033;border-radius:10px">⭐ ' || public._html(lanz) || '</p>'
      || '<p style="margin:0 0 14px">Si ves algo mal o quieres añadir algo (entradas, una imagen, el precio), responde a este correo. Si nos mandas más eventos hoy, los revisamos todos igual: este correo solo te llega una vez al día.</p>',
      pie);
    perform public._brevo_send(new.email, case when lugar then 'Hemos recibido tu local en Planika' else 'Hemos recibido tu evento en Planika' end,
                               html, body, 'publica-tu-evento-confirmacion');
  exception when others then
    raise warning 'confirmación de envío: %', sqlerrm;  -- pase lo que pase con el correo, el envío se guarda
  end;
  return new;
end $$;

drop trigger if exists event_submissions_confirm on public.event_submissions;
create trigger event_submissions_confirm after insert on public.event_submissions
  for each row execute function public._confirm_submission();

-- ---------------------------------------------------------------- 2. «Tu evento ya está en Planika»

-- Id del evento publicado de un envío (como make_id("Organizadores", "org-" + 8 primeros) en planes/util.py)
create or replace function public._org_event_id(p_id uuid)
returns text language sql immutable set search_path = '' as $$
  select left(encode(extensions.digest('Organizadores|org-' || left(p_id::text, 8), 'sha1'), 'hex'), 14)
$$;

create or replace function public._send_published(r public.event_submissions, p_url text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := r.data; lugar boolean; citado text; hola text; dest_t text; dest_h text; pie text; body text; html text;
begin
  if coalesce(r.email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return false;
  end if;
  lugar := d ->> 'kind' = 'lugar';
  citado := public._citado(public._mail_safe(d ->> 'title', 140));
  hola := public._mail_safe(d ->> 'organizer', 60);
  if r.featured then
    dest_t := 'Sale DESTACADO '
      || case when r.plan = 'local_bienvenida' then 'durante 15 días' when lugar then 'durante 30 días' else 'hasta el día del evento' end
      || ': arriba en las listas de su provincia y de su tipo de plan, con la etiqueta «Destacado».'
      || case when r.plan = 'local_bienvenida' then ' Es tu prueba de bienvenida: no tienes que pagar nada.'
              when r.plan like 'local\_%' then ' Para el pago de la tarifa te escribimos aparte.'
              else ' Es gratis por la oferta de lanzamiento.' end;
  else
    dest_t := 'Ya sale en las listas de su provincia y de su tipo de plan. Si quieres que salga arriba, con la etiqueta «Destacado», '
      || 'responde a este correo y te contamos cómo'
      || case when lugar then '.' else ' (ahora, por el lanzamiento, es gratis).' end;
  end if;
  pie := 'Te llega este correo porque enviaste ' || case when lugar then 'este local' else 'este evento' end || ' a Planika con esta dirección.';

  body := concat_ws(E'\n',
    'Hola' || case when hola <> '' then ', ' || hola else '' end || ':',
    '',
    '¡' || citado || ' ya está publicado en Planika! Aquí lo tienes:',
    p_url,
    '',
    case when r.featured then '⭐ ' else '' end || dest_t,
    '',
    'Para que llegue a más gente, comparte el enlace en tus redes o en tu web.',
    'Si cambia algo (hora, precio, entradas), responde a este correo y lo corregimos.',
    '',
    '¿Tienes más eventos? Publícalos cuando quieras: https://planikaapp.com/promociona-tu-evento.html',
    '',
    public._firma_texto(),
    '',
    '—',
    pie);
  dest_h := case when r.featured
    then '<p style="margin:0 0 14px;padding:10px 12px;background:#fff6d1;border:2px solid #1a1033;border-radius:10px">⭐ ' || public._html(dest_t) || '</p>'
    else '<p style="margin:0 0 14px">' || public._html(dest_t) || '</p>' end;
  html := public._html_correo(
    '<p style="margin:0 0 14px">Hola' || case when hola <> '' then ', ' || public._html(hola) else '' end || ':</p>'
    || '<p style="margin:0 0 16px">¡<b>' || public._html(citado) || '</b> ya está publicado en Planika!</p>'
    || '<p style="margin:0 0 18px"><a href="' || public._html(p_url) || '" style="display:inline-block;background:#ff3d81;color:#fff;font-weight:800;'
    || 'text-decoration:none;padding:11px 18px;border:2px solid #1a1033;border-radius:999px">Ver ' || case when lugar then 'mi local' else 'mi evento' end || ' en Planika</a></p>'
    || dest_h
    || '<p style="margin:0 0 14px">Para que llegue a más gente, comparte el enlace en tus redes o en tu web. Si cambia algo (hora, precio, entradas), responde a este correo y lo corregimos.</p>'
    || '<p style="margin:0 0 14px">¿Tienes más eventos? <a href="https://planikaapp.com/promociona-tu-evento.html" style="color:#1a1033;font-weight:700">Publícalos cuando quieras</a>.</p>',
    pie);
  return public._brevo_send(r.email, case when lugar then '¡Tu local ya está en Planika!' else '¡Tu evento ya está en Planika!' end,
                            html, body, 'publica-tu-evento-publicado');
exception when others then
  raise warning 'aviso de publicado: %', sqlerrm;
  return false;
end $$;

-- La llama la actualización de la web tras publicar: [{"id": "<uuid del envío>", "path": "e/<ficha>.html"}]
create or replace function public.organizer_published(p_items jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  it jsonb; sid uuid; pth text; r public.event_submissions; sent integer := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'lista no válida' using errcode = '22023';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    begin
      sid := (it ->> 'id')::uuid;
    exception when others then
      continue;
    end;
    pth := coalesce(it ->> 'path', '');
    -- Solo el enlace de SU ficha: e/<nombre>-<id del evento>.html
    if length(pth) > 120 or pth !~ ('^e/([a-z0-9]+(-[a-z0-9]+)*-)?' || public._org_event_id(sid) || '\.html$') then
      continue;
    end if;
    select * into r from public.event_submissions
     where id = sid and status = 'approved' and published_notified_at is null
     for update skip locked;
    if not found then
      continue;
    end if;
    if coalesce(r.email, '') = '' then  -- sin correo (borrado a los 6 meses): nada que avisar
      update public.event_submissions set published_notified_at = now() where id = sid;
      continue;
    end if;
    if (select count(*) from public.event_submissions where published_notified_at > now() - interval '1 day') >= 100 then
      exit;
    end if;
    if public._send_published(r, 'https://planikaapp.com/' || pth) then
      update public.event_submissions set published_notified_at = now() where id = sid;
      sent := sent + 1;
    end if;
  end loop;
  return sent;
end $$;

-- ---------------------------------------------------------------- permisos

revoke all on function public._mail_safe(text, integer) from public, anon, authenticated;
revoke all on function public._html(text) from public, anon, authenticated;
revoke all on function public._fecha_es(text) from public, anon, authenticated;
revoke all on function public._citado(text) from public, anon, authenticated;
revoke all on function public._firma_texto() from public, anon, authenticated;
revoke all on function public._firma_html() from public, anon, authenticated;
revoke all on function public._html_correo(text, text) from public, anon, authenticated;
revoke all on function public._brevo_send(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._confirm_submission() from public, anon, authenticated;
revoke all on function public._org_event_id(uuid) from public, anon, authenticated;
revoke all on function public._send_published(public.event_submissions, text) from public, anon, authenticated;
revoke all on function public.organizer_published(jsonb) from public;
grant execute on function public.organizer_published(jsonb) to anon, authenticated;
