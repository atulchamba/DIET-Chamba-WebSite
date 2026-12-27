#!/usr/bin/env node
'use strict';
/*
 * Makes the website's staff pages from the Apps Script pages, so there is one source to edit:
 *   apps-script/Admin.html   -> admin.html       (Administration)
 *   apps-script/Members.html -> staff-area.html  (Staff area)
 * It puts in the included files (Theme, LettersUi, UploadUi ...), replaces the few <?= ?> template parts with
 * their website versions and loads staff-api.js, which sends the pages' server calls to the
 * Apps Script as JSON. Run after changing any of those Apps Script pages:
 *   node tools/build-staff-pages.js            (writes the files)
 *   node tools/build-staff-pages.js --check    (fails if they are out of date; used by GitHub)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'apps-script');
const VERSION = '4';   // change with ?v= in sw.js when staff-api.js changes
const PAGES = [
  { from: 'Admin.html', to: 'admin.html', page: 'admin' },
  { from: 'Members.html', to: 'staff-area.html', page: 'members' }
];

// Same rules as staff.html, plus the Apps Script (and Google's answer host) for the JSON calls.
// The pages keep their inline scripts and styles, as on Apps Script. Documents open on Drive.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",   // Excel reader for the directory upload
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://script.google.com https://script.googleusercontent.com",
  "frame-src 'self' https://drive.google.com https://docs.google.com blob:",   // 'self': the preview in Edit website
  "form-action 'self' https://script.google.com",
  "base-uri 'none'",
  "object-src 'none'"
].join('; ');

const FONT = '<style>@font-face{font-family:"Inter";font-style:normal;font-weight:400 700;font-display:swap;' +
  'src:url(fonts/inter-latin.woff2) format("woff2")}</style>';

function read(name) {
  return fs.readFileSync(path.join(SRC, name), 'utf8');
}

function replaceOnce(text, from, to, where) {
  const count = text.split(from).length - 1;
  if (count !== 1) throw new Error(where + ': expected "' + from + '" once, found ' + count + ' times');
  return text.split(from).join(to);
}

function build(p) {
  let html = read(p.from);
  const where = p.from;

  // include_('Theme'), include_('LettersUi'), include_('UploadUi') ...
  html = html.replace(/<\?!=\s*include_\('(\w+)'\)\s*\?>/g, (m, name) => read(name + '.html'));

  // Google Fonts are not allowed by the website's rules: use the website's own copy of Inter.
  html = html
    .replace(/<link rel="preconnect" href="https:\/\/fonts\.g(oogleapis|static)\.com"( crossorigin)?>\n?/g, '')
    .replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/[^"]*">/, FONT);

  // The template parts.
  html = replaceOnce(html, "<?!= JSON.stringify(String(session || '')) ?>",
    "(window.STAFF_WEB ? window.STAFF_WEB.session() : '')", where);
  html = replaceOnce(html, "<?!= JSON.stringify(String(staffUrl || '')) ?>", "'website'", where);
  html = replaceOnce(html, '<?= switchUrl ?>', 'staff.html?switch=1', where);

  // Head: the website's rules, theme colour, icons, and staff-api.js before any page script.
  html = replaceOnce(html, '<head>\n', '<head>\n' +
    '  <!-- Made by tools/build-staff-pages.js from apps-script/' + p.from + '. Do not edit: edit that file and run the tool. -->\n' +
    '  <meta charset="utf-8">\n' +
    '  <meta http-equiv="Content-Security-Policy" content="' + CSP + '">\n' +
    '  <meta name="robots" content="noindex">\n' +
    '  <meta name="theme-color" content="#173b5f">\n' +
    '  <link rel="manifest" href="manifest.webmanifest">\n' +
    '  <link rel="icon" type="image/png" sizes="32x32" href="icons/favicon-32.png">\n' +
    '  <title>' + (p.page === 'admin' ? 'DIET Chamba | Administration' : 'DIET Chamba | Users’ area') + '</title>\n' +
    '  <script>window.STAFF_PAGE = ' + JSON.stringify(p.page) + ';</script>\n' +
    '  <script src="staff-api.js?v=' + VERSION + '"></script>\n', where);

  // Links to the website itself stay inside the installed app.
  html = html.split('https://atulchamba.github.io/DIET-Chamba-WebSite/').join('./');

  const left = html.match(/<\?[\s\S]*?\?>/);
  if (left) throw new Error(where + ': template part left over: ' + left[0].slice(0, 80));
  // Its version, by which an open page notices that a newer one is live (staff-api.js).
  const version = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12);
  return replaceOnce(html, '  <meta name="robots" content="noindex">\n', '  <meta name="robots" content="noindex">\n  <meta name="page-version" content="' + version + '">\n', where);
}

const check = process.argv.includes('--check');
let stale = [];
for (const p of PAGES) {
  const html = build(p);
  const out = path.join(ROOT, p.to);
  const old = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (html === old) continue;
  if (check) stale.push(p.to);
  else { fs.writeFileSync(out, html); console.log('Wrote ' + p.to); }
}
if (stale.length) {
  console.error('Out of date: ' + stale.join(', ') + '. Run: node tools/build-staff-pages.js');
  process.exit(1);
}
