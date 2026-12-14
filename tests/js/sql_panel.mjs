// Prueba el panel (supabase/panel.sql) en un Postgres de verdad (PGlite, en memoria): quién puede entrar, aprobar y
// descartar, la regla de destacados, lo que se publica (sin correos), lo que deja de ser público y la retención.
// Con las migraciones de cuentas, eventos_organizadores.sql y aviso_envios.sql. No toca Supabase.
// Uso: cd tests/js && npm i --no-save @electric-sql/pglite && node sql_panel.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const SB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase');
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
for (const f of readdirSync(join(SB, 'migrations')).sort()) {
  await db.exec(readFileSync(join(SB, 'migrations', f), 'utf8').replace(/create extension if not exists pg_cron;/g, ''));
}
await db.exec(readFileSync(join(SB, 'eventos_organizadores.sql'), 'utf8'));
await db.exec(readFileSync(join(SB, 'aviso_envios.sql'), 'utf8').replace(/create extension if not exists pg_net;/g, ''));
const panelSql = readFileSync(join(SB, 'panel.sql'), 'utf8');
assert.ok(!/@[a-z0-9-]+\.[a-z]/i.test(panelSql.replace(/^--.*$/gm, '')), 'panel.sql no lleva correos (el repositorio es público)');
await db.exec(panelSql);
assert.equal((await db.query('select count(*)::int as n from public.admins')).rows[0].n, 0, 'sin filas en admins nadie tiene acceso');
await db.exec(`insert into public.admins (email) values ('admin@ejemplo.org'), ('admin2@ejemplo.org')`);
console.log('✓ se aplica sobre las cuentas, eventos_organizadores.sql y aviso_envios.sql (sin correos: se añaden al aplicar)');

const U = { admin: 'aaaaaaaa-0000-0000-0000-000000000001', otro: 'aaaaaaaa-0000-0000-0000-000000000002',
  sinConfirmar: 'aaaaaaaa-0000-0000-0000-000000000003', anonimo: 'aaaaaaaa-0000-0000-0000-000000000004',
  planika: 'aaaaaaaa-0000-0000-0000-000000000005' };
await db.exec(`insert into auth.users (id, email, is_anonymous, email_confirmed_at, last_sign_in_at) values
  ('${U.admin}', 'Admin@Ejemplo.org', false, now(), now()),
  ('${U.otro}', 'alguien@ejemplo.org', false, now(), now() - interval '2 days'),
  ('${U.sinConfirmar}', 'admin2@ejemplo.org', false, null, null),
  ('${U.anonimo}', null, true, null, now()),
  ('${U.planika}', null, true, null, now() - interval '30 days')`);
await db.exec(`update auth.users set created_at = now() - interval '40 days' where id = '${U.planika}'`);
await db.exec(`insert into public.user_plans (user_id, id, data, version) values ('${U.otro}', 'p1', '{"id":"p1","n":"x","i":[],"o":[]}', 1)`);
await db.exec(`insert into public.favorites (user_id, event_id) values ('${U.otro}', 'e1'), ('${U.otro}', 'e2')`);

async function as(who, sql, params) {
  if (who === 'anon') await db.exec('set role anon;');
  else await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U[who]}', false);`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
}
async function fails(who, sql, re, msg) {
  await assert.rejects(() => as(who, sql), (e) => re.test(e.message), msg);
}
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function submit(title, plan, extra) {
  const p = Object.assign({ title, start: day(10), time: '20:00', province_code: '01', city: 'Vitoria-Gasteiz', venue: 'Sala',
    category: 'musica', url: 'https://ejemplo.org/' + encodeURIComponent(title), description: 'Descripción de más de veinte letras.',
    email: 'org@ejemplo.org', plan, kind: 'evento' }, extra || {});
  const ref = (await as('anon', 'select public.submit_event($1::jsonb) as r', [JSON.stringify(p)]))[0].r;
  return (await db.query(`select id from public.event_submissions where left(id::text, 8) = $1`, [ref])).rows[0].id;
}

// 1. Quién puede entrar
assert.equal((await as('admin', 'select public.is_admin() as a'))[0].a, true, 'admin con correo confirmado (sin importar mayúsculas)');
for (const w of ['otro', 'sinConfirmar', 'anonimo']) assert.equal((await as(w, 'select public.is_admin() as a'))[0].a, false, w);
await fails('anon', 'select public.is_admin()', /permission denied/, 'anon no puede ni preguntar');
await fails('anon', 'select public.admin_overview()', /permission denied/);
await fails('anon', `select public.admin_decide(gen_random_uuid(), 'approved')`, /permission denied/);
for (const w of ['otro', 'sinConfirmar', 'anonimo']) {
  await fails(w, 'select public.admin_overview()', /solo para administración/, w);
  await fails(w, `select public.admin_decide(gen_random_uuid(), 'approved')`, /solo para administración/, w);
}
await fails('admin', 'select public._admin_only()', /permission denied/, 'la comprobación interna no se llama desde fuera');
console.log('✓ solo entran las cuentas de administración con el correo confirmado (ni anónimas, ni sin confirmar, ni otras)');

// 2. Lo que ve el panel
const s1 = await submit('Concierto gratis', 'gratis');
const s2 = await submit('Teatro destacado', 'destacado');
let ov = (await as('admin', 'select public.admin_overview() as o'))[0].o;
assert.equal(ov.submissions.length, 2);
assert.equal(ov.submissions[0].email, 'org@ejemplo.org', 'el panel ve el correo del organizador');
assert.ok(ov.submissions.every((s) => s.status === 'pending' && s.ref.length === 8 && s.data.title));
assert.deepEqual(ov.accounts.map((a) => a.email).sort(), ['Admin@Ejemplo.org', 'alguien@ejemplo.org', 'admin2@ejemplo.org'].sort());
const otro = ov.accounts.find((a) => a.email === 'alguien@ejemplo.org');
assert.deepEqual([otro.plans, otro.favorites, otro.confirmed], [1, 2, true]);
assert.equal(ov.anonymous, 2);
assert.equal(ov.anonymous_7d, 1, 'anónimas activas en 7 días');
assert.equal(ov.launch_left, 20);
console.log('✓ el panel ve los envíos (con correo), las cuentas con correo (planes, favoritos) y las anónimas en cifras');

// 3. Aprobar, descartar, deshacer; la regla de destacados
let r = (await as('admin', `select public.admin_decide($1, 'approved') as r`, [s1]))[0].r;
assert.deepEqual([r.status, r.featured], ['approved', true], 'gratis entre los 20 primeros: destacado');
r = (await as('admin', `select public.admin_decide($1, 'discarded') as r`, [s2]))[0].r;
assert.deepEqual([r.status, r.featured], ['discarded', false]);
r = (await as('admin', `select public.admin_decide($1, 'pending') as r`, [s2]))[0].r;
assert.deepEqual([r.status, r.decided_at, r.featured], ['pending', null, false], 'deshacer: vuelve a pendiente');
await fails('admin', `select public.admin_decide('${s1}', 'publicado')`, /estado no válido/);
await fails('admin', `select public.admin_decide(gen_random_uuid(), 'approved')`, /ya no existe/);
// hasta 20 aprobados: todos destacados; el 21 gratis ya no; uno de pago, sí
const ids = [];
for (let k = 0; k < 20; k++) ids.push(await submit('Lote ' + k, 'gratis', { email: 'lote' + k + '@ejemplo.org' }));
for (const id of ids.slice(0, 19)) await as('admin', `select public.admin_decide($1, 'approved')`, [id]);
let feat = (await db.query(`select count(*)::int n from public.event_submissions where status = 'approved' and featured`)).rows[0].n;
assert.equal(feat, 20, 'los 20 primeros aprobados, destacados');
r = (await as('admin', `select public.admin_decide($1, 'approved') as r`, [ids[19]]))[0].r;
assert.deepEqual([r.status, r.featured], ['approved', false], 'el 21.º gratis: publicado sin destacar');
r = (await as('admin', `select public.admin_decide($1, 'approved') as r`, [s2]))[0].r;
assert.equal(r.featured, true, 'eligió destacado: sale destacado aunque ya haya 20');
// volver a aprobar uno ya aprobado no cambia su destacado de lanzamiento
r = (await as('admin', `select public.admin_decide($1, 'approved') as r`, [s1]))[0].r;
assert.equal(r.featured, true);
ov = (await as('admin', 'select public.admin_overview() as o'))[0].o;
assert.equal(ov.launch_left, 0);
console.log('✓ aprobar, descartar y deshacer; destacados: los 20 primeros todos, después solo los que eligieron destacado');

// 4. Lo que se publica: solo lo aprobado y sin correos; cuándo hubo la última decisión
const pub = await as('anon', 'select * from public.approved_events()');
assert.equal(pub.length, 22);
assert.ok(pub.every((x) => x.data && !('email' in x) && !JSON.stringify(x).includes('@ejemplo.org')), 'sin correos');
assert.ok(pub.find((x) => x.sub_id === s1).featured && !pub.find((x) => x.sub_id === ids[19]).featured);
const ch1 = (await as('anon', 'select public.submissions_changed_at() as t'))[0].t;
await as('admin', `select public.admin_decide($1, 'discarded')`, [ids[19]]);
const ch2 = (await as('anon', 'select public.submissions_changed_at() as t'))[0].t;
assert.ok(ch2 > ch1, 'cada decisión mueve la fecha de cambio (también al quitar uno)');
assert.equal((await as('anon', 'select count(*)::int n from public.approved_events()'))[0].n, 21);
await fails('anon', 'select * from public.event_submissions', /permission denied/, 'la tabla sigue cerrada');
const gone = (await db.query(`select to_regprocedure('public.event_submissions_pending()') as f`)).rows[0].f;
assert.equal(gone, null, 'lo pendiente ya no es público');
console.log('✓ se publica solo lo aprobado y sin correos; lo pendiente deja de ser público');

// 4b. Instagram del organizador (opcional): se guarda sin «@» y en minúsculas, también desde el enlace al perfil
const igOf = async (v) => (await db.query(`select data->>'instagram' i from public.event_submissions where id = $1`, [await submit('Con Instagram ' + v, 'local_basico', { instagram: v, email: 'ig@ejemplo.org' })])).rows[0].i;
assert.equal(await igOf('@Utopian.Getxo'), 'utopian.getxo');
assert.equal(await igOf('https://www.instagram.com/epikana_bilbao/?hl=es'), 'epikana_bilbao');
assert.equal(await igOf(''), '');
for (const bad of ['mal usuario', '@a..b', 'abcdefghijklmnopqrstuvwxyz012345'])
  await fails('anon', `select public.submit_event('${JSON.stringify({ title: 'Mal ig', start: day(10), province_code: '01', city: 'Vitoria-Gasteiz', venue: 'Sala', url: 'https://ejemplo.org/x', description: 'Descripción de más de veinte letras.', email: 'ig2@ejemplo.org', kind: 'evento', instagram: bad })}'::jsonb)`, /instagram no válido/, bad);
await db.exec(`delete from public.event_submissions where email in ('ig@ejemplo.org', 'ig2@ejemplo.org')`);
console.log('✓ Instagram del organizador: limpio, sin «@», y se rechaza si no es un usuario');

// 5. Retención: a los 6 meses se borra todo salvo lo aprobado que sigue publicado, que se queda sin correo
const cmd = (await db.query(`select command from cron.jobs where name = 'planika-envios-organizadores-6-meses'`)).rows[0].command;
await db.exec(`insert into public.event_submissions (created_at, email, plan, status, data) values
  (now() - interval '7 months', 'viejo-pendiente@x.org', 'gratis', 'pending', '{"title":"Viejo pendiente","start":"2020-01-01","end":"2020-01-01"}'),
  (now() - interval '7 months', 'viejo-pasado@x.org', 'gratis', 'approved', '{"title":"Aprobado pasado","start":"2020-01-01","end":"2020-01-01"}'),
  (now() - interval '7 months', 'viejo-futuro@x.org', 'gratis', 'approved', '{"title":"Aprobado futuro","start":"2020-01-01","end":"${day(30)}"}'),
  (now() - interval '7 months', 'viejo-local@x.org', 'gratis', 'approved', '{"title":"Local aprobado","kind":"lugar"}')`);
await db.exec(cmd);
const left = (await db.query(`select data->>'title' t, email from public.event_submissions where created_at < now() - interval '6 months' order by 1`)).rows;
assert.deepEqual(left, [{ t: 'Aprobado futuro', email: '' }, { t: 'Local aprobado', email: '' }]);
assert.equal((await db.query(`select count(*)::int n from public.event_submissions where created_at > now() - interval '1 day' and email <> ''`)).rows[0].n, 22);
console.log('✓ retención: a los 6 meses se borra, salvo lo publicado, que se queda sin el correo');
// 6. Contactos de la campaña (supabase/contactos.sql): cerrados a todos menos a administración; «ha publicado» se
//    calcula con los envíos (por dirección exacta o por dominio, nunca por un dominio de correo gratuito)
const contactosSql = readFileSync(join(SB, 'contactos.sql'), 'utf8');
assert.ok(!/@[a-z0-9-]+\.[a-z]/i.test(contactosSql.replace(/^--.*$/gm, '')), 'contactos.sql no lleva correos');
await db.exec(contactosSql);
await db.exec(`insert into public.outreach_contacts (key, name, kind, emails, channel, first_at, emails_sent, status, pending_reply) values
  ('bar.org', 'Bar Uno', 'local', array['info@bar.org'], 'email', now() - interval '2 days', 2, 'respondio', true),
  ('sala@gmail.com', 'Sala Dos', 'local', array['sala@gmail.com'], 'formulario', now() - interval '1 day', 1, 'respondio', false),
  ('otra@gmail.com', 'Otra', 'local', array['otra@gmail.com'], 'email', now() - interval '3 days', 1, 'sin_respuesta', false),
  ('vitoria.eus', 'Ayuntamiento de Vitoria', 'ayuntamiento', array['cultura@vitoria.eus'], 'email', now(), 1, 'rebote', false)`);
await db.exec(`update public.outreach_contacts set accepted = 'si', info_sent = true, info_sent_at = now() where key = 'bar.org'`);
await db.exec(`insert into public.event_submissions (email, plan, status, data) values
  ('reservas@bar.org', 'local_basico', 'approved', '{"title":"Bar Uno"}'),
  ('sala@gmail.com', 'local_basico', 'pending', '{"title":"Sala Dos"}'),
  ('alguien@gmail.com', 'local_basico', 'approved', '{"title":"Otro de gmail"}')`);
await fails('anon', 'select * from public.outreach_contacts', /permission denied/, 'la tabla está cerrada (anónimo)');
await fails('otro', 'select * from public.outreach_contacts', /permission denied/, 'la tabla está cerrada (cuenta normal)');
await fails('anon', 'select public.admin_outreach()', /permission denied/, 'admin_outreach no es para anónimos');
await fails('otro', 'select public.admin_outreach()', /solo para administración/, 'admin_outreach solo para administración');
await fails('sinConfirmar', 'select public.admin_outreach()', /solo para administración/, 'ni con el correo sin confirmar');
const out = (await as('admin', 'select public.admin_outreach() as o'))[0].o;
const byKey = Object.fromEntries(out.contacts.map((c) => [c.key, c]));
assert.equal(out.contacts.length, 4);
assert.equal(out.contacts[0].key, 'vitoria.eus', 'lo más reciente primero');
assert.equal(byKey['bar.org'].submission, 'approved', 'publicó desde otra dirección de su dominio');
assert.equal(byKey['sala@gmail.com'].submission, 'pending', 'envío pendiente desde su dirección de gmail');
assert.equal(byKey['otra@gmail.com'].submission, null, 'otro correo de gmail no cuenta como suyo');
assert.equal(byKey['bar.org'].emails_sent, 2);
assert.ok(out.synced_at, 'fecha de la última sincronización');
// Embudo y «Lo que ha enviado»: qué rellenaron, también lo descartado (pero «submission» solo cuenta lo vigente)
assert.equal(byKey['bar.org'].submissions.length, 1);
assert.equal(byKey['bar.org'].submissions[0].data.title, 'Bar Uno');
assert.equal(byKey['bar.org'].submissions[0].status, 'approved');
assert.ok(!('email' in byKey['bar.org'].submissions[0]), 'sin el correo del envío');
assert.equal(byKey['otra@gmail.com'].submissions.length, 0, 'otro correo de gmail no cuenta como suyo');
assert.equal(byKey['bar.org'].accepted, 'si');
assert.equal(byKey['bar.org'].info_sent, true);
assert.equal(byKey['vitoria.eus'].info_sent, false, 'por defecto, sin información enviada');
await db.exec(`insert into public.event_submissions (email, plan, status, data) values ('sala@gmail.com', 'local_basico', 'discarded', '{"title":"Sala Dos (repetido)"}')`);
const out2 = (await as('admin', 'select public.admin_outreach() as o'))[0].o.contacts.find((c) => c.key === 'sala@gmail.com');
assert.equal(out2.submissions.length, 2, 'lo descartado también sale en «Lo que ha enviado»');
assert.equal(out2.submission, 'pending', 'pero no cuenta como publicado');
await fails('admin', `update public.outreach_contacts set accepted = 'quizá' where key = 'bar.org'`, /permission denied|violates check/, 'valores del embudo cerrados');
await fails('admin', `insert into public.outreach_contacts (key, name, channel, first_at, status) values ('x.org', 'X', 'email', now(), 'otro')`, /permission denied|violates check/, 'ni la administración escribe desde la web');
await db.exec(`delete from public.event_submissions where email in ('reservas@bar.org', 'sala@gmail.com', 'alguien@gmail.com')`);
console.log('✓ contactos: solo administración; «ha publicado» por dirección o dominio, sin mezclar correos gratuitos');
console.log('✓ contactos: columnas del embudo y lo que ha enviado cada uno (con lo descartado, sin correos)');
console.log('SQL panel OK');
