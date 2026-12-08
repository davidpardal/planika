-- Categoría «escapadas» (Escapadas y glamping: glampings, burbujas, cabañas…) en los envíos de «Publica tu evento».
-- Solo cambia la lista de categorías que admite submit_event; el resto de la función queda igual.
create or replace function public.submit_event(p jsonb)
returns text language plpgsql security definer set search_path = '' as $$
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
  insert into public.event_submissions (email, plan, data) values (e, pl, d) returning id into newid;
  return left(newid::text, 8);
end $$;
