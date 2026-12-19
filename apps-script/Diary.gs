/**
 * DIET Chamba WebSite - diary register and receipt checks (HP Office Manual 2011, 11.2)
 *
 * Diary: when a received letter is sent to a coordinator for action ("Track a letter"), it is
 * entered once in the sheet "Diary Register" with the next diary number of the year, the date
 * and mode of receipt, and the letter's own number, date and sender. Time-bound letters and
 * D.O. letters go in a separate series (11.2.1: "a separate diary register ... for important
 * and time bound communications and D.O. letters"): general "12/2026", separate "T-3/2026".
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
  MAX_LIST: 300
};

const YC = {};
DIARY.HEADERS.forEach(function(h, i) { YC[h] = i; });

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

/**
 * Enters a received letter in the diary once (call while holding the script lock).
 * info: { receivedOn 'yyyy-mm-dd', mode, isDo (D.O. letter), priority, itemId, markedTo, by }.
 * Returns the diary number ("12/2026" or "T-3/2026"); an existing entry's number if there is one.
 */
function diariseLetter_(doc, info) {
  DIARY_BY_DOC_ = null;
  const have = diaryByDoc_()[doc.id];
  if (have) return String(have.r[YC['Diary No.']]);
  const tz = Session.getScriptTimeZone();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(info.receivedOn || '')) ? new Date(info.receivedOn + 'T12:00:00') : new Date();
  if (day.getTime() > Date.now() + 86400000) throw new Error('The date of receipt cannot be in the future.');
  const year = Utilities.formatDate(day, tz, 'yyyy');
  const separate = !!info.isDo || letterPriority_(info.priority) === 'Time-bound';
  const key = 'DIARY_LAST_' + (separate ? 'T' : 'G') + '_' + year;
  const props = PropertiesService.getScriptProperties();
  const n = (Number(props.getProperty(key)) || 0) + 1;
  props.setProperty(key, String(n));
  const no = (separate ? 'T-' : '') + n + '/' + year;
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
    '\nOpen "My letters" to report the action taken and upload the letter(s) you wrote.');
  markNotified_(r[LC['ID']], sent);
  refreshAccessListQuietly_();
  return { message: 'Marked to ' + person.name + '.' + share };
}
