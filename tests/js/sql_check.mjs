// Prueba la migración de cuentas en un Postgres de verdad (PGlite, en memoria) con stubs de Supabase (auth, roles,
// pg_cron). No toca Supabase. Uso: npm i @electric-sql/pglite && node tests/js/sql_check.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const MIG = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', 'migrations');
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema extensions; create schema cron;
  create table auth.users (id uuid primary key, email text, is_anonymous boolean not null default false,
    email_confirmed_at timestamptz, last_sign_in_at timestamptz, created_at timestamptz not null default now(),
    raw_user_meta_data jsonb);
  create table auth.identities (id uuid primary key, user_id uuid, identity_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  create table cron.jobs (name text primary key, schedule text, command text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
    insert into cron.jobs values (n, s, c) on conflict (name) do update set schedule = excluded.schedule, command = excluded.command returning 1::bigint $$;
`);
for (const f of readdirSync(MIG).sort()) {
  const sql = readFileSync(join(MIG, f), 'utf8').replace(/create extension if not exists pg_cron;/g, '');
  await db.exec(sql);
  console.log('✓ migración', f);
}
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users (id, is_anonymous, last_sign_in_at) values ('${A}', true, now()), ('${B}', false, now())`);
async function as(uid, sql, params) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid || ''}', false);`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role;'); }
}
const plan = (n, extra) => JSON.stringify(Object.assign({ id: 'p1', n, i: [['ev1', '2026-12-05']], o: [] }, extra || {}));

// guardar nuevo, conflicto de versión, guardar con la base buena
let r = await as(A, `select * from public.user_plan_save('p1', $1::jsonb, 0)`, [plan('Sábado')]);
assert.deepEqual([r[0].ok, r[0].plan_version], [true, 1]);
r = await as(A, `select * from public.user_plan_save('p1', $1::jsonb, 0)`, [plan('Otro móvil')]);
assert.equal(r[0].ok, false, 'base vieja: no pisa'); assert.equal(r[0].plan_data.n, 'Sábado');
r = await as(A, `select * from public.user_plan_save('p1', $1::jsonb, 1)`, [plan('Sábado en Bilbao')]);
assert.deepEqual([r[0].ok, r[0].plan_version], [true, 2]);
r = await as(A, `select * from public.user_plan_save('p1', $1::jsonb, 2)`, [plan('Sábado en Bilbao')]);
assert.equal(r[0].plan_version, 2, 'sin cambios no crea versión');
console.log('✓ control de versión optimista');
// papelera y restaurar
r = await as(A, `select * from public.user_plan_save('p1', $1::jsonb, 2, true)`, [plan('Sábado en Bilbao')]);
assert.ok(r[0].plan_deleted_at, 'a la papelera');
r = await as(A, `select * from public.user_plan_history('p1')`);
assert.deepEqual(r.map((x) => x.plan_version), [3, 2, 1]);
r = await as(A, `select * from public.user_plan_restore('p1', 1)`);
assert.equal(r[0].plan_version, 4); assert.equal(r[0].plan_data.n, 'Sábado');
r = await as(A, `select (public.my_sync())->'plans' as p`);
assert.equal(r[0].p[0].deleted_at, null, 'restaurar lo saca de la papelera');
console.log('✓ papelera, historial y restaurar');
// RLS: B no ve lo de A, sin sesión no se puede nada, no se escribe directamente
r = await as(B, `select (public.my_sync())->'plans' as p`); assert.deepEqual(r[0].p, []);
r = await as(B, `select count(*)::int n from public.user_plans`); assert.equal(r[0].n, 0, 'RLS');
r = await as(B, `select count(*)::int n from public.user_plan_versions`); assert.equal(r[0].n, 0, 'RLS versiones');
await assert.rejects(as(B, `insert into public.user_plans (user_id, id, data) values ('${B}', 'x', '{}')`), 'sin insert directo');
await assert.rejects(as(B, `update public.user_plans set data = '{}'`), 'sin update directo');
await assert.rejects(as(null, `select public.my_sync()`), /sesión/);
await assert.rejects(as(B, `select * from public.user_plan_restore('p1', 1)`), /ya no está/, 'no restaura versiones ajenas');
console.log('✓ cada persona solo ve y cambia lo suyo');
// validación
await assert.rejects(as(A, `select * from public.user_plan_save('p2', $1::jsonb, 0)`, [JSON.stringify({ n: 'x'.repeat(61) })]), /no válido/);
await assert.rejects(as(A, `select * from public.user_plan_save('mal id!', $1::jsonb, 0)`, [plan('x')]), /id no válido/);
await assert.rejects(as(A, `select * from public.user_plan_save('p3', $1::jsonb, 0)`, [JSON.stringify({ n: 'x', i: Array(41).fill(['a', '2026-01-01']) })]), /no válido/);
console.log('✓ validación');
// favoritos y preferencias
r = await as(A, `select public.my_favorites_apply(array['a','b','c'], array[]::text[]) f`); assert.deepEqual(r[0].f, ['a', 'b', 'c']);
r = await as(A, `select public.my_favorites_apply(array['d'], array['b']) f`); assert.deepEqual(r[0].f.sort(), ['a', 'c', 'd']);
await as(A, `select public.my_prefs_save('{"prov":"01","cats":["musica"]}'::jsonb)`);
r = await as(A, `select public.my_sync() s`);
assert.deepEqual(r[0].s.prefs, { prov: '01', cats: ['musica'] }); assert.equal(r[0].s.favorites.length, 3);
await assert.rejects(as(A, `select public.my_prefs_save('[1]'::jsonb)`), /no válidas/);
console.log('✓ favoritos y preferencias');
// última conexión: como mucho una escritura al día (no en cada sincronización)
await db.exec(`update public.profiles set last_seen = now() - interval '2 hours' where user_id = '${A}'`);
let seen = (await db.query(`select last_seen from public.profiles where user_id = '${A}'`)).rows[0].last_seen;
await as(A, `select public.my_sync()`);
r = (await db.query(`select last_seen from public.profiles where user_id = '${A}'`)).rows;
assert.equal(+r[0].last_seen, +seen, 'menos de un día: no se vuelve a escribir');
await db.exec(`update public.profiles set last_seen = now() - interval '2 days' where user_id = '${A}'`);
await as(A, `select public.my_sync()`);
r = (await db.query(`select last_seen > now() - interval '1 minute' as fresh from public.profiles where user_id = '${A}'`)).rows;
assert.equal(r[0].fresh, true, 'más de un día: se actualiza');
console.log('✓ última conexión, una vez al día');
// versiones: solo las 20 últimas
for (let v = 4; v < 30; v++) await as(A, `select * from public.user_plan_save('p1', $1::jsonb, ${v})`, [plan('v' + v)]);
r = await as(A, `select count(*)::int n, min(plan_version) mn from public.user_plan_history('p1')`);
assert.equal(r[0].n, 20); assert.equal(r[0].mn, 11);
console.log('✓ 20 versiones por plan');
// limpieza: las anónimas no se borran como «altas sin confirmar»; sí las inactivas 12 meses
const jobs = Object.fromEntries((await db.query('select name, command from cron.jobs')).rows.map((x) => [x.name, x.command]));
await db.exec(`insert into auth.users (id, is_anonymous, created_at) values ('33333333-3333-3333-3333-333333333333', true, now() - interval '20 days'),
  ('44444444-4444-4444-4444-444444444444', false, now() - interval '20 days')`);
await db.exec(jobs['planika-limpiar-sin-confirmar']);
r = (await db.query(`select id::text from auth.users order by 1`)).rows.map((x) => x.id[0]);
assert.deepEqual(r, ['1', '2', '3'], 'la anónima sin correo se queda; el alta por correo sin confirmar se va');
await db.exec(`update public.profiles set last_seen = now() - interval '13 months' where user_id = '${A}'`);
await db.exec(`update auth.users set last_sign_in_at = now() - interval '13 months', created_at = now() - interval '13 months' where id = '33333333-3333-3333-3333-333333333333'`);
await db.exec(jobs['planika-anonimos-inactivos-12-meses']);
r = (await db.query(`select id::text from auth.users order by 1`)).rows.map((x) => x.id[0]);
assert.deepEqual(r, ['2'], 'anónimas sin uso en 12 meses: borradas');
r = (await db.query(`select count(*)::int n from public.user_plans`)).rows; assert.equal(r[0].n, 0, 'en cascada');
await db.exec(`insert into auth.users (id) values ('${A}')`);
await as(A, `select * from public.user_plan_save('q', $1::jsonb, 0, true)`, [plan('Borrado')]);
await db.exec(`update public.user_plans set deleted_at = now() - interval '31 days'`);
await db.exec(jobs['planika-mis-planes-papelera-30-dias']);
r = (await db.query(`select (select count(*)::int from public.user_plans) a, (select count(*)::int from public.user_plan_versions) b`)).rows;
assert.deepEqual([r[0].a, r[0].b], [0, 0], 'papelera vaciada a los 30 días, con sus versiones');
console.log('✓ limpiezas programadas');
// borrar la cuenta lo borra todo
await as(A, `select * from public.user_plan_save('z', $1::jsonb, 0)`, [plan('x')]);
await db.exec(`grant delete on auth.users to authenticated`);  // en Supabase la función es del dueño (postgres)
await as(A, `select public.delete_my_account()`);
r = (await db.query(`select count(*)::int n from public.user_plans`)).rows; assert.equal(r[0].n, 0);
console.log('✓ borrar la cuenta borra sus planes');
console.log('\nSQL OK');
