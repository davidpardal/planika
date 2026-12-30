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

(() => {
  const button = document.querySelector('[data-save-event]');
  if (!button) return;
  const id = button.dataset.saveEvent;
  function refresh(change) {
    try {
      const favs = new Set(JSON.parse(localStorage.getItem('planika_favs') || '[]'));
      if (change) {
        if (favs.has(id)) favs.delete(id); else favs.add(id);
        localStorage.setItem('planika_favs', JSON.stringify([...favs]));
      }
      button.setAttribute('aria-pressed', String(favs.has(id)));
      button.textContent = favs.has(id) ? '★ Guardado' : '☆ Guardar';
      button.hidden = false;
    } catch { button.hidden = true; }
  }
  refresh(false);
  button.addEventListener('click', () => refresh(true));
  window.addEventListener('pageshow', () => refresh(false));
})();
