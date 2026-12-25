/**
 * DIET Chamba WebSite - "All users" documents (user, 25 Dec 2026: no document is open to the public)
 *
 * A document is "All users" (everyone who can sign in, whatever their role or group) or "Private"
 * (the ticked groups or people). "All users" took the place of "Public". A row that still says
 * "Public" is read as "All users", so it is never shown to anybody without a sign-in.
 *
 * Google Drive: no file is open to "anyone with the link". Files of All users documents are kept in
 * the folder "All users (everyone who can sign in)", which is shared, as viewers, with exactly the
 * people on the sign-in access list. People with a role reach it through the Documents folder.
 * When the access list changes, the folder follows (refreshAccessList_, and every 15 minutes).
 *
 * Going live: the timer moves the old Public documents as soon as this version has been used once
 * by a signed-in person; the owner can do it at once with Owner tools > "Close public access".
 */

const ALL_USERS_LIVE_PROP = 'ALL_USERS_SINCE';
const ALL_USERS_FOLDER_PROP = 'ALL_USERS_FOLDER_ID';
const ALL_USERS_FOLDER_NAME = 'All users (everyone who can sign in)';
const ALL_USERS_FAILED_CACHE = 'ALL_USERS_NOT_SHARED';
const DRIVE_SHARE_LIMIT = 600;   // Google Drive's limit of single email addresses

/** True for "All users", and for its old name "Public". */
function isAllUsers_(value) {
  const v = String(value || '').trim();
  return v === APP.ALL_USERS || v === APP.OLD_PUBLIC;
}

/** Noted when a signed-in person opens a page of this version, so that the timer (which runs new code as soon as it is merged) waits until it is live. */
function noteAllUsersLive_() {
  try {
    const props = PropertiesService.getScriptProperties();
    if (!props.getProperty(ALL_USERS_LIVE_PROP)) props.setProperty(ALL_USERS_LIVE_PROP, new Date().toISOString());
  } catch (e) { /* the next page load tries again */ }
}

/** The Drive folder of All users documents, made when first needed (its people are added by shareAllUsersFolder_). */
function allUsersFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(ALL_USERS_FOLDER_PROP);
  if (id) return DriveApp.getFolderById(id);
  const folder = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).createFolder(ALL_USERS_FOLDER_NAME);
  props.setProperty(ALL_USERS_FOLDER_PROP, folder.getId());
  return folder;
}

/** One key per Google account: Gmail ignores dots and capital letters, and Drive may show either form. */
function accountKey_(email) {
  const e = normaliseEmail_(email);
  const m = e.match(/^([^@]+)@(gmail|googlemail)\.com$/);
  return m ? m[1].replace(/\./g, '') + '@gmail.com' : e;
}

/** Everyone on the access list who needs the folder shared with them: { accountKey: email }. */
function allUsersEmails_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  const owner = accountKey_(websiteOwnerEmail_());
  const out = {};
  Object.keys(all).forEach(function(k) {
    if (k.indexOf(ACL_PREFIX) !== 0) return;
    const email = k.slice(ACL_PREFIX.length);
    let entry = null;
    try { entry = JSON.parse(all[k]); } catch (e) { entry = null; }
    if (!entry || entry.r || !isValidEmail_(email) || accountKey_(email) === owner) return;
    if ((entry.g && entry.g.length) || entry.l) out[accountKey_(email)] = email;
  });
  return out;
}

/**
 * Makes the folder's viewers equal to the people who can sign in, until budgetMs is used up; the
 * timer goes on from there. An address Google refuses is tried again after 6 hours.
 * Returns { left, failed: [emails], total }.
 */
function shareAllUsersFolder_(budgetMs) {
  const started = Date.now();
  const folder = allUsersFolder_();
  const wanted = allUsersEmails_();
  const has = {};
  folder.getViewers().forEach(function(u) { const e = u.getEmail(); if (e) has[accountKey_(e)] = e; });

  const cache = CacheService.getScriptCache();
  let refused = {};
  try { refused = JSON.parse(cache.get(ALL_USERS_FAILED_CACHE) || '{}') || {}; } catch (e) { refused = {}; }

  // Whoever can no longer sign in goes first.
  Object.keys(has).filter(function(k) { return !wanted[k]; }).forEach(function(k) {
    try { folder.removeViewer(has[k]); } catch (e) { console.warn('All users folder: ' + has[k] + ' not removed: ' + e.message); }
  });
  let left = 0;
  let news = false;
  Object.keys(wanted).filter(function(k) { return !has[k]; }).forEach(function(k) {
    if (refused[k]) return;
    if (Date.now() - started > budgetMs) { left++; return; }
    try {
      // Not folder.addViewer(): that sends each person an email from Google.
      Drive.Permissions.create({ type: 'user', role: 'reader', emailAddress: wanted[k] }, folder.getId(), { sendNotificationEmail: false });
    } catch (e) {
      refused[k] = 1;
      news = true;
      console.warn('All users folder not shared with ' + wanted[k] + ': ' + e.message);
    }
  });
  if (news) { try { cache.put(ALL_USERS_FAILED_CACHE, JSON.stringify(refused), 21600); } catch (e) { /* tried again next time */ } }
  return { left: left, failed: Object.keys(refused).filter(function(k) { return wanted[k] && !has[k]; }).map(function(k) { return wanted[k]; }),
    total: Object.keys(wanted).length };
}

/** After the access list changed. Never throws; does nothing before the folder exists. */
function allUsersFollowAccess_() {
  try {
    if (PropertiesService.getScriptProperties().getProperty(ALL_USERS_FOLDER_PROP)) shareAllUsersFolder_(15 * 1000);
  } catch (e) { console.warn('All users folder not updated: ' + e.message); }
}

/**
 * Takes away the single shares of a file that is about to be open to all users, so that later only
 * the folder decides. Whoever still has to act on the letter keeps the file. The file must be
 * outside the shared folders: shares a folder gives cannot be taken from one file.
 */
function dropDirectShares_(file, docId) {
  const keep = letterHolders_(docId).map(accountKey_);
  file.getViewers().forEach(function(u) {
    const e = u.getEmail();
    if (!e || keep.indexOf(accountKey_(e)) !== -1) return;
    try { file.removeViewer(e); } catch (err) { console.warn('Still shared with ' + e + ': ' + err.message); }
  });
}

/**
 * Closes the link of every document still called Public and makes it an All users document.
 * A row changes its name only after its file is closed, so one that fails is tried again.
 * Returns { moved, failed: [messages], left }.
 */
function movePublicDocuments_(budgetMs) {
  const started = Date.now();
  const out = { moved: 0, failed: [], left: 0 };
  const sh = db_().getSheetByName(APP.SHEET);
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getDataRange().getValues().forEach(function(r, i) {
    if (!i || !r[0] || String(r[9]).trim() !== APP.OLD_PUBLIC) return;
    if (Date.now() - started > budgetMs) { out.left++; return; }
    const access = windowAccess_(String(r[10]), toDate_(r[14]), toDate_(r[15]), Date.now());
    let file = null;
    try { file = DriveApp.getFileById(String(r[8])); } catch (e) { file = null; }   // missing in Drive: nothing to close
    try {
      const warning = file ? applyDocumentAccess_(file, APP.ALL_USERS, access.effectiveStatus, r[AUDIENCE_COL - 1], docPlace_(r)) : '';
      if (warning) out.failed.push('"' + String(r[1] || '').slice(0, 60) + '":' + warning);
      const saved = writeDocumentCellById_(sh, r[0], i + 1, 10, APP.ALL_USERS, function() {
        audit_('Website', 'PUBLIC_TO_ALL_USERS', String(r[0]), String(r[1] || '').slice(0, 120) + ' | ' + String(r[10] || ''));
      }, String(r[9]));
      if (saved) out.moved++; else out.left++;
    } catch (e) {
      out.failed.push('"' + String(r[1] || '').slice(0, 60) + '": ' + e.message);
    }
  });
  if (out.moved) noteChange_();
  return out;
}

/** Every 15 minutes (visibilityTick_). Returns problems for the owner's email. */
function allUsersTick_() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(ALL_USERS_LIVE_PROP)) return [];
  const moved = movePublicDocuments_(60 * 1000);
  const shared = shareAllUsersFolder_(60 * 1000);
  const problems = moved.failed.slice();
  if (shared.total > DRIVE_SHARE_LIMIT - 50) {
    problems.push(shared.total + ' people can sign in, and Google Drive shares a folder with about ' + DRIVE_SHARE_LIMIT +
      ' single addresses. The All users folder needs a Google Group for more.');
  }
  return problems;
}

/**
 * Owner tools: does the move at once, then checks every document file and closes any link that is
 * still open to anyone. Safe to run again.
 */
function closePublicAccess() {
  requireOwner_();
  const started = Date.now();
  noteAllUsersLive_();
  CacheService.getScriptCache().remove(ALL_USERS_FAILED_CACHE);
  const moved = movePublicDocuments_(120 * 1000);
  Logger.log(moved.moved + ' document(s) changed from Public to All users.' + (moved.left ? ' ' + moved.left + ' left: run this again.' : ''));
  moved.failed.forEach(function(x) { Logger.log(x); });

  const shared = shareAllUsersFolder_(90 * 1000);
  Logger.log('People who can sign in (without a role): ' + shared.total + '. ' + (shared.left ? shared.left + ' are still being added, every 15 minutes.' : 'The All users folder is shared with them.'));
  if (shared.failed.length) Logger.log('Google could not share with: ' + shared.failed.join(', ') + ' (no Google account with that address).');

  let checked = 0, closed = 0, unchecked = 0;
  getAllDocuments_().forEach(function(d) {
    if (!d.fileId) return;
    [d.fileId].concat(issueCompanionFiles_(d.fileId)).forEach(function(id) {
      if (Date.now() - started > 4.5 * 60 * 1000) { unchecked++; return; }
      try {
        const file = DriveApp.getFileById(id);
        checked++;
        if (file.getSharingAccess() === DriveApp.Access.PRIVATE) return;
        file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
        closed++;
        Logger.log('Closed the open link of "' + d.title + '".');
      } catch (e) {
        unchecked++;
        Logger.log('Not checked: "' + d.title + '": ' + e.message);
      }
    });
  });
  Logger.log('Checked ' + checked + ' file(s): ' + (closed ? closed + ' were open to anyone with the link and are closed now.' : 'none is open to anyone with the link.') +
    (unchecked ? ' ' + unchecked + ' could not be checked: run this again.' : ''));
}
