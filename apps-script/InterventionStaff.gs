/**
 * DIET Chamba WebSite - coordinators are Staff
 *
 * Every coordinator in the Interventions sheet is a staff member, so the Interventions sheet
 * decides who is in the Staff user group:
 *  - an email that appears in the Interventions sheet (on any row) joins the Staff group;
 *  - when that email no longer appears on any row (the coordinator was removed or changed),
 *    it leaves the Staff group, and the new email joins.
 * It only ever removes people it manages itself (Staff sheet column F "Source" = "Interventions").
 * People an Administrator put in another group, DEO-directory entries and managers
 * (Uploaders, Publishers, Administrators) are never changed.
 *
 * It is OFF until the owner turns it on in Admin > Owner tools ("Start syncing coordinators
 * into Staff"), which first copies the Staff group's current members into the Interventions
 * sheet so that nobody loses access. After that it runs after every change in the
 * Interventions tab and every 15 minutes (visibilityTick_), which also catches edits made
 * straight in the spreadsheet.
 */

const INTERVENTIONS_SOURCE = 'Interventions';
const INTERVENTION_STAFF_PROP = 'INTERVENTION_STAFF_SYNC';   // 'on' when the sync is turned on

const SHARE_FAILED_PROP = 'INTERVENTION_STAFF_FAILED';   // { email: ms } adds that failed lately
const SHARE_RETRY_MS = 24 * 60 * 60 * 1000;

/** email -> time of a failed add in the last day (those are not tried again until then). */
function recentShareFailures_() {
  let all = {};
  try { all = JSON.parse(PropertiesService.getScriptProperties().getProperty(SHARE_FAILED_PROP) || '{}'); } catch (e) { all = {}; }
  const out = {};
  const now = Date.now();
  Object.keys(all).forEach(function(e) { if (now - Number(all[e]) < SHARE_RETRY_MS) out[e] = all[e]; });
  return out;
}

/** Gives the email view access to the folder without Google's notification email (Drive API v3). */
function shareFolderQuietly_(folderId, email) {
  Drive.Permissions.create({ type: 'user', role: 'reader', emailAddress: email }, folderId,
    { sendNotificationEmail: false, supportsAllDrives: true, fields: 'id' });
}

function interventionStaffSyncOn_() {
  return PropertiesService.getScriptProperties().getProperty(INTERVENTION_STAFF_PROP) === 'on';
}

/** The coordinator's email for a row of the Interventions sheet: from People (found by mobile), else column E. */
function interventionRowEmail_(r) {
  const p = interventionPerson_(r);
  return p ? p.email : normaliseEmail_(r[4]);
}

/** email -> coordinator name, for every coordinator in the Interventions sheet (any row). */
function interventionEmails_() {
  const out = {};
  const sh = db_().getSheetByName(APP.INTERVENTIONS);
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(6, sh.getMaxColumns())).getValues().forEach(function(r) {
    const email = interventionRowEmail_(r);
    if (!isValidEmail_(email)) return;
    if (!out[email]) out[email] = String(r[1] || '').trim();
  });
  return out;
}

/**
 * Works out what the sync would change. Changes nothing.
 * Returns { add: [email], adopt: [{email,row}], remove: [{email,row}], skipped: [text] }.
 */
function planInterventionStaff_() {
  const wanted = interventionEmails_();
  const managers = {};
  getStaffList_().forEach(function(x) { managers[normaliseEmail_(x.email)] = true; });

  // People in a group now (the Staff sheet, People.gs; the Members sheet before the merge).
  const all = memberMap_();
  const current = {};   // email -> { group, source, row }
  Object.keys(all).forEach(function(email) { if (all[email].group) current[email] = all[email]; });

  const plan = { add: [], adopt: [], remove: [], skipped: [] };
  Object.keys(wanted).forEach(function(email) {
    const m = current[email];
    if (managers[email] && !m) {
      plan.skipped.push(email + ' has a role (Staff sheet) and already sees everything');
      return;
    }
    if (!m) { plan.add.push(email); return; }
    if (m.group !== 'Staff') {
      plan.skipped.push(email + ' stays in ' + m.group + (m.source === DIRECTORY_SOURCE ? ' (DEO directory)' : ' (put there by an administrator)'));
      return;
    }
    if (m.source !== INTERVENTIONS_SOURCE) plan.adopt.push({ email: email, row: m.row });
  });
  Object.keys(current).forEach(function(email) {
    const m = current[email];
    if (m.source === INTERVENTIONS_SOURCE && m.group === 'Staff' && !wanted[email]) {
      plan.remove.push({ email: email, row: m.row });
    }
  });
  return plan;
}

/**
 * Applies the Interventions sheet to the Staff group. The caller holds the script lock.
 * At most `budget` Drive changes per run; the 15-minute timer does the rest.
 * Returns a short summary ('' when nothing changed).
 */
function syncInterventionStaff_(budget) {
  if (!interventionStaffSyncOn_()) return '';
  const msh = peopleSheet_();   // the caller holds the script lock
  const names = interventionEmails_();
  const plan = planInterventionStaff_();
  if (!plan.add.length && !plan.adopt.length && !plan.remove.length) return '';

  budget = budget || 25;
  const folder = DriveApp.getFolderById(prop_('RESTRICTED_FOLDER_ID'));
  const log = [];
  const failed = [];
  let waiting = 0;

  // People already in Staff whose email is in the sheet: the sheet manages them from now on.
  plan.adopt.forEach(function(a) {
    const cell = msh.getRange(a.row, PC.source);
    cell.setNumberFormat('@');
    cell.setValue(INTERVENTIONS_SOURCE);
  });
  if (plan.adopt.length) log.push(plan.adopt.length + ' already in Staff now follow the Interventions sheet');

  // Coordinators no longer in the sheet leave the Staff group first (bottom rows first), so
  // adds that keep failing can never use up the budget and leave old access in place.
  plan.remove.sort(function(a, b) { return b.row - a.row; }).forEach(function(r) {
    if (budget <= 0) { waiting++; return; }
    budget--;
    try { folder.removeViewer(r.email); } catch (e) { /* the folder may not be shared with them any more */ }
    dropMemberRow_(msh, r.row);
    log.push(r.email + ' removed from Staff');
  });

  // New coordinators join, shared without Google's "shared with you" email (user, 20 Dec 2026:
  // no emails to coordinators while the site is being built). An email that is not a Google
  // account (for example a placeholder) fails; it is tried again only once a day and a failure
  // does not use up the budget.
  const failedBefore = recentShareFailures_();
  const failedNow = {};
  let skipped = 0;
  plan.add.forEach(function(email) {
    if (failedBefore[email]) { failedNow[email] = failedBefore[email]; skipped++; return; }
    if (budget <= 0) { waiting++; return; }
    try {
      shareFolderQuietly_(folder.getId(), email);
      putMemberRow_(msh, email, 'Staff', INTERVENTIONS_SOURCE, '', names[email] || '');
      log.push(email + ' added to Staff');
      budget--;
    } catch (e) {
      failedNow[email] = Date.now();
      failed.push(email + ': ' + String(e.message).slice(0, 100));
    }
  });
  PropertiesService.getScriptProperties().setProperty(SHARE_FAILED_PROP, JSON.stringify(failedNow));

  if (log.length || failed.length) {
    audit_('Interventions sheet', 'INTERVENTION_STAFF_SYNC', '',
      log.concat(failed.map(function(f) { return 'FAILED ' + f; })).join('; ').slice(0, 45000));
  }
  if (log.length) trySyncMembersIndex_();
  return [
    log.length ? log.join('; ') + '.' : '',
    waiting ? waiting + ' more will follow within 15 minutes.' : '',
    skipped ? skipped + ' email(s) that are not Google accounts are tried again tomorrow.' : '',
    failed.length ? 'Could not add to Staff: ' + failed.join('; ') + '.' : ''
  ].filter(Boolean).join(' ');
}

/**
 * Runs the sync straight after a change in the Interventions tab. Never throws: the change
 * itself is already saved, and the 15-minute timer retries. Returns a note for the message.
 */
function afterInterventionChange_() {
  if (!interventionStaffSyncOn_()) return '';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return ' The Staff group will follow within 15 minutes.';
  let note = '';
  try {
    note = syncInterventionStaff_(10);
  } catch (e) {
    note = 'The Staff group could not be updated yet (' + e.message + '); it will retry within 15 minutes.';
  } finally {
    lock.releaseLock();
  }
  refreshAccessListQuietly_();
  return note ? ' Staff group: ' + note : '';
}

/** Owner task. Shows what the sync would change. Changes nothing. */
function previewInterventionStaff() {
  requireRole_(['Administrator']);
  const plan = planInterventionStaff_();
  const missing = missingStaffForInterventions_();
  Logger.log('The sync is ' + (interventionStaffSyncOn_() ? 'ON.' : 'OFF. Nothing below has happened yet.'));
  Logger.log('');
  Logger.log('Staff members to copy into the Interventions sheet when you start (' + missing.length + '):');
  missing.forEach(function(e) { Logger.log('  + ' + e); });
  Logger.log('');
  Logger.log('Would ADD to the Staff group (' + plan.add.length + '): they get the Private documents ticked for Staff:');
  plan.add.forEach(function(e) { Logger.log('  + ' + e); });
  Logger.log('Already in Staff, will follow the sheet from now on (' + plan.adopt.length + '):');
  plan.adopt.forEach(function(a) { Logger.log('  = ' + a.email); });
  Logger.log('Would REMOVE from the Staff group (' + plan.remove.length + '):');
  plan.remove.forEach(function(r) { Logger.log('  - ' + r.email); });
  Logger.log('Not changed (' + plan.skipped.length + '):');
  plan.skipped.forEach(function(s) { Logger.log('  . ' + s); });
}

/** Emails in the Staff group that are not on any row of the Interventions sheet. */
function missingStaffForInterventions_() {
  const inSheet = interventionEmails_();
  return getMembersList_()
    .filter(function(m) { return m.group === 'Staff'; })
    .map(function(m) { return normaliseEmail_(m.email); })
    .filter(function(e) { return isValidEmail_(e) && !inSheet[e]; });
}

/**
 * Owner task. Copies the Staff group's current members into the Interventions sheet (a row with
 * no intervention, so they keep their access), then turns the sync on and runs it once.
 * Safe to run again.
 */
function startInterventionStaffSync() {
  const actor = requireRole_(['Administrator']).email;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let summary = '';
  try {
    const ss = db_();
    const sh = ensureSheet_(ss, APP.INTERVENTIONS, INTERVENTION_HEADERS);
    ensureInterventionColumns_(sh);
    const missing = missingStaffForInterventions_();
    missing.forEach(function(email) {
      // The name is not known: the part before @ stands in until someone types the real name.
      appendTextRow_(sh, ['', email.split('@')[0], '', '', email]);
    });
    if (missing.length) {
      audit_(actor, 'STAFF_TO_INTERVENTIONS', '', missing.join(', '));
      Logger.log('Copied ' + missing.length + ' Staff member(s) into the Interventions sheet (no intervention). ' +
        'Type their real names in the Coordinator column:');
      missing.forEach(function(e) { Logger.log('  + ' + e); });
    } else {
      Logger.log('Everyone in the Staff group is already in the Interventions sheet.');
    }
    PropertiesService.getScriptProperties().setProperty(INTERVENTION_STAFF_PROP, 'on');
    audit_(actor, 'INTERVENTION_STAFF_SYNC_ON', '', '');
    summary = syncInterventionStaff_(40);
  } finally {
    lock.releaseLock();
  }
  refreshAccessListQuietly_();
  Logger.log('The sync is ON. ' + (summary || 'The Staff group already matched the Interventions sheet.'));
}

/** Owner task. Turns the sync off. Nobody's access changes. */
function stopInterventionStaffSync() {
  const actor = requireRole_(['Administrator']).email;
  PropertiesService.getScriptProperties().deleteProperty(INTERVENTION_STAFF_PROP);
  audit_(actor, 'INTERVENTION_STAFF_SYNC_OFF', '', '');
  Logger.log('The sync is OFF. The Staff group stays as it is now; the Interventions sheet no longer changes it.');
}

/**
 * Administrators: removes the Interventions rows that have no intervention and this coordinator
 * (such rows list a staff member on their own). With the sync on, they leave the Staff group
 * unless their email is still on another row.
 */
function removeStaffOnlyCoordinator(coordinator, email) {
  const actor = requireRole_(['Administrator']).email;
  const name = String(coordinator || '').trim().toLowerCase();
  const mail = normaliseEmail_(email);
  if (!name && !mail) throw new Error('Nothing to remove.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let removed = 0;
  try {
    const sh = db_().getSheetByName(APP.INTERVENTIONS);
    if (!sh || sh.getLastRow() < 2) throw new Error('Not found.');
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(6, sh.getMaxColumns())).getValues();
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      if (String(r[0] || '').trim()) continue;
      if (String(r[1] || '').trim().toLowerCase() !== name || interventionRowEmail_(r) !== mail) continue;
      sh.deleteRow(i + 2);
      removed++;
    }
    if (!removed) throw new Error('Not found. Refresh the page and try again.');
    audit_(actor, 'REMOVE_STAFF_ONLY_COORDINATOR', '', (coordinator || '') + ' <' + mail + '>');
  } finally {
    lock.releaseLock();
  }
  return { message: (coordinator || mail) + ' was removed from the Interventions list.' + afterInterventionChange_() };
}

/** Rows of the Interventions sheet that have a coordinator but no intervention. */
function getStaffOnlyCoordinators_() {
  const sh = db_().getSheetByName(APP.INTERVENTIONS);
  if (!sh || sh.getLastRow() < 2) return [];
  const t = function(v) { return String(v == null ? '' : v).trim(); };
  return sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(6, sh.getMaxColumns())).getValues()
    .filter(function(r) { return !t(r[0]) && t(r[1]); })
    .map(function(r) {
      const p = interventionPerson_(r) || {};
      return { coordinator: t(r[1]), designation: p.designation || t(r[2]), phone: p.mobile || t(r[3]), email: p.email || t(r[4]) };
    });
}
