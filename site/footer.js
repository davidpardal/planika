/* Pie de copyright de Planika: el año final se calcula en el navegador,
   así no hay que actualizarlo cada enero. */
(function () {
  "use strict";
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
    document.addEventListener("DOMContentLoaded", addCopyright);
  } else {
    addCopyright();
  }
})();
