/**
 * DIET Chamba WebSite - the Administrator adds many people from an Excel sheet (user, 29 Dec 2026)
 *
 * Admin > "Upload from Excel" gives a blank template for each kind of data and takes it back filled in:
 *   schools : a school and its head, one row for each school (group GSSS, GHS, GMS, CGPS or GPS)
 *             and the school it reports to (clusters: user, 29 Dec 2026; People.gs, "Reports To"); with a KGBV
 *             hostel attached, the hostel's name and its Warden, who becomes a person of the group KGBV Wardens
 *   udise   : the schools as the UDISE+ report has them (UdiseSheet.gs), without emails to sign in with
 *   teachers: the teachers of the UDISE+ report, who wait in a tab until they have an email (UdiseTeachers.gs)
 *   offices : the BPO and the BEEO of each block
 *   staff   : everyone else at DIET, in a school or in a block office, with their interventions
 * Everything is saved in the Staff sheet, the one place for a person's details (user, 20 Dec 2026).
 *
 * The page first sends the rows with save = false: nothing is changed, and the answer says what is new,
 * what changes and which rows have a mistake. With save = true the good rows are saved and the others left out.
 * A person is found by email: someone already in the list is changed, never added twice. An empty
 * "Interventions", "Reports To", "PM SHRI", "CBSE", "KGBV ..." or "Also BPO" cell leaves what is there.
 *
 * A school may come without the email of its head (user, 29 Dec 2026): People.gs, noEmail_. When its head is in the list
 * already, a row without an email changes only the school, never the person.
 *
 * People can sign in as soon as they are saved. Google Drive's own sharing is slow, one person at a
 * time, so the Staff sheet's column O "Drive Access" says "Waiting" and shareNewPeople_ does it in the
 * background (visibilityTick_, every 15 minutes), without Google's "shared with you" emails.
 */

const EXCEL_UPLOAD = {
  MARKS: { 'PM SHRI': 'pmshri', CBSE: 'cbse', KGBV: 'kgbv' },   // the template's column for each of SCHOOL_MARKS
  // The head of each type of school (user, 29 Dec 2026): written when the designation is left empty.
  HEADS: { GSSS: 'Principal', GHS: 'Headmaster', GMS: 'Incharge', CGPS: 'Centre Head Teacher', GPS: 'Head Teacher' },
  // The type of school that each type may report to; a GSSS is the cluster school.
  ABOVE: { GSSS: [], GHS: ['GSSS'], GMS: ['GSSS'], CGPS: ['GSSS'], GPS: ['GSSS'] },   // a GPS not to a CGPS: user, 29 Dec 2026
  MAX: 2500,          // rows in one sheet: Chamba has about 1,700 schools
  LIST: 400,          // new and changed rows that the page lists before saving
  SHOW: 200,          // mistakes and notes shown on the page
  WAITING: 'Waiting',
  TRIES: 3,
  COORDINATOR_MS: 3 * 60 * 1000
};

/** An Administrator's filled-in template. Returns { message, added, changed, same, errors: [{ row, message }], notes: [text] }. */
function uploadPeopleSheet(kind, rows, save) { return uploadPeopleSheetAs_(requireRole_(['Administrator']).email, kind, rows, save, ''); }

/** The same for actor, whose right to upload the caller has checked. block: only rows of this block are taken (a DEO's; SetupPages.gs). */
function uploadPeopleSheetAs_(actor, kind, rows, save, block) {
  if (['schools', 'udise', 'teachers', 'offices', 'staff'].indexOf(kind) === -1) throw new Error('Unknown sheet.');
  if (!Array.isArray(rows) || !rows.length) throw new Error('The sheet has no rows.');
  const most = kind === 'udise' ? UDISE_SHEET.MAX : kind === 'teachers' ? UDISE_TEACHERS.MAX : EXCEL_UPLOAD.MAX;
  if (rows.length > most) throw new Error('At most ' + most + ' rows at a time. Please split the sheet.');
  if (kind === 'teachers') return uploadTeachers_(actor, rows, !!save);   // UdiseTeachers.gs
  const make = kind === 'udise' ? planUdise_ : function(r) { return planExcel_(kind, r, false, block); };
  if (!save) return excelAnswer_(make(rows), false);

  const plan = withScriptLock_(function() {
    const sh = peopleSheet_();
    const p = make(rows);   // checked again under the lock
    writeExcelPeople_(sh, p.people);
    if (p.people.length) audit_(actor, 'EXCEL_UPLOAD', '', kind + ': ' + p.people.filter(function(x) { return !x.old; }).length + ' added, ' +
      p.people.filter(function(x) { return x.old && x.changed; }).length + ' changed, ' + p.errors.length + ' with a mistake');
    return p;
  });
  if (plan.people.length) {
    dropTeachers_(plan.people.filter(function(p) { return p.udise && p.group !== WARDENS && (!p.old || p.joins); }));   // no longer waiting (UdiseTeachers.gs)
    saveExcelCoordinators_(plan);
    officeForget_();
    refreshAccessListQuietly_();
    shareWithHeadsNow_();
    if (kind === 'udise') try { withScriptLock_(writeAllSchools_, 5000, null); } catch (e) { console.warn('All schools: ' + e.message); }   // the timer does it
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
  // Who gets an email to sign in with now.
  const signs = plan.people.filter(function(x) { return (!x.old || x.joins) && !noEmail_(x.email); }).length;
  return {
    list: saved ? undefined : excelList_(plan),
    schools: saved ? undefined : plan.schools,   // the list to look at before saving (UdiseSheet.gs)
    added: added, changed: changed, same: plan.people.length - added - changed,
    wrong: plan.errors.length,
    wrongRows: plan.errors.map(function(x) { return x.row; }),
    errors: plan.errors.slice(0, EXCEL_UPLOAD.SHOW),
    notes: plan.notes.slice(0, EXCEL_UPLOAD.SHOW),
    message: parts.join(', ') + '.' + (!saved || !signs ? '' : signs === added ? ' They can sign in now with these emails.' : ' ' + signs + ' can sign in now with ' + (signs === 1 ? 'this email.' : 'these emails.'))
  };
}

/* ---------------- checking the rows (changes nothing) ---------------- */

/** { people: [person to write], coordinators: [{ name, person }], errors, notes }. */
function planExcel_(kind, rows, udise, block) {
  const plan = { people: [], coordinators: [], errors: [], notes: [] };
  const all = getPeople_();
  const ctx = { map: memberMap_(), people: {}, headAt: {}, holder: {}, schools: {}, seen: {}, heads: {}, noEmail: {},
    interventions: getInterventions_(), ownInterventions: schoolInterventions_() };
  all.forEach(function(p) {
    ctx.people[p.email] = p;
    const office = officeKeyOf_(p);
    if (noEmail_(p.email)) ctx.noEmail[office] = p.email;
    if (office && office !== OFFICE.DIET) {
      const pinned = String((ctx.map[p.email] || {}).headOf || '') === office;
      if (!noEmail_(p.email) && (pinned || (p.designation ? isHeadDesignation_(p.group, p.designation) : p.source === DIRECTORY_SOURCE))) {
        if (!ctx.headAt[office] || pinned) ctx.headAt[office] = p.email;
      }
      if (/^SCHOOL:/.test(office) && !isHostel_(office) && !ctx.schools[office]) ctx.schools[office] = { group: p.group, block: p.block, school: p.school };
    }
    if (secondCharge_(p)) ctx.holder[p.charge] = p.email;
  });
  // A school may report to one that is further down in the same sheet.
  if (kind === 'schools') rows.forEach(function(r) {
    const udise = r && udiseKey_(String(r.udise || '').replace(/\.0+$/, ''));
    if (udise) ctx.schools['SCHOOL:' + udise] = { group: String(r.type || '').trim().toUpperCase(), block: String(r.block || '').trim(), school: clean_(r.school, 200) };
  });
  const check = { schools: excelSchool_, offices: excelOffice_, staff: excelStaff_ }[kind];
  const add = function(person, rowNo) {
    const twice = ctx.seen[person.email];
    if (twice) throw new Error(person.email + ' is also in row ' + twice + '. Each person needs their own email.');
    ctx.seen[person.email] = rowNo;
    if (person.headOf) ctx.heads[person.headOf] = rowNo;
    if (person.charge) ctx.heads[person.charge] = rowNo;
    // They leave the school or office that they headed, so its new head may follow in this sheet.
    const from = ctx.people[person.email] ? officeKeyOf_(ctx.people[person.email]) : '';
    if (person.headOf && from !== person.headOf && ctx.headAt[from] === person.email) delete ctx.headAt[from];
    // The school was in the list without an email: that row becomes this person's, or goes when they have one already.
    const kept = person.kept && person.kept !== person.email ? ctx.map[person.kept] : null;
    person.rowNo = rowNo;
    person.old = ctx.map[person.email] || kept;
    person.joins = !!kept;
    person.drop = kept && person.old !== kept ? kept.row : 0;
    person.changed = !person.old || person.joins || excelDiffers_(person);
    plan.people.push(person);
    (person.coordinates || []).forEach(function(name) { excelCoordinator_(name, person, ctx, plan, rowNo); });
  };
  rows.forEach(function(r, i) {
    r = r && typeof r === 'object' ? r : {};
    const rowNo = Number(r.sheetRow) || i + 2;
    const attempt = function(before, work) {
      try { work(); return true; } catch (e) { plan.errors.push({ row: rowNo, message: before + String(e && e.message ? e.message : e) }); return false; }
    };
    let person = null;
    if (!attempt('', function() { person = check(r, ctx, plan, rowNo); if (block) excelOwnBlock_(person, block, ctx); add(person, rowNo); })) return;
    if (person.warden) attempt('The school is kept, but not the Warden of its KGBV: ', function() { add(excelWarden_(person, ctx), rowNo); });
  });
  const alone = plan.people.filter(function(p) { return p.reports && !p.parent && !(p.old && p.old.parent && udiseKey_(p.old.udise) === p.udise); }).length;
  const marked = SCHOOL_MARKS.map(function(k) { return [k, plan.people.filter(function(p) { return p.marks && p.marks.indexOf(k) !== -1; }).length]; }).filter(function(x) { return x[1]; });
  if (marked.length) plan.notes.push('In this sheet: ' + marked.map(function(x) { return x[1] + ' ' + (x[0] === 'KGBV' ? 'with a KGBV hostel' : x[0]); }).join(', ') + '.');
  const has = function(p) { return !!ctx.headAt[hostelKey_(p.udise)] || !!ctx.heads[hostelKey_(p.udise)]; };
  const hostels = plan.people.filter(function(p) { return p.marks && p.marks.indexOf('KGBV') !== -1; });
  const none = hostels.filter(function(p) { return !has(p); }).map(function(p) { return p.school; });
  if (none.length) plan.notes.push('The KGBV of ' + none.join(', ') + ' has no Warden in the list yet. You can add the Warden later.');
  plan.people.forEach(function(p) {
    if (p.marks && p.marks.indexOf('KGBV') === -1 && has(p)) plan.notes.push(p.school + ' has no KGBV hostel now, but its Warden is still in Staff. Remove the Warden there.');
  });
  if (alone && !udise) plan.notes.push(alone + (alone === 1 ? ' school has' : ' schools have') + ' no "Reports To (UDISE)" code, so the website cannot put ' + (alone === 1 ? 'it' : 'them') + ' in a cluster yet.');
  const quiet = plan.people.filter(function(p) { return noEmail_(p.email); }).length;
  if (quiet) plan.notes.push(quiet + (quiet === 1 ? ' school has no email of its head yet, so its head' : ' schools have no email of their head yet, so these heads') +
    ' cannot sign in. Add it later in Staff, or upload the school again with the email.');
  return plan;
}

/** A DEO's sheet: only schools and people of the block, and nobody who is in another one or has a role. */
function excelOwnBlock_(p, block, ctx) {
  const now = ctx.map[p.email];
  if (p.block !== block) throw new Error((p.school || p.name) + ' is ' + (p.block ? 'in ' + p.block + ' block' : 'not in your block') + '. You enter data for ' + block + ' block only.');
  if (now && (now.role || (now.block && blockName_(now.block) !== block))) throw new Error((now.name || p.email) + (now.role ? ' has a role on the website' : ' is in ' + now.block + ' block') + '. Only an Administrator can change this person.');
}

/** What the page lists before saving: [row, name, 'new' or 'changed', [[what, now, new]]]. */
function excelList_(plan) {
  const said = { name: 'Name', designation: 'Designation', mobile: 'WhatsApp number', school: 'School', block: 'Block', group: 'Office', udise: 'UDISE code', parent: 'Cluster school', marks: 'Special marks', hostel: 'KGBV name', contact: 'Email of the school',
    interventions: 'Interventions', charge: 'Second charge' };
  const schools = newSheets_() ? schoolsByCode_(store_(false).T) : {};
  const text = function(k, v) { v = Array.isArray(v) ? v.join(', ') : String(v == null ? '' : v); return k === 'parent' && schools[v] ? schools[v].name : k === 'charge' && v ? officeName_(v) : v; };
  return plan.people.filter(function(p) { return p.changed; }).slice(0, EXCEL_UPLOAD.LIST).map(function(p) {
    const what = !p.old ? [] : Object.keys(said).filter(function(k) { return p[k] !== undefined && !excelKeeps_(p, k) && text(k, p[k]) !== text(k, k === 'udise' ? udiseKey_(p.old.udise) : p.old[k]); })
      .map(function(k) { return [said[k], text(k, p.old[k]), text(k, p[k])]; });
    if (p.joins) what.unshift(['Email of the head', '', p.email]);
    return [p.rowNo, /^SCHOOL:/.test(p.headOf || '') && p.group !== WARDENS ? p.school : p.name, p.old ? 'changed' : 'new', what];
  });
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
  if (m.group && m.group !== p.group) throw new Error(newSheets_() ? who + ' already works at ' + (m.school || (m.group === DIET_GROUP ? 'DIET' : m.group.replace(/s$/, '') + ' office' + (m.block ? ', ' + m.block : ''))) + '. Transfer this person in Staff first.' : who + ' is already in the group ' + m.group + '. Change the group in Staff first.');
}

/** One head for each office: not a second one beside the head who is in the list or in this sheet. */
function excelOneHead_(p, office, ctx) {
  if (ctx.heads[office]) throw new Error((/^SCHOOL:/.test(office) ? 'This UDISE code' : 'The ' + officeName_(office)) + ' is also in row ' + ctx.heads[office] + '.');
  const now = ctx.headAt[office] || ctx.holder[office];
  if (now && now !== p.email) {
    const n = ctx.people[now] || {};
    throw new Error('The list already has ' + (n.name || now) + ' (' + now + ') as the ' + (isHostel_(office) ? 'Warden' : 'head') + ' of ' + officeName_(office) +
      '. If that has changed, remove or change the old one in Staff first.');
  }
}

function excelSchool_(r, ctx, plan, rowNo) {
  const type = String(r.type || '').trim().toUpperCase();
  const group = DIRECTORY_SCHOOL_GROUPS.find(function(g) { return g === type; });
  if (type === 'KGBV') throw new Error('A KGBV is a hostel, not a school type. Write it in the row of the school it is attached to: Yes in "KGBV Hostel Attached".');
  if (!group) throw new Error('School Type must be ' + DIRECTORY_SCHOOL_GROUPS.join(', ') + '.');
  const udise = excelUdise_(r.udise), kept = ctx.noEmail['SCHOOL:' + udise] || '';
  // Without an email: the head who is in the list, else a row for the school alone.
  const known = String(r.email || '').trim() ? '' : ctx.headAt['SCHOOL:' + udise] || '';
  const alone = !String(r.email || '').trim() && !known;
  const there = ctx.map[alone ? kept : known || normaliseEmail_(r.email)];
  // An empty designation: the one that the head of this school already has, else the usual one.
  const post = String(r.designation || '').trim() || (there && there.group === group && isHeadDesignation_(group, there.designation) ? there.designation : EXCEL_UPLOAD.HEADS[group]);
  let p, codeGone = false, headNow = '';
  if (known) {
    if (there.group !== group) throw new Error('This school is in the list as a ' + there.group + ', with ' + (there.name || known) + ' as its head. Change the group in Staff first.');
    if (String(r.name || '').trim() && !sameName_(r.name, there.name)) headNow = 'the sheet has ' + clean_(r.name, 120) + ' as head';
    if (headNow) plan.notes.push('Row ' + rowNo + ': the head of ' + (there.school || udise) + ' stays ' + (there.name || known) + ', who has an email in the list. The sheet has ' + clean_(r.name, 120) + '. If the head has changed, put the new name and email in Staff.');
    p = { email: known, name: there.name, designation: there.designation, mobile: there.mobile };
  } else if (alone) {
    if (excelYes_(r.bpo, 'Also BPO')) throw new Error('The BPO of the block needs an email. Write the email of this Principal.');
    const name = clean_(r.name, 120) || (there ? there.name : '');
    const d = cleanPersonDetails_({ designation: name ? post : '', mobile: String(r.mobile == null ? '' : r.mobile).replace(/\.0+$/, '') || (there && sameName_(name, there.name) ? there.mobile : '') }, false);
    // The school had another head: the number (above) and the code were theirs.
    if (there && there.name && !sameName_(name, there.name)) { headNow = 'new head, before: ' + there.name; codeGone = true; }
    const moved = mobileKey_(d.mobile) && Object.keys(ctx.people).map(function(e) { return ctx.people[e]; }).find(function(x) {
      return !noEmail_(x.email) && mobileKey_(x.mobile) === mobileKey_(d.mobile) && nameKey_(name) && nameKey_(x.name) === nameKey_(name) && udiseKey_(x.udise) !== udise;
    });
    if (moved) plan.notes.push('Row ' + rowNo + ': ' + name + ' is in Staff with the email ' + moved.email + (moved.school ? ' for ' + moved.school : '') + ', and is the head of ' + clean_(r.school, 200) + ' in this sheet. If they moved, change the school in Staff.');
    p = { email: noEmailKey_(udise), name: name, designation: d.designation, mobile: d.mobile };
  } else p = excelPerson_(Object.assign({}, r, { designation: post }));
  p.kept = kept;
  p.headNow = headNow;
  if (codeGone) p.code = '';
  p.group = group;
  p.school = known && r.fromUdise && there.school || clean_(r.school, 200);
  if (!p.school) throw new Error('The school name is missing.');
  p.block = normaliseBlock_(r.block, false);
  p.udise = udise;
  if (!known && p.designation && !isHeadDesignation_(group, p.designation)) {
    throw new Error('"' + p.designation + '" is not the designation of a school head. Write ' + EXCEL_UPLOAD.HEADS[group] + ' or Officiating ' + EXCEL_UPLOAD.HEADS[group] + ', or leave it empty.');
  }
  if (!alone) excelMayJoin_(p, ctx);
  p.reports = group !== 'GSSS';
  // What the list has of this school: on the row of this head, or on its row without an email.
  const own = there && udiseKey_(there.udise) === udise ? there : null, before = own || ctx.map[kept] || null;
  if (String(r.parent || '').trim()) p.parent = excelParent_(p, r.parent, ctx);
  else if (group === 'GSSS') p.parent = '';
  else if (!own && before && before.parent) p.parent = before.parent;
  // Yes adds a mark, No takes it away, empty (or a template without the column) leaves it.
  const has = before ? before.marks : [];
  const warden = { name: r.warden, designation: 'Warden', mobile: r.wardenMobile, email: r.wardenEmail };
  p.warden = ['name', 'mobile', 'email'].some(function(k) { return String(warden[k] || '').trim(); }) ? warden : null;
  const hostel = clean_(r.kgbvName, 120) || p.warden;
  p.marks = SCHOOL_MARKS.filter(function(mark) {
    const said = excelYes_(r[EXCEL_UPLOAD.MARKS[mark]], mark === 'KGBV' ? 'KGBV Hostel Attached' : mark);
    if (mark === 'KGBV' && hostel) {
      if (said === false) throw new Error('"KGBV Hostel Attached" is No, but the name of the KGBV or its Warden is filled in. Correct one of the two.');
      return true;
    }
    return said === null ? has.indexOf(mark) !== -1 : said;
  });
  p.hostel = p.marks.indexOf('KGBV') === -1 ? '' : clean_(r.kgbvName, 120) || (before ? before.hostel : '');
  p.contact = normaliseEmail_(r.contact) || (before ? before.contact : '');
  p.headOf = 'SCHOOL:' + p.udise;
  excelOneHead_(p, p.headOf, ctx);
  const also = excelYes_(r.bpo, 'Also BPO');
  if (also) {
    excelOneHead_(p, 'BPO:' + p.block, ctx);
    p.charge = 'BPO:' + p.block;
  } else if (also === false) p.charge = '';
  return p;
}

/** The Warden in the row of a school: a person of their own, with that school's name and code. */
function excelWarden_(school, ctx) {
  if (normaliseEmail_(school.warden.email) === school.email) throw new Error('The Warden needs an email of their own, different from that of the head of the school.');
  const there = ctx.map[normaliseEmail_(school.warden.email)];
  const p = excelPerson_(Object.assign({}, school.warden,
    there && there.group === WARDENS && isHeadDesignation_(WARDENS, there.designation) ? { designation: there.designation } : {}));
  Object.assign(p, { group: WARDENS, school: school.school, udise: school.udise, block: school.block, headOf: hostelKey_(school.udise) });
  excelMayJoin_(p, ctx);
  excelOneHead_(p, p.headOf, ctx);
  return p;
}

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
    (p.hostel !== undefined && m.hostel !== p.hostel) || (p.contact !== undefined && m.contact !== p.contact) || (p.marks !== undefined && m.marks.join('|') !== p.marks.join('|')) ||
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
  schoolTypesFrom_(people.filter(function(p) { return /^SCHOOL:/.test(p.headOf || '') && p.group !== WARDENS; }).map(function(p) { return p.udise; }));   // Tables.gs
  const cells = function(row, p) {   // row: the person's present cells, or an empty row
    const put = function(key, value) { row[PC[key] - 1] = value; };
    const other = p.old && ((p.udise && udiseKey_(p.old.udise) !== p.udise) || (!p.udise && p.block && blockName_(p.old.block) !== p.block));
    if (other) { put('interventions', ''); put('parent', ''); put('marks', ''); put('hostel', ''); put('contact', ''); }   // those were of the office they were in before
    ['name', 'designation', 'mobile', 'school', 'udise', 'block', 'group'].forEach(function(k) { if (!excelKeeps_(p, k)) put(k, p[k]); });
    if (p.interventions !== undefined) put('interventions', p.interventions.join(SCHOOL_STAFF.SEP));
    if (p.charge !== undefined) put('charge', p.charge);
    if (p.parent !== undefined) put('parent', p.parent);
    if (p.hostel !== undefined) put('hostel', p.hostel);
    if (p.contact !== undefined) put('contact', p.contact);
    if (p.code !== undefined) put('code', p.code);
    if (p.marks !== undefined) put('marks', p.marks.join(SCHOOL_STAFF.SEP));
    if (!noEmail_(p.email) && (!p.old || (p.joins && !p.drop) || (!p.old.group && !p.old.role) || excelRetry_(p.old))) put('drive', EXCEL_UPLOAD.WAITING);
    return row;
  };

  const changed = people.filter(function(p) { return p.old && p.changed; });
  if (changed.length) {
    const first = Math.min.apply(null, changed.map(function(p) { return p.old.row; }));
    const last = Math.max.apply(null, changed.map(function(p) { return p.old.row; }));
    // From column D on: the role and date of a row never change here, and the email only when it is the first one.
    const range = sh.getRange(first, PC.name, last - first + 1, n - PC.name + 1);
    const values = range.getValues();
    changed.forEach(function(p) {
      const at = p.old.row - first;
      values[at] = cells(['', '', ''].concat(values[at]), p).slice(PC.name - 1);
    });
    range.setNumberFormat('@');
    range.setValues(values);
    const first1 = changed.filter(function(p) { return p.joins && !p.drop; });
    if (first1.length) {
      const column = sh.getRange(first, PC.email, last - first + 1, 1), emails = column.getValues();
      first1.forEach(function(p) { emails[p.old.row - first][0] = p.email; });
      column.setNumberFormat('@').setValues(emails);
    }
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
  people.map(function(p) { return p.drop; }).filter(Boolean).sort(function(a, b) { return b - a; }).forEach(function(row) { sh.deleteRow(row); });

  PEOPLE_CONTACTS_MEMO_ = null;
  PEOPLE_INDEX_MEMO_ = null;
  officeForget_();
  // Interventions find their coordinator by mobile.
  changed.forEach(function(p) {
    if (noEmail_(p.email) || (p.joins && !p.drop)) return;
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
 * does not need it: documents open there for them all the same. only: just these emails.
 */
function shareNewPeople_(budgetMs, only) {
  if (!staffMerged_()) return;
  const started = Date.now();
  const isWaiting = function(m) { return String(m.drive || '').indexOf(EXCEL_UPLOAD.WAITING) === 0; };
  const done = {};
  // Only reads the sheets: the answers are written below, under the lock.
  withSnapshot_(function() {
    const map = memberMap_();
    Object.keys(map).filter(function(e) { return isWaiting(map[e]) && (!only || only.indexOf(e) !== -1); }).some(function(email) {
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
