// Prueba el aviso por correo de «Publica tu evento» (supabase/aviso_envios.sql) en un Postgres de verdad (PGlite, en
// memoria) con la tabla y funciones de supabase/eventos_organizadores.sql y stubs de pg_net, Vault y pg_cron.
// No toca Supabase ni manda correos. Uso: cd tests/js && npm i --no-save @electric-sql/pglite && node sql_aviso.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const SB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase');
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  create schema cron;
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ select 1::bigint $$;
`);
await db.exec(readFileSync(join(SB, 'eventos_organizadores.sql'), 'utf8'));
await db.exec(readFileSync(join(SB, 'aviso_envios.sql'), 'utf8').replace(/create extension if not exists pg_net;/g, ''));
console.log('✓ se aplica sobre eventos_organizadores.sql');

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ev = (extra) => JSON.stringify(Object.assign({
  title: 'Torneo de prueba', start: day(10), time: '10:00', province_code: '49', city: 'Zamora', venue: 'Sala Uno',
  address: 'Calle Mayor 1', category: 'ocio', price: '5 €', url: 'https://ejemplo.org/torneo', tickets_url: '',
  image: '', description: 'Un torneo de prueba con más de veinte letras.', organizer: 'Club de prueba',
  email: 'Org@Ejemplo.org', plan: 'local_basico', kind: 'evento', hp: '' }, extra || {}));
async function submit(extra) {  // como la web: con el rol anon
  await db.exec('set role anon;');
  try { return (await db.query('select public.submit_event($1::jsonb) as ref', [ev(extra)])).rows[0].ref; } finally { await db.exec('reset role;'); }
}
const rows = async () => (await db.query('select count(*)::int as n from public.event_submissions')).rows[0].n;

// 1. Sin pg_net ni Vault (como antes de configurarlo): el envío se guarda y no pasa nada más
let ref = await submit();
assert.match(ref, /^[0-9a-f]{8}$/);
assert.equal(await rows(), 1);
console.log('✓ sin pg_net ni Vault: el envío se guarda igual');

// Stubs de pg_net (apunta las peticiones) y de Vault
await db.exec(`
  create schema net;
  create table net.calls (url text, body jsonb, headers jsonb, timeout integer);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
    timeout_milliseconds integer default 5000) returns bigint language sql as $$
    insert into net.calls values (url, body, headers, timeout_milliseconds) returning 1::bigint $$;
  create schema vault;
  create table vault.s (name text, decrypted_secret text);
  create view vault.decrypted_secrets as select name, decrypted_secret from vault.s;
`);
const calls = async () => (await db.query('select * from net.calls')).rows;

// 2. Con pg_net pero sin la clave en Vault: no se manda nada
await submit({ title: 'Sin clave todavía' });
assert.equal((await calls()).length, 0);
assert.equal(await rows(), 2);
console.log('✓ sin la clave de Resend en Vault: no se manda nada y el envío se guarda');

// 3. Con clave y remitente: un correo a Planika con los datos y el organizador como «responder a»
await db.exec(`insert into vault.s values ('planika_resend_api_key', 're_prueba'), ('planika_mail_sender', 'avisos@planikaapp.com')`);
ref = await submit();
let c = await calls();
assert.equal(c.length, 1);
assert.equal(c[0].url, 'https://api.resend.com/emails');
assert.equal(c[0].headers.Authorization, 'Bearer re_prueba');
const b = c[0].body;
assert.deepEqual(b.to, ['planikaapp.com@gmail.com']);
assert.equal(b.from, 'Planika <avisos@planikaapp.com>');
assert.equal(b.reply_to, 'org@ejemplo.org');
assert.equal(b.subject, 'Planika · nuevo envío: Torneo de prueba');
for (const s of ['referencia ' + ref, 'Tipo: Evento con fecha', 'Opción: Básico (9,95 €/mes)', 'Cuándo: ' + day(10) + ' · 10:00',
  'Dónde: Sala Uno · Calle Mayor 1 · Zamora · provincia 49', 'Tipo de plan: ocio', 'Precio: 5 €', 'Web: https://ejemplo.org/torneo',
  'Organizador: Club de prueba · org@ejemplo.org', 'Un torneo de prueba con más de veinte letras.', 'https://planikaapp.com/panel.html']) {
  assert.ok(b.text.includes(s), 'falta en el correo: ' + s + '\n' + b.text);
}
assert.ok(!b.text.includes('Entradas:') && !b.text.includes('Imagen:'), 'sin líneas vacías de lo que no hay');
assert.ok(!('html' in b), 'solo texto: nada de lo que escribe el organizador se interpreta como HTML');
assert.deepEqual(b.tags, [{ name: 'tipo', value: 'publica-tu-evento' }]);
console.log('✓ correo a planikaapp.com@gmail.com con los datos, la opción y el organizador como «responder a»');

// 4. Un local abierto todo el año, gratis, con entradas e imagen y tarifa Plus de locales
await submit({ kind: 'lugar', title: 'Escape Room Prueba', horario: 'De martes a domingo, de 11:00 a 21:00', plan: 'local_plus',
  free: true, tickets_url: 'https://ejemplo.org/reservas', image: 'https://ejemplo.org/foto.jpg', start: '' });
c = await calls();
const t = c[1].body.text;
for (const s of ['Tipo: Local abierto todo el año', 'Opción: Plus (14,95 €/mes)', 'Horario: De martes a domingo, de 11:00 a 21:00',
  'Precio: Gratis', 'Entradas: https://ejemplo.org/reservas', 'Imagen: https://ejemplo.org/foto.jpg']) {
  assert.ok(t.includes(s), 'falta en el correo del local: ' + s + '\n' + t);
}
assert.ok(!t.includes('Cuándo:'));
console.log('✓ local abierto todo el año: horario, gratis, entradas e imagen');

// 5. Un bot (campo trampa): ni se guarda ni avisa
const before = await rows();
assert.equal(await submit({ hp: 'http://spam' }), 'ok');
assert.equal(await rows(), before);
assert.equal((await calls()).length, 2);
console.log('✓ bot (campo trampa): ni envío ni correo');

// 6. Si pg_net falla, el envío se guarda igual
await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds integer default 5000) returns bigint language plpgsql as $$ begin raise exception 'Resend caído'; end $$;`);
const n0 = await rows();
ref = await submit({ title: 'Con Resend caído' });
assert.match(ref, /^[0-9a-f]{8}$/);
assert.equal(await rows(), n0 + 1);
console.log('✓ si el aviso falla, el envío se guarda y el organizador recibe su referencia');
await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds integer default 5000) returns bigint language sql as $$
  insert into net.calls values (url, body, headers, timeout_milliseconds) returning 1::bigint $$;`);

// 7. Como mucho 30 avisos al día; el n.º 30 lo dice. Los envíos se siguen guardando.
await db.exec('delete from net.calls');
const have = await rows();
for (let g = 1; g <= 35 - have; g++) {  // uno a uno, como llegan desde la web
  await db.query(`insert into public.event_submissions (email, plan, data) values ($1, 'gratis', $2::jsonb)`,
    ['lote' + g + '@ejemplo.org', JSON.stringify({ title: 'Lote ' + g, kind: 'evento', start: day(5) })]);
}
c = await calls();
assert.equal(await rows(), 35);
assert.equal(c.length, 30 - have, 'avisos hasta llegar a 30 en el día');
assert.ok(c[c.length - 1].body.text.includes('aviso n.º 30 de hoy'), 'el n.º 30 avisa de que no hay más hasta mañana');
assert.ok(!c[0].body.text.includes('aviso n.º 30'));
console.log('✓ tope de 30 avisos al día (el 30 lo dice) y los envíos se siguen guardando');

// 8. Nadie puede llamarlo desde la web, y está colgado de la tabla
const priv = (await db.query(`select has_function_privilege('anon', 'public._notify_submission()', 'execute') as anon,
  has_function_privilege('authenticated', 'public._notify_submission()', 'execute') as auth,
  (select count(*)::int from pg_trigger where tgname = 'event_submissions_notify') as trg`)).rows[0];
assert.deepEqual(priv, { anon: false, auth: false, trg: 1 });
const mailPriv = (await db.query(`select has_function_privilege('anon', 'public._mail_send(text, text, text, text, text, text)', 'execute') as anon,
  has_function_privilege('authenticated', 'public._mail_send(text, text, text, text, text, text)', 'execute') as auth`)).rows[0];
assert.deepEqual(mailPriv, { anon: false, auth: false }, '_mail_send no se puede llamar desde la web');

// 9. Sin planika_mail_sender vale el remitente de antes; las etiquetas raras se limpian
await db.exec(`delete from net.calls; delete from vault.s where name = 'planika_mail_sender';
  insert into vault.s values ('planika_brevo_sender', 'viejo@planikaapp.com')`);
assert.equal((await db.query(`select public._mail_send('x@ejemplo.org', 'Asunto', null, 'Texto', 'eñe y espacios') as ok`)).rows[0].ok, true);
const m9 = (await calls())[0].body;
assert.equal(m9.from, 'Planika <viejo@planikaapp.com>');
assert.deepEqual(m9.tags, [{ name: 'tipo', value: 'e_e_y_espacios' }]);
assert.equal(m9.reply_to, 'planikaapp.com@gmail.com', 'por defecto, responder al buzón de Planika');
assert.ok(!('html' in m9));
console.log('✓ _mail_send: remitente de antes si falta el nuevo, etiqueta limpia y «responder a» por defecto');
console.log('✓ solo lo ejecuta el trigger (anon y authenticated no pueden llamarlo)');
console.log('SQL aviso OK');
