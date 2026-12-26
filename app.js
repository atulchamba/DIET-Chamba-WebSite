'use strict';
// The public website: its pages, the menus and User login. Documents are not here: they are only in
// the users' area, after signing in (user, 25 Dec 2026).

function $(id) { return document.getElementById(id); }

function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"']/g, function(c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ------------------------------------------------------------------ */
/*  The pages and the menu                                             */
/* ------------------------------------------------------------------ */
// Administrators change them in Edit website (apps-script/SiteEditor.gs, which also cleans the text).
// The page opens at once with the copy kept on this device, or with pages.js on a first visit, and
// then asks for a newer one. If the server cannot be reached, nothing changes.
const API_URL = 'https://script.google.com/macros/s/AKfycbwB2rDUAMR5ONnpwNdgiE5Jr6ok-08Ypo_eV1PlsrAzHpPRcyENtN0wGoZQpcHjLbJk/exec';
const SITE_KEY = 'diet-chamba-site-v1';         // { n, at, site }: also written by Edit website after a Save
const PREVIEW_KEY = 'diet-chamba-site-preview'; // the pages as they are in Edit website, not saved yet
const PHOTOS = 'diet-chamba-photos';            // kept by sw.js; a photo never changes under its number
const CHECK_AFTER = 60000;
const PREVIEW = new URLSearchParams(location.search).get('preview') === '1';   // shown inside Edit website

let site = SITE_BUILT_IN;
let siteNumber = 0;

function goodSite(s) {
  return !!s && !!s.hero && Array.isArray(s.menus) && s.menus.length > 0 &&
    s.menus.every(function(m) { return m && Array.isArray(m.pages) && m.pages.length > 0; }) &&
    s.menus.some(function(m) { return m.pages.some(function(p) { return p.id === 'welcome'; }); });
}

function readKept(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
}

function loadKeptSite() {
  if (PREVIEW) {
    const draft = readKept(PREVIEW_KEY);
    if (goodSite(draft)) site = draft;
    return;
  }
  const kept = readKept(SITE_KEY);
  if (kept && goodSite(kept.site)) { site = kept.site; siteNumber = Number(kept.n) || 0; }
}

let lastCheck = 0;
function checkForNewSite() {
  if (PREVIEW || Date.now() - lastCheck < CHECK_AFTER) return;
  lastCheck = Date.now();
  fetch(API_URL + '?action=site&have=' + siteNumber, { credentials: 'omit' })
    .then(function(res) { return res.json(); })
    .then(function(answer) {
      if (!answer || answer.ok !== true || !goodSite(answer.site) || answer.n === siteNumber) return;
      site = answer.site;
      siteNumber = answer.n;
      try { localStorage.setItem(SITE_KEY, JSON.stringify({ n: answer.n, site: answer.site })); } catch (e) { /* asked for again next time */ }
      showSite();
    })
    .catch(function() { /* offline, or the server is busy: the kept copy stays */ });
}

function allPages() {
  return site.menus.reduce(function(list, m) { return list.concat(m.pages); }, []);
}
function menuOf(page) {
  return site.menus.find(function(m) { return m.pages.indexOf(page) !== -1; });
}
function pageLink(page) { return '#about/' + page.id; }
/** Where a menu name goes when it has no list of its own to open. About Us has the page of all pages. */
function menuLink(menu) { return menu.id === 'about' && menu.pages.length > 1 ? '#about' : pageLink(menu.pages[0]); }

/** The pages under headings: each menu name with its pages; names with one page stand together. */
function pageGroups() {
  const groups = [];
  site.menus.forEach(function(m) {
    const last = groups[groups.length - 1];
    if (m.pages.length === 1 && last && last.single) { last.names.push(m.name); last.pages.push(m.pages[0]); }
    else groups.push({ names: [m.name], pages: m.pages.slice(), single: m.pages.length === 1 });
  });
  return groups.map(function(g) {
    const names = g.names.slice();
    const end = names.pop();
    return { name: names.length ? names.join(', ') + ' and ' + end : end, pages: g.pages };
  });
}

function groupLists(leaveOut) {
  return pageGroups().map(function(g) {
    const list = g.pages.filter(function(p) { return p.id !== leaveOut; });
    return list.length ? '<h3 class="sitegroup">' + esc(g.name) + '</h3>' + sitePageList(list) : '';
  }).join('');
}

function sitePageList(list) {
  return '<div class="sitelist">' + list.map(function(p) {
    return '<a class="moreitem" href="' + pageLink(p) + '"><span>' + esc(p.title) + '</span></a>';
  }).join('') + '</div>';
}

function sitePageFromAddress() {
  const id = (location.hash.match(/^#about\/([\w-]+)$/) || [])[1];
  return allPages().find(function(p) { return p.id === id; }) || null;
}

function renderSitePage() {
  const host = $('aboutPages');
  const page = sitePageFromAddress();
  if (page) {
    const menu = menuOf(page);
    const near = menu.pages.filter(function(p) { return p !== page; });
    host.innerHTML = '<a class="backlink" href="#about">About DIET</a>' +
      '<article class="sitepage"><h2 id="aboutTitle" tabindex="-1">' + esc(page.title) + '</h2>' + page.html + '</article>' +
      (near.length ? '<h3 class="sitegroup">' + esc(menu.name) + '</h3>' + sitePageList(near) : '');
    showPhotos(host);
  } else {
    // #about, or the address of a page that was removed
    host.innerHTML = '<h2 id="aboutTitle" tabindex="-1">About DIET</h2>' +
      '<p class="moresub">District Institute of Education and Training, Chamba (H.P.)</p>' + groupLists('');
  }
  document.title = page ? page.title + ' · DIET Chamba' : 'About DIET · DIET Chamba';
}

/** Photos added in Edit website: <img data-photo="number">. Kept on this device after the first time. */
function showPhotos(host) {
  host.querySelectorAll('img[data-photo]').forEach(function(img) {
    // An empty picture of the same shape, so the text below does not jump when the photo comes.
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' +
      (Number(img.getAttribute('width')) || 4) + '" height="' + (Number(img.getAttribute('height')) || 3) + '"/>');
    getPhoto(img.dataset.photo).then(function(data) { img.src = 'data:image/jpeg;base64,' + data; })
      .catch(function() { img.removeAttribute('src'); /* its description shows instead */ });
  });
}

function getPhoto(id) {
  const key = './site-photo/' + id;
  const store = window.caches ? caches.open(PHOTOS).catch(function() { return null; }) : Promise.resolve(null);
  return store.then(function(cache) {
    return (cache ? cache.match(key) : Promise.resolve(null)).then(function(hit) {
      if (hit) return hit.text();
      return fetch(API_URL + '?action=sitephoto&id=' + encodeURIComponent(id), { credentials: 'omit' })
        .then(function(res) { return res.json(); })
        .then(function(answer) {
          if (!answer || answer.ok !== true || !answer.data) throw new Error('No photo');
          if (cache) cache.put(key, new Response(answer.data)).catch(function() { /* no room: asked for again */ });
          return answer.data;
        });
    });
  });
}

/** Everything that depends on the pages: at the start, and again when a newer copy arrives. */
function showSite() {
  $('heroTitle').textContent = site.hero.title;
  $('heroText').textContent = site.hero.text;
  fillMenus();
  renderHome();
  setView(viewFromAddress() || 'home');
}

/* ------------------------------------------------------------------ */
/*  Home, the information pages and More                               */
/* ------------------------------------------------------------------ */
const VIEWS = ['home', 'about', 'more'];
const HOME_TITLE = document.title;
let view = '';

function setView(next) {
  view = next;
  document.body.dataset.view = view;
  if (view === 'about') renderSitePage(); else document.title = HOME_TITLE;
  // On the bar and the left menu, some pages have their own item.
  const page = view === 'about' && sitePageFromAddress();
  const tab = page ? 'menu-' + menuOf(page).id : view === 'about' ? 'menu-about' : view;
  document.querySelectorAll('#tabs a').forEach(function(a) {
    if (a.dataset.view === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  markMenuBar();
  fitTables();
}

/** A table too wide for the screen may break its words, so that nothing scrolls sideways. */
function fitTables() {
  document.querySelectorAll('.sitepage table').forEach(function(t) {
    t.classList.remove('tight');
    if (t.offsetWidth > t.parentNode.clientWidth - 2 * parseFloat(getComputedStyle(t.parentNode).paddingLeft) + 1) t.classList.add('tight');
  });
}

function viewFromAddress() {
  const name = location.hash.slice(1).split('/')[0];   // #about/<page> belongs to About DIET
  return VIEWS.indexOf(name) !== -1 ? name : '';
}

// Home: the welcome page, then every other page.
function renderHome() {
  const welcome = allPages().find(function(p) { return p.id === 'welcome'; });
  $('homePage').innerHTML = '<article class="sitepage">' + welcome.html + '</article><div class="homelists">' + groupLists('welcome') + '</div>';
  showPhotos($('homePage'));
}

// Links shared before 25 Dec 2026 led to documents, a search or the old Browse and Saved pages.
function explainOldLink() {
  const query = new URLSearchParams(location.search);
  const old = ['doc', 'q', 'category', 'intervention', 'coordinator', 'year'].some(function(k) { return query.has(k); }) ||
    /^#(browse|saved|documents)$/.test(location.hash);
  if (!old) return;
  $('status').hidden = false;
  history.replaceState(null, '', location.pathname);
}

/* ------------------------------------------------------------------ */
/*  The menus, filled from the pages                                   */
/* ------------------------------------------------------------------ */
const ICONS = {
  about: '<path d="M3 10 12 4l9 6M5 10v9M19 10v9M9.5 11v8M14.5 11v8M3 20h18"/>',
  branches: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
  links: '<path d="M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  contact: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  page: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'
};
function icon(menu) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (Object.prototype.hasOwnProperty.call(ICONS, menu.id) ? ICONS[menu.id] : ICONS.page) + '</svg>';
}

function fillMenus() {
  const item = function(html) { return '<li>' + html + '</li>'; };
  const pageItem = function(p) { return item('<a href="' + pageLink(p) + '">' + esc(p.title) + '</a>'); };

  // The text menu at the top: a name opens its list, or its page when there is only one.
  document.querySelectorAll('#menubar [data-menu^="menu-"]').forEach(function(li) { li.remove(); });
  $('menuRest').insertAdjacentHTML('beforebegin', site.menus.map(function(m) {
    let list = m.pages.length > 1 ? m.pages.map(pageItem).join('') : '';
    if (m.links) {
      // The websites listed on this page
      list = Array.from(new DOMParser().parseFromString(m.pages[0].html, 'text/html').links)
        .map(function(a) { return item(a.outerHTML); }).join('');
    }
    const name = m.short && m.short !== m.name
      ? '<span class="long">' + esc(m.name) + '</span><span class="short">' + esc(m.short) + '</span>' : esc(m.name);
    return '<li data-menu="menu-' + m.id + '">' + (list
      ? '<button type="button" class="menuname" aria-expanded="false" aria-controls="drawer-' + m.id + '">' + name + '</button><ul class="drawer" id="drawer-' + m.id + '" hidden>' + list + '</ul>'
      : '<a class="menuname" href="' + pageLink(m.pages[0]) + '">' + name + '</a>') + '</li>';
  }).join(''));

  // The bar at the bottom of phones has the first two names; the menu on the left of computers has all.
  document.querySelectorAll('#tabs [data-view^="menu-"]').forEach(function(a) { a.remove(); });
  site.menus.forEach(function(m, i) {
    const link = '<a href="' + menuLink(m) + '" data-view="menu-' + m.id + '"' + (i > 1 ? ' class="sideonly"' : '') + '>' +
      icon(m) + '<span>' + esc(i > 1 ? m.name : m.short || m.name) + '</span></a>';
    $('tabs').querySelector(i > 1 ? '[data-view="more"]' : '.homebtn').insertAdjacentHTML('beforebegin', link);
  });

  // The others are under More on a phone.
  const others = site.menus.slice(2);
  $('moreMenus').hidden = !others.length;
  $('moreMenus').innerHTML = others.map(function(m) {
    return '<a class="moreitem" href="' + menuLink(m) + '">' + icon(m) + '<span>' + esc(m.name) + '</span></a>';
  }).join('');

  fitMenuBar();
}

/** Names that do not fit on the screen move into a last list, "More pages". Nothing scrolls sideways. */
function fitMenuBar() {
  const names = $('menubar').querySelector('.menunames');
  if (!names.getClientRects().length) return;   // hidden while someone is signed in
  const rest = $('menuRest');
  const menus = Array.from(names.querySelectorAll('[data-menu^="menu-"]'));
  menus.forEach(function(li) { li.hidden = false; });
  rest.hidden = true;
  const moved = [];
  while (names.scrollWidth > names.clientWidth && menus.length > 1) {
    const li = menus.pop();
    li.hidden = true;
    rest.hidden = false;
    moved.unshift(site.menus.find(function(m) { return 'menu-' + m.id === li.dataset.menu; }));
  }
  $('drawer-rest').innerHTML = moved.map(function(m) {
    return '<li class="group">' + esc(m.name) + '</li>' + m.pages.map(function(p) {
      return '<li><a href="' + pageLink(p) + '">' + esc(p.title) + '</a></li>';
    }).join('');
  }).join('');
}

/* ------------------------------------------------------------------ */
/*  The text menu at the top                                           */
/* ------------------------------------------------------------------ */
// A name opens its list. With a mouse, once a list is open the others open on passing over them.
// Keys: arrows move, Escape closes.
function buildMenuBar() {
  const bar = $('menubar');
  let byHover = null;   // opened by passing over it: the click that follows must not close it
  const listOf = function(button) { return button.nextElementSibling; };
  function toggle(button, open) {
    // Only one list at a time
    bar.querySelectorAll('button[aria-expanded]').forEach(function(b) {
      if (b === button) return;
      b.setAttribute('aria-expanded', 'false');
      listOf(b).hidden = true;
    });
    button.setAttribute('aria-expanded', String(open));
    listOf(button).hidden = !open;
  }
  const opened = function() { return bar.querySelector('.menuname[aria-expanded="true"]'); };
  function closeAll() { if (opened()) toggle(opened(), false); }

  bar.addEventListener('click', function(event) {
    const button = event.target.closest('button[aria-expanded]');
    if (button) {
      const keep = byHover === button;
      byHover = null;
      toggle(button, keep || button.getAttribute('aria-expanded') !== 'true');
      return;
    }
    if (event.target.closest('a,button')) closeAll();
  });
  bar.addEventListener('pointerover', function(event) {
    if (event.pointerType !== 'mouse' || !opened()) return;
    const button = event.target.closest('button[aria-expanded]');
    if (!button || button.getAttribute('aria-expanded') === 'true') return;
    byHover = button;
    toggle(button, true);
  });
  document.addEventListener('click', function(event) { if (!bar.contains(event.target)) closeAll(); });
  bar.addEventListener('focusout', function(event) {
    if (event.relatedTarget && !bar.contains(event.relatedTarget)) closeAll();
  });
  window.addEventListener('hashchange', closeAll);

  bar.addEventListener('keydown', function(event) {
    const at = document.activeElement;
    const key = event.key;
    const names = Array.from(bar.querySelectorAll('.menuname')).filter(function(b) { return b.getClientRects().length; });
    const move = function(list, step) { list[(list.indexOf(at) + step + list.length) % list.length].focus(); };
    if (key === 'Escape') {
      const back = opened();
      if (!back) return;
      toggle(back, false);
      back.focus();
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (at.classList.contains('menuname')) {
        if (!at.hasAttribute('aria-expanded')) return;
        toggle(at, true);
        const items = listOf(at).querySelectorAll(':scope>li>a,:scope>li>button');
        if (items.length) items[key === 'ArrowDown' ? 0 : items.length - 1].focus();
      } else {
        const box = at.closest('.drawer');
        if (!box) return;
        move(Array.from(box.querySelectorAll('a,button')).filter(function(x) { return x.getClientRects().length; }), key === 'ArrowDown' ? 1 : -1);
      }
    } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const from = at.classList.contains('menuname') ? at : opened();
      if (!from) return;
      const wasOpen = !!opened();
      const next = names[(names.indexOf(from) + (key === 'ArrowRight' ? 1 : -1) + names.length) % names.length];
      closeAll();
      if (wasOpen && next.hasAttribute('aria-expanded')) toggle(next, true);
      next.focus();
    } else return;
    event.preventDefault();
  });
}

// Marks the open page in its list, and the name that list is under.
function markMenuBar() {
  const here = '#' + (view === 'about' ? location.hash.slice(1) : view);
  document.querySelectorAll('#menubar a').forEach(function(a) {
    if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('#menubar .menuname').forEach(function(name) {
    const list = name.nextElementSibling;
    name.classList.toggle('here', name.hasAttribute('aria-current') || !!(list && list.querySelector('[aria-current]')));
  });
}

/* ------------------------------------------------------------------ */
/*  Install button, service worker                                     */
/* ------------------------------------------------------------------ */
let installPrompt = null;

window.addEventListener('beforeinstallprompt', function(event) {
  event.preventDefault();
  installPrompt = event;
  showInstall(true);
});

function showInstall(on) { $('installBtn').hidden = $('installMore').hidden = !on; }

window.addEventListener('appinstalled', function() {
  installPrompt = null;
  showInstall(false);
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function() {
    navigator.serviceWorker.register('sw.js').catch(function() { /* the site works without it */ });
  });
}

/* ------------------------------------------------------------------ */
/*  Start                                                              */
/* ------------------------------------------------------------------ */
document.addEventListener('DOMContentLoaded', function() {
  // The list of public documents that earlier versions kept on this device. (The bookmarks,
  // diet-chamba-saved-v1, stay: the staff area shows them.)
  try { localStorage.removeItem('diet-chamba-public-v1'); } catch (e) { /* storage blocked: nothing kept */ }

  // Each page has its own address (#about ...), so the phone's Back button works.
  window.addEventListener('hashchange', function() {
    const next = viewFromAddress() || (location.hash ? '' : 'home');   // #main only moves down the page
    if (!next) return;
    $('status').hidden = true;
    setView(next);
    window.scrollTo(0, 0);
  });
  $('tabs').addEventListener('click', function() { window.scrollTo(0, 0); });
  document.addEventListener('visibilitychange', function() { if (!document.hidden) checkForNewSite(); });
  window.addEventListener('resize', function() { fitMenuBar(); markMenuBar(); fitTables(); });
  // The menu's names change width when the letters (font) arrive, and it shows again after signing out.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function() { fitMenuBar(); markMenuBar(); fitTables(); });
  new MutationObserver(function() { fitMenuBar(); markMenuBar(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-staff'] });
  [$('installBtn'), $('installMore')].forEach(function(b) {
    b.addEventListener('click', function() {
      if (!installPrompt) return;
      installPrompt.prompt();
      installPrompt = null;
      showInstall(false);
    });
  });
  $('yearNow').textContent = String(new Date().getFullYear());

  explainOldLink();
  loadKeptSite();
  buildMenuBar();
  showSite();
  checkForNewSite();
  if (PREVIEW) startPreview();
});

/** Inside Edit website: as a visitor sees it, and without leaving the preview. */
function startPreview() {
  const visitor = function() { document.documentElement.removeAttribute('data-staff'); };
  visitor();
  new MutationObserver(visitor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-staff'] });
  document.addEventListener('click', function(event) {
    const link = event.target.closest('a[href]');
    if (link && !/^(#|https?:|mailto:|tel:)/.test(link.getAttribute('href'))) event.preventDefault();
  }, true);
}
