/* global document, localStorage */
// Sets data-theme before first paint. Loaded as an external blocking script
// because the BFF's CSP is script-src 'self' (no inline script).
(function () {
  var theme = 'dark';
  try {
    if (localStorage.getItem('rig-ui.theme') === 'light') theme = 'light';
  } catch {
    // Storage unavailable: keep the dark default.
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
