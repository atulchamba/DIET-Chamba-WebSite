/**
 * DIET Chamba WebSite - action on letters (a dak register that branches like a tree)
 *
 * A letter that "needs action" becomes a tracked item:
 *   Assigned  -> the person acts: writes what was done and uploads a reply or an Action Taken
 *                Report (ATR), and/or sends a follow-up letter down to block officers or schools
 *   Action taken -> whoever sent the letter reviews it: Close, or Return with a comment
 *   Returned  -> back to the same person, who acts again
 *   Closed / No reply -> finished. "No reply" is what a sender marks on a follow-up that was
 *                never answered, so the letter above it can go ahead.
 *
 * A follow-up letter makes one child item per recipient (Parent ID = the item it came from),
 * and every child works the same way, so the tree can grow as deep as needed:
 *   DIET -> coordinator -> 15 BEEOs -> the schools of each block -> ...
 *
 * The sheet "Letter Actions" in the website database holds every item. Letters, replies and
 * follow-ups are ordinary rows of the Documents sheet (Private unless someone publishes them),
 * filed in the letter's category folder and shared in Drive only with the people involved.
 */

const LETTERS = {
  SHEET: 'Letter Actions',
  HEADERS: ['ID', 'Parent ID', 'Root ID', 'Document ID', 'Assignee Email', 'Assignee Name',
    'Assignee Type', 'Block', 'UDISE Code', 'Assigned By', 'Assigned At', 'Due Date', 'Status',
    'Action Note', 'Reply Document ID', 'Action At', 'Review Comment', 'Reviewed By', 'Reviewed At',
    'Notified', 'Last Reminder', 'History'],
  OPEN: ['Assigned', 'Returned'],            // waiting for the assignee
  WAITING_REVIEW: 'Action taken',            // waiting for the sender
  DONE: ['Closed', 'No reply'],
  // Can an item's action be reported while its follow-ups are still open?
  //   'wait'    : no, until each follow-up is Closed or marked "No reply" by its sender
  //   'anytime' : yes; open follow-ups keep running
  //   'strict'  : no, and only Closed counts (only an Administrator can override)
  CHILD_RULE: 'wait',
  MAX_RECIPIENTS: 2000,
  REMIND_EVERY_DAYS: 3,
  DIGEST_FN: 'lettersDailyTick_',
  DIGEST_HOUR: 8                              // morning summary and reminders, script time zone
};

// Column numbers (0-based) of the Letter Actions sheet.
const LC = {};
LETTERS.HEADERS.forEach(function(h, i) { LC[h] = i; });

/* ------------------------------------------------------------------ */
/*  Reading and writing items                                         */
/* ------------------------------------------------------------------ */

function lettersSheet_() {
  const ss = db_();
  const sh = ensureSheet_(ss, LETTERS.SHEET, LETTERS.HEADERS);
  return sh;
}

function readLetterItems_() {
  const sh = lettersSheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, LETTERS.HEADERS.length).getValues()
    .map(function(r, i) { return { row: i + 2, r: r }; })
    .filter(function(x) { return x.r[LC['ID']]; });
}

function writeLetterItem_(sh, row, r) {
  const range = sh.getRange(row, 1, 1, LETTERS.HEADERS.length);
  range.setNumberFormats([r.map(function(v) { return v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@'; })]);
  range.setValues([r]);
}

function addHistory_(r, by, what, note) {
  let list = [];
  try { list = JSON.parse(String(r[LC['History']] || '[]')); } catch (e) { list = []; }
  list.push({ t: new Date().toISOString(), by: by, what: what, note: clean_(note, 300) });
  r[LC['History']] = JSON.stringify(list.slice(-40)).slice(0, 45000);
}

function isOpenStatus_(s) { return LETTERS.OPEN.indexOf(String(s)) !== -1; }
function isDoneStatus_(s) { return LETTERS.DONE.indexOf(String(s)) !== -1; }

function startOfToday_() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function parseDueDate_(value) {
  const s = String(value || '').trim();
  if (!s) throw new Error('Choose a due date.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Enter the due date as a date.');
  const d = new Date(s + 'T17:00:00');
  if (isNaN(d.getTime())) throw new Error('Enter a valid due date.');
  if (d.getTime() < startOfToday_().getTime()) throw new Error('The due date cannot be in the past.');
  return d;
}

function isOverdue_(r) {
  const due = toDate_(r[LC['Due Date']]);
  return isOpenStatus_(r[LC['Status']]) && !!due && due.getTime() < startOfToday_().getTime();
}

/** Who is signed in, with their role, groups and block (role may be ''). */
function letterUser_() {
  const email = currentUser_();
  if (!email) throw new Error('Please open the website, press "Log in" and sign in again.');
  const access = accessFor_(email);
  return {
    email: email,
    role: access.role,
    isManager: access.role === 'Administrator' || access.role === 'Publisher',
    isAdmin: access.role === 'Administrator',
    block: access.block || directoryBlockOf_(email),
    groups: access.groups
  };
}

/** The block of a BEEO or BPO from the DEO directory (DEOs have theirs in the access list). */
function directoryBlockOf_(email) {
  const target = normaliseEmail_(email);
  const hit = letterDirectory_().find(function(e) {
    return normaliseEmail_(e.email) === target && (e.group === 'BEEOs' || e.group === 'BPOs');
  });
  return hit ? hit.block : '';
}

/** Directory entries plus DEOs from the Members sheet, cached for this run. */
let LETTER_DIRECTORY_ = null;
function letterDirectory_() {
  if (LETTER_DIRECTORY_) return LETTER_DIRECTORY_;
  const list = [];
  if (PropertiesService.getScriptProperties().getProperty('DIRECTORY_ID')) {
    try {
      readDirectory_(directorySheet_()).forEach(function(e) {
        if (e.email && isValidEmail_(normaliseEmail_(e.email))) list.push(e);
      });
    } catch (err) { console.warn('Directory not read: ' + err.message); }
  }
  getMembersList_().forEach(function(m) {
    if (m.group !== 'DEOs' || !m.email) return;
    list.push({ group: 'DEOs', name: 'DEO ' + (m.block || ''), office: '', block: m.block, email: m.email, udise: '' });
  });
  LETTER_DIRECTORY_ = list;
  return list;
}

function documentsById_() {
  const map = {};
  getAllDocuments_().forEach(function(d) { map[d.id] = d; });
  return map;
}

/* ------------------------------------------------------------------ */
/*  1. Assign a letter (Publishers and Administrators)                 */
/* ------------------------------------------------------------------ */

/**
 * Marks a document as needing action by a coordinator (by default the letter's coordinator).
 * payload: { documentId, coordinator (name from the list, optional), dueDate 'yyyy-mm-dd', note }
 */
function assignLetter(payload) {
  const ctx = requireRole_(['Publisher', 'Administrator']);
  payload = payload || {};
  const docs = documentsById_();
  const doc = docs[String(payload.documentId || '')];
  if (!doc) throw new Error('That document no longer exists.');
  const due = parseDueDate_(payload.dueDate);

  let person = null;
  const chosen = String(payload.coordinator || '').trim() || doc.coordinator;
  if (chosen) person = findCoordinator_(chosen);
  if (!person) throw new Error('Choose the coordinator who must act on this letter.');
  const email = normaliseEmail_(person.email);
  if (!isValidEmail_(email)) {
    throw new Error(person.name + ' has no email address in the Interventions list. Add it there first.');
  }

  const sh = lettersSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let r;
  try {
    const already = readLetterItems_().find(function(x) {
      return !x.r[LC['Parent ID']] && String(x.r[LC['Document ID']]) === doc.id &&
        normaliseEmail_(x.r[LC['Assignee Email']]) === email && !isDoneStatus_(x.r[LC['Status']]);
    });
    if (already) throw new Error('This letter is already with ' + person.name + ' for action.');
    const id = Utilities.getUuid();
    r = newItemRow_(id, '', id, doc.id, email, person.name, 'Coordinator', '', '', ctx.email, due);
    addHistory_(r, ctx.email, 'Assigned', payload.note);
    if (String(payload.note || '').trim()) r[LC['Review Comment']] = clean_(payload.note, 1000);
    appendTextRow_(sh, r);
    audit_(ctx.email, 'ASSIGN_LETTER', doc.id, person.name + ' | due ' + formatDay_(due));
  } finally {
    lock.releaseLock();
  }

  const share = shareDocWith_(doc, [email]);
  const sent = sendLetterMail_(email,
    'Action needed by ' + formatDay_(due) + ': ' + doc.title,
    'A letter has been assigned to you for action.\n\n' + letterSummary_(doc, r) +
    (String(payload.note || '').trim() ? '\nNote from ' + ctx.email + ': ' + clean_(payload.note, 1000) + '\n' : '') +
    '\nOpen "My letters" to report the action taken, upload your reply or Action Taken Report, ' +
    'or send a follow-up letter to blocks or schools.');
  markNotified_(r[LC['ID']], sent);
  refreshAccessListQuietly_();
  return { message: 'Assigned to ' + person.name + ', due ' + formatDay_(due) + '.' +
    (sent ? ' An email has been sent.' : ' The email could not be sent today; it goes out with tomorrow morning\'s summary.') + share };
}

function newItemRow_(id, parentId, rootId, docId, email, name, type, block, udise, by, due) {
  const r = LETTERS.HEADERS.map(function() { return ''; });
  r[LC['ID']] = id;
  r[LC['Parent ID']] = parentId;
  r[LC['Root ID']] = rootId;
  r[LC['Document ID']] = docId;
  r[LC['Assignee Email']] = email;
  r[LC['Assignee Name']] = clean_(name, 200);
  r[LC['Assignee Type']] = type;
  r[LC['Block']] = block || '';
  r[LC['UDISE Code']] = udise || '';
  r[LC['Assigned By']] = by;
  r[LC['Assigned At']] = new Date();
  r[LC['Due Date']] = due;
  r[LC['Status']] = 'Assigned';
  r[LC['History']] = '[]';
  return r;
}

/* ------------------------------------------------------------------ */
/*  2. What a person sees                                              */
/* ------------------------------------------------------------------ */

/**
 * "My letters": letters assigned to me, letters I sent that wait for my review, and the whole
 * tree under each of them. Managers also get every item (for the tracker).
 */
function getMyLetters() {
  const me = letterUser_();
  const items = readLetterItems_().map(function(x) { return x.r; });
  const byId = {};
  items.forEach(function(r) { byId[String(r[LC['ID']])] = r; });

  // Items I may see: mine, sent by me, and everything below those.
  const visible = {};
  const children = {};
  items.forEach(function(r) {
    const p = String(r[LC['Parent ID']] || '');
    if (p) (children[p] = children[p] || []).push(String(r[LC['ID']]));
  });
  const addTree = function(id) {
    if (visible[id]) return;
    visible[id] = true;
    (children[id] || []).forEach(addTree);
  };
  items.forEach(function(r) {
    const id = String(r[LC['ID']]);
    if (me.isManager || normaliseEmail_(r[LC['Assignee Email']]) === me.email ||
        normaliseEmail_(r[LC['Assigned By']]) === me.email) addTree(id);
  });
  // Also show the parent of my own items, for context (title and sender only).
  const docs = documentsById_();
  const out = items.filter(function(r) { return visible[String(r[LC['ID']])]; })
    .map(function(r) { return itemForClient_(r, docs, children, byId, me); });
  return {
    email: me.email,
    isManager: me.isManager,
    isAdmin: me.isAdmin,
    block: me.block,
    childRule: LETTERS.CHILD_RULE,
    items: out,
    coordinators: me.isManager ? getCoordinators_().filter(function(c) { return c.email; })
      .map(function(c) { return { name: c.name, designation: c.designation }; }) : [],
    trackable: me.isManager ? Object.keys(docs).map(function(k) { return docs[k]; })
      .filter(function(d) { return !/^Reply: |^Follow-up: /.test(d.title); })
      .map(function(d) { return { id: d.id, title: d.title, coordinator: d.coordinator, reference: d.referenceNumber, issueDate: d.issueDate }; }) : []
  };
}

function itemForClient_(r, docs, children, byId, me) {
  const tz = Session.getScriptTimeZone();
  const doc = docs[String(r[LC['Document ID']])] || {};
  const reply = docs[String(r[LC['Reply Document ID']])] || null;
  const due = toDate_(r[LC['Due Date']]);
  const kids = (children[String(r[LC['ID']])] || []).map(function(id) { return byId[id]; }).filter(Boolean);
  let history = [];
  try { history = JSON.parse(String(r[LC['History']] || '[]')); } catch (e) { history = []; }
  const fmt = function(v) { const d = toDate_(v); return d ? Utilities.formatDate(d, tz, 'dd MMM yyyy') : ''; };
  const assignee = normaliseEmail_(r[LC['Assignee Email']]);
  const sender = normaliseEmail_(r[LC['Assigned By']]);
  return {
    id: String(r[LC['ID']]),
    parentId: String(r[LC['Parent ID']] || ''),
    rootId: String(r[LC['Root ID']] || ''),
    title: doc.title || '(document removed)',
    reference: doc.referenceNumber || '',
    category: doc.category || '',
    docUrl: doc.fileId ? 'https://drive.google.com/file/d/' + encodeURIComponent(doc.fileId) + '/view?authuser=' + encodeURIComponent(me.email) : '',
    assigneeEmail: assignee,
    assigneeName: String(r[LC['Assignee Name']] || ''),
    assigneeType: String(r[LC['Assignee Type']] || ''),
    block: String(r[LC['Block']] || ''),
    udise: String(r[LC['UDISE Code']] || ''),
    assignedBy: sender,
    assignedAt: fmt(r[LC['Assigned At']]),
    dueIso: due ? Utilities.formatDate(due, tz, 'yyyy-MM-dd') : '',
    due: fmt(r[LC['Due Date']]),
    status: String(r[LC['Status']] || ''),
    overdue: isOverdue_(r),
    note: String(r[LC['Action Note']] || ''),
    actionAt: fmt(r[LC['Action At']]),
    replyTitle: reply ? reply.title : '',
    replyUrl: reply && reply.fileId ? 'https://drive.google.com/file/d/' + encodeURIComponent(reply.fileId) + '/view?authuser=' + encodeURIComponent(me.email) : '',
    reviewComment: String(r[LC['Review Comment']] || ''),
    reviewedAt: fmt(r[LC['Reviewed At']]),
    children: kids.length,
    childrenDone: kids.filter(function(k) { return isDoneStatus_(k[LC['Status']]); }).length,
    childrenOverdue: kids.filter(isOverdue_).length,
    mine: assignee === me.email,
    canAct: (assignee === me.email || me.isAdmin) && isOpenStatus_(r[LC['Status']]),
    canReview: (sender === me.email || me.isAdmin) && String(r[LC['Status']]) === LETTERS.WAITING_REVIEW,
    canRecord: (sender === me.email || me.isAdmin) && isOpenStatus_(r[LC['Status']]),
    canDrop: (sender === me.email || me.isAdmin) && !isDoneStatus_(r[LC['Status']]) && !!r[LC['Parent ID']],
    history: history.slice(-12)
  };
}

/* ------------------------------------------------------------------ */
/*  3. Report the action taken                                         */
/* ------------------------------------------------------------------ */

/**
 * payload: { itemId, note, file: { data (base64), fileName, mimeType } (optional), onBehalf }
 * The assignee reports their own action. The sender may record a reply received on paper or
 * by WhatsApp for someone who cannot sign in (onBehalf), which closes it straight away.
 */
function submitLetterAction(payload) {
  const me = letterUser_();
  payload = payload || {};
  const note = clean_(payload.note, 2000);
  if (!note) throw new Error('Write briefly what action was taken.');
  const sh = lettersSheet_();
  const found = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(payload.itemId); });
  if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
  const r = found.r;
  const assignee = normaliseEmail_(r[LC['Assignee Email']]);
  const sender = normaliseEmail_(r[LC['Assigned By']]);
  const onBehalf = !!payload.onBehalf;
  if (onBehalf ? !(sender === me.email || me.isAdmin) : !(assignee === me.email || me.isAdmin)) {
    throw new Error('Only the person this letter was sent to can report action on it.');
  }
  if (!isOpenStatus_(r[LC['Status']])) throw new Error('Action on this letter has already been reported.');
  checkChildrenForAction_(String(r[LC['ID']]), me);

  const docs = documentsById_();
  const doc = docs[String(r[LC['Document ID']])] || {};
  let replyId = '';
  let share = '';
  if (payload.file && payload.file.data) {
    const who = String(r[LC['Assignee Name']] || assignee);
    const saved = saveLetterFile_(payload.file, {
      title: 'Reply: ' + (doc.title || 'letter') + ' (' + who + ')',
      description: note, category: doc.category, intervention: doc.intervention,
      sender: who, addressedTo: sender, referenceNumber: '', actor: me.email
    });
    replyId = saved.id;
    share = shareFileIdWith_(saved.fileId, [sender]);
  } else if (!onBehalf && String(r[LC['Assignee Type']]) === 'Coordinator' && !payload.noFile) {
    throw new Error('Attach your reply or Action Taken Report, or tick "No file to attach".');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const fresh = sh.getRange(found.row, 1, 1, LETTERS.HEADERS.length).getValues()[0];
    if (!isOpenStatus_(fresh[LC['Status']])) throw new Error('Action on this letter has already been reported.');
    fresh[LC['Action Note']] = note;
    if (replyId) fresh[LC['Reply Document ID']] = replyId;
    fresh[LC['Action At']] = new Date();
    if (onBehalf) {
      fresh[LC['Status']] = 'Closed';
      fresh[LC['Reviewed By']] = me.email;
      fresh[LC['Reviewed At']] = new Date();
      addHistory_(fresh, me.email, 'Reply recorded by sender and closed', note);
    } else {
      fresh[LC['Status']] = LETTERS.WAITING_REVIEW;
      addHistory_(fresh, me.email, 'Action taken', note);
    }
    writeLetterItem_(sh, found.row, fresh);
    audit_(me.email, onBehalf ? 'LETTER_REPLY_RECORDED' : 'LETTER_ACTION_TAKEN', String(r[LC['ID']]), clean_(note, 200));
  } finally {
    lock.releaseLock();
  }

  if (!onBehalf) {
    sendLetterMail_(sender, 'Action taken: ' + (doc.title || 'letter'),
      (r[LC['Assignee Name']] || assignee) + ' has reported action on a letter you sent.\n\n' +
      letterSummary_(doc, r) + '\nAction taken: ' + note + '\n' +
      (replyId ? 'A reply / Action Taken Report is attached in "My letters".\n' : '') +
      '\nOpen "My letters" to Close it, or Return it with a comment.');
  }
  return { message: onBehalf ? 'Reply recorded and closed.' : 'Action reported. ' + sender + ' has been told and will review it.' + share };
}

/** Stops an action report while follow-ups are still open, depending on LETTERS.CHILD_RULE. */
function checkChildrenForAction_(itemId, me) {
  if (LETTERS.CHILD_RULE === 'anytime') return;
  const kids = readLetterItems_().map(function(x) { return x.r; })
    .filter(function(k) { return String(k[LC['Parent ID']]) === itemId; });
  const blocking = kids.filter(function(k) {
    const s = String(k[LC['Status']]);
    return LETTERS.CHILD_RULE === 'strict' ? s !== 'Closed' : !isDoneStatus_(s);
  });
  if (!blocking.length) return;
  if (LETTERS.CHILD_RULE === 'strict' && me.isAdmin) return;
  const names = blocking.slice(0, 5).map(function(k) { return k[LC['Assignee Name']] || k[LC['Assignee Email']]; });
  throw new Error(blocking.length + ' follow-up letter(s) are still open (' + names.join(', ') +
    (blocking.length > 5 ? ' and more' : '') + '). Close them first' +
    (LETTERS.CHILD_RULE === 'wait' ? ', or mark the ones that never replied as "No reply".' : '.'));
}

/* ------------------------------------------------------------------ */
/*  4. Review: Close, Return, or No reply                              */
/* ------------------------------------------------------------------ */

/** decision: 'close' | 'return' | 'noreply'. A comment is needed to return. */
function reviewLetterAction(itemId, decision, comment) {
  const me = letterUser_();
  comment = clean_(comment, 1000);
  decision = String(decision || '');
  if (['close', 'return', 'noreply'].indexOf(decision) === -1) throw new Error('Unknown choice.');
  if (decision === 'return' && !comment) throw new Error('Write what more is needed before returning it.');
  const sh = lettersSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let r;
  try {
    const found = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(itemId); });
    if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
    r = found.r;
    const sender = normaliseEmail_(r[LC['Assigned By']]);
    if (!(sender === me.email || me.isAdmin)) throw new Error('Only the person who sent this letter can review it.');
    const status = String(r[LC['Status']]);
    if (decision === 'noreply') {
      if (!r[LC['Parent ID']]) throw new Error('"No reply" is only for follow-up letters.');
      if (isDoneStatus_(status)) throw new Error('This letter is already finished.');
      r[LC['Status']] = 'No reply';
    } else {
      if (status !== LETTERS.WAITING_REVIEW) throw new Error('There is no reported action to review yet.');
      r[LC['Status']] = decision === 'close' ? 'Closed' : 'Returned';
    }
    r[LC['Review Comment']] = comment;
    r[LC['Reviewed By']] = me.email;
    r[LC['Reviewed At']] = new Date();
    addHistory_(r, me.email, r[LC['Status']], comment);
    writeLetterItem_(sh, found.row, r);
    audit_(me.email, 'LETTER_' + decision.toUpperCase(), String(itemId), comment);
  } finally {
    lock.releaseLock();
  }

  const doc = documentsById_()[String(r[LC['Document ID']])] || {};
  const to = normaliseEmail_(r[LC['Assignee Email']]);
  if (decision === 'return') {
    sendLetterMail_(to, 'Returned for more action: ' + (doc.title || 'letter'),
      'Your reported action on this letter was returned by ' + me.email + '.\n\n' + letterSummary_(doc, r) +
      '\nWhat is needed: ' + comment + '\n\nOpen "My letters" to report again.');
  } else if (decision === 'close' && String(r[LC['Assignee Type']]) === 'Coordinator') {
    sendLetterMail_(to, 'Closed: ' + (doc.title || 'letter'),
      'The action you reported on this letter has been accepted and closed by ' + me.email + '.\n\n' +
      letterSummary_(doc, r) + (comment ? '\nComment: ' + comment + '\n' : ''));
  }
  const word = { close: 'Closed', 'return': 'Returned to ' + (r[LC['Assignee Name']] || to), noreply: 'Marked "No reply"' }[decision];
  return { message: word + '.' };
}

/* ------------------------------------------------------------------ */
/*  5. Follow-up letters down the tree                                 */
/* ------------------------------------------------------------------ */

/**
 * Who this person may send a follow-up letter to. Coordinators and staff: every block officer
 * and school. Block officers: the schools (and other officers) of their own block.
 */
function getLetterRecipients(itemId) {
  const me = letterUser_();
  const found = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(itemId); });
  if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
  const isAssignee = normaliseEmail_(found.r[LC['Assignee Email']]) === me.email;
  if (!(isAssignee || me.isAdmin)) throw new Error('Only the person this letter was sent to can send follow-ups.');
  const blockOnly = isBlockOfficer_(me) && !me.role;
  const list = letterDirectory_().filter(function(e) {
    if (normaliseEmail_(e.email) === me.email) return false;
    return !blockOnly || String(e.block).toLowerCase() === String(me.block).toLowerCase();
  }).map(function(e) {
    return { email: normaliseEmail_(e.email), name: e.name, office: e.office, group: e.group, block: e.block, udise: e.udise };
  });
  return { recipients: list, blocks: getBlocks_(), myBlock: blockOnly ? me.block : '',
           groups: ['DEOs', 'BEEOs', 'BPOs'].concat(DIRECTORY_SCHOOL_GROUPS) };
}

function isBlockOfficer_(me) {
  return me.groups.indexOf('DEOs') !== -1 || !!directoryBlockOf_(me.email);
}

/**
 * payload: { itemId, title, referenceNumber, note, dueDate, recipients: [emails],
 *            file: { data, fileName, mimeType } }
 * Saves the follow-up letter once and makes one tracked item per recipient.
 */
function sendFollowUpLetter(payload) {
  const me = letterUser_();
  payload = payload || {};
  const found = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(payload.itemId); });
  if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
  const parent = found.r;
  if (!(normaliseEmail_(parent[LC['Assignee Email']]) === me.email || me.isAdmin)) {
    throw new Error('Only the person this letter was sent to can send follow-ups.');
  }
  if (!isOpenStatus_(parent[LC['Status']])) {
    throw new Error('You have already reported action on this letter. Follow-ups can be sent while it is still with you.');
  }
  const due = parseDueDate_(payload.dueDate);
  const parentDue = toDate_(parent[LC['Due Date']]);
  const title = clean_(payload.title, 400);
  if (!title) throw new Error('Enter the subject of the follow-up letter.');
  if (!payload.file || !payload.file.data) throw new Error('Attach the follow-up letter.');

  // Only people from the list this person may write to.
  const allowed = {};
  getLetterRecipients(payload.itemId).recipients.forEach(function(e) { allowed[e.email] = e; });
  const wanted = Array.from(new Set((payload.recipients || []).map(normaliseEmail_).filter(Boolean)));
  if (!wanted.length) throw new Error('Choose at least one recipient.');
  if (wanted.length > LETTERS.MAX_RECIPIENTS) throw new Error('Choose at most ' + LETTERS.MAX_RECIPIENTS + ' recipients at a time.');
  const bad = wanted.filter(function(e) { return !allowed[e]; });
  if (bad.length) throw new Error('These are not in your list of block officers and schools: ' + shortList_(bad));

  const docs = documentsById_();
  const parentDoc = docs[String(parent[LC['Document ID']])] || {};
  const groupsNamed = Array.from(new Set(wanted.map(function(e) { return allowed[e].group; })));
  const saved = saveLetterFile_(payload.file, {
    title: 'Follow-up: ' + title,
    description: clean_(payload.note, 1500) || ('Follow-up to: ' + (parentDoc.title || '')),
    category: parentDoc.category, intervention: parentDoc.intervention,
    sender: String(parent[LC['Assignee Name']] || me.email), addressedTo: groupsNamed.join(', ') +
      ' (' + wanted.length + ')', referenceNumber: clean_(payload.referenceNumber, 100), actor: me.email
  });

  const sh = lettersSheet_();
  const rootId = String(parent[LC['Root ID']] || parent[LC['ID']]);
  const rows = wanted.map(function(e) {
    const p = allowed[e];
    const type = DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) !== -1 ? 'School (' + p.group + ')' : p.group.replace(/s$/, '');
    const name = p.group === 'DEOs' ? p.name : [p.name, p.office].filter(Boolean).join(', ');
    const r = newItemRow_(Utilities.getUuid(), String(parent[LC['ID']]), rootId, saved.id, e, name, type,
      p.block, p.udise, me.email, due);
    addHistory_(r, me.email, 'Assigned (follow-up)', payload.note);
    return r;
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    let start = sh.getLastRow() + 1;
    if (start + rows.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 200);
    const range = sh.getRange(start, 1, rows.length, LETTERS.HEADERS.length);
    range.setNumberFormats(rows.map(function(r) { return r.map(function(v) { return v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@'; }); }));
    range.setValues(rows);
    const pr = sh.getRange(found.row, 1, 1, LETTERS.HEADERS.length).getValues()[0];
    addHistory_(pr, me.email, 'Follow-up sent to ' + wanted.length, title);
    writeLetterItem_(sh, found.row, pr);
    audit_(me.email, 'LETTER_FOLLOW_UP', String(parent[LC['ID']]), title + ' -> ' + wanted.length + ' recipient(s)');
  } finally {
    lock.releaseLock();
  }

  const share = shareFileIdWith_(saved.fileId, wanted);
  refreshAccessListQuietly_();
  const lateNote = parentDue && due.getTime() > parentDue.getTime()
    ? ' Note: their due date is after your own (' + formatDay_(parentDue) + ').' : '';
  return { message: 'Follow-up sent to ' + wanted.length + ' recipient(s), due ' + formatDay_(due) +
    '. They will see it in "My letters" and get it in tomorrow morning\'s email summary.' + lateNote + share };
}

/* ------------------------------------------------------------------ */
/*  Files                                                              */
/* ------------------------------------------------------------------ */

/** Saves an uploaded reply or follow-up letter as a Private document in the letter's category. */
function saveLetterFile_(f, meta) {
  const bytes = Utilities.base64Decode(String(f.data));
  if (bytes.length > APP.MAX_FILE_BYTES) throw new Error('File exceeds the 10 MB upload limit.');
  const fileName = safeFileName_(f.fileName || 'letter');
  const mime = validateFileType_(fileName, f.mimeType, bytes);
  const storedName = composeFileName_(meta.title.slice(0, 70), fileName);
  const categories = getCategories_();
  const category = categories.find(function(c) { return c === meta.category; }) || miscellaneousCategory_();
  const file = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).createFile(Utilities.newBlob(bytes, mime, storedName));
  let saved = false;
  try {
    applyDocumentAccess_(file, 'Private', 'Published', [], category);
    describeDriveFile_(file, { title: meta.title, category: category, referenceNumber: meta.referenceNumber,
      issueDate: new Date(), sender: meta.sender, addressedTo: meta.addressedTo, intervention: meta.intervention || '' });
    const id = Utilities.getUuid();
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const docSheet = db_().getSheetByName(APP.SHEET);
      ensureExtraColumns_(docSheet);
      appendTextRow_(docSheet, [id, clean_(meta.title, 500), category, meta.referenceNumber || '', new Date(),
        clean_(meta.description, 1500), storedName, mime, file.getId(), 'Private', 'Published', meta.actor,
        new Date(), '', '', '', '', '', clean_(meta.addressedTo, 300), clean_(meta.sender, 300),
        meta.intervention || '', '', '', '', '', '']);
      saved = true;
      audit_(meta.actor, 'UPLOAD_LETTER_FILE', id, storedName);
    } finally {
      lock.releaseLock();
    }
    return { id: id, fileId: file.getId() };
  } finally {
    if (!saved) { try { file.setTrashed(true); } catch (e) { /* ignore */ } }
  }
}

function shareDocWith_(doc, emails) {
  if (!doc || !doc.fileId || doc.visibility === 'Public' && doc.status === 'Published') return '';
  return shareFileIdWith_(doc.fileId, emails);
}

/** Gives view access in Drive; returns '' or a warning naming who could not be added. */
function shareFileIdWith_(fileId, emails) {
  const list = (emails || []).map(normaliseEmail_).filter(Boolean);
  if (!fileId || !list.length) return '';
  const failed = [];
  let file;
  try { file = DriveApp.getFileById(fileId); } catch (e) { return ' WARNING: the file could not be shared (' + e.message + ').'; }
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100);
    try { file.addViewers(part); }
    catch (e) { part.forEach(function(x) { try { file.addViewer(x); } catch (err) { failed.push(x); } }); }
  }
  return failed.length
    ? ' WARNING: Google Drive could not share the file with ' + shortList_(failed) + ' (Drive needs a Google account).' : '';
}

/* ------------------------------------------------------------------ */
/*  Email: instant notices, morning summary and reminders              */
/* ------------------------------------------------------------------ */

function formatDay_(d) {
  return d ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd MMM yyyy') : '';
}

function letterSummary_(doc, r) {
  return 'Letter: ' + (doc.title || '') + '\n' +
    (doc.referenceNumber ? 'Reference: ' + doc.referenceNumber + '\n' : '') +
    'Due by: ' + formatDay_(toDate_(r[LC['Due Date']])) + '\n';
}

function lettersLink_() {
  let url = '';
  try { url = signinUrl_(); } catch (e) { url = ''; }
  return url || LOGIN_URL;
}

/** Sends one email if the day's quota allows; returns true when sent. Never throws. */
function sendLetterMail_(to, subject, body) {
  try {
    if (!to || MailApp.getRemainingDailyQuota() < 5) return false;
    MailApp.sendEmail(to, '[DIET Chamba] ' + subject,
      body + '\n\nSign in to the staff area: ' + lettersLink_() +
      '\n\nThis is an automatic message from the DIET Chamba website.');
    return true;
  } catch (e) {
    console.warn('Letter email to ' + to + ' not sent: ' + e.message);
    return false;
  }
}

function markNotified_(itemId, sent) {
  if (!sent) return;
  const found = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(itemId); });
  if (!found) return;
  lettersSheet_().getRange(found.row, LC['Notified'] + 1).setNumberFormat('yyyy-mm-dd hh:mm:ss').setValue(new Date());
}

/**
 * Runs every morning: one email per person listing new letters that were not emailed yet and
 * open letters that are overdue (repeated every few days while still overdue).
 */
function lettersDailyTick_() {
  const sh = lettersSheet_();
  const items = readLetterItems_();
  if (!items.length) return;
  const docs = documentsById_();
  const now = new Date();
  const remindBefore = now.getTime() - (LETTERS.REMIND_EVERY_DAYS - 0.5) * 24 * 3600 * 1000;
  const perPerson = {};
  items.forEach(function(x) {
    const r = x.r;
    if (!isOpenStatus_(r[LC['Status']])) return;
    const to = normaliseEmail_(r[LC['Assignee Email']]);
    if (!to) return;
    const isNew = !r[LC['Notified']];
    const last = toDate_(r[LC['Last Reminder']]);
    const remind = isOverdue_(r) && (!last || last.getTime() < remindBefore);
    if (!isNew && !remind) return;
    const p = perPerson[to] = perPerson[to] || { fresh: [], late: [], rows: [] };
    const doc = docs[String(r[LC['Document ID']])] || {};
    const line = '- ' + (doc.title || 'Letter') + ' (from ' + r[LC['Assigned By']] + '), due ' + formatDay_(toDate_(r[LC['Due Date']]));
    (isNew ? p.fresh : p.late).push(line);
    p.rows.push({ row: x.row, isNew: isNew, remind: remind });
  });
  Object.keys(perPerson).forEach(function(to) {
    const p = perPerson[to];
    const subject = (p.fresh.length ? p.fresh.length + ' new letter(s) for action' : '') +
      (p.fresh.length && p.late.length ? ', ' : '') + (p.late.length ? p.late.length + ' overdue' : '');
    const sent = sendLetterMail_(to, subject,
      (p.fresh.length ? 'New letters for your action:\n' + p.fresh.join('\n') + '\n\n' : '') +
      (p.late.length ? 'Overdue - please report the action taken:\n' + p.late.join('\n') + '\n\n' : '') +
      'Open "My letters" in the staff area to view them and report the action taken.');
    if (!sent) return;   // quota used up: tried again tomorrow
    p.rows.forEach(function(x) {
      if (x.isNew) sh.getRange(x.row, LC['Notified'] + 1).setNumberFormat('yyyy-mm-dd hh:mm:ss').setValue(now);
      if (x.remind) sh.getRange(x.row, LC['Last Reminder'] + 1).setNumberFormat('yyyy-mm-dd hh:mm:ss').setValue(now);
    });
  });
}

/** Owner tools: installs the morning summary and overdue reminders. Safe to run again. */
function installLetterReminders() {
  requireRole_(['Administrator']);
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === LETTERS.DIGEST_FN) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(LETTERS.DIGEST_FN).timeBased().everyDays(1).atHour(LETTERS.DIGEST_HOUR).create();
  lettersSheet_();
  Logger.log('Letter reminders installed: every morning around ' + LETTERS.DIGEST_HOUR + ' AM.');
}

/** Emails of people with letters still to act on (they may sign in to the Staff area for them). */
function letterAssignees_() {
  const out = {};
  try {
    readLetterItems_().forEach(function(x) {
      if (isDoneStatus_(x.r[LC['Status']])) return;
      const e = normaliseEmail_(x.r[LC['Assignee Email']]);
      if (e) out[e] = true;
    });
  } catch (e) { console.warn('Letter assignees not read: ' + e.message); }
  return Object.keys(out);
}

/** Puts another HTML file of this project into a page (used for "My letters"). */
function include_(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}
