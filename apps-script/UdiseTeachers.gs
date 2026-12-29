/**
 * DIET Chamba WebSite - teachers from the UDISE+ teachers' report (user, 29 Dec 2026)
 *
 * Admin > "Upload from Excel" > "Teachers from the UDISE report". The page reads only UDISE_CODE, School_Name,
 * Block_Name_&_Code, School_Management_Code, Teaching_Staff_Name, Staff_Type, Appt_For_Subject, Mobile_No, emailID and
 * National_Code. Everything else in the report (date of birth, social category, Aadhaar name ...) stays on the
 * person's own computer: it is not sent and not kept.
 *
 * The report hides the mobile numbers and mostly has no emails, so nobody can sign in from it. Its teachers wait in the
 * tab "Teachers to add" of the database spreadsheet, not in Staff: thousands of rows there would slow down every page.
 * A teacher is in one of the two, never in both. They move to Staff, with number and email, when
 *   - the head of the school adds them ("Staff of my school" shows the school's waiting teachers), or
 *   - an Administrator fills in the two cells in the tab and presses "Read from the Google Sheet" (uploadSchoolsTab), or
 *   - they are added to Staff in any other way, with the same name and school (dropTeachers_).
 * The report comes again and again (user, 29 Dec 2026). The National Code, kept in the tab and in Staff only for this, tells
 * that it is the same teacher, also in another school. A newer report takes the place of the older one, school by school; a
 * number or email that is here already is never replaced by an empty or hidden one, and nobody leaves Staff.
 */
const UDISE_TEACHERS = {
  TAB: 'Teachers to add',
  MAX: 12000,
  MOVE_MS: 3 * 60 * 1000,
  HEADERS: ['UDISE Code', 'School Name', 'Block', 'Name', 'Designation', 'WhatsApp Number', 'Email', 'National Code'],
  WIDTHS: [115, 230, 110, 200, 200, 130, 230, 130],
  KEYS: ['udise', 'school', 'block', 'name', 'designation', 'mobile', 'email', 'code']
};

/** A name to compare: without titles, dots and spaces, in any script. */
function teacherKey_(udise, name) { return udiseKey_(udise) + '|' + (nameKey_(name) || plainName_(name).replace(/\s/g, '')); }

/** All rows of the tab: [{ udise, school, block, name, designation, mobile, email, row }]. */
function readTeachers_() {
  const sh = db_().getSheetByName(UDISE_TEACHERS.TAB), last = sh ? sh.getLastRow() : 0;
  return last < 2 ? [] : teacherRows_(sh.getRange(2, 1, last - 1, UDISE_TEACHERS.KEYS.length).getDisplayValues(), 2);
}
function teacherRows_(values, first) {
  return values.map(function(r, i) {
    const t = { row: first + i };
    UDISE_TEACHERS.KEYS.forEach(function(k, n) { t[k] = String(r[n]).trim(); });
    t.udise = udiseKey_(t.udise) || t.udise;
    return t;
  }).filter(function(t) { return t.name || t.email; });
}

/** Writes the whole tab, by block, school and name. The caller holds the lock. */
function writeTeachers_(list) {
  const ss = db_(), width = UDISE_TEACHERS.HEADERS.length;
  let sh = ss.getSheetByName(UDISE_TEACHERS.TAB);
  if (!sh) {
    if (!list.length) return;
    sh = ss.insertSheet(UDISE_TEACHERS.TAB);
  }
  list.sort(function(a, b) { return a.block.localeCompare(b.block) || a.school.localeCompare(b.school) || a.udise.localeCompare(b.udise) || a.name.localeCompare(b.name); });
  const last = sh.getLastRow();
  schoolTabSize_(sh, list.length + 1, width);
  schoolTabHead_(sh, UDISE_TEACHERS.HEADERS, UDISE_TEACHERS.WIDTHS, UDISE_TEACHERS.HEADERS.map(function(h, i) { return i < 5 || i === 7 ? '#233b7a' : '#64748b'; }));
  sh.getRange(1, 1).setNote('Teachers of the UDISE report who are not in Staff yet. Fill in the WhatsApp number and the email, then open Administration > Upload from Excel and press ' +
    '"Read from the Google Sheet" under the teachers. They go into Staff and leave this tab. The head of the school can do the same on the website.');
  if (list.length) {
    sh.getRange(2, 1, list.length, width).setNumberFormat('@').setValues(list.map(function(t) { return UDISE_TEACHERS.KEYS.map(function(k) { return t[k] || ''; }); }));
  }
  if (last > list.length + 1) sh.getRange(list.length + 2, 1, last - list.length - 1, width).clearContent();
}

/** The teachers who wait in one school, for its head: [{ name, designation, mobile, email }]. Reads only that school's rows. */
function waitingTeachers_(udise) {
  const sh = udise && db_().getSheetByName(UDISE_TEACHERS.TAB), last = sh ? sh.getLastRow() : 0;
  if (last < 2) return [];
  const at = [];
  sh.getRange(2, 1, last - 1, 1).getDisplayValues().forEach(function(r, i) { if (udiseKey_(r[0]) === udise) at.push(i + 2); });
  if (!at.length) return [];
  return teacherRows_(sh.getRange(at[0], 1, at[at.length - 1] - at[0] + 1, UDISE_TEACHERS.KEYS.length).getDisplayValues(), at[0])
    .filter(function(t) { return t.udise === udise; })
    .map(function(t) { return { name: t.name, designation: t.designation, mobile: t.mobile, email: t.email }; });
}

/**
 * People have just joined Staff: they leave the tab, one row for each [{ udise, name, email }] (two teachers of a school can have
 * the same name), and so does whoever has an email that is in Staff. Never throws: the people are saved already.
 */
function dropTeachers_(people) {
  try {
    if (!db_().getSheetByName(UDISE_TEACHERS.TAB)) return;
    withScriptLock_(function() {
      const count = {}, map = memberMap_(), gone = [];
      people.forEach(function(p) { const k = teacherKey_(p.udise, p.name); count[k] = (count[k] || 0) + 1; });
      const all = readTeachers_(), stay = [];
      // First those with the email, so that they are the ones who are counted.
      const byEmail = all.filter(function(t) { return t.email && map[normaliseEmail_(t.email)]; });
      const codes = [];
      byEmail.forEach(function(t) { count[teacherKey_(t.udise, t.name)]--; codes.push({ email: normaliseEmail_(t.email), code: t.code }); });
      all.forEach(function(t) {
        const k = teacherKey_(t.udise, t.name);
        if (byEmail.indexOf(t) !== -1) gone.push(t);
        else if (count[k] > 0) {
          count[k]--; gone.push(t);
          const p = people.find(function(x) { return x.email && teacherKey_(x.udise, x.name) === k && !codes.some(function(c) { return c.email === x.email; }); });
          if (p) codes.push({ email: p.email, code: t.code });
        } else stay.push(t);
      });
      if (!gone.length) return;
      saveTeacherCodes_(codes.filter(function(c) { return map[c.email] && !map[c.email].code; }));
      const sh = db_().getSheetByName(UDISE_TEACHERS.TAB);
      if (gone.length <= 5 && sh.getLastRow() - 1 > gone.length) gone.sort(function(a, b) { return b.row - a.row; }).forEach(function(t) { sh.deleteRow(t.row); });
      else writeTeachers_(stay);
    });
  } catch (e) { console.warn('Teachers to add: ' + e.message); }
}

/** "17-JBT" and "41-Hindi" of the report: "JBT"; "TGT (Hindi)" for a teacher of one subject. */
function teacherPost_(type, subject) {
  const word = function(v) { const t = clean_(v, 100).replace(/^\s*\d+\s*-\s*/, '').trim(); return /^(?:na|n\/a|0|not applicable|none)$/i.test(t) ? '' : t; };
  const post = word(type), of = word(subject);
  if (!of || /all subjects/i.test(of) || /\bJBT\b|head|principal/i.test(post) || post.toLowerCase().indexOf(of.toLowerCase()) !== -1) return post;
  return post ? post + ' (' + of + ')' : '';
}

/**
 * Checks the report (changes nothing). Returns { list: the tab as it will be, codes: [{ email, code }] and moves: [{ email, s }] for
 * Staff, answer: as excelAnswer_, with teachers: [[name, designation, school, block, what happens]] }.
 * A teacher is recognised by the National Code, also after a transfer; without it by name and school.
 */
function planTeachers_(rows) {
  const errors = [], notes = [], out = [], shown = [], codes = [], moves = [], schools = {}, noSchool = {}, heads = [], movedHeads = [], reported = {}, items = [];
  const n = function(count, one, many) { return count + ' ' + (count === 1 ? one : many); };
  const some = function(list) { return list.slice(0, 10).join('; ') + (list.length > 10 ? ' and ' + (list.length - 10) + ' more' : '') + '.'; };
  groupSchools_('').forEach(function(s) { if (s.kind !== 'KGBV') schools[s.udise] = s; });
  let other = 0, there = 0, twice = 0, added = 0, changed = 0, same = 0, left = 0;

  const seen = {};
  rows.forEach(function(r, i) {
    r = r && typeof r === 'object' ? r : {};
    const row = Number(r.sheetRow) || i + 2, by = String(r.management || '').match(/\d+/);
    if (by && UDISE_SHEET.STATE.indexOf(Number(by[0])) === -1) { other++; return; }
    const udise = udiseKey_(String(r.udise == null ? '' : r.udise).replace(/\.0+$/, '')), name = udiseName_(clean_(r.name, 120));
    if (!udise) { errors.push({ row: row, message: '"' + clean_(r.udise, 40) + '" is not a UDISE code.' }); return; }
    if (!name) { errors.push({ row: row, message: 'The name of the teacher is missing.' }); return; }
    const s = schools[udise];
    if (!s) { (noSchool[udise] = noSchool[udise] || { name: udiseName_(r.school) || udise, count: 0 }).count++; return; }
    reported[udise] = true;
    const digits = String(r.mobile || '').replace(/\.0+$/, '').replace(/[\s\-+]/g, '').replace(/^(?:91|0)(?=\d{10}$)/, ''), mail = normaliseEmail_(r.email);
    const t = { s: s, key: teacherKey_(udise, name), code: teacherCode_(r.code), name: name, post: teacherPost_(r.type, r.subject),
      mobile: /^[6-9]\d{9}$/.test(digits) ? digits : '', email: isValidEmail_(mail) ? mail : '' };
    const line = t.code || [t.key, t.post, String(r.mobile || ''), mail].join('|');
    if (seen[line]) { twice++; return; }
    seen[line] = true;
    items.push(t);
  });

  // Who is who: by the code first, then by name and school where one of the two has no code.
  const find = function(list, put) {
    const byCode = {}, byKey = {}, used = [];
    list.forEach(function(x) { if (x.code) byCode[x.code] = byCode[x.code] || x; (byKey[x.key] = byKey[x.key] || []).push(x); });
    items.forEach(function(t) { const x = t.code && byCode[t.code]; if (x) { t[put] = x; x.used = true; } });
    items.forEach(function(t) {
      if (t[put]) return;
      const x = (byKey[t.key] || []).find(function(y) { return !y.used && !(y.code && t.code); });
      if (x) { t[put] = x; x.used = true; }
    });
  };
  const staff = getPeople_().filter(function(p) { return p.name && p.group !== WARDENS && (p.code || udiseKey_(p.udise)); })
    .map(function(p) { return { p: p, code: p.code, key: teacherKey_(p.udise, p.name), udise: udiseKey_(p.udise) }; });
  const before = readTeachers_().map(function(t) { t.key = teacherKey_(t.udise, t.name); return t; });
  find(staff, 'staff');
  find(before, 'was');

  const show = function(name, post, s, state) { shown.push([name, post, s.name, s.block, state]); };
  items.forEach(function(t) {
    const s = t.s, isHead = function(kind, post) { return isHeadDesignation_(kind, post) || (ASSIGN.SCHOOL_HEAD.test(post) && !ASSIGN.NOT_HEAD.test(post)); };
    if (t.staff) {
      const p = t.staff.p, inSchool = DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) !== -1;
      if (t.staff.udise === s.udise || p.role || !inSchool) {
        there++;
        if (t.code && !p.code) codes.push({ email: p.email, code: t.code });
      } else if (noEmail_(p.email) || p.charge || isHead(p.group, p.designation) || officeHead_(p.email) || isHead(s.kind, t.post)) {
        movedHeads.push(t.name + ', from ' + (p.school || p.udise) + ' to ' + s.name);
      } else {
        moves.push({ email: p.email, s: s });
        if (t.code && !p.code) codes.push({ email: p.email, code: t.code });
        show(p.name, p.designation, s, 'in Staff, moves here from ' + (p.school || p.udise));
      }
      return;
    }
    if (isHead(s.kind, t.post)) { heads.push(t.name + ', ' + t.post + ', ' + s.name); return; }
    const was = t.was;
    const now = { udise: s.udise, school: s.name, block: s.block, name: t.name, designation: t.post, mobile: t.mobile || (was ? was.mobile : ''), email: (was && was.email) || t.email, code: t.code || (was ? was.code : '') };
    const differs = was && UDISE_TEACHERS.KEYS.some(function(k) { return was[k] !== now[k]; });
    if (!was) added++; else if (differs) changed++; else same++;
    out.push(now);
    show(now.name, now.designation, s, !was ? 'new' : was.udise !== s.udise ? 'moves here from ' + (was.school || was.udise) : differs ? 'changed' : 'same');
  });

  // Who waits already and is not in this report. A teacher with an email typed in stays, and so does one of a school that is not in the report.
  before.forEach(function(t) {
    if (t.used) return;
    if (!reported[t.udise] || t.email) { out.push(t); return; }
    left++;
    show(t.name, t.designation, schools[t.udise], 'not in this report, leaves the tab');
  });
  const away = staff.filter(function(x) { return !x.used && x.code && reported[x.udise] && !noEmail_(x.p.email); }).map(function(x) { return x.p.name + ', ' + (x.p.school || x.udise); });

  // What needs a look comes first.
  const first = function(x) { return /moves|not in/.test(x[4]) ? 0 : x[4] === 'changed' ? 1 : x[4] === 'new' ? 2 : 3; };
  shown.sort(function(a, b) { return first(a) - first(b); });

  const missing = Object.keys(noSchool).map(function(u) { return noSchool[u]; });
  if (missing.length) {
    notes.push(n(missing.reduce(function(sum, x) { return sum + x.count; }, 0), 'teacher', 'teachers') + ' of ' + n(missing.length, 'school', 'schools') + ' left out, because the school is not in the list: ' +
      some(missing.map(function(x) { return x.name; })) + ' Upload the UDISE sheet of schools first.');
  }
  if (there) notes.push(n(there, 'person is', 'people are') + ' in Staff already (heads too), and not added again.');
  if (away.length) notes.push(n(away.length, 'person', 'people') + ' in Staff came from an earlier report and ' + (away.length === 1 ? 'is' : 'are') + ' not in this one. Nothing is changed for them; remove them in Staff if they have left: ' + some(away));
  if (movedHeads.length) notes.push(n(movedHeads.length, 'head', 'heads') + ' moved, or a teacher became a head. Please change the school in Staff yourself: ' + some(movedHeads));
  if (heads.length) notes.push(n(heads.length, 'person has', 'people have') + ' the designation of a head, but the list has another name or none for the head of the school. Left out; correct the head in Staff: ' + some(heads));
  if (other) notes.push(n(other, 'teacher', 'teachers') + ' of private, aided or central schools left out.');
  if (twice) notes.push(n(twice, 'line is', 'lines are') + ' in the report twice; the first one counts.');
  const plain = items.filter(function(t) { return !t.code; }).length;
  if (plain) notes.push(n(plain, 'teacher has', 'teachers have') + ' no National_Code. After a transfer the website cannot know that it is the same person.');
  return { list: out, codes: codes, moves: moves, answer: { added: added, changed: changed, same: same, left: left, moved: moves.length, linked: codes.length, wrong: errors.length,
    errors: errors.slice(0, EXCEL_UPLOAD.SHOW), notes: notes, teachers: shown } };
}

/** uploadPeopleSheet for the report. The caller has checked the Administrator. */
function uploadTeachers_(actor, rows, save) {
  const words = function(a) {
    return [a.added && a.added + (save ? ' added' : ' new'), a.changed && a.changed + (save ? ' changed' : ' to change'), a.moved && a.moved + ' in Staff ' + (save ? 'moved' : 'to move') + ' to another school',
      a.left && a.left + (save ? ' taken out' : ' to take out'), a.same && a.same + ' already the same', a.wrong && a.wrong + (save ? ' left out' : ' with a mistake')].filter(Boolean).join(', ') || 'no teacher to add';
  };
  if (!save) { const plan = planTeachers_(rows); plan.answer.message = words(plan.answer) + '.'; return plan.answer; }
  const plan = withScriptLock_(function() {
    const p = planTeachers_(rows);   // checked again under the lock
    writeTeachers_(p.list);
    saveTeacherCodes_(p.codes);
    audit_(actor, 'UDISE_TEACHERS', '', words(p.answer));
    return p;
  });
  const answer = plan.answer, started = Date.now(), not = [];
  // One at a time: Google Drive takes the documents of the old school group away and gives the new ones.
  plan.moves.forEach(function(m) {
    try {
      if (Date.now() - started > UDISE_TEACHERS.MOVE_MS) throw new Error('there was no time left. Upload the same report again.');
      moveTeacher_(m.email, m.s);
    } catch (e) { not.push(m.email + ': ' + e.message); }
  });
  if (plan.moves.length) { officeForget_(); refreshAccessListQuietly_(); }
  if (not.length) answer.notes.push('Not moved: ' + not.slice(0, 10).join('; '));
  answer.moved -= not.length;
  delete answer.teachers;
  answer.message = words(answer) + '. Teachers without an email are in the tab "' + UDISE_TEACHERS.TAB + '". They can sign in after their WhatsApp number and email are added, by the head of the school or in the tab.';
  return answer;
}

/** Someone in Staff now teaches in school s (of groupSchools_). Their email, number and name stay; interventions were for the old school. */
function moveTeacher_(email, s) {
  const old = memberMap_()[email];
  if (!old) throw new Error('is no longer in Staff.');
  // The group first: if Google Drive refuses, the person is still in the old school and the next upload tries again.
  if (old.group !== s.kind) setMemberGroupImpl_(email, s.kind);
  withScriptLock_(function() {
    const sh = peopleSheet_(), m = memberMap_()[email];
    writePersonDetails_(sh, m.row, { designation: m.designation, mobile: m.mobile, school: s.name, udise: s.udise }, s.block);
  });
}

/** [{ email, code }] into Staff. The caller holds the lock. */
function saveTeacherCodes_(list) {
  if (!list.length) return;
  const sh = peopleSheet_(), map = memberMap_(), rows = list.filter(function(x) { return x.code && map[x.email] && map[x.email].code !== x.code; });
  if (!rows.length) return;
  const range = sh.getRange(2, PC.code, sh.getLastRow() - 1, 1), values = range.getValues();
  rows.forEach(function(x) { values[map[x.email].row - 2][0] = x.code; });
  range.setNumberFormat('@').setValues(values);
}

/** The National Code ("TP08460811"), or '' for what is none. */
function teacherCode_(v) { const c = String(v || '').replace(/\s/g, '').toUpperCase(); return /^(?=.*\d{4})[A-Z0-9]{6,20}$/.test(c) ? c : ''; }

/** uploadSchoolsTab for this tab: the teachers with an email go into Staff. */
function uploadTeachersTab_(save, stamp) {
  const rows = readTeachers_().filter(function(t) { return t.email; }).map(function(t) {
    return { sheetRow: t.row, name: t.name, designation: t.designation, mobile: t.mobile, email: t.email, office: 'School', block: '', udise: t.udise, interventions: '' };
  });
  if (!rows.length) return { added: 0, changed: 0, same: 0, wrong: 0, errors: [], notes: [], message: 'no teacher in the tab has an email yet. In the website\'s Google Sheet, fill in the WhatsApp number and the email there.' };
  const now = String(textHash_(JSON.stringify(rows)));
  if (save && now !== stamp) throw new Error('The tab was changed after it was read. Press "Read from the Google Sheet" again.');
  const answer = uploadPeopleSheet('staff', rows, !!save);   // takes them out of the tab (dropTeachers_)
  if (save) dropTeachers_([]);   // and those who were in Staff before
  answer.stamp = now;
  answer.rows = rows.length;
  return answer;
}
