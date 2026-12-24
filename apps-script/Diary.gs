/**
 * DIET Chamba WebSite - diary register and receipt checks (HP Office Manual 2011, 11.2)
 *
 * Diary: when a received letter is sent to a coordinator for action ("Track a letter"), it is
 * entered once in the sheet "Diary Register" with its diary number, the date and mode of
 * receipt, and the letter's own number, date and sender. The office still keeps its diary by
 * hand, so the number is TYPED as given in the office diary (user, 19 Dec 2026); the website
 * never numbers letters itself. Time-bound and D.O. letters are marked as the separate register
 * (11.2.1: "a separate diary register ... for important and time bound communications and D.O. letters").
 *
 * Receipt checks (11.2.2 (1)): the coordinator (who does the dealing assistant's work) can report
 *   - "Not my subject": the letter goes back to whoever marked it, to mark it to someone else;
 *   - "Enclosure missing", "Not signed", "Not legible": recorded on the letter (shown until the
 *     action is reported) and the person who marked it is told, so the sender can be asked.
 */

const DIARY = {
  SHEET: 'Diary Register',
  HEADERS: ['Diary No.', 'Register', 'Year', 'Received On', 'Mode', 'Document ID', 'Serial No.', 'Letter No.',
    'Letter Dated', 'From', 'Subject', 'Item ID', 'Marked To', 'Entered By', 'Entered At'],
  REGISTERS: { GENERAL: 'General', SEPARATE: 'Time-bound / D.O.' },
  MODES: ['Email', 'Post', 'By hand', 'Drive inbox', 'Fax', 'Other'],
  PROBLEMS: ['Not my subject', 'Enclosure missing', 'Not signed', 'Not legible'],
  NOT_MINE: 'Not my subject',       // item status while it waits to be marked to someone else
  // The office's Diary Clerk and Dispatch Clerk (see clerks_ below). They type the diary and
  // despatch numbers and record the issue of approved letters.
  DIARY_CLERK: /diary/i,                 // Staff designation (or intervention name) of the Diary Clerk
  DESPATCH_CLERK: /despatch|dispatch/i,  // ... of the Dispatch Clerk
  MAX_LIST: 300
};

const YC = {};
DIARY.HEADERS.forEach(function(h, i) { YC[h] = i; });

/**
 * The Diary Clerk(s) and the Dispatch Clerk(s): { diary: [{ name, email }], despatch: [...] }.
 * (user, 20 Dec 2026: "ask to send email to Diary Clerk, who will issue Diary number ... when action
 * is taken send mail to Dispatch Clerk who will issue dispatch number").
 * The coordinator of an intervention named "Diary" (or "Dispatch" / "Despatch") in the Interventions
 * sheet, and anyone in Staff whose Designation has that word. "Diary and Dispatch" is both.
 */
let CLERKS_ = null;
function clerks_() {
  if (CLERKS_) return CLERKS_;
  const pick = function(re) {
    const seen = {};
    const out = [];
    const add = function(email, name) {
      const e = normaliseEmail_(email);
      if (!isValidEmail_(e) || seen[e]) return;
      seen[e] = true;
      out.push({ email: e, name: String(name || '').trim() || e });
    };
    // The coordinator of the intervention "Diary" / "Dispatch" (how the office set them up, 20 Dec 2026) ...
    getInterventions_().filter(function(x) { return re.test(x.name); })
      .forEach(function(x) { add(x.email, x.coordinator); });
    // ... and anyone in Staff whose designation says so.
    let map = {};
    try { map = memberMap_(); } catch (e) { map = {}; }
    Object.keys(map).forEach(function(e) { if (re.test(map[e].designation || '')) add(e, map[e].name); });
    return out;
  };
  CLERKS_ = { diary: pick(DIARY.DIARY_CLERK), despatch: pick(DIARY.DESPATCH_CLERK) };
  return CLERKS_;
}

/** Emails of the Diary and Dispatch Clerks together (both keep the two registers). */
function diaryClerks_() {
  const c = clerks_();
  const seen = {};
  return c.diary.concat(c.despatch).map(function(p) { return p.email; })
    .filter(function(e) { if (seen[e]) return false; seen[e] = true; return true; });
}

/** Emails of the Diary Clerk(s) only, or of the Dispatch Clerk(s) only. */
function diaryClerkEmails_() { return clerks_().diary.map(function(p) { return p.email; }); }
function despatchClerkEmails_() { return clerks_().despatch.map(function(p) { return p.email; }); }

/** "Name (email), Name (email)" for messages. */
function clerkNames_(list) {
  return list.map(function(p) { return p.name === p.email ? p.email : p.name + ' (' + p.email + ')'; }).join(', ');
}

function isDiaryClerk_(email) {
  return diaryClerks_().indexOf(normaliseEmail_(email)) !== -1;
}

function diarySheet_() {
  return ensureSheet_(db_(), DIARY.SHEET, DIARY.HEADERS);
}

let DIARY_BY_DOC_ = null;
function diaryByDoc_() {
  if (!DIARY_BY_DOC_) {
    DIARY_BY_DOC_ = {};
    const sh = diarySheet_();
    const last = sh.getLastRow();
    if (last >= 2) {
      sh.getRange(2, 1, last - 1, DIARY.HEADERS.length).getValues().forEach(function(r, i) {
        if (r[YC['Document ID']]) DIARY_BY_DOC_[String(r[YC['Document ID']])] = { row: i + 2, r: r };
      });
    }
  }
  return DIARY_BY_DOC_;
}

/** A diary or despatch number as typed: trimmed, at most 60 characters. */
function typedNumber_(value) {
  return clean_(value, 60).replace(/^(no\.?|dy\.?\s*no\.?|diary\s*no\.?)\s*/i, '').trim();
}

/** Throws when another letter in the same register already has this number. */
function checkDiaryNumberFree_(no, docId) {
  if (!no) return;
  const by = diaryByDoc_();
  const clash = Object.keys(by).find(function(k) {
    return k !== String(docId) && String(by[k].r[YC['Diary No.']]).toLowerCase() === no.toLowerCase();
  });
  if (clash) throw new Error('Diary No. ' + no + ' is already given to "' + by[clash].r[YC['Subject']] + '". Check the number in the office diary.');
}

/**
 * Enters a received letter in the diary once (call while holding the script lock).
 * info: { diaryNo (typed from the office diary, may be blank), receivedOn 'yyyy-mm-dd', mode,
 *         isDo (D.O. letter), priority, itemId, markedTo, by }.
 * A letter already in the diary keeps its entry; a number typed later fills a blank one.
 * Returns the diary number ('' if none was typed).
 */
function diariseLetter_(doc, info) {
  DIARY_BY_DOC_ = null;
  const typed = typedNumber_(info.diaryNo);
  checkDiaryNumberFree_(typed, doc.id);
  const have = diaryByDoc_()[doc.id];
  if (have) {
    // Entered at upload (for the Diary Clerk) and now sent for action: fill in what was blank.
    const sh = diarySheet_();
    if (info.itemId && !String(have.r[YC['Item ID']])) sh.getRange(have.row, YC['Item ID'] + 1).setValue(info.itemId);
    if (info.markedTo && !String(have.r[YC['Marked To']])) sh.getRange(have.row, YC['Marked To'] + 1).setValue(clean_(info.markedTo, 200));
    if (typed && !String(have.r[YC['Diary No.']])) {
      sh.getRange(have.row, YC['Diary No.'] + 1).setNumberFormat('@').setValue(typed);
      return typed;
    }
    return String(have.r[YC['Diary No.']]);
  }
  const tz = Session.getScriptTimeZone();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(info.receivedOn || '')) ? new Date(info.receivedOn + 'T12:00:00') : new Date();
  if (day.getTime() > Date.now() + 86400000) throw new Error('The date of receipt cannot be in the future.');
  const year = Utilities.formatDate(day, tz, 'yyyy');
  const separate = !!info.isDo || letterPriority_(info.priority) === 'Time-bound';
  const no = typed;
  const row = DIARY.HEADERS.map(function() { return ''; });
  row[YC['Diary No.']] = no;
  row[YC['Register']] = separate ? DIARY.REGISTERS.SEPARATE : DIARY.REGISTERS.GENERAL;
  row[YC['Year']] = year;
  row[YC['Received On']] = day;
  row[YC['Mode']] = DIARY.MODES.indexOf(String(info.mode)) !== -1 ? String(info.mode) : '';
  row[YC['Document ID']] = doc.id;
  row[YC['Serial No.']] = String(doc.serial || '');
  row[YC['Letter No.']] = clean_(doc.referenceNumber, 100);
  row[YC['Letter Dated']] = doc.issueDate || '';
  row[YC['From']] = clean_(doc.sender, 300);
  row[YC['Subject']] = clean_(doc.title, 300);
  row[YC['Item ID']] = info.itemId || '';
  row[YC['Marked To']] = clean_(info.markedTo, 200);
  row[YC['Entered By']] = info.by;
  row[YC['Entered At']] = new Date();
  appendTextRow_(diarySheet_(), row);
  DIARY_BY_DOC_ = null;
  return no;
}

function diaryEntryForClient_(x) {
  const tz = Session.getScriptTimeZone();
  const r = x.r;
  const d = toDate_(r[YC['Received On']]);
  return {
    no: String(r[YC['Diary No.']]),
    register: String(r[YC['Register']]),
    receivedOn: d ? Utilities.formatDate(d, tz, 'dd MMM yyyy') : '',
    mode: String(r[YC['Mode']]),
    docId: String(r[YC['Document ID']]),
    serial: String(r[YC['Serial No.']]),
    letterNo: String(r[YC['Letter No.']]),
    dated: String(r[YC['Letter Dated']]),
    from: String(r[YC['From']]),
    subject: String(r[YC['Subject']]),
    markedTo: String(r[YC['Marked To']]),
    by: String(r[YC['Entered By']])
  };
}

function diaryForDoc_(docId) {
  const x = diaryByDoc_()[String(docId)];
  return x ? diaryEntryForClient_(x) : null;
}

/** The diary for Publishers and Administrators, newest first. */
function diaryRegisterForClient_() {
  const by = diaryByDoc_();
  return Object.keys(by).map(function(k) { return by[k]; })
    .sort(function(a, b) { return b.row - a.row; })
    .slice(0, DIARY.MAX_LIST)
    .map(diaryEntryForClient_);
}

/**
 * The coordinator reports a problem found on receipt. problem: one of DIARY.PROBLEMS.
 * "Not my subject" sends the letter back to whoever marked it; the others are recorded.
 */
function reportReceiptProblem(itemId, problem, note) {
  const me = letterUser_();
  problem = String(problem || '');
  if (DIARY.PROBLEMS.indexOf(problem) === -1) throw new Error('Choose what is wrong with the letter.');
  note = clean_(note, 500);
  if (problem === DIARY.NOT_MINE && !note) throw new Error('Write whose subject it is, if you know, or why it is not yours.');
  const sh = lettersSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let r;
  try {
    const found = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(itemId); });
    if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
    r = found.r;
    if (normaliseEmail_(r[LC['Assignee Email']]) !== me.email && !me.isAdmin) throw new Error('Only the coordinator the letter is marked to can report this.');
    if (!isOpenStatus_(r[LC['Status']])) throw new Error('This letter is not waiting for your action.');
    if (problem === DIARY.NOT_MINE) {
      r[LC['Status']] = DIARY.NOT_MINE;
    } else {
      const list = String(r[LC['Receipt Issue']] || '').split(/;\s*/).filter(Boolean)
        .filter(function(x) { return x.indexOf(problem) !== 0; });
      list.push(problem + ' (' + formatDay_(new Date()) + ')');
      r[LC['Receipt Issue']] = list.join('; ');
    }
    addHistory_(r, me.email, 'Receipt check: ' + problem, note);
    writeLetterItem_(sh, found.row, r);
    audit_(me.email, 'LETTER_RECEIPT_CHECK', String(itemId), problem + (note ? ' | ' + note : ''));
  } finally {
    lock.releaseLock();
  }
  const doc = documentsById_()[String(r[LC['Document ID']])] || {};
  const who = String(r[LC['Assignee Name']] || me.email);
  const to = normaliseEmail_(r[LC['Assigned By']]);
  if (problem === DIARY.NOT_MINE) {
    sendLetterMail_(to, 'Not my subject: ' + (doc.title || 'letter'),
      who + ' says this letter is not their subject and has sent it back to you.\n\n' + letterSummary_(doc, r) +
      '\nThey wrote: ' + note + '\n\nOpen "My letters" (To review) and mark it to the right coordinator.');
    return { message: 'Sent back to ' + to + ' to mark it to the right person.' };
  }
  sendLetterMail_(to, problem + ': ' + (doc.title || 'letter'),
    who + ' checked this letter on receipt: ' + problem.toLowerCase() + '.' + (note ? '\n' + note : '') + '\n\n' + letterSummary_(doc, r) +
    '\nPlease ask the sender for ' + ({ 'Enclosure missing': 'the missing enclosure', 'Not signed': 'a signed copy',
      'Not legible': 'a legible copy' }[problem] || 'a correct copy') + ' (Office Manual 11.2.2).');
  return { message: 'Recorded: ' + problem.toLowerCase() + '. ' + to + ' has been told.' };
}

/**
 * Marks a letter that came back as "Not my subject" to a coordinator (the same one again, or
 * another). Only the person who marked it, or an Administrator.
 */
function remarkLetter(itemId, coordinator, note) {
  const me = letterUser_();
  note = clean_(note, 1000);
  const person = findCoordinator_(String(coordinator || '').trim());
  if (!person) throw new Error('Choose the coordinator to mark it to.');
  const email = normaliseEmail_(person.email);
  if (!isValidEmail_(email)) throw new Error(person.name + ' has no email address in the Interventions list. Add it there first.');
  const sh = lettersSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let r;
  try {
    const found = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(itemId); });
    if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
    r = found.r;
    if (!(normaliseEmail_(r[LC['Assigned By']]) === me.email || me.isAdmin)) throw new Error('Only the person who marked this letter can mark it again.');
    if (String(r[LC['Status']]) !== DIARY.NOT_MINE) throw new Error('This letter is not waiting to be marked again.');
    r[LC['Assignee Email']] = email;
    r[LC['Assignee Name']] = clean_(person.name, 200);
    r[LC['Status']] = 'Assigned';
    r[LC['Notified']] = '';
    addHistory_(r, me.email, 'Marked to ' + person.name, note);
    writeLetterItem_(sh, found.row, r);
    const entry = diaryByDoc_()[String(r[LC['Document ID']])];
    if (entry) diarySheet_().getRange(entry.row, YC['Marked To'] + 1).setValue(clean_(person.name, 200));
    audit_(me.email, 'LETTER_REMARKED', String(itemId), person.name);
  } finally {
    lock.releaseLock();
  }
  const doc = documentsById_()[String(r[LC['Document ID']])] || {};
  const share = shareDocWith_(doc, [email]);
  const due = toDate_(r[LC['Due Date']]);
  const sent = sendLetterMail_(email, 'Action needed' + (due ? ' by ' + formatDay_(due) : '') + ': ' + (doc.title || 'letter'),
    'A letter has been marked to you for action.\n\n' + letterSummary_(doc, r) + (note ? '\nNote from ' + me.email + ': ' + note + '\n' : '') +
    '\nOpen "My letters" and press "Report ATR" to report the action taken and upload the letter(s) you wrote.');
  markNotified_(r[LC['ID']], sent);
  refreshAccessListFor_(email);
  return { message: 'Marked to ' + person.name + '.' + share };
}

/**
 * The diary and despatch coordinator, Publishers and Administrators: type (or correct) the diary number of a letter already in
 * the diary, e.g. one sent for action before its number was known.
 */
function setDiaryNumber(docId, diaryNo) {
  const me = letterUser_();
  if (!me.isManager && !isDiaryClerk_(me.email)) throw new Error('Only the diary and despatch coordinator, or a Publisher, can enter diary numbers.');
  const no = typedNumber_(diaryNo);
  if (!no) throw new Error('Type the diary number from the office diary.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    DIARY_BY_DOC_ = null;
    const have = diaryByDoc_()[String(docId)];
    if (!have) throw new Error('This letter is not in the diary yet: it is entered when it is uploaded with "Email the Diary Clerk" ticked, or when it is sent for action.');
    checkDiaryNumberFree_(no, docId);
    diarySheet_().getRange(have.row, YC['Diary No.'] + 1).setNumberFormat('@').setValue(no);
    DIARY_BY_DOC_ = null;
    audit_(me.email, 'DIARY_NUMBER', String(docId), no);
  } finally {
    lock.releaseLock();
  }
  return { message: 'Diary No. ' + no + ' saved.' };
}

/**
 * Upload form, "Email the Diary Clerk for a diary number" ticked: the letter is entered in the
 * diary register without a number (so the clerk can press "Add diary no.") and the Diary Clerk
 * is emailed, with the letter attached when it is small enough. Returns a sentence for the
 * person uploading. Never throws: the upload already worked.
 * d: { id, title, referenceNumber, issueDate (Date or ''), sender }.
 */
function askDiaryNumber_(actor, d, blob) {
  const note = function(reason, text) {
    try { audit_(actor, 'EMAIL_DIARY_CLERK_NOT_SENT', d.id, reason); } catch (e) { /* ignore */ }
    return text;
  };
  try {
    const clerks = clerks_().diary;
    if (!clerks.length) {
      return note('no diary clerk', ' No email went to the Diary Clerk: no intervention is named "Diary" with a coordinator who has an email.');
    }
    const tz = Session.getScriptTimeZone();
    const dated = d.issueDate instanceof Date ? Utilities.formatDate(d.issueDate, tz, 'dd MMM yyyy') : String(d.issueDate || '');
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      diariseLetter_({ id: d.id, serial: '', referenceNumber: d.referenceNumber, issueDate: dated, sender: d.sender, title: d.title },
        { diaryNo: '', receivedOn: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), mode: '', by: actor });
    } finally {
      lock.releaseLock();
    }
    const to = clerks.map(function(p) { return p.email; }).filter(function(e) { return e !== normaliseEmail_(actor); });
    if (!to.length) return ' It is in the diary register; you are the Diary Clerk, so add its diary number there.';
    if (MailApp.getRemainingDailyQuota() < 5) {
      return note('daily quota', ' It is in the diary register, but the email to the Diary Clerk was not sent: the daily email limit is used up.');
    }
    const attach = blob && blob.getBytes().length <= COORDINATOR_MAIL_MAX_ATTACHMENT;
    const lines = [
      'A letter has been uploaded to the DIET Chamba website by ' + actor + ' and needs a diary number.',
      '',
      'Subject: ' + d.title
    ];
    if (d.referenceNumber) lines.push('Letter No.: ' + d.referenceNumber);
    if (dated) lines.push('Dated: ' + dated);
    if (d.sender) lines.push('From: ' + d.sender);
    lines.push('', attach ? 'The letter is attached.' : 'The file is too large to attach; open it in the staff area.',
      '', 'Enter it in the office diary, then open "My letters" > Diary register, press "Add diary no." next to it and type the number.',
      '', 'Staff area: ' + lettersLink_(), '', 'This is an automatic message from the DIET Chamba website.');
    const options = { name: 'DIET Chamba WebSite' };
    if (attach) options.attachments = [blob];
    MailApp.sendEmail(to.join(','), '[DIET Chamba] Diary number needed: ' + String(d.title).slice(0, 150), lines.join('\n'), options);
    // The same message is offered on WhatsApp to the person uploading (WhatsApp.gs).
    whatsAppNote_(to.join(','), 'Diary number needed: ' + String(d.title).slice(0, 150),
      lines.filter(function(l) { return !/^(The letter is attached|The file is too large|This is an automatic)/.test(l); }).join('\n'));
    audit_(actor, 'EMAIL_DIARY_CLERK', d.id, to.join(', '));
    return ' The Diary Clerk (' + clerkNames_(clerks.filter(function(p) { return to.indexOf(p.email) !== -1; })) + ') has been emailed for its diary number.';
  } catch (e) {
    console.error('Diary Clerk not emailed: ' + e.message);
    return note('error: ' + e.message, ' The email to the Diary Clerk could not be sent (' + e.message + ').');
  }
}
