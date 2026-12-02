-- Planika: cuentas opcionales. Cada persona solo ve y cambia lo suyo (seguridad por fila).

create table public.favorites (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id text not null check (char_length(event_id) between 1 and 64),
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
comment on table public.favorites is 'Planes guardados en favoritos por cada persona (id del plan de Planika).';

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  place text check (place is null or char_length(place) <= 120),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'Preferencias de cada persona: su lugar («Dónde») por defecto.';

alter table public.favorites enable row level security;
alter table public.profiles enable row level security;

-- Nadie sin sesión toca estas tablas
revoke all on table public.favorites from anon;
revoke all on table public.profiles from anon;
grant select, insert, delete on table public.favorites to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;

create policy "favoritos: ver los propios" on public.favorites
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "favoritos: añadir los propios" on public.favorites
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "favoritos: quitar los propios" on public.favorites
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "perfil: ver el propio" on public.profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "perfil: crear el propio" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "perfil: cambiar el propio" on public.profiles
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "perfil: borrar el propio" on public.profiles
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Tope de favoritos por persona (evita abusos)
create or replace function public.favorites_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.favorites where user_id = new.user_id) >= 2000 then
    raise exception 'Has llegado al máximo de 2000 favoritos';
  end if;
  return new;
end;
$$;
revoke all on function public.favorites_limit() from public, anon, authenticated;
create trigger favorites_limit before insert on public.favorites
  for each row execute function public.favorites_limit();

-- «Borrar mi cuenta»: borra la cuenta de quien lo pide y, en cascada, sus favoritos y su perfil
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Consulta mínima diaria para que el proyecto gratuito no se pause por inactividad
create or replace function public.ping()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now() $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
