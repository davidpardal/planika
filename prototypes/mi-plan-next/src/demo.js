/* Planika · «Mi Plan» next — DATOS FICTICIOS Y ESCENARIOS DE LA DEMO.
 * Personas, eventos y planes inventados. Las fechas se calculan desde «hoy» (el próximo fin de semana), así la demo
 * siempre tiene planes futuros. Los escenarios son guiones que la interfaz reproduce paso a paso y que las pruebas
 * ejecutan de principio a fin.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.PlanikaDemo = factory(root.PlanikaCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  var USERS = {
    alex: { id: 'alex', name: 'Alex', short: 'Tú', color: '#ff3d81' },
    marta: { id: 'marta', name: 'Marta', color: '#4fd6c8' },
    ane: { id: 'ane', name: 'Ane', color: '#a78bfa' },
    carmen: { id: 'carmen', name: 'Amama Carmen', color: '#ffd23f' },
    iker: { id: 'iker', name: 'Iker', color: '#ff9f1c' },
    lucia: { id: 'lucia', name: 'Lucía', color: '#2ec4b6' }
  };

  function nextSaturday(today) {
    var d = new Date(today + 'T12:00:00'), add = (6 - d.getDay() + 7) % 7 || 7;
    return C.addDays(today, add);
  }

  // Coordenadas reales aproximadas de lugares conocidos; los eventos son inventados para la demo
  function catalog(sat) {
    var sun = C.addDays(sat, 1), V = 'Vitoria-Gasteiz', B = 'Bilbao';
    var E = [
      ['e1', 'Mercado de Navidad de la Virgen Blanca', 'gastro', V, 'Plaza de la Virgen Blanca', 42.8467, -2.6727, sat, '11:00', 120, 'Gratis'],
      ['e2', 'Visita guiada a la Catedral de Santa María', 'naturaleza', V, 'Catedral de Santa María', 42.8513, -2.6729, sat, '12:00', 75, '9 €', [[sat, '12:00'], [sat, '17:30'], [sun, '11:00']]],
      ['e3', 'Exposición «Luz y materia»', 'expos', V, 'Artium Museoa', 42.8497, -2.6681, sat, '12:30', 90, '5 €', [[sat, '12:30'], [sun, '12:30']]],
      ['e4', 'Concierto de Navidad de la Banda Municipal', 'musica', V, 'Teatro Principal', 42.8460, -2.6725, sat, '19:00', 90, 'Gratis'],
      ['e5', 'Cuentacuentos de Olentzero', 'infantil', V, 'Biblioteca de la Florida', 42.8455, -2.6745, sat, '17:00', 60, 'Gratis'],
      ['e6', 'Sinfónica de Bilbao: «Noche de invierno»', 'musica', B, 'Palacio Euskalduna', 43.2665, -2.9474, sat, '19:30', 120, '25 €'],
      ['e7', 'Baloncesto: Baskonia – Real Madrid', 'deporte', V, 'Buesa Arena', 42.8565, -2.6480, sun, '18:00', 120, 'desde 30 €'],
      ['e8', 'Paseo por Salburua: aves en invierno', 'naturaleza', V, 'Ataria · Salburua', 42.8540, -2.6230, sun, '10:30', 120, 'Gratis'],
      ['e9', 'Taller de pintxos navideños', 'gastro', V, 'Mercado de Abastos', 42.8478, -2.6705, sun, '13:00', 90, '15 €'],
      ['e10', 'Jam de jazz', 'musica', V, 'Sala Jimmy Jazz', 42.8500, -2.6735, sat, '22:00', 120, '12 €'],
      ['e11', 'Pista de hielo de la Florida', 'infantil', V, 'Parque de la Florida', 42.8440, -2.6750, sun, '17:00', 90, '4 €', [[sat, '10:30'], [sun, '17:00']]],
      ['e12', 'Guggenheim: visita a la colección', 'expos', B, 'Museo Guggenheim', 43.2687, -2.9340, sun, '11:00', 120, '18 €'],
      ['e13', 'Teatro familiar «El bosque de los inviernos»', 'infantil', V, 'Teatro Principal', 42.8460, -2.6725, sun, '12:00', 60, '8 €', [[sun, '12:00'], [sun, '19:00']]],
      ['e14', 'Mercado de artesanía', 'gastro', V, 'Plaza de los Fueros', 42.8457, -2.6707, sat, '16:00', 150, 'Gratis'],
      ['e15', 'Txistu y gaita en el Casco Viejo', 'fiestas', V, 'Calle Cuchillería', 42.8492, -2.6716, sat, '18:00', 45, 'Gratis'],
      ['e16', 'Paseo en barco por la ría', 'naturaleza', B, 'Muelle de Ripa', 43.2600, -2.9260, sun, '16:30', 75, '14 €']
    ];
    return E.map(function (x) {
      return { id: x[0], title: x[1], cat: x[2], city: x[3], venue: x[4], lat: x[5], lon: x[6], day: x[7], time: x[8], dur: x[9], price: x[10],
        sessions: (x[11] || []).map(function (s) { return { day: s[0], time: s[1] }; }), url: 'https://planikaapp.com/' };
    });
  }
  var CATS = { gastro: '🍷', naturaleza: '🥾', expos: '🖼️', musica: '🎵', infantil: '🧒', deporte: '⚽', fiestas: '🎉', escena: '🎭', propia: '📌' };

  // Simulación completa: un «servidor», tres dispositivos y planes de partida ya sincronizados
  function createSim(opts) {
    opts = opts || {};
    var t = opts.start || Date.now(), clock = opts.clock || function () { t += 1000; return t; };
    var today = opts.today || C.isoDay(new Date());
    var sat = nextSaturday(today), sun = C.addDays(sat, 1), cat = catalog(sat);
    var cloud = new C.MockCloud({ clock: clock });
    var byId = {}; cat.forEach(function (e) { byId[e.id] = e; });
    var devices = {
      'alex-phone': new C.Device({ id: 'alex-phone', name: 'iPhone de Alex', icon: '📱', userId: 'alex', cloud: cloud }),
      'alex-new': new C.Device({ id: 'alex-new', name: 'Móvil nuevo de Alex', icon: '📲', userId: null, cloud: cloud }),
      'marta-phone': new C.Device({ id: 'marta-phone', name: 'Móvil de Marta', icon: '📱', userId: 'marta', cloud: cloud })
    };
    var sim = { C: C, cloud: cloud, devices: devices, users: USERS, catalog: cat, byId: byId, today: today, sat: sat, sun: sun, clock: clock };

    // Planes de partida (creados «hace días» desde el iPhone de Alex y por otras personas)
    function seedPlan(owner, o, members, items) {
      var p = C.newPlan({ name: o.name, emoji: o.emoji, kind: o.kind, owner: owner, at: clock() });
      Object.keys(members || {}).forEach(function (u) { p.members[u] = members[u]; });
      C.logEntry(p, owner, 'ha creado el plan', clock());
      (items || []).forEach(function (x) {
        var it = x.ev ? C.itemFromEvent(byId[x.ev], x.day || byId[x.ev].day, x.by || owner, x.status) : C.customItem(x, x.by || owner, x.status);
        if (x.votes) it.votes = x.votes;
        if (x.comment) { var cid = C.uid('c'); it.comments[cid] = { id: cid, by: x.comment[0], at: clock(), text: x.comment[1] }; }
        p.items[it.id] = it;
        if (x.by && x.by !== owner) C.logEntry(p, x.by, (x.status === 'proposed' ? 'ha propuesto «' : 'ha añadido «') + it.title + '»', clock());
      });
      if (o.archived) p.archived = true;
      cloud.create(owner, 'seed', p);
      return p;
    }
    var past = C.addDays(today, -24);
    sim.seed = {
      family: seedPlan('alex', { name: 'Navidad con los primos', emoji: '🎄', kind: 'familia' }, { ane: 'editor', carmen: 'viewer' }, [
        { ev: 'e8' }, { ev: 'e13' },
        { title: 'Comida en casa de la amama', day: sun, start: '14:00', end: '16:30', place: 'Casa de la amama', city: 'Vitoria-Gasteiz', lat: 42.8430, lon: -2.6800, flexible: false, by: 'ane' },
        { ev: 'e11' },
        { ev: 'e5', status: 'proposed', by: 'ane', votes: { ane: 1, alex: 1 }, comment: ['ane', '¡A los peques les encantó el año pasado!'] }
      ]),
      friends: seedPlan('iker', { name: 'Cumple de Iker en Bilbao', emoji: '🎂', kind: 'amigos' }, { alex: 'editor', lucia: 'participant' }, [
        { ev: 'e12', day: sun },
        { title: 'Pintxos por el Casco Viejo', day: sun, start: '14:00', end: '16:00', place: 'Plaza Nueva', city: 'Bilbao', lat: 43.2590, lon: -2.9235 },
        { ev: 'e16', status: 'proposed', by: 'lucia', votes: { lucia: 1, iker: 1 } }
      ]),
      past: seedPlan('alex', { name: 'Fin de semana en Donostia', emoji: '🌊', kind: 'pareja' }, { marta: 'editor' }, [
        { title: 'Paseo por la Concha', day: past, start: '11:00', end: '12:30', city: 'Donostia' },
        { title: 'Pintxos en la Parte Vieja', day: past, start: '13:30', end: '15:30', city: 'Donostia' },
        { title: 'Atardecer en el Peine del Viento', day: C.addDays(past, 1), start: '17:30', end: '18:30', city: 'Donostia' }
      ]),
      ideas: seedPlan('alex', { name: 'Ideas para enero', emoji: '💡', kind: 'personal', archived: true }, {}, [
        { title: 'Probar el nuevo rocódromo', day: C.addDays(today, 40), city: 'Vitoria-Gasteiz' }
      ])
    };
    devices['alex-phone'].sync();
    devices['marta-phone'].sync();
    return sim;
  }

  // ------------------------------------------------------------------ escenarios
  // Cada paso: { text, who (dispositivo que se ve), run(sim) }. check(sim) → [{ ok, label }]
  function planByName(dev, name) { return dev.plans().filter(function (p) { return p.name === name; })[0] || dev.plans({ deleted: true }).filter(function (p) { return p.name === name; })[0]; }
  function addEvent(dev, planId, evId, sim, day, status) {
    var e = sim.byId[evId];
    return dev.edit(planId, status === 'proposed' ? 'propose' : 'edit', function (d) { var it = C.itemFromEvent(e, day || e.day, dev.userId, status || 'ok'); d.items[it.id] = it; return it; },
      (status === 'proposed' ? 'ha propuesto «' : 'ha añadido «') + e.title + '»');
  }
  function addCustom(dev, planId, o, status) {
    return dev.edit(planId, status === 'proposed' ? 'propose' : 'edit', function (d) { var it = C.customItem(o, dev.userId, status || 'ok'); d.items[it.id] = it; return it; },
      (status === 'proposed' ? 'ha propuesto «' : 'ha añadido «') + o.title + '»');
  }
  function itemByTitle(doc, title) { return C.values(doc.items).filter(function (i) { return i.title.indexOf(title) === 0; })[0]; }

  var SCENARIOS = [
    { id: 1, title: 'Plan personal', goal: 'Crear un plan de fin de semana, añadir 4 eventos y una actividad propia, y reorganizar horarios.', devices: ['alex-phone'],
      steps: [
        { text: 'En el iPhone de Alex: «＋ Nuevo plan» → «Fin de semana en Vitoria» (personal).', who: 'alex-phone', run: function (s) { s.devices['alex-phone'].createPlan({ name: 'Fin de semana en Vitoria', emoji: '🏙️', kind: 'personal' }); } },
        { text: 'Desde Explorar, añade 4 eventos: mercado de Navidad, Artium, mercado de artesanía y concierto de la Banda.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Fin de semana en Vitoria'); ['e1', 'e3', 'e14', 'e4'].forEach(function (e) { addEvent(d, p.id, e, s); }); } },
        { text: 'Añade una actividad propia: «Comida en el Casco Viejo», 13:30–15:00.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Fin de semana en Vitoria'); addCustom(d, p.id, { title: 'Comida en el Casco Viejo', day: s.sat, start: '13:30', end: '15:00', place: 'Calle Cuchillería', city: 'Vitoria-Gasteiz', lat: 42.8492, lon: -2.6716 }); } },
        { text: 'Avisos: el Artium (12:30) empieza antes de que acabe el mercado y choca con la comida. Reorganiza: Artium al domingo (otra sesión) y comida a las 13:15.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Fin de semana en Vitoria'), it = itemByTitle(p, 'Comida en el Casco Viejo'), art = itemByTitle(p, 'Exposición «Luz y materia»');
          d.edit(p.id, 'edit', function (x) { x.items[art.id].day = s.sun; }, 'ha pasado «Exposición «Luz y materia»» al domingo');
          d.edit(p.id, 'edit', function (x) { x.items[it.id].start = '13:15'; x.items[it.id].end = '14:45'; }, 'ha cambiado la hora de «Comida en el Casco Viejo»'); } },
        { text: 'Sincroniza (se hace solo con conexión).', who: 'alex-phone', run: function (s) { s.devices['alex-phone'].sync(); } }
      ],
      check: function (s) {
        var d = s.devices['alex-phone'], p = planByName(d, 'Fin de semana en Vitoria');
        var issues = p ? [].concat.apply([], C.planDays(p).map(function (day) { return C.analyzeDay(C.confirmedItems(p).filter(function (i) { return i.day === day; })).issues.filter(function (i) { return i.type !== 'overload'; }); })) : [1];
        return [
          { ok: !!p && C.confirmedItems(p).filter(function (i) { return i.kind === 'event'; }).length === 4, label: '4 eventos de Planika en el plan' },
          { ok: !!p && C.confirmedItems(p).filter(function (i) { return i.kind === 'custom'; }).length === 1, label: '1 actividad propia' },
          { ok: issues.length === 0, label: 'Sin solapes ni desplazamientos imposibles tras reorganizar' },
          { ok: d.syncState() === 'synced' && !!p && !!s.cloud.plans[p.id], label: 'Guardado en la nube (simulada)' }
        ];
      } },
    { id: 2, title: 'Cambio de dispositivo', goal: 'Crear un plan en un móvil, entrar desde otro y ver lo mismo.', devices: ['alex-phone', 'alex-new'],
      steps: [
        { text: 'En el iPhone: crea «Escapada a Bilbao» con el Guggenheim y el barco por la ría.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = d.createPlan({ name: 'Escapada a Bilbao', emoji: '🚆', kind: 'pareja' }); addEvent(d, p.id, 'e12', s); addEvent(d, p.id, 'e16', s); d.sync(); } },
        { text: 'Alex estrena móvil: en el «Móvil nuevo» entra con su cuenta (enlace mágico al correo, simulado).', who: 'alex-new', run: function (s) { s.devices['alex-new'].signIn('alex'); } },
        { text: 'El móvil nuevo descarga los planes.', who: 'alex-new', run: function (s) { s.devices['alex-new'].sync(); } }
      ],
      check: function (s) {
        var a = s.devices['alex-phone'], b = s.devices['alex-new'], pa = planByName(a, 'Escapada a Bilbao'), pb = pa && b.get(pa.id);
        return [
          { ok: !!pb, label: 'El plan aparece en el móvil nuevo' },
          { ok: !!pb && C.eq(pa, pb), label: 'Misma información en los dos (comparación exacta)' },
          { ok: b.plans().length === a.plans().length, label: 'Están todos los planes (' + a.plans().length + ')' }
        ];
      } },
    { id: 3, title: 'Sin conexión', goal: 'Desconectar, añadir actividades y ver cómo se sincronizan al volver.', devices: ['alex-phone', 'alex-new'],
      steps: [
        { text: 'Quita la conexión del iPhone de Alex (interruptor del panel).', who: 'alex-phone', run: function (s) { s.devices['alex-phone'].setOnline(false); } },
        { text: 'Sin conexión, añade a «Navidad con los primos» el taller de pintxos y «Chocolate con churros» (propia).', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos'); addEvent(d, p.id, 'e9', s);
          addCustom(d, p.id, { title: 'Chocolate con churros', day: s.sun, start: '18:45', end: '19:30', place: 'Calle Dato', city: 'Vitoria-Gasteiz', lat: 42.8466, lon: -2.6720 }); d.sync(); } },
        { text: 'Mira el estado: «Sin conexión · cambios pendientes». Nada se pierde.', who: 'alex-phone', run: function () {} },
        { text: 'Vuelve la conexión: el iPhone sube los cambios.', who: 'alex-phone', run: function (s) { s.devices['alex-phone'].setOnline(true); s.devices['alex-phone'].sync(); } },
        { text: 'Los demás los ven al sincronizar (Ane, editora, en su móvil; aquí, el de Alex nuevo si ya entró).', who: 'alex-phone', run: function (s) { if (s.devices['alex-new'].userId) s.devices['alex-new'].sync(); } }
      ],
      check: function (s) {
        var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos'), cp = p && s.cloud.plans[p.id].doc;
        return [
          { ok: d.syncState() === 'synced', label: 'Estado final: sincronizado' },
          { ok: !!cp && !!itemByTitle(cp, 'Taller de pintxos') && !!itemByTitle(cp, 'Chocolate con churros'), label: 'Las 2 actividades hechas sin conexión están en la nube' },
          { ok: d.pendingCount() === 0, label: 'Sin cambios pendientes' }
        ];
      } },
    { id: 4, title: 'Colaboración en pareja', goal: 'Invitar a Marta, que propone actividades; Alex acepta o rechaza.', devices: ['alex-phone', 'marta-phone'],
      steps: [
        { text: 'Alex crea «Puente con Marta» (pareja) con el concierto de la Banda Municipal.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = d.createPlan({ name: 'Puente con Marta', emoji: '💞', kind: 'pareja' }); addEvent(d, p.id, 'e4', s); d.sync(); } },
        { text: 'Compartir → Invitar → rol «Participante» (puede proponer, votar y comentar).', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Puente con Marta'); s.lastInvite = s.cloud.createInvite('alex', p.id, 'participant').token; } },
        { text: 'Marta abre el enlace en su móvil y se une al plan.', who: 'marta-phone', run: function (s) { s.cloud.acceptInvite('marta', 'marta-phone', s.lastInvite); s.devices['marta-phone'].sync(); s.devices['alex-phone'].sync(); } },
        { text: 'Marta propone la jam de jazz y «Cena en Perretxico» (20:45), y comenta.', who: 'marta-phone', run: function (s) {
          var d = s.devices['marta-phone'], p = planByName(d, 'Puente con Marta');
          var j = addEvent(d, p.id, 'e10', s, null, 'proposed');
          addCustom(d, p.id, { title: 'Cena en Perretxico', day: s.sat, start: '20:45', end: '21:45', place: 'Calle San Antonio', city: 'Vitoria-Gasteiz', lat: 42.8465, lon: -2.6745 }, 'proposed');
          d.edit(p.id, 'comment', function (x) { var c = C.uid('c'); x.items[j.id].comments[c] = { id: c, by: 'marta', at: s.clock(), text: 'Dicen que el sábado toca un trío muy bueno 🎷' }; x.items[j.id].votes.marta = 1; });
          d.sync(); s.devices['alex-phone'].sync(); } },
        { text: 'Alex acepta la cena y rechaza el jazz (mejor otro día).', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Puente con Marta');
          var cena = itemByTitle(p, 'Cena en Perretxico'), jazz = itemByTitle(p, 'Jam de jazz');
          d.edit(p.id, 'decide', function (x) { x.items[cena.id].status = 'ok'; }, 'ha aceptado «Cena en Perretxico»');
          d.edit(p.id, 'decide', function (x) { x.items[jazz.id].status = 'rejected'; x.items[jazz.id].votes.alex = -1; }, 'ha descartado «Jam de jazz»');
          d.sync(); s.devices['marta-phone'].sync(); } }
      ],
      check: function (s) {
        var m = s.devices['marta-phone'], p = planByName(m, 'Puente con Marta');
        var forbidden = false;
        try { m.edit(p.id, 'edit', function () {}); } catch (e) { forbidden = e.code === 'FORBIDDEN'; }
        return [
          { ok: !!p && C.roleOf(p, 'marta') === 'participant', label: 'Marta está en el plan como participante' },
          { ok: !!p && itemByTitle(p, 'Cena en Perretxico').status === 'ok' && itemByTitle(p, 'Cena en Perretxico').by === 'marta', label: 'La cena (propuesta de Marta) está aceptada y firmada por ella' },
          { ok: !!p && itemByTitle(p, 'Jam de jazz').status === 'rejected', label: 'El jazz está descartado (sigue visible en «Descartadas»)' },
          { ok: forbidden, label: 'Marta no puede editar directamente (su rol solo propone)' }
        ];
      } },
    { id: 5, title: 'Conflicto de edición', goal: 'Cambiar lo mismo a la vez en dos dispositivos y resolverlo sin perder nada.', devices: ['alex-phone', 'alex-new'],
      steps: [
        { text: 'Prepara: Alex entra también en el móvil nuevo y los dos tienen «Navidad con los primos».', who: 'alex-new', run: function (s) { var n = s.devices['alex-new']; if (!n.userId) n.signIn('alex'); n.sync(); s.devices['alex-phone'].sync(); } },
        { text: 'Los dos se quedan sin conexión (p. ej., en el tren).', who: 'alex-phone', run: function (s) { s.devices['alex-phone'].setOnline(false); s.devices['alex-new'].setOnline(false); } },
        { text: 'iPhone: la comida en casa de la amama pasa a las 14:30 y añade «Llevar el turrón» como nota.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos'), it = itemByTitle(p, 'Comida en casa de la amama');
          d.edit(p.id, 'edit', function (x) { x.items[it.id].start = '14:30'; x.items[it.id].end = '17:00'; x.items[it.id].note = 'Llevar el turrón'; }, 'ha cambiado la hora de la comida'); } },
        { text: 'Móvil nuevo: la misma comida pasa a las 13:30 y se añade el taller de pintxos.', who: 'alex-new', run: function (s) {
          var d = s.devices['alex-new'], p = planByName(d, 'Navidad con los primos'), it = itemByTitle(p, 'Comida en casa de la amama');
          d.edit(p.id, 'edit', function (x) { x.items[it.id].start = '13:30'; x.items[it.id].end = '16:00'; }, 'ha cambiado la hora de la comida');
          addEvent(d, p.id, 'e9', s); } },
        { text: 'Vuelve la conexión: el iPhone sincroniza primero; el móvil nuevo detecta el conflicto.', who: 'alex-new', run: function (s) {
          s.devices['alex-phone'].setOnline(true); s.devices['alex-phone'].sync(); s.devices['alex-new'].setOnline(true); s.devices['alex-new'].sync(); } },
        { text: 'Resuelve: elige qué hora vale. La nota y el taller se han fusionado solos.', who: 'alex-new', run: function (s) {
          var d = s.devices['alex-new'], p = planByName(d, 'Navidad con los primos'), e = d.entry(p.id);
          e.conflicts.slice().forEach(function (c) { d.resolve(p.id, c.id, 'theirs'); }); d.sync(); s.devices['alex-phone'].sync(); } }
      ],
      check: function (s) {
        var a = s.devices['alex-phone'], b = s.devices['alex-new'], pa = planByName(a, 'Navidad con los primos'), pb = pa && b.get(pa.id);
        var com = pa && itemByTitle(pa, 'Comida en casa de la amama');
        var hist = pa ? s.cloud.history('alex', pa.id) : [];
        var lost = pa ? !s.cloud.plans[pa.id].history.some(function (h) { var it = itemByTitle(h.doc, 'Comida en casa de la amama'); return it && it.start === '14:30'; }) : true;
        return [
          { ok: !!com && com.note === 'Llevar el turrón' && !!itemByTitle(pa, 'Taller de pintxos'), label: 'Lo que no chocaba se fusionó solo (nota + taller)' },
          { ok: !!pb && C.eq(pa, pb), label: 'Los dos dispositivos acaban iguales' },
          { ok: !lost && hist.length > 1, label: 'La versión descartada sigue en el historial (no hay pérdida silenciosa)' },
          { ok: b.conflictCount() === 0, label: 'Conflicto resuelto' }
        ];
      } },
    { id: 6, title: 'Planificación inteligente', goal: 'Añadir actividades incompatibles y aplicar las propuestas del planificador.', devices: ['alex-phone'],
      steps: [
        { text: 'Crea «Sábado a tope» con: mercado de Navidad (11:00), catedral (12:00), comida propia (12:30), artesanía (16:00) y la Sinfónica en Bilbao (19:30).', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = d.createPlan({ name: 'Sábado a tope', emoji: '⚡', kind: 'amigos' });
          ['e1', 'e2', 'e14', 'e6'].forEach(function (e) { addEvent(d, p.id, e, s); });
          addCustom(d, p.id, { title: 'Comer algo rápido', day: s.sat, start: '12:30', end: '13:30', place: 'Plaza de España', city: 'Vitoria-Gasteiz', lat: 42.8468, lon: -2.6710 }); } },
        { text: 'El planificador marca solapes y que no da tiempo a llegar a Bilbao.', who: 'alex-phone', run: function () {} },
        { text: 'Aplica todas las propuestas de mejora.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Sábado a tope');
          for (var k = 0; k < 6; k++) {
            var sug = C.suggest(d.get(p.id), s.catalog).filter(function (x) { return x.changes.length; })[0];
            if (!sug) break;
            d.edit(p.id, 'edit', function (x) { C.applySuggestion(x, sug, s.catalog, 'alex'); }, 'ha aplicado una propuesta: ' + sug.title);
          }
          d.sync(); } }
      ],
      check: function (s) {
        var p = planByName(s.devices['alex-phone'], 'Sábado a tope'), bad = 0;
        if (p) C.planDays(p).forEach(function (day) { bad += C.analyzeDay(C.confirmedItems(p).filter(function (i) { return i.day === day; })).issues.filter(function (i) { return i.type !== 'overload'; }).length; });
        return [
          { ok: !!p, label: 'Plan creado' },
          { ok: !!p && bad === 0, label: 'Itinerario sin solapes ni desplazamientos imposibles' },
          { ok: !!p && C.confirmedItems(p).length === 5, label: 'Se conservan 5 actividades (se mueven o sustituyen, no se borran)' }
        ];
      } },
    { id: 7, title: 'Recuperación', goal: 'Borrar un plan por error y recuperarlo desde una versión anterior.', devices: ['alex-phone'],
      steps: [
        { text: 'Por error, Alex quita 3 actividades de «Navidad con los primos»…', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos');
          d.edit(p.id, 'edit', function (x) { C.confirmedItems(x).slice(0, 3).forEach(function (i) { delete x.items[i.id]; }); }, 'ha quitado 3 actividades'); d.sync(); } },
        { text: '…y después elimina el plan. Va a la Papelera (30 días).', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos');
          d.edit(p.id, 'delete', function (x) { x.deletedAt = s.clock(); }, 'ha eliminado el plan'); d.sync(); } },
        { text: 'Cuenta → Papelera → «Navidad con los primos» → Versiones → restaura la de antes de quitar nada.', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos'), h = s.cloud.history('alex', p.id);
          var good = h.filter(function (x) { return !x.deleted; }).sort(function (a, b) { return b.items - a.items || b.rev - a.rev; })[0];
          s.restoredFrom = good.rev; d.restore(p.id, good.rev); } }
      ],
      check: function (s) {
        var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos'), orig = s.seed.family;
        return [
          { ok: !!p && !p.deletedAt, label: 'El plan vuelve a «Mis planes»' },
          { ok: !!p && Object.keys(p.items).length >= Object.keys(orig.items).length, label: 'Recupera todas sus actividades (' + (p ? Object.keys(p.items).length : 0) + ')' },
          { ok: !!p && s.cloud.history('alex', p.id).some(function (h) { return h.deleted; }), label: 'El borrado también queda en el historial' }
        ];
      } },
    { id: 8, title: 'Compartir (vista pública)', goal: 'Generar un enlace de solo lectura y ver cómo lo ve alguien sin cuenta.', devices: ['alex-phone'],
      steps: [
        { text: 'En «Navidad con los primos»: Compartir → «Enlace público de solo lectura».', who: 'alex-phone', run: function (s) {
          var d = s.devices['alex-phone'], p = planByName(d, 'Navidad con los primos'); s.publicToken = s.cloud.setPublic('alex', p.id, true).token; d.sync(); } },
        { text: 'Abre el enlace como lo vería otra persona (sin cuenta).', who: 'alex-phone', run: function (s) { s.showPublic = s.publicToken; } }
      ],
      check: function (s) {
        var v = s.publicToken && s.cloud.publicView(s.publicToken);
        return [
          { ok: !!v, label: 'La vista pública existe' },
          { ok: !!v && Object.keys(v.doc.members).length === 0, label: 'No muestra quién participa' },
          { ok: !!v && !C.values(v.doc.items).some(function (i) { return i.status !== 'ok' || Object.keys(i.comments).length || i.note; }), label: 'Sin propuestas, comentarios ni notas privadas' }
        ];
      } }
  ];

  function runScenario(sim, sc) { sc.steps.forEach(function (st) { st.run(sim); }); return sc.check(sim); }

  return { USERS: USERS, CATS: CATS, catalog: catalog, nextSaturday: nextSaturday, createSim: createSim, SCENARIOS: SCENARIOS, runScenario: runScenario,
    helpers: { planByName: planByName, addEvent: addEvent, addCustom: addCustom, itemByTitle: itemByTitle } };
});
