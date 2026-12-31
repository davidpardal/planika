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
  function icsAlarm(allDay, what) {
    return ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + what, 'TRIGGER:' + (allDay ? 'PT9H' : '-PT2H'), 'END:VALARM'];
  }
  function icsText(e) {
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
    lines = lines.concat(icsAlarm(t.allDay, f(e.title)));
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n');
  }
  function downloadIcs(e) {
    var blob = new Blob([icsText(e)], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = (e.title.replace(/[^\w\dáéíóúñü ]+/gi, '').trim().slice(0, 60).replace(/\s+/g, '_') || 'Planika') + '.ics';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  var menu = document.createElement('div'), active;
  menu.id = 'menu';
  menu.className = 'menu';
  menu.hidden = true;
  document.body.appendChild(menu);
  // Qué dispositivo es: en iPhone y Android lo mejor es el archivo .ics (todo de una vez, con aviso; Google Calendar
  // para Android lo abre desde octubre de 2025); en el ordenador, primero Google Calendar.
  var DEVICE = (function () {
    var ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    return 'desktop';
  })();
  function close(restore) {
    if (!active) return;
    var btn = active;
    active = null;
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (restore) btn.focus({ preventScroll: true });
  }

  function position() {
    if (!active) return;
    if (!active.isConnected) return close();
    var r = active.getBoundingClientRect(), w = document.documentElement.clientWidth, h = window.innerHeight;
    if (r.bottom < 0 || r.top > h) return close();
    var above = r.top - 14, below = h - r.bottom - 14;
    var up = below < menu.scrollHeight + 6 && above > below;
    menu.style.maxHeight = Math.max(100, up ? above : below) + 'px';
    menu.style.left = Math.max(8, Math.min(r.left, w - menu.offsetWidth - 10)) + 'px';
    menu.style.top = Math.max(8, up ? r.top - menu.offsetHeight - 6 : r.bottom + 6) + 'px';
  }

  function open(btn, e) {
    if (active === btn) return close(true);
    close();
    active = btn;
    btn.setAttribute('aria-expanded', 'true');
    (btn.closest('dialog') || document.body).appendChild(menu);
    menu.replaceChildren();
    var l = links(e), mobile = DEVICE !== 'desktop';
    function link(label, url) {
      var a = document.createElement('a');
      a.textContent = label;
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      menu.appendChild(a);
    }
    var ics = document.createElement('button');
    ics.type = 'button';
    ics.dataset.act = 'ics';
    ics.textContent = (mobile ? '📱 ' + tr('Calendario del móvil (.ics)') : 'Apple Calendar / iCal (.ics)') + ' 🔔';
    ics.onclick = function () { downloadIcs(e); close(true); };
    if (mobile) menu.appendChild(ics);
    link('Google Calendar', l.google);
    if (!mobile) menu.appendChild(ics);
    link('Outlook.com', l.outlook);
    link('Microsoft 365', l.office);
    link('Yahoo Calendar', l.yahoo);
    menu.hidden = false;
    menu.scrollTop = 0;
    position();
    menu.firstElementChild.focus({ preventScroll: true });
  }

  // El enlace de reserva ya contiene las fechas exactas de la ficha, incluida la sesión elegida.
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
    } else if (!ev.target.closest('.addcal')) close(!!ev.target.closest('#menu a'));
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && active) { ev.preventDefault(); close(true); }
    if (ev.key === ' ' && ev.target.closest('a[data-calendar]')) { ev.preventDefault(); ev.target.click(); }
  });
  document.addEventListener('focusin', function (ev) {
    if (active && !menu.contains(ev.target) && ev.target !== active) close();
  });
  window.addEventListener('resize', position);
  document.addEventListener('scroll', position, true);
  window.PlanikaCalendar = { open: open, device: DEVICE, links: links, icsText: icsText, icsAlarm: icsAlarm };
}());
