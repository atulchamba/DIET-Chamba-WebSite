'use strict';
/*
 * Staff sign-in with Google, in the same window.
 *
 * The button goes to Google's own sign-in page and Google comes back to this page with an ID
 * token that names the chosen account (OpenID Connect "implicit" flow: the token is in the part
 * of the address after #, which is never sent to a web server). The token is posted to the
 * website's Apps Script, which checks it with Google (StaffSignIn.gs) and opens the staff area.
 *
 * Until 25 Dec 2026 this page used Google's ready-made button, which opens a second window. In
 * the installed Android app that window could lose touch with this page and stay blank.
 *
 * Google's account chooser works with any number of signed-in accounts, unlike pages that run
 * "as the user" on script.google.com ("Sorry, unable to open the file at this time").
 */
const SIGNIN = {
  // OAuth client ID ("Web application"). Must match WEBSITE_CLIENT_ID in apps-script/StaffSignIn.gs.
  CLIENT_ID: '814788508853-om5m6u8ckok5ncdmj2b9mar91u418qlm.apps.googleusercontent.com',
  // This page. Must be listed, exactly like this, under "Authorised redirect URIs" of that client.
  RETURN_URL: 'https://atulchamba.github.io/DIET-Chamba-WebSite/staff.html',
  GOOGLE_URL: 'https://accounts.google.com/o/oauth2/v2/auth',
  // The website's Apps Script web app (runs as the website owner; websiteApi_ checks the token).
  APP_URL: 'https://script.google.com/macros/s/AKfycbwB2rDUAMR5ONnpwNdgiE5Jr6ok-08Ypo_eV1PlsrAzHpPRcyENtN0wGoZQpcHjLbJk/exec',
  // The older sign-in page (a small Apps Script project that runs as the person).
  OLD_URL: 'https://script.google.com/macros/s/AKfycbyRS9mAg_W7Ac2gi6Qs5QJRZjiV6BQhAIJCIu4UoX4sxTNimr75HXxBBpgjNfMuafEF4Q/exec',
  WAIT_MS: 45000,                    // how long to wait for the server before offering "Try again"
  RETURN_MS: 15 * 60 * 1000,         // how long a trip to Google may take
  SESSION_MS: (6 * 60 - 5) * 60000   // the server keeps a sign-in 6 hours after its last use
};

(function() {
  const STORE = 'dietStaff';          // { session, page, email, seen }: this device's sign-in
  const HINT = 'dietStaffHint';       // email whose sign-in ran out, offered as "Continue as ..."
  const TRIP = 'dietStaffTrip';       // { state, nonce, at } while the person is at Google
  const FIRST = 'dietStaffFirst';     // the first page's data, picked up by staff-api.js
  const OPEN = 'dietStaffOpen';        // { id, at }: the document of a shared link, opened by ViewerUi.html
  const LISTS = 'dietStaffLists';      // the lists shown last (staff-api.js): only for the sign-in they came with
  const PAGES = { admin: 'admin.html', members: 'staff-area.html' };

  const button = document.getElementById('gbutton');
  const label = document.getElementById('gbuttonText');
  const other = document.getElementById('otherAccount');
  const retry = document.getElementById('retry');

  function msg(text, busy) {
    const el = document.getElementById('signinMsg');
    el.textContent = text || '';
    el.classList.toggle('busy', !!busy);
  }
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function drop(key) {
    try { localStorage.removeItem(key); } catch (e) { /* nothing saved */ }
  }
  function random() {
    return Array.from(crypto.getRandomValues(new Uint8Array(24)), function(b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }

  document.getElementById('oldSignin').href = SIGNIN.OLD_URL;

  // Google refuses sign-in inside apps' own browsers (Facebook, Instagram, some WhatsApp and
  // Telegram views, Android WebViews: "403 disallowed_useragent"). Say how to get out of them.
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|; wv\)|WebView/i.test(navigator.userAgent || '')) {
    document.getElementById('signinText').textContent =
      'This page is open inside another app, where Google does not allow signing in. ' +
      'Tap ⋮ (or …) and choose "Open in Chrome" or "Open in browser", then sign in there.';
  }

  /* ---------------- going to Google ---------------- */

  let hint = '';

  function showButton() {
    label.textContent = hint ? 'Continue as ' + hint : 'Sign in with Google';
    other.hidden = !hint;
    button.disabled = false;
    button.hidden = false;
    retry.hidden = true;
  }

  function goToGoogle(email) {
    const trip = { state: random(), nonce: random(), at: Date.now() };
    if (!write(TRIP, trip)) {
      msg('This browser is not letting the website save your sign-in. Turn off private browsing or allow site data, then try again.');
      return;
    }
    button.disabled = true;
    msg('Opening Google…', true);
    const q = new URLSearchParams({
      client_id: SIGNIN.CLIENT_ID,
      redirect_uri: SIGNIN.RETURN_URL,
      response_type: 'id_token',
      scope: 'openid email',
      state: trip.state,
      nonce: trip.nonce
    });
    // With the last email Google can skip its account list; otherwise always show the list.
    if (email) q.set('login_hint', email);
    else q.set('prompt', 'select_account');
    location.assign(SIGNIN.GOOGLE_URL + '?' + q.toString());
  }

  /**
   * Fetches the staff pages while the person is still choosing an account, so that the one they
   * need is already on the device when the server answers. (sw.js keeps this to a fresh copy.)
   */
  function getPagesReady() {
    Object.keys(PAGES).forEach(function(k) { fetch(PAGES[k]).catch(function() { /* only a help */ }); });
  }

  button.addEventListener('click', function() { goToGoogle(hint); });
  other.addEventListener('click', function() { goToGoogle(''); });
  // Back from Google's page can show this page again exactly as it was left.
  window.addEventListener('pageshow', function(event) {
    if (event.persisted) { msg(''); showButton(); }
  });

  /* ---------------- coming back from Google ---------------- */

  /** What the token says (not trusted here: the server checks it with Google). */
  function claims(token) {
    try {
      const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(part)) || {};
    } catch (e) {
      return {};
    }
  }

  /** The ID token Google came back with, '' when this is an ordinary visit or it went wrong. */
  function tokenFromGoogle() {
    if (!/[#&](id_token|error)=/.test(location.hash)) return '';
    const back = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname);   // keep the token out of the address and history
    const trip = read(TRIP);
    drop(TRIP);
    if (back.get('error')) {
      msg(back.get('error') === 'access_denied' ? 'The sign-in was cancelled. Press the button to try again.'
        : 'Google did not complete the sign-in. Please try again.');
      return '';
    }
    // Only an answer to a sign-in started on this device a short while ago is accepted.
    const token = back.get('id_token') || '';
    if (!trip || back.get('state') !== trip.state || Date.now() - trip.at > SIGNIN.RETURN_MS ||
        claims(token).nonce !== trip.nonce) {
      msg('That sign-in took too long or was started somewhere else. Please press the button again.');
      return '';
    }
    return token;
  }

  /** Asks the server; when Google is too busy to answer, once more after a few seconds. */
  function ask(idToken) {
    return askOnce(idToken).catch(function(err) {
      if (!(err instanceof SyntaxError)) throw err;   // SyntaxError: Google's own page came instead of an answer
      return new Promise(function(done) { setTimeout(done, 2000 + Math.random() * 3000); }).then(function() { return askOnce(idToken); });
    });
  }

  /** One request to the server, given up after WAIT_MS. */
  function askOnce(idToken) {
    const stop = new AbortController();
    const timer = setTimeout(function() { stop.abort(); }, SIGNIN.WAIT_MS);
    return fetch(SIGNIN.APP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // no CORS preflight
      // first: send the first page's data with the answer, which saves a second trip.
      body: JSON.stringify({ api: 'signin', id_token: idToken, first: true }),
      credentials: 'omit',
      signal: stop.signal
    }).then(function(res) { return res.text(); }).then(function(text) {
      clearTimeout(timer);
      return JSON.parse(text);
    }, function(err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function openStaffArea(idToken) {
    button.hidden = true;
    other.hidden = true;
    retry.hidden = true;
    msg('Checking your account and opening the users’ area…', true);
    getPagesReady();   // no download when they came a few minutes ago
    ask(idToken).then(function(answer) {
      if (!answer || answer.ok !== true) {
        // The server said no (not registered, or Google's token has run out): start afresh.
        hint = '';
        showButton();
        msg((answer && answer.error) || 'Could not sign you in. Please try again.');
        return;
      }
      if (!write(STORE, { session: answer.session, page: answer.page, email: answer.email, seen: Date.now() })) {
        showButton();
        msg('This browser is not letting the website save your sign-in. Allow site data for this website, then try again.');
        return;
      }
      drop(HINT);
      drop(LISTS);
      try {
        sessionStorage.removeItem(FIRST);
        if (Array.isArray(answer.first)) {
          sessionStorage.setItem(FIRST, JSON.stringify({ session: answer.session, at: Date.now(), answers: answer.first }));
        }
      } catch (e) { /* too big or not allowed: the page asks the server itself */ }
      location.replace(PAGES[answer.page] || PAGES.members);
    }, function() {
      msg('The server did not answer. Check the internet connection and press "Try again". You do not need to choose your account again.');
      retry.hidden = false;
      retry.onclick = function() { openStaffArea(idToken); };
    });
  }

  /* ---------------- start ---------------- */

  drop(HINT + 'Page');   // no longer used
  // A shared link names a document. It is kept while the person is at Google; the server decides
  // whether this person may open it.
  const shared = /[?&]open=([\w-]{10,100})(?:&|$)/.exec(location.search);
  if (shared) {
    write(OPEN, { id: shared[1], at: Date.now() });
    document.getElementById('signinText').textContent += ' The document that was shared with you opens after you sign in.';
  }
  const token = tokenFromGoogle();
  if (token) { openStaffArea(token); return; }

  // "Switch account" in the staff area comes here with ?switch=1: forget this device's sign-in.
  if (/[?&]switch=1/.test(location.search)) {
    drop(STORE);
    drop(LISTS);
    drop(HINT);
  } else {
    const saved = read(STORE);
    if (saved && /^[a-f0-9]{64}$/.test(String(saved.session || '')) && PAGES[saved.page]) {
      // A sign-in that has run out is not tried first: that only made people wait.
      if (!saved.seen || Date.now() - saved.seen < SIGNIN.SESSION_MS) {
        location.replace(PAGES[saved.page]);
        return;
      }
      drop(STORE);
      drop(LISTS);
      if (saved.email) write(HINT, saved.email);
    }
    hint = String(read(HINT) || '');
  }
  showButton();
  getPagesReady();
})();
