/**
 * DIET Chamba WebSite - one list of people (user, 19 Dec 2026)
 *
 * The Staff sheet is the one list of everyone who can sign in, one row per person:
 *   A Email | B Role | C Added At | D Name | E Group | F Source | G Block
 *   H Designation | I Mobile | J School | K UDISE   (contact details, user 20 Dec 2026)
 *   L Office Head Of   (written only by setOfficeHead, Offices.gs)
 *   M School Interventions   (looked after for the person's own school, BPO or BEEO office only, SchoolStaff.gs)
 *   N Second Charge   (a school head who is also the Block Project Officer: BPO:<block>, Charges.gs)
 *   O Drive Access   ("Waiting" until Google Drive's sharing is done for someone from an Excel sheet, ExcelUpload.gs)
 *   P Reports To (UDISE)   (a school's head: the school directly above, see below)
 *   Q School Marks   (a school's head: which of SCHOOL_MARKS the school has, user 29 Dec 2026)
 *   R KGBV Name   (a school's head: the name of the KGBV hostel attached to the school)
 *   S School Email   (the school's own address, from the UDISE sheet: to write to, never to sign in with)
 *   T National Code   (a teacher's, from the UDISE report: only to recognise the same person in the next one, UdiseTeachers.gs)
 *  - Role: Uploader, Publisher or Administrator (a "manager"), or blank.
 *  - Group: DIET (called Staff before), DEOs, BPOs, BEEOs, GSSS, GHS, GMS, CGPS, GPS or KGBV Wardens, or blank.
 *  - Source: "Interventions" (a coordinator, kept in step with the Interventions sheet),
 *    "Directory" (entered by a DEO in the DEO directory), "School head" (added by the head of
 *    their school, SchoolStaff.gs), "Office head" (the same in a BPO or BEEO office) or blank (added by an administrator).
 *  - Reports To: the schools of a block are in clusters (user, 29 Dec 2026). GHS, GMS and CGPS come under
 *    their cluster school, a GSSS; a GPS too, not under a CGPS (user, 29 Dec 2026, later the same day).
 *    The UDISE code of the cluster school is kept.
 *  - A school whose head has no email here yet (user, 29 Dec 2026: the schools come from the UDISE sheet, the emails
 *    later) has a row like any head, with "no-email-<UDISE code>" in column A (noEmail_). It has the head's name and
 *    number, counts in the groups of schools, and signs nobody in. With an email it becomes the row of that person.
 *  - A KGBV (Kasturba Gandhi Balika Vidyalaya) is a hostel, not a school: its girls go to the school it is attached
 *    to (user, 29 Dec 2026). The school has the mark KGBV and the hostel's name. Its Warden is in the group
 *    KGBV Wardens with that school's name and UDISE code, but gets letters separately, so the hostel has an
 *    office key of its own (hostelKey_).
 * A person has a role, a group, both, or neither: a row with neither is a contact only (for
 * example a coordinator) and cannot sign in. The old Members sheet is merged into this sheet once,
 * the first time the website changes a person (or within 15 minutes), and is then renamed
 * "Members (old)". Until then everything reads the Members sheet as before.
 */

const PEOPLE_HEADERS = ['Email', 'Role', 'Added At', 'Name', 'Group', 'Source', 'Block', 'Designation', 'Mobile', 'School', 'UDISE', 'Office Head Of', 'School Interventions', 'Second Charge', 'Drive Access', 'Reports To (UDISE)', 'School Marks', 'KGBV Name', 'School Email', 'National Code'];
const PC = { email: 1, role: 2, added: 3, name: 4, group: 5, source: 6, block: 7,
  designation: 8, mobile: 9, school: 10, udise: 11, head: 12, interventions: 13, charge: 14, drive: 15, parent: 16, marks: 17, hostel: 18, contact: 19, code: 20 };   // Staff sheet columns
// A PM SHRI or CBSE school is also a GSSS, GHS, GMS, CGPS or GPS, and keeps that group. KGBV: the hostel is attached to it.
const SCHOOL_MARKS = ['PM SHRI', 'CBSE', 'KGBV'];
const WARDENS = 'KGBV Wardens';
const STAFF_MERGED_PROP = 'STAFF_MERGED';
const OLD_MEMBERS_NAME = 'Members (old)';
const NO_EMAIL = 'no-email-';

/** What stands in column A for a school whose head has no email yet. */
function noEmailKey_(udise) { return NO_EMAIL + udiseKey_(udise); }
function noEmail_(email) { return String(email || '').indexOf(NO_EMAIL) === 0; }

function staffMerged_() {
  return PropertiesService.getScriptProperties().getProperty(STAFF_MERGED_PROP) === '1';
}

/** The Staff sheet, with its people columns, merged with Members. The caller holds the script lock. */
function peopleSheet_() {
  if (!SCRIPT_LOCKED_) keepNoRows_();   // may be written outside the lock (Snapshot.gs)
  if (newSheets_()) return tab_(APP.STAFF);   // Tables.gs
  const ss = db_();
  const sh = ensureSheet_(ss, APP.STAFF, PEOPLE_HEADERS);
  ensurePeopleHeaders_(sh);
  if (!staffMerged_()) mergeMembersIntoStaff_(sh);
  return sh;
}

function ensurePeopleHeaders_(sh) {
  if (newSheets_()) return;
  const n = PEOPLE_HEADERS.length;
  if (sh.getMaxColumns() < n) sh.insertColumnsAfter(sh.getMaxColumns(), n - sh.getMaxColumns());
  const head = sh.getRange(1, 1, 1, n);
  const v = head.getValues()[0];
  if (v.some(function(x, i) { return String(x || '').trim() !== PEOPLE_HEADERS[i]; })) {
    head.setValues([PEOPLE_HEADERS.map(function(h, i) { return String(v[i] || '').trim() || h; })]);
    sh.getRange(1, 1, 1, n).setFontWeight('bold');
  }
}

/**
 * Once: copies every row of the Members sheet into the Staff sheet (the same person's row if they
 * are a manager, else a new row with the coordinator's name when known), then renames Members.
 * The caller holds the script lock.
 */
function mergeMembersIntoStaff_(sh) {
  const ss = db_();
  const msh = ss.getSheetByName(APP.MEMBERS);
  let copied = 0;
  if (msh && msh.getLastRow() >= 2) {
    const names = {};
    try {
      getInterventions_().forEach(function(i) {
        const e = normaliseEmail_(i.email);
        if (e && i.coordinator && !names[e]) names[e] = String(i.coordinator).trim();
      });
    } catch (e) { /* names are only a help */ }
    const last = sh.getLastRow();
    const rows = last >= 2 ? sh.getRange(2, 1, last - 1, PEOPLE_HEADERS.length).getValues() : [];
    const at = {};
    rows.forEach(function(r, i) { const e = normaliseEmail_(r[0]); if (e && at[e] === undefined) at[e] = i + 2; });
    msh.getRange(2, 1, msh.getLastRow() - 1, Math.min(5, msh.getMaxColumns())).getValues().forEach(function(r) {
      const e = normaliseEmail_(r[0]);
      if (!e || at[e] === -1) return;
      const g0 = String(r[2] || '').trim();
      const g = groupName_(g0) || DIET_GROUP;   // older rows have no group: DIET
      const tail = [g, String(r[3] || '').trim(), String(r[4] || '').trim()];
      if (at[e] !== undefined) {
        const row = at[e];
        if (!String(sh.getRange(row, PC.group).getValue() || '').trim()) {
          const range = sh.getRange(row, PC.group, 1, 3);
          range.setNumberFormat('@');
          range.setValues([tail]);
        }
      } else {
        const added = r[1] instanceof Date ? r[1] : (String(r[1] || '').trim() || new Date());
        appendTextRow_(sh, [e, '', added, names[e] || ''].concat(tail));
      }
      at[e] = -1;
      copied++;
    });
  }
  if (msh) {
    try {
      const old = ss.getSheetByName(OLD_MEMBERS_NAME);
      msh.setName(old ? OLD_MEMBERS_NAME + ' ' + Date.now() : OLD_MEMBERS_NAME);
    } catch (e) { console.warn('Members sheet not renamed: ' + e.message); }
  }
  PropertiesService.getScriptProperties().setProperty(STAFF_MERGED_PROP, '1');
  try { audit_('Website', 'MERGE_MEMBERS_INTO_STAFF', '', copied + ' row(s) copied'); } catch (e) { /* not critical */ }
}

/**
 * email -> { row, role, group, source, block, name } of the person rows (merged Staff sheet), or of
 * the old Members sheet (role '' there) before the merge. Reads only. During a page load it is made once
 * (Snapshot.gs), since many readers ask for it for each person: do not change what it returns.
 */
function memberMap_() {
  const out = {};
  if (staffMerged_()) {
    if (SNAP_ && SNAP_[' members']) return SNAP_[' members'];
    let rows = snapRows_(APP.STAFF, PEOPLE_HEADERS.length);   // Snapshot.gs
    if (!rows) {
      const sh = db_().getSheetByName(APP.STAFF);
      if (!sh || sh.getLastRow() < 2) return out;
      const cols = Math.min(PEOPLE_HEADERS.length, sh.getMaxColumns());
      rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    }
    rows.forEach(function(r, k) {
      const e = normaliseEmail_(r[0]);
      if (!e || out[e]) return;
      const g = String(r[4] || '').trim();
      const role = String(r[1] || '').trim();
      out[e] = {
        row: k + 2, role: APP.ROLES.indexOf(role) !== -1 ? role : '',
        group: groupName_(g),
        source: String(r[5] || '').trim(), block: String(r[6] || '').trim(), name: String(r[3] || '').trim(),
        designation: String(r[7] == null ? '' : r[7]).trim(), mobile: String(r[8] == null ? '' : r[8]).trim(),
        school: String(r[9] == null ? '' : r[9]).trim(), udise: String(r[10] == null ? '' : r[10]).trim(),
        headOf: String(r[11] == null ? '' : r[11]).trim(),
        interventions: splitInterventions_(r[12]),
        charge: String(r[13] == null ? '' : r[13]).trim(),
        drive: String(r[14] == null ? '' : r[14]).trim(),
        parent: udiseKey_(r[15]),
        marks: SCHOOL_MARKS.filter(function(k) { return splitInterventions_(r[16]).indexOf(k) !== -1; }),
        hostel: String(r[17] == null ? '' : r[17]).trim(),
        contact: normaliseEmail_(r[18]),
        code: String(r[19] == null ? '' : r[19]).trim()
      };
    });
    if (SNAP_) SNAP_[' members'] = out;
    return out;
  }
  const msh = db_().getSheetByName(APP.MEMBERS);
  if (!msh || msh.getLastRow() < 2) return out;
  msh.getRange(2, 1, msh.getLastRow() - 1, Math.min(5, msh.getMaxColumns())).getValues().forEach(function(r, k) {
    const e = normaliseEmail_(r[0]);
    if (!e || out[e]) return;
    const g = String(r[2] || '').trim();
    out[e] = { row: k + 2, role: '', group: groupName_(g) || DIET_GROUP,
      source: String(r[3] || '').trim(), block: String(r[4] || '').trim(), name: '' };
  });
  return out;
}

/** Writes a person's group, source and block (merged Staff sheet). */
function setMemberCells_(sh, row, group, source, block) {
  const range = sh.getRange(row, PC.group, 1, 3);
  // Moved to another group by an administrator, or out of it: no longer an Office Head, no school's interventions, no second charge, nothing of a school.
  if (groupName_(range.getValues()[0][0]) !== String(group || '')) {
    schoolStays_(row);   // Tables.gs
    [PC.head, PC.interventions, PC.charge, PC.parent, PC.marks, PC.hostel, PC.contact].forEach(function(col) { if (sh.getMaxColumns() >= col) sh.getRange(row, col).setValue(''); });
  }
  range.setNumberFormat('@');
  range.setValues([[group || '', source || '', block || '']]);
}

/** Takes a person out of their group: clears it when they are also a manager, else deletes the row. */
function dropMemberRow_(sh, row) {
  const role = String(sh.getRange(row, PC.role).getValue() || '').trim();
  if (APP.ROLES.indexOf(role) !== -1) setMemberCells_(sh, row, '', '', '');
  else sh.deleteRow(row);
}

/**
 * The head of a school leaves the list: the school stays, with its cluster and marks, until the next head is added.
 * Returns false when there is no such school, or somebody else heads it. The caller holds the lock.
 */
function keepSchoolRow_(sh, email, m) {
  const people = getPeople_(), p = people.find(function(x) { return x.email === email; }), office = p && !p.role ? officeKeyOf_(p) : '';
  if (!/^SCHOOL:/.test(office) || isHostel_(office) || noEmail_(email) || m.source === DIRECTORY_SOURCE || !isHeadDesignation_(p.group, p.designation)) return false;
  if (people.some(function(x) { return x !== p && officeKeyOf_(x) === office && (noEmail_(x.email) || isHeadDesignation_(x.group, x.designation)); })) return false;
  ensurePeopleHeaders_(sh);
  sh.getRange(m.row, PC.email).setNumberFormat('@').setValue(noEmailKey_(p.udise));
  [PC.name, PC.source, PC.designation, PC.mobile, PC.head, PC.interventions, PC.charge, PC.drive, PC.code].forEach(function(col) { sh.getRange(m.row, col).setValue(''); });
  return true;
}

/** A school had no email of its head, and the head was added on a row of their own: one row again. The caller holds the lock. */
function joinNoEmailRows_(sh) {
  const map = memberMap_();
  if (!Object.keys(map).some(noEmail_)) return 0;
  const heads = {}, gone = [];
  getPeople_().forEach(function(p) {
    if (noEmail_(p.email) || p.role || p.group === WARDENS || !(p.designation ? isHeadDesignation_(p.group, p.designation) : p.source === DIRECTORY_SOURCE)) return;
    const office = officeKeyOf_(p);
    if (/^SCHOOL:/.test(office)) heads[office] = heads[office] || p.email;
  });
  Object.keys(map).filter(noEmail_).forEach(function(e) {
    const from = map[e], to = map[heads[officeKeyOf_(from)]];
    if (!to) return;
    ['parent', 'hostel', 'contact'].forEach(function(k) { if (from[k] && !to[k]) sh.getRange(to.row, PC[k]).setNumberFormat('@').setValue(from[k]); });
    if (from.marks.length && !to.marks.length) sh.getRange(to.row, PC.marks).setNumberFormat('@').setValue(from.marks.join(SCHOOL_STAFF.SEP));
    gone.push(from.row);
  });
  gone.sort(function(a, b) { return b - a; }).forEach(function(row) { sh.deleteRow(row); });
  if (gone.length) officeForget_();
  return gone.length;
}

/** Adds a person to a group: on their row when they have one, else on a new row. */
function putMemberRow_(sh, email, group, source, block, name) {
  const m = memberMap_()[normaliseEmail_(email)];
  if (m) {
    setMemberCells_(sh, m.row, group, source, block);
    if (name && !m.name) sh.getRange(m.row, PC.name).setNumberFormat('@').setValue(name);
  } else {
    appendTextRow_(sh, [normaliseEmail_(email), '', new Date(), name || '', group, source || '', block || '']);
  }
}

/* ------------------------------------------------------------------ */
/*  The "Staff" screen (Admin > Staff tab)                             */
/* ------------------------------------------------------------------ */

/**
 * Everyone in the Staff sheet, for administrators: people who can sign in and contacts who cannot.
 * [{ email, name, role, group, block, source, designation, mobile, school, udise }]
 */
function getPeople_() {
  // Read once per page load (Snapshot.gs); each caller gets its own copies.
  if (SNAP_ && SNAP_[' people']) return SNAP_[' people'].map(function(p) { return Object.assign({}, p); });
  const names = peopleNames_();
  const map = memberMap_();
  const known = personDetailSources_();
  // Before the merge the managers are only in the Staff sheet.
  if (!staffMerged_()) {
    getStaffList_().forEach(function(s) {
      const e = normaliseEmail_(s.email);
      if (!e) return;
      if (map[e]) { map[e].role = s.role; map[e].name = s.name; }
      else map[e] = { role: s.role, group: '', source: '', block: '', name: s.name };
    });
  }
  const list = Object.keys(map)
    .filter(function(e) { const m = map[e]; return m.role || m.group || m.name || m.designation || m.mobile; })
    .map(function(e) {
      const m = map[e];
      const k0 = known[e] || {};
      const name = m.name || names[e] || k0.name || '';
      // Interventions details only when that row's coordinator is this person (same name).
      const k = sameName_(name, k0.coordinator) ? k0
        : { name: k0.name, school: k0.school, block: k0.block, udise: k0.udise };
      // A blank Staff-sheet cell shows what the Interventions sheet or the DEO directory has.
      return { email: e, name: name, role: m.role, group: m.group,
        block: m.block || k.block || '', source: m.source,
        designation: m.designation || k.designation || '', mobile: m.mobile || k.mobile || '',
        school: m.school || k.school || '', udise: m.udise || k.udise || '', interventions: m.interventions || [], charge: m.charge || '', parent: m.parent || '', marks: m.marks || [], hostel: m.hostel || '', contact: m.contact || '', code: m.code || '' };
    })
    .sort(function(a, b) {
      const rank = function(p) { return p.role ? APP.ROLES.length - APP.ROLES.indexOf(p.role) : p.group ? 10 : 20; };
      return rank(a) - rank(b) || (a.name || a.email).toLowerCase().localeCompare((b.name || b.email).toLowerCase());
    });
  if (SNAP_) SNAP_[' people'] = list.map(function(p) { return Object.assign({}, p); });
  return list;
}

/**
 * The signed-in person for the header of the staff pages, read from the Staff sheet:
 * { name, designation, office, role, head }. office: "DIET Chamba", the school, or the BPO/BEEO office.
 */
function signedInDetails_(email) {
  const e = normaliseEmail_(email);
  const p = getPeople_().find(function(x) { return x.email === e; });
  if (!p) return { name: peopleNames_()[e] || '', designation: '', office: '', role: '', head: false };
  const key = officeKeyOf_(p);
  const second = secondCharge_(p);
  return {
    name: p.name,
    designation: p.designation,
    office: key.indexOf('SCHOOL:') === 0 && p.school && p.group !== WARDENS ? p.school + (second ? ' and ' + officeName_(second) : '')
      : key ? officeName_(key)
      : p.school || (p.block ? 'Block ' + p.block : ''),
    role: p.role,
    head: !!officeHead_(e)
  };
}

/**
 * A person's contact details, checked: { designation, mobile, school, udise }.
 * required: designation and mobile must be filled in (the Add a person form).
 */
function cleanPersonDetails_(d, required) {
  d = d && typeof d === 'object' ? d : {};
  const out = {
    designation: clean_(d.designation, 150),
    mobile: String(d.mobile == null ? '' : d.mobile).replace(/[\s\-().]/g, ''),
    school: clean_(d.school, 200),
    udise: String(d.udise == null ? '' : d.udise).replace(/\s+/g, '')
  };
  if (out.mobile) {
    const m = out.mobile.replace(/^(\+?91|0)(?=\d{10}$)/, '');
    if (!/^[6-9]\d{9}$/.test(m)) throw new Error('Enter a 10-digit WhatsApp number (for example 9876543210).');
    out.mobile = m;
  }
  if (out.udise && !/^\d{11}$/.test(out.udise)) throw new Error('The UDISE code has 11 digits. Check it, or leave it empty.');
  if (required) {
    if (!out.designation) throw new Error('Enter the person\'s designation.');
    if (!out.mobile) throw new Error('Enter the person\'s WhatsApp number.');
  }
  return out;
}

/**
 * Writes a person's contact details (and a block, when given) on their row. The caller holds the lock.
 * Interventions are linked to coordinators by mobile, so a changed mobile is changed there too.
 */
function writePersonDetails_(sh, row, d, block) {
  ensurePeopleHeaders_(sh);
  const oldMobile = String(sh.getRange(row, PC.mobile).getValue() || '').trim();
  const range = sh.getRange(row, PC.designation, 1, 4);
  // Another school: what they looked after, the school above and the marks were for the old one.
  const oldUdise = udiseKey_(range.getValues()[0][3]);
  if (oldUdise && oldUdise !== udiseKey_(d.udise)) [PC.interventions, PC.parent, PC.marks, PC.hostel, PC.contact].forEach(function(col) { sh.getRange(row, col).setValue(''); });
  range.setNumberFormat('@');
  range.setValues([[d.designation, d.mobile, d.school, d.udise]]);
  PEOPLE_CONTACTS_MEMO_ = null;
  PEOPLE_INDEX_MEMO_ = null;
  if (mobileKey_(oldMobile) && mobileKey_(oldMobile) !== mobileKey_(d.mobile)) {
    followMobileChange_(oldMobile, d.mobile, normaliseEmail_(sh.getRange(row, PC.email).getValue()));
  }
  if (block !== undefined && String(sh.getRange(row, PC.group).getValue() || '').trim() !== 'DEOs') {
    const cell = sh.getRange(row, PC.block);
    // Another BPO or BEEO office: the same as another school above.
    if (['BPOs', 'BEEOs'].indexOf(groupName_(sh.getRange(row, PC.group).getValue())) !== -1 && blockName_(cell.getValue()) !== blockName_(block)) {
      sh.getRange(row, PC.interventions).setValue('');
    }
    cell.setNumberFormat('@').setValue(block || '');
  }
}

/**
 * Administrators: one form for everyone. access = a role (Uploader, Publisher, Administrator),
 * a group (DIET, DEOs, ...) or empty (a contact only: kept in the list, cannot sign in).
 * Managers get the folder and database as before; others a group.
 * details = { designation, mobile, school, udise }: designation and mobile are required.
 */
function addPerson(email, access, name, block, details) {
  requireRole_(['Administrator']);
  access = String(access || '').trim();
  email = normaliseEmail_(email);
  name = clean_(name, 120);
  if (!isValidEmail_(email)) throw new Error('Enter a valid email address.');
  if (!name) throw new Error('Enter the person\'s name.');
  const d = cleanPersonDetails_(details, true);
  block = normaliseBlock_(block, access !== 'DEOs');

  if (!access) return addContactPerson_(email, name, block, d);
  const result = APP.ROLES.indexOf(access) !== -1
    ? addAuthorisedStaff(email, access, name)
    : addMember(email, access, block, name, d.udise);
  const lock = scriptLock_();
  lock.waitLock(30000);
  try {
    const sh = peopleSheet_();
    const m = memberMap_()[email];
    if (m) writePersonDetails_(sh, m.row, d, block);
    joinNoEmailRows_(sh);
  } finally {
    releaseLock_(lock);
  }
  if (d.udise) dropTeachers_([{ udise: d.udise, name: name, email: email }]);   // no longer waiting (UdiseTeachers.gs)
  shareWithHeadsNow_();
  return result;
}

/** A person without sign-in (for example a coordinator): a row with no role and no group. */
function addContactPerson_(email, name, block, d) {
  const actor = requireRole_(['Administrator']).email;
  const lock = scriptLock_();
  lock.waitLock(30000);
  try {
    const sh = peopleSheet_();
    if (memberMap_()[email]) throw new Error(email + ' is already in the list. Use Edit details on their row.');
    appendTextRow_(sh, [email, '', new Date(), name, '', '', block || '', d.designation, d.mobile, d.school, d.udise]);
    audit_(actor, 'ADD_CONTACT', email, name);
  } finally {
    releaseLock_(lock);
  }
  return { message: name + ' was added to the list without sign-in. You can now choose them as a coordinator.' };
}

/** Administrators: what an email can do on the website, in plain words. */
function checkAccess(email) {
  requireRole_(['Administrator']);
  email = normaliseEmail_(email);
  if (!isValidEmail_(email)) throw new Error('Enter a valid email.');
  const lines = [];
  const role = getStaffRole_(email);
  const m = memberMap_()[email];
  const access = getAccess_(email);
  if (role) lines.push('Role ' + role + ': signs in to the administration area and sees every document.');
  if (m && m.group) {
    lines.push('In the ' + m.group + ' group' + (m.block ? ' (' + m.block + ' block)' : '') + ': ' +
      (m.group === DIET_GROUP ? 'signs in to the Users’ area and sees the Private documents ticked for DIET.'
        : 'signs in to the Users’ area and sees the Private documents ticked for ' + m.group + '.'));
    lines.push(m.source === INTERVENTIONS_SOURCE ? 'Added automatically: their email is in the Interventions sheet.'
      : m.source === DIRECTORY_SOURCE ? 'Added automatically from the DEO directory.'
      : addedByHead_(m) ? 'Added by the head of their ' + (m.source === SCHOOL_STAFF.SOURCE ? 'school.' : 'office.') : 'Added by an administrator.');
  }
  if (access.letters) lines.push('Has a letter to act on, so can sign in to act on it.');
  if (!lines.length) {
    const inIv = interventionEmails_()[email];
    lines.push('Cannot sign in: not in the Staff sheet and has no letter to act on.' +
      (inIv !== undefined ? ' Their email is in the Interventions sheet, so they will be added within 15 minutes.' : ''));
  } else if (!access.role && !access.groups.length && !access.letters) {
    lines.push('The sign-in list has not caught up yet: they can sign in within 15 minutes.');
  }
  return { email: email, canSignIn: !!(role || (m && m.group) || access.letters), lines: lines };
}

/** Administrators: ends all of a person's access (manager role and group). */
function removePerson(email) {
  requireRole_(['Administrator']);
  email = normaliseEmail_(email);
  if (noEmail_(email)) return { message: removeContactRow_(email) };   // a school whose head has no email yet
  const messages = [];
  if (getStaffRole_(email)) messages.push(removeAuthorisedStaff(email).message);
  const m = memberMap_()[email];
  if (m && m.group) messages.push(removeMember(email).message);
  if (!messages.length && m) messages.push(removeContactRow_(email));
  if (!messages.length) throw new Error('Person not found. Refresh the page and try again.');
  return { message: messages.join(' ') };
}

/** Deletes the row of a person who has no role and no group (a contact only). */
function removeContactRow_(email) {
  const actor = requireRole_(['Administrator']).email;
  const lock = scriptLock_();
  lock.waitLock(30000);
  try {
    const sh = peopleSheet_();
    const m = memberMap_()[email];
    if (!m || m.role || (m.group && !noEmail_(email))) throw new Error('Person not found. Refresh the page and try again.');
    sh.deleteRow(m.row);
    audit_(actor, 'REMOVE_CONTACT', email, m.name || '');
  } finally {
    releaseLock_(lock);
  }
  return (noEmail_(email) ? 'The school' : email) + ' was removed from the list.';
}

/**
 * Contact details the database already has elsewhere, by email:
 *  - Interventions sheet: Designation (C) and Phone (D) of every row whose Email (E) or the
 *    column after it (F, the coordinator's own email) is this email;
 *  - DEO directory: Name, School / Office, Block, Mobile and UDISE code.
 * Returns { email: { name, designation, mobile, school, block, udise } }. Reads only; never throws.
 */
function personDetailSources_() {
  const out = {};
  const coordOf = {};   // email -> the coordinator named on its Interventions rows (null: several)
  const put = function(email, field, value) {
    const e = normaliseEmail_(email);
    const v = String(value == null ? '' : value).trim();
    if (!isValidEmail_(e) || !v) return;
    out[e] = out[e] || {};
    if (!out[e][field]) out[e][field] = v;
  };
  try {
    const rows = interventionRows_();   // read once per page load (Snapshot.gs)
    if (rows.length) {
      rows.forEach(function(r) {
        const coord = String(r[1] || '').trim();
        if (!coord) return;
        [r[4], r[5]].forEach(function(email) {
          const e = normaliseEmail_(email);
          if (!isValidEmail_(e)) return;
          // An email on the rows of two different coordinators (a test or office account)
          // tells nothing about either: its designation and phone are not borrowed.
          if (coordOf[e] === undefined) coordOf[e] = coord;
          else if (coordOf[e] !== null && !sameName_(coordOf[e], coord)) coordOf[e] = null;
          if (coordOf[e] === null) return;
          put(email, 'coordinator', coord);
          put(email, 'designation', r[2]);
          put(email, 'mobile', r[3]);
        });
      });
      Object.keys(coordOf).forEach(function(e) {
        if (coordOf[e] === null && out[e]) { delete out[e].designation; delete out[e].mobile; delete out[e].coordinator; }
      });
    }
  } catch (e) { /* only a help */ }
  try {
    if (!newSheets_() && PropertiesService.getScriptProperties().getProperty('DIRECTORY_ID')) {
      readDirectory_(directorySheet_()).forEach(function(d) {
        put(d.email, 'name', d.name);
        put(d.email, 'mobile', d.mobile);
        put(d.email, 'school', d.office);
        put(d.email, 'block', d.block);
        put(d.email, 'udise', d.udise);
      });
    }
  } catch (e) { /* only a help */ }
  return out;
}

/**
 * Designation and mobile from the Staff sheet (the one place people's details are kept),
 * by email: { email: { name, designation, mobile } }. One read per run.
 */
let PEOPLE_CONTACTS_MEMO_ = null;
function peopleContacts_() {
  if (PEOPLE_CONTACTS_MEMO_) return PEOPLE_CONTACTS_MEMO_;
  const out = {};
  try {
    if (staffMerged_()) {
      const map = memberMap_();
      Object.keys(map).forEach(function(e) {
        const m = map[e];
        if (noEmail_(e)) return;
        if (m.designation || m.mobile) out[e] = { name: m.name, designation: m.designation || '', mobile: m.mobile || '' };
      });
    }
  } catch (e) { /* only a help */ }
  PEOPLE_CONTACTS_MEMO_ = out;
  return out;
}

/* ---- Interventions are linked to their coordinator by MOBILE (user, 20 Dec 2026) ----
 * Interventions sheet: A Intervention | B Coordinator | C Designation | D Phone | E Email.
 * For a coordinator who is in People (the Staff sheet) with a mobile, the row keeps only the
 * name (B) and the mobile (D): designation and email come from People, matched on the mobile.
 * A row whose coordinator is not in People, or has no mobile there yet, keeps its own details
 * and is still matched on its email, so no link is lost.
 */

/** A mobile number as its 10 digits (+91, 91 or 0 in front dropped), or '' when it is not one. */
function mobileKey_(v) {
  let d = String(v == null ? '' : v).replace(/\D/g, '');
  if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
  if (d.length === 12 && d.slice(0, 2) === '91') d = d.slice(2);
  return /^\d{10}$/.test(d) ? d : '';
}

let PEOPLE_INDEX_MEMO_ = null;
/**
 * People by mobile and by email: { byMobile: { '98xxxxxxxx': person }, byEmail: { email: person } },
 * person = { email, name, designation, mobile }. A mobile that two people share links to nobody.
 */
function peopleIndex_() {
  if (PEOPLE_INDEX_MEMO_) return PEOPLE_INDEX_MEMO_;
  const out = { byMobile: {}, byEmail: {} };
  const shared = {};
  try {
    if (staffMerged_()) {
      const map = memberMap_();
      Object.keys(map).forEach(function(e) {
        const m = map[e];
        if (noEmail_(e)) return;
        const p = { email: e, name: m.name || '', designation: m.designation || '', mobile: m.mobile || '' };
        out.byEmail[e] = p;
        const k = mobileKey_(m.mobile);
        if (!k) return;
        if (out.byMobile[k] && out.byMobile[k].email !== e) shared[k] = true;
        else out.byMobile[k] = p;
      });
      Object.keys(shared).forEach(function(k) { delete out.byMobile[k]; });
    }
  } catch (e) { /* only a help */ }
  PEOPLE_INDEX_MEMO_ = out;
  return out;
}

/** A person's name without titles (Sh., Smt., Dr., Ms. ...), spaces or dots, in small letters. */
function nameKey_(n) {
  return String(n || '').toLowerCase()
    .replace(/\b(sh|shri|smt|dr|ms|mr|mrs|km|kumari)\b\.?/g, ' ')
    .replace(/[^a-z]/g, '');
}

/** True when two names are the same person's (a blank name agrees with any name). */
function sameName_(a, b) {
  const x = nameKey_(a), y = nameKey_(b);
  return !x || !y || x === y;
}

/**
 * The Staff person a row of the Interventions sheet points to: by mobile (D), else by email
 * (E or F), and only when the names agree, so a mistyped number cannot attach the wrong person. Some emails (test or office accounts) are on rows of several
 * different coordinators, so an email alone never decides who the coordinator is.
 */
function interventionPerson_(r) {
  const ix = peopleIndex_();
  const coord = String(r[1] || '').trim();
  const byMobile = ix.byMobile[mobileKey_(r[3])];
  if (byMobile && sameName_(byMobile.name, coord)) return byMobile;
  const e1 = ix.byEmail[normaliseEmail_(r[4])], e2 = ix.byEmail[normaliseEmail_(r[5])];
  if (e1 && sameName_(e1.name, coord)) return e1;
  if (e2 && sameName_(e2.name, coord)) return e2;
  return null;
}

/**
 * Rewrites every Interventions row whose coordinator is in People with a mobile to the short
 * form: name and mobile only (designation and email are then read from People). Rows that cannot
 * be matched are left exactly as they are. The caller holds the script lock.
 * Returns { linked: n, unmatched: ['Coordinator (intervention)'] }.
 */
function linkInterventionsByMobile_() {
  const result = { linked: 0, unmatched: [] };
  const sh = tab_(APP.INTERVENTIONS);
  if (!sh || sh.getLastRow() < 2) return result;
  PEOPLE_INDEX_MEMO_ = null;
  const cols = Math.min(6, sh.getMaxColumns());
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
  rows.forEach(function(r, i) {
    const coord = String(r[1] || '').trim();
    if (!coord && !String(r[4] || '').trim() && !String(r[3] || '').trim()) return;
    const p = interventionPerson_(r);
    if (!p || !mobileKey_(p.mobile) || !sameName_(p.name, coord)) {
      if (coord) result.unmatched.push(coord + (String(r[0] || '').trim() ? ' (' + String(r[0]).trim() + ')' : ''));
      return;
    }
    const sixth = cols >= 6 && normaliseEmail_(r[5]) === p.email;
    if (!String(r[2] || '').trim() && String(r[3] || '').trim() === p.mobile && !String(r[4] || '').trim() && !sixth) return;
    const range = sh.getRange(i + 2, 3, 1, 3);
    range.setNumberFormat('@');
    range.setValues([['', p.mobile, '']]);
    if (sixth) sh.getRange(i + 2, 6).setValue('');
    result.linked++;
  });
  return result;
}

/**
 * A person's mobile changed in People: their Interventions rows follow. With no new mobile the
 * row is linked by email again, so it is never lost. The caller holds the script lock.
 */
function followMobileChange_(oldMobile, newMobile, email) {
  try {
    const sh = tab_(APP.INTERVENTIONS);
    if (!sh || sh.getLastRow() < 2) return;
    const oldKey = mobileKey_(oldMobile);
    const phones = sh.getRange(2, 4, sh.getLastRow() - 1, 2).getValues();
    phones.forEach(function(r, i) {
      if (mobileKey_(r[0]) !== oldKey) return;
      const range = sh.getRange(i + 2, 4, 1, 2);
      range.setNumberFormat('@');
      range.setValues([mobileKey_(newMobile) ? [newMobile, ''] : ['', email || String(r[1] || '')]]);
    });
  } catch (e) { /* the timer links again within 15 minutes */ }
}

/** Owner task: links every intervention to its coordinator by mobile, and lists those it could not. */
function linkInterventionsByMobile() {
  requireRole_(['Administrator']);
  const lock = scriptLock_();
  lock.waitLock(30000);
  let r;
  try {
    r = linkInterventionsByMobile_();
  } finally {
    releaseLock_(lock);
  }
  Logger.log(r.linked + ' Interventions row(s) now point to their coordinator by mobile.');
  if (r.unmatched.length) {
    Logger.log('Still linked by email (the coordinator is not in the Staff sheet, or has no mobile there). ' +
      'Add their mobile in the Staff tab and run this again:');
    r.unmatched.forEach(function(x) { Logger.log('  - ' + x); });
  } else {
    Logger.log('Every coordinator is linked by mobile.');
  }
}

/**
 * After Edit details the person's details live in the Staff sheet only: their rows in the
 * Interventions sheet keep just the name and mobile (linkInterventionsByMobile_).
 * The caller holds the script lock. Returns a short note, or ''.
 */
function moveInterventionDetailsToPeople_(email) {
  try {
    PEOPLE_CONTACTS_MEMO_ = null;
    const r = linkInterventionsByMobile_();
    return r.linked ? ' ' + r.linked + ' Interventions row' + (r.linked === 1 ? ' now finds its' : 's now find their') + ' coordinator by mobile.' : '';
  } catch (e) {
    return '';
  }
}

/* ------------------------------------------------------------------ */
/*  Change a person's email (Admin > Staff > Edit details)            */
/* ------------------------------------------------------------------ */

/**
 * Administrators: moves a person to a new email address. The new address gets the same access
 * first (role: documents folder and database; group: Staff folder or the group's list and
 * documents; DEOs: the directory), then the Staff row, the Interventions sheet and the letters
 * assigned to or by them are changed, and only then is the old address's access taken away.
 * What they wrote and uploaded, finished or not, goes with them (user, 30 Dec 2026: moveOwnWork_);
 * the Audit Log keeps the old email.
 */
function changePersonEmail(oldEmail, newEmail) { return changePersonEmailAs_(requireRole_(['Administrator']).email, oldEmail, newEmail); }

/** The same for actor, whose right to change this person the caller has checked (SetupPages.gs). */
function changePersonEmailAs_(actor, oldEmail, newEmail) {
  oldEmail = normaliseEmail_(oldEmail);
  newEmail = normaliseEmail_(newEmail);
  if (!isValidEmail_(newEmail)) throw new Error('Enter a valid email address.');
  if (oldEmail === newEmail) return { message: 'The email is unchanged.', email: newEmail };
  if (oldEmail === normaliseEmail_(actor)) {
    throw new Error('You cannot change your own email here. Ask another administrator, or add your new email as a person first.');
  }
  const first = noEmail_(oldEmail);   // the first email of a school's head: nothing to take away
  const warnings = [];
  const lock = scriptLock_();
  lock.waitLock(30000);
  let m, files = [];
  try {
    const sh = peopleSheet_();
    const map = memberMap_();
    m = map[oldEmail];
    if (!m) throw new Error('Person not found. Refresh the page and try again.');
    if (map[newEmail] || getStaffRole_(newEmail)) {
      throw new Error(newEmail + ' is already in the Staff list. Remove that row first, or choose another email.');
    }

    // 1. The new address gets the same access (stops here, changing nothing, if Drive refuses).
    if (m.role) {
      DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).addEditor(newEmail);
      DriveApp.getFileById(db_().getId()).addEditor(newEmail);
    }
    if (m.group === DIET_GROUP) DriveApp.getFolderById(prop_('RESTRICTED_FOLDER_ID')).addViewer(newEmail);
    else if (m.group) groupIndexFile_(m.group).addViewer(newEmail);

    // 2. The Staff row (one row per person: every detail stays on it).
    sh.getRange(m.row, PC.email).setNumberFormat('@').setValue(newEmail);
    PEOPLE_CONTACTS_MEMO_ = null;
    PEOPLE_INDEX_MEMO_ = null;

    // 3. Where the old email is written elsewhere.
    if (!first) replaceEmailInSheet_(tab_(APP.INTERVENTIONS), [5, 6], oldEmail, newEmail);
    if (!first) try {
      const lsh = db_().getSheetByName(LETTERS.SHEET);
      replaceEmailInSheet_(lsh, [LC['Assignee Email'] + 1, LC['Assigned By'] + 1], oldEmail, newEmail);
    } catch (e) { warnings.push('letters assigned to them still show the old email'); }
    if (!first) try { replaceOfficeStaffEmail_(oldEmail, newEmail); }   // private documents shown to chosen staff
    catch (e) { warnings.push('documents shown to them still name the old email'); }
    if (!first) try { files = moveOwnWork_(oldEmail, newEmail); }
    catch (e) { warnings.push('letters and documents of their own still name the old email'); }

    // 4. The old address loses its access.
    if (m.role) {
      try { DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).removeEditor(oldEmail); } catch (e) { warnings.push('documents folder'); }
      try { DriveApp.getFileById(db_().getId()).removeEditor(oldEmail); } catch (e) { warnings.push('database spreadsheet'); }
    }
    if (m.group === DIET_GROUP) {
      try { DriveApp.getFolderById(prop_('RESTRICTED_FOLDER_ID')).removeViewer(oldEmail); } catch (e) { warnings.push('Staff folder'); }
    } else if (m.group && !first) {
      try { groupIndexFile_(m.group).removeViewer(oldEmail); } catch (e) { warnings.push(m.group + ' list'); }
    }
    audit_(actor, 'CHANGE_EMAIL', oldEmail, newEmail);
  } finally {
    releaseLock_(lock);
  }
  // Slower Drive work, outside the lock.
  let extra = '';
  files.forEach(function(id) {
    try { shareFolderQuietly_(id, newEmail); } catch (e) { console.warn('Not shared with the new email: ' + e.message); }
    try { DriveApp.getFileById(id).removeViewer(oldEmail); } catch (e) { console.warn('Still shared with the old email: ' + e.message); }
  });
  if (m.group && m.group !== DIET_GROUP) {
    if (!first) extra += syncMemberDocShares_(oldEmail, m.group, null);
    extra += syncMemberDocShares_(newEmail, null, m.group);
  }
  if (m.group === 'DEOs') {
    extra += setDirectoryEditor_(newEmail, true);
    extra += setDirectoryEditor_(oldEmail, false);
  }
  if (m.role === 'Administrator') extra += applySheetLocks_();
  refreshAccessListQuietly_();
  shareWithHeadsNow_();
  return {
    email: newEmail,
    message: first ? (m.name || m.school) + ' can sign in now with ' + newEmail + '.' + extra : (m.name || oldEmail) + ' now uses ' + newEmail + '. ' + oldEmail + ' can no longer sign in.' + extra +
      (warnings.length ? ' WARNING: could not change: ' + warnings.join(', ') + '. Check it in Google Drive.' : '')
  };
}

/**
 * A person's own letters and documents under their new email: uploads, letters that wait for the signed
 * copy, saved letters, replies in the history of a letter, Google Forms. Holding the lock.
 * Returns the ids of the files that are shared with them by name in Drive: the answers to their forms,
 * and the documents for the "Concerned Coordinator" when that is them.
 */
function moveOwnWork_(oldEmail, newEmail) {
  const sheet = function(name) { return db_().getSheetByName(name); };
  const ms = Date.now();
  const docs = getAllDocuments_().filter(function(d) {
    return d.fileId && d.status === 'Published' && (!d.fromMs || ms >= d.fromMs) && (!d.untilMs || ms <= d.untilMs) && isConcernedCoordinator_(oldEmail, d);
  }).map(function(d) { return d.fileId; });
  replaceEmailInSheet_(sheet(APP.SHEET), ['Uploaded By', 'Coordinator Email'].map(function(h) { return DOC_HEADERS.indexOf(h) + 1; }), oldEmail, newEmail);
  replaceEmailInSheet_(sheet(TO_SIGN.SHEET), [TS['Writer'] + 1], oldEmail, newEmail);
  replaceEmailInSheet_(sheet(SAVED_LETTERS.SHEET), [SL['Writer'] + 1], oldEmail, newEmail);
  const forms = letterFormRows_().filter(function(r) { return r[LF['Answers ID']] && normaliseEmail_(r[LF['Writer']]) === oldEmail; })
    .map(function(r) { return String(r[LF['Answers ID']]); });
  replaceEmailInSheet_(sheet(LETTER_FORMS.SHEET), [LF['Writer'] + 1], oldEmail, newEmail);
  // A reply that waits for its signed copy is found by who made it (awaitedReply_, ToSign.gs).
  const lsh = sheet(LETTERS.SHEET), was = '"by":' + JSON.stringify(oldEmail), now = '"by":' + JSON.stringify(newEmail);
  if (lsh && lsh.getLastRow() > 1) {
    const range = lsh.getRange(2, LC['History'] + 1, lsh.getLastRow() - 1, 1);
    range.getValues().forEach(function(r, i) {
      if (String(r[0]).indexOf(was) !== -1) lsh.getRange(i + 2, LC['History'] + 1).setNumberFormat('@').setValue(String(r[0]).split(was).join(now));
    });
  }
  return forms.concat(docs);
}

/** Replaces an email in the given columns (1 = A) of a sheet, whole cells only. Never throws. */
function replaceEmailInSheet_(sh, cols, oldEmail, newEmail) {
  if (!sh || sh.getLastRow() < 2) return;
  cols.forEach(function(c) {
    if (c > sh.getMaxColumns()) return;
    const range = sh.getRange(2, c, sh.getLastRow() - 1, 1);
    const values = range.getValues();
    let changed = false;
    values.forEach(function(r) {
      if (normaliseEmail_(r[0]) === oldEmail) { r[0] = newEmail; changed = true; }
    });
    if (changed) range.setValues(values);
  });
}
