/* Planika · panel de administración (planikaapp.com/panel.html).
 *
 * Privado:
 * - Todo lo comprueba el servidor: las funciones admin_* de supabase/panel.sql y la función panel-visitas solo
 *   responden a las cuentas de la tabla admins con el correo confirmado. Sin eso, esta página no recibe ni un dato.
 * - El formulario no crea cuentas ni dice si un correo tiene acceso: solo llega código a cuentas que ya existen y la
 *   respuesta es siempre la misma. Una cuenta sin permiso se cierra al momento.
 * - La sesión es propia de esta página (no toca «Mis planes») y caduca a los 7 días: después, código otra vez.
 * - Envíos de «Publica tu evento»: aprobar (se publica en la web en la hora siguiente; los 20 primeros y los que
 *   eligen destacado salen DESTACADOS), descartar, quitar de la web o devolver a pendiente.
 * - Contactos de la campaña de captación (función admin_outreach, supabase/contactos.sql): a quién hemos escrito,
 *   cuántos correos, quién ha respondido, quién no y quién ha acabado publicando.
 * - Quién publica (por correo), las cuentas registradas (las anónimas, solo en cifras) y las visitas de Google Analytics
 *   (función panel-visitas de Supabase, si está configurada).
 */
(function () {
  'use strict';
  var API = window.PLANIKA_SUPABASE_URL || 'https://rqjrrdtdscvcimwzrwxj.supabase.co';
  var KEY = window.PLANIKA_SUPABASE_KEY || 'sb_publishable_1gASlwY1wubC872dD5SJMw_4txaahRF';  // clave pública (RLS)
  var LS = 'planika_panel_auth', LS_MAIL = 'planika_panel_mail', MAX_AGE = 7 * 864e5;
  var SELF = location.origin + location.pathname;
  var $ = function (id) { return document.getElementById(id); };
  var auth = load(LS), data = null, tab = 'envios', filter = 'pending', asking = null, visits = null;
  var publications = null;
  var outreach = null, cfilter = 'todos', ckind = 'todos';
  var PLANES = { local_basico: 'Básico (9,95 €/mes)', local_plus: 'Plus (14,95 €/mes)', local_premium: 'Premium (50 €/mes)',
    destacado: 'Destacado (5 €, antiguo)', destacado_instagram: 'Destacado + Instagram (10 €, antiguo)',
    local_bienvenida: 'Bienvenida (15 días gratis, antiguo)', gratis: 'Publicar gratis (antiguo)', bono: 'Bono de 5 destacados (antiguo)' };
  var CATS = { musica: '🎵 Música', escena: '🎭 Teatro y escena', expos: '🖼️ Exposiciones', cine: '🎬 Cine', deporte: '⚽ Deporte',
    gastro: '🍷 Gastronomía y mercados', infantil: '🧸 Infantil', navidad: '🎄 Navidad', fiestas: '🎉 Fiestas', naturaleza: '🌿 Naturaleza',
    charlas: '📚 Charlas y talleres', ocio: '🔐 Escape rooms y ocio', parques: '🛝 Parques infantiles', aventura: '🧗 Aventura',
    bienestar: '🧖 Bienestar', experiencias: '🍇 Bodegas y experiencias', escapadas: '🏕️ Escapadas y glamping', otros: '✨ Otros' };

  function load(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function save(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function url(u) { return /^https?:\/\//i.test(u || '') ? esc(u) : ''; }  // solo enlaces web: nada de javascript: ni similares
  function toast(t) { var el = $('pnToast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 3500); }
  function msg(t, ok) { $('pnMsg').innerHTML = t ? '<div class="pn-msg ' + (ok ? 'ok' : 'err') + '" role="alert">' + esc(t) + '</div>' : ''; }
  var fmtDT = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
  var fmtD = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  function when(ts) { return ts ? fmtDT.format(new Date(ts)) : '—'; }
  function day(iso) { return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? fmtD.format(new Date(iso + 'T00:00:00Z')) : ''; }

  // ---------------------------------------------------------------- Supabase (Auth y funciones)
  function http(method, path, body, token) {
    var h = { apikey: KEY, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(API + path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) { var e = new Error((j && (j.msg || j.message || j.error_description || j.error)) || 'HTTP ' + r.status); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function adopt(s) {
    var u = s.user || {};
    auth = { at: s.access_token, rt: s.refresh_token, exp: Date.now() + (s.expires_in || 3600) * 1000, email: u.email || (auth && auth.email) || '',
      since: (auth && auth.since) || Date.now() };
    save(LS, auth);
  }
  function expired() { return !auth || !auth.since || Date.now() - auth.since > MAX_AGE; }
  function forget() {
    var t = auth && auth.at;
    auth = null; save(LS, null); data = null; visits = null; outreach = null;
    if (t) http('POST', '/auth/v1/logout', {}, t).catch(function () { /* da igual */ });
  }
  function token() {
    if (auth && expired()) forget();
    if (!auth) return Promise.resolve(null);
    if (auth.exp - 60000 > Date.now()) return Promise.resolve(auth.at);
    return http('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: auth.rt }).then(function (s) { adopt(s); return auth.at; }, function (e) {
      if (e.status >= 400 && e.status < 500) { auth = null; save(LS, null); return null; }
      throw e;
    });
  }
  function rpc(fn, args) {
    return token().then(function (t) { if (!t) { var e = new Error('sin sesión'); e.status = 401; throw e; } return http('POST', '/rest/v1/rpc/' + fn, args || {}, t); });
  }

  // ---------------------------------------------------------------- entrar y salir
  function showLogin() {
    $('pnTitle').textContent = '🔒 Planika';
    $('pnLogin').hidden = false; $('pnDenied').hidden = true; $('pnTabs').hidden = true; $('pnView').innerHTML = '';
    $('pnOut').hidden = true; $('pnRefresh').hidden = true; $('pnWho').textContent = '';
    var m = load(LS_MAIL);
    var waiting = m && Date.now() - m.at < 3600e3;
    $('pnAsk').hidden = !!waiting; $('pnVerify').hidden = !waiting;
    if (waiting) { $('pnLoginMsg').innerHTML = '<p class="pn-meta">Si <b>' + esc(m.email) + '</b> tiene acceso, te llega un código. Mira también en Spam.</p>'; $('pnCode').focus(); }
  }
  $('pnAsk').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = $('pnEmail').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('pnLoginMsg').innerHTML = '<div class="pn-msg err">Ese correo no es válido.</div>'; return; }
    // create_user: false → nunca crea una cuenta. Pase lo que pase se responde igual, para no desvelar qué correos
    // existen; solo se avisa si hay demasiados intentos.
    var go = function () { save(LS_MAIL, { email: email, at: Date.now() }); showLogin(); };
    http('POST', '/auth/v1/otp?redirect_to=' + encodeURIComponent(SELF), { email: email, create_user: false }).then(go, function (e) {
      if (e.status === 429) { $('pnLoginMsg').innerHTML = '<div class="pn-msg err">Demasiados intentos. Espera unos minutos.</div>'; return; }
      go();
    });
  });
  $('pnVerify').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var m = load(LS_MAIL), code = $('pnCode').value.replace(/\D/g, '');
    if (!m || code.length < 6) return;
    http('POST', '/auth/v1/verify', { type: 'email', email: m.email, token: code }).then(function (s) {
      save(LS_MAIL, null); adopt(s); $('pnCode').value = ''; $('pnLoginMsg').innerHTML = ''; start();
    }, function () { $('pnLoginMsg').innerHTML = '<div class="pn-msg err">Código incorrecto o caducado.</div>'; });
  });
  $('pnOther').addEventListener('click', function () { save(LS_MAIL, null); $('pnLoginMsg').innerHTML = ''; showLogin(); });
  $('pnOut').addEventListener('click', function () { forget(); showLogin(); });
  $('pnRetry').addEventListener('click', function () { $('pnDenied').hidden = true; showLogin(); });
  $('pnRefresh').addEventListener('click', function () { visits = null; outreach = null; refresh(); });
  // Vuelta desde el enlace del correo (#access_token=…): se entra igual que con el código
  function fromLink() {
    if (!/access_token=/.test(location.hash)) return Promise.resolve();
    var q = new URLSearchParams(location.hash.slice(1));
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* */ }
    var at = q.get('access_token');
    return http('GET', '/auth/v1/user', undefined, at).then(function (u) {
      save(LS_MAIL, null);
      adopt({ access_token: at, refresh_token: q.get('refresh_token'), expires_in: +q.get('expires_in') || 3600, user: u });
    }, function () { /* enlace caducado: se pide el código */ });
  }

  function start() {
    if (auth && expired()) forget();
    if (!auth) { showLogin(); return; }
    $('pnLogin').hidden = true;
    rpc('is_admin').then(function (ok) {
      if (ok !== true) {  // cuenta sin permiso: se cierra la sesión al momento y no se pinta nada
        forget(); $('pnLogin').hidden = true; $('pnDenied').hidden = false; $('pnTabs').hidden = true; $('pnView').innerHTML = ''; return;
      }
      $('pnTitle').textContent = '⚙️ Panel de Planika'; $('pnWho').textContent = auth.email; $('pnOut').hidden = false;
      $('pnDenied').hidden = true; $('pnTabs').hidden = false; $('pnRefresh').hidden = false;
      refresh();
    }, function (e) {
      if (e.status === 401) { auth = null; save(LS, null); showLogin(); return; }
      msg('No se ha podido comprobar el acceso: ' + e.message);
    });
  }
  function loadPublications(submissions) {
    return fetch('data/publicaciones.json', { cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('Índice no disponible');
      return response.json();
    }).then(function (index) {
      if (!index.paths || !Number.isInteger(index.days) || index.days < 1) throw new Error('Índice no válido');
      var bySubmission = {};
      var approved = submissions.filter(function (s) { return s.status === 'approved' && s.id; });
      return Promise.all(approved.map(function (s) {
        var key = new TextEncoder().encode('Organizadores|org-' + s.id.slice(0, 8));
        return window.crypto.subtle.digest('SHA-1', key).then(function (digest) {
          var id = Array.from(new Uint8Array(digest).slice(0, 7), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
          var path = index.paths[id];
          if (typeof path === 'string' && /^e\/[a-z0-9-]+\.html$/.test(path)) bySubmission[s.id] = path;
        });
      })).then(function () { return { days: index.days, paths: bySubmission }; });
    }).catch(function () { return null; });
  }

  function refresh() {
    return rpc('admin_overview').then(function (d) {
      return loadPublications(d.submissions).then(function (index) {
        if (!auth) return;
        data = d; publications = index; msg(''); render();
      });
    }, function (e) {
      if (e.status === 401) { auth = null; save(LS, null); showLogin(); return; }
      msg('No se han podido cargar los datos: ' + e.message);
    });
  }

  // ---------------------------------------------------------------- pestañas
  $('pnTabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-tab]'); if (!b) return;
    tab = b.dataset.tab; asking = null; render();
  });
  function render() {
    if (!data) return;
    $('pnTabs').querySelectorAll('[data-tab]').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    var pend = data.submissions.filter(function (s) { return s.status === 'pending'; }).length;
    $('pnPend').hidden = !pend; $('pnPend').textContent = pend;
    if (tab === 'reports') return organizerReports();
    if (tab === 'metrics') return loadMetrics();
    document.body.classList.toggle('pn-wide', tab === 'contactos');
    var html = tab === 'envios' ? renderEnvios() : tab === 'contactos' ? renderContactos() : tab === 'orgs' ? renderOrgs() : tab === 'cuentas' ? renderCuentas() : renderVisitas();
    $('pnView').innerHTML = html;
  }

  // Métricas agregadas. Solo se piden al abrir la pestaña.
  var metricDays = 28, metricRequest = 0;
  $('pnTabs').insertAdjacentHTML('beforeend','<button type="button" data-tab="metrics">Rendimiento</button>');
  // Informe privado. No copiar el panel ni datos de contacto a la ventana de impresión.
  var reportDays = 7;
  $('pnTabs').insertAdjacentHTML('beforeend','<button type="button" data-tab="reports">Informes</button>');
  function organizerReports() {
    var view = $('pnView'), groups = new Map(), request = ++metricRequest;
    data.submissions.forEach(function (s) {
      if (s.status !== 'approved') return;
      var name = (s.data.organizer || '').trim(), mail = (s.email || '').trim().toLowerCase();
      var key = JSON.stringify([mail || s.id, name.toLowerCase()]);
      if (!groups.has(key)) groups.set(key, { name:name, mail:mail, items:[] });
      groups.get(key).items.push(s);
    });
    var list = Array.from(groups.values()).sort(function(a,b){return a.name.localeCompare(b.name,'es');});
    function options(xs) {
      return xs.map(function(x,i){return '<option value="'+i+'">'+esc(x)+'</option>';}).join('');
    }
    view.innerHTML = '<div class="pn-box"><h2>Informes por organizador</h2>' +
      '<p>Agrupación por correo y nombre declarado. Revisa las fichas antes de exportar. El correo solo se muestra aquí.</p>' +
      '<label>Organizador <select style="max-width:100%" id="orgPick"><option value="">Selecciona un contacto</option>'+
      options(list.map(function(g){return (g.name || g.items[0].data.title)+' · '+g.mail+' ('+g.items.length+')';}))+'</select></label>'+
      '<p><label>Ficha <select style="max-width:100%" id="orgItem"></select></label> <label>Periodo <select id="orgDays">'+
      [7,28,90].map(function(n){return '<option '+(reportDays===n?'selected ':'')+'value="'+n+'">'+n+' días</option>';}).join('')+'</select></label></p>'+
      '<details><summary>Instagram Insights · datos opcionales del periodo</summary><p>Introduce solo datos de la selección actual. Se borran al cambiar de selección o salir.</p>'+
      '<label>Reproducciones <input id="orgPlays" type="number" min="0"></label> <label>Interacciones <input id="orgInt" type="number" min="0"></label></details>'+
      '<div id="orgPaper" style="overflow:auto">Cargando…</div><button hidden class="btn" id="orgPrint">Imprimir / Guardar PDF</button></div>';
    var pick=$('orgPick'), item=$('orgItem'), period=$('orgDays'), paper=$('orgPaper'), print=$('orgPrint');
    var plays=$('orgPlays'), interactions=$('orgInt'), report, markup='';
    function reset(){ plays.value=interactions.value=''; print.hidden=true; markup=''; paper.textContent=''; }
    pick.onchange=function(){
      item.innerHTML=pick.value===''?'':'<option value="">Todas las fichas</option>'+options(list[+pick.value].items.map(function(s){return s.data.title;}));
      reset(); draw();
    };
    item.onchange=function(){reset();draw();};
    period.onchange=function(){reportDays=+period.value;reset();fetchReport();};
    plays.oninput=interactions.oninput=draw;
    var labels={visible:'Impresiones',detail:'Visitas a ficha',info:'Clics en información',ticket:'Clics en entradas o reservas',favorite:'Acciones de favorito',share:'Compartir',calendar:'Calendario'};
    function draw(){
      if (!report || !paper.isConnected) return;
      if (pick.value===''){paper.textContent=list.length?'Elige un organizador.':'Sin fichas aprobadas.';return;}
      var g=list[+pick.value], chosen=item.value===''?g.items:[g.items[+item.value]];
      var canCompare=report.first_day && report.first_day<=report.previous_start;
      var from=report.first_day>report.start_day?report.first_day:report.start_day;
      function sum(xs,key,field){
        return xs.reduce(function(n,s){var r=report.index.get(s.id+'|'+key);return n+Number(r && r[field] || 0);},0);
      }
      function now(xs,key){ return sum(xs,key,'current_n'); }
      var fields=Object.keys(labels);
      function available(xs,field){return fields.some(function(k){return sum(xs,k,field)>0;});}
      var current=available(chosen,'current_n'), previous=canCompare && available(chosen,'previous_n');
      function manual(el){return el.value!=='' && el.validity.valid && Number.isSafeInteger(+el.value)?Number(el.value):'Sin dato';}
      markup='<article lang="es" style="color:#1a1033;background:white;padding:18px;font:15px/1.5 system-ui">'+
        '<b style="background:#ffd23f;padding:4px 10px;border:2px solid;border-radius:10px">Planika</b>'+
        '<h2 style="overflow-wrap:anywhere">'+esc(g.name || 'Informe de actividad')+'</h2>'+
        '<p>'+esc(day(from))+' – '+esc(day(report.end_day))+' · Madrid · Hoy parcial</p>'+
        (from!==report.start_day?'<p>Historial parcial desde el primer registro disponible.</p>':'')+
        '<h3>'+(current?(now(chosen,'info')+now(chosen,'ticket'))+' clics externos':'Sin actividad registrada en el periodo')+'</h3>'+
        '<table style="width:100%;text-align:right"><thead><tr><th style="text-align:left">Actividad</th><th>Actual</th><th>Anterior</th><th>Cambio</th></tr></thead><tbody>'+
        fields.map(function(k){var n=now(chosen,k), old=sum(chosen,k,'previous_n');
          return '<tr><td style="text-align:left">'+labels[k]+'</td><td>'+(current?n:'—')+'</td><td>'+(previous?old:'—')+'</td><td>'+(current && previous?(n>old?'+':'')+(n-old):'—')+'</td></tr>';
        }).join('')+'</tbody></table><p>'+(canCompare?'Periodo anterior del '+esc(day(report.previous_start))+' al '+esc(day(report.previous_end))+'.':'Historial insuficiente para comparar periodos completos.')+'</p>'+
        '<h3>Fichas aprobadas</h3>'+chosen.map(function(s){
          return '<p style="break-inside:avoid;overflow-wrap:anywhere"><strong>'+esc(s.data.title)+'</strong><br>'+
            (available([s],'current_n')?fields.map(function(k){return labels[k]+' '+now([s],k);}).join(' · '):'Sin actividad registrada')+'</p>';
        }).join('')+'<h3>Instagram · reel</h3><p>'+(plays.value || interactions.value?'Datos manuales de Insights · Reproducciones '+manual(plays)+' · Interacciones '+manual(interactions):'Sin datos de Instagram Insights.')+'</p>'+
        '<small>Solo actividad con consentimiento. Una acción por tipo, ficha y carga de página. Impresión al ver al menos la mitad durante un segundo. Las visitas incluyen accesos directos. Los clics no acreditan ventas ni reservas. El guion indica falta de datos. Cada ficha puede haber estado publicada solo parte del periodo.</small></article>';
      paper.innerHTML=markup; print.hidden=false; print.disabled=!plays.validity.valid || !interactions.validity.valid;
    }
    print.onclick=function(){
      if (!markup || !data || tab!=='reports') return;
      var win=window.open('','_blank');
      if(!win){toast('Permite ventanas emergentes para imprimir.');return;}
      win.opener=null;
      win.document.title='Planika · Informe de actividad';
      win.document.body.innerHTML=markup;
      win.focus();win.print();
    };
    function fetchReport(){
      var ticket=++request;
      report=null; paper.textContent='Cargando…';
      rpc('admin_organizer_report',{p_days:reportDays}).then(function(r){
        if(ticket!==request || !paper.isConnected || !data) return;
        r.index=new Map(r.rows.map(function(x){return [x.id+'|'+x.action,x];}));
        report=r;draw();
      }).catch(function(){if(ticket===request && paper.isConnected) paper.textContent='No se pudo cargar el informe. Pulsa Actualizar.';});
    }
    fetchReport();
  }

  function featuredMetrics(rows, query) {
    if (!publications) return '<p>No se pudo verificar qué destacados están publicados.</p>';
    if (rows.length && !Object.prototype.hasOwnProperty.call(rows[0], 'feat_visible')) {
      return '<p>La medición del carrusel aún no está disponible.</p>';
    }
    var byId = new Map(rows.map(function (r) { return [r.event_id, r]; }));
    var active = [];
    data.submissions.forEach(function (s) {
      if (!s.featured || s.status !== 'approved') return;
      var path = publications.paths[s.id];
      var match = path && path.match(/([a-f0-9]{14})\.html$/);
      if (!match) return;
      var row = byId.get(match[1]) || {};
      active.push({ path:path, title:s.data.title, views:Number(row.feat_visible || 0),
        opens:Number(row.feat_open || 0), tickets:Number(row.feat_ticket || 0), info:Number(row.feat_info || 0) });
    });
    if (!active.length) return '<p>Sin destacados publicados en el índice actual.</p>';
    active.sort(function (a,b) { return a.views - b.views; });
    var mean = active.reduce(function (a,x) {return a+x.views;},0) / active.length;
    var filtered = active.filter(function (x) {
      return (x.path+' '+x.title).toLowerCase().replace(/\s+/g,'-').includes(query);
    });
    var low = filtered.filter(function(x) { return !x.views || x.views < mean / 2; });
    var totals = filtered.reduce(function (t,x) {
      t.views += x.views; t.opens += x.opens; t.external += x.tickets+x.info; return t;
    }, {views:0, opens:0, external:0});
    return '<h3>Destacados publicados · Carrusel y vista ampliada</h3>' +
      '<p>'+filtered.length+' eventos · '+totals.views+' impresiones · '+totals.opens+' clics en ficha · '+
      totals.external+' clics externos · <strong>'+low.length+' para revisar</strong></p>' +
      '<p>Se señalan los eventos sin impresiones registradas o con menos de la mitad de la media del periodo ('+
      mean.toFixed(1)+' impresiones por destacado). Comprueba la fecha de publicación antes de actuar. Solo se mide desde la activación y con consentimiento.</p>' +
      '<table><thead><tr><th>Evento</th><th>Impresiones</th><th>Clics en ficha</th><th>Entradas</th><th>Info</th><th>Visibilidad</th></tr></thead><tbody>'+
      filtered.map(function (x) {
        return '<tr><td><a target="_blank" rel="noopener" href="/'+esc(x.path)+'">'+esc(x.title)+'</a></td><td>'+
          x.views+'</td><td>'+x.opens+'</td><td>'+x.tickets+'</td><td>'+x.info+'</td><td>'+
          (!x.views ? '<strong>Sin impresiones registradas</strong>' : x.views < mean/2 ? '<strong>Baja</strong>' : 'En rango')+'</td></tr>';
      }).join('')+'</tbody></table>';
  }

  function loadMetrics() {
    var request = ++metricRequest;
    var view = $('pnView');
    view.innerHTML = '<div class="pn-box"><h2>Rendimiento por evento</h2>' +
      '<label>Últimos <select id="metricDays">' + [7,28,90].map(function (n) {
        return '<option value="'+n+'"'+(metricDays === n ? ' selected' : '')+'>'+n+' días</option>';
      }).join('') + '</select></label> <input type="search" id="metricFilter" placeholder="Buscar título o ID" aria-label="Buscar título o ID">' +
      '<p>Solo con consentimiento. Una acción de cada tipo por evento y carga de página. Impresión si se ve al menos el 50 % durante un segundo. Las fichas incluyen accesos directos. Los botones miden clics, no ventas ni acciones completadas.</p>' +
      '<details open><summary>Visibilidad de destacados</summary><div id="featureResult" style="overflow:auto">Cargando…</div></details><h3>Todos los canales</h3>' +
      '<div id="metricResult" style="overflow:auto">Cargando…</div></div>';
    var result = $('metricResult'), search = $('metricFilter');
    $('metricDays').onchange = function () { metricDays = Number(this.value); loadMetrics(); };
    rpc('admin_planika_metrics',{p_days:metricDays}).then(function (rows) {
      if (request !== metricRequest || !result.isConnected || !data) return;
      var fields = ['visible','detail','ticket','info','favorite','share','calendar'];
      function draw() {
        var query = search.value.toLowerCase().trim().replace(/\s+/g,'-');
        $('featureResult').innerHTML = featuredMetrics(rows, query);
        var matches = rows.filter(function (r) { return r.slug.indexOf(query) !== -1; });
        var totals = {};
        fields.forEach(function (k) { totals[k] = matches.reduce(function (s,r) {return s+Number(r[k]||0);},0); });
        function cells(r) { return fields.map(function (k) {return '<td style="text-align:right;padding:8px">'+Number(r[k]||0)+'</td>';}).join(''); }
        result.innerHTML = matches.length ? '<p>'+matches.length+' eventos · '+(totals.ticket+totals.info)+' clics externos · Primeros 200 por clics</p>' +
          '<table><thead><tr><th>Evento</th><th>Impresiones</th><th>Fichas</th><th>Entradas</th><th>Info</th><th>Favorito</th><th>Compartir</th><th>Calendario</th></tr></thead><tbody><tr><th>Total</th>'+cells(totals)+'</tr>' +
          matches.slice(0,200).map(function (r) {
            return '<tr><td style="min-width:200px"><a target="_blank" rel="noopener" href="/e/'+esc(r.slug)+'.html">'+esc(r.slug.slice(0,-15).replace(/-/g,' ')||r.event_id)+'</a><br><small>'+esc(r.event_id)+'</small></td>'+cells(r)+'</tr>';
          }).join('')+'</tbody></table>' : 'Sin datos para esta selección.';
      }
      search.oninput = draw;
      draw();
    }).catch(function () {
      if (request !== metricRequest || !result.isConnected) return;
      $('featureResult').textContent = 'Sin conexión con las métricas.';
      result.textContent = 'No se pudieron cargar las métricas. Pulsa Actualizar para reintentar.'; });
  }

  // ---- Envíos
  function publicationState(s) {
    if (s.status === 'pending') return { label: 'En revisión' };
    if (s.status === 'discarded') return { label: 'Descartado' };
    var path = publications && publications.paths[s.id];
    if (path) return { label: 'Ya visible', path: path };
    var d = s.data || {}, dates = window.PlanikaPublication;
    var start = dates && d.kind !== 'lugar' && dates.firstDate(d.start, publications ? publications.days : 180);
    if (start && start > dates.today()) return { label: 'Aprobado y programado', note: 'Puede aparecer a partir del ' + day(start) + '.' };
    if (start && (d.end || d.start) < dates.today()) return { label: 'Aprobado · fecha pasada' };
    return publications ? { label: 'Aprobado · pendiente de publicación' } :
      { label: 'Aprobado', note: 'No se ha podido comprobar si la ficha está visible.' };
  }

  function willFeature(s) { return data.launch_left > 0 || s.plan !== 'gratis'; }
  function card(s) {
    var d = s.data || {}, lugar = d.kind === 'lugar';
    var publication = publicationState(s);
    var whenTxt = lugar ? '🏠 Local abierto todo el año' + (d.horario ? ' · ' + esc(d.horario) : '')
      : '📅 ' + esc(day(d.start)) + (d.end && d.end !== d.start ? ' → ' + esc(day(d.end)) : '') + (d.time ? ' · ' + esc(d.time) : '');
    var where = [d.venue, d.address, d.city].filter(Boolean).map(esc).join(' · ');
    var links = [['Web', d.url], ['Entradas', d.tickets_url], ['Imagen', d.image]].filter(function (x) { return url(x[1]); })
      .map(function (x) { return '<a href="' + url(x[1]) + '" target="_blank" rel="noopener nofollow">' + x[0] + ' ↗</a>'; }).join(' · ');
    var act = '';
    if (asking && asking.id === s.id) {
      var q = asking.to === 'approved' ? '¿Aprobar y publicar «' + esc(d.title) + '»?' + (willFeature(s) ? ' Saldrá DESTACADO.' : ' Saldrá sin destacar.')
        : asking.to === 'discarded' ? (s.status === 'approved' ? '¿Quitar «' + esc(d.title) + '» de la web?' : '¿Descartar «' + esc(d.title) + '»?')
          : '¿Devolver «' + esc(d.title) + '» a pendiente?' + (s.status === 'approved' ? ' Se quita de la web.' : '');
      act = '<div class="pn-ask">' + q + '<div class="pn-row"><button type="button" class="btn primary" data-yes="' + esc(s.id) + '">Sí</button>' +
        '<button type="button" class="btn" data-no>Cancelar</button></div></div>';
    } else if (s.status === 'pending') {
      act = '<button type="button" class="btn primary" data-do="approved" data-id="' + esc(s.id) + '">✓ Aprobar</button>' +
        '<button type="button" class="btn" data-do="discarded" data-id="' + esc(s.id) + '">✕ Descartar</button>' +
        '<span class="pn-hint">' + (willFeature(s) ? (s.plan !== 'gratis' ? '⭐ Eligió destacado: saldrá DESTACADO.' : '⭐ Lanzamiento: saldrá DESTACADO (quedan ' + data.launch_left + ' de 20).') : 'Saldrá sin destacar (ya hay 20 de lanzamiento).') + '</span>';
    } else if (s.status === 'approved') {
      act = '<button type="button" class="btn" data-do="discarded" data-id="' + esc(s.id) + '">Quitar de la web</button>' +
        '<button type="button" class="btn" data-do="pending" data-id="' + esc(s.id) + '">Volver a pendiente</button>';
    } else {
      act = '<button type="button" class="btn" data-do="approved" data-id="' + esc(s.id) + '">✓ Aprobar</button>' +
        '<button type="button" class="btn" data-do="pending" data-id="' + esc(s.id) + '">Volver a pendiente</button>';
    }
    return '<article class="pn-card st-' + esc(s.status) + '" data-sub="' + esc(s.id) + '">' +
      '<div class="pn-top"><span><span class="pn-st">' + esc(publication.label) + '</span>' + (s.status === 'approved' && s.featured ? '<span class="pn-feat">⭐ Destacado</span>' : '') +
      (s.decided_at ? ' · ' + esc(when(s.decided_at)) : '') + '</span><span>#' + esc(s.ref) + ' · recibido ' + esc(when(s.created_at)) + '</span></div>' +
      '<h3>' + esc(d.title) + '</h3>' +
      '<p class="pn-meta">' + whenTxt + '</p>' +
      (publication.note ? '<p class="pn-meta">' + esc(publication.note) + '</p>' : '') +
      (publication.path ? '<p><a class="btn" href="' + esc(publication.path) + '" target="_blank" rel="noopener">Ver ficha pública ↗</a></p>' : '') +
      (where ? '<p class="pn-meta">📍 ' + where + (d.province_code ? ' (provincia ' + esc(d.province_code) + ')' : '') + '</p>' : '') +
      '<p class="pn-meta">' + esc(CATS[d.category] || d.category || '') + ' · 💶 ' + (d.free ? 'Gratis' : esc(d.price || 'sin precio')) + ' · Opción: <b>' + esc(PLANES[s.plan] || s.plan) + '</b></p>' +
      '<p class="pn-meta">👤 ' + esc(d.organizer || 'Sin nombre') + (s.email ? ' · <a href="mailto:' + esc(s.email) + '">' + esc(s.email) + '</a>' : '') +
      (d.instagram ? ' · 📸 <a href="https://www.instagram.com/' + encodeURIComponent(d.instagram) + '/" target="_blank" rel="noopener">@' + esc(d.instagram) + '</a>' : '') + '</p>' +
      (links ? '<p class="pn-meta">' + links + '</p>' : '') +
      (d.description ? '<details><summary>Descripción</summary><p>' + esc(d.description) + '</p></details>' : '') +
      '<div class="pn-act">' + act + '</div></article>';
  }
  function renderEnvios() {
    var n = { pending: 0, approved: 0, discarded: 0 };
    data.submissions.forEach(function (s) { n[s.status]++; });
    var list = data.submissions.filter(function (s) { return filter === 'all' || s.status === filter; });
    var f = [['pending', 'En revisión'], ['approved', 'Aprobados'], ['discarded', 'Descartados'], ['all', 'Todos']].map(function (x) {
      return '<button type="button" data-filter="' + x[0] + '"' + (filter === x[0] ? ' class="on"' : '') + '>' + x[1] + ' (' + (x[0] === 'all' ? data.submissions.length : n[x[0]]) + ')</button>';
    }).join('');
    return '<div class="pn-filter">' + f + '</div>' +
      '<p class="pn-meta">⭐ Destacados de lanzamiento: quedan <b>' + data.launch_left + '</b> de 20. Los envíos aprobados se incluyen en la agenda cuando entran en su periodo de publicación.</p>' +
      (list.length ? list.map(card).join('') : '<div class="pn-box pn-empty">' + (filter === 'pending' ? 'No hay envíos pendientes. 🎉' : 'No hay envíos aquí.') + '</div>');
  }
  $('pnView').addEventListener('click', function (ev) {
    var f = ev.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; asking = null; render(); return; }
    var b = ev.target.closest('[data-do]');
    if (b) { asking = { id: b.dataset.id, to: b.dataset.do }; render(); return; }
    if (ev.target.closest('[data-no]')) { asking = null; render(); return; }
    var y = ev.target.closest('[data-yes]');
    if (y && asking) {
      var a = asking; asking = null; y.disabled = true;
      rpc('admin_decide', { p_id: a.id, p_status: a.to }).then(function (r) {
        toast(r.status === 'approved' ? (r.featured ? '✓ Aprobado y marcado como DESTACADO' : '✓ Aprobado')
          : r.status === 'discarded' ? 'Descartado' : 'Vuelve a pendiente');
        return refresh();
      }, function (e) { msg('No se ha podido guardar: ' + e.message); render(); });
      return;
    }
    if (ev.target.closest('[data-load-visits]')) { visits = null; loadVisits(); }
    var cf = ev.target.closest('[data-cf]');
    if (cf) { cfilter = cf.dataset.cf; render(); return; }
    var ck = ev.target.closest('[data-ck]');
    if (ck) { ckind = ck.dataset.ck; cfilter = 'todos'; render(); return; }
    if (ev.target.closest('[data-load-outreach]')) { outreach = null; loadOutreach(); }
  });

  // ---- Contactos de la campaña (admin_outreach): el embudo, como el registro de contactos
  function loadOutreach() {
    outreach = { loading: true }; render();
    rpc('admin_outreach').then(function (d) { outreach = d; render(); }, function (e) {
      if (e.status === 401) { auth = null; save(LS, null); showLogin(); return; }
      outreach = { error: e.message }; render();
    });
  }
  // Estados del embudo, del más avanzado al menos: el orden de la lista y de los filtros
  var STAGES = [['publicado', 'Publicado', '#13803b'], ['quiere', 'Quiere publicar', '#e0246b'], ['espera', 'En espera', '#b7791f'],
    ['respondio', 'Respondió tras la info', '#1a1033'], ['acepto', 'Aceptó la info', '#1a1033'], ['conversacion', 'En conversación', '#1a1033'],
    ['rechazado', 'Rechazado', '#c0262d'], ['info', 'Info enviada', '#1a1033'], ['contactado', 'Contactado', '#5b556d']];
  var SN = {}; STAGES.forEach(function (s, i) { SN[s[0]] = { i: i, label: s[1], color: s[2] }; });
  function subs(c) { return (c.submissions || []).filter(function (s) { return s.status !== 'discarded'; }); }
  function stage(c) {
    var ss = subs(c);
    if (ss.some(function (s) { return s.status === 'approved'; })) return 'publicado';
    if (c.status === 'baja') return 'rechazado';
    if (ss.length || c.wants === 'si') return 'quiere';
    if (c.waiting) return 'espera';
    if (c.replied_after) return 'respondio';
    if (c.info_sent) return 'info';
    if (c.accepted === 'si') return 'acepto';
    if (c.accepted === 'dudoso') return 'conversacion';
    return 'contactado';
  }
  function yn(v) { return v === true || v === 'si' ? 'Sí' : v === 'dudoso' ? 'Dudoso' : v === 'no' || v === false ? 'No' : 'No consta'; }
  function published(c) {
    var ss = subs(c);
    if (ss.some(function (s) { return s.status === 'approved'; })) return 'Sí';
    if (ss.length) return 'En revisión';
    return c.status === 'baja' ? 'No' : 'Pendiente';
  }
  var fmtDay = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' });
  function dmy(ts) { return ts ? fmtDay.format(new Date(ts)) : '—'; }
  var SST = { pending: 'pendiente de aprobar', approved: 'aprobado', discarded: 'descartado' };
  // Lo que han rellenado en «Publica tu evento»: cuándo, qué, de qué tipo, cuándo es y dónde, y el principio de su texto
  function sent(c) {
    var all = c.submissions || [];
    if (!all.length) return '<span class="pn-small">—</span>';
    return all.map(function (s) {
      var d = s.data || {}, lugar = d.kind === 'lugar';
      var when = lugar ? 'Local · todo el año' : 'Evento · ' + day(d.start) + (d.end && d.end !== d.start ? ' → ' + day(d.end) : '') + (d.time ? ' · ' + d.time : '');
      var desc = (d.description || '').replace(/\s+/g, ' ').trim();
      return '<div class="pn-sub"><b>' + esc(dmy(s.created_at)) + ' · ' + esc(d.title || 'Sin título') + '</b>' +
        '<span class="pn-small">' + esc(when) + (d.city ? ' · ' + esc(d.city) : '') + (CATS[d.category] ? ' · ' + esc(CATS[d.category]) : '') +
        ' · <i>' + esc(SST[s.status] || s.status) + (s.status === 'approved' && s.featured ? ', destacado' : '') + '</i></span>' +
        (desc ? '<span class="pn-small">«' + esc(desc.length > 160 ? desc.slice(0, 157) + '…' : desc) + '»</span>' : '') + '</div>';
    }).join('');
  }
  function needsReply(c) {
    return !!c.pending_reply && c.status !== 'baja' && c.status !== 'rebote' &&
      c.status !== 'automatica' && !subs(c).length;
  }
  function gmailLink(c) {
    var emails = (c.emails || []).filter(function (e) {
      return typeof e === 'string' && /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(e);
    });
    if (!emails.length) return '';
    var query = emails.map(function (e) { return 'from:' + e + ' OR to:' + e; }).join(' OR ');
    return '<span class="pn-small"><a target="_blank" rel="noopener noreferrer" href="' +
      'https://mail.google.com/mail/u/?authuser=planikaapp.com%40gmail.com#search/' +
      esc(encodeURIComponent(query)) + '">Ver en Gmail</a></span>';
  }
  function renderContactos() {
    if (!outreach) { setTimeout(loadOutreach, 0); return '<div class="pn-box pn-empty">Cargando contactos…</div>'; }
    if (outreach.loading) return '<div class="pn-box pn-empty">Cargando contactos…</div>';
    if (outreach.error) return '<div class="pn-msg err">No se han podido cargar los contactos: ' + esc(outreach.error) + '</div><button type="button" class="btn" data-load-outreach>Reintentar</button>';
    var all = outreach.contacts || [];
    if (!all.length) return '<div class="pn-box pn-empty">Todavía no hay contactos sincronizados.</div>';
    var cs = all.filter(function (c) { return ckind === 'todos' || c.kind === ckind; });
    var n = { todos: cs.length }, mails = 0, firsts = 0, pend = 0;
    cs.forEach(function (c) {
      var s = stage(c); n[s] = (n[s] || 0) + 1; mails += c.emails_sent | 0; if (c.channel === 'email') firsts++;
      if (needsReply(c)) pend++;
    });
    var kinds = [['todos', 'Todos'], ['local', 'Locales'], ['ayuntamiento', 'Ayuntamientos']].map(function (x) {
      var k = all.filter(function (c) { return x[0] === 'todos' || c.kind === x[0]; }).length;
      return '<button type="button" data-ck="' + x[0] + '"' + (ckind === x[0] ? ' class="on"' : '') + '>' + x[1] + ' (' + k + ')</button>';
    }).join('');
    var filt = [['todos', 'Todos']].concat(STAGES).concat([['contestar', 'Por contestar']]).map(function (x) {
      var k = x[0] === 'contestar' ? pend : n[x[0]] || 0;
      if (!k && x[0] !== 'todos') return '';
      return '<button type="button" data-cf="' + x[0] + '"' + (cfilter === x[0] ? ' class="on"' : '') + '>' + x[1] + ' (' + k + ')</button>';
    }).join('');
    var list = cs.filter(function (c) {
      var s = stage(c);
      return cfilter === 'todos' || (cfilter === 'contestar' ? needsReply(c) : s === cfilter);
    }).sort(function (a, b) {
      var pa = needsReply(a), pb = needsReply(b);
      if (pa !== pb) return pa ? -1 : 1;
      var ta = Date.parse(a.last_reply_at || a.first_at) || 0;
      var tb = Date.parse(b.last_reply_at || b.first_at) || 0;
      if (pa) return (ta || Number.MAX_SAFE_INTEGER) - (tb || Number.MAX_SAFE_INTEGER);
      return SN[stage(a)].i - SN[stage(b)].i || tb - ta;
    });
    var legend = STAGES.filter(function (s) { return n[s[0]]; }).map(function (s) { return s[1] + ' ' + n[s[0]]; }).join(' · ');
    var th = ['Contacto', 'Estado', 'Aceptó info', 'Info enviada', 'Respondió después', 'Quiere publicar', 'Publicado', 'Última respuesta', 'Lo que ha enviado'];
    var synced = Date.parse(outreach.synced_at);
    var outdated = !Number.isFinite(synced) || Date.now() - synced >= 48 * 3600000;
    return (outdated ? '<p class="pn-msg err" role="status">Contactos sin sincronización reciente. Comprueba en Gmail si ya se contestó.</p>' : '') +
      '<div class="pn-filter">' + kinds + '</div>' +
      '<div class="pn-kpis"><div class="pn-kpi"><b>' + cs.length + '</b><span>contactos</span><small>' + firsts + ' por correo · ' + (cs.length - firsts) + ' por formulario</small></div>' +
      '<div class="pn-kpi"><b>' + mails + '</b><span>correos mandados</span></div>' +
      '<div class="pn-kpi"><b>' + ((n.publicado || 0) + (n.quiere || 0)) + '</b><span>quieren publicar o ya han publicado</span><small>' + (n.publicado || 0) + (n.publicado === 1 ? ' publicado' : ' publicados') + '</small></div>' +
      '<div class="pn-kpi"><b>' + pend + '</b><span>por contestar</span></div></div>' +
      '<p class="pn-meta" id="pnLegend">Estados: ' + esc(legend) + '</p>' +
      '<div class="pn-filter">' + filt + '</div>' +
      (list.length ? '<div class="pn-scroll"><table class="pn-table pn-funnel"><thead><tr>' + th.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
        list.map(function (c) {
          var s = stage(c), where = [c.city, c.province && c.province !== c.city ? c.province : ''].filter(Boolean).map(esc).join(', ');
          var cells = [
            esc(c.name) + (c.tipo ? ' <small>· ' + esc(c.tipo) + '</small>' : '') + (where ? '<span class="pn-small">📍 ' + where + '</span>' : '') +
              '<span class="pn-small">' + (c.emails || []).map(function (e) { return '<a href="mailto:' + esc(e) + '">' + esc(e) + '</a>'; }).join(' · ') + '</span>' +
              (c.note ? '<span class="pn-small">' + esc(c.note.length > 110 ? c.note.slice(0, 107) + '…' : c.note) + '</span>' : ''),
            '<b class="pn-nw" style="color:' + SN[s].color + '">' + esc(SN[s].label) + '</b>' + (needsReply(c) ? '<br><span class="pn-feat">Por contestar</span>' : '') +
              (c.status === 'rebote' ? '<span class="pn-small">↩️ Rebotado</span>' : ''),
            yn(c.accepted), yn(!!c.info_sent), c.replied_after ? 'Sí' : 'No consta', yn(c.wants || (subs(c).length ? 'si' : null)),
            published(c), '<div>' + esc(dmy(c.last_reply_at)) + gmailLink(c) + '</div>', sent(c)];
          return '<tr>' + cells.map(function (x, i) { return '<td' + (i === 0 ? ' class="pn-c"' : i === 8 ? ' class="pn-c"' : '') + ' data-l="' + th[i] + '">' + x + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>' : '<div class="pn-box pn-empty">No hay contactos aquí.</div>') +
      '<p class="pn-meta">Fuente: el Gmail de Planika (lo que mandamos, MuSe incluido, y lo que contestan) y la hoja de contactos. Actualizado ' + esc(when(synced)) +
      '. «Publicado» y «Lo que ha enviado» salen en directo de los envíos de «Publica tu evento» (por su correo o su dominio). Los formularios web solo cuentan si han dejado rastro (acuse o respuesta).</p>';
  }

  // ---- Quién publica (por correo)
  function renderOrgs() {
    var by = {};
    data.submissions.forEach(function (s) {
      var k = s.email || '(sin correo)', o = by[k] || (by[k] = { email: s.email, names: {}, n: 0, pending: 0, approved: 0, discarded: 0, last: '' });
      o.n++; o[s.status]++; if ((s.data || {}).organizer) o.names[s.data.organizer] = 1;
      if (s.created_at > o.last) o.last = s.created_at;
    });
    var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.last < b.last ? 1 : -1; });
    if (!rows.length) return '<div class="pn-box pn-empty">Todavía no ha publicado nadie.</div>';
    return '<div class="pn-kpis"><div class="pn-kpi"><b>' + rows.length + '</b><span>organizadores</span></div><div class="pn-kpi"><b>' + data.submissions.length + '</b><span>envíos</span></div></div>' +
      '<div class="pn-scroll"><table class="pn-table"><thead><tr><th>Correo</th><th>Organizador</th><th>Envíos</th><th>Aprob. / Desc. / Pend.</th><th>Último</th></tr></thead><tbody>' +
      rows.map(function (o) {
        return '<tr><td data-l="Correo">' + (o.email ? '<a href="mailto:' + esc(o.email) + '">' + esc(o.email) + '</a>' : '—') + '</td><td data-l="Organizador">' + esc(Object.keys(o.names).join(', ') || '—') +
          '</td><td data-l="Envíos">' + o.n + '</td><td data-l="Aprob. / Desc. / Pend.">' + o.approved + ' / ' + o.discarded + ' / ' + o.pending + '</td><td data-l="Último">' + esc(when(o.last)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---- Cuentas
  function renderCuentas() {
    var acc = data.accounts || [];
    var weekAgo = Date.now() - 7 * 864e5, active = acc.filter(function (a) { return new Date(a.last_seen || a.last_sign_in_at || 0).getTime() > weekAgo; }).length;
    return '<div class="pn-kpis"><div class="pn-kpi"><b>' + acc.length + '</b><span>cuentas con correo</span></div>' +
      '<div class="pn-kpi"><b>' + active + '</b><span>con correo, activas en 7 días</span></div>' +
      '<div class="pn-kpi"><b>' + data.anonymous + '</b><span>anónimas (copia en la nube sin correo)</span></div>' +
      '<div class="pn-kpi"><b>' + data.anonymous_7d + '</b><span>anónimas activas en 7 días</span></div></div>' +
      (acc.length ? '<div class="pn-scroll"><table class="pn-table"><thead><tr><th>Correo</th><th>Alta</th><th>Último acceso</th><th>Planes</th><th>Favoritos</th></tr></thead><tbody>' +
        acc.map(function (a) {
          var last = [a.last_seen, a.last_sign_in_at].filter(Boolean).sort().pop();
          return '<tr><td data-l="Correo">' + esc(a.email) + (a.confirmed ? '' : ' <small>(sin confirmar)</small>') + '</td><td data-l="Alta">' + esc(when(a.created_at)) +
            '</td><td data-l="Último acceso">' + esc(when(last)) + '</td><td data-l="Planes">' + (a.plans | 0) + '</td><td data-l="Favoritos">' + (a.favorites | 0) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="pn-box pn-empty">Todavía no hay cuentas con correo.</div>') +
      '<p class="pn-meta">De quien visita la web sin cuenta no se guarda quién es: eso son las visitas, en cifras.</p>';
  }

  // ---- Visitas (Google Analytics, por la función panel-visitas)
  function loadVisits() {
    visits = { loading: true }; render();
    token().then(function (t) {
      return fetch(API + '/functions/v1/panel-visitas', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; }); });
    }).then(function (j) { visits = j; render(); }, function (e) { visits = { error: e.message }; render(); });
  }
  function num(n) { return new Intl.NumberFormat('es-ES').format(n || 0); }
  function chart(daily) {
    if (!daily || !daily.length) return '';
    var W = 600, H = 140, max = Math.max.apply(null, daily.map(function (d) { return d.users; }).concat([1])), bw = W / daily.length;
    var bars = daily.map(function (d, k) {
      var h = Math.round((d.users / max) * (H - 24));
      return '<rect x="' + (k * bw + 1).toFixed(1) + '" y="' + (H - 16 - h) + '" width="' + (bw - 2).toFixed(1) + '" height="' + h + '" rx="2" fill="#1a1033"><title>' + esc(d.date) + ': ' + d.users + '</title></rect>';
    }).join('');
    return '<svg class="pn-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Usuarios por día, últimos 28 días">' + bars +
      '<text x="0" y="' + (H - 2) + '" font-size="12" fill="#5b556d">' + esc(daily[0].date) + '</text><text x="' + W + '" y="' + (H - 2) + '" font-size="12" fill="#5b556d" text-anchor="end">' + esc(daily[daily.length - 1].date) + '</text>' +
      '<text x="0" y="12" font-size="12" fill="#5b556d">máx. ' + max + '</text></svg>';
  }
  function list(rows, label, val) {
    return rows && rows.length ? '<ol class="pn-list">' + rows.map(function (r) { return '<li>' + esc(r[label]) + ' · <b>' + num(r[val]) + '</b></li>'; }).join('') + '</ol>' : '<p class="pn-meta">Sin datos.</p>';
  }
  function renderVisitas() {
    if (!visits) { setTimeout(loadVisits, 0); return '<div class="pn-box pn-empty">Cargando visitas…</div>'; }
    if (visits.loading) return '<div class="pn-box pn-empty">Cargando visitas…</div>';
    if (visits.error) return '<div class="pn-msg err">No se han podido cargar las visitas: ' + esc(visits.error) + '</div><button type="button" class="btn" data-load-visits>Reintentar</button>';
    if (visits.configured === false) {
      return '<div class="pn-box"><h2>Falta conectar Google Analytics</h2><p class="pn-meta">Para ver aquí las visitas hay que dar al panel permiso de lectura de Analytics:</p>' +
        '<ol class="pn-list"><li>En Google Cloud, una cuenta de servicio con la «Google Analytics Data API» activada y su clave JSON.</li>' +
        '<li>En Google Analytics › Administrar › Acceso a la propiedad, añadir el correo de esa cuenta de servicio como «Lector».</li>' +
        '<li>En Supabase › Edge Functions › Secrets: <code>GA_SERVICE_ACCOUNT</code> (el JSON entero) y <code>GA_PROPERTY_ID</code> (el número de la propiedad).</li></ol></div>';
    }
    var t = visits.totals || {}, a = t.d7 || {}, b = t.d28 || {};
    return '<div class="pn-kpis">' +
      [[a.users, 'usuarios · 7 días'], [a.sessions, 'visitas · 7 días'], [a.views, 'páginas vistas · 7 días'], [b.users, 'usuarios · 28 días'], [b.sessions, 'visitas · 28 días'], [b.views, 'páginas vistas · 28 días']]
        .map(function (k) { return '<div class="pn-kpi"><b>' + num(k[0]) + '</b><span>' + k[1] + '</span></div>'; }).join('') + '</div>' +
      '<div class="pn-box"><h2>Usuarios por día (28 días)</h2>' + chart(visits.daily) + '</div>' +
      '<div class="pn-two"><div class="pn-box"><h2>Páginas más vistas</h2>' + list(visits.pages, 'path', 'views') + '</div>' +
      '<div class="pn-box"><h2>De dónde llegan</h2>' + list(visits.sources, 'channel', 'sessions') + '</div>' +
      '<div class="pn-box"><h2>Ciudades</h2>' + list(visits.cities, 'city', 'users') + '</div></div>' +
      '<p class="pn-meta">Datos de Google Analytics (solo de quien acepta la analítica). Actualizado ' + esc(when(visits.at)) + '.</p>';
  }

  fromLink().then(start);
})();
