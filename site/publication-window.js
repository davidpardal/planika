/* Fechas de entrada en la agenda, calculadas por día de calendario. */
(function () {
  'use strict';
  function firstDate(start, days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '')) return '';
    var date = new Date(start + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime())) return '';
    date.setUTCDate(date.getUTCDate() - days);
    return date.toISOString().slice(0, 10);
  }
  function today() {
    var parts = {};
    new Intl.DateTimeFormat('en', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date()).forEach(function (part) { parts[part.type] = part.value; });
    return [parts.year, parts.month, parts.day].join('-');
  }
  window.PlanikaPublication = { firstDate: firstDate, today: today };
}());
