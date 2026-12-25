'use strict';
/*
 * Staff sign-in with Google's own "Sign in with Google" button (Google Identity Services).
 * Google's account chooser works with any number of signed-in accounts, unlike pages that run
 * "as the user" on script.google.com ("Sorry, unable to open the file at this time").
 * The button gives an ID token that names the chosen account; the token is posted to the
 * website's Apps Script, which checks it with Google (StaffSignIn.gs) and opens the staff area.
 */
const SIGNIN = {
  // OAuth client ID ("Web application", authorised JavaScript origin https://atulchamba.github.io).
  // Must match WEBSITE_CLIENT_ID in apps-script/StaffSignIn.gs. Empty = use the older sign-in page.
  CLIENT_ID: '814788508853-om5m6u8ckok5ncdmj2b9mar91u418qlm.apps.googleusercontent.com',
  // The website's Apps Script web app (runs as the website owner; doPost checks the token).
  APP_URL: 'https://script.google.com/macros/s/AKfycbwB2rDUAMR5ONnpwNdgiE5Jr6ok-08Ypo_eV1PlsrAzHpPRcyENtN0wGoZQpcHjLbJk/exec',
  // The older sign-in page (a small Apps Script project that runs as the person).
  OLD_URL: 'https://script.google.com/macros/s/AKfycbyRS9mAg_W7Ac2gi6Qs5QJRZjiV6BQhAIJCIu4UoX4sxTNimr75HXxBBpgjNfMuafEF4Q/exec'
};

(function() {
  const msg = function(text) { document.getElementById('signinMsg').textContent = text || ''; };
  document.getElementById('oldSignin').href = SIGNIN.OLD_URL;
  if (!SIGNIN.CLIENT_ID) { location.replace(SIGNIN.OLD_URL); return; }

  // Google refuses sign-in inside apps' own browsers (Facebook, Instagram, some WhatsApp and
  // Telegram views, Android WebViews: "403 disallowed_useragent"). Say how to get out of them.
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|; wv\)|WebView/i.test(navigator.userAgent || '')) {
    document.getElementById('signinText').textContent =
      'This page is open inside another app, where Google does not allow signing in. ' +
      'Tap ⋮ (or …) and choose "Open in Chrome" or "Open in browser", then sign in there.';
  }

  // "Switch account" in the staff area comes here with ?switch=1: do not pick the last account.
  const switching = /[?&]switch=1/.test(location.search);

  /*
   * The staff pages now live on this website (admin.html, staff-area.html), so they open full
   * screen in the installed app. The token goes to the Apps Script as JSON (websiteApi_ in
   * apps-script/StaffSignIn.gs), which answers with a sign-in session and the page to open.
   * If that fails because the server has not been updated yet, the older pages on
   * script.google.com open instead (postToOldPages).
   */
  const STORE = 'dietStaff';
  const PAGES = { admin: 'admin.html', members: 'staff-area.html' };

  // "Switch account" forgets this device's sign-in; otherwise a live one opens straight away.
  if (switching) {
    try { localStorage.removeItem(STORE); } catch (e) { /* nothing saved */ }
  } else {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { saved = null; }
    if (saved && /^[a-f0-9]{64}$/.test(String(saved.session || '')) && PAGES[saved.page]) {
      location.replace(PAGES[saved.page]);
      return;
    }
  }

  function post(idToken) {
    msg('Opening the staff area…');
    fetch(SIGNIN.APP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // no CORS preflight
      body: JSON.stringify({ api: 'signin', id_token: idToken }),
      credentials: 'omit'
    }).then(function(res) { return res.text(); }).then(function(text) {
      let answer = null;
      try { answer = JSON.parse(text); } catch (e) { answer = null; }
      if (!answer) { postToOldPages(idToken); return; }   // server not updated yet
      if (answer.ok !== true) { msg(answer.error || 'Could not sign you in. Please try again.'); return; }
      try {
        localStorage.setItem(STORE, JSON.stringify({ session: answer.session, page: answer.page, email: answer.email }));
      } catch (e) { postToOldPages(idToken); return; }
      location.replace(PAGES[answer.page] || PAGES.members);
    }).catch(function() {
      postToOldPages(idToken);
    });
  }

  /** The older staff pages on script.google.com (they open with Chrome's address bar). */
  function postToOldPages(idToken) {
    const form = document.createElement('form');
    form.method = 'post';
    form.action = SIGNIN.APP_URL;
    form.target = '_top';
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = 'id_token';
    field.value = idToken;
    form.appendChild(field);
    const via = document.createElement('input');
    via.type = 'hidden';
    via.name = 'via';
    via.value = 'website';
    form.appendChild(via);
    document.body.appendChild(form);
    form.submit();
  }

  function start() {
    const id = window.google && google.accounts && google.accounts.id;
    if (!id) { msg('Google sign-in could not load. Check the internet connection, or use the other sign-in page below.'); return; }
    id.initialize({
      client_id: SIGNIN.CLIENT_ID,
      callback: function(response) {
        if (response && response.credential) post(response.credential);
        else msg('Google did not complete the sign-in. Please try again.');
      },
      auto_select: false,
      cancel_on_tap_outside: true,
      ux_mode: 'popup',
      itp_support: true
    });
    if (switching) id.disableAutoSelect();
    id.renderButton(document.getElementById('gbutton'), {
      type: 'standard', theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill',
      width: Math.min(320, document.getElementById('gbutton').clientWidth || 320)
    });
  }

  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.onload = start;
  s.onerror = function() { msg('Google sign-in could not load. Check the internet connection, or use the other sign-in page below.'); };
  document.head.appendChild(s);
})();
