'use strict';
// The public website: the pages in pages.js, the menus and Staff login. Documents are not here: they
// are only in the staff area, after signing in (user, 25 Dec 2026).

function $(id) { return document.getElementById(id); }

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
  const tab = !page ? view : page.group === 'Branches of DIET' ? 'branches' : page.id === 'links' || page.id === 'contact' ? page.id : view;
  document.querySelectorAll('#tabs a').forEach(function(a) {
    if (a.dataset.view === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  markMenuBar();
}

function viewFromAddress() {
  const name = location.hash.slice(1).split('/')[0];   // #about/<page> belongs to About DIET
  return VIEWS.indexOf(name) !== -1 ? name : '';
}

// Home: the welcome page, then every other page.
function renderHome() {
  const welcome = SITE_PAGES.find(function(p) { return p.id === 'welcome'; });
  $('homePage').innerHTML = '<article class="sitepage">' + welcome.html + '</article><div class="homelists">' + SITE_GROUPS.map(function(g) {
    const list = SITE_PAGES.filter(function(p) { return p.group === g && p !== welcome; });
    return '<h3 class="sitegroup">' + g + '</h3>' + sitePageList(list);
  }).join('') + '</div>';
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
/*  The text menu at the top                                           */
/* ------------------------------------------------------------------ */
// A name opens its list. With a mouse, once a list is open the others open on passing over them.
// Keys: arrows move, Escape closes.
function buildMenuBar() {
  const bar = $('menubar');
  const item = function(html) { return '<li>' + html + '</li>'; };
  const pagesOf = function(group) {
    return SITE_PAGES.filter(function(p) { return p.group === group; }).map(function(p) {
      return item('<a href="#about/' + p.id + '">' + p.title + '</a>');
    }).join('');
  };
  $('drawer-about').innerHTML = pagesOf('About us');
  $('drawer-branches').innerHTML = pagesOf('Branches of DIET');
  // The websites listed on the Useful Links page
  const linksPage = SITE_PAGES.find(function(p) { return p.id === 'links'; });
  $('drawer-links').innerHTML = Array.from(new DOMParser().parseFromString(linksPage.html, 'text/html').links)
    .map(function(a) { return item(a.outerHTML); }).join('');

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
  buildMenuBar();
  renderHome();
  setView(viewFromAddress() || 'home');
});
