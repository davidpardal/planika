-- El correo de confirmación distingue la revisión de la entrada en la agenda.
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
    perform public._mail_send(new.email, case when lugar then 'Hemos recibido tu local en Planika' else 'Hemos recibido tu evento en Planika' end,
                              html, body, 'publica-tu-evento-confirmacion');
  exception when others then
    raise warning 'confirmación de envío: %', sqlerrm;  -- pase lo que pase con el correo, el envío se guarda
  end;
  return new;
end $$;

revoke all on function public._confirm_submission() from public, anon, authenticated;
