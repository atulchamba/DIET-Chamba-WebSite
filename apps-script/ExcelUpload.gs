/**
 * DIET Chamba WebSite - the Administrator adds many people from an Excel sheet (user, 29 Dec 2026)
 *
 * Admin > "Upload from Excel" gives a blank template for each kind of data and takes it back filled in:
 *   schools : a school and its head, one row for each school (group GSSS, GHS, GMS, CGPS, GPS or KGBV)
 *             and the school it reports to (clusters: user, 29 Dec 2026; People.gs, "Reports To")
 *   offices : the BPO and the BEEO of each block
 *   staff   : everyone else at DIET, in a school or in a block office, with their interventions
 * Everything is saved in the Staff sheet, the one place for a person's details (user, 20 Dec 2026).
 *
 * The page first sends the rows with save = false: nothing is changed, and the answer says what is new,
 * what changes and which rows have a mistake. With save = true the good rows are saved and the others left out.
 * A person is found by email: someone already in the list is changed, never added twice. An empty
 * "Interventions", "Reports To", "PM SHRI", "CBSE" or "Also BPO" cell leaves what is there.
 *
 * People can sign in as soon as they are saved. Google Drive's own sharing is slow, one person at a
 * time, so the Staff sheet's column O "Drive Access" says "Waiting" and shareNewPeople_ does it in the
 * background (visibilityTick_, every 15 minutes), without Google's "shared with you" emails.
 */

const EXCEL_UPLOAD = {
  MARKS: { 'PM SHRI': 'pmshri', CBSE: 'cbse' },   // the template's column for each of SCHOOL_MARKS
  // The head of each type of school (user, 29 Dec 2026): written when the designation is left empty.
  HEADS: { GSSS: 'Principal', GHS: 'Headmaster', GMS: 'Incharge', CGPS: 'Centre Head Teacher', GPS: 'Head Teacher', KGBV: 'Warden' },
  // The type of school that each type may report to; a GSSS is the cluster school. A KGBV is attached to any school.
  ABOVE: { GSSS: [], GHS: ['GSSS'], GMS: ['GSSS'], CGPS: ['GSSS'], GPS: ['CGPS', 'GSSS'], KGBV: ['GSSS', 'GHS', 'GMS', 'CGPS', 'GPS'] },
  MAX: 2500,          // rows in one sheet: Chamba has about 1,700 schools
  SHOW: 200,          // mistakes and notes shown on the page
  WAITING: 'Waiting',
  TRIES: 3,
  COORDINATOR_MS: 3 * 60 * 1000
};

/** An Administrator's filled-in template. Returns { message, added, changed, same, errors: [{ row, message }], notes: [text] }. */
function uploadPeopleSheet(kind, rows, save) {
  const actor = requireRole_(['Administrator']).email;
  if (['schools', 'offices', 'staff'].indexOf(kind) === -1) throw new Error('Unknown sheet.');
  if (!Array.isArray(rows) || !rows.length) throw new Error('The sheet has no rows.');
  if (rows.length > EXCEL_UPLOAD.MAX) throw new Error('At most ' + EXCEL_UPLOAD.MAX + ' rows at a time. Please split the sheet.');
  if (!save) return excelAnswer_(planExcel_(kind, rows), false);

  const plan = withScriptLock_(function() {
    const sh = peopleSheet_();
    const p = planExcel_(kind, rows);   // checked again under the lock
    writeExcelPeople_(sh, p.people);
    if (p.people.length) audit_(actor, 'EXCEL_UPLOAD', '', kind + ': ' + p.people.filter(function(x) { return !x.old; }).length + ' added, ' +
      p.people.filter(function(x) { return x.old && x.changed; }).length + ' changed, ' + p.errors.length + ' with a mistake');
    return p;
  });
  if (plan.people.length) {
    saveExcelCoordinators_(plan);
    officeForget_();
    refreshAccessListQuietly_();
    shareWithHeadsNow_();
  }
  return excelAnswer_(plan, true);
}

function excelAnswer_(plan, saved) {
  const added = plan.people.filter(function(x) { return !x.old; }).length;
  const changed = plan.people.filter(function(x) { return x.old && x.changed; }).length;
  const parts = [];
  if (added) parts.push(added + (saved ? ' added' : ' new'));
  if (changed) parts.push(changed + (saved ? ' changed' : ' to change'));
  if (plan.people.length - added - changed) parts.push((plan.people.length - added - changed) + ' already the same');
  if (plan.errors.length) parts.push(plan.errors.length + (saved ? ' left out' : ' with a mistake'));
  return {
    added: added, changed: changed, same: plan.people.length - added - changed,
    wrong: plan.errors.length,
    errors: plan.errors.slice(0, EXCEL_UPLOAD.SHOW),
    notes: plan.notes.slice(0, EXCEL_UPLOAD.SHOW),
    message: parts.join(', ') + '.' + (saved && added ? ' They can sign in now with these emails.' : '')
  };
}

/* ---------------- checking the rows (changes nothing) ---------------- */

/** { people: [person to write], coordinators: [{ name, person }], errors, notes }. */
function planExcel_(kind, rows) {
  const plan = { people: [], coordinators: [], errors: [], notes: [] };
  const all = getPeople_();
  const ctx = { map: memberMap_(), people: {}, headAt: {}, holder: {}, schools: {}, seen: {}, heads: {},
    interventions: getInterventions_(), ownInterventions: schoolInterventions_() };
  all.forEach(function(p) {
    ctx.people[p.email] = p;
    const office = officeKeyOf_(p);
    if (office && office !== OFFICE.DIET) {
      const pinned = String((ctx.map[p.email] || {}).headOf || '') === office;
      if (pinned || (p.designation ? isHeadDesignation_(p.group, p.designation) : p.source === DIRECTORY_SOURCE)) {
        if (!ctx.headAt[office] || pinned) ctx.headAt[office] = p.email;
      }
      if (/^SCHOOL:/.test(office) && !ctx.schools[office]) ctx.schools[office] = { group: p.group, block: p.block, school: p.school };
    }
    if (secondCharge_(p)) ctx.holder[p.charge] = p.email;
  });
  // A school may report to one that is further down in the same sheet.
  if (kind === 'schools') rows.forEach(function(r) {   // nothing reports to a KGBV
    const udise = r && String(r.type || '').trim().toUpperCase() !== 'KGBV' && udiseKey_(String(r.udise || '').replace(/\.0+$/, ''));
    if (udise) ctx.schools['SCHOOL:' + udise] = { group: String(r.type || '').trim().toUpperCase(), block: String(r.block || '').trim(), school: clean_(r.school, 200) };
  });
  const check = { schools: excelSchool_, offices: excelOffice_, staff: excelStaff_ }[kind];
  rows.forEach(function(r, i) {
    r = r && typeof r === 'object' ? r : {};
    const rowNo = Number(r.sheetRow) || i + 2;
    try {
      const person = check(r, ctx, plan, rowNo);
      const twice = ctx.seen[person.email];
      if (twice) throw new Error(person.email + ' is also in row ' + twice + '. Each person needs their own email.');
      ctx.seen[person.email] = rowNo;
      if (person.headOf) ctx.heads[person.headOf] = rowNo;
      if (person.charge) ctx.heads[person.charge] = rowNo;
      // They leave the school or office that they headed, so its new head may follow in this sheet.
      const from = ctx.people[person.email] ? officeKeyOf_(ctx.people[person.email]) : '';
      if (person.headOf && from !== person.headOf && ctx.headAt[from] === person.email) delete ctx.headAt[from];
      person.old = ctx.map[person.email] || null;
      person.changed = !person.old || excelDiffers_(person);
      plan.people.push(person);
      (person.coordinates || []).forEach(function(name) { excelCoordinator_(name, person, ctx, plan, rowNo); });
    } catch (e) {
      plan.errors.push({ row: rowNo, message: String(e && e.message ? e.message : e) });
    }
  });
  const alone = plan.people.filter(function(p) { return p.reports && !p.parent && !(p.old && p.old.parent && udiseKey_(p.old.udise) === p.udise); }).length;
  const marked = SCHOOL_MARKS.map(function(k) { return [k, plan.people.filter(function(p) { return p.marks && p.marks.indexOf(k) !== -1; }).length]; }).filter(function(x) { return x[1]; });
  const kgbv = plan.people.filter(function(p) { return p.reports && p.group === 'KGBV'; }).length;
  if (kgbv) marked.push(['KGBV', kgbv]);
  if (marked.length) plan.notes.push('In this sheet: ' + marked.map(function(x) { return x[1] + ' ' + x[0]; }).join(', ') + '.');
  if (alone) plan.notes.push(alone + (alone === 1 ? ' school has' : ' schools have') + ' no "Reports To (UDISE)" code, so the website cannot put ' + (alone === 1 ? 'it' : 'them') + ' in a cluster yet.');
  return plan;
}

/** What every template has: name, designation, WhatsApp number and email. */
function excelPerson_(r) {
  const name = clean_(r.name, 120);
  if (!name) throw new Error('The name is missing.');
  const email = normaliseEmail_(r.email);
  if (!email) throw new Error('The email is missing. People sign in with it.');
  if (!isValidEmail_(email)) throw new Error('"' + clean_(r.email, 80) + '" is not a valid email.');
  const d = cleanPersonDetails_({ designation: r.designation, mobile: String(r.mobile == null ? '' : r.mobile).replace(/\.0+$/, '') }, true);
  return { email: email, name: name, designation: d.designation, mobile: d.mobile, school: '', udise: '', block: '', group: '' };
}

function excelUdise_(v) {
  const text = String(v == null ? '' : v).replace(/\s/g, '').replace(/\.0+$/, '');
  if (!text) throw new Error('The UDISE code is missing.');
  const udise = /^\d+$/.test(text) ? udiseKey_(text) : '';
  if (!udise) throw new Error('"' + clean_(text, 40) + '" is not an 11-digit UDISE code.');
  return udise;
}

/** The person may join this group: not someone with a role, or in another group. */
function excelMayJoin_(p, ctx) {
  const m = ctx.map[p.email];
  if (!m) return;
  const who = (m.name || p.email) + ' (' + p.email + ')';
  if (m.role) throw new Error(who + ' already has the role ' + m.role + '. Change it in Staff first.');
  if (m.group && m.group !== p.group) throw new Error(who + ' is already in the group ' + m.group + '. Change the group in Staff first.');
}

/** One head for each office: not a second one beside the head who is in the list or in this sheet. */
function excelOneHead_(p, office, ctx) {
  if (ctx.heads[office]) throw new Error((/^SCHOOL:/.test(office) ? 'This UDISE code' : 'The ' + officeName_(office)) + ' is also in row ' + ctx.heads[office] + '.');
  const now = ctx.headAt[office] || ctx.holder[office];
  if (now && now !== p.email) {
    const n = ctx.people[now] || {};
    throw new Error('The list already has ' + (n.name || now) + ' (' + now + ') as the head of ' + officeName_(office) +
      '. If the head has changed, remove or change the old one in Staff first.');
  }
}

function excelSchool_(r, ctx) {
  const type = String(r.type || '').trim().toUpperCase();
  const group = DIRECTORY_SCHOOL_GROUPS.find(function(g) { return g === type; });
  if (!group) throw new Error('School Type must be ' + DIRECTORY_SCHOOL_GROUPS.join(', ') + '.');
  // An empty designation: the one that the head of this school already has, else the usual one.
  const there = ctx.map[normaliseEmail_(r.email)];
  const p = excelPerson_(Object.assign({}, r, { designation: String(r.designation || '').trim() ||
    (there && there.group === group && isHeadDesignation_(group, there.designation) ? there.designation : EXCEL_UPLOAD.HEADS[group]) }));
  p.group = group;
  p.school = clean_(r.school, 200);
  if (!p.school) throw new Error('The school name is missing.');
  p.block = normaliseBlock_(r.block, false);
  if (group === 'KGBV') {
    p.parent = String(r.parent || '').trim() ? excelParent_(p, r.parent, ctx) : there && there.group === group ? there.parent : '';
    if (!p.parent) throw new Error('Write the UDISE code of the school that the KGBV is attached to in "Reports To (UDISE)".');
    p.udise = String(r.udise || '').trim() ? excelUdise_(r.udise) : kgbvCode_(p.parent);
    if (p.udise === p.parent) throw new Error('The UDISE code is that of the school the KGBV is attached to. Leave "UDISE Code" empty, unless the KGBV has its own.');
  } else p.udise = excelUdise_(r.udise);
  if (!isHeadDesignation_(group, p.designation)) {
    throw new Error('"' + p.designation + '" is not the designation of a school head. Write ' + EXCEL_UPLOAD.HEADS[group] + ' or Officiating ' + EXCEL_UPLOAD.HEADS[group] + ', or leave it empty.');
  }
  excelMayJoin_(p, ctx);
  p.reports = group !== 'GSSS';
  if (group !== 'KGBV' && String(r.parent || '').trim()) p.parent = excelParent_(p, r.parent, ctx);
  // Yes adds a mark, No takes it away, empty (or a template without the column) leaves it.
  const has = there && udiseKey_(there.udise) === p.udise ? there.marks : [];
  p.marks = SCHOOL_MARKS.filter(function(mark) {
    const said = excelYes_(r[EXCEL_UPLOAD.MARKS[mark]], mark);
    return said === null ? has.indexOf(mark) !== -1 : said;
  });
  p.headOf = 'SCHOOL:' + p.udise;
  excelOneHead_(p, p.headOf, ctx);
  const also = excelYes_(r.bpo, 'Also BPO');
  if (also) {
    excelOneHead_(p, 'BPO:' + p.block, ctx);
    p.charge = 'BPO:' + p.block;
  } else if (also === false) p.charge = '';
  return p;
}

/** The code of a KGBV without a UDISE code of its own: real codes here begin with 02, so it is no school's. */
function kgbvCode_(parent) { return '9' + parent.slice(1); }

/** A Yes/No cell: true, false, or null when empty. */
function excelYes_(value, heading) {
  const v = String(value || '').trim().toLowerCase();
  if (v && !/^(yes|y|no|n)$/.test(v)) throw new Error('"' + heading + '" must be Yes or No, or empty.');
  return v ? v.charAt(0) === 'y' : null;
}

/** The UDISE code of the school directly above, checked. */
function excelParent_(p, code, ctx) {
  const above = EXCEL_UPLOAD.ABOVE[p.group];
  if (!above.length) throw new Error('A GSSS is the cluster school itself. Leave "Reports To (UDISE)" empty.');
  const text = String(code).replace(/\s/g, '').replace(/\.0+$/, '');
  const udise = /^\d+$/.test(text) ? udiseKey_(text) : '';
  if (!udise) throw new Error('"Reports To (UDISE)": "' + clean_(text, 40) + '" is not an 11-digit UDISE code.');
  const s = ctx.schools['SCHOOL:' + udise];
  if (!s) throw new Error('"Reports To (UDISE)": no school with the code ' + udise + ' is in this sheet or in the list.');
  if (above.indexOf(s.group) === -1) throw new Error('A ' + p.group + ' reports to a ' + above.join(' or ') + ', but ' + udise + ' (' + (s.school || 'no name') + ') is a ' + s.group + '.');
  if (blockName_(s.block) !== p.block) throw new Error('"Reports To (UDISE)": ' + (s.school || udise) + ' is in ' + s.block + ' block, not in ' + p.block + '.');
  return udise;
}

function excelOffice_(r, ctx) {
  const word = String(r.office || '').trim().toUpperCase().replace(/S$/, '');
  if (word !== 'BPO' && word !== 'BEEO') throw new Error('Office must be BPO or BEEO.');
  const p = excelPerson_(r);
  p.block = normaliseBlock_(r.block, false);
  p.group = word + 's';
  if (!isHeadDesignation_(p.group, p.designation)) throw new Error('"' + p.designation + '" is not the designation of a ' + word + '. Write ' + word + ' or Officiating ' + word + '.');
  const office = word + ':' + p.block;
  const now = ctx.people[p.email];
  // The Principal of the school at the block headquarters: one person, one row, two charges (Charges.gs).
  if (word === 'BPO' && now && DIRECTORY_SCHOOL_GROUPS.indexOf(now.group) !== -1) {
    if (ctx.headAt['SCHOOL:' + udiseKey_(now.udise)] !== p.email || blockName_(now.block) !== p.block) {
      throw new Error((now.name || p.email) + ' is in the list for ' + (now.school || now.group) + ', but not as the head of a school in ' + p.block + ' block.');
    }
    excelOneHead_(p, office, ctx);
    return { email: p.email, name: p.name, mobile: p.mobile, designation: now.designation, group: now.group, block: now.block, school: now.school, udise: udiseKey_(now.udise), charge: office };
  }
  excelMayJoin_(p, ctx);
  excelOneHead_(p, office, ctx);
  p.headOf = office;
  return p;
}

function excelStaff_(r, ctx) {
  const word = String(r.office || '').trim().toLowerCase();
  const p = excelPerson_(r);
  const now = ctx.map[p.email];
  let known = ctx.ownInterventions;
  if (/^diet/.test(word)) {
    p.group = DIET_GROUP;
    known = ctx.interventions.map(function(x) { return x.name; });
    if (now && now.role) p.group = now.group;   // someone with a role keeps it; only the details change
    else excelMayJoin_(p, ctx);
  } else if (/^school/.test(word)) {
    p.udise = excelUdise_(r.udise);
    const s = ctx.schools['SCHOOL:' + p.udise];
    if (!s) throw new Error('No school with the UDISE code ' + p.udise + ' is in the list. Upload the schools first.');
    p.group = s.group; p.block = s.block; p.school = s.school;
  } else if (/^(bpo|beeo)/.test(word)) {
    p.group = /^bpo/.test(word) ? 'BPOs' : 'BEEOs';
    p.block = normaliseBlock_(r.block, false);
  } else throw new Error('Office must be DIET, School, BPO office or BEEO office.');
  if (p.group !== DIET_GROUP && !(now && now.role && /^diet/.test(word))) {
    excelMayJoin_(p, ctx);
    if (isHeadDesignation_(p.group, p.designation)) {
      throw new Error('"' + p.designation + '" is the head of the office. Put heads in the template for ' + (p.udise ? 'schools' : 'BPOs and BEEOs') + '.');
    }
  }
  const names = String(r.interventions || '').split(/[;|\n]/).map(function(x) { return x.trim(); }).filter(Boolean)
    .map(function(x) { return excelIntervention_(x, known); });
  if (names.length) p[/^diet/.test(word) ? 'coordinates' : 'interventions'] = names.filter(function(n, i) { return names.indexOf(n) === i; });
  return p;
}

/** "FLN" is enough when only one intervention has it in its name. */
function excelIntervention_(text, known) {
  const t = text.toLowerCase();
  const exact = known.find(function(n) { return n.toLowerCase() === t; });
  if (exact) return exact;
  const part = known.filter(function(n) { return n.toLowerCase().indexOf(t) !== -1; });
  if (part.length === 1) return part[0];
  throw new Error(part.length ? '"' + clean_(text, 80) + '" fits ' + part.length + ' interventions. Write the full name from the Lists sheet.'
    : 'There is no intervention called "' + clean_(text, 80) + '". Copy the name from the Lists sheet.');
}

/** A DIET coordinator: the intervention gets this one only when it has none, never in place of another. */
function excelCoordinator_(name, person, ctx, plan, rowNo) {
  const iv = ctx.interventions.find(function(x) { return x.name === name; });
  const taken = plan.coordinators.find(function(x) { return x.name === name; });
  const now = taken ? taken.person.name : String(iv.coordinator || '').trim();
  if (now && !taken && (normaliseEmail_(iv.email) === person.email || (!iv.email && sameName_(now, person.name)))) return;
  if (now) plan.notes.push('Row ' + rowNo + ': "' + name + '" stays with ' + now + '. To give it to ' + person.name + ', change it in Interventions.');
  else plan.coordinators.push({ name: name, person: person });
}

/** True when the person's row in the Staff sheet would change. */
function excelDiffers_(p) {
  const m = p.old;
  return excelRetry_(m) || ['name', 'designation', 'mobile', 'school', 'block', 'group'].some(function(k) { return !excelKeeps_(p, k) && String(m[k] || '') !== p[k]; }) ||
    (!excelKeeps_(p, 'udise') && udiseKey_(m.udise) !== p.udise) ||
    (p.charge !== undefined && m.charge !== p.charge) || (p.parent !== undefined && m.parent !== p.parent) ||
    (p.marks !== undefined && m.marks.join('|') !== p.marks.join('|')) ||
    (p.interventions !== undefined && m.interventions.join('|') !== p.interventions.join('|'));
}

/** Google Drive refused this person before: uploading them again tries once more. */
function excelRetry_(m) { return /^Not shared/.test(m.drive || ''); }

/** A school, UDISE code or block that this template does not ask for stays as it is in the person's row. */
function excelKeeps_(p, key) {
  return (key === 'school' || key === 'udise' || key === 'block') && !p[key];
}

/* ---------------- saving ---------------- */

/** Writes the people into the Staff sheet, all in one go. The caller holds the lock. */
function writeExcelPeople_(sh, people) {
  const n = PEOPLE_HEADERS.length;
  const cells = function(row, p) {   // row: the person's present cells, or an empty row
    const put = function(key, value) { row[PC[key] - 1] = value; };
    const other = p.old && ((p.udise && udiseKey_(p.old.udise) !== p.udise) || (!p.udise && p.block && blockName_(p.old.block) !== p.block));
    if (other) { put('interventions', ''); put('parent', ''); put('marks', ''); }   // those were of the office they were in before
    ['name', 'designation', 'mobile', 'school', 'udise', 'block', 'group'].forEach(function(k) { if (!excelKeeps_(p, k)) put(k, p[k]); });
    if (p.interventions !== undefined) put('interventions', p.interventions.join(SCHOOL_STAFF.SEP));
    if (p.charge !== undefined) put('charge', p.charge);
    if (p.parent !== undefined) put('parent', p.parent);
    if (p.marks !== undefined) put('marks', p.marks.join(SCHOOL_STAFF.SEP));
    if (!p.old || (!p.old.group && !p.old.role) || excelRetry_(p.old)) put('drive', EXCEL_UPLOAD.WAITING);
    return row;
  };

  const changed = people.filter(function(p) { return p.old && p.changed; });
  if (changed.length) {
    const first = Math.min.apply(null, changed.map(function(p) { return p.old.row; }));
    const last = Math.max.apply(null, changed.map(function(p) { return p.old.row; }));
    // From column D on: the email, role and date of a row never change here.
    const range = sh.getRange(first, PC.name, last - first + 1, n - PC.name + 1);
    const values = range.getValues();
    changed.forEach(function(p) {
      const at = p.old.row - first;
      values[at] = cells(['', '', ''].concat(values[at]), p).slice(PC.name - 1);
    });
    range.setNumberFormat('@');
    range.setValues(values);
  }

  const fresh = people.filter(function(p) { return !p.old; });
  if (fresh.length) {
    const start = sh.getLastRow() + 1;
    const need = start + fresh.length - 1 - sh.getMaxRows();
    if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 50);
    const now = new Date();
    const values = fresh.map(function(p) {
      const row = PEOPLE_HEADERS.map(function() { return ''; });
      row[PC.email - 1] = p.email;
      row[PC.added - 1] = now;
      return cells(row, p);
    });
    const range = sh.getRange(start, 1, values.length, n);
    range.setNumberFormats(values.map(function(r) { return r.map(function(x) { return x instanceof Date ? DATETIME_FORMAT : '@'; }); }));
    range.setValues(values);
  }

  PEOPLE_CONTACTS_MEMO_ = null;
  PEOPLE_INDEX_MEMO_ = null;
  officeForget_();
  // Interventions find their coordinator by mobile.
  changed.forEach(function(p) {
    if (mobileKey_(p.old.mobile) && mobileKey_(p.old.mobile) !== mobileKey_(p.mobile)) followMobileChange_(p.old.mobile, p.mobile, p.email);
  });
}

/** DIET staff become coordinators of the interventions that had none. Takes the lock itself, one at a time. */
function saveExcelCoordinators_(plan) {
  const started = Date.now();
  plan.coordinators.forEach(function(c) {
    try {
      if (Date.now() - started > EXCEL_UPLOAD.COORDINATOR_MS) throw new Error('there was no time left. Upload the same sheet again.');
      saveIntervention(c.name, c.person.name, c.person.designation, c.person.mobile, c.person.email, '');
    } catch (e) {
      plan.notes.push('"' + c.name + '" was not given to ' + c.person.name + ': ' + e.message);
    }
  });
}

/* ---------------- Google Drive, in the background ---------------- */

/**
 * Gives the people of an uploaded sheet their access in Google Drive, until budgetMs is used up; the
 * rest follow on the next run. After three failures the reason stays in the "Drive Access" column
 * (an email without a Google account, or Google's limit of people on one file). The website itself
 * does not need it: documents open there for them all the same.
 */
function shareNewPeople_(budgetMs) {
  if (!staffMerged_()) return;
  const started = Date.now();
  const isWaiting = function(m) { return String(m.drive || '').indexOf(EXCEL_UPLOAD.WAITING) === 0; };
  const done = {};
  // Only reads the sheets: the answers are written below, under the lock.
  withSnapshot_(function() {
    const map = memberMap_();
    Object.keys(map).filter(function(e) { return isWaiting(map[e]); }).some(function(email) {
      if (Date.now() - started > budgetMs) return true;
      const m = map[email];
      done[email] = '';
      if (m.role || !m.group) return false;
      try {
        shareFolderQuietly_(m.group === DIET_GROUP ? prop_('RESTRICTED_FOLDER_ID') : groupIndexFile_(m.group).getId(), email);
        if (m.group !== DIET_GROUP) syncMemberDocShares_(email, null, m.group, true);
      } catch (e) {
        const tries = (Number((m.drive.match(/\d+/) || [0])[0]) || 0) + 1;
        done[email] = tries < EXCEL_UPLOAD.TRIES ? EXCEL_UPLOAD.WAITING + ' (' + tries + ')' : 'Not shared: ' + String(e.message).slice(0, 150);
      }
      return false;
    });
  });
  if (!Object.keys(done).length) return;
  withScriptLock_(function() {
    const sh = peopleSheet_();
    const map = memberMap_();   // rows may have moved
    Object.keys(done).forEach(function(email) {
      if (map[email] && isWaiting(map[email])) sh.getRange(map[email].row, PC.drive).setNumberFormat('@').setValue(done[email]);
    });
  });
}
