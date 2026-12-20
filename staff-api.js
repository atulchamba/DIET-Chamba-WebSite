'use strict';
/*
 * Lets the staff pages (Administration and the Staff area) run on the website itself instead of
 * on script.google.com, so they open full screen in the installed app without Chrome's address bar.
 * Loaded first by admin.html and staff-area.html, which tools/build-staff-pages.js makes from
 * apps-script/Admin.html and Members.html. Those pages talk to the server only through
 * google.script.run.staffCall(session, name, args); this file sends those calls to the website's
 * Apps Script as JSON (websiteApi_ in apps-script/StaffSignIn.gs) and returns the answers.
 */
(function() {
  // The website's Apps Script web app (runs as the website owner; checks every sign-in session).
  const API_URL = 'https://script.google.com/macros/s/AKfycbwB2rDUAMR5ONnpwNdgiE5Jr6ok-08Ypo_eV1PlsrAzHpPRcyENtN0wGoZQpcHjLbJk/exec';
  const STORE = 'dietStaff';   // { session, page, email } after "Sign in with Google" (staff.js)
  const PAGES = { admin: 'admin.html', members: 'staff-area.html' };

  function saved() {
    try { return JSON.parse(localStorage.getItem(STORE) || 'null') || {}; } catch (e) { return {}; }
  }
  function forget() {
    try { localStorage.removeItem(STORE); } catch (e) { /* nothing saved */ }
  }
  function toSignIn() {
    forget();
    location.replace('staff.html');
  }

  /** Sends one request to the Apps Script and returns its answer (or throws a plain message). */
  function api(request) {
    return fetch(API_URL, {
      method: 'POST',
      // text/plain keeps this a "simple" request: no CORS preflight, which Apps Script can't answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(request),
      credentials: 'omit',
      redirect: 'follow'
    }).then(function(res) {
      return res.text();
    }, function() {
      throw new Error('Could not reach the server. Check the internet connection and try again.');
    }).then(function(text) {
      let answer;
      try { answer = JSON.parse(text); } catch (e) {
        throw new Error('The server is being updated. Please try again in a few minutes.');
      }
      if (!answer || answer.ok !== true) throw new Error((answer && answer.error) || 'Something went wrong.');
      return answer;
    });
  }

  const session = String(saved().session || '');
  if (!/^[a-f0-9]{64}$/.test(session)) { toSignIn(); return; }
  // Staff without a role have the Staff area only.
  if (window.STAFF_PAGE === 'admin' && saved().page === 'members') { location.replace(PAGES.members); return; }

  window.STAFF_WEB = {
    api: api,
    session: function() { return session; },
    /** Opens another staff page, or signs out ({ signout: '1' }). */
    open: function(fields, target) {
      fields = fields || {};
      if (String(fields.signout || '') === '1') {
        const done = function() { forget(); location.replace('./'); };
        api({ api: 'signout', session: session }).then(done, done);
        return;
      }
      const url = PAGES[String(fields.page || 'admin')] || PAGES.admin;
      if (target === '_blank') window.open(url, '_blank', 'noopener');
      else location.href = url;
    }
  };

  /** Works like Google's google.script.run, for the one function the staff pages call. */
  function runner(ok, fail, user) {
    return new Proxy({}, {
      get: function(target, name) {
        if (name === 'withSuccessHandler') return function(f) { return runner(f, fail, user); };
        if (name === 'withFailureHandler') return function(f) { return runner(ok, f, user); };
        if (name === 'withUserObject') return function(u) { return runner(ok, fail, u); };
        if (typeof name !== 'string') return undefined;
        return function() {
          const args = Array.prototype.slice.call(arguments);
          const request = name === 'staffCall'
            ? { api: 'call', session: args[0], fn: args[1], args: args[2] || [] }
            : { api: 'call', session: session, fn: name, args: args };
          api(request).then(function(answer) {
            if (ok) ok(answer.result, user);
          }, function(err) {
            if (/sign-in has run out/i.test(err.message)) { toSignIn(); return; }
            if (fail) fail(err, user);
            else console.error(err);
          });
        };
      }
    });
  }

  window.google = window.google || {};
  window.google.script = {
    run: runner(null, null, undefined),
    history: { replace: function() {}, push: function() {}, setChangeHandler: function() {} },
    host: { close: function() {}, setHeight: function() {}, setWidth: function() {} }
  };
})();
