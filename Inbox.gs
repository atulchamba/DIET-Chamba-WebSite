/**
 * DIET Chamba WebSite - Drive inbox
 *
 * Drop PDF files into one Google Drive folder. Every 10 minutes the system picks up each
 * new PDF, runs AI/OCR (Gemini) to suggest the title, category, reference number, date
 * and description, and saves it as a PRIVATE DRAFT marked "Needs review". Nothing is ever
 * published automatically: you review each document in the admin page and then set its
 * category, visibility, status and visibility period.
 *
 * Files are copied into the website's documents folder by the account that runs this
 * (the library owner), so those copies are owned by you. The original is moved into a
 * "Processed" subfolder of the inbox.
 *
 * Setup: edit the two lines below, then run setupInbox() once from the editor.
 */

// ===== EDIT THESE TWO LINES, THEN RUN setupInbox() ==========================

// Leave '' to create a new folder called "DIET Chamba – Inbox (drop PDFs here)",
// or paste the link (or ID) of a folder you already use.
const INBOX_FOLDER_URL_OR_ID = '';

// Every PDF in the inbox is sent to Google's Gemini API for AI/OCR. Set this to true only
// if you confirm that PDFs placed in this folder are non-confidential.
const I_CONFIRM_INBOX_FILES_ARE_NON_CONFIDENTIAL = false;

// ============================================================================

const INBOX = {
  FOLDER_PROP: 'INBOX_FOLDER_ID',
  BUSY_PROP: 'INBOX_BUSY_UNTIL',
  PROCESSED_NAME: 'Processed',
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
      'Every PDF dropped in the inbox is sent to Google\'s Gemini API for AI/OCR, so use it only for non-confidential documents.');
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

  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === INBOX.TICK_FN) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(INBOX.TICK_FN).timeBased().everyMinutes(INBOX.TICK_MINUTES).create();

  Logger.log('Inbox ready. Drop PDF files into: ' + folder.getUrl());
  Logger.log('New PDFs are picked up every ' + INBOX.TICK_MINUTES + ' minutes and saved as Private Drafts marked "Needs review".');
  if (!props.getProperty('GEMINI_API_KEY')) {
    Logger.log('NOTE: GEMINI_API_KEY is not set, so documents will be imported without AI suggestions.');
  }
}

/** Run to stop the inbox (the folder and imported documents are not touched). */
function stopInbox() {
  requireRole_(['Administrator']);
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === INBOX.TICK_FN) ScriptApp.deleteTrigger(t);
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

/** Trigger handler (private): processes new PDFs in the inbox. */
function inboxTick_() {
  const props = PropertiesService.getScriptProperties();
  const folderId = props.getProperty(INBOX.FOLDER_PROP);
  if (!folderId) return;

  const now = Date.now();
  if (now < Number(props.getProperty(INBOX.BUSY_PROP) || 0)) return;   // a previous run is still working
  props.setProperty(INBOX.BUSY_PROP, String(now + 6 * 60 * 1000));

  const imported = [];
  const problems = [];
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
      if (result.usedAi) Utilities.sleep(INBOX.PAUSE_MS);
    }
  } catch (err) {
    console.error('Inbox run failed: ' + err.message);
    problems.push(String(err.message || err).slice(0, 200));
  } finally {
    props.deleteProperty(INBOX.BUSY_PROP);
  }

  if (imported.length || problems.length) {
    const lines = [];
    if (imported.length) {
      lines.push('These PDFs were imported from the Drive inbox as Private Drafts:');
      imported.forEach(function(t) { lines.push('- ' + t); });
      lines.push('');
      lines.push('Open the admin page, go to Manage documents and tick "Needs review". Then check each one and set its category, visibility, publication status and visibility period.');
    }
    if (problems.length) {
      lines.push('');
      lines.push('Problems:');
      problems.slice(0, 10).forEach(function(p) { lines.push('- ' + p); });
    }
    notifyBackupProblem_(
      imported.length ? imported.length + ' new document(s) waiting for review' : 'Drive inbox problem',
      lines.join('\n'));
  }
}

/** Imports one PDF. Returns { worked, usedAi, title }. */
function processInboxFile_(file, retries, log, inbox) {
  const id = file.getId();
  const name = file.getName();

  const isPdf = file.getMimeType() === MimeType.PDF || /\.pdf$/i.test(name);
  if (!isPdf) {
    logInbox_(log, id, name, 'Skipped', '', 'Not a PDF');
    return { worked: false };
  }
  if (file.getSize() > APP.MAX_FILE_BYTES) {
    logInbox_(log, id, name, 'Skipped', '', 'Larger than the 10 MB limit');
    return { worked: false };
  }

  const safeName = safeFileName_(/\.pdf$/i.test(name) ? name : name + '.pdf');
  const bytes = file.getBlob().getBytes();
  try {
    validateFileType_(safeName, 'application/pdf', bytes);
  } catch (e) {
    logInbox_(log, id, name, 'Skipped', '', e.message);
    return { worked: false };
  }

  // 1. AI / OCR suggestions (a failure never loses the file).
  let meta = null;
  let aiNote = '';
  let usedAi = false;
  if (PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY')) {
    usedAi = true;
    try {
      meta = extractMetadataWithGemini_(bytes, 'application/pdf', safeName);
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

  // 2. Work out the draft's details.
  const categories = getCategories_();
  const proposed = meta && meta.category ? String(meta.category).toLowerCase() : '';
  const category = categories.find(function(c) { return proposed && c.toLowerCase() === proposed; }) ||
    categories.find(function(c) { return c.toLowerCase() === 'miscellaneous'; }) ||
    categories[0];
  if (!category) throw new Error('No categories exist yet. Add a category first.');

  const baseName = safeName.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim() || 'Untitled document';
  const title = clean_(meta && meta.title ? meta.title : baseName, 250) || baseName;
  let issueDate = '';
  try { issueDate = parseIssueDate_(meta ? meta.issueDate : ''); } catch (e) { issueDate = ''; }
  const letterHit = meta ? findIntervention_(meta.intervention) : null;

  // 3. Make an owner-owned copy in the website folder, private, and record it as a draft.
  let copy = null;
  let committed = false;
  try {
    copy = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID'))
      .createFile(Utilities.newBlob(bytes, 'application/pdf', safeName));
    applyDocumentAccess_(copy, 'Private', 'Draft');

    const docId = Utilities.getUuid();
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const docSheet = db_().getSheetByName(APP.SHEET);
      ensureExtraColumns_(docSheet);
      appendTextRow_(docSheet, [
        docId, title, category,
        clean_(meta ? meta.referenceNumber : '', 100),
        issueDate,
        clean_(meta ? meta.description : '', 1500),
        safeName, 'application/pdf', copy.getId(),
        'Private', 'Draft', 'Drive inbox', new Date(),
        '', '', '', '', 'Yes',         // alternate link, from, until, access state, needs review
        clean_(meta ? meta.addressedTo : '', 300),
        clean_(meta ? meta.sender : '', 300),
        letterHit ? letterHit.name : '',
        letterHit ? letterHit.coordinator : ''
      ]);
      committed = true;
      try {
        appendTextRow_(log, [new Date(), id, name, 'Done', docId, clean_(aiNote || 'Imported with AI suggestions', 500)]);
        audit_('Drive inbox', 'INBOX_IMPORT', docId, name + (aiNote ? ' | ' + aiNote : ''));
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

  // 4. Tidy up: move the original into "Processed" (the log already prevents re-importing).
  try { file.moveTo(getOrCreateSubfolder_(inbox, INBOX.PROCESSED_NAME)); } catch (e) { /* not essential */ }

  return { worked: true, usedAi: usedAi, title: title };
}

function readInboxLog_(sh) {
  const known = {};
  const last = sh.getLastRow();
  if (last < 2) return known;
  sh.getRange(2, 1, last - 1, 6).getValues().forEach(function(r) {
    const id = String(r[1] || '');
    if (!id) return;
    const status = String(r[3] || '');
    const k = known[id] || (known[id] = { final: false, retries: 0 });
    if (status === 'Retry') k.retries++;
    else if (status === 'Done' || status === 'Skipped' || status === 'Failed') k.final = true;
  });
  return known;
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
