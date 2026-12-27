/**
 * DIET Chamba WebSite - a school head adds the school's own staff (user, 27 Dec 2026)
 *
 * The head of a school (the one who may assign its letters, Assign.gs) enters a staff member and the
 * interventions that person looks after, one by one or from an Excel sheet. The person joins the
 * school's group at once, without an Administrator's approval (user, 27 Dec 2026), and can be chosen
 * in Assign. So the server allows only this:
 *  - the group and the UDISE code are always the head's own; the page cannot send others;
 *  - nobody gets a role, and nobody with a head's designation is added (it would give a head's rights);
 *  - someone already in the Staff list for another office is not touched;
 *  - a head removes only people added by a head of that school (Staff sheet column F "School head").
 *
 * An intervention given here is for that school only (user, 27 Dec 2026): it is kept on the person's
 * own row, Staff sheet column M. The Interventions sheet, with DIET's coordinators, is not touched.
 */

const SCHOOL_STAFF = {
  SOURCE: 'School head',
  SEP: ' | ',        // between interventions in one cell: their names may have commas
  AT_ONCE: 5,        // people in one call: each is given access in Google Drive, which is slow
  MAX: 150           // people of one school
};

function splitInterventions_(v) {
  return String(v == null ? '' : v).split('|').map(function(x) { return x.trim(); }).filter(Boolean);
}

/** The interventions a school's staff can look after: all but the diary and despatch, which are DIET's own. */
function schoolInterventions_() {
  return getInterventions_().map(function(x) { return x.name; }).filter(function(n) {
    return n && !DIARY.DIARY_CLERK.test(n) && !DIARY.DESPATCH_CLERK.test(n);
  });
}

/** The person as the head of a school: { email, udise, office, group, block, school }, or null. */
function schoolHead_(email) {
  email = normaliseEmail_(email);
  const by = assignerFor_(email);
  if (!by || by.mode !== 'school' || !by.udise) return null;
  const p = getPeople_().find(function(x) { return x.email === email; });
  return p ? { email: email, name: p.name || email, udise: by.udise, office: by.office, group: p.group, block: p.block, school: p.school } : null;
}

function requireSchoolHead_() {
  const email = currentUser_();
  const head = email ? schoolHead_(email) : null;
  if (!head) throw new Error('Only the head of a school can do this.');
  return head;
}

/** The staff of the head's school, without the head. */
function schoolStaff_(head) {
  return getPeople_().filter(function(p) { return udiseKey_(p.udise) === head.udise && !p.role && p.email !== head.email; });
}

/** For the Users' area of a school head: { school, interventions, staff }, else null. */
function schoolStaffForClient_(email) {
  try {
    const head = schoolHead_(email);
    if (!head) return null;
    return {
      school: head.school || officeName_(head.office),
      interventions: schoolInterventions_(),
      staff: schoolStaff_(head).map(function(p) {
        return { name: p.name || p.email, email: p.email, designation: p.designation, mobile: p.mobile,
          interventions: p.interventions, canRemove: p.source === SCHOOL_STAFF.SOURCE };
      })
    };
  } catch (e) {
    console.warn('School staff not read: ' + e.message);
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
function newSchoolPerson_(entry, head, known) {
  entry = entry && typeof entry === 'object' ? entry : {};
  const email = normaliseEmail_(entry.email);
  if (!isValidEmail_(email)) throw new Error('Enter a valid email ID (for example name@gmail.com).');
  const people = getPeople_();
  const there = people.find(function(p) { return p.email === email; });
  if (there) {
    throw new Error(email === head.email ? 'This is your own email ID.'
      : !there.role && udiseKey_(there.udise) === head.udise ? (there.name || email) + ' is already in your school\'s list.'
      : email + ' is already in the website\'s Staff list, but not in your school. Please ask the DIET Administrator to correct it.');
  }
  if (people.filter(function(p) { return udiseKey_(p.udise) === head.udise; }).length >= SCHOOL_STAFF.MAX) {
    throw new Error('Your school already has ' + SCHOOL_STAFF.MAX + ' people in the list. Please ask the DIET Administrator.');
  }
  const name = clean_(entry.name, 120);
  if (!name) throw new Error('Enter the person\'s name.');
  const d = cleanPersonDetails_({ designation: entry.designation, mobile: entry.mobile, school: head.school, udise: head.udise }, true);
  if (isHeadDesignation_(head.group, d.designation) || (ASSIGN.SCHOOL_HEAD.test(d.designation) && !ASSIGN.NOT_HEAD.test(d.designation))) {
    throw new Error('"' + d.designation + '" is the designation of a head of school. Only the DIET Administrator can add a head.');
  }
  return { email: email, name: name, details: d, interventions: cleanInterventions_(entry.interventions, known) };
}

/** The caller holds the lock. */
function writeSchoolInterventions_(sh, row, interventions) {
  sh.getRange(row, PC.interventions).setNumberFormat('@').setValue(interventions.join(SCHOOL_STAFF.SEP));
}

/**
 * School heads: adds staff members to their own school, at most SCHOOL_STAFF.AT_ONCE in one call (the page
 * sends an Excel sheet in parts). entries: [{ name, designation, mobile, email, interventions: [name], sheetRow }].
 * Returns { message, added, errors: [{ row, message }] }; a single entry with a mistake is an error.
 */
function addSchoolStaff(entries) {
  const head = requireSchoolHead_();
  if (!Array.isArray(entries) || !entries.length) throw new Error('There is nobody to add.');
  if (entries.length > SCHOOL_STAFF.AT_ONCE) throw new Error('At most ' + SCHOOL_STAFF.AT_ONCE + ' people in one call.');
  const known = schoolInterventions_();
  const added = [];
  const errors = [];
  let warning = '';
  entries.forEach(function(entry, i) {
    try {
      const p = newSchoolPerson_(entry, head, known);
      // Takes the lock itself, so it is not held here.
      const said = addMemberAs_(head.email, p.email, head.group, '', p.name, head.udise, SCHOOL_STAFF.SOURCE).message;
      try {
        withScriptLock_(function() {
          const sh = peopleSheet_();
          const row = memberMap_()[p.email].row;
          writePersonDetails_(sh, row, p.details, head.block);
          writeSchoolInterventions_(sh, row, p.interventions);
          audit_(head.email, 'ADD_SCHOOL_STAFF', p.email, head.udise + ' | ' + p.interventions.join(SCHOOL_STAFF.SEP));
        });
      } catch (e) {
        try { removeMemberAs_(head.email, p.email); } catch (e2) { console.warn(e2.message); }   // not half added
        throw e;
      }
      if (/WARNING/.test(said)) warning = ' Some documents could not be shared with them yet.';
      added.push(p.name);
    } catch (e) {
      if (entries.length === 1 && !(entry && entry.sheetRow)) throw e;
      errors.push({ row: Number(entry && entry.sheetRow) || i + 2, message: String(e && e.message ? e.message : e) });
    }
  });
  if (added.length) refreshAccessListQuietly_();
  return { added: added.length, errors: errors,
    message: added.length ? added.join(', ') + (added.length === 1 ? ' was' : ' were') + ' added to your school. You can choose them in Assign.' + warning : 'Nobody was added.' };
}

/** Someone of the head's own school, or an error. */
function ownSchoolPerson_(head, email) {
  email = normaliseEmail_(email);
  const p = schoolStaff_(head).find(function(x) { return x.email === email; });
  if (!p) throw new Error('This person is not in your school\'s list. Reload the page.');
  return p;
}

/** School heads: what a person of their own school looks after there. */
function setSchoolInterventions(email, interventions) {
  const head = requireSchoolHead_();
  const names = cleanInterventions_(interventions, schoolInterventions_());
  return withScriptLock_(function() {
    const p = ownSchoolPerson_(head, email);
    writeSchoolInterventions_(peopleSheet_(), memberMap_()[p.email].row, names);
    audit_(head.email, 'SET_SCHOOL_INTERVENTIONS', p.email, names.join(SCHOOL_STAFF.SEP));
    return { message: 'The interventions of ' + (p.name || p.email) + ' were saved.' };
  });
}

/** School heads: removes someone whom a head of the school added. Their sign-in ends. */
function removeSchoolStaff(email) {
  const head = requireSchoolHead_();
  const p = ownSchoolPerson_(head, email);
  if (p.source !== SCHOOL_STAFF.SOURCE) throw new Error('Only the DIET Administrator can remove ' + (p.name || p.email) + '.');
  if (readLetterItems_().some(function(x) { return isAssignment_(x.r) && normaliseEmail_(x.r[LC['Assignee Email']]) === p.email; })) {
    throw new Error((p.name || p.email) + ' still has a letter to act on. Reassign it first.');
  }
  const said = removeMemberAs_(head.email, p.email).message;
  refreshAccessListQuietly_();
  return { message: (p.name || p.email) + ' was removed from your school.' + (/WARNING/.test(said) ? ' Google Drive could not end all of their access; please tell the DIET Administrator.' : '') };
}

/** An intervention was renamed, or removed (newName ''): the schools' staff follow. The caller holds the lock. */
function followInterventionName_(oldName, newName) {
  const sh = db_().getSheetByName(APP.STAFF);
  if (!sh || sh.getLastRow() < 2 || sh.getMaxColumns() < PC.interventions) return;
  sh.getRange(2, PC.interventions, sh.getLastRow() - 1, 1).getValues().forEach(function(v, i) {
    const now = splitInterventions_(v[0]);
    if (!now.some(function(n) { return n.toLowerCase() === oldName.toLowerCase(); })) return;
    writeSchoolInterventions_(sh, i + 2, now.map(function(n) { return n.toLowerCase() === oldName.toLowerCase() ? newName : n; }).filter(Boolean));
  });
}
