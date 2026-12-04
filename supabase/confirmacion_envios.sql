-- Correo automático «Hemos recibido tu evento» a quien envía «Publica tu evento» (migración «confirmacion_envios»).
-- Se apoya en eventos_organizadores.sql y usa la misma clave y remitente de Brevo (Vault) que aviso_envios.sql.
--
-- - Tras guardar un envío, un trigger manda al organizador un correo de confirmación: qué ha enviado (título, cuándo,
--   dónde y la opción), que lo revisamos a mano y en cuánto tiempo se suele publicar, y lo del lanzamiento (los 20
--   primeros aprobados salen destacados gratis). Firman David y Ion, con el logotipo de Planika (site/email-logo.png),
--   la web y el Instagram. Va en HTML y en texto; «responder a» es el buzón de Planika.
-- - Para que nadie lo use para mandar correos a otra persona (el formulario no comprueba que el correo sea suyo):
--   · uno al día por dirección (el primer envío del día; si manda más, el correo lo dice y los revisamos todos),
--   · como mucho 50 al día en total (comparten el cupo diario de Brevo con los correos de acceso),
--   · sin la descripción ni enlaces del envío, quitando de lo que se cita cualquier cosa con pinta de enlace (http…,
--     www…, dominio.com), saltos de línea y caracteres de control, y escapado en el HTML (nunca se interpreta como HTML);
--     los únicos enlaces e imágenes del correo son de Planika,
--   · y una línea final por si no lo ha pedido esa persona.
-- - pg_net es asíncrono: si Brevo falla o tarda, el envío se guarda igual. Sin clave en Vault no se manda nada.
-- - Solo lo ejecuta el trigger: nadie puede llamarlo desde la web.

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

create or replace function public._confirm_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  same integer; addrs integer; k text; snd text; d jsonb := new.data; lugar boolean; pagado boolean;
  titulo text; citado text; hola text; cuando_k text; cuando text; donde text; opcion text; lanz text; subj text;
  body text; html text;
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
    if to_regclass('vault.decrypted_secrets') is null
       or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
      return new;
    end if;
    execute 'select max(decrypted_secret) filter (where name = $1), max(decrypted_secret) filter (where name = $2)
             from vault.decrypted_secrets where name in ($1, $2)'
      into k, snd using 'planika_brevo_api_key', 'planika_brevo_sender';
    if coalesce(k, '') = '' or coalesce(snd, '') = '' then
      return new;
    end if;

    lugar := d ->> 'kind' = 'lugar';
    pagado := coalesce(new.plan, 'gratis') <> 'gratis';
    titulo := public._mail_safe(d ->> 'title', 140);
    hola := public._mail_safe(d ->> 'organizer', 60);
    opcion := case new.plan when 'destacado' then 'Destacado' when 'destacado_instagram' then 'Destacado + Instagram'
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
    citado := case when titulo like '%«%' then '“' || titulo || '”' else '«' || titulo || '»' end;
    lanz := case when pagado
      then 'Sobre el destacado: estamos de lanzamiento y los 20 primeros eventos aprobados salen destacados gratis. Si el tuyo entra, no tendrás que pagar nada; si no, te contamos cómo hacerlo antes de destacarlo.'
      else 'Además, estamos de lanzamiento: los 20 primeros eventos aprobados salen destacados gratis, arriba de su provincia y con la etiqueta «Destacado».' end;
    subj := case when lugar then 'Hemos recibido tu local en Planika' else 'Hemos recibido tu evento en Planika' end;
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
      'David y Ion',
      'Planika · https://planikaapp.com',
      'Instagram: @planikaapp · https://www.instagram.com/planikaapp/',
      '',
      '—',
      'Te llega este correo porque se ha enviado un evento con tu dirección en «Publica tu evento» de Planika. Si no has sido tú, ignóralo: no publicamos nada sin revisarlo.');
    -- La misma información en HTML: todo lo del envío pasa por _html(); enlaces e imágenes, solo de Planika
    html := '<div style="font-family:-apple-system,BlinkMacSystemFont,''Segoe UI'',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1033;max-width:560px">'
      || '<p style="margin:0 0 14px">Hola' || case when hola <> '' then ', ' || public._html(hola) else '' end || ':</p>'
      || '<p style="margin:0 0 14px">¡Gracias por enviar <b>' || public._html(citado) || '</b> a Planika! Lo hemos recibido y lo estamos revisando.</p>'
      || '<p style="margin:0 0 6px">Esto es lo que nos has mandado:</p>'
      || '<ul style="margin:0 0 14px;padding-left:20px">'
      || '<li><b>' || cuando_k || ':</b> ' || public._html(cuando) || '</li>'
      || '<li><b>Dónde:</b> ' || public._html(donde) || '</li>'
      || '<li><b>Opción:</b> ' || public._html(opcion) || '</li></ul>'
      || '<p style="margin:0 0 14px">Revisamos cada envío a mano para evitar errores y spam. Normalmente lo publicamos en <b>24–48 horas</b> y te escribimos en cuanto esté en la web.</p>'
      || '<p style="margin:0 0 14px;padding:10px 12px;background:#fff6d1;border:2px solid #1a1033;border-radius:10px">⭐ ' || public._html(lanz) || '</p>'
      || '<p style="margin:0 0 14px">Si ves algo mal o quieres añadir algo (entradas, una imagen, el precio), responde a este correo. Si nos mandas más eventos hoy, los revisamos todos igual: este correo solo te llega una vez al día.</p>'
      || '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;border-top:2px solid #1a1033"><tr><td style="padding:14px 0 0">'
      || '<p style="margin:0 0 10px;font-weight:800;font-size:16px">David y Ion</p>'
      || '<a href="https://planikaapp.com" style="text-decoration:none"><img src="https://planikaapp.com/email-logo.png" width="220" height="56" alt="Planika" style="display:block;border:0;outline:none"></a>'
      || '<p style="margin:10px 0 0;font-size:14px">'
      || '<a href="https://planikaapp.com" style="color:#1a1033;font-weight:700">planikaapp.com</a>'
      || ' &nbsp;·&nbsp; <a href="https://www.instagram.com/planikaapp/" style="color:#ff3d81;font-weight:700;text-decoration:none">'
      || '<img src="https://planikaapp.com/instagram-glyph.png" width="14" height="14" alt="" style="vertical-align:-2px;border:0"> @planikaapp</a></p>'
      || '</td></tr></table>'
      || '<p style="margin:24px 0 0;font-size:12px;color:#6b6480">Te llega este correo porque se ha enviado un evento con tu dirección en «Publica tu evento» de Planika. Si no has sido tú, ignóralo: no publicamos nada sin revisarlo.</p>'
      || '</div>';
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
      using 'https://api.brevo.com/v3/smtp/email',
        jsonb_build_object(
          'sender', jsonb_build_object('name', 'Planika', 'email', snd),
          'to', jsonb_build_array(jsonb_build_object('email', new.email)),
          'replyTo', jsonb_build_object('email', 'planikaapp.com@gmail.com', 'name', 'Planika'),
          'subject', subj,
          'htmlContent', html,
          'textContent', body,
          'tags', jsonb_build_array('publica-tu-evento-confirmacion')),
        jsonb_build_object('api-key', k, 'Content-Type', 'application/json', 'accept', 'application/json');
  exception when others then
    raise warning 'confirmación de envío: %', sqlerrm;  -- pase lo que pase con el correo, el envío se guarda
  end;
  return new;
end $$;

revoke all on function public._mail_safe(text, integer) from public, anon, authenticated;
revoke all on function public._fecha_es(text) from public, anon, authenticated;
revoke all on function public._html(text) from public, anon, authenticated;
revoke all on function public._confirm_submission() from public, anon, authenticated;

drop trigger if exists event_submissions_confirm on public.event_submissions;
create trigger event_submissions_confirm after insert on public.event_submissions
  for each row execute function public._confirm_submission();
