/* Selector de calendario compartido por la portada, las fichas y las agendas. */
(function () {
  'use strict';
  var tr = window.PLANIKA_I18N ? window.PLANIKA_I18N.t : function (s) { return s; };
  function isoLocal(s) { return s.length === 8 ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) + 'T' + s.slice(9, 11) + ':' + s.slice(11, 13) + ':00'; }
  function links(e) {
    var t = e.times, enc = encodeURIComponent, tt = e.title, det = e.description, loc = e.location;
    var google = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc(tt) + '&dates=' + t.start + '/' + t.end + '&details=' + enc(det) + '&location=' + enc(loc) + '&ctz=' + e.zone;
    var ol = '&subject=' + enc(tt) + '&startdt=' + enc(isoLocal(t.start)) + '&enddt=' + enc(isoLocal(t.end)) + '&body=' + enc(det) + '&location=' + enc(loc) + (t.allDay ? '&allday=true' : '');
    return { google: google, outlook: 'https://outlook.live.com/calendar/0/action/compose?rru=addevent' + ol, office: 'https://outlook.office.com/calendar/0/action/compose?rru=addevent' + ol,
      yahoo: 'https://calendar.yahoo.com/?v=60&title=' + enc(tt) + '&st=' + t.start + (t.allDay ? '&dur=allday' : '&et=' + t.end) + '&desc=' + enc(det) + '&in_loc=' + enc(loc) };
  }
  // Aviso en el móvil: 2 horas antes; si es de todo el día, a las 9:00 de ese día
  function icsAlarm(allDay, what, reminder) {
    return ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + what, 'TRIGGER:' + (reminder || (allDay ? 'PT9H' : '-PT2H')), 'END:VALARM'];
  }
  function icsText(e, reminder) {
    var t = e.times;
    var f = function (s) { return String(s).replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[,;]/g, function (c) { return '\\' + c; }); };
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planika//planikaapp.com//ES', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      'UID:' + e.id + '@planikaapp.com', 'DTSTAMP:' + stamp,
      t.allDay ? 'DTSTART;VALUE=DATE:' + t.start : 'DTSTART;TZID=' + e.zone + ':' + t.start,
      t.allDay ? 'DTEND;VALUE=DATE:' + t.end : 'DTEND;TZID=' + e.zone + ':' + t.end,
      'SUMMARY:' + f(e.title), 'DESCRIPTION:' + f(e.description), 'LOCATION:' + f(e.location)];
    if (e.url || e.tickets_url) lines.push('URL:' + (e.tickets_url || e.url));
    if (e.lat != null && e.lon != null) lines.push('GEO:' + e.lat + ';' + e.lon);
    if (reminder !== 'none') lines = lines.concat(icsAlarm(t.allDay, f(e.title), reminder));
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n');
  }
  function downloadIcs(e, reminder) {
    var blob = new Blob([icsText(e, reminder)], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = (e.title.replace(/[^\w\dáéíóúñü ]+/gi, '').trim().slice(0, 60).replace(/\s+/g, '_') || 'Planika') + '.ics';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  var menu = document.createElement('dialog'), active;
  menu.id = 'menu';
  menu.setAttribute('aria-labelledby', 'cal-heading');
  document.body.appendChild(menu);
  var DEVICE = (function () {
    var ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    return 'desktop';
  })();
  function close() {
    if (!active) return;
    menu.close();
    active.setAttribute('aria-expanded', 'false');
    active.focus({ preventScroll: true });
    active = null;
  }

  function when(t) {
    var locale = document.documentElement.lang || 'es';
    function day(s, offset) {
      var date = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8) + offset);
      return date.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
    }
    var start = day(t.start, 0);
    if (!t.allDay) return start + ' · ' + t.start.slice(9, 11) + ':' + t.start.slice(11, 13);
    var last = day(t.end, -1);
    return start === last ? start : start + ' – ' + last;
  }

  function open(btn, e) {
    active = btn;
    btn.setAttribute('aria-expanded', 'true');
    menu.replaceChildren();
    function add(parent, tag, label, cls) {
      var el = document.createElement(tag);
      if (label) el.textContent = label;
      if (cls) el.className = cls;
      parent.appendChild(el);
      return el;
    }
    function link(parent, label, href) {
      var a = add(parent, 'a', label, 'btn');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      return a;
    }
    var urls = links(e), apple = DEVICE === 'ios';
    var panel = add(menu, 'div', '', 'cal-body');
    add(panel, 'h2', tr('Añadir al calendario')).id = 'cal-heading';
    add(panel, 'strong', e.title);
    add(panel, 'p', '📅 ' + when(e.times));
    if (e.location) add(panel, 'p', '📍 ' + e.location);
    var label = add(panel, 'label', '🔔 ' + tr('Recordatorio'));
    var select = add(label, 'select');
    function option(value, text) { select.add(new Option(tr(text), value)); }
    if (!apple) option('default', 'Según mi calendario');
    if (e.times.allDay) {
      option('PT9H', 'Ese día a las 9:00');
      option('-PT15H', 'El día anterior a las 9:00');
    } else {
      option('-PT1H', '1 hora antes');
      option('-PT30M', '30 minutos antes');
      option('-PT2H', '2 horas antes');
      option('-P1D', '1 día antes');
    }
    option('none', 'Sin aviso');
    // Si la hora del aviso ya pasó, no preseleccionarlo en el iPhone.
    if (apple) {
      var now = new Intl.DateTimeFormat('sv-SE', { timeZone: e.zone, dateStyle: 'short', timeStyle: 'short' }).format(new Date());
      var start = isoLocal(e.times.start);
      var alarm = e.times.allDay ? start + 'T09:00' :
        new Date(Date.parse(start + 'Z') - 3600000).toISOString().slice(0, 16);
      if (alarm <= now.replace(' ', 'T')) select.value = 'none';
    }
    var primary = add(panel, 'div', '', 'cal-primary');
    var hint = add(panel, 'small');
    var more = add(panel, 'details');
    add(more, 'summary', tr('Otros calendarios'));
    var other = add(more, 'div', '', 'cal-other');
    var google = link(other, 'Google Calendar', urls.google);
    var file = add(other, 'button', '', 'btn');
    file.type = 'button';
    file.dataset.act = 'ics';
    file.onclick = function () {
      downloadIcs(e, select.value === 'default' ? undefined : select.value);
      close();
    };
    link(other, 'Outlook.com', urls.outlook);
    link(other, 'Microsoft 365', urls.office);
    link(other, 'Yahoo Calendar', urls.yahoo);
    // Los enlaces web no permiten configurar alarmas. Un aviso personalizado viaja en el archivo.
    function update() {
      var useFile = select.value !== 'default';
      google.textContent = useFile ? 'Google Calendar' : tr('Añadir a Google Calendar');
      file.textContent = apple ? tr('Añadir a Calendario de Apple') : tr('Descargar para mi calendario');
      other.prepend(useFile ? google : file);
      primary.appendChild(useFile ? file : google);
      hint.hidden = !useFile;
      hint.textContent = select.value === 'none' ? tr('Abre el archivo en tu calendario.') : tr('Abre el archivo y confirma el aviso en tu calendario.');
    }
    select.onchange = update;
    update();
    add(other, 'small', tr('Los calendarios web usan sus propios avisos.'));
    var cancel = add(panel, 'button', tr('Cancelar'), 'cal-cancel');
    cancel.type = 'button';
    cancel.onclick = close;
    menu.showModal();
    menu.scrollTop = 0;
    primary.firstChild.focus({ preventScroll: true });
  }
  menu.oncancel = function (ev) { ev.preventDefault(); close(); };
  menu.onclick = function (ev) {
    if (ev.target === menu || ev.target.closest('a')) close();
  };

  function fromCard(btn) {
    var params = new URL(btn.href).searchParams;
    var dates = params.get('dates').split('/');
    var card = btn.closest('article');
    var page = card.querySelector('[data-share-card]') || document.querySelector('link[rel="canonical"]');
    var desc = card.querySelector('.desc');
    var url = page ? page.href : '';
    return { id: btn.dataset.calendar, title: params.get('text'), location: params.get('location'),
      times: { start: dates[0], end: dates[1], allDay: dates[0].length === 8 },
      zone: params.get('ctz'), url: url, description: [desc && desc.textContent, url].filter(Boolean).join('\n') };
  }
  document.querySelectorAll('a[data-calendar]').forEach(function (btn) {
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-controls', 'menu');
    btn.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest('a[data-calendar]');
    if (btn && !ev.defaultPrevented && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey) {
      ev.preventDefault();
      open(btn, fromCard(btn));
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === ' ' && ev.target.closest('a[data-calendar]')) { ev.preventDefault(); ev.target.click(); }
  });
  window.PlanikaCalendar = { open: open, device: DEVICE, links: links, icsText: icsText, icsAlarm: icsAlarm };
}());
