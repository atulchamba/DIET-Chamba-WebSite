const fs = require('fs'),
  path = require('path');
const { chromium } = require('playwright');
const REPO = path.join(__dirname, '..'),
  BASE = 'https://atulchamba.github.io/DIET-Chamba-WebSite/';
const MT = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  png: 'image/png',
  jpg: 'image/jpeg',
  woff2: 'font/woff2',
  webmanifest: 'application/json',
};
/**
 * The website in a real browser (Chromium), with every address answered here: the website's own files
 * from this folder, Google's sign-in page and the Apps Script server from google.js. Nothing reaches
 * the internet; other addresses that a page tries to open are listed in S.blocked.
 */
exports.BASE = BASE;
exports.launch = () => chromium.launch({ args: ['--no-sandbox'] });
exports.context = async (b, W, o = {}) => {
  const phone = o.phone !== false;
  const c = await b.newContext({
    viewport: phone ? { width: 360, height: 740 } : { width: 1280, height: 800 },
    isMobile: phone,
    hasTouch: phone,
    colorScheme: o.dark ? 'dark' : 'light',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    serviceWorkers: 'block',
    acceptDownloads: true,
  });
  const S = (c.S = { email: o.email, slow: o.slow || 0, errs: [], calls: [], blocked: [], offline: false });
  await c.route('**/*', async r => {
    const q = r.request(),
      u = new URL(q.url());
    if (u.href.startsWith(BASE)) {
      let p = u.pathname.slice(new URL(BASE).pathname.length) || 'index.html';
      p = path.join(REPO, p);
      if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) {
        S.errs.push('404 ' + u.pathname);
        return r.fulfill({ status: 404, body: 'x' });
      }
      if (S.page && /\.html$/.test(p)) return r.fulfill({ body: S.page(fs.readFileSync(p, 'utf8')), contentType: 'text/html' });   // another version of the page
      return r.fulfill({ body: fs.readFileSync(p), contentType: MT[p.split('.').pop()] || 'application/octet-stream' });
    }
    if (u.host === 'accounts.google.com') {
      const P = u.searchParams,
        j = x => Buffer.from(JSON.stringify(x)).toString('base64url');
      const tok = [
        j({ alg: 'x' }),
        j({
          iss: 'https://accounts.google.com',
          aud: P.get('client_id'),
          exp: String(Math.floor(Date.now() / 1000) + 3600),
          iat: String(Math.floor(Date.now() / 1000)),
          email: S.email,
          email_verified: 'true',
          nonce: P.get('nonce'),
          sub: '1',
        }),
        's',
      ].join('.');
      return r.fulfill({ status: 302, headers: { location: P.get('redirect_uri') + '#id_token=' + tok + '&state=' + P.get('state') } });
    }
    if (u.host === 'script.google.com') {
      if (S.offline) return r.abort();
      // Google has too many requests: its own page instead of an answer (busy: how many times, and for what).
      if (S.busy && S.busy.times > 0 && S.busy.fn.test(q.postData() || '')) {
        S.busy.times--;
        S.busy.seen = (S.busy.seen || 0) + 1;
        return r.fulfill({ body: '<!DOCTYPE html><title>Error</title>', contentType: 'text/html', headers: { 'access-control-allow-origin': '*' } });
      }
      if (S.slow) await new Promise(k => setTimeout(k, S.slow));
      const H = { 'access-control-allow-origin': '*' };
      let t;
      if (q.method() === 'POST') {
        const body = q.postData();
        let j = {};
        try {
          j = JSON.parse(body);
        } catch (e) {}
        t = W.post(body);
        t = typeof t === 'string' ? t : t && t.getContent ? t.getContent() : JSON.stringify(t);
        if (S.oldPages) t = String(t).replace(/"newSheets":true/g, '"newSheets":false');   // the pages before SetupUi.html, whose server functions stay in use
        let a = {};
        try {
          a = JSON.parse(t);
        } catch (e) {}
        S.calls.push({ fn: j.fn || j.api, ok: a.ok, error: a.error, args: j.args && JSON.stringify(j.args).slice(0, 300) });
      } else {
        const x = W.run('doGet', [{ parameter: Object.fromEntries(u.searchParams) }]);
        t = x && x.getContent ? x.getContent() : '<html>' + '</html>';
        S.calls.push({ fn: 'GET ' + u.search });
      }
      return r.fulfill({ body: t, contentType: 'application/json', headers: H });
    }
    if (u.protocol === 'blob:' || u.protocol === 'data:') return r.continue();
    S.blocked.push(u.href);
    if (u.host === 'cdn.jsdelivr.net') {
      // The Excel reader is the real one, from node_modules.
      const own = /npm\/xlsx@/.test(u.pathname) && fs.readFileSync(require.resolve('xlsx/dist/xlsx.full.min.js'));
      return r.fulfill({ body: own || '', contentType: 'text/javascript' });
    }
    return r.fulfill({ body: '<title>outside</title>', contentType: 'text/html' });
  });
  return c;
};
exports.watch = (p, S) => {
  p.on('pageerror', e => S.errs.push('JS ' + e.message + ' ' + String(e.stack).split('\n')[1]));
  p.on('console', m => {
    if (m.type() === 'error') S.errs.push('CON ' + m.text());
  });
  S.dialogs = [];
  p.on('dialog', async d => {
    S.dialogs.push(d.type() + ': ' + d.message());
    await d.dismiss().catch(() => {});
  });
};
exports.signin = async p => {
  await p.goto(BASE + 'staff.html');
  await p.click('#gbutton');
  await p.waitForURL(/(admin|staff-area)\.html/, { timeout: 15000 });
  await p.waitForFunction(() => document.querySelector('#menu') && !/Verifying|Loading/.test(document.body.innerText), null, { timeout: 15000 });
  await p.waitForTimeout(150);
};
