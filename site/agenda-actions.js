/* Compartir las tarjetas de las agendas estáticas. El enlace abre la ficha si compartir no está disponible. */
(function () {
  'use strict';
  var feedback = null, timer;
  function showCopied() {
    if (!feedback) {
      feedback = document.createElement('div');
      feedback.className = 'toast';
      feedback.setAttribute('role', 'status');
      document.body.appendChild(feedback);
    }
    feedback.hidden = false;
    feedback.textContent = 'Enlace del plan copiado';
    clearTimeout(timer);
    timer = setTimeout(function () { feedback.hidden = true; }, 2500);
  }

  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[data-share-card]');
    if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (navigator.share) {
      event.preventDefault();
      var title = link.closest('article').querySelector('h3').textContent.trim();
      navigator.share({ title: title, url: link.href }).catch(function (error) {
        if (error.name !== 'AbortError') location.assign(link.href);
      });
    } else if (navigator.clipboard) {
      event.preventDefault();
      navigator.clipboard.writeText(link.href).then(showCopied, function () { location.assign(link.href); });
    }
  });
}());
