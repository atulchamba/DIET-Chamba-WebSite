'use strict';
// Appearance (Auto, Light or Dark), chosen under More and kept on this device. Loaded in the <head>
// so the page never flashes in the wrong colours. The staff pages do the same (apps-script/Theme.html).
(function() {
  var KEY = 'diet-theme';
  var system = window.matchMedia('(prefers-color-scheme: dark)');
  var choice = 'auto';
  function read() {
    try { choice = localStorage.getItem(KEY) || 'auto'; } catch (e) { /* storage blocked: auto */ }
    if (choice !== 'light' && choice !== 'dark') choice = 'auto';
  }
  function show() {
    document.documentElement.dataset.theme = choice === 'auto' ? (system.matches ? 'dark' : 'light') : choice;
    document.querySelectorAll('[data-look]').forEach(function(b) { b.setAttribute('aria-pressed', String(b.dataset.look === choice)); });
  }
  read();
  show();
  system.addEventListener('change', show);
  window.addEventListener('storage', function(ev) { if (ev.key === KEY) { read(); show(); } });
  document.addEventListener('DOMContentLoaded', show);
  document.addEventListener('click', function(ev) {
    var b = ev.target.closest && ev.target.closest('[data-look]');
    if (!b) return;
    choice = b.dataset.look;
    try { localStorage.setItem(KEY, choice); } catch (e) { /* kept until the page closes */ }
    show();
  });
})();
