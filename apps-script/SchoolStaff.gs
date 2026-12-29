/**
 * DIET Chamba WebSite - the head of an office adds the office's own staff
 * (schools: user, 27 Dec 2026; BPO and BEEO offices: user, 28 Dec 2026)
 *
 * The head of a school, or of a BPO or BEEO office (the one who may assign its letters, Assign.gs),
 * enters a staff member and the interventions that person looks after, one by one or from an Excel
 * sheet. The person joins the office at once, without an Administrator's approval (user, 27 Dec 2026),
 * and can be chosen in Assign. So the server allows only this:
 *  - the group, the block and the UDISE code are always the head's own; the page cannot send others;
 *  - nobody gets a role, and nobody with a head's designation is added (it would give a head's rights);
 *  - someone already in the Staff list for another office is not touched;
 *  - a head removes only people added by a head of that office (Staff sheet column F, addedByHead_).
 *
 * The block project office is the school at the block headquarters: its Principal is the BPO, and its
 * teachers also look after the block's interventions (user, 28 Dec 2026). So a Principal with that second
 * charge (Charges.gs) has one list for both offices. Whom they add joins the school, and works for both.
 *
 * An intervention given here is for that office only (user, 27 Dec 2026): it is kept on the person's
 * own row, Staff sheet column M. The Interventions sheet, with DIET's coordinators, is not touched.
 */

const SCHOOL_STAFF = {
  SOURCE: 'School head',
  OFFICE_SOURCE: 'Office head',   // the same for a BPO or BEEO office
  SEP: ' | ',        // between interventions in one cell: their names may have commas
  AT_ONCE: 5,        // people in one call: each is given access in Google Drive, which is slow
  MAX: 150           // people of one school or office
};

function splitInterventions_(v) {
  return String(v == null ? '' : v).split('|').map(function(x) { return x.trim(); }).filter(Boolean);
}

/** The interventions an office's staff can look after: all but the diary and despatch, which are DIET's own. */
function schoolInterventions_() {
  return getInterventions_().map(function(x) { return x.name; }).filter(function(n) {
    return n && !DIARY.DIARY_CLERK.test(n) && !DIARY.DESPATCH_CLERK.test(n);
  });
}

/** The person as the head of a school: { email, udise, office, group, block, school }, or null. */
function schoolHead_(email) {
  email = normaliseEmail_(email);
  const by = assignerFor_(email);
  if (!by || by.mode !== 'school' || !by.udise || isHostel_(by.office)) return null;
  const p = getPeople_().find(function(x) { return x.email === email; });
  return p ? { email: email, name: p.name || email, udise: by.udise, office: by.office, group: p.group, block: p.block, school: p.school } : null;
}

/**
 * The person as the one who looks after the staff list of their office: the head of a school, BPO or BEEO office.
 * { email, name, udise, office, offices, group, block, school, word, source }, or null. offices: also a second charge.
 */
function staffHead_(email) {
  email = normaliseEmail_(email);
  const by = assignerFor_(email);
  if (!by || by.mode !== 'school' || isHostel_(by.office)) return null;
  const p = getPeople_().find(function(x) { return x.email === email; });
  return p ? { email: email, name: p.name || email, udise: by.udise, office: by.office,
    offices: chargesOf_(email).map(function(c) { return c.office; }), group: p.group, block: p.block,
    school: by.udise ? p.school : '', word: by.udise ? 'school' : 'office',
    source: by.udise ? SCHOOL_STAFF.SOURCE : SCHOOL_STAFF.OFFICE_SOURCE } : null;
}

function requireStaffHead_() {
  const email = currentUser_();
  const head = email ? staffHead_(email) : null;
  if (!head) throw new Error('Only the head of a school, BPO office or BEEO office can do this.');
  return head;
}

/** True when the head of an office added this person, not an administrator or a DEO. */
function addedByHead_(p) { return p.source === SCHOOL_STAFF.SOURCE || p.source === SCHOOL_STAFF.OFFICE_SOURCE; }

/** True for someone of the head's own office, or of their second one: the people offered in Assign (assigneesFor_). */
function inOwnOffice_(head, p) {
  return !p.role && p.group !== WARDENS && ((!!head.udise && udiseKey_(p.udise) === head.udise) || head.offices.indexOf(officeKeyOf_(p)) !== -1);
}

/** The staff of the head's office, without the head. */
function ownStaff_(head) {
  return getPeople_().filter(function(p) { return inOwnOffice_(head, p) && p.email !== head.email; });
}

/** For the Users' area of such a head: { word, school, both, interventions, waiting, staff }, else null. both: one list for two charges. */
function schoolStaffForClient_(email) {
  try {
    const head = staffHead_(email);
    if (!head) return null;
    return {
      word: head.word,
      school: [head.school || officeName_(head.office)].concat(head.offices.slice(1).map(officeName_)).join(' and '),
      both: head.offices.length > 1,
      interventions: schoolInterventions_(),
      waiting: waitingTeachers_(head.udise),   // of the UDISE report, without an email yet (UdiseTeachers.gs)
      staff: ownStaff_(head).map(function(p) {
        return { name: p.name || p.email, email: p.email, designation: p.designation, mobile: p.mobile,
          interventions: p.interventions, canRemove: addedByHead_(p) };
      })
    };
  } catch (e) {
    console.warn('Office staff not read: ' + e.message);
    return null;
  }
}

/** The names of the list, in its own spelling; an unknown one is an error. */
function cleanInterventions_(wanted, known) {
  const out = [];
  (Array.isArray(wanted) ? wanted : []).forEach(function(w) {
    const name = clean_(w, 150);
    if (!name) return;
    const hit = known.find(function(k) { return k.toLowerCase() === name.toLowerCase(); });
    if (!hit) throw new Error('There is no intervention called "' + name + '". Choose one from the list.');
    if (out.indexOf(hit) === -1) out.push(hit);
  });
  return out;
}

/** One new person, checked: { email, name, details, interventions }, or a plain error. */
function newOwnPerson_(entry, head, known) {
  entry = entry && typeof entry === 'object' ? entry : {};
  const email = normaliseEmail_(entry.email);
  if (!isValidEmail_(email)) throw new Error('Enter a valid email ID (for example name@gmail.com).');
  const people = getPeople_();
  const there = people.find(function(p) { return p.email === email; });
  if (there) {
    throw new Error(email === head.email ? 'This is your own email ID.'
      : inOwnOffice_(head, there) ? (there.name || email) + ' is already in your ' + head.word + '\'s list.'
      : email + ' is already in the website\'s Staff list, but not in your ' + head.word + '. Please ask the DIET Administrator to correct it.');
  }
  if (people.filter(function(p) { return inOwnOffice_(head, p); }).length >= SCHOOL_STAFF.MAX) {
    throw new Error('Your ' + head.word + ' already has ' + SCHOOL_STAFF.MAX + ' people in the list. Please ask the DIET Administrator.');
  }
  const name = clean_(entry.name, 120);
  if (!name) throw new Error('Enter the person\'s name.');
  const d = cleanPersonDetails_({ designation: entry.designation, mobile: entry.mobile, school: head.school, udise: head.udise }, true);
  if (isHeadDesignation_(head.group, d.designation) || (head.udise && ASSIGN.SCHOOL_HEAD.test(d.designation) && !ASSIGN.NOT_HEAD.test(d.designation))) {
    throw new Error('"' + d.designation + '" is the designation of the head of ' + (head.udise ? 'a school' : 'the office') + '. Only the DIET Administrator can add a head.');
  }
  return { email: email, name: name, details: d, interventions: cleanInterventions_(entry.interventions, known) };
}

/** The caller holds the lock. */
function writeOwnInterventions_(sh, row, interventions) {
  sh.getRange(row, PC.interventions).setNumberFormat('@').setValue(interventions.join(SCHOOL_STAFF.SEP));
}

/**
 * Heads of a school, BPO or BEEO office: adds staff members to their own office, at most SCHOOL_STAFF.AT_ONCE in one call (the page
 * sends an Excel sheet in parts). entries: [{ name, designation, mobile, email, interventions: [name], sheetRow, from }].
 * from: the name of the waiting teacher whom the head chose, as the UDISE report has it.
 * Returns { message, added, errors: [{ row, message }] }; a single entry with a mistake is an error.
 */
function addSchoolStaff(entries) {
  const head = requireStaffHead_();
  if (!Array.isArray(entries) || !entries.length) throw new Error('There is nobody to add.');
  if (entries.length > SCHOOL_STAFF.AT_ONCE) throw new Error('At most ' + SCHOOL_STAFF.AT_ONCE + ' people in one call.');
  const known = schoolInterventions_();
  const added = [], waited = [];
  const errors = [];
  let warning = '';
  entries.forEach(function(entry, i) {
    try {
      const p = newOwnPerson_(entry, head, known);
      // Takes the lock itself, so it is not held here.
      const said = addMemberAs_(head.email, p.email, head.group, head.udise ? '' : head.block, p.name, head.udise, head.source).message;
      try {
        withScriptLock_(function() {
          const sh = peopleSheet_();
          const row = memberMap_()[p.email].row;
          writePersonDetails_(sh, row, p.details, head.block);
          writeOwnInterventions_(sh, row, p.interventions);
          audit_(head.email, 'ADD_SCHOOL_STAFF', p.email, (head.udise || head.office) + ' | ' + p.interventions.join(SCHOOL_STAFF.SEP));
        });
      } catch (e) {
        try { removeMemberAs_(head.email, p.email); } catch (e2) { console.warn(e2.message); }   // not half added
        throw e;
      }
      if (/WARNING/.test(said)) warning = ' Some documents could not be shared with them yet.';
      added.push(p.name);
      if (head.udise) waited.push({ udise: head.udise, name: clean_(entry.from, 120) || p.name, email: p.email });
    } catch (e) {
      if (entries.length === 1 && !(entry && entry.sheetRow)) throw e;
      errors.push({ row: Number(entry && entry.sheetRow) || i + 2, message: String(e && e.message ? e.message : e) });
    }
  });
  if (waited.length) dropTeachers_(waited);
  if (added.length) refreshAccessListQuietly_();
  return { added: added.length, errors: errors,
    message: added.length ? added.join(', ') + (added.length === 1 ? ' was' : ' were') + ' added to your ' + head.word + '. You can choose them in Assign.' + warning : 'Nobody was added.' };
}

/** Someone of the head's own office, or an error. */
function ownPerson_(head, email) {
  email = normaliseEmail_(email);
  const p = ownStaff_(head).find(function(x) { return x.email === email; });
  if (!p) throw new Error('This person is not in your ' + head.word + '\'s list. Reload the page.');
  return p;
}

/** Heads: what a person of their own office looks after there. */
function setSchoolInterventions(email, interventions) {
  const head = requireStaffHead_();
  const names = cleanInterventions_(interventions, schoolInterventions_());
  return withScriptLock_(function() {
    const p = ownPerson_(head, email);
    writeOwnInterventions_(peopleSheet_(), memberMap_()[p.email].row, names);
    audit_(head.email, 'SET_SCHOOL_INTERVENTIONS', p.email, names.join(SCHOOL_STAFF.SEP));
    return { message: 'The interventions of ' + (p.name || p.email) + ' were saved.' };
  });
}

/** Heads: removes someone whom a head of the office added. Their sign-in ends. */
function removeSchoolStaff(email) {
  const head = requireStaffHead_();
  const p = ownPerson_(head, email);
  if (!addedByHead_(p)) throw new Error('Only the DIET Administrator can remove ' + (p.name || p.email) + '.');
  if (readLetterItems_().some(function(x) { return isAssignment_(x.r) && normaliseEmail_(x.r[LC['Assignee Email']]) === p.email; })) {
    throw new Error((p.name || p.email) + ' still has a letter to act on. Reassign it first.');
  }
  const said = removeMemberAs_(head.email, p.email).message;
  refreshAccessListQuietly_();
  return { message: (p.name || p.email) + ' was removed from your ' + head.word + '.' + (/WARNING/.test(said) ? ' Google Drive could not end all of their access; please tell the DIET Administrator.' : '') };
}

/** An intervention was renamed, or removed (newName ''): the staff of schools and block offices follow. The caller holds the lock. */
function followInterventionName_(oldName, newName) {
  const sh = db_().getSheetByName(APP.STAFF);
  if (!sh || sh.getLastRow() < 2 || sh.getMaxColumns() < PC.interventions) return;
  sh.getRange(2, PC.interventions, sh.getLastRow() - 1, 1).getValues().forEach(function(v, i) {
    const now = splitInterventions_(v[0]);
    if (!now.some(function(n) { return n.toLowerCase() === oldName.toLowerCase(); })) return;
    writeOwnInterventions_(sh, i + 2, now.map(function(n) { return n.toLowerCase() === oldName.toLowerCase() ? newName : n; }).filter(Boolean));
  });
}
