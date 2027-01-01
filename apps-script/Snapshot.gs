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
  if (!SNAP_) return null;
  if (!Object.prototype.hasOwnProperty.call(SNAP_, name)) {
    const sh = db_().getSheetByName(name);
    SNAP_[name] = sh && sh.getLastRow() >= 1 ? sh.getDataRange().getValues() : [];
  }
  const all = SNAP_[name];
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
