'use strict';
// Is someone signed in to the staff area on this device? Sets data-staff on <html>, which hides the
// text menu at the top (styles.css). It reads what staff.js and staff-api.js keep, by their rule: a
// sign-in ends 6 hours after its last use; then the lists kept for it (staff-api.js) are erased. It is for the look of the page, never for access: the
// server checks every sign-in itself. Loaded in the <head> so the menu never flashes.
(function() {
  const SESSION_MS = (6 * 60 - 5) * 60000;   // as in staff.js and staff-api.js
  function signedIn() {
    try {
      const s = JSON.parse(localStorage.getItem('dietStaff') || 'null');
      return !!s && /^[a-f0-9]{64}$/.test(String(s.session || '')) && (!s.seen || Date.now() - s.seen < SESSION_MS);
    } catch (e) { return false; }   // storage blocked: nobody can be signed in
  }
  function show() {
    const on = signedIn();
    if (!on) try { localStorage.removeItem('dietStaffLists'); } catch (e) { /* storage blocked */ }
    document.documentElement.toggleAttribute('data-staff', on);
    document.querySelectorAll('[data-staff-text]').forEach(function(el) {
      if (!el.dataset.visitorText) el.dataset.visitorText = el.textContent;
      el.textContent = on ? el.dataset.staffText : el.dataset.visitorText;
    });
  }
  show();
  document.addEventListener('DOMContentLoaded', show);
  // Signed in or out in another tab, back with the Back button, or run out while the page was open.
  window.addEventListener('storage', show);
  window.addEventListener('pageshow', show);
  document.addEventListener('visibilitychange', show);
  setInterval(show, 60000);
})();
