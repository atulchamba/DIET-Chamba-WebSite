'use strict';

// ---- Document card kit: serial number, date filter and upload line, the same on every list ----
var CardKit = (function() {
  var state = { range: '', from: '', to: '' };
  var bar = null;
  var onChange = function() {};
  function h(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function(c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function day(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function bounds() {
    var now = new Date(), t = day(now);
    // Whole calendar periods: this week is Monday to Sunday, this month the 1st to the last day.
    if (state.range === 'today') return [t, t];
    if (state.range === 'week') {
      var m = new Date(now); m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
      var s = new Date(m); s.setDate(m.getDate() + 6);
      return [day(m), day(s)];
    }
    if (state.range === 'month') return [t.slice(0, 8) + '01', day(new Date(now.getFullYear(), now.getMonth() + 1, 0))];
    if (state.range === 'year') return [t.slice(0, 5) + '01-01', t.slice(0, 5) + '12-31'];
    if (state.range === 'custom') return [state.from || '0000-01-01', state.to || '9999-12-31'];
    return null;
  }
  // The date filter uses the day the document was uploaded ("Uploaded on").
  function passes(d) {
    var b = bounds();
    if (!b) return true;
    if (b[0] > b[1]) b = [b[1], b[0]];   // From and To entered the wrong way round
    var x = String(d.uploadedAtIso || '').slice(0, 10);
    return !!x && x >= b[0] && x <= b[1];
  }
  function sync() {
    if (!bar) return;
    Array.prototype.forEach.call(bar.querySelectorAll('button[data-range]'), function(b) {
      b.classList.toggle('on', b.getAttribute('data-range') === state.range);
    });
    bar.querySelector('[data-df="from"]').value = state.from;
    bar.querySelector('[data-df="to"]').value = state.to;
  }
  function mount(el, callback) {
    if (!el) return;
    bar = el;
    onChange = callback || onChange;
    el.className = 'datebar';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Filter by upload date');
    el.innerHTML = '<span class="dblabel">Uploaded on</span>' + [['', 'All dates'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year']]
      .map(function(r) { return '<button type="button" data-range="' + r[0] + '">' + r[1] + '</button>'; }).join('') +
      '<label>From <input type="date" data-df="from" aria-label="Uploaded from"></label>' +
      '<label>To <input type="date" data-df="to" aria-label="Uploaded up to"></label>';
    el.addEventListener('click', function(ev) {
      var b = ev.target.closest('button[data-range]');
      if (!b) return;
      state = { range: b.getAttribute('data-range'), from: '', to: '' };
      sync(); onChange();
    });
    el.addEventListener('change', function(ev) {
      var k = ev.target.getAttribute('data-df');
      if (!k) return;
      state[k] = ev.target.value;
      state.range = (state.from || state.to) ? 'custom' : '';
      sync(); onChange();
    });
    sync();
  }
  function reset() { state = { range: '', from: '', to: '' }; sync(); }
  // Typing a document number (e.g. 12 or #12) finds that document.
  function serialQuery(q) {
    var m = String(q || '').trim().match(/^(?:no\.?\s*|#)?(\d{1,6})$/i);
    return m ? Number(m[1]) : 0;
  }
  // A reply number such as 4.1 finds document 4, whose action history holds that letter.
  function replyQuery(q) {
    var m = String(q || '').trim().match(/^(?:no\.?\s*|#)?(\d{1,6}(?:\.\d{1,3})?(?:-[a-z]{1,3})?)$/i);
    return m && /[.-]/.test(m[1]) ? m[1].toUpperCase() : '';
  }
  function hasReply(d, no) {
    return (d.trail || []).some(function(st) { return (st.letters || []).some(function(l) { return String(l.no) === no; }); }) ||
      (d.enclosures || []).some(function(x) { return String(x.no) === no; });
  }
  function filter(list, q, textMatch) {
    var n = serialQuery(q), r = replyQuery(q);
    var exact = n ? list.filter(function(d) { return Number(d.serial) === n; })
      : r ? list.filter(function(d) { return hasReply(d, r); }) : [];
    return (exact.length ? exact : list.filter(textMatch)).filter(passes);
  }
  function serialHtml(d) {
    return d && d.serial ? '<div class="serial" title="Document number ' + h(d.serial) + '" aria-label="Document number ' + h(d.serial) + '">' + h(d.serial) + '</div>' : '';
  }
  // "Uploaded by Name (email) · 18 Dec 2026 14:11"
  function uploaderHtml(name, email, when) {
    var who;
    if (name === 'Drive inbox' || email === 'Drive inbox') who = 'from the Drive inbox';
    else if (name && email && name !== email) who = 'by ' + h(name) + ' (' + h(email) + ')';
    else if (name || email) who = 'by ' + h(name || email);
    else who = '';
    if (!who && !when) return '';
    return '<p class="uploader">Uploaded' + (who ? ' ' + who : '') + (when ? ' · ' + h(when) : '') + '</p>';
  }
  // "View action history": the replies / letters written in action on this document, numbered 4.1, 4.2 ...
  function docLink(x) {
    var url = /^https:\/\/drive\.google\.com\//i.test(String(x.url || '')) ? x.url : '';
    return (x.no ? '<strong class="lt-no">' + h(x.no) + '</strong> ' : '') +
      (url ? '<a href="' + h(url) + '" target="_blank" rel="noopener noreferrer">' + h(x.title) + '</a>' : h(x.title));
  }
  // Files that came with the letter (numbered 12-A, 12-B ...).
  function enclosuresHtml(d) {
    var list = (d && d.enclosures) || [];
    if (!list.length) return '';
    return '<details class="lt-trail"><summary>Enclosures (' + list.length + ')</summary><ul class="lt-encl">' +
      list.map(function(x) { return '<li>' + docLink(x) + '</li>'; }).join('') + '</ul></details>';
  }
  function trailHtml(d) {
    var steps = (d && d.trail) || [];
    if (!steps.length) return enclosuresHtml(d);
    var count = steps.reduce(function(n, st) { return n + (st.letters || []).length; }, 0);
    return enclosuresHtml(d) + '<details class="lt-trail"><summary>View action history (' + count + (count === 1 ? ' letter' : ' letters') + ')</summary>' +
      '<ol class="lt-steps">' + steps.map(function(st) {
        return '<li><strong>' + h(st.what) + '</strong> <span class="lt-meta">' + h(st.when) + '</span><ul>' +
          (st.letters || []).map(function(l) {
            var url = /^https:\/\/drive\.google\.com\//i.test(String(l.url || '')) ? l.url : '';
            return '<li>' + (l.no ? '<strong class="lt-no">' + h(l.no) + '</strong> ' : '') +
              (url ? '<a href="' + h(url) + '" target="_blank" rel="noopener noreferrer">' + h(l.title) + '</a>' : h(l.title)) +
              (l.to ? ' <span class="lt-meta">· to ' + h(l.to) + '</span>' : '') + '</li>';
          }).join('') +
          ((st.linked || []).length ? '<li><span class="lt-meta">Documents attached:</span> ' +
            st.linked.map(docLink).join(', ') + '</li>' : '') + '</ul></li>';
      }).join('') + '</ol></details>';
  }
  return { mount: mount, reset: reset, passes: passes, filter: filter, active: function() { return !!state.range; },
           serialHtml: serialHtml, uploaderHtml: uploaderHtml, trailHtml: trailHtml, enclosuresHtml: enclosuresHtml };
})();

/* ------------------------------------------------------------------ */
/*  SETTINGS - the only part you normally need to edit                 */
/* ------------------------------------------------------------------ */
const CONFIG = {
  // The PUBLIC Apps Script deployment URL (Execute as: Me, access: Anyone), ending in /exec
  API_URL: 'https://script.google.com/macros/s/AKfycbzbdI0FQErmyLfr5Hu_sdq4ThYgALWopY9QW8Eyqcc_1jz0fn9Tz0fEPbnWFGGP56an/exec',

  // Optional footer links. Leave '' to hide a link.
  // STAFF_URL: the full staff sign-in link (used exactly as written).
  // MEMBERS_URL: the full URL of the Members area, if you want it linked publicly.
  // staff.html shows Google's "Sign in with Google" button (works with several Google accounts).
  STAFF_URL: 'staff.html',
  MEMBERS_URL: '',

  STORAGE_KEY: 'diet-chamba-public-v1',
  TIMEOUT_MS: 25000
};

let allDocs = [];
let allCats = [];
let allInterventions = [];
let allCoordinators = [];
// The three Browse dropdowns: '' = all. They can be combined.
const picked = { category: '', intervention: '', coordinator: '' };
let installPrompt = null;

/* ------------------------------------------------------------------ */
/*  Small helpers                                                      */
/* ------------------------------------------------------------------ */
function $(id) { return document.getElementById(id); }

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function(c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// Defence in depth: only ever render links that start the way we expect.
function driveLink(url) { return /^https:\/\/drive\.google\.com\//i.test(String(url || '')) ? String(url) : ''; }
function httpsLink(url) { return /^https:\/\/[^\s"'<>]+$/i.test(String(url || '')) ? String(url) : ''; }

function setStatus(message, kind) {
  const el = $('status');
  if (!message) { el.hidden = true; el.textContent = ''; el.className = 'status'; return; }
  el.textContent = message;
  el.className = 'status' + (kind ? ' ' + kind : '');
  el.hidden = false;
}

function dateValue(iso) {
  const parsed = Date.parse(iso || '');
  return Number.isNaN(parsed) ? 0 : parsed;
}

/* ------------------------------------------------------------------ */
/*  Saved copy on this device (used for instant start and offline)     */
/* ------------------------------------------------------------------ */
function readSaved() {
  try {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    return saved && saved.data && Array.isArray(saved.data.documents) ? saved : null;
  } catch (e) { return null; }
}

function saveCopy(data) {
  try {
    localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), data: data }));
  } catch (e) { /* storage full or blocked: the site still works */ }
}

function formatSaved(ms) {
  try {
    return new Date(ms).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return 'an earlier visit'; }
}

/* ------------------------------------------------------------------ */
/*  Saved documents: their ids, kept on this device only               */
/* ------------------------------------------------------------------ */
const SAVED_KEY = 'diet-chamba-saved-v1';
let savedIds = [];

function readSavedIds() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    savedIds = Array.isArray(list) ? list.map(String) : [];
  } catch (e) { /* keep what this page has */ }
}

function isSaved(d) { return savedIds.indexOf(String(d.id)) !== -1; }

function toggleSaved(id) {
  readSavedIds();   // another tab may have changed the list
  const i = savedIds.indexOf(String(id));
  if (i === -1) savedIds.push(String(id)); else savedIds.splice(i, 1);
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(savedIds)); } catch (e) { /* storage blocked: kept until the page closes */ }
  const saved = i === -1;
  document.querySelectorAll('.savebtn').forEach(function(b) {
    if (b.dataset.id !== String(id)) return;
    b.setAttribute('aria-pressed', String(saved));
    b.title = saved ? 'Remove from Saved' : 'Save on this device';
  });
  showSavedCount();
  if (view === 'saved') renderDocs();
}

function showSavedCount() {
  $('savedNote').textContent = plural(allDocs.filter(isSaved).length, 'document', 'documents') + ' saved on this device';
}

/* ------------------------------------------------------------------ */
/*  Home, Browse, Saved and More (the menu)                            */
/* ------------------------------------------------------------------ */
const VIEWS = ['home', 'browse', 'saved', 'about', 'more'];
const HOME_TITLE = document.title;
let view = 'home';
let loaded = false;   // a list of documents has arrived (or was saved on this device)

function setView(next) {
  view = next;
  document.body.dataset.view = view;
  document.querySelectorAll('#tabs a').forEach(function(a) {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  markMenuBar();
  if (view === 'browse') {
    $('searchPanel').hidden = false;
    $('searchToggle').setAttribute('aria-expanded', 'true');
  }
  if (view === 'about') renderSitePage(); else document.title = HOME_TITLE;
  if (view !== 'home') docFromLink = '';
  if (loaded) renderDocs();
}

function viewFromAddress() {
  const name = location.hash.slice(1).split('/')[0];   // #about/<page> belongs to About DIET
  return VIEWS.indexOf(name) !== -1 ? name : '';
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
  PICKERS.forEach(function(p) { fillPickList(p, [], {}); });

  let byHover = null;   // opened by passing over it: the click that follows must not close it
  const listOf = function(button) { return button.nextElementSibling; };
  function toggle(button, open) {
    // Only one list at a time: close the others at the same level, and the lists inside them.
    const level = button.classList.contains('subname') ? '.subname' : '.menuname,.subname';
    bar.querySelectorAll(level).forEach(function(b) {
      if (b === button || !b.hasAttribute('aria-expanded')) return;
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
    const chosen = event.target.closest('a,button');
    if (!chosen) return;
    closeAll();
    if (chosen.dataset.view === 'home' && loaded) clearFilters();
    if (chosen.dataset.go || chosen.dataset.value) {
      const list = chosen.closest('[data-pick]');   // looked up first: clearing the filters rewrites these lists
      clearFilters();
      if (list) choosePick(list.dataset.pick, chosen.dataset.value);
      location.hash = 'browse';
      if (view !== 'browse') setView('browse');
      window.scrollTo(0, 0);
      if (chosen.dataset.go === 'search') $('q').focus();
    }
  });
  bar.addEventListener('pointerover', function(event) {
    if (event.pointerType !== 'mouse' || !opened()) return;
    const button = event.target.closest('button[aria-expanded]');
    if (!button || button.getAttribute('aria-expanded') === 'true') return;
    if (button.classList.contains('subname') && !window.matchMedia('(min-width:1024px)').matches) return;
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
    const inSub = at.closest('.subdrawer');
    const move = function(list, step) { list[(list.indexOf(at) + step + list.length) % list.length].focus(); };
    if (key === 'Escape') {
      const back = inSub ? inSub.previousElementSibling : opened();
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
    } else if (key === 'ArrowRight' && at.classList.contains('subname')) {
      toggle(at, true);
      const first = listOf(at).querySelector('button');
      if (first) first.focus();
    } else if (key === 'ArrowLeft' && inSub) {
      toggle(inSub.previousElementSibling, false);
      inSub.previousElementSibling.focus();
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

// Documents > By category (intervention, coordinator): the names that have documents, with counts.
function fillPickList(p, names, counts) {
  document.querySelector('#menubar [data-pick="' + p.field + '"]').innerHTML = names.map(function(c) {
    return '<li><button type="button" data-value="' + esc(c) + '">' + esc(c) + '<small>' + counts[c] + '</small></button></li>';
  }).join('') || '<li class="none">' + (loaded ? 'No documents yet' : 'Loading…') + '</li>';
}

// Marks the open page in its list, and the name that list is under.
function markMenuBar() {
  const here = '#' + (view === 'about' ? location.hash.slice(1) : view);
  document.querySelectorAll('#menubar a').forEach(function(a) {
    if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('#menubar .menuname').forEach(function(name) {
    const list = name.nextElementSibling;
    name.classList.toggle('here', name.hasAttribute('aria-current') || !!(list && list.querySelector('[aria-current]')) ||
      (view === 'browse' && !!list && list.id === 'drawer-documents'));
  });
}

/* ------------------------------------------------------------------ */
/*  Loading data from the Apps Script back end                         */
/* ------------------------------------------------------------------ */
async function fetchFresh() {
  const controller = new AbortController();
  const timer = setTimeout(function() { controller.abort(); }, CONFIG.TIMEOUT_MS);
  try {
    const res = await fetch(CONFIG.API_URL + '?action=public&t=' + Date.now(), {
      signal: controller.signal,
      cache: 'no-store'
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = JSON.parse(await res.text());   // an error page (HTML) fails here and is handled below
    if (!data || data.ok !== true || !Array.isArray(data.documents) || !Array.isArray(data.categories)) {
      throw new Error('Unexpected response');
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function load() {
  const saved = readSaved();
  if (saved) {
    // Show the saved list at once; it is quietly replaced when the fresh one arrives.
    applyData(saved.data);
    showUpdated(saved.savedAt);
  }
  try {
    const data = await fetchFresh();
    applyData(data);
    saveCopy(data);
    showUpdated(Date.now());
    setStatus('', '');
  } catch (err) {
    if (saved) {
      setStatus('Could not reach the server, so you are seeing the list saved on ' + formatSaved(saved.savedAt) + '. Some items may be out of date.', 'warn');
    } else {
      $('docs').setAttribute('aria-busy', 'false');
      $('docs').innerHTML = '<div class="empty">Unable to load documents. Please check your internet connection.' +
        '<br><button type="button" class="btn" id="retryBtn">Try again</button></div>';
      $('retryBtn').addEventListener('click', function() {
        $('docs').innerHTML = '<div class="empty">Loading documents…</div>';
        load();
      });
      $('count').textContent = '';
      setStatus('', '');
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Rendering                                                          */
/* ------------------------------------------------------------------ */
const NEW_DAYS = 14;              // documents issued in the last 14 days get a "New" badge
let docFromLink = '';             // ?doc=<id> from a shared link: show just that document

function applyData(data) {
  loaded = true;
  allDocs = data.documents || [];
  allCats = data.categories || [];
  // Older back ends send no interventions list: fall back to the ones used by documents.
  allInterventions = Array.isArray(data.interventions) ? data.interventions.slice() : [];
  allDocs.forEach(function(d) {
    if (d.intervention && allInterventions.indexOf(d.intervention) === -1) allInterventions.push(d.intervention);
  });
  // Coordinators: the names in the Interventions sheet, plus any named only on a document.
  allCoordinators = Array.isArray(data.coordinators) ? data.coordinators.slice() : [];
  allDocs.forEach(function(d) {
    if (d.coordinator && allCoordinators.indexOf(d.coordinator) === -1) allCoordinators.push(d.coordinator);
  });
  allCoordinators.sort(function(a, b) { return a.localeCompare(b); });

  const years = Array.from(new Set(allDocs.map(function(d) {
    return d.issueDateIso ? String(d.issueDateIso).slice(0, 4) : '';
  }).filter(Boolean))).sort().reverse();

  const yearSelect = $('year');
  const chosen = yearSelect.value || yearSelect.dataset.wanted || '';
  yearSelect.innerHTML = '<option value="">All years</option>' +
    years.map(function(y) { return '<option value="' + esc(y) + '">' + esc(y) + '</option>'; }).join('');
  if (years.indexOf(chosen) !== -1) { yearSelect.value = chosen; delete yearSelect.dataset.wanted; }

  renderTiles();
  renderDocs();
  showSavedCount();
}

const PICKERS = [
  { id: 'fCategory', field: 'category', all: 'Category', names: function() { return allCats; } },
  { id: 'fIntervention', field: 'intervention', all: 'Intervention', names: function() { return allInterventions; } },
  { id: 'fCoordinator', field: 'coordinator', all: 'Coordinator', names: function() { return allCoordinators; } }
];
function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
function anyPicked() { return !!(picked.category || picked.intervention || picked.coordinator); }
function pickedMatch(d) {
  return PICKERS.every(function(p) { return !picked[p.field] || d[p.field] === picked[p.field]; });
}

// Fills each dropdown with the names that have documents (and the chosen one), with counts.
function renderTiles() {
  PICKERS.forEach(function(p) {
    const counts = {};
    allDocs.forEach(function(d) { const g = d[p.field]; if (g) counts[g] = (counts[g] || 0) + 1; });
    const names = p.names().filter(function(c) { return counts[c] || c === picked[p.field]; });
    if (picked[p.field] && names.indexOf(picked[p.field]) === -1) names.push(picked[p.field]);
    const select = $(p.id);
    select.innerHTML = '<option value="">' + esc(p.all) + '</option>' + names.map(function(c) {
      return '<option value="' + esc(c) + '">' + esc(c) + ' (' + (counts[c] || 0) + ')</option>';
    }).join('');
    select.value = picked[p.field];
    select.classList.toggle('on', !!picked[p.field]);
    fillPickList(p, names.filter(function(c) { return counts[c]; }), counts);
  });
}

function choosePick(field, value) {
  picked[field] = value || '';
  docFromLink = '';
  renderTiles();
  renderDocs();
}

function clearFilters() {
  picked.category = picked.intervention = picked.coordinator = '';
  docFromLink = '';
  $('q').value = '';
  $('year').value = '';
  $('sort').value = 'new';
  CardKit.reset();
  renderTiles();
  renderDocs();
}

// Every word typed must appear somewhere (in any order), ignoring case.
function matches(d, words) {
  if (!words.length) return true;
  const hay = [d.title, d.category, d.intervention, d.coordinator, d.referenceNumber, d.description, d.issueDate]
    .join(' ').toLowerCase();
  return words.every(function(w) { return hay.indexOf(w) !== -1; });
}

function isNew(d) {
  const t = dateValue(d.issueDateIso);
  return t && (Date.now() - t) < NEW_DAYS * 864e5 && t <= Date.now() + 864e5;
}

function filtersActive() {
  return !!(anyPicked() || docFromLink || $('q').value.trim() || $('year').value || $('sort').value !== 'new' || CardKit.active());
}

// The Search button shows or hides the search box, year, sort and dates. It stays coloured
// while any of those is in use, so a hidden search is never forgotten.
function searchInUse() {
  return !!($('q').value.trim() || $('year').value || $('sort').value !== 'new' || CardKit.active());
}
function setSearchOpen(open) {
  $('searchPanel').hidden = !open;
  $('searchToggle').setAttribute('aria-expanded', String(open));
  if (open) $('q').focus();
}
function markSearchToggle() { $('searchToggle').classList.toggle('on', searchInUse()); }

function renderDocs() {
  markSearchToggle();
  const words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const year = $('year').value;
  const sort = $('sort').value;

  const onlySaved = view === 'saved';   // every saved document, whatever was searched before
  let docs = onlySaved ? allDocs.filter(isSaved) : CardKit.filter(allDocs.filter(function(d) {
    return (!docFromLink || String(d.id) === docFromLink) &&
      pickedMatch(d) &&
      (!year || String(d.issueDateIso || '').slice(0, 4) === year);
  }), $('q').value, function(d) { return matches(d, words); });

  docs.sort(function(a, b) {
    if (sort === 'az') return String(a.title || '').localeCompare(String(b.title || ''));
    // Newest first = last uploaded on top, whatever date is on the letter; same day: by number.
    const diff = dateValue(b.uploadedAtIso || b.issueDateIso) - dateValue(a.uploadedAtIso || a.issueDateIso) ||
      (Number(b.serial) || 0) - (Number(a.serial) || 0);
    return sort === 'old' ? -diff : diff;
  });

  let heading = 'Latest documents';
  if (onlySaved) heading = 'Saved documents';
  else if (docFromLink) heading = 'Shared document';
  else if (anyPicked()) heading = [picked.category, picked.intervention, picked.coordinator].filter(Boolean).join(' · ');
  else if (words.length || year) heading = 'Search results';
  $('documents').textContent = heading;
  $('count').textContent = plural(docs.length, 'document', 'documents');
  $('clearBtn').hidden = onlySaved || !filtersActive();
  $('docs').setAttribute('aria-busy', 'false');
  saveUrlState();

  if (!docs.length) {
    let msg;
    if (onlySaved) msg = 'Nothing saved yet. Press the bookmark on a document to keep it here, on this device.';
    else if (docFromLink) msg = 'This document is no longer published. It may have been replaced or withdrawn.';
    else if (!allDocs.length) msg = 'No documents have been published yet. Please check again soon.';
    else if (anyPicked() && !words.length && !year) msg = 'Nothing has been published under this choice yet.';
    else msg = 'No documents match your search. Try fewer words, or another choice or year.';
    $('docs').innerHTML = '<div class="empty">' + msg +
      (!onlySaved && filtersActive() ? '<br><button type="button" class="linkbtn" data-act="clear">Show all documents</button>' : '') + '</div>';
    return;
  }

  $('docs').innerHTML = docs.map(function(d) {
    const view = driveLink(d.viewUrl);
    const download = driveLink(d.downloadUrl);
    const alt = httpsLink(d.altUrl);
    return '<article class="doc">' +
      '<button type="button" class="savebtn" data-act="save" data-id="' + esc(d.id) + '" aria-pressed="' + isSaved(d) + '" aria-label="Save ' + esc(d.title) +
        '" title="' + (isSaved(d) ? 'Remove from Saved' : 'Save on this device') + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v17l-6-4.5L6 21z"/></svg></button>' +
      CardKit.serialHtml(d) +
      '<div class="tags">' +
        (isNew(d) ? '<span class="tag new">New</span>' : '') +
        (d.category ? '<span class="tag">' + esc(d.category) + '</span>' : '') +
        (d.intervention ? '<span class="tag soft">' + esc(d.intervention) + '</span>' : '') +
      '</div>' +
      '<h3>' + esc(d.title) + '</h3>' +
      '<dl class="facts">' +
        (d.office ? '<div><dt>Office</dt><dd>' + esc(d.office) + '</dd></div>' : '') +
        (d.issueDate ? '<div><dt>Dated:</dt><dd>' + esc(d.issueDate) + '</dd></div>' : '') +
        (d.referenceNumber ? '<div><dt>Ref. no.</dt><dd>' + esc(d.referenceNumber) + '</dd></div>' : '') +
      '</dl>' +
      (d.description ? '<p class="desc">' + esc(d.description) + '</p>' : '') +
      CardKit.trailHtml(d) +
      '<div class="actions">' +
        (view ? '<a class="btn" href="' + esc(view) + '" target="_blank" rel="noopener noreferrer" aria-label="View ' + esc(d.title) + ' (opens in a new tab)">View</a>' : '') +
        (download ? '<a class="btn secondary" href="' + esc(download) + '" target="_blank" rel="noopener noreferrer" aria-label="Download ' + esc(d.title) + '">Download</a>' : '') +
        '<button type="button" class="btn secondary" data-act="share" data-id="' + esc(d.id) + '" aria-label="Share ' + esc(d.title) + '">Share</button>' +
        (alt ? '<a class="btn ghost" href="' + esc(alt) + '" target="_blank" rel="noopener noreferrer" aria-label="Alternate link for ' + esc(d.title) + '">Alternate link</a>' : '') +
      '</div>' +
      CardKit.uploaderHtml(d.uploadedBy, d.uploaderEmail, d.uploadedAt) +
      '</article>';
  }).join('');
}

/* ------------------------------------------------------------------ */
/*  Shareable links: the address bar keeps the current view            */
/* ------------------------------------------------------------------ */
function siteUrl() { return location.origin + location.pathname; }

function saveUrlState() {
  if (!window.history || !history.replaceState) return;
  const p = new URLSearchParams();
  if (docFromLink) p.set('doc', docFromLink);
  else {
    if ($('q').value.trim()) p.set('q', $('q').value.trim());
    PICKERS.forEach(function(x) { if (picked[x.field]) p.set(x.field, picked[x.field]); });
    if ($('year').value) p.set('year', $('year').value);
  }
  const qs = p.toString();
  const next = siteUrl() + (qs ? '?' + qs : '') + location.hash;
  if (next !== location.href) history.replaceState(null, '', next);
}

function readUrlState() {
  const p = new URLSearchParams(location.search);
  docFromLink = p.get('doc') || '';
  PICKERS.forEach(function(x) { picked[x.field] = p.get(x.field) || ''; });
  if (p.get('q')) $('q').value = p.get('q');
  if (p.get('year')) $('year').dataset.wanted = p.get('year');
}

function shareDoc(id) {
  const d = allDocs.find(function(x) { return String(x.id) === String(id); });
  if (!d) return;
  const url = siteUrl() + '?doc=' + encodeURIComponent(d.id);
  const text = [d.title, d.referenceNumber ? 'Ref. no. ' + d.referenceNumber : '', 'DIET Chamba'].filter(Boolean).join('\n');
  if (navigator.share) {
    navigator.share({ title: d.title, text: text, url: url }).catch(function() { /* cancelled */ });
    return;
  }
  // Desktop browsers without the share sheet: open WhatsApp with the text ready.
  window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank', 'noopener');
}

/* ------------------------------------------------------------------ */
/*  Footer links, install button, service worker                       */
/* ------------------------------------------------------------------ */
function buildFooterLinks() {
  const host = $('footerLinks');
  const links = [];
  const staff = /^[\w-]+\.html$/.test(CONFIG.STAFF_URL) ? CONFIG.STAFF_URL : httpsLink(CONFIG.STAFF_URL);
  // Staff login opens in the same window, so in the installed app the staff pages (on this
  // website: admin.html, staff-area.html) open full screen, Back returns to the website and
  // the sign-in stays on the device. Before, it opened a separate browser tab that Back closed.
  if (staff) links.push('<a href="' + esc(staff) + '" data-staff-text="Staff area">Staff login</a>');
  if (httpsLink(CONFIG.MEMBERS_URL)) links.push('<a href="' + esc(CONFIG.MEMBERS_URL) + '" target="_blank" rel="noopener noreferrer">Members area</a>');
  host.innerHTML = links.join('');

  // Also in the header and on the More page, so it is easy to reach from the installed app.
  if (staff) {
    [$('staffLink'), $('moreStaff')].forEach(function(link) {
      link.href = staff;
      link.hidden = false;
    });
  }
}

function showUpdated(ms) {
  $('updated').textContent = ms ? 'List updated ' + formatSaved(ms) : '';
}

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
  PICKERS.forEach(function(x) {
    $(x.id).addEventListener('change', function() { choosePick(x.field, this.value); });
  });
  $('docs').addEventListener('click', function(event) {
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    if (button.dataset.act === 'share') shareDoc(button.dataset.id);
    if (button.dataset.act === 'save') toggleSaved(button.dataset.id);
    if (button.dataset.act === 'clear') clearFilters();
  });
  $('clearBtn').addEventListener('click', clearFilters);
  $('searchToggle').addEventListener('click', function() { setSearchOpen($('searchPanel').hidden); });
  CardKit.mount($('dateBar'), function() { docFromLink = ''; renderDocs(); });

  let typing;
  $('q').addEventListener('input', function() {
    docFromLink = '';
    clearTimeout(typing);
    typing = setTimeout(renderDocs, 150);
  });
  $('q').addEventListener('keydown', function(event) {
    if (event.key === 'Escape') { $('q').value = ''; renderDocs(); }
    if (event.key === 'Enter') { event.preventDefault(); $('documents').focus(); }
  });
  $('year').addEventListener('change', function() { docFromLink = ''; renderDocs(); });
  $('sort').addEventListener('change', renderDocs);
  // The menu. Each page has its own address (#saved ...), so the phone's Back button works.
  $('tabs').addEventListener('click', function(event) {
    const link = event.target.closest('a[data-view]');
    if (!link) return;
    if (link.dataset.view === 'home' && loaded) clearFilters();
    window.scrollTo(0, 0);
  });
  window.addEventListener('hashchange', function() {
    const next = viewFromAddress() || (location.hash ? '' : 'home');   // #documents only moves down the page
    if (!next) return;
    setView(next);
    window.scrollTo(0, 0);
  });
  window.addEventListener('storage', function(event) {
    if (event.key !== SAVED_KEY || !loaded) return;
    readSavedIds();
    renderDocs();
    showSavedCount();
  });
  [$('installBtn'), $('installMore')].forEach(function(b) {
    b.addEventListener('click', function() {
      if (!installPrompt) return;
      installPrompt.prompt();
      installPrompt = null;
      showInstall(false);
    });
  });
  $('yearNow').textContent = String(new Date().getFullYear());

  buildMenuBar();
  readUrlState();
  if ($('q').value || $('year').dataset.wanted) { $('searchPanel').hidden = false; $('searchToggle').setAttribute('aria-expanded', 'true'); }
  readSavedIds();
  // A link that carries a search opens Browse; a shared document opens on Home.
  setView(viewFromAddress() || ($('q').value || $('year').dataset.wanted || anyPicked() ? 'browse' : 'home'));
  buildFooterLinks();
  load();
});

// Long subject, From/To and description are cut with "…"; a tap shows all of it.
document.addEventListener('click', function(ev) {
  var t = ev.target.closest && ev.target.closest('.doc h3, .doc .desc, .doc .facts dd');
  if (t && !ev.target.closest('a,button')) t.classList.toggle('shown');
});
