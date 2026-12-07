-- Aviso por correo a Planika con cada envío de «Publica tu evento» (migración «aviso_envios_organizadores»).
-- Se apoya en la tabla y las funciones de eventos_organizadores.sql, que no cambian.
--
-- - Tras guardar un envío, un trigger manda un correo a planikaapp.com@gmail.com con los datos del envío y el correo
--   del organizador como «responder a», para contestarle directamente. Va por la API de Brevo con pg_net, que es
--   asíncrono: si Brevo falla o tarda, el envío se guarda igual y quien rellena el formulario no nota nada.
-- - La clave de Brevo y el remitente están en Supabase Vault, nunca en el repositorio. Se ponen una vez desde el editor
--   SQL de Supabase (el remitente, el mismo que usa Supabase para los correos de acceso):
--     select vault.create_secret('<clave de API de Brevo>', 'planika_brevo_api_key');
--     select vault.create_secret('<remitente verificado en Brevo>', 'planika_brevo_sender');
--   Sin ellos no se manda nada (y los envíos se guardan igual).
-- - Como mucho 30 avisos al día (el n.º 30 lo dice): un ataque de spam no gasta el cupo diario de Brevo, que también
--   usan los correos de inicio de sesión. Los envíos se siguen guardando (con su propio límite de 300 al día).
-- - Solo lo ejecuta el trigger: nadie puede llamarlo desde la web.

create extension if not exists pg_net;

create or replace function public._notify_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  n integer; k text; snd text; d jsonb := new.data; lugar boolean; subj text; body text;
begin
  begin
    select count(*) into n from public.event_submissions where created_at > now() - interval '1 day';
    if n > 30 then
      return new;
    end if;
    -- vault y pg_net se buscan al ejecutar: sin ellos (o sin la clave) no hay aviso, pero el envío se guarda
    if to_regclass('vault.decrypted_secrets') is null
       or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
      raise warning 'aviso de envío: faltan vault o pg_net';
      return new;
    end if;
    execute 'select max(decrypted_secret) filter (where name = $1), max(decrypted_secret) filter (where name = $2)
             from vault.decrypted_secrets where name in ($1, $2)'
      into k, snd using 'planika_brevo_api_key', 'planika_brevo_sender';
    if coalesce(k, '') = '' or coalesce(snd, '') = '' then
      raise warning 'aviso de envío: falta la clave o el remitente de Brevo en Vault';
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
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
      using 'https://api.brevo.com/v3/smtp/email',
        jsonb_build_object(
          'sender', jsonb_build_object('name', 'Planika', 'email', snd),
          'to', jsonb_build_array(jsonb_build_object('email', 'planikaapp.com@gmail.com', 'name', 'Planika')),
          'replyTo', jsonb_build_object('email', new.email),
          'subject', subj,
          'textContent', body,
          'tags', jsonb_build_array('publica-tu-evento')),
        jsonb_build_object('api-key', k, 'Content-Type', 'application/json', 'accept', 'application/json');
  exception when others then
    raise warning 'aviso de envío: %', sqlerrm;  -- pase lo que pase con el aviso, el envío se guarda
  end;
  return new;
end $$;

revoke all on function public._notify_submission() from public, anon, authenticated;

drop trigger if exists event_submissions_notify on public.event_submissions;
create trigger event_submissions_notify after insert on public.event_submissions
  for each row execute function public._notify_submission();
