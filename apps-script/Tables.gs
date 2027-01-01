/**
 * DIET Chamba WebSite - the sheets for schools and staff, each fact in one place (user, 31 Dec 2026)
 *
 * Until now one row of "Staff" held a person, their school, the school's cluster and marks, and their
 * interventions. The new sheets keep each of these once:
 *   Blocks        : Block | Headquarters School (UDISE)
 *   Schools       : one row for each school, by its UDISE code
 *   Staff         : one row for each person, by a Staff ID
 *   Postings      : where a person works: one row for each charge, with From and To dates. A transfer ends one
 *                   and begins the next, so that the history stays. No open posting and no role: the person has left
 *   Interventions : the names
 *   Coordinators  : who looks after an intervention, and for which office
 *
 * An office is written as before (officeKeyOf_, Offices.gs), so that letters and registers still find it: DIET,
 * SCHOOL:<UDISE>, SCHOOL:9... for a KGBV hostel, BPO:<block>, BEEO:<block>, and for a DEO, DEO:<block>. Empty: a contact, who
 * works in no office of the website. "GSSS:<block>" stands for a school that is not known yet.
 *
 * The new sheets are used only when the script property NEW_SHEETS is '1'. The Administrator's task "Move staff and
 * schools into the new sheets" (moveToNewSheets, below) sets it, and nothing else does. Until then everything reads and writes the old
 * sheets, and nothing in this file runs.
 *
 * The rest of the website still asks for people as rows of the old Staff sheet (PEOPLE_HEADERS, People.gs) and for interventions as rows
 * of the old Interventions sheet. tab_ gives them such a sheet, made in memory from the new ones. What is written to it is
 * kept in memory and saved into the new sheets, all at once, when the lock ends (releaseLock_ in Fresh.gs).
 */

const TABLES = {
  PROP: 'NEW_SHEETS',
  OLD: ' (old)',
  YES: 'Yes',
  CLOSED: 'Closed',
  // key of each column: its heading
  schools: { sheet: 'Schools', key: 'udise', columns: { udise: 'UDISE Code', name: 'School Name', type: 'School Type', block: 'Block', cluster: 'Cluster School (UDISE)', pmshri: 'PM SHRI', cbse: 'CBSE',
    kgbv: 'KGBV Hostel', kgbvName: 'KGBV Name', email: 'School Email', status: 'Status' } },
  staff: { sheet: 'Staff', key: 'id', columns: { id: 'Staff ID', name: 'Name', mobile: 'WhatsApp Number', email: 'Email', role: 'Role', code: 'National Code', drive: 'Drive Access', added: 'Added At' } },
  postings: { sheet: 'Postings', key: 'id', columns: { id: 'Posting ID', staff: 'Staff ID', office: 'Office', designation: 'Designation', head: 'Head', main: 'Main Post', publish: 'May Publish',
    from: 'From Date', to: 'To Date', by: 'Added By' } },
  interventions: { sheet: 'Interventions', key: 'name', columns: { name: 'Intervention' } },
  coordinators: { sheet: 'Coordinators', key: '', columns: { name: 'Intervention', office: 'Office', staff: 'Staff ID' } }
};
const TABLE_NAMES = ['schools', 'staff', 'postings', 'interventions', 'coordinators'];
// Marks of a school: the word in SCHOOL_MARKS and the column of the Schools sheet.
const TABLE_MARKS = { 'PM SHRI': 'pmshri', CBSE: 'cbse', KGBV: 'kgbv' };

let NEW_SHEETS_ = null;
function newSheets_() {
  if (NEW_SHEETS_ === null) NEW_SHEETS_ = PropertiesService.getScriptProperties().getProperty(TABLES.PROP) === '1';
  return NEW_SHEETS_;
}

/* ---------------- reading and writing the new sheets ---------------- */

function recordText_(v) { return v instanceof Date ? v : String(v == null ? '' : v).trim(); }
function tableDay_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v == null ? '' : v).trim(); }
function tableToday_() { return tableDay_(new Date()); }
function recordCells_(def, x) { return Object.keys(def.columns).map(function(k) { return x[k] == null ? '' : x[k]; }); }
function recordStamp_(cells) { return JSON.stringify(cells); }

/** All rows of the new sheets: { schools: [{ udise, name, ... }], staff: [...], ... }, and out.gone for the rows to delete. */
function readTables_() {
  const out = { gone: {}, last: {} }, ss = db_();
  TABLE_NAMES.forEach(function(t) {
    const def = TABLES[t], keys = Object.keys(def.columns), sh = ss.getSheetByName(def.sheet);
    out.gone[t] = [];
    out.last[t] = sh ? sh.getLastRow() : 1;
    out[t] = [];
    if (!sh || out.last[t] < 2) return;
    sh.getRange(2, 1, out.last[t] - 1, keys.length).getValues().forEach(function(r, i) {
      if (r.every(function(v) { return v === ''; })) return;
      const x = {};
      keys.forEach(function(k, c) { x[k] = recordText_(r[c]); });
      const was = recordStamp_(recordCells_(def, x));
      // Typed by hand in the sheet: the same forms as the website writes.
      if (t === 'schools') { x.udise = udiseKey_(x.udise) || x.udise; x.cluster = udiseKey_(x.cluster); }
      if (t === 'staff') x.email = normaliseEmail_(x.email);
      if (t === 'postings') { x.from = tableDay_(x.from); x.to = tableDay_(x.to); }
      Object.defineProperty(x, '_', { value: { row: i + 2, was: was }, writable: true });
      out[t].push(x);
    });
  });
  // A person or a posting typed in by hand without a number of its own.
  out.staff.forEach(function(s) { if (!s.id) s.id = nextId_(out, 'staff'); });
  out.postings.forEach(function(p) { if (!p.id) p.id = nextId_(out, 'postings'); });
  return out;
}

/** "S0012": the number after the highest one. */
function nextId_(T, t) {
  T.top = T.top || {};
  if (!T.top[t]) T.top[t] = T[t].reduce(function(top, x) { return Math.max(top, Number(String(x.id).replace(/\D/g, '')) || 0); }, 0);
  T.top[t]++;
  return (t === 'staff' ? 'S' : 'P') + ('0000' + T.top[t]).slice(-Math.max(4, String(T.top[t]).length));
}

function addRecord_(T, t, x) { T[t].push(x); return x; }
function dropRecord_(T, t, x) {
  const at = T[t].indexOf(x);
  if (at === -1) return;
  T[t].splice(at, 1);
  if (x._) T.gone[t].push(x._.row);
}

/** Saves what changed in T, one write for rows that stand together. The caller holds the lock. */
function writeTables_(T) {
  TABLE_NAMES.forEach(function(t) {
    const def = TABLES[t], width = Object.keys(def.columns).length, changed = [], fresh = [];
    T[t].forEach(function(x) {
      const cells = recordCells_(def, x);
      if (!x._) fresh.push(cells);
      else if (recordStamp_(cells) !== x._.was) changed.push([x._.row, cells]);
    });
    if (!changed.length && !fresh.length && !T.gone[t].length) return;
    const sh = tableSheet_(t);
    const put = function(row, rows) {
      const range = sh.getRange(row, 1, rows.length, width);
      range.setNumberFormats(rows.map(function(r) { return r.map(function(v) { return v instanceof Date ? DATETIME_FORMAT : '@'; }); }));
      range.setValues(rows);
    };
    changed.sort(function(a, b) { return a[0] - b[0]; });
    for (let i = 0; i < changed.length;) {
      let n = 1;
      while (changed[i + n] && changed[i + n][0] === changed[i][0] + n) n++;
      put(changed[i][0], changed.slice(i, i + n).map(function(c) { return c[1]; }));
      i += n;
    }
    if (fresh.length) {
      const start = Math.max(sh.getLastRow(), T.last[t]) + 1, need = start + fresh.length - 1 - sh.getMaxRows();
      if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 200);
      put(start, fresh);
    }
    const gone = T.gone[t].slice().sort(function(a, b) { return b - a; });
    for (let i = 0; i < gone.length;) {
      let n = 1;
      while (gone[i + n] === gone[i] - n) n++;
      sh.deleteRows(gone[i] - n + 1, n);
      i += n;
    }
  });
}

function tableSheet_(t) {
  const def = TABLES[t], heads = Object.keys(def.columns).map(function(k) { return def.columns[k]; });
  const sh = ensureSheet_(db_(), def.sheet, heads);
  if (sh.getMaxColumns() < heads.length) sh.insertColumnsAfter(sh.getMaxColumns(), heads.length - sh.getMaxColumns());
  return sh;
}

/* ---------------- offices ---------------- */

/** The office that a row of the old Staff sheet stands for. */
function officeOfPlace_(group, block, udise) {
  if (!group) return '';
  if (group === DIET_GROUP) return OFFICE.DIET;
  if (DIRECTORY_SCHOOL_GROUPS.indexOf(group) !== -1) return udiseKey_(udise) ? 'SCHOOL:' + udiseKey_(udise) : group + ':' + block;
  if (group === WARDENS) return hostelKey_(udise) || group + ':';
  return group.replace(/s$/, '') + ':' + block;
}

/** { group, block, udise, school } of an office. find: { schools: { udise: school } }. */
function placeOfOffice_(office, schools) {
  const at = String(office || '').indexOf(':'), kind = at === -1 ? String(office || '') : office.slice(0, at), rest = at === -1 ? '' : office.slice(at + 1);
  if (kind === 'SCHOOL') {
    const hostel = isHostel_(office), s = schools[hostel ? '0' + rest.slice(1) : rest];
    return s ? { group: hostel ? WARDENS : s.type, block: s.block, udise: s.udise, school: s.name, record: s } : { group: '', block: '', udise: rest, school: '' };
  }
  if (!kind) return { group: '', block: '', udise: '', school: '' };
  const group = ['BPO', 'BEEO', 'DEO'].indexOf(kind) !== -1 ? kind + 's' : groupName_(kind);
  return { group: group, block: rest, udise: '', school: '' };
}

function isSchoolOffice_(office) { return /^SCHOOL:/.test(office) && !isHostel_(office); }

/* ---------------- the old sheets, made in memory from the new ones ---------------- */

let STORE_ = null;   // { T, people: { rows, refs, gone }, ivs: { ... }, held, dirty } of this run
let QUICK_STAFF_ = null;

function tablesForget_() { STORE_ = null; QUICK_STAFF_ = null; }

/** The sheets as this run knows them. fresh: read again, unless this run holds the lock and has read or changed them. */
function store_(fresh) {
  if (!STORE_ || (fresh && !STORE_.held && !STORE_.dirty)) STORE_ = oldSheetsOf_(readTables_());
  if (fresh) STORE_.held = true;
  return STORE_;
}

/** The sheet of this name to read and change under the lock; with the new sheets, "Staff" and "Interventions" as they were before. */
function tab_(name) {
  if (!SCRIPT_LOCKED_ && keptSheet_(name)) keepNoRows_();   // may be written outside the lock (Snapshot.gs)
  if (!newSheets_() || (name !== APP.STAFF && name !== APP.INTERVENTIONS)) return db_().getSheetByName(name);
  store_(true);
  return oldSheet_(name === APP.STAFF ? 'people' : 'ivs');
}

/** With the new sheets: the rows below the headings of the old Staff or Interventions sheet, `width` cells each. Only to read. */
function oldRows_(name, width) {
  if (name === APP.STAFF && width <= 4 && !STORE_) {   // who has which role and name: the Staff sheet alone tells
    if (!QUICK_STAFF_) {
      const def = TABLES.staff, keys = Object.keys(def.columns), sh = db_().getSheetByName(def.sheet), col = function(r, k) { return r[keys.indexOf(k)]; };
      QUICK_STAFF_ = !sh || sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, keys.length).getValues()
        .filter(function(r) { return normaliseEmail_(col(r, 'email')); })
        .map(function(r) { return [normaliseEmail_(col(r, 'email')), col(r, 'role'), col(r, 'added'), col(r, 'name')]; });
    }
    return QUICK_STAFF_.map(function(r) { return r.slice(0, width); });
  }
  const rows = store_(false)[name === APP.STAFF ? 'people' : 'ivs'].rows;
  return rows.map(function(r) { const out = r.slice(0, width); while (out.length < width) out.push(''); return out; });
}

/** What the open postings of each person are: { staff ID: { main, charge } }. */
function openPostings_(T) {
  const out = {};
  T.postings.forEach(function(p) {
    if (p.to || !p.staff) return;
    const at = out[p.staff] = out[p.staff] || { all: [] };
    at.all.push(p);
    if (p.main === TABLES.YES && !at.main) at.main = p;
  });
  Object.keys(out).forEach(function(id) {
    const at = out[id];
    if (!at.main) at.main = at.all[0];
    at.charge = at.all.find(function(p) { return p !== at.main && /^BPO:/.test(p.office); });
  });
  return out;
}

function schoolsByCode_(T) {
  const out = {};
  T.schools.forEach(function(s) { if (!out[s.udise]) out[s.udise] = s; });
  return out;
}

function tableMarks_(s) { return SCHOOL_MARKS.filter(function(m) { return s[TABLE_MARKS[m]] === TABLES.YES; }); }

function oldSheetsOf_(T) {
  const schools = schoolsByCode_(T), open = openPostings_(T), byId = {}, headed = {}, headless = {}, own = {};
  T.staff.forEach(function(s) { byId[s.id] = s; });
  T.coordinators.forEach(function(c) { if (c.office !== OFFICE.DIET) (own[c.staff + ' ' + c.office] = own[c.staff + ' ' + c.office] || []).push(c.name); });
  const people = { rows: [], refs: [], gone: [] };
  const put = function(r, ref) {
    const row = PEOPLE_HEADERS.map(function(h, i) { return ''; });
    Object.keys(r).forEach(function(k) { row[PC[k] - 1] = r[k]; });
    ref.was = row.slice();
    people.rows.push(row);
    people.refs.push(ref);
  };
  const ofSchool = function(s) { return { parent: s.cluster, marks: tableMarks_(s).join(SCHOOL_STAFF.SEP), hostel: s.kgbvName, contact: s.email }; };
  T.staff.forEach(function(s) {
    const at = open[s.id] || {}, main = at.main || { office: '', designation: '' };
    if (!s.role && !at.main) return;   // has left
    const place = placeOfOffice_(main.office, schools), heads = main.head === TABLES.YES && isSchoolOffice_(main.office);
    if (!s.email) { if (heads && !headless[place.udise]) headless[place.udise] = { staff: s, main: main }; return; }
    const r = { email: s.email, role: s.role, added: s.added, name: s.name, group: place.group, source: main.by || '', block: place.block, designation: main.designation, mobile: s.mobile,
      school: place.school, udise: place.udise, head: main.publish === TABLES.YES ? main.office : '', interventions: (own[s.id + ' ' + main.office] || []).join(SCHOOL_STAFF.SEP),
      charge: at.charge ? at.charge.office : '', drive: s.drive, code: s.code };
    if (heads && place.record && !headed[place.udise]) { headed[place.udise] = true; Object.assign(r, ofSchool(place.record)); }
    put(r, { id: s.id });
  });
  T.schools.forEach(function(s) {
    if (headed[s.udise] || s.status === TABLES.CLOSED || !s.type || !s.udise) return;
    const h = headless[s.udise];
    put(Object.assign({ email: noEmailKey_(s.udise), added: h ? h.staff.added : '', name: h ? h.staff.name : '', group: s.type, block: s.block, designation: h ? h.main.designation : '', mobile: h ? h.staff.mobile : '', school: s.name, udise: s.udise,
      code: h ? h.staff.code : '' }, ofSchool(s)), { id: h ? h.staff.id : '', dummy: s.udise });
  });

  const ivs = { rows: [], refs: [], gone: [] }, first = {};
  T.coordinators.forEach(function(c) { if (c.office === OFFICE.DIET && !first[c.name]) first[c.name] = byId[c.staff]; });
  T.interventions.forEach(function(x) {
    const s = first[x.name], at = s && (open[s.id] || {}).main;
    // Somebody with a number is found by it; somebody without needs the email here (interventionPerson_, People.gs).
    const row = [x.name, s ? s.name : '', s && !(s.email && s.mobile) && at ? at.designation : '', s ? s.mobile : '', s && !s.mobile ? s.email : ''];
    ivs.rows.push(row);
    ivs.refs.push({ id: s ? s.id : '', was: row.slice() });
  });
  return { T: T, people: people, ivs: ivs, held: false, dirty: false };
}

/** What the rest of the website uses of a Google sheet, for rows in memory. */
function oldSheet_(kind) {
  const heads = kind === 'people' ? PEOPLE_HEADERS : INTERVENTION_HEADERS, width = heads.length;
  const of = function() { return STORE_ && STORE_[kind] || store_(true)[kind]; };
  const cell = function(r, c) { const row = r === 1 ? heads : of().rows[r - 2]; const v = row ? row[c - 1] : ''; return v == null ? '' : v; };
  const put = function(r, c, v) {
    if (r === 1) return;
    if (c > width) { if (v !== '') throw new Error('No such column in the list of ' + kind + '.'); return; }
    const x = of();
    while (x.rows.length < r - 1) { x.rows.push(heads.map(function() { return ''; })); x.refs.push({}); }
    x.rows[r - 2][c - 1] = v == null ? '' : v;
    STORE_.dirty = true;
  };
  const range = function(r, c, nr, nc) {
    nr = nr || 1; nc = nc || 1;
    const grid = function(f) { const out = []; for (let i = 0; i < nr; i++) { const line = []; for (let j = 0; j < nc; j++) line.push(f(r + i, c + j)); out.push(line); } return out; };
    const self = {
      getValues: function() { return grid(cell); },
      getValue: function() { return cell(r, c); },
      getDisplayValues: function() { return grid(function(a, b) { return String(tableDay_(cell(a, b))); }); },
      setValues: function(v) { if (v.length !== nr || v.some(function(x) { return x.length !== nc; })) throw new Error('The number of cells does not match.'); grid(function(a, b) { put(a, b, v[a - r][b - c]); }); return self; },
      setValue: function(v) { grid(function(a, b) { put(a, b, v); }); return self; },
      clearContent: function() { grid(function(a, b) { put(a, b, ''); }); return self; }
    };
    ['setNumberFormat', 'setNumberFormats', 'setFontWeight'].forEach(function(f) { self[f] = function() { return self; }; });
    return self;
  };
  const lastRow = function() { return of().rows.length + 1; };
  return {
    getLastRow: lastRow,
    getLastColumn: function() { return width; },
    getMaxRows: function() { return 1000000; },
    getMaxColumns: function() { return width; },
    getRange: range,
    getDataRange: function() { return range(1, 1, lastRow(), width); },
    deleteRow: function(r) {
      const x = of();
      if (!x.rows[r - 2]) return;
      x.gone.push(x.refs[r - 2]);
      x.rows.splice(r - 2, 1);
      x.refs.splice(r - 2, 1);
      STORE_.dirty = true;
    }
  };
}

/**
 * The person of this row is on the way to another group or school: the cells of the school that are emptied on the row
 * were not wrong, they stay with the school. The caller changes the row afterwards.
 */
function schoolStays_(row) {
  if (!newSheets_() || !STORE_ || !STORE_.people.refs[row - 2]) return;
  STORE_.people.refs[row - 2].leaves = true;
}

/** An uploaded sheet of schools may also change the type of a school that is in the list. */
function schoolTypesFrom_(rows) { if (newSheets_() && STORE_) STORE_.types = rows; }

/* ---------------- saving what was changed in memory ---------------- */

/** Called when the lock ends. */
function tablesSave_() {
  if (!STORE_) return;
  const s = STORE_;
  try {
    if (s.dirty) { applyOldSheets_(s); writeTables_(s.T); (s.T.recoded || []).forEach(function(c) { headquartersFollow_(c[0], c[1]); }); }
  } finally { tablesForget_(); }
}

function sameRow_(a, b) { return a.every(function(v, i) { return String(v instanceof Date ? v.getTime() : v) === String(b[i] instanceof Date ? b[i].getTime() : b[i]); }); }

/** Ends a person's postings and access. The record stays, for the history; one that was made today by mistake goes. */
function endStaff_(T, s) {
  const today = tableToday_();
  T.postings.filter(function(p) { return p.staff === s.id && !p.to; }).forEach(function(p) { endPosting_(T, p, today); });
  s.role = '';
  s.drive = '';
  T.coordinators.filter(function(c) { return c.staff === s.id && c.office !== OFFICE.DIET; }).forEach(function(c) { dropRecord_(T, 'coordinators', c); });
  if (!T.postings.some(function(p) { return p.staff === s.id; }) && !T.coordinators.some(function(c) { return c.staff === s.id; })) dropRecord_(T, 'staff', s);
}

function endPosting_(T, p, today) { if (!p.office || p.from === today) dropRecord_(T, 'postings', p); else p.to = today; }

function addStaff_(T, x) { return addRecord_(T, 'staff', Object.assign({ id: nextId_(T, 'staff'), name: '', mobile: '', email: '', role: '', code: '', drive: '', added: new Date() }, x)); }
function addPosting_(T, x) { return addRecord_(T, 'postings', Object.assign({ id: nextId_(T, 'postings'), staff: '', office: '', designation: '', head: '', main: '', publish: '', from: tableToday_(), to: '', by: '' }, x)); }

/** Puts a person at this office as their main post: a transfer ends the old posting. Returns the posting. */
function postAt_(T, s, now, office, x) {
  const today = tableToday_();
  let p = now && now.main;
  if (p && p.office !== office) {
    T.coordinators.filter(function(c) { return c.staff === s.id && c.office === p.office && c.office !== OFFICE.DIET; }).forEach(function(c) { dropRecord_(T, 'coordinators', c); });
    // A place that was not known, or a mistake of today, is corrected; everything else is a transfer.
    if (!p.office || p.from === today || /^(GSSS|GHS|GMS|CGPS|GPS):/.test(p.office)) p.office = office;
    else { p.to = today; p = null; }
  }
  if (!p) p = addPosting_(T, { staff: s.id, office: office, main: TABLES.YES });
  p.main = TABLES.YES;
  return Object.assign(p, x);
}

/** The interventions of a person at an office. */
function setCoordinates_(T, s, office, names) {
  const have = T.coordinators.filter(function(c) { return c.staff === s.id && c.office === office; });
  have.filter(function(c) { return names.indexOf(c.name) === -1; }).forEach(function(c) { dropRecord_(T, 'coordinators', c); });
  names.filter(function(n) { return !have.some(function(c) { return c.name === n; }); }).forEach(function(n) { addRecord_(T, 'coordinators', { name: n, office: office, staff: s.id }); });
}

/** Brings the new sheets (store.T) to what the old ones in memory say now. */
function applyOldSheets_(store) {
  const T = store.T, people = store.people, ivs = store.ivs;
  const schools = schoolsByCode_(T), open = openPostings_(T), byId = {}, byEmail = {};
  T.staff.forEach(function(s) { byId[s.id] = s; if (s.email && !byEmail[s.email]) byEmail[s.email] = s; });
  const get = function(r, k) { const v = r[PC[k] - 1]; return v instanceof Date ? v : String(v == null ? '' : v).trim(); };
  const isHead = function(r) { return !!noEmail_(get(r, 'email')) || (!!get(r, 'head') && get(r, 'head') === place(r).office) || isHeadDesignation_(place(r).group, get(r, 'designation')); };
  const place = function(r) { const group = groupName_(get(r, 'group')), udise = udiseKey_(get(r, 'udise')); return { group: group, udise: udise, office: officeOfPlace_(group, get(r, 'block'), udise) }; };
  const none = PEOPLE_HEADERS.map(function() { return ''; });

  // An intervention with a new name keeps its people.
  ivs.rows.forEach(function(r, i) {
    const old = ivs.refs[i].was && String(ivs.refs[i].was[0]).trim(), now = String(r[0] || '').trim();
    if (!old || !now || old === now) return;
    T.coordinators.forEach(function(c) { if (c.name === old) c.name = now; });
    T.interventions.forEach(function(x) { if (x.name === old) x.name = now; });
  });

  // The code of a school was corrected.
  people.rows.forEach(function(r, i) {
    const from = people.refs[i].dummy, to = udiseKey_(get(r, 'udise')), s = schools[from];
    if (!from || !to || from === to || !noEmail_(get(r, 'email')) || schools[to] || !s) return;
    s.udise = to;
    delete schools[from];
    schools[to] = s;
    T.schools.forEach(function(x) { if (x.cluster === from) x.cluster = to; });
    [T.postings, T.coordinators].forEach(function(list) { list.forEach(function(x) {
      if (x.office === 'SCHOOL:' + from) x.office = 'SCHOOL:' + to;
      else if (x.office === hostelKey_(from)) x.office = hostelKey_(to);
    }); });
    (T.recoded = T.recoded || []).push([from, to]);
    people.refs[i].dummy = to;
    people.refs[i].was[PC.udise - 1] = to;
  });

  people.gone.forEach(function(ref) { if (ref.id && !ref.dummy && byId[ref.id]) endStaff_(T, byId[ref.id]); });

  people.rows.forEach(function(r, i) {
    const ref = people.refs[i], was = ref.was || none, at = place(r), email = normaliseEmail_(get(r, 'email')), before = ref.was ? place(was) : { office: '' };
    if (!email || (ref.was && sameRow_(r, was))) return;
    const head = isHead(r), quiet = noEmail_(email), stayed = at.office === before.office;

    // The school.
    if (at.udise && (DIRECTORY_SCHOOL_GROUPS.indexOf(at.group) !== -1 || at.group === WARDENS)) {
      let s = schools[at.udise];
      const fresh = !s, ofSchool = at.group !== WARDENS;
      if (fresh) {
        s = schools[at.udise] = addRecord_(T, 'schools', { udise: at.udise, name: get(r, 'school'), type: ofSchool ? at.group : '', block: get(r, 'block'), cluster: '', pmshri: '', cbse: '', kgbv: ofSchool ? '' : TABLES.YES, kgbvName: '', email: '', status: 'Open' });
      }
      if (ofSchool && !ref.leaves && (fresh || head)) {
        // Only the row of the head, or of a school without one, speaks for the school.
        if (get(r, 'school')) s.name = get(r, 'school');
        if (get(r, 'block')) s.block = get(r, 'block');
        if (quiet || !s.type || (store.types && store.types.indexOf(at.udise) !== -1)) s.type = at.group;
        if (s.status === TABLES.CLOSED) s.status = 'Open';
        const now = function(k) { return stayed ? get(r, k) !== get(was, k) : !!get(r, k); };
        if (now('parent')) s.cluster = udiseKey_(get(r, 'parent'));
        if (now('hostel')) s.kgbvName = get(r, 'hostel');
        if (now('contact')) s.email = normaliseEmail_(get(r, 'contact'));
        if (now('marks')) { const marks = splitInterventions_(get(r, 'marks')); SCHOOL_MARKS.forEach(function(m) { s[TABLE_MARKS[m]] = marks.indexOf(m) !== -1 ? TABLES.YES : ''; }); }
      }
    }

    // The person.
    const waits = at.udise && T.staff.find(function(s) { const p = !s.email && open[s.id] && open[s.id].main; return !!p && p.office === 'SCHOOL:' + at.udise && p.head === TABLES.YES; });   // the head of this school without an email
    let s = ref.id && byId[ref.id];
    if (quiet) {
      if (s && !ref.dummy) { delete byEmail[s.email]; endStaff_(T, s); s = null; }   // the head left, the school stays
      const name = get(r, 'name');
      if (waits && (!name || !sameName_(name, waits.name))) { endStaff_(T, waits); s = null; }
      if (!name) return;
      s = s || (waits && T.staff.indexOf(waits) !== -1 ? waits : addStaff_(T, {}));
    } else {
      if (ref.dummy) s = null;
      const known = byEmail[email];
      if (!s && known) s = known;
      if (waits && head && waits !== s && at.group !== WARDENS) {
        if (!s && get(r, 'name') && sameName_(waits.name, get(r, 'name'))) s = waits;   // their first email
        else endStaff_(T, waits);
      }
      s = s || addStaff_(T, {});
      s.email = email;
      byEmail[email] = s;
      s.role = get(r, 'role');
      s.drive = get(r, 'drive');
    }
    ref.id = s.id;
    byId[s.id] = s;
    s.name = get(r, 'name');
    s.mobile = get(r, 'mobile');
    s.code = get(r, 'code');
    if (get(r, 'added')) s.added = r[PC.added - 1];

    const now = openPostings_({ postings: T.postings.filter(function(p) { return p.staff === s.id; }) })[s.id];
    const main = postAt_(T, s, now, at.office, { designation: get(r, 'designation'), head: at.office && at.office !== OFFICE.DIET && head || (at.office === OFFICE.DIET && (get(r, 'head') === at.office || isHeadDesignation_('DIET', get(r, 'designation')))) ? TABLES.YES : '',
      publish: get(r, 'head') && get(r, 'head') === at.office ? TABLES.YES : '', by: get(r, 'source') });
    const charge = get(r, 'charge'), second = now && now.charge;
    if (second && second.office !== charge) endPosting_(T, second, tableToday_());
    if (charge && (!second || second.office !== charge)) addPosting_(T, { staff: s.id, office: charge, designation: 'BPO', head: TABLES.YES });
    if (at.office && at.office !== OFFICE.DIET) setCoordinates_(T, s, main.office, splitInterventions_(get(r, 'interventions')));
  });

  // A school whose row was deleted: it goes, unless somebody works there or heads it now.
  people.gone.forEach(function(ref) {
    if (!ref.dummy || !schools[ref.dummy]) return;
    const office = 'SCHOOL:' + ref.dummy, waits = ref.id && T.staff.find(function(s) { return s.id === ref.id && !s.email; });
    if (T.postings.some(function(p) { return p.office === office && !p.to && !(waits && p.staff === waits.id); })) return;
    if (waits) endStaff_(T, waits);
    dropRecord_(T, 'schools', schools[ref.dummy]);
  });

  applyInterventions_(T, ivs, byId);
}

/** The rows of the old Interventions sheet: the names, and DIET's coordinator of each. */
function applyInterventions_(T, ivs, byId) {
  if (!ivs.gone.length && ivs.rows.every(function(r, i) { return ivs.refs[i].was && sameRow_(r, ivs.refs[i].was); })) return;
  const names = [], who = {};
  ivs.rows.forEach(function(r, i) {
    const t = function(c) { return String(r[c] == null ? '' : r[c]).trim(); }, name = t(0), ref = ivs.refs[i];
    const twice = name && names.some(function(n) { return n.toLowerCase() === name.toLowerCase(); });
    if (name && !twice) names.push(name);
    if (!t(1) && !t(3) && !t(4)) return;
    let s = ref.was && String(ref.was.slice(1)) === String(r.slice(1)) ? byId[ref.id] : null;
    s = s || coordinatorRecord_(T, t(1), t(2), t(3), normaliseEmail_(t(4)), byId[ref.id]);
    if (name && !twice && s) who[name] = s.id;
  });
  T.interventions.filter(function(x) { return names.indexOf(x.name) === -1; }).forEach(function(x) {
    T.coordinators.filter(function(c) { return c.name === x.name; }).forEach(function(c) { dropRecord_(T, 'coordinators', c); });
    dropRecord_(T, 'interventions', x);
  });
  names.forEach(function(n) {
    if (!T.interventions.some(function(x) { return x.name === n; })) addRecord_(T, 'interventions', { name: n });
    const now = T.coordinators.filter(function(c) { return c.name === n && c.office === OFFICE.DIET; });
    now.forEach(function(c) { if (c.staff !== who[n]) dropRecord_(T, 'coordinators', c); });
    if (who[n] && !now.some(function(c) { return c.staff === who[n]; })) addRecord_(T, 'coordinators', { name: n, office: OFFICE.DIET, staff: who[n] });
  });
}

/** The person whom these details mean; somebody who is not in Staff yet is added as a contact, who cannot sign in. */
function coordinatorRecord_(T, name, designation, mobile, email, last) {
  const agrees = function(s) { return s && sameName_(s.name, name); }, key = mobileKey_(mobile);
  const byMobile = key ? T.staff.filter(function(s) { return mobileKey_(s.mobile) === key && agrees(s); }) : [];
  const s = byMobile.find(function(x) { return x.email; }) || byMobile[0] || (email && T.staff.find(function(x) { return x.email === email && agrees(x); })) ||
    (!key && !email && (agrees(last) && name ? last : T.staff.find(function(x) { return nameKey_(x.name) && nameKey_(x.name) === nameKey_(name); })));
  if (s) return s;
  const fresh = addStaff_(T, { name: name, mobile: mobile, email: email && !T.staff.some(function(x) { return x.email === email; }) ? email : '' });
  addPosting_(T, { staff: fresh.id, designation: designation, main: TABLES.YES });
  return fresh;
}

/* ---------------- Blocks: the school at the headquarters ---------------- */

const HEADQUARTERS_HEADING = 'Headquarters School (UDISE)';

/** { block: UDISE code } from column B of the Blocks sheet. */
function headquarters_() {
  const out = {}, sh = db_().getSheetByName(BLOCKS_SHEET);
  if (!sh || sh.getLastRow() < 2 || sh.getMaxColumns() < 2 || String(sh.getRange(1, 2).getValue()).trim() !== HEADQUARTERS_HEADING) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function(r) { const b = clean_(r[0], 60); if (b && udiseKey_(r[1])) out[b] = udiseKey_(r[1]); });
  return out;
}

/** The caller holds the lock. */
function saveHeadquarters_(block, udise) {
  getBlocks_();   // makes the sheet when it is missing
  const sh = db_().getSheetByName(BLOCKS_SHEET);
  if (!sh) throw new Error('The sheet "' + BLOCKS_SHEET + '" is missing.');
  if (sh.getMaxColumns() < 2) sh.insertColumnsAfter(sh.getMaxColumns(), 1);
  const head = String(sh.getRange(1, 2).getValue()).trim();
  if (head && head !== HEADQUARTERS_HEADING) throw new Error('Column B of the sheet "' + BLOCKS_SHEET + '" is used for something else ("' + head + '"). Empty it first.');
  if (!head) sh.getRange(1, 2).setValue(HEADQUARTERS_HEADING);
  const at = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).getValues().findIndex(function(r) { return clean_(r[0], 60) === block; });
  if (at === -1) throw new Error('There is no block called "' + block + '".');
  sh.getRange(at + 2, 2).setNumberFormat('@').setValue(udise);
}

function headquartersFollow_(from, to) {
  const all = headquarters_();
  Object.keys(all).forEach(function(b) { if (all[b] === from) saveHeadquarters_(b, to); });
}
