/**
 * DIET Chamba WebSite - Assign, Reassign and Reply from the document lists (user, 24 Dec 2026)
 *
 * Who may, and to whom:
 *   Administrators, Publishers and the DIET Principal -> any coordinator ("office")
 *   The head of a school                              -> people of the same school ("school")
 *
 * The DIET Principal: group DIET, designation "Principal", also officiating or in-charge
 * (isHeadDesignation_, Offices.gs; user, 27 Dec 2026), no UDISE code.
 * A school head: in a school group (GSSS, GHS, GMS, CGPS, GPS) with a UDISE code. The directory keeps
 * one entry per school and no designation, so an entry without a designation counts as the head;
 * with one, it must be a head's (Principal, Headmaster, Head Teacher ...). The people of a school
 * are those in the Staff sheet or the DEO directory with the same UDISE code.
 *
 * An Office Head (Offices.gs) may do this for their whole office: a DIET head like the DIET
 * Principal, the head of a school, BPO or BEEO office for their own staff. In a school that has an
 * Office Head, only that head may. The items of a BPO or BEEO office are kept apart like a school's.
 *
 * A school's items stay out of the DIET office's diary and despatch registers and letterheads: every office
 * has its own registers (OfficeRegisters.gs).
 */

const ASSIGN = {
  SCHOOL_STAFF: 'School staff',     // Assignee Type: assigned by a school head
  SCHOOL_REPLY: 'School reply',     // a school head's reply, reviewed at DIET
  OFFICE_STAFF: 'Office staff',     // the same two for a BPO or BEEO office
  OFFICE_REPLY: 'Office reply',
  OWN_REPLY: 'Own reply',           // a reply by an office assigner, approved by themselves
  REPLY_ID: 'doc:',                 // item id of a reply that is not saved yet: 'doc:<document id>'
  REPLY_DAYS: 3,
  SCHOOL_HEAD: /\bprincipal\b|\bhead\s*-?\s*(master|mistress|teacher)\b|\bin-?\s?charge\b|\bhm\b|\bcht\b/i,
  NOT_HEAD: /\b(vice|deputy|asst|assistant)\b/i
};

/** A UDISE code as 11 digits (Excel drops the leading 0), or ''. */
function udiseKey_(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '');
  return d.length === 10 ? '0' + d : d.length === 11 ? d : '';
}

let ASSIGNERS_ = {};
/**
 * What this person may assign, or null: { mode: 'office' | 'school', any, udise, office }.
 * mode 'office' is the DIET office, 'school' any other office (office: its key, Offices.gs).
 * any: may reassign every letter of the office, not only the ones they assigned.
 */
function assignerFor_(email) {
  email = normaliseEmail_(email);
  if (!Object.prototype.hasOwnProperty.call(ASSIGNERS_, email)) ASSIGNERS_[email] = findAssigner_(email);
  return ASSIGNERS_[email];
}

function findAssigner_(email) {
  if (!email) return null;
  const role = getStaffRole_(email);
  if (role === 'Administrator') return { mode: 'office', any: true, udise: '', office: OFFICE.DIET };
  const head = officeHead_(email);
  if (head) {
    return head.office === OFFICE.DIET ? { mode: 'office', any: true, udise: '', office: OFFICE.DIET }
      : { mode: 'school', any: true, udise: /^SCHOOL:/.test(head.office) ? head.office.slice(7) : '', office: head.office };
  }
  const m = memberMap_()[email];
  const designation = m ? String(m.designation || '') : '';
  if (m && m.group === DIET_GROUP && !udiseKey_(m.udise) && isHeadDesignation_('DIET', designation)) {
    return { mode: 'office', any: true, udise: '', office: OFFICE.DIET };
  }
  if (role === 'Publisher') return { mode: 'office', any: false, udise: '', office: OFFICE.DIET };
  // A BPO or BEEO office without an Office Head, like a school without one: letters reach it too (Received.gs).
  if (m && (m.group === 'BPOs' || m.group === 'BEEOs')) {
    const p = getPeople_().find(function(x) { return x.email === email; });
    const key = officeKeyOf_(p);
    return key && !officeHasHead_(key) && headsBlockOffice_(p) ? { mode: 'school', any: false, udise: '', office: key } : null;
  }
  if (!m || (m.group !== WARDENS && DIRECTORY_SCHOOL_GROUPS.indexOf(m.group) === -1)) return null;   // a Warden: their hostel
  if (designation && !isHeadDesignation_(m.group, designation) &&
    (!ASSIGN.SCHOOL_HEAD.test(designation) || ASSIGN.NOT_HEAD.test(designation))) return null;
  const code = udiseKey_(m.udise || (personDetailSources_()[email] || {}).udise);
  const office = m.group === WARDENS ? hostelKey_(code) : 'SCHOOL:' + code;
  const udise = office.slice(7);
  return udise && !officeHasHead_(office) ? { mode: 'school', any: false, udise: udise, office: office } : null;
}

function requireAssigner_(me) {
  const by = assignerFor_(me.email);
  if (!by) throw new Error('Only administrators, publishers, the DIET Principal, Office Heads and school heads can do this.');
  return by;
}

/** The people an assigner can choose: [{ value, name, designation, email }]. */
function assigneesFor_(by, me) {
  if (by.mode === 'office') {
    return getCoordinators_().filter(function(c) { return isValidEmail_(normaliseEmail_(c.email)); })
      .map(function(c) { return { value: c.name, name: c.name, designation: c.designation, email: normaliseEmail_(c.email) }; });
  }
  // With two charges (Charges.gs) the staff of the block office and of its head's own school work for both (user, 27 Dec 2026).
  const charges = chargesOf_(me.email);
  const offices = charges.length > 1 && charges.some(function(c) { return c.office === by.office; }) ? charges : [by];
  return getPeople_().filter(function(p) {
    return offices.some(function(o) { return o.udise ? p.group !== WARDENS && udiseKey_(p.udise) === o.udise : officeKeyOf_(p) === o.office; });
  }).filter(function(p) {
    return p.email !== me.email && isValidEmail_(p.email);
  }).map(function(p) { return { value: p.email, name: p.name || p.email, designation: p.designation, email: p.email, interventions: p.interventions }; });
}

/** The chosen person { name, email }, or a plain error. */
function findAssignee_(by, me, value) {
  value = String(value || '').trim().toLowerCase();
  if (by.mode === 'school') {
    const p = value && assigneesFor_(by, me).find(function(x) { return x.value === value; });
    if (!p) throw new Error('Choose a person of your own ' + (by.udise ? 'school.' : 'office.'));
    return p;
  }
  const c = findCoordinator_(value);
  if (!c) throw new Error('Choose the coordinator who must act on this letter.');
  const email = normaliseEmail_(c.email);
  if (!isValidEmail_(email)) throw new Error(c.name + ' has no email address in the Interventions list. Add it there first.');
  return { name: c.name, email: email };
}

/** True when this person can open the document now (its visible period counts for everyone but managers). */
function canOpenLetter_(me, d) {
  const now = Date.now();
  return canSeeDoc_(me, d) && (me.isManager || isHeadOf_(me.email, d.office) || ((!d.fromMs || now >= d.fromMs) && (!d.untilMs || now <= d.untilMs)));
}

function isSchoolItem_(r) {
  const type = String(r[LC['Assignee Type']]);
  return [ASSIGN.SCHOOL_STAFF, ASSIGN.SCHOOL_REPLY, ASSIGN.OFFICE_STAFF, ASSIGN.OFFICE_REPLY].indexOf(type) !== -1;
}

/** The office an item was assigned in: DIET, a school (its UDISE code) or a BPO or BEEO office (kept in "Block"). */
function itemOffice_(r) {
  if (!isSchoolItem_(r)) return OFFICE.DIET;
  const udise = udiseKey_(r[LC['UDISE Code']]);
  return udise ? 'SCHOOL:' + udise : String(r[LC['Block']] || '');
}

/** What newItemRow_ keeps of the assigner's office: { block, udise }. */
function itemOfficeCells_(by) {
  return { block: by.mode === 'school' && !by.udise ? by.office : '', udise: by.udise };
}

/** An unfinished letter that someone was asked to act on (not a new letter or a reply of one's own). */
function isAssignment_(r) {
  return !isDoneStatus_(r[LC['Status']]) &&
    [LETTERS.NEW_LETTER_TYPE, ASSIGN.OWN_REPLY, ASSIGN.SCHOOL_REPLY, ASSIGN.OFFICE_REPLY].indexOf(String(r[LC['Assignee Type']])) === -1;
}

/** True while an assigned letter has had no action reported on it. */
function canStillReassign_(r) {
  const status = String(r[LC['Status']]);
  return isAssignment_(r) && (isOpenStatus_(status) || status === DIARY.NOT_MINE);
}

/** Before action is reported: whoever assigned it, an Administrator or the DIET Principal. */
function canReassign_(r, me) {
  if (!canStillReassign_(r)) return false;
  const by = chargeOfItem_(me.email, r);
  if (!by) return false;
  return by.any || normaliseEmail_(r[LC['Assigned By']]) === me.email;
}

/** For the page: { mode, word, people: [{ value, name, designation, interventions }], second: the same for a second charge }, or null. */
function assignForClient_(me) {
  const all = chargesOf_(me.email).map(function(by) {
    return { mode: by.mode, word: by.mode === 'school' && !by.udise ? 'office' : 'school', people: assigneesFor_(by, me).map(function(p) {
      return { value: p.value, name: p.name, designation: p.designation, interventions: p.interventions || [] };
    }) };
  });
  if (all.length > 1) all[0].second = all[1];
  return all[0] || null;
}

/**
 * Staff area list: puts on each document who has it for action (d.assigned) and whose action on it is
 * finished (d.finished), for people who may
 * assign. A school head sees only what they assigned, an Office Head all of their office's. Returns whether this person may assign.
 */
function attachAssignments_(documents) {
  try {
    const me = letterUser_();
    if (!assignerFor_(me.email)) return false;
    const byDoc = {};
    readLetterItems_().forEach(function(x) {
      const r = x.r;
      const done = isDoneStatus_(r[LC['Status']]);
      // Also a reply of the office itself, while its signed copy is awaited: the letter is not done (user, 27 Dec 2026).
      const awaits = !!awaitedReply_(r);
      const by = chargeOfItem_(me.email, r);
      if (!(done || awaits || isAssignment_(r)) || !by) return;
      if (by.mode === 'school' && !by.any && normaliseEmail_(r[LC['Assigned By']]) !== me.email) return;
      const id = docKey_(me.email, r[LC['Document ID']], by.office);
      const lists = byDoc[id] = byDoc[id] || { assigned: [], finished: [] };
      lists[done ? 'finished' : 'assigned'].push({ id: String(r[LC['ID']]),
        coordinator: String(r[LC['Assignee Name']] || r[LC['Assignee Email']]), status: String(r[LC['Status']]), awaits: awaits,
        due: formatDay_(toDate_(r[LC['Due Date']])), overdue: isOverdue_(r), canReassign: canReassign_(r, me),
        // Approved, but a letter written on it is not issued yet: only by when, not which letter.
        toIssue: done ? despatchForItem_(r, {}, me).filter(function(x) { return !x.issued && !x.unsigned; })
          .map(function(x) { return { issueBy: x.issueBy, late: x.late }; }) : [] });
    });
    documents.forEach(function(d) {
      const lists = byDoc[d.id];
      if (lists && lists.assigned.length) d.assigned = lists.assigned;
      if (lists && lists.finished.length) d.finished = lists.finished;
    });
    return true;
  } catch (e) {
    console.warn('Assignments not read: ' + e.message);
    return false;
  }
}

/**
 * Gives an assigned letter to someone else, before its action is reported (also one that came
 * back as "Not my subject"). The history stays with the letter; whoever assigned it still reviews.
 * payload: { itemId, coordinator (value from assigneesFor_), dueDate 'yyyy-mm-dd' (empty: unchanged), note }
 */
function reassignLetter(payload) {
  const me = letterUser_();
  payload = payload || {};
  const item = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(payload.itemId); });
  const by = (item && chargeOfItem_(me.email, item.r)) || requireAssigner_(me);
  const note = clean_(payload.note, 1000);
  const person = findAssignee_(by, me, payload.coordinator);
  const due = payload.dueDate ? parseDueDate_(payload.dueDate) : null;
  const sh = lettersSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let r, oldEmail, oldName, wasNotMine;
  try {
    const items = readLetterItems_();
    const found = items.find(function(x) { return String(x.r[LC['ID']]) === String(payload.itemId); });
    if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
    r = found.r;
    if (!canReassign_(r, me)) {
      throw new Error('This letter cannot be reassigned: its action is already reported, or someone else assigned it.');
    }
    oldEmail = normaliseEmail_(r[LC['Assignee Email']]);
    oldName = String(r[LC['Assignee Name']] || oldEmail);
    wasNotMine = String(r[LC['Status']]) === DIARY.NOT_MINE;
    if (person.email === oldEmail && !wasNotMine) throw new Error('This letter is already with ' + person.name + '.');
    const other = items.find(function(x) {
      return x !== found && String(x.r[LC['Document ID']]) === String(r[LC['Document ID']]) && isAssignment_(x.r) &&
        normaliseEmail_(x.r[LC['Assignee Email']]) === person.email;
    });
    if (other) throw new Error('This letter is already with ' + person.name + ' for action.');
    r[LC['Assignee Email']] = person.email;
    r[LC['Assignee Name']] = clean_(person.name, 200);
    r[LC['Status']] = 'Assigned';
    r[LC['Notified']] = '';
    r[LC['Last Reminder']] = '';
    if (due) r[LC['Due Date']] = due;
    addHistory_(r, me.email, person.email === oldEmail ? 'Marked to ' + person.name + ' again'
      : 'Reassigned from ' + oldName + ' to ' + person.name, note);
    writeLetterItem_(sh, found.row, r);
    const entry = diaryByDoc_(by.office)[String(r[LC['Document ID']])];
    if (entry) diarySheet_().getRange(entry.row, YC['Marked To'] + 1).setValue(clean_(person.name, 200));
    audit_(me.email, 'LETTER_REASSIGNED', String(payload.itemId), oldName + ' -> ' + person.name);
  } finally {
    releaseLock_(lock);
  }
  const doc = documentsById_()[String(r[LC['Document ID']])] || {};
  if (by.mode === 'school' && person.email !== oldEmail) dropLetterShare_(doc.id, oldEmail);
  const share = shareDocWith_(doc, [person.email]);
  const dueNow = toDate_(r[LC['Due Date']]);
  const sent = sendLetterMail_(person.email, 'Action needed' + (dueNow ? ' by ' + formatDay_(dueNow) : '') + ': ' + (doc.title || 'letter'),
    'A letter has been assigned to you for action.\n\n' + letterSummary_(doc, r) + (note ? '\nNote from ' + me.email + ': ' + note + '\n' : '') +
    '\nSign in, press "To do" and then "Reply" to report the action taken and upload the letter(s) you wrote.');
  markNotified_(r[LC['ID']], sent);
  // Whoever sent it back as "Not my subject" already knows.
  if (!wasNotMine) {
    sendLetterMail_(oldEmail, 'No longer with you: ' + (doc.title || 'letter'),
      'This letter has been given to ' + person.name + ' for action. You need not act on it.\n\n' + letterSummary_(doc, r));
  }
  refreshAccessListFor_(person.email);
  return { message: 'Assigned to ' + person.name + (dueNow ? ', due ' + formatDay_(dueNow) : '') + '.' +
    (sent ? '' : ' The email could not be sent today; it goes out with tomorrow morning\'s summary.') + share };
}

/**
 * An office's letter was given to someone else: the earlier person's file access ends, unless the
 * document is shown to them anyway. (DIET's own coordinators keep it, as before.)
 */
function dropLetterShare_(docId, email) {
  try {
    LETTER_HOLDERS_MEMO_ = null;
    const r = db_().getSheetByName(APP.SHEET).getDataRange().getValues().find(function(x) { return String(x[0]) === String(docId); });
    if (r) reshareRow_(r, [email]);
  } catch (e) { console.warn('Earlier access not ended: ' + e.message); }
}

/* ---- Reply from a document list, also when the letter is not assigned to the person ---- */

function isReplyId_(itemId) { return String(itemId || '').indexOf(ASSIGN.REPLY_ID) === 0; }

/**
 * The item a reply belongs to: the person's own open item on that letter, or a new one that is not
 * saved yet (row 0). The office approves its own replies; a school head's goes to the Publisher or
 * Administrator who uploaded the letter, else to the first Administrator.
 */
function replyItem_(me, itemId) {
  const key = String(itemId).slice(ASSIGN.REPLY_ID.length);
  const by = assignerOn_(me, key);
  const doc = documentsById_()[docOfKey_(key)];
  if (!doc) throw new Error('That document no longer exists.');
  if (!canOpenLetter_(me, doc)) throw new Error('You can only reply to letters that you can open yourself.');
  const mine = readLetterItems_().find(function(x) {
    return docKey_(me.email, x.r[LC['Document ID']], itemOffice_(x.r)) === key && normaliseEmail_(x.r[LC['Assignee Email']]) === me.email &&
      isOpenStatus_(x.r[LC['Status']]);
  });
  if (mine) return mine;
  let reviewer = me.email;
  // On a document of their own office a head's reply is theirs to approve; otherwise DIET reviews it.
  if (by.mode === 'school' && !(by.any && doc.office === by.office)) {
    const all = letterReviewers_();
    const rev = all.find(function(x) { return x.email === normaliseEmail_(doc.uploadedBy); }) ||
      all.find(function(x) { return x.role === 'Administrator'; });
    if (!rev) throw new Error('There is no administrator to send the reply to.');
    reviewer = rev.email;
  }
  const due = startOfToday_();
  due.setDate(due.getDate() + ASSIGN.REPLY_DAYS);
  const id = Utilities.getUuid();
  const cells = itemOfficeCells_(by);
  return { row: 0, r: newItemRow_(id, '', id, doc.id, me.email, peopleNames_()[me.email] || me.email,
    by.mode !== 'school' ? ASSIGN.OWN_REPLY : by.udise ? ASSIGN.SCHOOL_REPLY : ASSIGN.OFFICE_REPLY, cells.block, cells.udise, reviewer, due) };
}

/** Saves the reply's item, just before its letters are saved (submitLetterAction). */
function startReply_(me, itemId) {
  const sh = lettersSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const item = replyItem_(me, itemId);
    if (!item.row) {
      appendTextRow_(sh, item.r);
      item.row = sh.getLastRow();
    }
    return item;
  } finally {
    releaseLock_(lock);
  }
}

/**
 * After an office reply: takes the letter off everyone who still had to act on it, so their
 * reminders stop, and tells them (user, 25 Dec 2026). The history stays. Only items this person
 * may reassign: a letter whose action is already reported keeps waiting for its review.
 * replied: the reply's own item. Returns a sentence for the message. Never throws: the reply is saved.
 */
function unassignForReply_(me, replied) {
  const docId = String(replied[LC['Document ID']]);
  const freed = [];
  try {
    const by = assignerFor_(me.email);
    if (!by || by.mode !== 'office') return '';
    const who = peopleNames_()[me.email] || me.email;
    const sh = lettersSheet_();
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      readLetterItems_().forEach(function(x) {
        const r = x.r;
        if (String(r[LC['Document ID']]) !== docId || String(r[LC['ID']]) === String(replied[LC['ID']]) || !canReassign_(r, me)) return;
        r[LC['Status']] = 'Unassigned';
        addHistory_(r, me.email, 'Unassigned from ' + String(r[LC['Assignee Name']] || r[LC['Assignee Email']]) + ': ' + who + ' replied to the letter', '');
        writeLetterItem_(sh, x.row, r);
        freed.push(r);
        audit_(me.email, 'LETTER_UNASSIGNED', String(r[LC['ID']]), String(r[LC['Assignee Name']]) + ' | replied by ' + who);
      });
    } finally {
      releaseLock_(lock);
    }
    if (!freed.length) return '';
    const doc = documentsById_()[docId] || {};
    freed.forEach(function(r) {
      const to = normaliseEmail_(r[LC['Assignee Email']]);
      if (to !== me.email) sendLetterMail_(to, 'No longer with you: ' + (doc.title || 'letter'),
        who + ' has replied to this letter. It is no longer assigned to you, and you need not act on it.\n\n' + letterSummary_(doc, r));
    });
    return ' The letter is no longer assigned to ' + freed.map(function(r) { return String(r[LC['Assignee Name']] || r[LC['Assignee Email']]); }).join(', ') + '.';
  } catch (e) {
    console.error('Not unassigned after the reply: ' + e.message);
    return ' WARNING: the letter could not be taken off the coordinator (' + e.message + '). It is still with them.';
  }
}
