/**
 * DIET Chamba WebSite - owner tools
 *
 * An "Owner tools" tab in Admin, shown only to the Google account that owns the website's
 * Documents folder (and only when that account is also an Administrator). It links to the
 * Apps Script project, the database spreadsheet and the Drive folders, and runs the one-time
 * maintenance tasks that would otherwise need the Apps Script editor.
 */

/** Maintenance tasks the owner may run from Admin. Only functions that exist are offered. */
const OWNER_TASKS = [
  { fn: 'organiseDriveFolders', label: 'Sort Drive files into intervention folders',
    note: 'Moves every file into the folder of its intervention ("General (no intervention)" when it has none) and refreshes its Drive details. Safe to run again.' },
  { fn: 'adoptUploadedFilesNow', label: 'Make the website own every uploaded file',
    note: 'Copies files that staff uploaded before the new sign-in (they own those) into your Drive. Also runs by itself every 15 minutes.' },
  { fn: 'closePublicAccess', label: 'Close public access to documents',
    note: 'Changes every Public document to All users, shares the All users folder with everyone who can sign in, and checks that no document can be opened by just anyone with the link. The timer also does the first two. Safe to run again.' },
  { fn: 'refreshAccessListNow', label: 'Refresh who can sign in',
    note: 'Rebuilds the sign-in access list from the Staff sheet (everyone who can sign in) and the DEO directory.' },
  { fn: 'previewInterventionStaff', label: 'Preview: coordinators into DIET',
    note: 'Lists who would join or leave the DIET group if the Interventions sheet decided it. Changes nothing.' },
  { fn: 'startInterventionStaffSync', label: 'Start syncing coordinators into DIET',
    note: 'Copies the people in the DIET group into the Interventions sheet, then keeps the DIET group equal to the emails in that sheet. Run the preview first.' },
  { fn: 'stopInterventionStaffSync', label: 'Stop syncing coordinators into DIET',
    note: 'The Interventions sheet stops changing the DIET group. Nobody loses access.' },
  { fn: 'linkInterventionsByMobile', label: 'Link interventions to coordinators by WhatsApp number',
    note: 'Each intervention finds its coordinator in the Staff sheet by WhatsApp number. Lists coordinators still found by email (not in the Staff sheet, or no WhatsApp number there). Also runs by itself every 15 minutes. Safe to run again.' },
  { fn: 'mergeRestrictedIntoPrivate', label: 'Turn Restricted documents into Private',
    note: 'Run once: documents are only All users or Private now. Renames Restricted to Private and gives every Private document the Staff sharing. Safe to run again.' },
  { fn: 'rebuildMembersIndex', label: 'Rebuild the Users’ area list',
    note: 'Rewrites the list of Private documents that the Users’ area shows.' },
  { fn: 'setupGroups', label: 'Set up user groups',
    note: 'Creates any missing group lists. Safe to run again.' },
  { fn: 'checkMissingFiles', label: 'Check for missing files',
    note: 'Lists documents whose Drive file is missing. Changes nothing.' },
  { fn: 'reportFileOwners', label: 'Show who owns the files',
    note: 'Counts the Drive files per owner. Changes nothing.' },
  { fn: 'lockSensitiveSheets', label: 'Protect the sensitive sheets',
    note: 'Makes the Staff, Categories and Interventions sheets editable only by you and Administrators.' },
  { fn: 'installLetterReminders', label: 'Install letter reminders',
    note: 'Every morning: reminds coordinators of overdue letters (every 3 days while overdue). Safe to run again.' },
  { fn: 'installWebsiteBackup', label: 'Install the nightly backup',
    note: 'Sets up the daily Drive backup. Safe to run again.' },
  { fn: 'blockRestrictedDownloads', label: 'Block downloads of Private files',
    note: 'Turns off Download, Print and Copy in Drive for people who can only view Private files. New and edited documents get this automatically. Safe to run again.' },
  { fn: 'resetStaffSignIn', label: 'Reset the staff sign-in',
    note: 'Forgets which sign-in page the website trusts. Staff cannot sign in until you open the sign-in link once yourself.' },
  { fn: 'checkNewSheets', label: 'New sheets for schools and staff: check',
    note: 'Lists what would move into the new sheets, and what is not clear. Changes nothing.' },
  { fn: 'moveToNewSheets', label: 'New sheets for schools and staff: move the data', confirm: 'MOVE',
    note: 'Run the check first. Saves a copy of the database, writes the new sheets and turns on the pages Schools and Staff. The old sheets stay. It stops when anybody would lose or gain access.' },
  { fn: 'backToOldSheets', label: 'New sheets for schools and staff: go back', confirm: 'GO BACK',
    note: 'The website uses the old sheets again, as they were when the data was moved. Later changes are left behind in the new sheets.' },
  { fn: 'startAfresh', label: 'Start afresh: delete ALL documents and letter actions', confirm: 'DELETE ALL',
    note: 'Deletes every document (its Drive file goes to the Bin for 30 days), all letter actions, replies and enclosures, ' +
      'the Google Forms made for letters with their answers (also in the Bin for 30 days), the Diary and Despatch registers, likes and category requests, and starts the document numbers again from 1. ' +
      'Keeps Interventions, Staff, the DEO directory, categories, "Addressees" and the audit log. ' +
      'A copy of the database spreadsheet is saved first. Cannot be undone.' },
  { fn: 'clearLogs', label: 'Clear the Inbox Log and Audit Log', confirm: 'DELETE ALL',
    note: 'Empties the Inbox Log and the Audit Log and moves old originals in the inbox\'s "Processed" folder to the Bin. ' +
      'Files already imported are not imported again. A copy of the database spreadsheet is saved first. Cannot be undone.' }
];

/** The owner of the Documents folder, remembered for 6 hours. '' when it cannot be read. */
function websiteOwnerEmail_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('OWNER_EMAIL');
  if (cached) return cached;
  try {
    const owner = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).getOwner();
    const email = owner ? normaliseEmail_(owner.getEmail()) : '';
    if (email) cache.put('OWNER_EMAIL', email, 21600);
    return email;
  } catch (e) {
    return '';
  }
}

function isWebsiteOwner_(ctx) {
  return ctx.role === 'Administrator' && !!ctx.email &&
    normaliseEmail_(ctx.email) === websiteOwnerEmail_();
}

function requireOwner_() {
  const ctx = requireRole_(['Administrator']);
  if (!isWebsiteOwner_(ctx)) throw new Error('Only the owner of the website can use this.');
  return ctx;
}

const GLOBAL_ = typeof globalThis !== 'undefined' ? globalThis : this;

/** Links and tasks for the Owner tools tab, or null for everyone else. Never throws. */
function ownerTools_(ctx) {
  try {
    return isWebsiteOwner_(ctx) ? ownerToolsFor_() : null;
  } catch (e) {
    console.error('Owner tools unavailable: ' + e.message);
    return null;
  }
}

function ownerToolsFor_() {
  const props = PropertiesService.getScriptProperties();
  const scriptUrl = 'https://script.google.com/home/projects/' + ScriptApp.getScriptId();
  const folder = id => id ? 'https://drive.google.com/drive/folders/' + encodeURIComponent(id) : '';
  const links = [
    { label: 'Database spreadsheet', url: 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(prop_('DATABASE_ID')) + '/edit' },
    { label: 'Documents folder in Drive', url: folder(props.getProperty('ROOT_FOLDER_ID')) },
    { label: 'Restricted (Staff) folder', url: folder(props.getProperty('RESTRICTED_FOLDER_ID')) },
    { label: 'All users folder', url: folder(props.getProperty(ALL_USERS_FOLDER_PROP)) },
    { label: 'Deleted documents folder', url: folder(props.getProperty(DELETED.FOLDER_PROP)) },
    { label: 'Drive inbox folder', url: folder(props.getProperty('INBOX_FOLDER_ID')) },
    { label: 'Backups folder', url: folder(props.getProperty('BACKUP_FOLDER_ID')) },
    { label: 'Apps Script project', url: scriptUrl + '/edit' },
    { label: 'Apps Script run history (Executions)', url: scriptUrl + '/executions' },
    { label: 'Apps Script triggers', url: scriptUrl + '/triggers' },
    { label: 'GitHub: put changes live (Actions)', url: 'https://github.com/atulchamba/DIET-Chamba-WebSite/actions' }
  ].filter(l => l.url);
  const tasks = OWNER_TASKS.filter(t => typeof GLOBAL_[t.fn] === 'function')
    .map(t => ({ fn: t.fn, label: t.label, note: t.note, confirm: t.confirm || '' }));
  return { links: links, tasks: tasks, officeMail: officeMailForOwner_() };
}

/**
 * Runs one of OWNER_TASKS for the owner and returns what it logged. A task with a confirm
 * word runs only when that word is typed exactly (confirmWord).
 */
function runOwnerTask(fn, confirmWord) {
  const ctx = requireOwner_();
  const task = OWNER_TASKS.find(t => t.fn === fn);
  if (!task || typeof GLOBAL_[task.fn] !== 'function') throw new Error('Unknown task.');
  if (task.confirm && String(confirmWord || '').trim() !== task.confirm) {
    throw new Error('Nothing was changed: type ' + task.confirm + ' exactly to run "' + task.label + '".');
  }
  Logger.clear();
  let error = '';
  try {
    GLOBAL_[task.fn]();
  } catch (e) {
    error = String(e && e.message ? e.message : e);
  }
  audit_(ctx.email, 'OWNER_TASK', '', task.fn + (error ? ' | failed: ' + error : ''));
  const log = String(Logger.getLog() || '').trim();
  return {
    ok: !error,
    message: error ? '"' + task.label + '" stopped with an error: ' + error : '"' + task.label + '" finished.',
    log: log.slice(-20000)
  };
}

/* ------------------------------------------------------------------ */
/*  OWNERSHIP: the website keeps its own copy of every upload          */
/* ------------------------------------------------------------------ */

/**
 * Staff upload through their own sign-in, so Google makes them the owner of the Drive file:
 * they could later edit, replace or delete what the website shows. This gives the website
 * its own copy, owned by the website owner, and points the document at it. The staff
 * member's original is unshared and taken out of the website's folders (it stays in
 * their own Drive). Runs as the website owner only: from the 15-minute scheduler, or from
 * Owner tools. The copying runs without the script lock; only the new file ID is written under it
 * (writeDocumentCellById_, Fresh.gs), so staff saving at the same time are not kept waiting.
 * Returns how many files were adopted.
 */
function adoptUploadedFiles_(budgetMs) {
  const me = normaliseEmail_(Session.getEffectiveUser().getEmail());
  if (!me || me !== websiteOwnerEmail_()) return 0;   // only the owner can own the copies

  const started = Date.now();
  const sh = db_().getSheetByName(APP.SHEET);
  if (!sh || sh.getLastRow() < 2) return 0;
  const data = sh.getDataRange().getValues();
  const root = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID'));
  const nowMs = Date.now();
  let adopted = 0;
  let restricted = false;

  for (let i = 1; i < data.length; i++) {
    if (Date.now() - started > budgetMs) break;
    const r = data[i];
    if (!r[0] || !r[8]) continue;
    let original;
    try {
      original = DriveApp.getFileById(String(r[8]));
      const owner = original.getOwner();
      if (!owner || normaliseEmail_(owner.getEmail()) === me || original.isTrashed()) continue;
    } catch (e) {
      continue;   // missing or unreadable: checkMissingFiles() reports these
    }
    try {
      const copy = original.makeCopy(original.getName(), root);
      const access = windowAccess_(String(r[10]), toDate_(r[14]), toDate_(r[15]), nowMs);
      applyDocumentAccess_(copy, String(r[9]), access.effectiveStatus, r[25], docPlace_(r));
      describeDriveFileFromRow_(copy, r);
      const from = normaliseEmail_(original.getOwner().getEmail());
      const written = writeDocumentCellById_(sh, r[0], i + 1, 9, copy.getId(), function() {
        audit_(me, 'ADOPT_FILE', String(r[0]), String(r[1] || '').slice(0, 80) + ' | from ' + from + ' | new file ' + copy.getId());
      }, String(r[8]));
      if (!written) {
        // Busy, or the document was deleted or given another file meanwhile: drop the copy; the next run tries again.
        try { copy.setTrashed(true); } catch (e) { /* ignore */ }
        continue;
      }
      // Stop the original being reachable through the website's sharing and folders.
      try { original.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) {}
      try { syncGroupShares_(original, []); } catch (e) {}
      const parents = original.getParents();
      while (parents.hasNext()) {
        const p = parents.next();
        try { p.removeFile(original); } catch (e) {}
      }
      adopted++;
      if (isStaffOnly_(String(r[9]))) restricted = true;
    } catch (e) {
      console.error('Could not adopt "' + r[1] + '": ' + e.message);
    }
  }
  if (adopted) {
    if (restricted) trySyncMembersIndex_();
  }
  return adopted;
}

/** Owner tools: give the website its own copy of every staff-owned file now. */
function adoptUploadedFilesNow() {
  requireOwner_();
  // No lock around the whole run: adoptUploadedFiles_ takes it for each write.
  const n = adoptUploadedFiles_(4.5 * 60 * 1000);
  Logger.log(n ? n + ' file(s) are now owned by the website. Staff originals were unshared and removed from the website folders.'
    : 'Every document file is already owned by the website.');
  Logger.log('Run "Show who owns the files" to check; run this again if some remain.');
}

/* ------------------------------------------------------------------ */
/*  START AFRESH (user, 19 Dec 2026: delete all test documents)        */
/* ------------------------------------------------------------------ */

/**
 * Owner tools only (runOwnerTask asks for the word DELETE ALL). Saves a copy of the database
 * spreadsheet, then deletes every document and its Drive file (to the Bin), every letter action,
 * the Diary and Despatch registers, the records of letters to sign, letters received and replaced
 * files, likes and category requests, and resets the document
 * numbers. People, interventions, the directory, categories, "Addressees", the inbox log
 * and the audit log are kept.
 */
function startAfresh() {
  const ctx = requireOwner_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = db_();
    const tz = Session.getScriptTimeZone();
    const copy = DriveApp.getFileById(ss.getId())
      .makeCopy(ss.getName() + ' - before start afresh ' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm'));
    Logger.log('Copy of the database saved: ' + copy.getUrl());

    const docs = ss.getSheetByName(APP.SHEET);
    let files = 0, failed = 0, rows = 0;
    if (docs && docs.getLastRow() >= 2) {
      const data = docs.getRange(2, 1, docs.getLastRow() - 1, Math.max(9, docs.getLastColumn())).getValues();
      data.forEach(r => {
        if (!r[0]) return;
        rows++;
        if (r[8]) { if (trashDriveFile_(String(r[8]))) failed++; else files++; }
      });
      docs.getRange(2, 1, docs.getLastRow() - 1, docs.getLastColumn()).clearContent();
    }
    Logger.log('Documents deleted: ' + rows + ' (' + files + ' Drive files moved to the Bin' + (failed ? ', ' + failed + ' could not be moved' : '') + ').');

    oldFiles_().forEach(f => trashDriveFile_(f.fileId));   // files that documents were replaced from
    letterFormRows_().forEach(r => [LF['Form ID'], LF['Answers ID']].forEach(c => { if (r[c]) trashDriveFile_(String(r[c])); }));   // Google Forms of letters
    [LETTERS.SHEET, DIARY.SHEET, DESPATCH.SHEET, TO_SIGN.SHEET, RECEIVED.SHEET, LETTER_FORMS.SHEET, FILE_HISTORY.SHEET, APP.LIKES, CATEGORY_REQUESTS_SHEET].forEach(name => {
      const sh = ss.getSheetByName(name);
      if (!sh || sh.getLastRow() < 2) return;
      const n = sh.getLastRow() - 1;
      sh.getRange(2, 1, n, Math.max(1, sh.getLastColumn())).clearContent();
      Logger.log('Cleared "' + name + '": ' + n + ' row(s).');
    });

    const props = PropertiesService.getScriptProperties();
    props.deleteProperty('SERIAL_LAST');
    props.setProperty('REPLY_NUMBERS_PENDING', '0');
    Object.keys(props.getProperties()).filter(k => /^(DIARY_LAST_|DESPATCH_LAST_)/.test(k)).forEach(k => props.deleteProperty(k));
    Logger.log('Document numbers start again from 1.');
    audit_(ctx.email, 'START_AFRESH', '', rows + ' documents, ' + files + ' files | copy ' + copy.getId());
  } finally {
    releaseLock_(lock);
  }
  const warning = trySyncMembersIndex_();
  if (warning) Logger.log(warning.trim());
  Logger.log('Done.');
}

/** Owner task: empties the Inbox Log and Audit Log (a copy of the database is saved first). */
function clearLogs() {
  const ctx = requireOwner_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = db_();
    const tz = Session.getScriptTimeZone();
    const copy = DriveApp.getFileById(ss.getId())
      .makeCopy(ss.getName() + ' - before clearing logs ' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm'));
    Logger.log('Copy of the database saved: ' + copy.getUrl());

    // Originals of imported files sit in the inbox's "Processed" folder until the log says they
    // are 30 days old; once the log is empty nothing would ever bin them, so bin them now.
    let binned = 0;
    try {
      const folderId = PropertiesService.getScriptProperties().getProperty(INBOX.FOLDER_PROP);
      if (folderId) {
        const sub = DriveApp.getFolderById(folderId).getFoldersByName(INBOX.PROCESSED_NAME);
        if (sub.hasNext()) {
          const it = sub.next().getFiles();
          while (it.hasNext()) { try { it.next().setTrashed(true); binned++; } catch (e) { /* skip */ } }
        }
      }
    } catch (e) { Logger.log('Could not tidy the "Processed" folder: ' + e.message); }
    Logger.log('Old inbox originals moved to the Bin: ' + binned + '.');

    [APP.INBOX_LOG, APP.AUDIT].forEach(name => {
      const sh = ss.getSheetByName(name);
      if (!sh || sh.getLastRow() < 2) { Logger.log('"' + name + '" was already empty.'); return; }
      const n = sh.getLastRow() - 1;
      sh.getRange(2, 1, n, Math.max(1, sh.getLastColumn())).clearContent();
      Logger.log('Cleared "' + name + '": ' + n + ' row(s).');
    });
    audit_(ctx.email, 'CLEAR_LOGS', '', 'copy ' + copy.getId());
  } finally {
    releaseLock_(lock);
  }
  Logger.log('Done.');
}
