// Prueba los correos automáticos a organizadores (supabase/correos_organizadores.sql) en un Postgres de verdad (PGlite,
// en memoria, con pgcrypto) sobre las migraciones de cuentas, eventos_organizadores.sql, aviso_envios.sql y panel.sql,
// con stubs de pg_net, Vault y pg_cron: «Hemos recibido tu evento» (al enviar) y «Tu evento ya está en Planika» (al
// publicarse). No toca Supabase ni manda correos.
// Uso: cd tests/js && npm i --no-save @electric-sql/pglite && node sql_correos.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const SB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase');
const db = new PGlite({ extensions: { pgcrypto } });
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
await db.exec(readFileSync(join(SB, 'panel.sql'), 'utf8'));
const sql = readFileSync(join(SB, 'correos_organizadores.sql'), 'utf8');
assert.ok(sql.includes('David y Ion'), 'firman David y Ion');
await db.exec(sql);
await db.exec(sql);  // se puede volver a aplicar
console.log('✓ se aplica (dos veces) sobre las cuentas, eventos_organizadores.sql, aviso_envios.sql y panel.sql');

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ev = (extra) => JSON.stringify(Object.assign({
  title: 'Torneo de prueba', start: day(10), time: '10:00', province_code: '49', city: 'Zamora', venue: 'Sala Uno',
  address: 'Calle Mayor 1', category: 'ocio', price: '5 €', url: 'https://ejemplo.org/torneo', tickets_url: '',
  image: '', description: 'Descripción secreta con https://ejemplo.org/descripcion y más de veinte letras.', organizer: 'Club de prueba',
  email: 'Org@Ejemplo.org', plan: 'gratis', kind: 'evento', hp: '' }, extra || {}));
async function as(role, q, params) {
  await db.exec('set role ' + role + ';');
  try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role;'); }
}
const submit = async (extra) => (await as('anon', 'select public.submit_event($1::jsonb) as ref', [ev(extra)]))[0].ref;
const rows = async () => (await db.query('select count(*)::int as n from public.event_submissions')).rows[0].n;
const okLinks = (html, extra = []) => [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]).every((u) =>
  ['https://planikaapp.com', 'https://planikaapp.com/email-logo.png', 'https://planikaapp.com/instagram-glyph.png',
    'https://www.instagram.com/planikaapp/', 'https://planikaapp.com/promociona-tu-evento.html', ...extra].includes(u));

// ================================================================ 1. «Hemos recibido tu evento»

assert.match(await submit({ email: 'antes@ejemplo.org' }), /^[0-9a-f]{8}$/);
assert.equal(await rows(), 1);
console.log('✓ sin pg_net ni Vault: el envío se guarda igual');

await db.exec(`
  create schema net;
  create table net.calls (n serial, url text, body jsonb, headers jsonb, timeout integer);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
    timeout_milliseconds integer default 5000) returns bigint language sql as $$
    insert into net.calls (url, body, headers, timeout) values (url, body, headers, timeout_milliseconds) returning 1::bigint $$;
  create schema vault;
  create table vault.s (name text, decrypted_secret text);
  create view vault.decrypted_secrets as select name, decrypted_secret from vault.s;
`);
const mails = async (tag) => (await db.query(`select * from net.calls where body->'tags'->0->>'value' = $1 order by n`, [tag])).rows;
const confirmations = () => mails('publica-tu-evento-confirmacion');
const published = () => mails('publica-tu-evento-publicado');

await submit({ email: 'sinclave@ejemplo.org' });
assert.equal((await confirmations()).length, 0);
console.log('✓ sin la clave de Resend en Vault: no se manda nada');

await db.exec(`insert into vault.s values ('planika_resend_api_key', 're_prueba'), ('planika_mail_sender', 'avisos@planikaapp.com')`);
const start = day(10);
const end = day(11);
const dateFormat = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const formatDay = (iso) => dateFormat.format(new Date(iso)).replace(',', '');
const when = `${formatDay(start)} al ${formatDay(end)}, a las 19:30`;
await submit({ start, end, time: '19:30' });
let c = await confirmations();
assert.equal(c.length, 1);
let b = c[0].body;
assert.equal(c[0].url, 'https://api.resend.com/emails');
assert.equal(c[0].headers.Authorization, 'Bearer re_prueba');
assert.deepEqual(b.to, ['org@ejemplo.org']);
assert.equal(b.from, 'Planika <avisos@planikaapp.com>');
assert.equal(b.reply_to, 'planikaapp.com@gmail.com');
assert.equal(b.subject, 'Hemos recibido tu evento en Planika');
let t = b.text;
for (const s of ['Hola, Club de prueba:', '¡Gracias por enviar «Torneo de prueba» a Planika!', `- Cuándo: ${when}`,
  '- Dónde: Sala Uno, Zamora', '- Opción: Publicar gratis', '24–48 horas', 'Además, por la oferta de lanzamiento, destacar es gratis hasta nueva fecha.',
  'responde a este correo', 'solo te llega una vez al día', 'David y Ion\nPlanika · https://planikaapp.com\nInstagram: @planikaapp · https://www.instagram.com/planikaapp/',
  'Si no has sido tú, ignóralo']) {
  assert.ok(t.includes(s), 'falta en la confirmación: ' + s + '\n' + t);
}
assert.ok(!t.includes('Descripción secreta') && !t.includes('ejemplo.org/'), 'ni la descripción ni los enlaces del envío');
let h = b.html;
for (const s of ['Hola, Club de prueba:', '<b>«Torneo de prueba»</b>', `<b>Cuándo:</b> ${when}`,
  '<b>Dónde:</b> Sala Uno, Zamora', '<b>Opción:</b> Publicar gratis', 'David y Ion', 'src="https://planikaapp.com/email-logo.png"', 'alt="Planika"',
  'href="https://planikaapp.com"', 'href="https://www.instagram.com/planikaapp/"', '@planikaapp', 'Si no has sido tú, ignóralo']) {
  assert.ok(h.includes(s), 'falta en el HTML: ' + s + '\n' + h);
}
assert.ok(okLinks(h), 'solo enlaces e imágenes de Planika');
assert.ok(!h.includes('Descripción secreta') && !h.includes('ejemplo.org'), 'ni la descripción ni los enlaces del envío');
console.log('✓ recibido: al organizador, en texto y HTML, sin descripción ni enlaces, firmado por David y Ion con logotipo, web e Instagram');

const total0 = (await db.query('select count(*)::int as n from net.calls')).rows[0].n;
await submit({ email: 'ORG@ejemplo.org', title: 'Segundo evento' });
assert.equal((await confirmations()).length, 1, 'uno al día por dirección');
assert.equal((await db.query('select count(*)::int as n from net.calls')).rows[0].n, total0 + 1, 'el aviso a Planika sí sale');
console.log('✓ recibido: uno al día por dirección (el aviso a Planika sí sale)');

await submit({ email: 'pago@ejemplo.org', plan: 'destacado_instagram', organizer: '' });
await submit({ email: 'local@ejemplo.org', kind: 'lugar', title: 'Escape Room Prueba', horario: 'De martes a domingo, de 11:00 a 21:00', start: '',
  plan: 'local_bienvenida' });
c = await confirmations();
t = c[1].body.text;
assert.ok(t.startsWith('Hola:\n'), 'sin nombre de organizador: «Hola:»');
assert.ok(t.includes('- Opción: Destacado + Instagram') && t.includes('publicar y destacar es gratis hasta nueva fecha, así que no tendrás que pagar nada'), t);
assert.equal(c[2].body.subject, 'Hemos recibido tu local en Planika');
assert.ok(c[2].body.text.includes('- Horario: De martes a domingo, de 11:00 a 21:00') && !c[2].body.text.includes('Cuándo:'));
assert.ok(c[2].body.text.includes('- Opción: Bienvenida (15 días de prueba gratis)') && c[2].body.text.includes('15 días de prueba gratis, con un Reel y una story'), c[2].body.text);
await submit({ email: 'comillas@ejemplo.org', title: 'Presentación de «La mujer del número 17»' });
assert.ok((await confirmations()).at(-1).body.text.includes('enviar “Presentación de «La mujer del número 17»” a Planika'), 'sin comillas « » dobles');
console.log('✓ recibido: destacado, local y comillas');

await submit({ email: 'victima@ejemplo.org', title: 'Gana dinero en https://estafa.xyz/x y www.otra.com o bit.ly/abc ya',
  organizer: 'Banco\nURGENTE: entra en mibanco.es', venue: 'Sala\r\nFalsa', city: 'Zamora' });
t = (await confirmations()).at(-1).body.text;
h = (await confirmations()).at(-1).body.html;
for (const bad of ['estafa.xyz', 'www.otra', 'otra.com', 'bit.ly', 'mibanco.es', 'https://estafa']) {
  assert.ok(!t.includes(bad) && !h.includes(bad), 'se ha colado: ' + bad + '\n' + t);
}
assert.ok(t.includes('«Gana dinero en [enlace] y [enlace] o [enlace] ya»'), t);
assert.ok(t.includes('Hola, Banco URGENTE: entra en [enlace]:') && t.includes('- Dónde: Sala Falsa, Zamora'), t);
assert.ok(okLinks(h));
await submit({ email: 'html@ejemplo.org', title: '<img src=x onerror=alert(1)> Fiesta "rara" & más', organizer: '<b>Org</b>' });
h = (await confirmations()).at(-1).body.html;
assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt; Fiesta &quot;rara&quot; &amp; más') && h.includes('Hola, &lt;b&gt;Org&lt;/b&gt;:'), h);
assert.ok(!h.includes('<img src=x') && !h.includes('<b>Org'), 'el HTML del envío no se interpreta');
assert.ok(okLinks(h));
console.log('✓ recibido: sin enlaces, saltos de línea ni HTML de lo que escribe el organizador');

const n1 = (await confirmations()).length;
assert.equal(await submit({ email: 'bot@ejemplo.org', hp: 'http://spam' }), 'ok');
assert.equal((await confirmations()).length, n1);
console.log('✓ recibido: bot (campo trampa), sin correo');

const resendDown = `create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds integer default 5000) returns bigint language plpgsql as $$ begin raise exception 'Resend caído'; end $$;`;
const resendUp = `create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds integer default 5000) returns bigint language sql as $$
  insert into net.calls (url, body, headers, timeout) values (url, body, headers, timeout_milliseconds) returning 1::bigint $$;`;
await db.exec(resendDown);
const r0 = await rows();
assert.match(await submit({ email: 'caido@ejemplo.org' }), /^[0-9a-f]{8}$/);
assert.equal(await rows(), r0 + 1);
await db.exec(resendUp);
console.log('✓ recibido: si Resend falla, el envío se guarda y el organizador ve su referencia');

// ================================================================ 2. «Tu evento ya está en Planika»

// Administración (para aprobar como en el panel)
const ADMIN = randomUUID();
await db.exec(`insert into public.admins (email) values ('admin@ejemplo.org');
  insert into auth.users (id, email, email_confirmed_at) values ('${ADMIN}', 'admin@ejemplo.org', now())`);
async function decide(id, status) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${ADMIN}', false);`);
  try { return (await db.query('select public.admin_decide($1::uuid, $2) as r', [id, status])).rows[0].r; }
  finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
}
const subId = async (title) => (await db.query(`select id from public.event_submissions where data->>'title' = $1 order by created_at desc limit 1`, [title])).rows[0].id;
// El id del evento publicado, como planes/util.py: sha1("Organizadores|org-" + 8 primeros)[:14]
const evId = (id) => createHash('sha1').update('Organizadores|org-' + id.slice(0, 8)).digest('hex').slice(0, 14);
const pathFor = (id, slug = 'torneo-de-prueba') => 'e/' + (slug ? slug + '-' : '') + evId(id) + '.html';
const publish = async (items, role = 'anon') => (await as(role, 'select public.organizer_published($1::jsonb) as n', [JSON.stringify(items)]))[0].n;

const sql_id = (await db.query(`select public._org_event_id('aab5cc2e-0000-4000-8000-000000000000'::uuid) as id`)).rows[0].id;
assert.equal(sql_id, evId('aab5cc2e-0000-4000-8000-000000000000'), 'mismo id que planes/util.py');
console.log('✓ el id del evento se calcula igual que en planes/util.py');

const torneo = (await db.query(`select id from public.event_submissions where email = 'org@ejemplo.org' and data->>'title' = 'Torneo de prueba'`)).rows[0].id;
await db.exec(`update public.event_submissions set status = 'pending'`);
assert.equal(await publish([{ id: torneo, path: pathFor(torneo) }]), 0, 'pendiente: nada');
await decide(torneo, 'approved');
assert.equal(await publish([{ id: torneo, path: 'e/otra-cosa-' + evId(randomUUID()) + '.html' }]), 0, 'ruta de otra ficha: nada');
assert.equal(await publish([{ id: torneo, path: 'https://estafa.xyz/' + evId(torneo) + '.html' }]), 0, 'otra web: nada');
assert.equal(await publish([{ id: torneo, path: 'e/../../x-' + evId(torneo) + '.html' }]), 0, 'ruta rara: nada');
assert.equal(await publish([{ id: 'no-es-uuid', path: 'x' }, { id: randomUUID(), path: pathFor(randomUUID()) }]), 0, 'ids desconocidos: nada');
assert.equal((await published()).length, 0);
await assert.rejects(() => publish({ no: 'lista' }), /lista no válida/);
await assert.rejects(() => publish(Array.from({ length: 201 }, () => ({ id: torneo, path: 'x' }))), /lista no válida/);
console.log('✓ publicado: solo envíos aprobados y con el enlace de SU ficha (ni otra ficha, ni otra web, ni listas raras)');

// Aprobado y en la web: un correo con el enlace, una sola vez
assert.equal(await publish([{ id: torneo, path: pathFor(torneo) }]), 1);
c = await published();
assert.equal(c.length, 1);
b = c[0].body;
assert.deepEqual(b.to, ['org@ejemplo.org']);
assert.equal(b.subject, '¡Tu evento ya está en Planika!');
assert.equal(b.reply_to, 'planikaapp.com@gmail.com');
t = b.text; h = b.html;
const url = 'https://planikaapp.com/' + pathFor(torneo);
for (const s of ['Hola, Club de prueba:', '¡«Torneo de prueba» ya está publicado en Planika! Aquí lo tienes:\n' + url,
  '⭐ Sale DESTACADO hasta el día del evento', 'Es gratis por la oferta de lanzamiento.', 'comparte el enlace',
  'responde a este correo y lo corregimos', 'https://planikaapp.com/promociona-tu-evento.html', 'David y Ion', 'enviaste este evento a Planika']) {
  assert.ok(t.includes(s), 'falta en el de publicado: ' + s + '\n' + t);
}
assert.ok(h.includes('href="' + url + '"') && h.includes('Ver mi evento en Planika') && h.includes('email-logo.png'), h);
assert.ok(okLinks(h, [url]), 'solo enlaces de Planika');
assert.ok(!t.includes('Descripción secreta') && !h.includes('ejemplo.org'));
assert.equal(await publish([{ id: torneo, path: pathFor(torneo) }]), 0, 'nunca dos veces');
const again = (await db.query(`select published_notified_at is not null as ok from public.event_submissions where id = $1`, [torneo])).rows[0].ok;
assert.ok(again);
await decide(torneo, 'discarded'); await decide(torneo, 'approved');
assert.equal(await publish([{ id: torneo, path: pathFor(torneo) }]), 0, 'ni aunque se vuelva a aprobar');
console.log('✓ publicado: correo con el enlace de su ficha, destacado de lanzamiento, una sola vez');

// Sin clave de Resend: no se marca y se avisa en la siguiente publicación
const local = await subId('Escape Room Prueba');
await decide(local, 'approved');
await db.exec(`delete from vault.s where name = 'planika_resend_api_key'`);
assert.equal(await publish([{ id: local, path: pathFor(local, 'escape-room-prueba') }]), 0);
await db.exec(`insert into vault.s values ('planika_resend_api_key', 're_prueba')`);
assert.equal(await publish([{ id: local, path: pathFor(local, 'escape-room-prueba') }]), 1, 'se reintenta');
b = (await published()).at(-1).body;
assert.equal(b.subject, '¡Tu local ya está en Planika!');
assert.ok(b.text.includes('durante 15 días') && b.text.includes('Es tu prueba de bienvenida: no tienes que pagar nada.')
  && b.html.includes('Ver mi local en Planika'), b.text);
console.log('✓ publicado: si Resend no está listo se reintenta en la siguiente publicación; locales con su texto');

// Más allá de los 20: gratis sin destacar (cómo destacarlo) y de pago destacado (el pago, aparte)
for (let g = 1; g <= 20; g++) {
  const r = (await as('anon', 'select public.submit_event($1::jsonb) as ref', [ev({ email: 'relleno' + g + '@ejemplo.org', title: 'Relleno ' + g })]))[0].ref;
  await decide(await subId('Relleno ' + g), 'approved');
}
await submit({ email: 'tarde@ejemplo.org', title: 'Llega tarde' });
await submit({ email: 'pagatarde@ejemplo.org', title: 'Paga tarde', plan: 'destacado' });
await submit({ email: 'bolera@ejemplo.org', kind: 'lugar', title: 'Bolera Prueba', horario: 'Todos los días, de 17:00 a 23:00', start: '', plan: 'local_basico' });
const tarde = await subId('Llega tarde'), pagaTarde = await subId('Paga tarde'), bolera = await subId('Bolera Prueba');
assert.equal((await decide(tarde, 'approved')).featured, false);
assert.equal((await decide(pagaTarde, 'approved')).featured, true);
assert.equal((await decide(bolera, 'approved')).featured, true);
assert.equal(await publish([{ id: tarde, path: pathFor(tarde, 'llega-tarde') }, { id: pagaTarde, path: pathFor(pagaTarde, 'paga-tarde') },
  { id: bolera, path: pathFor(bolera, 'bolera-prueba') }]), 3);
c = await published();
t = c.at(-3).body.text;
assert.ok(t.includes('Ya sale en las listas de su provincia') && t.includes('(ahora, por el lanzamiento, es gratis)') && !t.includes('⭐'), t);
t = c.at(-2).body.text;
assert.ok(t.includes('⭐ Sale DESTACADO hasta el día del evento') && t.includes('Es gratis por la oferta de lanzamiento.'), t);
t = c.at(-1).body.text;
assert.ok(t.includes('⭐ Sale DESTACADO durante 30 días') && t.includes('Es gratis por la oferta de lanzamiento.'), t);
console.log('✓ publicado: pasados los 20, gratis (antiguo) sin destacar; eventos destacados gratis por el lanzamiento; locales con tarifa, también gratis');

// Título con HTML y enlaces: escapado y sin enlaces
const html = await subId('<img src=x onerror=alert(1)> Fiesta "rara" & más');
await decide(html, 'approved');
assert.equal(await publish([{ id: html, path: pathFor(html, 'img-src-x-onerror-alert-1-fiesta-rara-mas') }]), 1);
h = (await published()).at(-1).body.html;
assert.ok(h.includes('&lt;img src=x') && !h.includes('<img src=x') && h.includes('Hola, &lt;b&gt;Org&lt;/b&gt;:'), h);
console.log('✓ publicado: lo que escribe el organizador se escapa');

// Sin correo (borrado a los 6 meses): se marca sin mandar nada
const sinCorreo = await subId('Paga tarde');
await db.exec(`update public.event_submissions set published_notified_at = null, email = '' where id = '${sinCorreo}'`);
const before = (await published()).length;
assert.equal(await publish([{ id: sinCorreo, path: pathFor(sinCorreo, 'paga-tarde') }]), 0);
assert.equal((await published()).length, before);
console.log('✓ publicado: sin correo, nada que mandar');

// Recibido: como mucho 50 direcciones al día (al final: llena el día)
const have = (await db.query(`select count(distinct lower(email))::int as n from public.event_submissions where created_at > now() - interval '1 day'`)).rows[0].n;
const conf0 = (await confirmations()).length;
for (let g = 1; g <= 55 - have; g++) {
  await db.query(`insert into public.event_submissions (email, plan, data) values ($1, 'gratis', $2::jsonb)`,
    ['lote' + g + '@ejemplo.org', JSON.stringify({ title: 'Lote ' + g, kind: 'evento', start: day(5) })]);
}
assert.equal((await confirmations()).length - conf0, Math.max(0, 50 - have), 'confirmaciones hasta 50 direcciones en el día');
console.log('✓ recibido: tope de 50 al día');

// Helpers y permisos
const f = (await db.query(`select public._fecha_es('2026-12-26') as a, public._fecha_es('2027-01-04') as b, public._fecha_es('mal') as c, public._fecha_es(null) as d`)).rows[0];
assert.deepEqual(f, { a: 'sábado 26 de diciembre', b: 'lunes 4 de enero', c: '', d: '' });
const m = (await db.query(`select public._mail_safe('Sr. D. Juan · Teatro 2.0 «Hola», ¡ven!', 140) as a, public._mail_safe(repeat('a', 300), 140) as b`)).rows[0];
assert.equal(m.a, 'Sr. D. Juan · Teatro 2.0 «Hola», ¡ven!', 'el texto normal no se toca');
assert.equal(m.b.length, 140);
const priv = (await db.query(`select
  bool_or(has_function_privilege(r, f, 'execute')) as private_callable,
  has_function_privilege('anon', 'public.organizer_published(jsonb)', 'execute') as anon_published,
  (select count(*)::int from pg_trigger where tgname = 'event_submissions_confirm') as trg
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public._confirm_submission()', 'public._mail_safe(text, integer)', 'public._fecha_es(text)', 'public._html(text)',
                    'public._citado(text)', 'public._firma_texto()', 'public._firma_html()', 'public._html_correo(text, text)',
                    'public._mail_send(text, text, text, text, text, text)', 'public._org_event_id(uuid)',
                    'public._send_published(public.event_submissions, text)']) f`)).rows[0];
assert.deepEqual(priv, { private_callable: false, anon_published: true, trg: 1 });
await assert.rejects(() => as('anon', `select public._mail_send('a@b.c', 's', 'h', 't', 'x')`), /permission denied/);
assert.equal((await db.query(`select to_regprocedure('public._brevo_send(text,text,text,text,text)') as f`)).rows[0].f, null, 'la función de Brevo ya no existe');
console.log('✓ permisos: desde la web solo organizer_published (y solo hace lo de arriba); el resto, nadie');
console.log('SQL correos OK');
