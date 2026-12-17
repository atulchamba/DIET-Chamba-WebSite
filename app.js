'use strict';

/* ------------------------------------------------------------------ */
/*  SETTINGS - the only part you normally need to edit                 */
/* ------------------------------------------------------------------ */
const CONFIG = {
  // The PUBLIC Apps Script deployment URL (Execute as: Me, access: Anyone), ending in /exec
  API_URL: 'https://script.google.com/macros/s/AKfycbzbdI0FQErmyLfr5Hu_sdq4ThYgALWopY9QW8Eyqcc_1jz0fn9Tz0fEPbnWFGGP56an/exec',

  // Optional footer links. Leave '' to hide a link.
  // STAFF_URL: the full staff sign-in link (used exactly as written).
  // MEMBERS_URL: the full URL of the Members area, if you want it linked publicly.
  STAFF_URL: 'https://script.google.com/macros/s/AKfycbwB2rDUAMR5ONnpwNdgiE5Jr6ok-08Ypo_eV1PlsrAzHpPRcyENtN0wGoZQpcHjLbJk/exec?page=login',
  MEMBERS_URL: '',

  STORAGE_KEY: 'diet-chamba-public-v1',
  MODE_KEY: 'diet-chamba-browse-mode',
  TIMEOUT_MS: 25000
};

let allDocs = [];
let allCats = [];
let allInterventions = [];
let browseMode = 'category';   // 'category' or 'intervention'
let activeCat = '';            // the chosen category or intervention ('' = all)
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
    applyData(saved.data);
    setStatus('Showing the copy saved on this device while checking for updates…', '');
  }
  try {
    const data = await fetchFresh();
    applyData(data);
    saveCopy(data);
    setStatus('', '');
  } catch (err) {
    if (saved) {
      setStatus('Could not reach the server, so you are seeing the copy saved on ' + formatSaved(saved.savedAt) + '. Some items may be out of date.', 'warn');
    } else {
      $('docs').innerHTML = '<div class="empty">Unable to load documents. Please check your internet connection and try again.</div>';
      $('count').textContent = '';
      setStatus('', '');
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Rendering                                                          */
/* ------------------------------------------------------------------ */
function applyData(data) {
  allDocs = data.documents || [];
  allCats = data.categories || [];
  // Older back ends send no interventions list: fall back to the ones used by documents.
  allInterventions = Array.isArray(data.interventions) ? data.interventions.slice() : [];
  allDocs.forEach(function(d) {
    if (d.intervention && allInterventions.indexOf(d.intervention) === -1) allInterventions.push(d.intervention);
  });

  renderTiles();

  const years = Array.from(new Set(allDocs.map(function(d) {
    return d.issueDateIso ? String(d.issueDateIso).slice(0, 4) : '';
  }).filter(Boolean))).sort().reverse();

  const yearSelect = $('year');
  const chosen = yearSelect.value;
  yearSelect.innerHTML = '<option value="">All years</option>' +
    years.map(function(y) { return '<option value="' + esc(y) + '">' + esc(y) + '</option>'; }).join('');
  if (years.indexOf(chosen) !== -1) yearSelect.value = chosen;

  renderDocs();
}

function docGroup(d) { return browseMode === 'intervention' ? d.intervention : d.category; }

function browseTitle() { return browseMode === 'intervention' ? 'Browse by Intervention' : 'Browse by Category'; }

function renderTiles() {
  const names = browseMode === 'intervention' ? allInterventions : allCats;
  const icon = browseMode === 'intervention' ? '🎯' : '📁';
  const counts = {};
  allDocs.forEach(function(d) { const g = docGroup(d); if (g) counts[g] = (counts[g] || 0) + 1; });

  if (activeCat && names.indexOf(activeCat) === -1) activeCat = '';
  $('catTitle').textContent = activeCat || browseTitle();

  if (!names.length) {
    if (!allDocs.length) { $('categories').innerHTML = ''; return; }   // nothing loaded yet
    $('categories').innerHTML = '<div class="empty">' +
      (browseMode === 'intervention' ? 'No interventions have been listed yet.' : 'No categories have been listed yet.') + '</div>';
    return;
  }
  $('categories').innerHTML = names.map(function(c) {
    const n = counts[c] || 0;
    return '<button type="button" class="cat' + (c === activeCat ? ' active' : '') + '" aria-pressed="' + (c === activeCat) + '" data-category="' + esc(c) + '">' +
      '<span aria-hidden="true">' + icon + '</span><strong>' + esc(c) + '</strong><small>' +
      (n ? n + (n === 1 ? ' document' : ' documents') : 'No documents yet') + '</small></button>';
  }).join('');
}

function setMode(mode) {
  if (mode !== 'category' && mode !== 'intervention') mode = 'category';
  if (mode !== browseMode) activeCat = '';
  browseMode = mode;
  try { localStorage.setItem(CONFIG.MODE_KEY, mode); } catch (e) { /* not essential */ }
  document.querySelectorAll('.seg').forEach(function(button) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  });
  renderTiles();
  renderDocs();
}

function chooseCat(category) {
  activeCat = activeCat === category ? '' : category;
  $('catTitle').textContent = activeCat || browseTitle();
  document.querySelectorAll('.cat').forEach(function(button) {
    const on = button.dataset.category === activeCat && !!activeCat;
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', String(on));
  });
  renderDocs();
}

function showAll() {
  activeCat = '';
  $('catTitle').textContent = browseTitle();
  document.querySelectorAll('.cat').forEach(function(button) {
    button.classList.remove('active');
    button.setAttribute('aria-pressed', 'false');
  });
  renderDocs();
}

function renderDocs() {
  const q = $('q').value.trim().toLowerCase();
  const year = $('year').value;
  const sort = $('sort').value;

  const docs = allDocs.filter(function(d) {
    return (!activeCat || docGroup(d) === activeCat) &&
      (!year || String(d.issueDateIso || '').slice(0, 4) === year) &&
      [d.title, d.category, d.intervention, d.referenceNumber, d.description].join(' ').toLowerCase().indexOf(q) !== -1;
  });

  docs.sort(function(a, b) {
    if (sort === 'az') return String(a.title || '').localeCompare(String(b.title || ''));
    return sort === 'old'
      ? dateValue(a.issueDateIso) - dateValue(b.issueDateIso)
      : dateValue(b.issueDateIso) - dateValue(a.issueDateIso);
  });

  $('count').textContent = docs.length + ' document(s)';

  if (!docs.length) {
    $('docs').innerHTML = '<div class="empty">No documents match your search. Try another keyword, ' + (browseMode === 'intervention' ? 'intervention' : 'category') + ' or year.</div>';
    return;
  }

  $('docs').innerHTML = docs.map(function(d) {
    const view = driveLink(d.viewUrl);
    const download = driveLink(d.downloadUrl);
    const alt = httpsLink(d.altUrl);
    return '<article class="doc">' +
      '<h3>' + esc(d.title) + '</h3>' +
      '<div class="meta">' + esc(d.category) + ' · ' + esc(d.issueDate || 'Date not specified') + '</div>' +
      (d.intervention ? '<div class="meta">Intervention: ' + esc(d.intervention) + '</div>' : '') +
      (d.referenceNumber ? '<div class="meta">Reference: ' + esc(d.referenceNumber) + '</div>' : '') +
      '<p class="desc">' + esc(d.description || 'No description provided.') + '</p>' +
      '<div class="actions">' +
        (view ? '<a class="btn" href="' + esc(view) + '" target="_blank" rel="noopener noreferrer" aria-label="View ' + esc(d.title) + ' (opens in a new tab)">View document</a>' : '') +
        (download ? '<a class="btn secondary" href="' + esc(download) + '" target="_blank" rel="noopener noreferrer" aria-label="Download ' + esc(d.title) + '">Download</a>' : '') +
        (alt ? '<a class="btn secondary" href="' + esc(alt) + '" target="_blank" rel="noopener noreferrer" aria-label="Alternate link for ' + esc(d.title) + '">Alternate link</a>' : '') +
      '</div></article>';
  }).join('');
}

/* ------------------------------------------------------------------ */
/*  Footer links, install button, service worker                       */
/* ------------------------------------------------------------------ */
function buildFooterLinks() {
  const host = $('footerLinks');
  const links = [];
  const staff = httpsLink(CONFIG.STAFF_URL);
  // Google sign-in cannot run inside the installed app, so the link opens in the browser
  // (on Android an in-app browser tab, on iPhone Safari) and the user returns with Back.
  if (staff) links.push('<a href="' + esc(staff) + '" target="_blank" rel="noopener noreferrer">Staff login</a>');
  if (httpsLink(CONFIG.MEMBERS_URL)) links.push('<a href="' + esc(CONFIG.MEMBERS_URL) + '" target="_blank" rel="noopener noreferrer">Members area</a>');
  host.innerHTML = links.join('');

  // Also show Staff login in the top menu, so it is easy to reach from the installed app.
  const navLink = $('staffLink');
  if (navLink && staff) {
    navLink.href = staff;
    navLink.hidden = false;
  }
}

window.addEventListener('beforeinstallprompt', function(event) {
  event.preventDefault();
  installPrompt = event;
  $('installBtn').hidden = false;
});

window.addEventListener('appinstalled', function() {
  installPrompt = null;
  $('installBtn').hidden = true;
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
  $('categories').addEventListener('click', function(event) {
    const button = event.target.closest('button[data-category]');
    if (button) chooseCat(button.dataset.category);
  });
  document.querySelectorAll('.seg').forEach(function(button) {
    button.addEventListener('click', function() { setMode(button.dataset.mode); });
  });
  try { setMode(localStorage.getItem(CONFIG.MODE_KEY) || 'category'); } catch (e) { setMode('category'); }
  $('q').addEventListener('input', renderDocs);
  $('year').addEventListener('change', renderDocs);
  $('sort').addEventListener('change', renderDocs);
  $('homeLink').addEventListener('click', function(event) { event.preventDefault(); showAll(); });
  $('installBtn').addEventListener('click', function() {
    if (!installPrompt) return;
    installPrompt.prompt();
    installPrompt = null;
    $('installBtn').hidden = true;
  });

  buildFooterLinks();
  load();
});
