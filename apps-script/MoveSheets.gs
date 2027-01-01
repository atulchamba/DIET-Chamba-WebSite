/**
 * DIET Chamba WebSite - moving staff and schools into the new sheets (Tables.gs; user, 31 Dec 2026)
 *
 * Two tasks in Owner tools:
 *   checkNewSheets  : works everything out in memory and lists what would move and what is not clear. Changes nothing.
 *   moveToNewSheets : saves a copy of the database, keeps the old sheets as "Staff (old)" and "Interventions (old)", writes the new
 *                     ones and turns them on. It stops, with everything as it was, when anybody's role, group, office or charge would
 *                     come out different.
 * And one to go back: backToOldSheets puts the old sheets in place again. What was changed after the move is then
 * only in the new sheets, which stay in the spreadsheet as "... (new)".
 */

/** What decides what a person may do and see; it must be the same before and after. */
const MOVE_MUST_AGREE = { role: 'role', group: 'group', office: 'office', head: 'Office Head', charge: 'second charge', name: 'name', mobile: 'WhatsApp number', designation: 'designation', interventions: 'interventions',
  drive: 'Google Drive sharing', code: 'National Code' };

/** { store, notes: [text], wrong: [text], counts }. Changes nothing. */
function planNewSheets_() {
  if (newSheets_()) throw new Error('The new sheets are in use already.');
  if (!staffMerged_()) throw new Error('The old Members sheet has not been merged into Staff yet. Try again in 15 minutes.');
  const ss = db_(), notes = [], wrong = [];
  TABLE_NAMES.forEach(function(t) {
    const name = TABLES[t].sheet, sh = ss.getSheetByName(name);
    if (name !== APP.STAFF && name !== APP.INTERVENTIONS && sh && sh.getLastRow() > 0) wrong.push('There is already a sheet called "' + name + '". Rename or delete it first.');
  });
  const read = function(name, width) {
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(width, sh.getMaxColumns())).getValues().map(function(r) { while (r.length < width) r.push(''); return r; });
  };

  // The rows of Staff, with what was known only from the Interventions sheet or the DEO directory.
  const map = memberMap_(), known = {}, rows = [], seen = {};
  getPeople_().forEach(function(p) { known[p.email] = p; });
  read(APP.STAFF, PEOPLE_HEADERS.length).forEach(function(r, i) {
    const at = i + 2, email = normaliseEmail_(r[PC.email - 1]), says = r.map(function(v) { return v instanceof Date ? '' : String(v == null ? '' : v).trim(); });
    if (!email) { if (says.some(Boolean)) notes.push('Staff, row ' + at + ' (' + (says[PC.name - 1] || 'no name') + ') has no email and is left out.'); return; }
    if (seen[email]) { notes.push('Staff, row ' + at + ': ' + email + ' is there twice. The first row counts, as now.'); return; }
    seen[email] = true;
    const m = map[email], p = known[email] || {}, row = r.slice(), who = m.name || p.name || email;
    row[PC.email - 1] = email;
    row[PC.group - 1] = m.group;
    row[PC.role - 1] = m.role;
    if (!noEmail_(email)) ['name', 'designation', 'mobile', 'school', 'udise', 'block'].forEach(function(k) { if (!m[k] && p[k]) row[PC[k] - 1] = p[k]; });
    row[PC.udise - 1] = udiseKey_(row[PC.udise - 1]);
    if (m.source === DIRECTORY_SOURCE) {
      row[PC.source - 1] = 'DEO';
      if (!row[PC.designation - 1]) row[PC.designation - 1] = EXCEL_UPLOAD.HEADS[m.group] || m.group.replace(/s$/, '');   // a DEO's entry is the one contact of its office, its head
    }
    if (says[PC.group - 1] && !m.group) notes.push(who + ': the group "' + says[PC.group - 1] + '" does not exist, so they are kept as a contact.');
    if (DIRECTORY_SCHOOL_GROUPS.indexOf(m.group) !== -1 && !row[PC.udise - 1]) notes.push(who + ' is in ' + m.group + ' without a UDISE code. They keep their access; choose their school in Staff afterwards.');
    if (m.group === DIET_GROUP && (udiseKey_(row[PC.udise - 1]) || row[PC.school - 1] && !/\bdiet\b/i.test(row[PC.school - 1]))) notes.push(who + ' works at DIET, but their row also names ' + (row[PC.school - 1] || 'a school') + '. The school is not kept.');
    if (m.headOf && officeOfPlace_(m.group, row[PC.block - 1], row[PC.udise - 1]) !== m.headOf) notes.push(who + ' was made Office Head of an office where they do not work now. That is not kept; it had no effect.');
    if (/^(BPO|BEEO)s$/.test(m.group) && udiseKey_(row[PC.udise - 1])) notes.push(who + ' is in ' + m.group + ', and their row also has the UDISE code of a school. The school is not kept. If they head it too, give them the block as a second charge.');
    rows.push(row);
  });

  // An entry of the DEO directory joins Staff within 15 minutes; one that did not has a reason in the directory.
  if (PropertiesService.getScriptProperties().getProperty('DIRECTORY_ID')) {
    try {
      readDirectory_(directorySheet_()).filter(function(e) { return !seen[normaliseEmail_(e.email)]; }).forEach(function(e) {
        notes.push('DEO directory: ' + (e.name || e.office || e.email) + ' (' + [e.group, e.block].filter(Boolean).join(', ') + ') is not in Staff' + (e.status ? ' ("' + e.status + '")' : '') + ' and does not move. Add them in Staff afterwards.');
      });
    } catch (e) { notes.push('The DEO directory could not be read: ' + e.message); }
  }

  const ivs = read(APP.INTERVENTIONS, 6).map(function(r) {
    const p = interventionPerson_(r);
    return { row: [r[0], String(r[1] || '').trim() || (p ? p.name : ''), r[2], p ? p.mobile || r[3] : r[3], p && p.mobile ? '' : p ? p.email : r[4]], person: p };
  });
  const names = {};
  ivs.forEach(function(x) {
    const n = String(x.row[0] || '').trim(), key = n.toLowerCase();
    if (n && names[key]) notes.push('The intervention "' + n + '" is in the list twice. It is kept once' + (String(names[key].row[1]) !== String(x.row[1]) ? ', with ' + (names[key].row[1] || 'no coordinator') : '') + '.');
    else if (n) names[key] = x;
    if (!x.person && x.row[1]) notes.push(x.row[1] + (n ? ', coordinator of "' + n + '",' : '') + ' is not in Staff. They are added as a contact who cannot sign in.');
  });

  const T = { gone: {}, last: {} };
  TABLE_NAMES.forEach(function(t) { T[t] = []; T.gone[t] = []; T.last[t] = 1; });
  const blank = function(list) { return { rows: list, refs: list.map(function() { return {}; }), gone: [] }; };
  const store = { T: T, people: blank(rows), ivs: blank(ivs.map(function(x) { return x.row; })) };
  applyOldSheets_(store);
  T.postings.forEach(function(p) { p.from = ''; });   // since when is not known

  // What the new sheets say of each person, beside what the old ones said.
  const made = oldSheetsOf_(T), after = {};
  const of = function(r) {
    const g = function(k) { return String(r[PC[k] - 1] == null ? '' : r[PC[k] - 1]).trim(); }, group = groupName_(g('group')), office = officeOfPlace_(group, g('block'), g('udise'));
    return { role: g('role'), group: group, office: office, head: g('head') === office ? office : '', charge: g('charge'), name: g('name'), mobile: g('mobile'), designation: g('designation'), interventions: splitInterventions_(g('interventions')).sort().join(' | '), drive: g('drive'), code: g('code'),
      block: g('block'), school: g('school'), parent: udiseKey_(g('parent')), marks: splitInterventions_(g('marks')).sort().join(', '), hostel: g('hostel'), contact: normaliseEmail_(g('contact')) };
  };
  made.people.rows.forEach(function(r) { after[r[0]] = of(r); });
  const differ = {};
  rows.forEach(function(r) {
    const a = of(r), b = after[r[0]], who = a.name || a.school || r[0];
    if (!b) { wrong.push(who + ' would be missing from the new list.'); return; }
    if (noEmail_(r[0])) a.drive = b.drive;
    Object.keys(MOVE_MUST_AGREE).forEach(function(k) { if (a[k] !== b[k]) wrong.push(who + ': the ' + MOVE_MUST_AGREE[k] + ' would change from "' + a[k] + '" to "' + b[k] + '".'); });
    if (/^SCHOOL:/.test(a.office)) {
      [['school', 'name'], ['block', 'block'], ['parent', 'cluster school'], ['marks', 'PM SHRI, CBSE or KGBV'], ['hostel', 'name of the KGBV'], ['contact', 'email']].forEach(function(k) {
        if (a[k[0]] && a[k[0]] !== b[k[0]]) { const key = a.office + ' ' + k[1]; differ[key] = differ[key] || 'School ' + a.office.slice(7) + ' is written in different ways: its ' + k[1] + ' "' + b[k[0]] + '" is kept, not "' + a[k[0]] + '" (' + who + ').'; }
      });
    }
  });
  Object.keys(after).filter(function(e) { return !seen[e] && !noEmail_(e) && (after[e].role || after[e].group); }).forEach(function(e) { wrong.push(e + ' would get access that they do not have now.'); });
  Object.keys(differ).forEach(function(k) { notes.push(differ[k]); });
  made.ivs.rows.forEach(function(r) {
    const old = names[r[0].toLowerCase()];
    if (nameKey_(old.row[1]) !== nameKey_(r[1])) wrong.push('The coordinator of "' + r[0] + '" would change from "' + old.row[1] + '" to "' + r[1] + '".');
  });
  T.schools.filter(function(s) { return !s.type; }).forEach(function(s) { notes.push('The school ' + s.udise + (s.name ? ' (' + s.name + ')' : '') + ' has a Warden, but is not in the list itself. Its type is missing.'); });
  T.schools.filter(function(s) { return !s.block; }).forEach(function(s) { notes.push((s.name || s.udise) + ' has no block.'); });

  const headquarters = {};
  T.postings.forEach(function(p) {
    const main = /^BPO:/.test(p.office) && p.main !== TABLES.YES && T.postings.find(function(x) { return x.staff === p.staff && x.main === TABLES.YES; });
    if (main && isSchoolOffice_(main.office)) headquarters[p.office.slice(4)] = main.office.slice(7);
  });
  return { T: T, headquarters: headquarters, notes: notes, wrong: wrong };
}

function logPlan_(plan) {
  const T = plan.T, n = function(list, f) { return f ? list.filter(f).length : list.length; };
  const signs = n(T.staff, function(s) { return s.email && (s.role || T.postings.some(function(p) { return p.staff === s.id && p.office; })); });
  Logger.log('Schools: ' + n(T.schools));
  Logger.log('Staff: ' + n(T.staff) + ' (' + signs + ' can sign in, ' + n(T.staff, function(s) { return !s.email; }) + ' without an email)');
  Logger.log('Postings: ' + n(T.postings) + ', of these second charges: ' + n(T.postings, function(p) { return p.main !== TABLES.YES; }));
  Logger.log('Interventions: ' + n(T.interventions) + ', with a coordinator: ' + n(T.coordinators, function(c) { return c.office === OFFICE.DIET; }));
  if (plan.wrong.length) { Logger.log(''); Logger.log('These stop the move (' + plan.wrong.length + '):'); plan.wrong.slice(0, 100).forEach(function(x) { Logger.log('  ! ' + x); }); }
  if (plan.notes.length) { Logger.log(''); Logger.log('To look at (' + plan.notes.length + '). They do not stop the move:'); plan.notes.slice(0, 200).forEach(function(x) { Logger.log('  - ' + x); }); }
}

/** Owner task. */
function checkNewSheets() {
  requireOwner_();
  logPlan_(planNewSheets_());
  Logger.log('');
  Logger.log('Nothing was changed.');
}

/** Owner task. */
function moveToNewSheets() {
  const ctx = requireOwner_();
  withScriptLock_(function() {
    const plan = planNewSheets_(), ss = db_(), props = PropertiesService.getScriptProperties();
    logPlan_(plan);
    if (plan.wrong.length) throw new Error('Nothing was moved: ' + plan.wrong.length + (plan.wrong.length === 1 ? ' thing' : ' things') + ' must be put right first, see the list.');
    const copy = DriveApp.getFileById(ss.getId())
      .makeCopy(ss.getName() + ' - before the new sheets ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'));
    Logger.log('Copy of the database saved: ' + copy.getUrl());
    const olds = [APP.STAFF, APP.INTERVENTIONS].map(function(n) { return ss.getSheetByName(n); }).filter(Boolean);
    const before = olds.map(function(sh) { return sh.getName(); });
    olds.forEach(function(sh) { if (ss.getSheetByName(sh.getName() + TABLES.OLD)) throw new Error('There is already a sheet called "' + sh.getName() + TABLES.OLD + '". Rename it first.'); });
    try {
      olds.forEach(function(sh) { sh.setName(sh.getName() + TABLES.OLD); });
      TABLE_NAMES.forEach(tableSheet_);
      writeTables_(plan.T);
      Object.keys(plan.headquarters).forEach(function(b) { saveHeadquarters_(b, plan.headquarters[b]); });
      SpreadsheetApp.flush();
      const T = readTables_();
      TABLE_NAMES.forEach(function(t) { if (T[t].length !== plan.T[t].length) throw new Error('The sheet "' + TABLES[t].sheet + '" was not written in full.'); });
    } catch (e) {
      // As it was: the new sheets away, the old ones back.
      TABLE_NAMES.forEach(function(t) { const sh = ss.getSheetByName(TABLES[t].sheet); if (sh) ss.deleteSheet(sh); });
      olds.forEach(function(sh, i) { sh.setName(before[i]); });
      throw e;
    }
    props.setProperty(TABLES.PROP, '1');
    NEW_SHEETS_ = true;
    movedForget_();
    audit_(ctx.email, 'NEW_SHEETS', '', plan.T.schools.length + ' schools, ' + plan.T.staff.length + ' staff | copy ' + copy.getId());
  });
  applySheetLocks_();
  refreshAccessListQuietly_();
  Logger.log('');
  Logger.log('The website uses the new sheets now. The old ones are still there, with "' + TABLES.OLD.trim() + '" after their names.');
}

/** Owner task: the old sheets again, as they were when the data was moved. */
function backToOldSheets() {
  const ctx = requireOwner_();
  withScriptLock_(function() {
    const ss = db_();
    if (!newSheets_()) throw new Error('The old sheets are in use.');
    if (!ss.getSheetByName(APP.STAFF + TABLES.OLD)) throw new Error('The sheet "' + APP.STAFF + TABLES.OLD + '" is missing.');
    const stamp = ' (new ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd MMM HH:mm') + ')';
    TABLE_NAMES.forEach(function(t) { const sh = ss.getSheetByName(TABLES[t].sheet); if (sh) sh.setName(TABLES[t].sheet + stamp); });
    [APP.STAFF, APP.INTERVENTIONS].forEach(function(n) { const sh = ss.getSheetByName(n + TABLES.OLD); if (sh) sh.setName(n); });
    PropertiesService.getScriptProperties().deleteProperty(TABLES.PROP);
    NEW_SHEETS_ = false;
    movedForget_();
    audit_(ctx.email, 'OLD_SHEETS_AGAIN', '', '');
  });
  refreshAccessListQuietly_();
  Logger.log('The website uses the old sheets again. Changes made after the move are only in the sheets with "(new ...)" after their names.');
}

function movedForget_() {
  tablesForget_();
  PEOPLE_CONTACTS_MEMO_ = null;
  PEOPLE_INDEX_MEMO_ = null;
  officeForget_();
}
