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
  // Shared with staff.js: this device's sign-in { session, page, email, seen }, the email to offer
  // when it runs out, and the first page's data that came with the sign-in.
  const STORE = 'dietStaff';
  const HINT = 'dietStaffHint';
  const FIRST = 'dietStaffFirst';
  const LISTS = 'dietStaffLists';   // { session, at, lists: { fn: text } }: the lists shown last, for the next opening
  const KEPT = ['getAdminPage', 'getMembersPageData', 'getMyLetters'];
  const SESSION_MS = (6 * 60 - 5) * 60000;   // the server keeps a sign-in 6 hours after its last use
  const PAGES = { admin: 'admin.html', members: 'staff-area.html' };

  function saved() {
    try { return JSON.parse(localStorage.getItem(STORE) || 'null') || {}; } catch (e) { return {}; }
  }
  function forget() {
    try { localStorage.removeItem(LISTS); localStorage.removeItem(STORE); } catch (e) { /* nothing saved */ }
  }
  /** The sign-in has run out: the sign-in page offers the same account again. */
  function toSignIn() {
    const email = saved().email;
    forget();
    try { if (email) localStorage.setItem(HINT, JSON.stringify(email)); } catch (e) { /* only a help */ }
    location.replace('staff.html');
  }

  /** Sends one request to the Apps Script and returns its answer (or throws a plain message). */
  let waiting = 0;   // requests on their way: the page is not loaded again meanwhile (newestPage)
  function api(request) {
    waiting++;
    const done = function() { waiting--; };
    const answer = ask(request);
    answer.then(done, done);
    return answer;
  }
  // Google runs only 30 requests of the website at the same moment and refuses the rest. What only
  // reads is asked again, twice, after a wait that differs from phone to phone. A save never is: it
  // may have been done although its answer was lost.
  const READS = ['readLists', 'getAdminData', 'getAdminPage', 'getAdminPeople', 'getMembersPageData', 'getMyLetters', 'getDirectoryData', 'getSchoolGroups', 'getForwardTo', 'openDocument'];
  function ask(request, tries) {
    tries = tries || 0;
    return send(request).catch(function(err) {
      const again = err.noAnswer && tries < (err.noAnswer === 'busy' ? 2 : 1) && READS.indexOf(request.fn) !== -1 && navigator.onLine !== false;
      if (!again) throw err;
      return new Promise(function(done) { setTimeout(done, (tries ? 5000 : 1500) * (1 + Math.random())); })
        .then(function() { return ask(request, tries + 1); });
    });
  }
  function noAnswer(kind, text) {
    const err = new Error(text);
    err.noAnswer = kind;
    return err;
  }
  function send(request) {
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
      throw noAnswer('lost', 'Could not reach the server. Check the internet connection and try again.');
    }).then(function(text) {
      let answer;
      try { answer = JSON.parse(text); } catch (e) {
        throw noAnswer('busy', 'The server is being updated. Please try again in a few minutes.');
      }
      if (!answer || answer.ok !== true) throw new Error((answer && answer.error) || 'Something went wrong.');
      return answer;
    });
  }

  const session = String(saved().session || '');
  if (!/^[a-f0-9]{64}$/.test(session)) { toSignIn(); return; }
  if (saved().seen && Date.now() - saved().seen > SESSION_MS) { toSignIn(); return; }

  /** Notes that the server has just accepted this sign-in, which keeps it alive 6 more hours. */
  function noteSeen() {
    const s = saved();
    if (s.session !== session) return;   // signed out or switched account in another tab
    s.seen = Date.now();
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { /* only a help */ }
  }

  // The data that came with the sign-in (staff.js), used once, for this page's first requests.
  let first = null;
  try {
    first = JSON.parse(sessionStorage.getItem(FIRST) || 'null');
    sessionStorage.removeItem(FIRST);
  } catch (e) { first = null; }
  if (!first || first.session !== session || Date.now() - first.at > 60000) first = null;
  const ready = first && Array.isArray(first.answers) ? first.answers : [];

  /*
   * The lists of last time (user, 1 Jan 2027: the app is slow; chose "Fixes and last seen lists"). Opening the app
   * shows the lists that were on the screen last time at once, and reads them again straight away (StaffFresh,
   * LettersUi.html). They are kept on this device only while this sign-in lasts: signing out, switching account or a
   * sign-in that has run out erases them, and so does a server that no longer lets the person in. Opening a document
   * and every button still go to the server, which checks the person's rights.
   */
  const old = {};        // the lists on the screen that are from last time
  let kept = null;
  let shut = false;      // the server refused the page: nothing is kept any more
  try { kept = JSON.parse(localStorage.getItem(LISTS) || 'null'); } catch (e) { kept = null; }
  if (kept && (kept.session !== session || !kept.lists)) { kept = null; eraseLists(); }
  const last = kept ? Object.assign({}, kept.lists) : {};
  const lastAt = kept ? kept.at : 0;
  function eraseLists() {
    kept = null;
    try { localStorage.removeItem(LISTS); } catch (e) { /* nothing saved */ }
  }
  function keep(fn, result) {
    delete last[fn];     // newer than last time
    if (KEPT.indexOf(fn) === -1 || !result || shut || saved().session !== session) return;   // signed out meanwhile
    delete old[fn];
    kept = kept || { session: session, lists: {} };
    kept.at = Date.now();
    kept.lists[fn] = JSON.stringify(result);   // as text: the page goes on working with the list itself
    try { localStorage.setItem(LISTS, JSON.stringify(kept)); } catch (e) { eraseLists(); }   // too big: nothing is kept
    sayOld();
  }
  /** Says at the top that the lists are from last time, until they have been read again. */
  function sayOld(text) {
    let box = document.getElementById('oldLists');
    if (!Object.keys(old).length) { if (box) box.remove(); return; }
    if (!document.body) return;
    if (!box) {
      box = document.createElement('div');
      box.id = 'oldLists';
      box.className = 'oldlists';
      box.setAttribute('role', 'status');
      document.body.appendChild(box);
    }
    box.textContent = text || 'Updating…';
  }

  /** One server function: from the data that came with the sign-in, or the list of last time, when it is there; else the server. */
  function call(request) {
    const fn = request.fn;
    const i = request.args.length ? -1 : ready.findIndex(function(a) { return a.fn === fn; });
    if (i !== -1) {
      const result = ready.splice(i, 1)[0].result;
      keep(fn, result);
      return Promise.resolve({ ok: true, result: result });
    }
    if (!request.args.length && last[fn]) {
      const result = JSON.parse(last[fn]);
      delete last[fn];
      old[fn] = true;
      setTimeout(sayOld, 0);
      return Promise.resolve({ ok: true, result: result });
    }
    return api(request).catch(function(err) {
      // The pages go live a little before the server: one that does not know getAdminPage yet.
      if (fn === 'getAdminPage' && /^Unknown action/.test(err.message)) return api(Object.assign({}, request, { fn: 'getAdminData' }));
      throw err;
    }).then(function(answer) {
      noteSeen();
      if (fn === 'readLists') {
        const names = request.args[0] || [];
        const answers = answer.result.answers || [];
        if (answers.some(function(a, n) { return a.error && old[names[n]]; })) { refused(); return new Promise(function() {}); }
        answers.forEach(function(a, n) { if (!a.error) keep(names[n], a.result); });
      } else if (KEPT.indexOf(fn) !== -1) keep(fn, answer.result);
      return answer;
    }, function(err) {
      if (!err.noAnswer && (fn === 'getAdminPage' || fn === 'getMembersPageData')) { shut = true; eraseLists(); }
      if (old[fn] || (fn === 'readLists' && Object.keys(old).length)) {
        if (err.noAnswer) {
          const t = new Date(lastAt);
          sayOld((err.noAnswer === 'lost' ? 'No internet.' : 'The website is not answering.') + ' These are the lists of ' +
            t.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + '.');
        } else if (!/^Unknown (action|list)|sign-in has run out/i.test(err.message)) { refused(); return new Promise(function() {}); }
      }
      throw err;
    });
  }
  /** The server no longer gives this person the lists that show: they go, and the page opens afresh and says why. */
  function refused() {
    eraseLists();
    location.reload();
  }

  // Staff without a role have the Staff area only.
  if (window.STAFF_PAGE === 'admin' && saved().page === 'members') { location.replace(PAGES.members); return; }

  window.STAFF_WEB = {
    api: api,
    session: function() { return session; },
    /** True while a list on the screen is the one of last time. */
    oldLists: function() { return Object.keys(old).length > 0; },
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
          call(request).then(function(answer) {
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

  /*
   * The newest page (27 Dec 2026). A phone may use its own copy of the page for 10 minutes, and an app that comes
   * back from the background shows the page as it was, so a change that was put live did not appear. The page
   * asks the website which version is the newest, and loads itself again when nothing is open, typed or being sent.
   */
  (function newestPage() {
    const mine = (document.querySelector('meta[name="page-version"]') || {}).content;
    if (!mine) return;
    const SEEN = 'dietStaffNewest';   // the versions this window had or was loaded again for: never twice, and never back
    const seen = function() { try { return JSON.parse(sessionStorage.getItem(SEEN) || '[]'); } catch (e) { return []; } };
    const note = function(v) { sessionStorage.setItem(SEEN, JSON.stringify(seen().filter(function(x) { return x !== v; }).concat(v).slice(-20))); };
    try { note(mine); } catch (e) { return; }
    const typed = new Set();
    document.addEventListener('input', function(ev) { typed.add(ev.target); }, true);
    const shown = function(el) { return el.isConnected && el.getClientRects().length > 0; };
    const busy = function() {
      return waiting > 0 || !!document.querySelector('dialog[open]') ||
        Array.from(document.querySelectorAll('[contenteditable="true"]')).some(shown) ||
        Array.from(typed).some(function(el) { return shown(el) && (el.type === 'checkbox' || el.type === 'radio' || !!el.value); });
    };
    let newer = '', asked = 0;
    const load = function() {
      if (!newer || document.hidden || busy()) return;
      note(newer);
      location.reload();
    };
    const look = function() {
      if (document.hidden || newer || Date.now() - asked < 60000) { load(); return; }
      asked = Date.now();
      // 'no-cache': the browser asks whether its copy is still the newest; unchanged, nothing is downloaded.
      fetch(PAGES[window.STAFF_PAGE] || PAGES.members, { cache: 'no-cache' }).then(function(res) { return res.ok ? res.text() : ''; }).then(function(html) {
        const now = (html.slice(0, 5000).match(/<meta name="page-version" content="(\w+)">/) || [])[1];
        if (now && seen().indexOf(now) === -1) { newer = now; load(); }
      }).catch(function() { /* no internet: asked again later */ });
    };
    setTimeout(look, 3000);
    document.addEventListener('visibilitychange', function() { if (!document.hidden) setTimeout(look, 300); });
    setInterval(function() { if (newer || Date.now() - asked > 10 * 60000) look(); }, 15000);
  })();

  window.google = window.google || {};
  window.google.script = {
    run: runner(null, null, undefined),
    history: { replace: function() {}, push: function() {}, setChangeHandler: function() {} },
    host: { close: function() {}, setHeight: function() {}, setWidth: function() {} }
  };
})();
