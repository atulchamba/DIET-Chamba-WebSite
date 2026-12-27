/**
 * DIET Chamba WebSite - a school head adds the school's own staff (user, 27 Dec 2026)
 *
 * The head of a school (the one who may assign its letters, Assign.gs) enters a staff member and the
 * interventions that person looks after, one by one or from an Excel sheet. Nothing changes yet: the
 * request waits in the Administrator's To do. Approved, the person joins the school's group with the
 * school's UDISE code (addPerson) and can be chosen in Assign. The head can also ask to change the
 * interventions of someone who is already in the school's list.
 *
 * An intervention given here is for that school only (user, 27 Dec 2026): it is kept on the person's
 * own row, Staff sheet column M. The Interventions sheet, with DIET's coordinators, is not touched.
 *
 * A person's details live in the Staff sheet only, so the designation and WhatsApp number in the
 * "Staff Requests" sheet are emptied as soon as a request is approved, declined or taken back.
 */

const STAFF_REQUESTS = {
  SHEET: 'Staff Requests',
  HEADERS: ['Request ID', 'Requested At', 'Requested By', 'UDISE', 'Kind', 'Email', 'Name', 'Designation', 'Mobile',
    'Interventions', 'Status', 'Handled By', 'Handled At', 'Note'],
  ADD: 'Add',
  CHANGE: 'Interventions',   // someone already in the school's list: only their interventions change
  SEP: ' | ',                // between interventions in one cell: their names may have commas
  MAX_ROWS: 100,             // rows of one Excel sheet, and requests of one school waiting at a time
  SHOW_DAYS: 14              // how long the head sees a declined request
};
const RQ = {};
STAFF_REQUESTS.HEADERS.forEach(function(h, i) { RQ[h] = i; });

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

function staffRequestsSheet_() {
  return ensureSheet_(db_(), STAFF_REQUESTS.SHEET, STAFF_REQUESTS.HEADERS);
}

/** Every request: [{ row, r }]. */
function readStaffRequests_() {
  const n = STAFF_REQUESTS.HEADERS.length;
  let rows = snapRows_(STAFF_REQUESTS.SHEET, n);   // Snapshot.gs
  if (!rows) {
    const sh = db_().getSheetByName(STAFF_REQUESTS.SHEET);
    rows = sh && sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, n).getValues() : [];
  }
  return rows.map(function(r, i) { return { row: i + 2, r: r }; }).filter(function(x) { return x.r[0]; });
}

function isPendingRequest_(r) { return String(r[RQ['Status']]) === 'Pending'; }

function requestForClient_(r) {
  return { id: String(r[0]), kind: String(r[RQ['Kind']]), name: String(r[RQ['Name']]), email: String(r[RQ['Email']]),
    designation: String(r[RQ['Designation']]), mobile: String(r[RQ['Mobile']]),
    interventions: splitInterventions_(r[RQ['Interventions']]), status: String(r[RQ['Status']]),
    on: formatDay_(toDate_(r[RQ['Requested At']])), note: String(r[RQ['Note']]) };
}

/* ---------------- the head's page ---------------- */

/** For the Users' area of a school head: { school, interventions, staff, requests }, else null. */
function schoolStaffForClient_(email) {
  try {
    const head = schoolHead_(email);
    if (!head) return null;
    const since = Date.now() - STAFF_REQUESTS.SHOW_DAYS * 24 * 60 * 60 * 1000;
    return {
      school: head.school || officeName_(head.office),
      interventions: schoolInterventions_(),
      staff: getPeople_().filter(function(p) { return udiseKey_(p.udise) === head.udise && !p.role && p.email !== head.email; })
        .map(function(p) { return { name: p.name || p.email, email: p.email, designation: p.designation, mobile: p.mobile, interventions: p.interventions }; }),
      requests: readStaffRequests_().map(function(x) { return x.r; }).filter(function(r) {
        const at = toDate_(r[RQ['Handled At']]);
        return udiseKey_(r[RQ['UDISE']]) === head.udise &&
          (isPendingRequest_(r) || (String(r[RQ['Status']]) === 'Declined' && at && at.getTime() > since));
      }).map(requestForClient_).reverse()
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

/** One checked row of the Staff Requests sheet, or a plain error. ctx: { head, known, people, waiting: { email: true } } */
function newStaffRequest_(entry, ctx) {
  entry = entry && typeof entry === 'object' ? entry : {};
  const head = ctx.head;
  const email = normaliseEmail_(entry.email);
  if (!isValidEmail_(email)) throw new Error('Enter a valid email ID (for example name@gmail.com).');
  if (email === head.email) throw new Error('This is your own email ID.');
  if (ctx.waiting[email]) throw new Error('A request for ' + email + ' is already waiting for approval.');
  const interventions = cleanInterventions_(entry.interventions, ctx.known);
  const there = ctx.people[email];
  if (there) {
    if (there.role || udiseKey_(there.udise) !== head.udise) {
      throw new Error(email + ' is already in the website\'s Staff list, but not in your school. Please ask the DIET Administrator to correct it.');
    }
    if (interventions.slice().sort().join('|') === there.interventions.slice().sort().join('|')) {
      throw new Error((there.name || email) + ' is already in your school\'s list with these interventions.');
    }
    return staffRequestRow_(head, STAFF_REQUESTS.CHANGE, email, there.name || email, { designation: '', mobile: '' }, interventions);
  }
  const name = clean_(entry.name, 120);
  if (!name) throw new Error('Enter the person\'s name.');
  const d = cleanPersonDetails_({ designation: entry.designation, mobile: entry.mobile }, true);
  // With a head's designation the person would get the head's rights over the school's letters.
  if (isHeadDesignation_(head.group, d.designation) || (ASSIGN.SCHOOL_HEAD.test(d.designation) && !ASSIGN.NOT_HEAD.test(d.designation))) {
    throw new Error('"' + d.designation + '" is the designation of a head of school. Only the DIET Administrator can add a head.');
  }
  return staffRequestRow_(head, STAFF_REQUESTS.ADD, email, name, d, interventions);
}

function staffRequestRow_(head, kind, email, name, d, interventions) {
  return [Utilities.getUuid(), new Date(), head.email, head.udise, kind, email, name, d.designation, d.mobile,
    interventions.join(STAFF_REQUESTS.SEP), 'Pending', '', '', ''];
}

/**
 * School heads: ask for one or more staff members. entries: [{ name, designation, mobile, email,
 * interventions: [name], sheetRow }]. sheetRow: the row of an Excel sheet, for its error.
 * A single entry with a mistake is refused; of several, the right ones are sent.
 * Returns { message, sent, errors: [{ row, message }] }.
 */
function requestSchoolStaff(entries) {
  const head = requireSchoolHead_();
  if (!Array.isArray(entries) || !entries.length) throw new Error('There is nobody to add.');
  if (entries.length > STAFF_REQUESTS.MAX_ROWS) throw new Error('At most ' + STAFF_REQUESTS.MAX_ROWS + ' people at a time. Please split the sheet.');
  const known = schoolInterventions_();
  const rows = [];
  const errors = [];
  withScriptLock_(function() {
    const ctx = { head: head, known: known, people: {}, waiting: {} };
    getPeople_().forEach(function(p) { ctx.people[p.email] = p; });
    let count = 0;
    readStaffRequests_().filter(function(x) { return isPendingRequest_(x.r); }).forEach(function(x) {
      ctx.waiting[normaliseEmail_(x.r[RQ['Email']])] = true;
      if (udiseKey_(x.r[RQ['UDISE']]) === head.udise) count++;
    });
    entries.forEach(function(entry, i) {
      try {
        if (count + rows.length >= STAFF_REQUESTS.MAX_ROWS) throw new Error('Too many requests are waiting. Send the rest after they are approved.');
        const row = newStaffRequest_(entry, ctx);
        ctx.waiting[row[RQ['Email']]] = true;
        rows.push(row);
      } catch (e) {
        if (entries.length === 1) throw e;
        errors.push({ row: Number(entry && entry.sheetRow) || i + 2, message: String(e && e.message ? e.message : e) });
      }
    });
    const sh = staffRequestsSheet_();
    rows.forEach(function(r) { appendTextRow_(sh, r); });
    if (rows.length) audit_(head.email, 'REQUEST_SCHOOL_STAFF', head.udise, rows.map(function(r) { return r[RQ['Email']]; }).join(', '));
  });
  if (rows.length) {
    const school = head.school || officeName_(head.office);
    // The requests are saved and shown in To do already, so an email that cannot go is not an error.
    sendLetterMail_(websiteOwnerEmail_(), 'Staff of ' + school + ' to approve (' + rows.length + ')',
      head.name + ' of ' + school + ' (UDISE ' + head.udise + ') asks you to approve:\n\n' +
      rows.map(function(r) {
        return '- ' + r[RQ['Name']] + (r[RQ['Designation']] ? ', ' + r[RQ['Designation']] : '') + ' <' + r[RQ['Email']] + '>' +
          (r[RQ['Interventions']] ? '\n  Interventions: ' + splitInterventions_(r[RQ['Interventions']]).join(', ') : '');
      }).join('\n') + '\n\nSign in and press "To do" to approve or decline.');
  }
  const names = rows.length === 1 ? rows[0][RQ['Name']] : rows.length + ' staff members';
  return {
    sent: rows.length, errors: errors,
    message: rows.length ? 'Sent to the DIET Administrator for approval: ' + names + '.' + (errors.length ? ' ' + errors.length + ' not sent (see below).' : '')
      : 'Nothing was sent. Correct the rows below and try again.'
  };
}

/** School heads: take back a request that is still waiting. */
function cancelStaffRequest(requestId) {
  const head = requireSchoolHead_();
  return withScriptLock_(function() {
    const x = pendingStaffRequest_(requestId);
    if (udiseKey_(x.r[RQ['UDISE']]) !== head.udise) throw new Error('This request belongs to another school.');
    finishStaffRequest_(x, 'Taken back', head.email, '');
    audit_(head.email, 'CANCEL_STAFF_REQUEST', String(x.r[RQ['Email']]), head.udise);
    return { message: 'The request for ' + x.r[RQ['Name']] + ' was taken back.' };
  });
}

function pendingStaffRequest_(requestId) {
  const x = readStaffRequests_().find(function(q) { return String(q.r[0]) === String(requestId || ''); });
  if (!x) throw new Error('Request not found. Reload the page and try again.');
  if (!isPendingRequest_(x.r)) throw new Error('This request is already handled (' + x.r[RQ['Status']] + ').');
  return x;
}

/** Writes the result and empties the contact details, which stay in the Staff sheet only. The caller holds the lock. */
function finishStaffRequest_(x, status, actor, note) {
  const sh = staffRequestsSheet_();
  sh.getRange(x.row, RQ['Designation'] + 1, 1, 2).setValues([['', '']]);
  const cells = sh.getRange(x.row, RQ['Status'] + 1, 1, 4);
  cells.setNumberFormats([['@', '@', DATETIME_FORMAT, '@']]);
  cells.setValues([[status, actor, new Date(), note]]);
}

/* ---------------- the Administrator's To do ---------------- */

/** Requests waiting for an Administrator, oldest first, with the school and who asked. */
function staffRequestsToApprove_() {
  const waiting = readStaffRequests_().filter(function(x) { return isPendingRequest_(x.r); });
  if (!waiting.length) return [];
  const people = {};
  getPeople_().forEach(function(p) { people[p.email] = p; });
  return waiting.map(function(x) {
    const by = people[normaliseEmail_(x.r[RQ['Requested By']])] || {};
    const now = people[normaliseEmail_(x.r[RQ['Email']])];
    return Object.assign(requestForClient_(x.r), { by: by.name || String(x.r[RQ['Requested By']]), school: by.school || '',
      udise: String(x.r[RQ['UDISE']]), group: by.group || '', before: now ? now.interventions : [] });
  });
}

/** Administrators: the person joins the school (or their interventions change). */
function approveStaffRequest(requestId) {
  const actor = requireRole_(['Administrator']).email;
  const r = withScriptLock_(function() { return pendingStaffRequest_(requestId).r; });
  const email = normaliseEmail_(r[RQ['Email']]);
  const name = String(r[RQ['Name']]);
  const udise = udiseKey_(r[RQ['UDISE']]);
  const head = getPeople_().find(function(p) { return p.email === normaliseEmail_(r[RQ['Requested By']]); });
  if (!head || udiseKey_(head.udise) !== udise || DIRECTORY_SCHOOL_GROUPS.indexOf(head.group) === -1) {
    throw new Error('The person who asked is no longer in that school. Decline the request.');
  }
  const there = memberMap_()[email];
  let warning = '';
  if (!there && String(r[RQ['Kind']]) === STAFF_REQUESTS.CHANGE) throw new Error(name + ' is no longer in the Staff list. Decline the request.');
  if (!there) {
    // The same door as "Add a staff member"; it takes the lock itself, so this function must not hold it.
    const added = addPerson(email, head.group, name, head.block, { designation: r[RQ['Designation']], mobile: r[RQ['Mobile']], school: head.school, udise: udise });
    warning = (/\sWARNING:.*$/.exec(added.message) || [''])[0];
  }
  withScriptLock_(function() {
    const x = pendingStaffRequest_(requestId);
    const now = memberMap_()[email];
    // The UDISE code of someone a DEO entered is in the directory: getPeople_ knows it.
    const p = getPeople_().find(function(q) { return q.email === email; });
    if (!now || !p || p.role || udiseKey_(p.udise) !== udise) {
      throw new Error(email + ' is already in the Staff list, but not in this school. Correct it in Staff, or decline the request.');
    }
    const known = schoolInterventions_();
    const cell = peopleSheet_().getRange(now.row, PC.interventions);
    cell.setNumberFormat('@');
    cell.setValue(splitInterventions_(r[RQ['Interventions']]).filter(function(n) { return known.indexOf(n) !== -1; }).join(STAFF_REQUESTS.SEP));
    finishStaffRequest_(x, 'Approved', actor, '');
    audit_(actor, 'APPROVE_STAFF_REQUEST', email, udise + ' | ' + r[RQ['Interventions']]);
  });
  const change = String(r[RQ['Kind']]) === STAFF_REQUESTS.CHANGE;
  sendLetterMail_(head.email, 'Approved: ' + name, change
    ? 'The interventions of ' + name + ' in your school were changed as you asked.'
    : name + ' was added to your school\'s staff. You can now choose them when you press Assign on a letter. They sign in with ' + email + '.');
  return { message: (change ? 'The interventions of ' + name + ' were changed.' : name + ' was added to ' + (head.school || 'the school') + '.') + warning };
}

/** Administrators: nothing changes; the head is told why. */
function declineStaffRequest(requestId, reason) {
  const actor = requireRole_(['Administrator']).email;
  reason = clean_(reason, 300);
  const r = withScriptLock_(function() {
    const x = pendingStaffRequest_(requestId);
    finishStaffRequest_(x, 'Declined', actor, reason);
    audit_(actor, 'DECLINE_STAFF_REQUEST', String(x.r[RQ['Email']]), reason);
    return x.r;
  });
  sendLetterMail_(normaliseEmail_(r[RQ['Requested By']]), 'Not approved: ' + r[RQ['Name']],
    'Your request for ' + r[RQ['Name']] + ' was not approved by the DIET Administrator.' + (reason ? '\nReason: ' + reason : '') +
    '\n\nYou can correct it and send it again.');
  return { message: 'The request for ' + r[RQ['Name']] + ' was declined.' };
}

/**
 * An intervention was renamed, or removed (newName ''): the schools' staff and the waiting requests
 * follow. The caller holds the lock.
 */
function followInterventionName_(oldName, newName) {
  const change = function(v) {
    return splitInterventions_(v).map(function(n) { return n.toLowerCase() === oldName.toLowerCase() ? newName : n; }).filter(Boolean).join(STAFF_REQUESTS.SEP);
  };
  const column = function(sh, col) {
    if (!sh || sh.getLastRow() < 2 || sh.getMaxColumns() < col) return;
    sh.getRange(2, col, sh.getLastRow() - 1, 1).getValues().forEach(function(v, i) {
      const now = v[0] ? change(v[0]) : '';
      if (v[0] && now !== splitInterventions_(v[0]).join(STAFF_REQUESTS.SEP)) sh.getRange(i + 2, col).setNumberFormat('@').setValue(now);
    });
  };
  column(db_().getSheetByName(APP.STAFF), PC.interventions);
  column(db_().getSheetByName(STAFF_REQUESTS.SHEET), RQ['Interventions'] + 1);
}
