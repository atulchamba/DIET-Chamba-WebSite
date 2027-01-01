/**
 * Faster page loads (user, 24 Dec 2026: "continue" with the speed work after PR 94).
 *
 * A full page load (getAdminData, getMyLetters, getMembersPageData) read the same sheets again
 * and again: the Staff sheet about seven times, the Interventions sheet about six, the
 * Documents sheet twice. Each read is a separate trip to Google Sheets (about 0.1 to 0.5 s).
 *
 * withSnapshot_(fn) runs a READ-ONLY page load with a snapshot: each sheet is read once, in full,
 * the first time it is needed, and every later reader in the same run takes it from memory.
 * Nothing that saves a change runs inside a snapshot, so a save never works on stale values;
 * the one write that can happen during a load (new serial numbers, assignSerials_) drops the
 * Documents sheet from the snapshot so it is read again.
 *
 * Readers call snapRows_(sheetName, width): the sheet's rows without the heading row, each
 * exactly `width` cells (as sh.getRange(2, 1, last - 1, width).getValues() would give), or
 * null when no snapshot is running (then they read the sheet as before).
 */

let SNAP_ = null;   // { sheetName: [[...heading], [...row], ...] } while a page load runs

/** Runs fn with a snapshot of the sheets (see above). Nested calls share the outer snapshot. */
function withSnapshot_(fn) {
  if (SNAP_) return fn();
  SNAP_ = {};
  if (STORE_ && !STORE_.held && !STORE_.dirty) tablesForget_();   // Tables.gs
  try {
    return fn();
  } finally {
    SNAP_ = null;
  }
}

/** The rows of a sheet (heading row left out), `width` cells each; [] if the sheet is missing; null outside a snapshot. */
function snapRows_(name, width) {
  if ((name === APP.STAFF || name === APP.INTERVENTIONS) && newSheets_()) return oldRows_(name, width);   // Tables.gs: with or without a snapshot
  if (!SNAP_) return keptRows_(name, width);
  if (!Object.prototype.hasOwnProperty.call(SNAP_, name)) {
    const sh = db_().getSheetByName(name);
    SNAP_[name] = sh && sh.getLastRow() >= 1 ? sh.getDataRange().getValues() : [];
  }
  return rowsOf_(SNAP_[name], width);
}

/** Copies of the rows of a sheet without its heading row, `width` cells each (0: as they are). */
function rowsOf_(all, width) {
  if (all.length < 2) return [];
  const out = [];
  for (let i = 1; i < all.length; i++) {
    const src = all[i];
    if (!width || src.length === width) { out.push(src.slice()); continue; }
    const r = src.slice(0, width);
    while (r.length < width) r.push('');
    out.push(r);
  }
  return out;
}

/** Forget a sheet in the running snapshot (after this run wrote to it). */
function snapForget_(name) {
  if (!SNAP_) return;
  delete SNAP_[name];
  if (name === APP.STAFF) { delete SNAP_[' members']; delete SNAP_[' people']; }
}

/*
 * While something is saved (user, 1 Jan 2027: "why this app is so slow"): assigning a letter read the whole
 * Staff sheet 8 times and a reply 12 times, for names and rights, before and after the change itself.
 * Those two sheets, Staff and Interventions, are now kept for the action of a staff page, with these limits:
 * - never while this run holds the lock: what is checked and changed there is always read from the sheet;
 * - forgotten when the lock is taken and when it ends, so nothing older than the last lock is used;
 * - not at all once a run has opened one of the two sheets for writing outside the lock (keepNoRows_).
 * tests/google.js compares what is kept with the sheet each time it is used.
 */
function keptSheet_(name) { return name === APP.STAFF || name === APP.INTERVENTIONS; }
let KEPT_ = null;          // { sheetName: all rows } in an action of a staff page, else null
let SCRIPT_LOCKED_ = 0;    // how many steps of this run hold the lock: nothing is kept until the last one has ended

/** From now on in this run (an action of a staff page, staffCall) the two sheets are kept. */
function keepRows_() { KEPT_ = {}; }
function keepNoRows_() { KEPT_ = null; }
function keptForget_() { if (KEPT_) KEPT_ = {}; }

/** The rows of a kept sheet, as snapRows_ gives them; null when it is not kept (then the caller reads the sheet). */
function keptRows_(name, width) {
  if (!KEPT_ || SCRIPT_LOCKED_ || !keptSheet_(name)) return null;
  if (!KEPT_[name]) {
    const sh = db_().getSheetByName(name);
    KEPT_[name] = sh && sh.getLastRow() >= 1 ? sh.getDataRange().getValues() : [];
  }
  return rowsOf_(KEPT_[name], width);
}

/** The shared script lock. Use this, never LockService itself: taking and ending it forgets the kept rows. */
function scriptLock_() {
  const lock = LockService.getScriptLock();
  const taken = function() { SCRIPT_LOCKED_++; keptForget_(); };
  return {
    waitLock: function(ms) { lock.waitLock(ms); taken(); },
    tryLock: function(ms) { const ok = lock.tryLock(ms); if (ok) taken(); return ok; },
    hasLock: function() { return lock.hasLock(); },
    releaseLock: function() { lock.releaseLock(); SCRIPT_LOCKED_ = Math.max(0, SCRIPT_LOCKED_ - 1); keptForget_(); }
  };
}
