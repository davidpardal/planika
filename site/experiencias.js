(function () {
  'use strict';
  var form = document.getElementById('xpTools');
  if (!form) return;
  var cards = Array.from(document.querySelectorAll('#xpCards .card'));
  var params = new URLSearchParams(location.search);
  var fields = ['q', 'prov', 'tipo', 'reserva'];
  function normalize(value) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }
  fields.forEach(function (name) {
    var field = form.elements.namedItem(name);
    field.value = params.get(name) || '';
    if (field.selectedIndex === -1) field.selectedIndex = 0;
  });
  function filter() {
    var values = new FormData(form);
    var words = normalize(values.get('q')).split(/\s+/);
    var count = 0;
    cards.forEach(function (card) {
      var text = normalize(card.dataset.search);
      card.hidden = !words.every(function (word) { return text.includes(word); }) ||
        ['prov', 'tipo', 'reserva'].some(function (key) {
          return values.get(key) && values.get(key) !== card.dataset[key];
        });
      if (!card.hidden) count++;
    });
    document.getElementById('xpCount').textContent = count + (count === 1 ? ' experiencia' : ' experiencias');
    document.getElementById('xpEmpty').hidden = count !== 0;
    fields.forEach(function (name) {
      if (values.get(name)) params.set(name, values.get(name));
      else params.delete(name);
    });
    var query = params.toString();
    history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash);
  }
  form.addEventListener('input', filter);
  form.addEventListener('change', filter);
  form.addEventListener('submit', function (e) { e.preventDefault(); filter(); });
  form.addEventListener('reset', function () { setTimeout(filter, 0); });
  form.hidden = false;
  filter();
  document.querySelectorAll('#xpCards img').forEach(function (img) {
    function hide() { img.hidden = true; img.style.display = 'none'; }
    if (img.complete && !img.naturalWidth) hide();
    else img.addEventListener('error', hide);
  });
})();
