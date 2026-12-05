/* Applies a stored theme before first paint so a chosen theme never flashes. Same-origin file so the CSP needs no inline allowance for it. */
(function () {
  try {
    var stored = window.localStorage.getItem("cs-theme");
    if (stored === "light" || stored === "dark") {
      document.documentElement.dataset.theme = stored;
    }
  } catch {
    /* Storage blocked: the system preference applies. */
  }
})();
