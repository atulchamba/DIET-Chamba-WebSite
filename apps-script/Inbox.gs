/**
 * DIET Chamba WebSite - Drive inbox
 *
 * Drop files into one Google Drive folder (any type the website accepts). Every 10 minutes the
 * system picks up each new file, runs AI/OCR (Gemini) where the type allows it (PDF, JPG, PNG,
 * WebP, Word) to suggest the subject, a short file name, category, reference number, date,
 * sender, recipient and intervention, and saves it as a PRIVATE DRAFT marked "Needs review". Nothing is ever
 * published automatically: you review each document in the admin page and then set its
 * category, visibility, status and visibility period.
 *
 * Files are copied into the website's documents folder by the account that runs this
 * (the library owner), so those copies are owned by you. The original is moved into a
 * "Processed" subfolder of the inbox, and deleted from there 30 days after it was imported
 * (the website keeps its own copy).
 *
 * Setup: edit the two lines below, then run setupInbox() once from the editor.
 */

// ===== EDIT THESE TWO LINES, THEN RUN setupInbox() ==========================

// Leave '' to create a new folder called "DIET Chamba – Inbox (drop PDFs here)",
// or paste the link (or ID) of a folder you already use.
const INBOX_FOLDER_URL_OR_ID = '';

// Files that support AI/OCR (PDF, JPG, PNG, WebP, Word) are sent to Google's Gemini API. Set this to true only
// if you confirm that PDFs placed in this folder are non-confidential.
const I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL = true;

// ============================================================================

const INBOX = {
  FOLDER_PROP: 'INBOX_FOLDER_ID',
  BUSY_PROP: 'INBOX_BUSY_UNTIL',
  PROCESSED_NAME: 'Processed',
  PROCESSED_KEEP_DAYS: 30,         // originals in "Processed" are deleted this long after import
  TICK_FN: 'inboxTick_',
  TICK_MINUTES: 10,
  MAX_PER_TICK: 5,                 // files handled per run
  TIME_BUDGET_MS: 4 * 60 * 1000,   // stop well before the 6-minute limit
  PAUSE_MS: 4000,                  // pause after each AI call (free-tier rate limits)
  MAX_RETRIES: 3,                  // temporary AI failures are retried this many times
  LOG_HEADERS: ['Timestamp', 'Source File ID', 'File Name', 'Status', 'Document ID', 'Details']
};

/** Run ONCE from the editor (Administrator). Safe to run again. */
function setupInbox() {
  requireRole_(['Administrator']);
  if (!I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL) {
    throw new Error('Before enabling the inbox, set I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL to true near the top of Inbox.gs. ' +
      'Files dropped in the inbox are sent to Google\'s Gemini API for AI/OCR, so use it only for non-confidential documents.');
  }

  const props = PropertiesService.getScriptProperties();
  let folder;
  const given = driveIdFrom_(INBOX_FOLDER_URL_OR_ID);
  if (given) {
    folder = DriveApp.getFolderById(given);
  } else if (props.getProperty(INBOX.FOLDER_PROP)) {
    folder = DriveApp.getFolderById(props.getProperty(INBOX.FOLDER_PROP));
  } else {
    folder = DriveApp.createFolder('DIET Chamba – Inbox (drop PDFs here)');
  }

  // Safety: the inbox must never be the website folders, or imported files would be re-imported.
  if (isInsideFolder_(folder, prop_('ROOT_FOLDER_ID'))) {
    throw new Error('The inbox cannot be the website documents folder or a folder inside it. Choose a different folder.');
  }
  const backupRoot = props.getProperty('BACKUP_FOLDER_ID');
  if (backupRoot && isInsideFolder_(folder, backupRoot)) {
    throw new Error('The inbox cannot be the backup folder or a folder inside it. Choose a different folder.');
  }

  props.setProperty(INBOX.FOLDER_PROP, folder.getId());
  ensureSheet_(db_(), APP.INBOX_LOG, INBOX.LOG_HEADERS);

  // Also remove any schedule that was pointed at runInboxNow by hand (it should never run on a timer).
  ScriptApp.getProjectTriggers().forEach(function(t) {
    const fn = t.getHandlerFunction();
    if (fn === INBOX.TICK_FN || fn === 'runInboxNow') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(INBOX.TICK_FN).timeBased().everyMinutes(INBOX.TICK_MINUTES).create();

  Logger.log('Inbox ready. Drop your files into: ' + folder.getUrl());
  Logger.log('New files are picked up every ' + INBOX.TICK_MINUTES + ' minutes and saved as Private Drafts marked "Needs review".');
  if (!props.getProperty('GEMINI_API_KEY')) {
    Logger.log('NOTE: GEMINI_API_KEY is not set, so documents will be imported without AI suggestions.');
  }
}

/** Run to stop the inbox (the folder and imported documents are not touched). */
function stopInbox() {
  requireRole_(['Administrator']);
  ScriptApp.getProjectTriggers().forEach(function(t) {
    const fn = t.getHandlerFunction();
    if (fn === INBOX.TICK_FN || fn === 'runInboxNow') ScriptApp.deleteTrigger(t);
  });
  Logger.log('Inbox stopped. Run setupInbox() to start it again.');
}

/** Run to process the inbox right now instead of waiting for the next 10-minute run. */
function runInboxNow() {
  requireRole_(['Administrator']);
  inboxTick_();
  Logger.log('Inbox run finished. Run inboxStatus() to see the result.');
}

/** Run to see what the inbox is doing. */
function inboxStatus() {
  requireRole_(['Administrator']);
  const props = PropertiesService.getScriptProperties();
  const folderId = props.getProperty(INBOX.FOLDER_PROP);
  if (!folderId) { Logger.log('The inbox is not set up. Run setupInbox().'); return; }

  const folder = DriveApp.getFolderById(folderId);
  const log = db_().getSheetByName(APP.INBOX_LOG);
  const known = log ? readInboxLog_(log) : {};
  let waiting = 0;
  const it = folder.getFiles();
  while (it.hasNext()) {
    const k = known[it.next().getId()];
    if (!k || !k.final) waiting++;
  }
  const counts = {};
  if (log && log.getLastRow() > 1) {
    log.getRange(2, 4, log.getLastRow() - 1, 1).getValues().forEach(function(r) {
      const s = String(r[0] || '');
      counts[s] = (counts[s] || 0) + 1;
    });
  }
  const trigger = ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === INBOX.TICK_FN; });
  Logger.log('Inbox folder: ' + folder.getUrl());
  Logger.log('Scheduled run active: ' + trigger);
  Logger.log('Files waiting to be processed: ' + waiting);
  Logger.log('Log summary: ' + JSON.stringify(counts));
}

/**
 * Run this when the inbox is not picking files up. It prints a checklist to the Execution log:
 * [OK] fine, [FAIL] a problem with the fix, [INFO] for your information.
 */
function inboxDiagnose() {
  requireRole_(['Administrator']);
  const props = PropertiesService.getScriptProperties();
  const say = function(state, text) {
    Logger.log((state === true ? '[OK]   ' : state === false ? '[FAIL] ' : '[INFO] ') + text);
  };

  // 1. The confirmation line
  say(I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL === true,
    'Confirmation line in Inbox.gs is ' + I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL +
    (I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL ? '' : ' - setupInbox() refuses to run until it is true.'));

  // 2. The folder being watched
  const folderId = props.getProperty(INBOX.FOLDER_PROP);
  let folder = null;
  if (!folderId) {
    say(false, 'No inbox folder is saved yet. Run setupInbox() once (it must finish without an error).');
  } else {
    try {
      folder = DriveApp.getFolderById(folderId);
      say(true, 'The system is watching this folder: "' + folder.getName() + '"  ' + folder.getUrl());
    } catch (e) {
      say(false, 'The saved inbox folder cannot be opened (' + e.message + '). Run setupInbox() again.');
    }
  }

  // 3. Other folders with the standard name (a very common cause: files dropped in a different folder)
  const sameName = [];
  const byName = DriveApp.getFoldersByName('DIET Chamba – Inbox (drop PDFs here)');
  while (byName.hasNext()) sameName.push(byName.next());
  say(sameName.length <= 1 ? true : false, 'Folders with the standard inbox name in your Drive: ' + sameName.length +
    (sameName.length > 1 ? ' - make sure you drop files into the watched one.' : ''));
  sameName.forEach(function(f) {
    say(null, '   ' + f.getUrl() + (f.getId() === folderId ? '   <- WATCHED' : '   <- not watched'));
  });

  // 4. The schedule
  const triggers = ScriptApp.getProjectTriggers();
  const mine = triggers.filter(function(t) { return t.getHandlerFunction() === INBOX.TICK_FN; });
  say(mine.length === 1, 'Scheduled run: ' + mine.length + ' trigger(s) named ' + INBOX.TICK_FN +
    (mine.length === 0 ? ' - run setupInbox() while signed in as the account that owns this project.' : ''));
  say(null, 'All triggers visible to this account: ' +
    (triggers.map(function(t) { return t.getHandlerFunction(); }).join(', ') || 'none'));

  // 5. Is the schedule actually firing?
  const minutesAgo = function(iso) { return Math.round((Date.now() - Date.parse(iso)) / 60000); };
  const lastTrigger = props.getProperty('INBOX_LAST_TRIGGER_RUN');
  const lastAny = props.getProperty('INBOX_LAST_RUN');
  if (lastTrigger) {
    const m = minutesAgo(lastTrigger);
    say(m <= 30, 'The schedule last started a run ' + m + ' minute(s) ago.' +
      (m > 30 ? ' It should run every ' + INBOX.TICK_MINUTES + ' minutes: check Executions in the left menu for errors.' : ''));
  } else {
    say(false, 'The schedule has not started a run since this check was added. ' +
      'Wait ' + (INBOX.TICK_MINUTES + 2) + ' minutes and run inboxDiagnose() again. If it still says this, ' +
      'the trigger is not firing: see Triggers (clock icon, left menu) and Executions for errors, and run probePrivateTrigger() then probeResult() from DevTools.');
  }
  say(null, 'Last run of any kind (including manual): ' + (lastAny ? minutesAgo(lastAny) + ' minute(s) ago' : 'never'));
  say(null, 'Result of the last run: ' + (props.getProperty('INBOX_LAST_NOTE') || 'none yet'));
  const busyUntil = Number(props.getProperty(INBOX.BUSY_PROP) || 0);
  if (busyUntil > Date.now()) say(null, 'A run is marked as in progress for about ' + Math.ceil((busyUntil - Date.now()) / 60000) + ' more minute(s).');

  // 6. Things a run needs
  say(!!props.getProperty('GEMINI_API_KEY'), 'Gemini API key ' + (props.getProperty('GEMINI_API_KEY') ? 'is set.' : 'is NOT set: files will be imported without AI suggestions.'));
  try {
    say(getCategories_().length > 0, 'Categories available: ' + getCategories_().length + ' (an import needs at least one).');
  } catch (e) { say(false, 'Could not read the categories: ' + e.message); }

  // 7. What is in the folder and what the log says about each file
  if (folder) {
    const log = db_().getSheetByName(APP.INBOX_LOG);
    const statusById = {};
    if (log && log.getLastRow() > 1) {
      log.getRange(2, 1, log.getLastRow() - 1, 6).getValues().forEach(function(r) {
        const id = String(r[1] || '');
        if (id) statusById[id] = String(r[3] || '') + (r[5] ? ' (' + String(r[5]).slice(0, 80) + ')' : '');
      });
    }
    const files = folder.getFiles();
    let n = 0;
    while (files.hasNext() && n < 25) {
      const f = files.next();
      n++;
      say(null, 'File: "' + f.getName() + '" | ' + f.getMimeType() + ' | ' + Math.round(f.getSize() / 1024) + ' KB | log: ' +
        (statusById[f.getId()] || 'not processed yet'));
    }
    say(null, n === 0
      ? 'The folder is empty (processed files are moved to its "Processed" subfolder).'
      : n + ' file(s) listed. A file marked Done/Skipped/Failed in the log is never picked up again.');
  }
  Logger.log('To process the folder immediately, run runInboxNow().');
}

/** Trigger handler (private): processes new PDFs in the inbox. */
function inboxTick_(e) {
  const props = PropertiesService.getScriptProperties();
  // Remember when this ran, and whether the schedule (not a manual run) started it.
  // inboxDiagnose() reads these to tell whether the trigger is really firing.
  props.setProperty('INBOX_LAST_RUN', new Date().toISOString());
  if (e && e.triggerUid) props.setProperty('INBOX_LAST_TRIGGER_RUN', new Date().toISOString());

  const folderId = props.getProperty(INBOX.FOLDER_PROP);
  if (!folderId) return;

  const now = Date.now();
  if (now < Number(props.getProperty(INBOX.BUSY_PROP) || 0)) return;   // a previous run is still working
  props.setProperty(INBOX.BUSY_PROP, String(now + 6 * 60 * 1000));

  const imported = [];
  const problems = [];
  const skipped = [];   // files left in the inbox: the owner is told instead of left wondering
  try {
    const log = ensureSheet_(db_(), APP.INBOX_LOG, INBOX.LOG_HEADERS);
    const known = readInboxLog_(log);
    const inbox = DriveApp.getFolderById(folderId);
    const files = inbox.getFiles();
    const started = Date.now();
    let worked = 0;

    while (files.hasNext() && worked < INBOX.MAX_PER_TICK && Date.now() - started < INBOX.TIME_BUDGET_MS) {
      const file = files.next();
      const prior = known[file.getId()];
      if (prior && prior.final) continue;
      const retries = prior ? prior.retries : 0;

      let result = { worked: false };
      try {
        result = processInboxFile_(file, retries, log, inbox);
      } catch (e) {
        const msg = String(e && e.message ? e.message : e).slice(0, 200);
        console.error('Inbox file failed: ' + file.getName() + ' - ' + msg);
        logInbox_(log, file.getId(), file.getName(), retries + 1 >= INBOX.MAX_RETRIES ? 'Failed' : 'Retry', '', msg);
        problems.push(file.getName() + ': ' + msg);
        result = { worked: true };
      }
      if (result.worked) worked++;
      if (result.title) imported.push(result.title);
      if (result.skipped) skipped.push(file.getName() + ': ' + result.skipped);
      if (result.usedAi) Utilities.sleep(INBOX.PAUSE_MS);
    }

    // Once a day, delete originals that were imported more than PROCESSED_KEEP_DAYS ago.
    const lastClean = Number(props.getProperty('INBOX_LAST_CLEAN') || 0);
    if (Date.now() - lastClean > 24 * 3600 * 1000 && Date.now() - started < INBOX.TIME_BUDGET_MS) {
      try {
        const removed = cleanProcessedFolder_(inbox, known);
        props.setProperty('INBOX_LAST_CLEAN', String(Date.now()));
        if (removed) console.log('Inbox: removed ' + removed + ' processed original(s) older than ' + INBOX.PROCESSED_KEEP_DAYS + ' days.');
      } catch (cleanErr) {
        console.error('Inbox clean-up failed: ' + cleanErr.message);
      }
    }
  } catch (err) {
    console.error('Inbox run failed: ' + err.message);
    problems.push(String(err.message || err).slice(0, 200));
  } finally {
    props.deleteProperty(INBOX.BUSY_PROP);
  }
  props.setProperty('INBOX_LAST_NOTE', new Date().toISOString() + ' - imported ' + imported.length +
    ', skipped ' + skipped.length + ', problems ' + problems.length + (problems.length ? ' (' + problems[0] + ')' : ''));

  if (imported.length || problems.length || skipped.length) {
    const lines = [];
    if (imported.length) {
      lines.push('These files were imported from the Drive inbox as Private Drafts:');
      imported.forEach(function(t) { lines.push('- ' + t); });
      lines.push('');
      lines.push('Open the admin page, go to Manage documents and tick "Needs review". Then check each one and set its category, visibility, publication status and visibility period.');
    }
    if (skipped.length) {
      lines.push('');
      lines.push('These files were left in the inbox and will not be picked up (see the Inbox Log sheet):');
      skipped.slice(0, 10).forEach(function(p) { lines.push('- ' + p); });
    }
    if (problems.length) {
      lines.push('');
      lines.push('Problems:');
      problems.slice(0, 10).forEach(function(p) { lines.push('- ' + p); });
    }
    notifyBackupProblem_(
      imported.length ? imported.length + ' new document(s) waiting for review' :
        problems.length ? 'Drive inbox problem' : 'Drive inbox: file(s) not imported',
      lines.join('\n'));
  }
}

/**
 * Imports one file of any supported type. Returns { worked, usedAi, title }.
 * - Every type the website accepts is imported. Google Docs, Sheets, Slides and Drawings are
 *   converted to PDF first.
 * - AI/OCR runs only for PDF, JPG, PNG, WebP and (small) Word files; other types are imported
 *   without suggestions, with the file name as the subject.
 * - Everything is saved as a PRIVATE DRAFT marked "Needs review".
 */
function processInboxFile_(file, retries, log, inbox) {
  const id = file.getId();
  const name = file.getName();
  const sourceMime = file.getMimeType();

  // 1. Get the file's bytes (converting Google-native files to PDF).
  let bytes;
  let workingName = name;
  try {
    if (sourceMime.indexOf('application/vnd.google-apps.') === 0) {
      const exportable = ['document', 'spreadsheet', 'presentation', 'drawing'];
      const kind = sourceMime.replace('application/vnd.google-apps.', '');
      if (exportable.indexOf(kind) === -1) {
        logInbox_(log, id, name, 'Skipped', '', 'Google ' + kind + ' files cannot be imported');
        return { worked: false, skipped: 'Google ' + kind + ' files cannot be imported' };
      }
      bytes = file.getAs(MimeType.PDF).getBytes();
      workingName = name.replace(/\.pdf$/i, '') + '.pdf';
    } else {
      if (file.getSize() > APP.MAX_FILE_BYTES) {
        logInbox_(log, id, name, 'Skipped', '', 'Larger than the 10 MB limit');
        return { worked: false, skipped: 'Larger than the 10 MB limit' };
      }
      bytes = file.getBlob().getBytes();
    }
  } catch (e) {
    throw new Error('Could not read the file: ' + e.message);   // retried on the next run
  }
  if (bytes.length > APP.MAX_FILE_BYTES) {
    logInbox_(log, id, name, 'Skipped', '', 'Larger than the 10 MB limit');
    return { worked: false, skipped: 'Larger than the 10 MB limit' };
  }

  // 2. Only file types the website accepts can be stored (others are listed in the log, never lost silently).
  // Files shared from a phone (e.g. WhatsApp "Photo from ...") often have no extension, so take it from Drive's type.
  workingName = withExtensionFromMime_(workingName, sourceMime);
  const safeName = safeFileName_(workingName);
  let mime;
  try {
    mime = validateFileType_(safeName, sourceMime.indexOf('application/vnd.google-apps.') === 0 ? 'application/pdf' : sourceMime, bytes);
  } catch (e) {
    logInbox_(log, id, name, 'Skipped', '', 'Not a supported file type: ' + e.message);
    return { worked: false, skipped: 'Not a supported file type: ' + e.message };
  }

  // 3. AI / OCR suggestions where the file type allows it (a failure never loses the file).
  const aiTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', DOCX_MIME];
  let meta = null;
  let aiNote = '';
  let usedAi = false;
  const tooBigForAi = mime === DOCX_MIME && bytes.length > APP.AI_DOCX_MAX_BYTES;
  if (aiTypes.indexOf(mime) === -1 || tooBigForAi) {
    aiNote = tooBigForAi ? 'Word file over 3 MB: no AI suggestions' : 'AI/OCR is not available for this file type';
  } else if (!I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL) {
    aiNote = 'AI is off: the confirmation line at the top of Inbox.gs is false';
  } else if (PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY')) {
    usedAi = true;
    try {
      meta = extractMetadataWithGemini_(bytes, mime, safeName);
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      const temporary = /HTTP (429|5\d\d)|timeout|timed out|too many times|temporar/i.test(msg);
      if (temporary && retries < INBOX.MAX_RETRIES) {
        logInbox_(log, id, name, 'Retry', '', 'AI temporarily unavailable: ' + msg.slice(0, 200));
        return { worked: true, usedAi: true };
      }
      aiNote = 'AI could not read this file: ' + msg.slice(0, 200);
    }
  } else {
    aiNote = 'Gemini key not configured, so no AI suggestions';
  }

  // 4. Work out the draft's details.
  const categories = getCategories_();
  const proposed = meta && meta.category ? String(meta.category).toLowerCase() : '';
  const category = categories.find(function(c) { return proposed && c.toLowerCase() === proposed; }) ||
    categories.find(function(c) { return c.toLowerCase() === 'miscellaneous'; }) ||
    categories[0];
  if (!category) throw new Error('No categories exist yet. Add a category first.');

  const baseName = safeName.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() || 'Untitled document';
  const subject = clean_(meta && meta.title ? meta.title : baseName, 500) || baseName;
  const storedName = composeFileName_(meta ? meta.fileName : '', safeName);   // renamed from the AI's short name
  let issueDate = '';
  try { issueDate = parseIssueDate_(meta ? meta.issueDate : ''); } catch (e) { issueDate = ''; }
  const letterHit = meta ? findIntervention_(meta.intervention) : null;

  // 5. Make an owner-owned copy in the website folder, private, and record it as a draft.
  let copy = null;
  let committed = false;
  try {
    copy = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID'))
      .createFile(Utilities.newBlob(bytes, mime, storedName));
    applyDocumentAccess_(copy, 'Private', 'Draft', '', { intervention: letterHit ? letterHit.name : '' });
    describeDriveFile_(copy, {
      title: subject, category: category, referenceNumber: clean_(meta ? meta.referenceNumber : '', 100),
      issueDate: issueDate, sender: clean_(meta ? meta.sender : '', 300), addressedTo: clean_(meta ? meta.addressedTo : '', 300),
      intervention: letterHit ? letterHit.name : '', coordinator: letterHit ? letterHit.coordinator : '',
      designation: letterHit ? letterHit.designation : ''
    });

    const docId = Utilities.getUuid();
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const docSheet = db_().getSheetByName(APP.SHEET);
      ensureExtraColumns_(docSheet);
      appendTextRow_(docSheet, [
        docId, subject, category,
        clean_(meta ? meta.referenceNumber : '', 100),
        issueDate,
        clean_(meta ? meta.description : '', 1500),
        storedName, mime, copy.getId(),
        'Private', 'Draft', 'Drive inbox', new Date(),
        '', '', '', '', 'Yes',         // alternate link, from, until, access state, needs review
        clean_(meta ? meta.addressedTo : '', 300),
        clean_(meta ? meta.sender : '', 300),
        letterHit ? letterHit.name : '',
        letterHit ? letterHit.coordinator : '',
        letterHit ? letterHit.designation : '',
        letterHit ? letterHit.phone : '',
        letterHit ? letterHit.email : ''
      ]);
      committed = true;
      try {
        appendTextRow_(log, [new Date(), id, name, 'Done', docId, clean_(aiNote || 'Imported with AI suggestions', 500)]);
        audit_('Drive inbox', 'INBOX_IMPORT', docId, name + ' -> ' + storedName + (aiNote ? ' | ' + aiNote : ''));
      } catch (logErr) {
        console.error('Inbox log write failed: ' + logErr.message);
      }
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    if (copy && !committed) {
      try { copy.setTrashed(true); } catch (ignore) {}
    }
    throw err;
  }

  // 6. Tidy up: move the original into "Processed" (the log already prevents re-importing).
  try { file.moveTo(getOrCreateSubfolder_(inbox, INBOX.PROCESSED_NAME)); } catch (e) { /* not essential */ }

  return { worked: true, usedAi: usedAi, title: subject };
}

/** Adds the extension that matches the Drive file type when the name has none the website knows. */
function withExtensionFromMime_(name, mime) {
  if (Object.prototype.hasOwnProperty.call(ALLOWED_TYPES, getExt_(name))) return name;
  const m = String(mime || '').toLowerCase().split(';')[0].trim();
  const ext = Object.keys(ALLOWED_TYPES).find(function(k) { return ALLOWED_TYPES[k][0] === m; }) ||
    Object.keys(ALLOWED_TYPES).find(function(k) { return ALLOWED_TYPES[k].indexOf(m) !== -1; });
  return ext ? String(name || 'document').replace(/\.+$/, '') + '.' + ext : name;
}

function readInboxLog_(sh) {
  const known = {};
  const last = sh.getLastRow();
  if (last < 2) return known;
  sh.getRange(2, 1, last - 1, 6).getValues().forEach(function(r) {
    const id = String(r[1] || '');
    if (!id) return;
    const status = String(r[3] || '');
    const k = known[id] || (known[id] = { final: false, retries: 0, doneAt: 0 });
    if (status === 'Done') {
      const t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime();
      if (t && !isNaN(t)) k.doneAt = Math.max(k.doneAt, t);
    }
    if (status === 'Retry') k.retries++;
    else if (status === 'Skipped' && String(r[5] || '') === 'Not a PDF') k.final = false;   // the old PDF-only rule: try again
    else if (status === 'Skipped' && /^Not a supported file type: This file format is not supported/.test(String(r[5] || ''))) {
      // Before files with no extension were understood, these were skipped: try each once more.
      k.typeSkips = (k.typeSkips || 0) + 1;
      if (k.typeSkips > 1) k.final = true;
    }
    else if (status === 'Done' || status === 'Skipped' || status === 'Failed') k.final = true;
  });
  return known;
}

/**
 * Deletes originals in the inbox's "Processed" folder that were imported (status Done) more
 * than PROCESSED_KEEP_DAYS ago. The website's own copy is not touched. A file owned by
 * another account cannot be put in the bin from here, so it is only taken out of the folder.
 * Returns how many files were removed.
 */
function cleanProcessedFolder_(inbox, known) {
  const it = inbox.getFoldersByName(INBOX.PROCESSED_NAME);
  if (!it.hasNext()) return 0;
  const processed = it.next();
  const cutoff = Date.now() - INBOX.PROCESSED_KEEP_DAYS * 24 * 3600 * 1000;
  const files = processed.getFiles();
  let removed = 0;
  while (files.hasNext()) {
    const file = files.next();
    const info = known[file.getId()];
    if (!info || !info.doneAt || info.doneAt > cutoff) continue;   // not imported, or too recent
    try {
      file.setTrashed(true);
      removed++;
    } catch (e) {
      try { processed.removeFile(file); removed++; } catch (ignore) { /* leave it */ }
    }
  }
  return removed;
}

function logInbox_(log, fileId, name, status, docId, details) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    appendTextRow_(log, [new Date(), fileId, name, status, docId, clean_(details, 500)]);
  } finally {
    lock.releaseLock();
  }
}

/** Accepts a Drive link or a bare ID and returns the ID ('' if none). */
function driveIdFrom_(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const m = s.match(/[-\w]{25,}/);
  return m ? m[0] : '';
}

/** True when the folder is the given ancestor or lies anywhere beneath it. */
function isInsideFolder_(folder, ancestorId) {
  const seen = {};
  const stack = [folder];
  while (stack.length) {
    const f = stack.pop();
    const fid = f.getId();
    if (fid === ancestorId) return true;
    if (seen[fid]) continue;
    seen[fid] = true;
    const parents = f.getParents();
    while (parents.hasNext()) stack.push(parents.next());
  }
  return false;
}
