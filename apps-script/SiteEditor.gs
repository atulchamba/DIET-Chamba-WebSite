/**
 * DIET Chamba WebSite - the public website's pages and menu (user, 25 Dec 2026: "how do i edit the
 * text or navigation in site without claude")
 *
 * Administrators change them in Administration > Edit website (SiteEditorUi.html). Every Save makes a
 * new file in a Drive folder that only the website owner can open; earlier files are kept, so a
 * mistake can be put right. The public website asks doGet (?action=site) for the last saved pages.
 * Until the first Save, and whenever this script cannot be reached, it shows its own copy (pages.js).
 *
 * What is saved ("site"):
 *   { hero: { title, text },
 *     menus: [{ id, name, short, links, pages: [{ id, title, html }] }] }
 *   menu.short  name used on phones ('' = the name)
 *   menu.links  true: the menu lists the web links on its (only) page
 *   page.id     its address, #about/<id>; it never changes, because people share it
 *
 * The text is shown to the public, so cleanSiteHtml_ rebuilds it from a short list of allowed tags,
 * on saving and again when the file is read.
 */

const SITE_EDIT = {
  FOLDER_PROP: 'SITE_FOLDER_ID',
  VERSIONS_PROP: 'SITE_VERSIONS',   // [{ n, at, by, file }], newest first
  CACHE_KEY: 'SITE_PAGES',
  CACHE_SECONDS: 6 * 60 * 60,
  KEEP: 30,
  MAX_CHARS: 400000,        // all pages together: the website keeps a copy on each visitor's device
  MAX_MENUS: 8,
  MAX_PAGES: 80,
  MAX_PHOTO_CHARS: 1600000  // base64, about 1.2 MB; the page makes photos smaller before sending
};

/* ---------------- for the public website (doGet) ---------------- */

/** ?action=site[&have=n]: the last saved pages, or only their number when the visitor has them already. */
function siteResponse_(e) {
  const p = (e && e.parameter) || {};
  let out;
  try {
    if (String(p.action).toLowerCase() === 'sitephoto') {
      out = sitePhoto_(p.id);
    } else {
      const text = currentSiteText_();
      out = text ? JSON.parse(text) : { n: 0, site: null };
      if (String(p.have || '') === String(out.n)) delete out.site;
    }
    out.ok = true;
  } catch (err) {
    console.error('Website pages: ' + (err && err.message ? err.message : err));
    out = { ok: false };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** JSON of { n, site } for the last saved pages, '' when nothing was saved yet. */
function currentSiteText_() {
  const cached = readSiteCache_();
  if (cached) return cached;
  const last = siteVersions_()[0];
  if (!last) return '';
  const text = JSON.stringify({ n: last.n, site: readSiteFile_(last.file) });
  // A Save may have finished meanwhile: its own copy must not be replaced by this older one.
  const now = siteVersions_()[0];
  if (now && now.n === last.n) writeSiteCache_(text);
  return text;
}

/** The script cache holds at most 100 KB per value (a Hindi letter is 3 bytes), so the text is cut. */
function writeSiteCache_(text) {
  try {
    const size = 30000;
    const values = {};
    let count = 0;
    for (let i = 0; i < text.length; i += size) values[SITE_EDIT.CACHE_KEY + '_' + (count++)] = text.slice(i, i + size);
    values[SITE_EDIT.CACHE_KEY] = count + ':' + text.length;
    CacheService.getScriptCache().putAll(values, SITE_EDIT.CACHE_SECONDS);
  } catch (err) { dropSiteCache_(); }   // only a help
}

function readSiteCache_() {
  try {
    const cache = CacheService.getScriptCache();
    const head = String(cache.get(SITE_EDIT.CACHE_KEY) || '').split(':');
    const count = Number(head[0]);
    if (!count) return '';
    const keys = [];
    for (let i = 0; i < count; i++) keys.push(SITE_EDIT.CACHE_KEY + '_' + i);
    const parts = cache.getAll(keys);
    const text = keys.map(function(k) { return parts[k] || ''; }).join('');
    if (text.length !== Number(head[1])) return '';
    JSON.parse(text);   // parts of two versions, read during a Save, do not fit together
    return text;
  } catch (err) { return ''; }
}

function dropSiteCache_() {
  try { CacheService.getScriptCache().remove(SITE_EDIT.CACHE_KEY); } catch (err) { /* it runs out by itself */ }
}

/** A photo of the website by its own number, never by a Drive ID: only this folder's photos can be read. */
function sitePhoto_(id) {
  const name = String(id || '');
  if (!/^[a-f0-9]{32}$/.test(name)) throw new Error('Unknown photo.');
  const files = siteFolder_().getFilesByName('photo-' + name + '.jpg');
  if (!files.hasNext()) throw new Error('Unknown photo.');
  return { data: Utilities.base64Encode(files.next().getBlob().getBytes()) };
}

/* ---------------- for Edit website (staffCall) ---------------- */

/** What the screen opens with. site is null until the first Save: the page then uses pages.js. */
function getSiteForEdit() {
  requireRole_(['Administrator']);
  const versions = siteVersions_();
  return {
    n: versions.length ? versions[0].n : 0,
    site: versions.length ? readSiteFile_(versions[0].file) : null,
    versions: versionsForPage_(versions)
  };
}

/** An earlier version, to look at and save again. */
function getSiteVersion(n) {
  requireRole_(['Administrator']);
  const v = siteVersions_().find(function(x) { return x.n === Number(n); });
  if (!v) throw new Error('This earlier version is no longer kept.');
  return { n: v.n, site: readSiteFile_(v.file) };
}

/** A photo's data for the editor. */
function getSitePhoto(id) {
  requireRole_(['Administrator']);
  return sitePhoto_(id);
}

/** payload: { base, site }. base is the version the person started from. */
function saveSite(payload) {
  const ctx = requireRole_(['Administrator']);
  const site = cleanSite_(payload && payload.site);
  const by = clean_((signedInDetails_(ctx.email) || {}).name || ctx.email, 40);
  return withScriptLock_(function() {
    const versions = siteVersions_();
    const last = versions[0];
    if ((last ? last.n : 0) !== Number(payload.base)) {
      throw new Error('The website was saved somewhere else' + (last ? ' (by ' + last.by + ')' : '') + ' while you were editing, so your changes were not saved. ' +
        'Copy the text you wrote, press "Cancel changes" to open the new version, and make your changes again.');
    }
    const n = last ? last.n + 1 : 1;
    const now = new Date();
    const file = siteFolder_().createFile('website-' + ('0000' + n).slice(-5) + '.json', JSON.stringify(site), 'application/json');
    file.setDescription('The public website as saved by ' + ctx.email + ' on ' + now.toISOString());
    versions.unshift({ n: n, at: now.getTime(), by: by, file: file.getId() });
    const old = versions.splice(SITE_EDIT.KEEP);
    PropertiesService.getScriptProperties().setProperty(SITE_EDIT.VERSIONS_PROP, JSON.stringify(versions));
    writeSiteCache_(JSON.stringify({ n: n, site: site }));
    old.forEach(function(v) {
      try { DriveApp.getFileById(v.file).setTrashed(true); } catch (err) { /* already gone */ }
    });
    audit_(ctx.email, 'EDIT_WEBSITE', 'version ' + n, site.menus.map(function(m) { return m.name + ' (' + m.pages.length + ')'; }).join(', '));
    return { n: n, site: site, versions: versionsForPage_(versions), message: 'Saved. The public website now shows your changes.' };
  });
}

/** data: base64 of a JPEG, already made smaller by the page. Returns the photo's own number. */
function saveSitePhoto(data) {
  const ctx = requireRole_(['Administrator']);
  const text = String(data || '');
  if (text.length > SITE_EDIT.MAX_PHOTO_CHARS) throw new Error('This photo is too large. Please choose a smaller one.');
  if (!/^\/9j\/[A-Za-z0-9+\/]+=*$/.test(text)) throw new Error('This photo could not be read. Please choose a JPG or PNG photo.');
  const id = Utilities.getUuid().replace(/-/g, '');
  siteFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(text), 'image/jpeg', 'photo-' + id + '.jpg'))
    .setDescription('Photo for the public website, added by ' + ctx.email);
  return { id: id };
}

/* ---------------- files ---------------- */

function siteVersions_() {
  const text = PropertiesService.getScriptProperties().getProperty(SITE_EDIT.VERSIONS_PROP);
  return text ? JSON.parse(text) : [];
}

function versionsForPage_(versions) {
  return versions.map(function(v) { return { n: v.n, at: v.at, by: v.by }; });
}

function readSiteFile_(fileId) {
  return cleanSite_(JSON.parse(DriveApp.getFileById(fileId).getBlob().getDataAsString('UTF-8')));
}

/** The owner's own folder, not inside the documents folder: people with a role can edit that one. */
function siteFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(SITE_EDIT.FOLDER_PROP);
  if (id) return DriveApp.getFolderById(id);
  return withScriptLock_(function() {
    const made = props.getProperty(SITE_EDIT.FOLDER_PROP);
    if (made) return DriveApp.getFolderById(made);
    const folder = DriveApp.createFolder('DIET Chamba WebSite – Website pages (do not delete)');
    props.setProperty(SITE_EDIT.FOLDER_PROP, folder.getId());
    return folder;
  });
}

/* ---------------- checking and cleaning ---------------- */

/** Returns a clean copy with only the known fields, or throws a plain message. */
function cleanSite_(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.menus)) throw new Error('The website could not be read. Please reload the page and try again.');
  const line = function(v, max) { return clean_(v, max).replace(/\s+/g, ' ').trim(); };
  const address = /^[a-z0-9][a-z0-9-]{0,59}$/;
  const hero = input.hero || {};
  const out = { hero: { title: line(hero.title, 80), text: line(hero.text, 300) }, menus: [] };
  if (!out.hero.title) throw new Error('Please write the heading at the top of the home page.');

  if (!input.menus.length || input.menus.length > SITE_EDIT.MAX_MENUS) {
    throw new Error('The menu can have 1 to ' + SITE_EDIT.MAX_MENUS + ' names.');
  }
  const menuIds = {}, pageIds = {};
  let pages = 0;
  input.menus.forEach(function(m) {
    const menu = { id: String((m && m.id) || ''), name: line(m && m.name, 30), short: line(m && m.short, 12), links: !!(m && m.links === true), pages: [] };
    if (!address.test(menu.id) || menuIds['_' + menu.id]) throw new Error('The menu could not be read. Please reload the page and try again.');
    menuIds['_' + menu.id] = true;
    if (!menu.name) throw new Error('One of the menu names is empty. Please write a name or remove that menu.');
    (Array.isArray(m.pages) ? m.pages : []).forEach(function(p) {
      const page = { id: String((p && p.id) || ''), title: line(p && p.title, 120), html: cleanSiteHtml_(p && p.html) };
      if (!address.test(page.id) || pageIds['_' + page.id]) throw new Error('Two pages have the same address. Please reload the page and try again.');
      pageIds['_' + page.id] = true;
      if (!page.title) throw new Error('A page under "' + menu.name + '" has no title. Please write one.');
      menu.pages.push(page);
      pages++;
    });
    if (!menu.pages.length) throw new Error('"' + menu.name + '" has no page. Add a page to it, or remove that menu name.');
    if (menu.pages.length > 1) menu.links = false;
    out.menus.push(menu);
  });
  if (!pageIds._welcome) throw new Error('The home page is missing. Please reload the page and try again.');
  if (pages > SITE_EDIT.MAX_PAGES) throw new Error('The website can have at most ' + SITE_EDIT.MAX_PAGES + ' pages.');
  if (JSON.stringify(out).length > SITE_EDIT.MAX_CHARS) throw new Error('The pages are too long to save together. Please shorten or remove some text.');
  return out;
}

const SITE_TAGS = {
  p: 1, h3: 1, h4: 1, ul: 1, ol: 1, li: 1, strong: 1, em: 1, u: 1, a: 1, blockquote: 1,
  table: 1, thead: 1, tbody: 1, tr: 1, th: 1, td: 1, br: 1, hr: 1, img: 1
};
const SITE_SAME_TAGS = { b: 'strong', i: 'em', div: 'p', h1: 'h3', h2: 'h3', h5: 'h4', h6: 'h4' };

/**
 * Builds the text again from the allowed tags, writing every tag and attribute itself. Anything else
 * loses its tag (scripts and styles lose their content too), and what is left open is closed.
 */
function cleanSiteHtml_(html) {
  const out = [], open = [];
  let skip = '';   // inside <script>, <style>...: nothing is kept until it ends
  const tokens = String(html == null ? '' : html).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .match(/<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9]*(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</g) || [];
  tokens.forEach(function(token) {
    const tag = token.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9]*)([\s\S]*)>$/);
    if (!tag) {
      if (!skip && token.slice(0, 4) !== '<!--') out.push(siteText_(token));
      return;
    }
    const closing = !!tag[1];
    let name = tag[2].toLowerCase();
    if (skip) { if (closing && name === skip) skip = ''; return; }
    if (/^(script|style|title|textarea|noscript|template|iframe|object|svg|math|select|xmp|noembed|noframes)$/.test(name)) {
      if (!closing) skip = name;
      return;
    }
    if (Object.prototype.hasOwnProperty.call(SITE_SAME_TAGS, name)) name = SITE_SAME_TAGS[name];
    if (!Object.prototype.hasOwnProperty.call(SITE_TAGS, name)) return;
    if (closing) {
      const at = open.lastIndexOf(name);
      if (at === -1) return;
      while (open.length > at) out.push('</' + open.pop() + '>');
      return;
    }
    const attributes = siteAttributes_(name, tag[3]);
    if (attributes === null) return;
    out.push('<' + name + attributes + '>');
    if (!/^(br|hr|img)$/.test(name)) open.push(name);
  });
  while (open.length) out.push('</' + open.pop() + '>');
  return out.join('').trim();
}

/** The attributes to write for a tag, or null to leave the tag out (a photo or link we do not know). */
function siteAttributes_(name, text) {
  const given = {};
  const each = /([a-zA-Z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = each.exec(text))) {
    const key = m[1].toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(given, key)) given[key] = siteDecode_(m[2] || m[3] || m[4] || '');
  }
  const number = function(key, max) {
    const n = /^\d{1,4}$/.test(given[key] || '') ? Number(given[key]) : 0;
    return n > 0 && n <= max ? ' ' + key + '="' + n + '"' : '';
  };
  if (name === 'a') {
    const href = String(given.href || '').replace(/[\u0000-\u0020]/g, '');
    if (/^#(about(\/[a-z0-9-]+)?|home|more)$/.test(href) || /^(mailto:|tel:)[^<>"]+$/i.test(href)) return ' href="' + siteQuote_(href) + '"';
    if (/^https?:\/\/[^<>"]+$/i.test(href)) return ' href="' + siteQuote_(href) + '" target="_blank" rel="noopener noreferrer"';
    return null;
  }
  if (name === 'img') {
    let from = '';
    if (/^[a-f0-9]{32}$/.test(given['data-photo'] || '')) from = ' data-photo="' + given['data-photo'] + '"';
    else if (/^images\/[\w-]+\.(jpg|png|webp)$/.test(given.src || '')) from = ' src="' + given.src + '"';
    else return null;
    return (given['class'] === 'plain' ? ' class="plain"' : '') + from + number('width', 4000) + number('height', 4000) +
      ' alt="' + siteQuote_(given.alt || '') + '"';
  }
  if (name === 'td' || name === 'th') return number('colspan', 20) + number('rowspan', 100);
  return '';
}

function siteDecode_(text) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(text).replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos|nbsp));/g, function(all, dec, hex, name) {
    if (name) return names[name];
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : '';
  });
}

function siteQuote_(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function siteText_(text) {
  return String(text).replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,30}|#\d{1,7}|#[xX][0-9a-fA-F]{1,6});)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
