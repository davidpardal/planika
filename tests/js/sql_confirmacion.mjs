// Prueba el correo automático de confirmación de «Publica tu evento» (supabase/confirmacion_envios.sql) en un Postgres
// de verdad (PGlite, en memoria) con eventos_organizadores.sql, aviso_envios.sql y panel.sql, y stubs de pg_net, Vault
// y pg_cron. No toca Supabase ni manda correos. Uso: cd tests/js && npm i --no-save @electric-sql/pglite && node sql_confirmacion.mjs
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
const sql = readFileSync(join(SB, 'confirmacion_envios.sql'), 'utf8');
assert.ok(sql.includes('David y Ion'), 'firman David y Ion');
await db.exec(sql);
console.log('✓ se aplica sobre eventos_organizadores.sql y aviso_envios.sql');

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ev = (extra) => JSON.stringify(Object.assign({
  title: 'Torneo de prueba', start: day(10), time: '10:00', province_code: '49', city: 'Zamora', venue: 'Sala Uno',
  address: 'Calle Mayor 1', category: 'ocio', price: '5 €', url: 'https://ejemplo.org/torneo', tickets_url: '',
  image: '', description: 'Descripción secreta con https://ejemplo.org/descripcion y más de veinte letras.', organizer: 'Club de prueba',
  email: 'Org@Ejemplo.org', plan: 'gratis', kind: 'evento', hp: '' }, extra || {}));
async function submit(extra) {  // como la web: con el rol anon
  await db.exec('set role anon;');
  try { return (await db.query('select public.submit_event($1::jsonb) as ref', [ev(extra)])).rows[0].ref; } finally { await db.exec('reset role;'); }
}
const rows = async () => (await db.query('select count(*)::int as n from public.event_submissions')).rows[0].n;

// 1. Sin pg_net ni Vault: el envío se guarda y no pasa nada más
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
// Las confirmaciones son los correos que no van al buzón de Planika
const confirmations = async () => (await db.query(`select * from net.calls where body->'to'->0->>'email' <> 'planikaapp.com@gmail.com' order by n`)).rows;

// 2. Sin la clave de Brevo: nada
await submit({ email: 'sinclave@ejemplo.org' });
assert.equal((await confirmations()).length, 0);
console.log('✓ sin la clave de Brevo en Vault: no se manda nada');

// 3. Evento gratis: un correo al organizador, solo texto, sin su descripción ni enlaces, firmado por el equipo
await db.exec(`insert into vault.s values ('planika_brevo_api_key', 'xkeysib-prueba'), ('planika_brevo_sender', 'avisos@planikaapp.com')`);
await submit({ start: '2026-12-20', end: '2026-12-21', time: '19:30' });
let c = await confirmations();
assert.equal(c.length, 1);
let b = c[0].body;
assert.equal(c[0].url, 'https://api.brevo.com/v3/smtp/email');
assert.equal(c[0].headers['api-key'], 'xkeysib-prueba');
assert.deepEqual(b.to, [{ email: 'org@ejemplo.org' }]);
assert.deepEqual(b.sender, { name: 'Planika', email: 'avisos@planikaapp.com' });
assert.deepEqual(b.replyTo, { email: 'planikaapp.com@gmail.com', name: 'Planika' });
assert.equal(b.subject, 'Hemos recibido tu evento en Planika');
let t = b.textContent;
const okLinks = (html) => [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1])
  .every((u) => ['https://planikaapp.com', 'https://planikaapp.com/email-logo.png', 'https://planikaapp.com/instagram-glyph.png', 'https://www.instagram.com/planikaapp/'].includes(u));
for (const s of ['Hola, Club de prueba:', '¡Gracias por enviar «Torneo de prueba» a Planika!', '- Cuándo: domingo 20 de diciembre al lunes 21 de diciembre, a las 19:30',
  '- Dónde: Sala Uno, Zamora', '- Opción: Publicar gratis', '24–48 horas', 'los 20 primeros eventos aprobados salen destacados gratis, arriba de su provincia',
  'responde a este correo', 'solo te llega una vez al día', 'David y Ion\nPlanika · https://planikaapp.com\nInstagram: @planikaapp · https://www.instagram.com/planikaapp/',
  'Si no has sido tú, ignóralo']) {
  assert.ok(t.includes(s), 'falta en la confirmación: ' + s + '\n' + t);
}
assert.ok(!t.includes('Descripción secreta') && !t.includes('ejemplo.org/'), 'ni la descripción ni los enlaces del envío');
// HTML: lo mismo, con la firma (David y Ion, logotipo, web e Instagram) y solo enlaces e imágenes de Planika
let h = b.htmlContent;
for (const s of ['Hola, Club de prueba:', '<b>«Torneo de prueba»</b>', '<b>Cuándo:</b> domingo 20 de diciembre al lunes 21 de diciembre, a las 19:30',
  '<b>Dónde:</b> Sala Uno, Zamora', '<b>Opción:</b> Publicar gratis', 'David y Ion', 'src="https://planikaapp.com/email-logo.png"', 'alt="Planika"',
  'href="https://planikaapp.com"', 'href="https://www.instagram.com/planikaapp/"', '@planikaapp', 'Si no has sido tú, ignóralo']) {
  assert.ok(h.includes(s), 'falta en el HTML: ' + s + '\n' + h);
}
assert.ok(okLinks(h), 'solo enlaces e imágenes de Planika');
assert.ok(!h.includes('Descripción secreta') && !h.includes('ejemplo.org'), 'ni la descripción ni los enlaces del envío');
assert.ok(!t.includes('Sobre el destacado'));
console.log('✓ evento gratis: confirmación al organizador en texto y HTML, sin descripción ni enlaces, firmada por David y Ion con logotipo, web e Instagram');

// 4. El mismo correo el mismo día: se guarda, a Planika le llega el aviso, pero no hay otra confirmación
const avisos0 = (await db.query('select count(*)::int as n from net.calls')).rows[0].n;
await submit({ email: 'ORG@ejemplo.org', title: 'Segundo evento' });
assert.equal((await confirmations()).length, 1, 'una al día por dirección');
assert.equal((await db.query('select count(*)::int as n from net.calls')).rows[0].n, avisos0 + 1, 'el aviso a Planika sí sale');
console.log('✓ una confirmación al día por dirección (el aviso a Planika sí sale)');

// 5. Destacado: el texto del destacado de lanzamiento; un local: asunto y horario
await submit({ email: 'pago@ejemplo.org', plan: 'destacado_instagram', organizer: '' });
await submit({ email: 'local@ejemplo.org', kind: 'lugar', title: 'Escape Room Prueba', horario: 'De martes a domingo, de 11:00 a 21:00', start: '' });
c = await confirmations();
t = c[1].body.textContent;
assert.ok(t.startsWith('Hola:\n'), 'sin nombre de organizador: «Hola:»');
assert.ok(t.includes('- Opción: Destacado + Instagram') && t.includes('Si el tuyo entra, no tendrás que pagar nada'), t);
assert.equal(c[2].body.subject, 'Hemos recibido tu local en Planika');
assert.ok(c[2].body.textContent.includes('- Horario: De martes a domingo, de 11:00 a 21:00') && !c[2].body.textContent.includes('Cuándo:'));
console.log('✓ destacado (texto del lanzamiento) y local (asunto y horario)');
await submit({ email: 'comillas@ejemplo.org', title: 'Presentación de «La mujer del número 17»' });
assert.ok((await confirmations()).at(-1).body.textContent.includes('enviar “Presentación de «La mujer del número 17»” a Planika'), 'sin comillas « » dobles');

// 6. Nada con pinta de enlace ni saltos de línea en lo que se cita (no se puede usar para mandar estafas)
await submit({ email: 'victima@ejemplo.org', title: 'Gana dinero en https://estafa.xyz/x y www.otra.com o bit.ly/abc ya',
  organizer: 'Banco\nURGENTE: entra en mibanco.es', venue: 'Sala\r\nFalsa', city: 'Zamora' });
t = (await confirmations()).at(-1).body.textContent;
h = (await confirmations()).at(-1).body.htmlContent;
for (const bad of ['estafa.xyz', 'www.otra', 'otra.com', 'bit.ly', 'mibanco.es', 'https://estafa']) {
  assert.ok(!t.includes(bad) && !h.includes(bad), 'se ha colado: ' + bad + '\n' + t);
}
assert.ok(okLinks(h));
assert.ok(t.includes('«Gana dinero en [enlace] y [enlace] o [enlace] ya»'), t);
assert.ok(t.includes('Hola, Banco URGENTE: entra en [enlace]:') && t.includes('- Dónde: Sala Falsa, Zamora'), t);
console.log('✓ sin enlaces ni saltos de línea en lo que se cita del envío');

// 6b. HTML en el envío: se escapa, nunca se interpreta
await submit({ email: 'html@ejemplo.org', title: '<img src=x onerror=alert(1)> Fiesta "rara" & más', organizer: '<b>Org</b>' });
h = (await confirmations()).at(-1).body.htmlContent;
assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt; Fiesta &quot;rara&quot; &amp; más') && h.includes('Hola, &lt;b&gt;Org&lt;/b&gt;:'), h);
assert.ok(!h.includes('<img src=x') && !h.includes('<b>Org'), 'el HTML del envío no se interpreta');
assert.ok(okLinks(h));
console.log('✓ el HTML que escriba el organizador se escapa');

// 7. Un bot (campo trampa): ni se guarda ni se confirma
const n1 = (await confirmations()).length;
assert.equal(await submit({ email: 'bot@ejemplo.org', hp: 'http://spam' }), 'ok');
assert.equal((await confirmations()).length, n1);
console.log('✓ bot (campo trampa): sin confirmación');

// 8. Si Brevo falla, el envío se guarda igual
await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds integer default 5000) returns bigint language plpgsql as $$ begin raise exception 'Brevo caído'; end $$;`);
const r0 = await rows();
assert.match(await submit({ email: 'caido@ejemplo.org' }), /^[0-9a-f]{8}$/);
assert.equal(await rows(), r0 + 1);
console.log('✓ si Brevo falla, el envío se guarda y el organizador ve su referencia');
await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds integer default 5000) returns bigint language sql as $$
  insert into net.calls (url, body, headers, timeout) values (url, body, headers, timeout_milliseconds) returning 1::bigint $$;`);

// 9. Como mucho 50 direcciones al día
const have = (await db.query(`select count(distinct lower(email))::int as n from public.event_submissions where created_at > now() - interval '1 day'`)).rows[0].n;
const before = (await confirmations()).length;
for (let g = 1; g <= 55 - have; g++) {
  await db.query(`insert into public.event_submissions (email, plan, data) values ($1, 'gratis', $2::jsonb)`,
    ['lote' + g + '@ejemplo.org', JSON.stringify({ title: 'Lote ' + g, kind: 'evento', start: day(5) })]);
}
const sent = (await confirmations()).length - before;
assert.equal(sent, 50 - have, 'confirmaciones hasta 50 direcciones en el día (' + sent + ')');
console.log('✓ tope de 50 confirmaciones al día');

// 10. Fechas en español y helpers
const f = (await db.query(`select public._fecha_es('2026-12-26') as a, public._fecha_es('2027-01-04') as b, public._fecha_es('mal') as c, public._fecha_es(null) as d`)).rows[0];
assert.deepEqual(f, { a: 'sábado 26 de diciembre', b: 'lunes 4 de enero', c: '', d: '' });
const m = (await db.query(`select public._mail_safe('Sr. D. Juan · Teatro 2.0 «Hola», ¡ven!', 140) as a, public._mail_safe(repeat('a', 300), 140) as b`)).rows[0];
assert.equal(m.a, 'Sr. D. Juan · Teatro 2.0 «Hola», ¡ven!', 'el texto normal no se toca');
assert.equal(m.b.length, 140);
console.log('✓ fechas en español; el texto normal no se toca y se acorta');

// 11. Nadie puede llamarlo desde la web, y está colgado de la tabla
const priv = (await db.query(`select
  has_function_privilege('anon', 'public._confirm_submission()', 'execute') or has_function_privilege('authenticated', 'public._confirm_submission()', 'execute') as confirm,
  has_function_privilege('anon', 'public._mail_safe(text, integer)', 'execute') or has_function_privilege('anon', 'public._fecha_es(text)', 'execute')
    or has_function_privilege('anon', 'public._html(text)', 'execute') as helpers,
  (select count(*)::int from pg_trigger where tgname = 'event_submissions_confirm') as trg`)).rows[0];
assert.deepEqual(priv, { confirm: false, helpers: false, trg: 1 });
console.log('✓ solo lo ejecuta el trigger');
console.log('SQL confirmación OK');
