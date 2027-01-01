/**
 * Speed and "Lock timeout" fixes (user, 21 Dec 2026: "GETTING THIS MESSAGE MANY TIMES ... the app
 * has become very slow ... coordinators have to refresh the page; then it appears in My Letters").
 *
 * 1. A change stamp. Every saved change (each one writes the Audit Log) notes the time in the
 *    script cache. The staff pages ask for it every 30 seconds (less often when nobody touches
 *    them, StaffFresh in LettersUi.html), which is quick, and read their
 *    lists again only when it has changed. So a letter sent for action appears in the
 *    coordinator's To do by itself, without pressing Reload, and the pages no longer
 *    re-read every list every minute when nothing has changed.
 *
 * 2. withScriptLock_: the shared lock, held by this run once even when steps nest, with a short
 *    wait and a plain message instead of Google's "Lock timeout".
 */

const CHANGE_STAMP_KEY = 'STAFF_CHANGE_STAMP';
const CHANGE_STAMP_SECONDS = 6 * 60 * 60;   // the longest the script cache keeps a value
const BUSY_MESSAGE = 'The website is busy saving another change. Please wait a few seconds and try again.';

let IN_STAFF_CALL_ = false;   // set by staffCall (StaffSignIn.gs) while a staff page's action runs
let CHANGED_IN_CALL_ = false;

/** The time of the last saved change, as text ('' when none is known). For the staff pages. */
function changeStamp() {
  return changeStamp_();
}

/**
 * Several lists of a staff page in one request, reading each sheet once for all of them (Snapshot.gs):
 * Google runs only 30 requests at the same moment. Returns { answers: [{ result } or { error }] } in the order asked.
 */
function readLists(names) {
  const lists = { getAdminData: getAdminData, getAdminPage: getAdminPage, getMembersPageData: getMembersPageData, getMyLetters: getMyLetters };
  const wanted = (Array.isArray(names) ? names : []).map(String);
  if (!wanted.length || wanted.length > 3 || wanted.some(function(n) { return !Object.prototype.hasOwnProperty.call(lists, n); })) throw new Error('Unknown list.');
  return withSnapshot_(function() {
    return { answers: wanted.map(function(n) {
      try { return { result: lists[n]() }; } catch (e) { return { error: friendlyError_(String(e && e.message ? e.message : e)) }; }
    }) };
  });
}

/** Runs when somebody changes the database spreadsheet by hand (sheetLinksTick_ installs it): the staff pages read again. */
function sheetChanged_() {
  putChangeStamp_();
}

function changeStamp_() {
  try { return CacheService.getScriptCache().get(CHANGE_STAMP_KEY) || ''; } catch (e) { return ''; }
}

/**
 * Notes that something was saved. During a staff page's action the stamp is written when the
 * action ends (putChangeStamp_ from staffCall), after its sheet writes are saved, so a page that
 * reads again straight away sees the change.
 */
function noteChange_() {
  if (IN_STAFF_CALL_) { CHANGED_IN_CALL_ = true; return; }
  putChangeStamp_();
}

function putChangeStamp_() {
  try { SpreadsheetApp.flush(); } catch (e) { /* nothing to save */ }
  try { CacheService.getScriptCache().put(CHANGE_STAMP_KEY, String(Date.now()), CHANGE_STAMP_SECONDS); } catch (e) { /* only a help */ }
}

/** Called by staffCall around each action. */
function beginStaffCall_() {
  IN_STAFF_CALL_ = true;
  CHANGED_IN_CALL_ = false;
}

function endStaffCall_() {
  IN_STAFF_CALL_ = false;
  if (CHANGED_IN_CALL_) {
    CHANGED_IN_CALL_ = false;
    putChangeStamp_();
  }
}

let LOCK_HELD_ = 0;

/**
 * Ends the script lock, after everything this run wrote is saved. Without the flush Google may save
 * the writes only when the run ends: the next run then reads old rows, and a row number that it found
 * is another row by the time it is written or deleted (28 Dec 2026: a letter deleted twice in one
 * second took the next letter with it). Every lock ends here, never with releaseLock itself.
 */
function releaseLock_(lock) {
  try {
    tablesSave_();   // staff and schools changed in memory (Tables.gs)
  } finally {
    try { SpreadsheetApp.flush(); } catch (e) { console.error('Not saved before the lock ended: ' + e.message); }
    lock.releaseLock();
  }
}

/**
 * Runs fn holding the shared script lock. Inside another withScriptLock_ of the same run it just
 * runs fn (the lock is already held). waitMs: how long to wait for it (default 30 seconds).
 * When the lock cannot be had: throws BUSY_MESSAGE, or returns ifBusy when that is given.
 */
function withScriptLock_(fn, waitMs, ifBusy) {
  if (LOCK_HELD_ > 0) return fn();
  const lock = scriptLock_();
  if (!lock.tryLock(waitMs || 30000)) {
    if (arguments.length >= 3) return ifBusy;
    throw new Error(BUSY_MESSAGE);
  }
  LOCK_HELD_++;
  tablesForget_();   // what was read before the lock may be old (Tables.gs)
  try {
    return fn();
  } finally {
    LOCK_HELD_--;
    releaseLock_(lock);
  }
}

/**
 * Writes one cell of a document's row in the Documents sheet, found by its ID (the row may have
 * moved since it was read). Takes the lock only for the write. With `expected`, writes only while
 * the cell still holds that value. afterWrite runs under the same lock. Returns false when the
 * document is gone, the cell changed or the lock was busy (the next 15-minute run tries again).
 */
function writeDocumentCellById_(sh, id, rowGuess, col, value, afterWrite, expected) {
  return withScriptLock_(function() {
    let row = 0;
    if (rowGuess >= 2 && rowGuess <= sh.getLastRow() && String(sh.getRange(rowGuess, 1).getValue()) === String(id)) {
      row = rowGuess;
    } else {
      const last = sh.getLastRow();
      if (last < 2) return false;
      const ids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === String(id)) { row = i + 2; break; }
      }
    }
    if (!row) return false;
    const cell = sh.getRange(row, col);
    if (expected !== undefined && String(cell.getValue()) !== String(expected)) return false;
    cell.setNumberFormat('@');
    cell.setValue(value);
    if (afterWrite) afterWrite();
    return true;
  }, 10000, false);
}
