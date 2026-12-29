// Aplica el tema guardado antes de pintar. Va en un archivo aparte: la CSP no admite scripts en línea.
(() => {
  var tema;
  try {
    tema = localStorage.getItem("vp:tema");
  } catch {
    // Sin almacenamiento local: se sigue el tema del sistema.
    return;
  }
  if (tema === "claro" || tema === "oscuro") {
    document.documentElement.setAttribute("data-tema", tema);
    const color = tema === "oscuro" ? "#14161a" : "#ffffff";
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute("content", color);
    });
  }
})();
