/**
 * DIET Chamba WebSite - the schools in the database spreadsheet (user, 29 Dec 2026)
 *
 * Two tabs, beside the Staff sheet, which stays the one place of a person's details:
 *   Schools to add : the columns of the "Schools and heads" template. An Administrator fills it in here in place
 *                    of an Excel file, and then presses "Read from the Google Sheet" in Upload from Excel. What is
 *                    saved goes into Staff and is cleared here; rows with a mistake stay, on the same row number.
 *   All schools    : every school in Staff with its head, only to look at. The website writes it again when the
 *                    spreadsheet is opened, after a sheet of schools is saved, and by the 15-minute timer.
 */
const SCHOOL_TABS = {
  ADD: 'Schools to add',
  ALL: 'All schools',
  ROWS: 2000,   // with dropdowns
  // As in ExcelUploadUi.html: key, heading, width, may stay empty, choices.
  COLUMNS: [
    ['type', 'School Type', 100, false, 'types'], ['school', 'School Name', 230], ['block', 'Block', 110, false, 'blocks'], ['udise', 'UDISE Code', 115],
    ['parent', 'Reports To (UDISE)', 130, true], ['name', 'Name of Head', 190, true], ['designation', 'Designation', 170, true],
    ['mobile', 'WhatsApp Number', 125, true], ['email', 'Email', 210, true], ['pmshri', 'PM SHRI', 80, true, 'yes'], ['cbse', 'CBSE', 80, true, 'yes'],
    ['kgbv', 'KGBV Hostel Attached', 105, true, 'yes'], ['kgbvName', 'KGBV Name', 160, true], ['warden', 'Name of Warden', 170, true],
    ['wardenMobile', 'Warden WhatsApp Number', 125, true], ['wardenEmail', 'Warden Email', 210, true], ['bpo', 'Also BPO of the Block', 105, true, 'yes']
  ],
  ALL_HEADERS: ['Block', 'Cluster', 'School Type', 'School Name', 'UDISE Code', 'Reports To', 'Head', 'Designation', 'WhatsApp Number', 'Email',
    'PM SHRI', 'CBSE', 'KGBV Hostel', 'Warden', 'Warden WhatsApp Number', 'Warden Email', 'School Email'],
  ALL_WIDTHS: [110, 190, 90, 230, 115, 190, 190, 170, 125, 210, 80, 80, 160, 170, 125, 210, 210]
};

/* ---------------- "Schools to add" ---------------- */

/** The tab to fill in, made with its headings and dropdowns when it is not there. */
function schoolsToAddTab_() {
  const ss = db_(), columns = SCHOOL_TABS.COLUMNS;
  const there = ss.getSheetByName(SCHOOL_TABS.ADD);
  if (there && there.getLastRow() > 0) return there;
  const sh = there || ss.insertSheet(SCHOOL_TABS.ADD);
  schoolTabSize_(sh, SCHOOL_TABS.ROWS + 1, columns.length);
  sh.getRange(1, 1, SCHOOL_TABS.ROWS + 1, columns.length).setNumberFormat('@');   // the 0 in front of a UDISE code stays
  const lists = { types: DIRECTORY_SCHOOL_GROUPS, blocks: getBlocks_(), yes: ['Yes', 'No'] };
  schoolTabHead_(sh, columns.map(function(c) { return c[1]; }), columns.map(function(c) { return c[2]; }), columns.map(function(c) { return c[3] ? '#64748b' : '#233b7a'; }));
  columns.forEach(function(c, i) {
    if (!c[4]) return;
    sh.getRange(2, i + 1, SCHOOL_TABS.ROWS, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(lists[c[4]], true).setAllowInvalid(false).build());
  });
  sh.getRange(1, 1).setNote('One row for each school. Grey headings may stay empty. When the rows are filled in, open Administration > Upload from Excel ' +
    'and press "Read from the Google Sheet". Saved rows go into the Staff sheet and are cleared here.');
  return sh;
}

function schoolTabSize_(sh, rows, columns) {
  if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
  if (sh.getMaxColumns() < columns) sh.insertColumnsAfter(sh.getMaxColumns(), columns - sh.getMaxColumns());
}

function schoolTabHead_(sh, titles, widths, colours) {
  sh.getRange(1, 1, 1, titles.length).setValues([titles]).setFontWeight('bold').setFontColor('#ffffff').setBackgrounds([colours]).setWrap(true).setVerticalAlignment('middle');
  widths.forEach(function(w, i) { sh.setColumnWidth(i + 1, w); });
  sh.setFrozenRows(1);
}

/** The filled rows of the tab, as uploadPeopleSheet takes them: [{ sheetRow, type, ... }]. width: how many columns it has. */
function readSchoolsToAdd_() {
  const sh = schoolsToAddTab_(), last = sh.getLastRow(), width = sh.getLastColumn();
  const plain = function(v) { return String(v).trim().toLowerCase().replace(/\s+/g, ' '); };
  const head = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(plain);
  const at = SCHOOL_TABS.COLUMNS.map(function(c) { return head.indexOf(plain(c[1])); });
  const gone = SCHOOL_TABS.COLUMNS.filter(function(c, i) { return at[i] === -1 && !c[3]; }).map(function(c) { return '"' + c[1] + '"'; });
  if (gone.length) throw new Error('The tab "' + SCHOOL_TABS.ADD + '" has no heading ' + gone.join(', ') + ' in row 1. Write it there again.');
  const rows = [];
  if (last > 1) sh.getRange(2, 1, last - 1, width).getDisplayValues().forEach(function(r, i) {
    const row = { sheetRow: i + 2 };
    SCHOOL_TABS.COLUMNS.forEach(function(c, k) { row[c[0]] = at[k] === -1 ? '' : r[at[k]].trim(); });
    if (SCHOOL_TABS.COLUMNS.some(function(c) { return row[c[0]]; })) rows.push(row);
  });
  return { sh: sh, width: width, rows: rows, stamp: String(textHash_(JSON.stringify(rows))) };
}

function textHash_(text) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8));
}

/**
 * Administrators: checks what is in "Schools to add", or saves it. stamp: from the answer to the check, so that
 * nothing is saved that was typed after it. The answer is that of uploadPeopleSheet, with stamp and rows.
 * which: 'teachers' for the tab "Teachers to add" (UdiseTeachers.gs).
 */
function uploadSchoolsTab(save, stamp, which) {
  requireRole_(['Administrator']);
  if (which === 'teachers') return uploadTeachersTab_(save, stamp);
  const tab = readSchoolsToAdd_();
  if (!tab.rows.length) {
    return { added: 0, changed: 0, same: 0, wrong: 0, errors: [], notes: [], message: 'the tab is empty. In the website\'s Google Sheet, fill in one row for each school there, from row 2.' };
  }
  if (save && tab.stamp !== stamp) throw new Error('The tab was changed after it was read. Press "Read from the Google Sheet" again.');
  const answer = uploadPeopleSheet('schools', tab.rows, !!save);
  if (save) {
    clearSavedSchools_(tab, answer.wrongRows);
    try { withScriptLock_(writeAllSchools_, 5000, null); } catch (e) { console.warn('All schools: ' + e.message); }   // the timer does it
  }
  answer.stamp = tab.stamp;
  answer.rows = tab.rows.length;
  return answer;
}

/** Empties the saved rows, one block of rows at a time. A row with a mistake, or one that somebody has just changed, stays. */
function clearSavedSchools_(tab, wrongRows) {
  const now = {};
  readSchoolsToAdd_().rows.forEach(function(r) { now[r.sheetRow] = JSON.stringify(r); });
  const done = tab.rows.filter(function(r) { return wrongRows.indexOf(r.sheetRow) === -1 && now[r.sheetRow] === JSON.stringify(r); }).map(function(r) { return r.sheetRow; });
  for (let i = 0; i < done.length;) {
    let n = 1;
    while (done[i + n] === done[i] + n) n++;
    tab.sh.getRange(done[i], 1, n, tab.width).clearContent();
    i += n;
  }
}

/* ---------------- "All schools" ---------------- */

/** Every school in Staff as a row of the tab, by block, cluster and type. */
function allSchoolRows_() {
  return withSnapshot_(function() {
    const all = groupSchools_(''), at = {}, wardens = {}, hostels = hostelNames_();
    all.forEach(function(s) { (s.kind === 'KGBV' ? wardens : at)[s.kind === 'KGBV' ? s.up : s.udise] = s; });
    const up = schoolsAbove_(), name = function(u) { return at[u] ? at[u].name : u; };
    const clusterOf = function(s) {
      const top = [s.udise].concat(chainAbove_(s.udise, up)).find(function(u) { return at[u] && at[u].kind === 'GSSS'; });
      return top ? at[top].name : '';
    };
    const yes = function(s, mark) { return s.marks.indexOf(mark) !== -1 ? 'Yes' : ''; };
    return all.filter(function(s) { return s.kind !== 'KGBV'; }).map(function(s) {
      const w = wardens[s.udise] || {};
      const hostel = yes(s, 'KGBVSCHOOL') && (hostels[hostelKey_(s.udise)] || 'Yes');
      return [s.block, clusterOf(s), s.kind, s.name, s.udise, s.up ? name(s.up) : '', s.head, s.post, s.mobile, s.signIn ? s.email : '',
        yes(s, 'PMSHRI'), yes(s, 'CBSE'), hostel, w.head || '', w.mobile || '', w.email || '', s.contact].map(function(v) { return String(v == null ? '' : v); });
    }).sort(function(a, b) {
      const kind = function(r) { return DIRECTORY_SCHOOL_GROUPS.indexOf(r[2]); };
      return a[0].localeCompare(b[0]) || (!a[1] - !b[1]) || a[1].localeCompare(b[1]) || kind(a) - kind(b) || a[3].localeCompare(b[3]);
    });
  });
}

/** Writes the tab again when it is not what Staff says. Returns true when it was written. */
function writeAllSchools_() {
  const rows = allSchoolRows_(), ss = db_(), width = SCHOOL_TABS.ALL_HEADERS.length;
  let sh = ss.getSheetByName(SCHOOL_TABS.ALL);
  if (!sh) {
    if (!rows.length) return false;
    sh = ss.insertSheet(SCHOOL_TABS.ALL);
    try { sh.protect().setDescription('Written by the website from the Staff sheet. Change the school in Staff.').setWarningOnly(true); } catch (e) { console.warn(e.message); }
  }
  const want = [SCHOOL_TABS.ALL_HEADERS].concat(rows);
  const last = sh.getLastRow();
  if (last === want.length && JSON.stringify(sh.getRange(1, 1, last, width).getDisplayValues()) === JSON.stringify(want)) return false;
  schoolTabSize_(sh, want.length, width);
  schoolTabHead_(sh, SCHOOL_TABS.ALL_HEADERS, SCHOOL_TABS.ALL_WIDTHS, SCHOOL_TABS.ALL_HEADERS.map(function() { return '#233b7a'; }));
  sh.getRange(1, 1).setNote('Only to look at: the website writes this list again from the Staff sheet. To add schools, use "' + SCHOOL_TABS.ADD + '".');
  if (rows.length) sh.getRange(2, 1, rows.length, width).setNumberFormat('@').setValues(rows);
  if (last > want.length) sh.getRange(want.length + 1, 1, last - want.length, Math.max(width, sh.getLastColumn())).clearContent();
  return true;
}

/** Both tabs as they should be: when the spreadsheet is opened, and by the 15-minute timer. */
function schoolTabsTick_() {
  withScriptLock_(function() { schoolsToAddTab_(); writeAllSchools_(); }, 5000, null);
}
