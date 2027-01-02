/* Directorios y copyright de Planika. El contenido específico de cada página ya está en el HTML. */
(function () {
  "use strict";

  // Una sola descarga al abrir el primer directorio. Si no hay red, queda el enlace a la portada.
  var directories;
  function expand(link) {
    var key = link.dataset.directory;
    if (!directories) {
      directories = fetch("/data/directorios.json").then(function (r) {
        if (!r.ok) throw new Error("Directorios");
        return r.json();
      });
    }
    directories.then(function (data) {
      var rows = data[key];
      if (!Array.isArray(rows) || !rows.length || !link.isConnected) return;
      var existing = new Set(Array.from(link.parentNode.querySelectorAll("a"), function (a) { return a.pathname; }));
      var fragment = document.createDocumentFragment();
      rows.forEach(function (row) {
        if (!/^[pct]\/[a-z0-9-]+\.html$/.test(row[0]) || existing.has("/" + row[0])) return;
        var a = document.createElement("a");
        a.href = "/" + row[0];
        var label = row[1];
        if (key === "tiposPlan" && window.PLANIKA_I18N) label = window.PLANIKA_I18N.t(label);
        a.textContent = (row[2] ? row[2] + " " : "") + label;
        fragment.appendChild(a);
      });
      var focused = document.activeElement === link, first = fragment.firstChild;
      if (first) {
        link.replaceWith(fragment);
        if (focused) first.focus();
      }
    }).catch(function () { directories = null; });
  }

  function setup() {
    addCopyright();
    document.querySelectorAll(".foot-groups [data-directory]").forEach(function (link) {
      var details = link.closest("details");
      details.addEventListener("toggle", function () {
        if (details.open && link.isConnected) expand(link);
      });
      if (details.open) expand(link);
    });
  }

  function addCopyright() {
    var year = new Date().getFullYear();
    var years = year > 2026 ? "2026–" + year : "2026";
    var label = document.getElementById("footYears");
    if (label) label.textContent = years;
    if (document.querySelector("[data-planika-copyright]")) return;
    var footers = document.querySelectorAll("footer, nav.foot");
    var footer = footers[footers.length - 1];
    if (!footer) return;
    var p = document.createElement("p");
    p.setAttribute("data-planika-copyright", "");
    p.textContent = "© " + years + " Planika. Todos los derechos reservados.";
    footer.appendChild(p);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setup);
  } else {
    setup();
  }
})();
