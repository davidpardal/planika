-- Aviso por correo a Planika con cada envío de «Publica tu evento» (migración «aviso_envios_organizadores») y la
-- función que manda los correos de la web por Resend (migración «correos_resend»). Se apoya en la tabla y las
-- funciones de eventos_organizadores.sql, que no cambian.
--
-- - _mail_send(): manda un correo por la API de Resend con pg_net, que es asíncrono: si Resend falla o tarda, el envío
--   se guarda igual y quien rellena el formulario no nota nada. La usan este aviso y correos_organizadores.sql.
-- - La clave de Resend y el remitente están en Supabase Vault, nunca en el repositorio. Se ponen una vez desde el editor
--   SQL de Supabase (el remitente, el mismo que usa Supabase para los correos de acceso, con el dominio verificado en
--   Resend):
--     select vault.create_secret('<clave de API de Resend>', 'planika_resend_api_key');
--     select vault.create_secret('hola@planikaapp.com', 'planika_mail_sender');
--   Si no está planika_mail_sender, vale el remitente que ya había (planika_brevo_sender). Sin clave no se manda nada
--   (y los envíos se guardan igual).
-- - Tras guardar un envío, un trigger manda un correo a planikaapp.com@gmail.com con los datos del envío y el correo
--   del organizador como «responder a», para contestarle directamente. Solo texto: nada de lo que escribe el
--   organizador se interpreta como HTML.
-- - Como mucho 30 avisos al día (el n.º 30 lo dice): un ataque de spam no gasta el cupo diario de Resend (100 al día en
--   el plan gratis), que también usan los correos de inicio de sesión. Los envíos se siguen guardando (con su propio
--   límite de 300 al día).
-- - Solo lo ejecuta el trigger, y _mail_send solo las funciones de la base de datos: nadie puede llamarlos desde la web.

create extension if not exists pg_net;

-- Manda un correo por Resend (pg_net, asíncrono). false si falta pg_net, Vault, la clave o el remitente: no se ha
-- mandado. p_html puede ser null (solo texto). La etiqueta solo admite letras, números, «_» y «-».
create or replace function public._mail_send(p_to text, p_subject text, p_html text, p_text text, p_tag text,
                                             p_reply_to text default 'planikaapp.com@gmail.com')
returns boolean language plpgsql security definer set search_path = '' as $$
declare k text; snd text; snd_old text;
begin
  if to_regclass('vault.decrypted_secrets') is null
     or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return false;
  end if;
  execute 'select max(decrypted_secret) filter (where name = $1), max(decrypted_secret) filter (where name = $2),
                  max(decrypted_secret) filter (where name = $3)
           from vault.decrypted_secrets where name in ($1, $2, $3)'
    into k, snd, snd_old using 'planika_resend_api_key', 'planika_mail_sender', 'planika_brevo_sender';
  snd := coalesce(nullif(btrim(snd), ''), btrim(snd_old));
  if coalesce(k, '') = '' or coalesce(snd, '') = '' then
    return false;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
    using 'https://api.resend.com/emails',
      jsonb_strip_nulls(jsonb_build_object(
        'from', 'Planika <' || snd || '>',
        'to', jsonb_build_array(p_to),
        'reply_to', p_reply_to,
        'subject', p_subject,
        'html', p_html,
        'text', p_text,
        'tags', jsonb_build_array(jsonb_build_object('name', 'tipo',
                  'value', left(regexp_replace(coalesce(nullif(p_tag, ''), 'otro'), '[^A-Za-z0-9_-]', '_', 'g'), 256))))),
      jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json');
  return true;
end $$;

revoke all on function public._mail_send(text, text, text, text, text, text) from public, anon, authenticated;

create or replace function public._notify_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  n integer; d jsonb := new.data; lugar boolean; subj text; body text;
begin
  begin
    select count(*) into n from public.event_submissions where created_at > now() - interval '1 day';
    if n > 30 then
      return new;
    end if;
    lugar := d ->> 'kind' = 'lugar';
    subj := left('Planika · nuevo envío: ' || coalesce(d ->> 'title', ''), 150);
    body := concat_ws(E'\n',
      'Nuevo envío en «Publica tu evento» (referencia ' || left(new.id::text, 8) || ').',
      '',
      'Qué: ' || coalesce(d ->> 'title', ''),
      'Tipo: ' || case when lugar then 'Local abierto todo el año' else 'Evento con fecha' end,
      'Opción: ' || case new.plan when 'local_basico' then 'Básico (9,95 €/mes)' when 'local_plus' then 'Plus (14,95 €/mes)'
                                  when 'local_premium' then 'Premium (50 €/mes)'
                                  when 'destacado' then 'Destacado (5 €, antiguo)' when 'destacado_instagram' then 'Destacado + Instagram (10 €, antiguo)'
                                  when 'local_bienvenida' then 'Bienvenida (15 días gratis, antiguo)'
                                  when 'bono' then 'Bono de 5 destacados (antiguo)' else 'Publicar gratis' end,
      case when lugar then 'Horario: ' || coalesce(nullif(d ->> 'horario', ''), '(sin horario)')
           else 'Cuándo: ' || coalesce(d ->> 'start', '') || case when coalesce(d ->> 'end', '') not in ('', d ->> 'start')
                                                               then ' → ' || (d ->> 'end') else '' end
                || case when coalesce(d ->> 'time', '') <> '' then ' · ' || (d ->> 'time') else '' end end,
      'Dónde: ' || concat_ws(' · ', nullif(d ->> 'venue', ''), nullif(d ->> 'address', ''), nullif(d ->> 'city', ''),
                             'provincia ' || coalesce(d ->> 'province_code', '')),
      'Tipo de plan: ' || coalesce(nullif(d ->> 'category', ''), '(sin elegir)'),
      'Precio: ' || case when (d ->> 'free')::boolean then 'Gratis' else coalesce(nullif(d ->> 'price', ''), '(sin precio)') end,
      'Web: ' || coalesce(d ->> 'url', ''),
      case when coalesce(d ->> 'tickets_url', '') <> '' then 'Entradas: ' || (d ->> 'tickets_url') end,
      case when coalesce(d ->> 'image', '') <> '' then 'Imagen: ' || (d ->> 'image') end,
      'Organizador: ' || coalesce(nullif(d ->> 'organizer', ''), '(sin nombre)') || ' · ' || new.email
        || ' (responde a este correo para escribirle)',
      '',
      'Descripción:',
      left(coalesce(d ->> 'description', ''), 2000),
      '',
      'Para aprobarlo o descartarlo, en el panel: https://planikaapp.com/panel.html',
      case when n = 30 then E'\nEste es el aviso n.º 30 de hoy: hasta mañana no se mandan más (los envíos se siguen guardando).' end);
    -- sin pg_net, Vault o la clave no hay aviso (false), pero el envío se guarda
    if not public._mail_send('planikaapp.com@gmail.com', subj, null, body, 'publica-tu-evento', new.email) then
      raise warning 'aviso de envío: falta pg_net, Vault o la clave de Resend';
    end if;
  exception when others then
    raise warning 'aviso de envío: %', sqlerrm;  -- pase lo que pase con el aviso, el envío se guarda
  end;
  return new;
end $$;

revoke all on function public._notify_submission() from public, anon, authenticated;

drop trigger if exists event_submissions_notify on public.event_submissions;
create trigger event_submissions_notify after insert on public.event_submissions
  for each row execute function public._notify_submission();
