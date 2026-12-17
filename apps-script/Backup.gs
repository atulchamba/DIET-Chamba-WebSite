/**
 * DIET Chamba WebSite - incremental Google Drive backup
 *
 * Uses Script Properties: ROOT_FOLDER_ID, DATABASE_ID (and creates the BACKUP_* ones).
 * Run installWebsiteBackup() manually ONCE from the Apps Script editor.
 * Optional Script Property: BACKUP_ALERT_EMAIL (defaults to the script owner).
 */

const WEBSITE_BACKUP = {
  BACKUP_FOLDER_NAME: 'DIET Chamba WebSite – Backups',
  PROP_ROOT: 'BACKUP_FOLDER_ID',
  PROP_MIRROR: 'BACKUP_MIRROR_ID',
  PROP_DBDIR: 'BACKUP_DB_FOLDER_ID',
  PROP_INDEX: 'BACKUP_INDEX_ID',
  PROP_STATE: 'BACKUP_STATE',
  PROP_LAST_OK: 'BACKUP_LAST_OK',
  DAILY_FN: 'runWebsiteBackup_',
  CONTINUE_FN: 'continueWebsiteBackup_',
  DAILY_BACKUP_HOUR: 2,
  KEEP_DB_COPIES: 7,
  DB_COPY_PREFIX: 'DIET Chamba WebSite – Database – ',
  TIME_BUDGET_MS: 4.5 * 60 * 1000,   // stop each batch well before the 6-minute limit
  SAFETY_MINUTES: 10,                // resumes a batch that was killed
  STALE_RUN_MS: 15 * 60 * 1000
};

/** Run ONCE. Safe to run again: it resets triggers instead of duplicating them. */
function installWebsiteBackup() {
  requireRole_(['Administrator']);
  const B = WEBSITE_BACKUP;
  ensureBackupStructure_();
  MailApp.getRemainingDailyQuota();   // makes Google ask for the email permission now
  PropertiesService.getScriptProperties().deleteProperty(B.PROP_STATE);

  // Remove triggers under both the old public names and the new private names.
  const handlers = [B.DAILY_FN, B.CONTINUE_FN, 'runWebsiteBackup', 'continueWebsiteBackup'];
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (handlers.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(B.DAILY_FN).timeBased().everyDays(1).atHour(B.DAILY_BACKUP_HOUR).create();

  const result = runWebsiteBackup_();
  Logger.log('Daily backup trigger installed (about 2 AM project time zone).');
  Logger.log(result.message);
  return result;
}

/** Starts a new backup run (called by the daily trigger). Private: not callable from web pages. */
function runWebsiteBackup_() { return backupStep_(true); }

/** Continues an unfinished run (called by one-off triggers). Private: not callable from web pages. */
function continueWebsiteBackup_() { return backupStep_(false); }

/** Manual function for Administrators: run an extra backup on demand. */
function backupWebsiteNow() {
  requireRole_(['Administrator']);
  return runWebsiteBackup_();
}

function backupStep_(startNew) {
  const B = WEBSITE_BACKUP;
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  let state;

  // The shared lock is held only while checking/setting the run state.
  lock.waitLock(10000);
  try {
    state = readBackupState_();
    const fresh = !!(state && state.running && (Date.now() - state.heartbeat) < B.STALE_RUN_MS);
    if (startNew) {
      if (fresh) {
        Logger.log('A backup is already in progress; this start was skipped.');
        return { message: 'A backup is already in progress.' };
      }
      state = {
        running: true, startedAt: Date.now(), heartbeat: Date.now(),
        nextRow: 2, copied: 0, updated: 0, skipped: 0, errorCount: 0, errors: []
      };
    } else if (!state || !state.running) {
      return { message: 'No backup in progress.' };
    }
    state.heartbeat = Date.now();
    writeBackupState_(state);
  } finally {
    lock.releaseLock();
  }

  // Safety net: if this batch is killed, this trigger resumes the run.
  deleteContinuationTriggers_();
  ScriptApp.newTrigger(B.CONTINUE_FN).timeBased().after(B.SAFETY_MINUTES * 60 * 1000).create();

  try {
    const cfg = getBackupConfig_();
    if (startNew) copyDatabaseSnapshot_(cfg);
    const finished = backupFilesBatch_(cfg, state);
    deleteContinuationTriggers_();

    if (finished) {
      pruneDatabaseCopies_(cfg);
      state.running = false;
      writeBackupState_(state);
      props.setProperty(B.PROP_LAST_OK, new Date().toISOString());
      const summary = 'Backup finished. New: ' + state.copied + ', updated: ' + state.updated +
        ', unchanged: ' + state.skipped + ', problems: ' + state.errorCount + '.';
      Logger.log(summary);
      if (state.errorCount > 0) {
        notifyBackupProblem_('Backup finished with problems',
          summary + '\n\nFirst problems:\n' + state.errors.join('\n') +
          '\n\nUsually this means a document record points to a Drive file that is missing or trashed (for example, ' +
          'the uploader\'s Google account was deleted). The backup keeps the last copy: open the Apps Script editor, ' +
          'run checkMissingFiles() to see what is affected, then repairMissingFiles() to restore it.');
      }
      return { message: summary };
    }

    state.heartbeat = Date.now();
    writeBackupState_(state);
    ScriptApp.newTrigger(B.CONTINUE_FN).timeBased().after(60 * 1000).create();
    const msg = 'Backup in progress (' + (state.nextRow - 2) + ' records processed). It continues automatically in about a minute.';
    Logger.log(msg);
    return { message: msg };
  } catch (err) {
    deleteContinuationTriggers_();
    state.running = false;
    writeBackupState_(state);
    console.error('Website backup failed: ' + err.message);
    notifyBackupProblem_('Backup FAILED',
      'The website backup stopped with this error:\n\n' + err.message +
      '\n\nProcessed so far: ' + (state.nextRow - 2) + ' records.');
    throw err;
  }
}

/** Copies new/changed files into the Mirror folder. Returns true when every row is done. */
function backupFilesBatch_(cfg, state) {
  const B = WEBSITE_BACKUP;
  const started = Date.now();
  const docs = SpreadsheetApp.openById(cfg.databaseId).getSheetByName('Documents');
  const lastRow = docs ? docs.getLastRow() : 0;
  if (lastRow < state.nextRow) return true;

  const mirror = DriveApp.getFolderById(cfg.mirrorId);
  const indexSheet = SpreadsheetApp.openById(cfg.indexId).getSheets()[0];
  const indexLast = indexSheet.getLastRow();
  const index = {};
  if (indexLast > 1) {
    indexSheet.getRange(2, 1, indexLast - 1, 5).getValues().forEach(function(r, i) {
      if (r[0]) index[String(r[0])] = { row: i + 2, backupId: String(r[1]), updated: Number(r[3]) || 0 };
    });
  }

  let nextIndexRow = indexLast + 1;
  const pendingNew = [];
  const pendingUpdates = [];

  function flush() {
    if (pendingNew.length) {
      const needLast = nextIndexRow + pendingNew.length - 1;
      if (needLast > indexSheet.getMaxRows()) {
        indexSheet.insertRowsAfter(indexSheet.getMaxRows(), needLast - indexSheet.getMaxRows() + 200);
      }
      indexSheet.getRange(nextIndexRow, 1, pendingNew.length, 5).setValues(pendingNew);
      nextIndexRow += pendingNew.length;
      pendingNew.length = 0;
    }
    pendingUpdates.forEach(function(u) {
      indexSheet.getRange(u.row, 1, 1, 5).setValues([u.values]);
    });
    pendingUpdates.length = 0;
    state.heartbeat = Date.now();
    writeBackupState_(state);
  }

  const rows = docs.getRange(state.nextRow, 1, lastRow - state.nextRow + 1, 9).getValues();
  let sinceFlush = 0;

  try {
    for (let i = 0; i < rows.length; i++) {
      if (Date.now() - started > B.TIME_BUDGET_MS) break;
      const srcId = String(rows[i][8] || '').trim();   // column I: Drive File ID

      if (srcId) {
        try {
          const file = DriveApp.getFileById(srcId);
          if (file.isTrashed()) throw new Error('file is in the Drive trash');
          const updated = file.getLastUpdated().getTime();
          const known = index[srcId];

          if (known && known.updated >= updated) {
            state.skipped++;
          } else {
            const copy = file.makeCopy(file.getName(), mirror);
            const values = [srcId, copy.getId(), file.getName(), updated, new Date()];
            if (known) {
              try { DriveApp.getFileById(known.backupId).setTrashed(true); } catch (ignore) {}
              pendingUpdates.push({ row: known.row, values: values });
              state.updated++;
            } else {
              pendingNew.push(values);
              state.copied++;
            }
            sinceFlush++;
          }
        } catch (e) {
          state.errorCount++;
          if (state.errors.length < 20) {
            state.errors.push('Sheet row ' + state.nextRow + ' (' + String(rows[i][1] || '').slice(0, 60) + '): ' +
              String(e.message || e).slice(0, 120));
          }
        }
      }

      state.nextRow++;
      if (sinceFlush >= 20) { flush(); sinceFlush = 0; }
    }
  } finally {
    flush();
  }
  return state.nextRow > lastRow;
}

function copyDatabaseSnapshot_(cfg) {
  const B = WEBSITE_BACKUP;
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Kolkata', 'yyyyMMdd_HHmmss');
  DriveApp.getFileById(cfg.databaseId).makeCopy(B.DB_COPY_PREFIX + stamp, DriveApp.getFolderById(cfg.dbFolderId));
}

/** Keeps only the newest KEEP_DB_COPIES database copies. */
function pruneDatabaseCopies_(cfg) {
  const B = WEBSITE_BACKUP;
  const files = [];
  const it = DriveApp.getFolderById(cfg.dbFolderId).getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName().indexOf(B.DB_COPY_PREFIX) === 0) files.push(f);
  }
  files.sort(function(a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
  files.slice(B.KEEP_DB_COPIES).forEach(function(f) { f.setTrashed(true); });
}

function ensureBackupStructure_() {
  const B = WEBSITE_BACKUP;
  const props = PropertiesService.getScriptProperties();

  let root;
  const rootId = props.getProperty(B.PROP_ROOT);
  if (rootId) {
    root = DriveApp.getFolderById(rootId);
  } else {
    root = DriveApp.createFolder(B.BACKUP_FOLDER_NAME);
    props.setProperty(B.PROP_ROOT, root.getId());
  }

  if (!props.getProperty(B.PROP_MIRROR)) {
    props.setProperty(B.PROP_MIRROR, getOrCreateSubfolder_(root, 'Mirror').getId());
  }
  if (!props.getProperty(B.PROP_DBDIR)) {
    props.setProperty(B.PROP_DBDIR, getOrCreateSubfolder_(root, 'Database').getId());
  }
  if (!props.getProperty(B.PROP_INDEX)) {
    const ss = SpreadsheetApp.create('DIET Chamba WebSite – Backup Index');
    const sh = ss.getSheets()[0];
    sh.setName('Index');
    sh.appendRow(['Source File ID', 'Backup File ID', 'File Name', 'Source Updated (ms)', 'Backed Up At']);
    const rows = Math.max(sh.getMaxRows() - 1, 1);
    [1, 2, 3].forEach(function(c) { sh.getRange(2, c, rows, 1).setNumberFormat('@'); });
    sh.getRange(2, 4, rows, 1).setNumberFormat('0');
    sh.getRange(2, 5, rows, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
    sh.setFrozenRows(1);
    DriveApp.getFileById(ss.getId()).moveTo(root);
    props.setProperty(B.PROP_INDEX, ss.getId());
  }
  return root;
}

function getOrCreateSubfolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function getBackupConfig_() {
  const B = WEBSITE_BACKUP;
  const p = PropertiesService.getScriptProperties();
  const cfg = {
    databaseId: p.getProperty('DATABASE_ID'),
    mirrorId: p.getProperty(B.PROP_MIRROR),
    dbFolderId: p.getProperty(B.PROP_DBDIR),
    indexId: p.getProperty(B.PROP_INDEX)
  };
  if (!cfg.databaseId || !cfg.mirrorId || !cfg.dbFolderId || !cfg.indexId) {
    throw new Error('Backup setup is incomplete. Run installWebsiteBackup() from the Apps Script editor.');
  }
  return cfg;
}

function readBackupState_() {
  const raw = PropertiesService.getScriptProperties().getProperty(WEBSITE_BACKUP.PROP_STATE);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function writeBackupState_(state) {
  PropertiesService.getScriptProperties().setProperty(WEBSITE_BACKUP.PROP_STATE, JSON.stringify(state));
}

function deleteContinuationTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === WEBSITE_BACKUP.CONTINUE_FN) ScriptApp.deleteTrigger(t);
  });
}

function notifyBackupProblem_(subject, body) {
  try {
    const to = PropertiesService.getScriptProperties().getProperty('BACKUP_ALERT_EMAIL') ||
      Session.getEffectiveUser().getEmail();
    if (!to) return;
    MailApp.sendEmail(to, '[DIET Chamba WebSite] ' + subject, body);
  } catch (e) {
    console.error('Could not send backup alert email: ' + e.message);
  }
}

/** Run to check that alert emails reach you. */
function testBackupEmail() {
  requireRole_(['Administrator']);
  notifyBackupProblem_('Test alert', 'This is a test of the backup alert email. No action is needed.');
  Logger.log('Test email sent (check your inbox and spam).');
}

/** Run to see the backup's current status. */
function backupStatus() {
  requireRole_(['Administrator']);
  const p = PropertiesService.getScriptProperties();
  Logger.log('Last successful backup: ' + (p.getProperty(WEBSITE_BACKUP.PROP_LAST_OK) || 'never'));
  Logger.log('Current state: ' + (p.getProperty(WEBSITE_BACKUP.PROP_STATE) || 'idle'));
  Logger.log('Triggers: ' + (ScriptApp.getProjectTriggers().map(function(t) { return t.getHandlerFunction(); }).join(', ') || 'none'));
}
