/**
 * DIET Chamba WebSite - letters that wait for their signed copy (user, 27 Dec 2026).
 *
 * A letter made here question by question is printed or downloaded and signed on paper; nobody
 * approves it on the website. The first Print or Download records it: number in the list, subject,
 * recipients, date, writer, attachments, and a line in the despatch register. The PDF itself is NOT
 * kept, neither here nor in Google Drive: the document's file is a page that says so. Only an
 * Administrator can see the letter before it is signed, as an "Unsigned copy" that is made again from
 * its words and says so on every page (getUnsignedCopy). The writer then finds in To do:
 *   "Edit letter": the letter with all its answers, for the writer only (getUnsignedLetter). Printed
 *     again, it takes the place of the one before in the same record.
 *   "Upload signed letter": the signed copy and its despatch number, given together. Only then is
 *     there a letter to open, and the words kept for "Edit letter" are deleted.
 *
 * saveUnsigned_ is for a new letter and for a reply alike. A reply (recordReply) also adds a step to the
 * history of the letter that it answers. That letter stays with the person who replied until the signed
 * copy is here; only then does it go to whoever assigned it, to close (finishReply_). A head's own reply,
 * to a letter that nobody assigned, is done then (isHeadReply_, Assign.gs).
 */
const TO_SIGN = {
  SHEET: 'Letters To Sign',
  // Key: the same letter printed again after a change updates its record instead of making a second one.
  HEADERS: ['Document ID', 'Writer', 'Recorded At', 'Key', 'Number Prefix', 'Typed Number', 'Signed At', 'Signed By', 'Answers', 'Source', 'Item ID'],
  MAX: 45000,   // characters that fit in one cell
  REPLY: 'Reply made, signed copy awaited'   // the step in the history of the letter that is answered
};
const TS = {};
TO_SIGN.HEADERS.forEach(function(h, i) { TS[h] = i; });

function toSignRows_() {
  const rows = snapRows_(TO_SIGN.SHEET, TO_SIGN.HEADERS.length);
  if (rows) return rows;
  const sh = db_().getSheetByName(TO_SIGN.SHEET);   // made with the first letter
  return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, TO_SIGN.HEADERS.length).getValues() : [];
}

/** True for a letter "From me" or of a block office or school that was recorded here, signed or not: DIET never numbers it. */
function ownToSign_(id) {
  return toSignRows_().some(function(r) { return String(r[TS['Document ID']]) === String(id) && (!r[TS['Number Prefix']] || isOutside_(r)); });
}

/**
 * The letters whose signed copy is not here yet: { docId: { row, writer, key, prefix, number, own, office, file } }. own: no number.
 * office: the block office or school whose letter it is, else ''.
 * file: { id, name, mime } of a letter that was not written here ("Upload my own letter"), else null.
 */
function isOutside_(r) { return OUTSIDE_OFFICE.test(String(r[TS['Number Prefix']])); }   // a block office or school numbers its letters itself
function unsignedLetters_() {
  const out = {};
  toSignRows_().forEach(function(r, i) {
    if (!r[TS['Document ID']] || r[TS['Signed At']]) return;
    out[String(r[TS['Document ID']])] = { row: i + 2, writer: normaliseEmail_(r[TS['Writer']]), key: String(r[TS['Key']] || ''),
      prefix: isOutside_(r) ? '' : String(r[TS['Number Prefix']] || ''), number: String(r[TS['Typed Number']] || ''), own: !r[TS['Number Prefix']],
      office: isOutside_(r) ? String(r[TS['Number Prefix']]) : '',
      at: r[TS['Recorded At']], source: String(r[TS['Source']] || ''), answers: String(r[TS['Answers']] || ''), reply: !!r[TS['Item ID']], file: ownFile_(r[TS['Source']]) };
  });
  return out;
}

function ownFile_(source) {
  return String(source || '').indexOf('{"file":') === 0 ? JSON.parse(source).file : null;
}

const UNSIGNED_TEXT = 'This letter cannot be opened: its signed copy has not been uploaded yet.';

/**
 * Records a letter that was made here (makeLetterPdf), without the letter itself.
 * payload: { source, sourceSig (from makeLetterPdf: they prove what the letter says, so the PDF is not
 *   sent), key (one for each letter being written), addressedTo, category, linkedIds,
 *   answers (text: what the page needs to open the letter again; only its writer gets it back),
 *   enclosures: [{ id, title }] of its enclosures that stay }.
 * itemId: the "Letter Actions" item it answers, for the despatch register; '' for a new letter.
 * Returns { id, again (true: it was recorded before and is changed now), own }.
 */
function saveUnsigned_(me, payload, itemId) {
  const source = String(payload.source || '');
  if (!source || source.length > LETTER_SOURCES.MAX || String(payload.sourceSig || '') !== letterSourceSig_(source)) {
    throw new Error('The letter could not be recorded: make its PDF again.');
  }
  const p = JSON.parse(source).p;
  const own = OWN_LETTER.test(String(p.sender));
  if (own && p.sender !== (ownSender_(me.email) || {}).name) throw new Error('A letter “From me” can only be recorded by the person who wrote it.');
  const prefix = own || p.office ? '' : (LETTERS.SENDERS.find(function(x) { return x.name === p.sender; }) || LETTERS.SENDERS[0]).prefix;
  return Object.assign(putUnsigned_(me, payload, itemId, { kind: p.kind, subject: p.subject, dated: p.dated, priority: p.priority,
    number: own ? '' : clean_(p.referenceNumber, 100), prefix: prefix, office: p.office || '', source: function() { return source; } }), { own: own });
}

/** The letter of this person that waits under this key: its document's id, or ''. */
function unsignedByKey_(me, key) {
  const waiting = unsignedLetters_();
  return Object.keys(waiting).find(function(k) { return waiting[k].key === key && waiting[k].writer === me.email; }) || '';
}

/**
 * The record itself, for both kinds of letters. x: { kind, subject, dated 'yyyy-mm-dd', priority, number, prefix ('' for one
 * that DIET does not number), office (key of the block office or school whose letter it is, or ''; without both: no line in a despatch register), source() (what the column Source gets) }. Returns { id, again }.
 */
function putUnsigned_(me, payload, itemId, x) {
  const key = clean_(payload.key, 60);
  if (!key) throw new Error('The letter could not be recorded. Reload the page.');
  const answers = String(payload.answers || '');
  if (answers.length > TO_SIGN.MAX) throw new Error('This letter is too long to be kept for editing.');
  const linkedIds = checkLinkedIds_(me, payload.linkedIds);
  const who = peopleNames_()[me.email] || me.email;
  const prefix = x.prefix, number = x.number;
  const d = {
    title: clean_(x.subject, 400) || x.kind, sender: who, addressedTo: clean_(payload.addressedTo, 300),
    description: x.kind + ', written by ' + who + (linkedIds.length ? '. Attached: ' + linkedList_(linkedIds) : ''),
    category: getCategories_().find(function(c) { return c === String(payload.category || ''); }) || miscellaneousCategory_(),
    referenceNumber: number ? letterNumber_(prefix, number) : '',
    issueDate: /^\d{4}-\d{2}-\d{2}$/.test(x.dated) ? new Date(x.dated + 'T12:00:00') : new Date(),
    priority: letterPriority_(x.priority)
  };

  const waiting = unsignedLetters_();
  let id = unsignedByKey_(me, key);
  const again = !!id;
  const source = x.source();
  if (!again) {
    // Shown to its writer only, and like every document to their Office Head and DIET's role holders.
    const saved = saveLetterFile_({ data: Utilities.base64Encode(unsignedPage_().getBytes()), fileName: 'letter.pdf', mimeType: 'application/pdf' },
      Object.assign({ actor: me.email, status: 'Published', audience: [OFFICE.OWN], officeTo: me.email }, d));
    id = saved.id;
    withScriptLock_(function() {
      const sh = ensureSheet_(db_(), TO_SIGN.SHEET, TO_SIGN.HEADERS);
      const heads = sh.getRange(1, 1, 1, TO_SIGN.HEADERS.length);
      if (!heads.getValues()[0][TO_SIGN.HEADERS.length - 1]) heads.setValues([TO_SIGN.HEADERS]);   // made before the last columns
      appendTextRow_(sh, [id, me.email, new Date(), key, x.office || prefix, number, '', '', answers, source, String(itemId || '')]);
    });
    // A reply is numbered under the letter that it answers (4.1), once it is in its history (recordReply).
    if (!itemId) try { assignSerials_(db_().getSheetByName(APP.SHEET)); } catch (e) { console.warn('Serial not saved yet: ' + e.message); }
  } else {
    withScriptLock_(function() {
      const found = documentRow_(id);
      if (!found) throw new Error('That document no longer exists.');
      const set = documentCellSetter_(found);
      set(2, d.title); set(3, d.category); set(4, d.referenceNumber); set(5, d.issueDate); set(6, d.description); set(19, d.addressedTo);
      const sh = db_().getSheetByName(TO_SIGN.SHEET);
      sh.getRange(waiting[id].row, TS['Number Prefix'] + 1, 1, 2).setNumberFormat('@').setValues([[x.office || prefix, number]]);
      sh.getRange(waiting[id].row, TS['Answers'] + 1, 1, 2).setNumberFormat('@').setValues([[answers, source]]);
    });
    const keep = {};
    (Array.isArray(payload.enclosures) ? payload.enclosures : []).forEach(function(x) { keep[String(x.id)] = clean_(x.title, 300); });
    const docs = documentsById_();
    Object.keys(docs).filter(function(k) { return docs[k].enclosureOf === id && normaliseEmail_(docs[k].uploadedBy) === me.email; }).forEach(function(k) {
      if (!Object.prototype.hasOwnProperty.call(keep, k)) deleteDocument_(k, false);   // taken away since
      else if (keep[k] && keep[k] !== docs[k].title) withScriptLock_(function() { const f = documentRow_(k); if (f) documentCellSetter_(f)(2, keep[k]); });
    });
  }
  withScriptLock_(function() { registerUnsigned_(id, d, prefix || x.office, String(itemId || '')); });
  noteLetterForms_(me.email, id, source);   // LetterForm.gs
  forgetSaved_(function(r) { return String(r[SL['Key']]) === key && normaliseEmail_(r[SL['Writer']]) === me.email; });   // SavedLetters.gs
  audit_(me.email, again ? 'LETTER_TO_SIGN_CHANGED' : 'LETTER_TO_SIGN', id, d.title);
  return { id: id, again: again };
}

/** The page that stands in for the unsigned letter, in case anybody finds its file. */
function unsignedPage_() {
  return Utilities.newBlob('<html><body style="font-family:Arial;font-size:16pt"><p>The signed copy of this letter has not been uploaded yet.</p>' +
    '<p>The person who wrote it can upload it on the website: To do, “Upload signed letter”.</p></body></html>', 'text/html', 'letter.html').getAs('application/pdf');
}

/** The letter number: the office's prefix and the despatch number, unless the whole number was typed. */
function letterNumber_(prefix, no) {
  return no.toUpperCase().indexOf(prefix.toUpperCase()) === 0 ? no : prefix + no;
}

/** Its line in the despatch register, without a number: added, changed, or taken out for a letter "From me". prefix: DIET's or the DPO's, or an office key. Holding the lock. */
function registerUnsigned_(id, d, prefix, itemId) {
  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[id];
  if (!prefix) {
    if (entry) despatchSheet_().deleteRow(entry.row);
    DESPATCH_BY_DOC_ = null;
    return;
  }
  const now = new Date();
  const r = entry ? entry.r : DESPATCH.HEADERS.map(function() { return ''; });
  if (!entry) {
    r[DC['Document ID']] = id;
    r[DC['Allotted At']] = now;
    r[DC['Year']] = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy');
    r[DC['Item ID']] = itemId;
    r[DC['Serial No.']] = String((documentsById_()[id] || {}).serial || '');
  }
  r[DC['Office']] = prefix.replace(/-+$/, '');
  r[DC['Subject']] = clean_(d.title, 300);
  r[DC['Addressed To']] = d.addressedTo;
  r[DC['Reference No.']] = d.referenceNumber;
  r[DC['Priority']] = d.priority;
  r[DC['Issue By']] = issueByDate_(d.priority, toDate_(r[DC['Allotted At']]) || now);
  if (entry) writeDespatchRow_(entry); else appendTextRow_(despatchSheet_(), r);
  DESPATCH_BY_DOC_ = null;
}

/** A new letter was printed or downloaded: see saveUnsigned_. Its enclosure files follow with addEnclosure. */
function recordNewLetter(payload) {
  const saved = saveUnsigned_(letterUser_(), payload || {}, '');
  return { docId: saved.id, message: 'Recorded. When the letter is signed, open To do and press “Upload signed letter”.' };
}

/**
 * "Upload my own letter" (user, 27 Dec 2026): nobody approves it on the website, and like a letter written here it is
 * open to others only when its signed copy is uploaded. Its despatch number is not compulsory.
 * payload: { file: { data, fileName, mimeType } (left out when the letter is changed and its file is not), kind, subject,
 *   addressedTo, priority, category, linkedIds, enclosures, key, answers,
 *   signed: true when the file is the signed letter itself; then despatchNo ('' without one), issuedOn and office }.
 * The file waits in the owner's own folder (savedFolder_), where nobody with a role on the website can find it.
 */
function recordOwnLetter(payload) {
  const me = letterUser_();
  payload = payload || {};
  const kind = String(payload.kind || '');
  if (LETTERS.NEW_KINDS.indexOf(kind) === -1 && kind !== 'Other') throw new Error('Choose what kind of letter this is.');
  if (!clean_(payload.subject, 400) || !clean_(payload.addressedTo, 300)) throw new Error('Write the subject and whom the letter is addressed to.');
  const before = unsignedByKey_(me, clean_(payload.key, 60));
  const old = before ? unsignedLetters_()[before].file : null;
  const f = issueUpload_(payload.file, 'letter');
  if (!f && !old) throw new Error('Choose the letter\'s file.');
  if (payload.signed) ownNumber_(before, payload, me.email);   // a wrong number is told before anything is kept
  let made = '';
  let saved = null;
  try {
    saved = putUnsigned_(me, payload, '', { kind: kind, subject: payload.subject, dated: '', priority: payload.priority, number: '', prefix: '', source: function() {
      if (!f) return JSON.stringify({ file: old });
      made = savedFolder_().createFile(Utilities.newBlob(f.bytes, f.mime, f.fileName)).getId();
      return JSON.stringify({ file: { id: made, name: f.fileName, mime: f.mime } });
    } });
  } catch (e) {
    if (made) trashDriveFile_(made);
    throw e;
  }
  if (f && old) trashDriveFile_(old.id);
  if (!payload.signed) return { docId: saved.id, message: 'Kept in To do. When the letter is signed, press “Upload signed letter” there.' };
  const file = payload.file || (function() { const k = keptFile_(old); return { data: k.data, fileName: k.name, mimeType: k.mimeType }; })();
  return { docId: saved.id, signed: true, message: uploadSignedLetter({ documentId: saved.id, file: file, despatchNo: payload.despatchNo, issuedOn: payload.issuedOn, office: payload.office }).message };
}

/**
 * The number typed for an uploaded letter: { no, ref (as printed), prefix, issuedOn }. A number of the DIET or of the DPO
 * (it starts like theirs) goes in the despatch register, and must be free there; any other is only kept with the letter.
 * Written by somebody of a block office or school, every number goes in the register of that office: payload.office,
 * when the writer has two (else their own one). office is then its key.
 */
function ownNumber_(id, payload, writer) {
  const ref = typedNumber_(payload.despatchNo);
  const issuedOn = issueDay_(payload.issuedOn);
  const offices = outsideOffices_(writer);
  if (offices.length) {
    const office = offices.find(function(o) { return o === payload.office; }) || offices[0];
    DESPATCH_BY_DOC_ = null;
    if (ref) checkDespatchNo_(id, office, ref, issuedOn);
    return { no: ref, ref: ref, prefix: '', office: ref ? office : '', issuedOn: issuedOn };
  }
  const sender = LETTERS.SENDERS.find(function(x) { return ref.length > x.prefix.length && ref.toUpperCase().indexOf(x.prefix.toUpperCase()) === 0; });
  const out = { no: sender ? ref.slice(sender.prefix.length) : ref, ref: ref, prefix: sender ? sender.prefix : '', office: '', issuedOn: issuedOn };
  if (sender) {
    DESPATCH_BY_DOC_ = null;
    checkDespatchNo_(id, sender.prefix.replace(/-+$/, ''), out.no, issuedOn);
  }
  return out;
}

/** The file of an uploaded letter that waits for its signed copy, as the page gets it. */
function keptFile_(file) {
  return { data: Utilities.base64Encode(DriveApp.getFileById(file.id).getBlob().getBytes()), name: file.name, mimeType: file.mime };
}

/** "Edit letter" of an uploaded letter: its file. For its writer only. */
function getOwnLetterFile(documentId) {
  const letter = unsignedLetters_()[String(documentId || '')];
  if (!letter || !letter.file || letter.writer !== letterUser_().email) throw new Error('This letter cannot be edited any more. Reload the page.');
  return keptFile_(letter.file);
}

/** "Edit letter": what the page needs to open an unsigned letter again. For its writer only, Administrators not included. */
function getUnsignedLetter(documentId) {
  const me = letterUser_();
  const id = String(documentId || '');
  const letter = unsignedLetters_()[id];
  if (!letter) throw new Error('The signed copy of this letter is already here, so it cannot be edited. Reload the page.');
  if (letter.writer !== me.email) throw new Error('Only the person who wrote this letter can edit it.');
  const saved = savedLetter_(me.email, letter.key);   // changed since it was printed, with “Save”
  if (saved) return savedAnswer_(saved);
  const answers = String(db_().getSheetByName(TO_SIGN.SHEET).getRange(letter.row, TS['Answers'] + 1).getValue() || '');
  if (!answers) throw new Error('The words of this letter are not here any more. Please write it again.');
  const docs = documentsById_();
  return { docId: id, key: letter.key, answers: answers, upload: !!letter.file, enclosures: Object.keys(docs).filter(function(k) { return docs[k].enclosureOf === id; })
    .map(function(k) { return { id: k, title: docs[k].title, name: docs[k].fileName }; }) };
}

/**
 * "Upload signed letter": the signed copy and its despatch number, together.
 * payload: { documentId, file: { data, fileName, mimeType }, despatchNo and issuedOn 'yyyy-mm-dd' (not for a letter "From me"),
 *   office (an uploaded letter of somebody with two offices: whose number it is) }.
 * A letter that was not written here needs no despatch number (user, 27 Dec 2026).
 * For the person who wrote it, the diary and despatch coordinator, Publishers and Administrators, and for a letter
 * of a block office or school whoever keeps its registers.
 */
function uploadSignedLetter(payload) {
  const me = letterUser_();
  payload = payload || {};
  const id = String(payload.documentId || '');
  const letter = unsignedLetters_()[id];
  if (!letter) throw new Error('The signed copy of this letter is already here. Reload the page.');
  if (!(letter.writer === me.email || me.isManager || isDiaryClerk_(me.email) || (letter.office && keepsOffice_(me.email, letter.office)))) {
    throw new Error('Only the person who wrote the letter, the diary and despatch coordinator, or a Publisher, can upload its signed copy.');
  }
  const signed = issueUpload_(payload.file, 'signed letter');
  if (!signed) throw new Error('Choose the file of the signed letter (scan or photo).');
  let no = '', issuedOn = null, ref = '', line = letter.prefix || letter.office;   // line: whose despatch register it goes in, or ''
  if (letter.file) {
    const typed = ownNumber_(id, payload, letter.writer);
    no = typed.no; ref = typed.ref; line = typed.prefix || typed.office; issuedOn = typed.issuedOn;
  } else if (!letter.own) {
    no = typedNumber_(payload.despatchNo);
    if (!no) throw new Error('Type the despatch number of the letter.');
    issuedOn = issueDay_(payload.issuedOn);
    ref = letterNumber_(letter.prefix, no);
  }
  const before = documentRow_(id);
  if (!before) throw new Error('That document no longer exists.');
  const checkNumber = function() {
    if (!line) return null;
    if (letter.file) ownNumber_(id, payload, letter.writer);
    DESPATCH_BY_DOC_ = null;
    const entry = despatchByDoc_()[id];
    if (letter.file) return entry;   // its line is made when all is well
    // Without a line: a letter of a block office or school recorded before these had a register (28 Dec 2026).
    if (!entry && !letter.office) throw new Error('This letter is not in the despatch register.');
    checkDespatchNo_(id, entry ? String(entry.r[DC['Office']]) : letter.office, no, issuedOn);
    return entry;
  };
  checkNumber();

  const name = composeFileName_(('Signed ' + String(before.r[1] || 'letter')).slice(0, 70), signed.fileName);
  const fileId = saveIssueFile_(before.r, signed, name, ref, issuedOn || before.r[4]);
  let page = '';
  try {
    withScriptLock_(function() {
      const now = unsignedLetters_()[id];   // someone else may have uploaded it just now
      const found = documentRow_(id);
      if (!now || !found) throw new Error('The signed copy of this letter is already here. Reload the page.');
      let entry = checkNumber();
      page = String(found.r[8] || '');
      const set = documentCellSetter_(found);
      if (issuedOn) { set(4, ref); set(5, issuedOn); }
      if (line && (letter.file || !entry)) {
        registerUnsigned_(id, { title: String(found.r[1]), addressedTo: String(found.r[18] || ''), referenceNumber: ref, priority: '' }, line, '');
        entry = despatchByDoc_()[id];
        db_().getSheetByName(TO_SIGN.SHEET).getRange(now.row, TS['Number Prefix'] + 1).setValue(line);
      }
      if (line) {
        entry.r[DC['Despatch No.']] = no;
        entry.r[DC['Year']] = Utilities.formatDate(issuedOn, Session.getScriptTimeZone(), 'yyyy');
        entry.r[DC['Issued At']] = issuedOn;
        entry.r[DC['Issued By']] = me.email;
        entry.r[DC['Reference No.']] = ref;
        entry.r[DC['Signed File ID']] = fileId;
        writeDespatchRow_(entry);
      }
      set(7, name); set(8, signed.mime); set(9, fileId);
      const cells = db_().getSheetByName(TO_SIGN.SHEET).getRange(now.row, TS['Signed At'] + 1, 1, 4);
      cells.setNumberFormats([['yyyy-mm-dd hh:mm:ss', '@', '@', '@']]);
      cells.setValues([[new Date(), me.email, '', '']]);
      audit_(me.email, 'SIGNED_LETTER', id, (no || 'no number') + ' | ' + fileId);
    });
  } catch (e) {
    try { DriveApp.getFileById(fileId).setTrashed(true); } catch (err) {}
    throw e;
  }
  if (page) trashDriveFile_(page);
  if (letter.file) trashDriveFile_(letter.file.id);
  forgetSaved_(function(r) { return String(r[SL['Document ID']]) === id; });
  let reply = '';
  try { reply = finishReply_(id, fileId); } catch (e) {
    console.error('Reply not finished: ' + e.message);
    reply = ' WARNING: the letter that it answers could not be moved on (' + e.message + ').';
  }
  const goes = deliverLetter_(me.email, id, recipientsOf_(letter, String(before.r[18] || '')));   // to its offices (Received.gs)
  return { message: 'The signed letter is saved' + (no ? ' with despatch No. ' + (letter.file ? ref : no) : '') + '. It can be opened in “Documents and letters” now.' + goes + reply };
}

/* ---------- Replies ---------- */

/**
 * A reply was printed or downloaded. payload: that of saveUnsigned_, and { itemId, reply (as in
 * submitLetterAction), note (what was done), orders, delayReason }. The letter stays with this person.
 */
function recordReply(payload) {
  const me = letterUser_();
  payload = payload || {};
  const note = clean_(payload.note, 2000);
  if (!note) throw new Error('Write briefly what action was taken.');
  const found = isReplyId_(payload.itemId) ? startReply_(me, payload.itemId)
    : readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(payload.itemId); });
  if (!found) throw new Error('That letter is no longer in the list. Reload the page.');
  const itemId = String(found.r[LC['ID']]);
  const check = function(r) {
    if (normaliseEmail_(r[LC['Assignee Email']]) !== me.email) throw new Error('This letter is no longer with you for action. Reload the page.');
    requireOpen_(r[LC['Status']]);
  };
  check(found.r);
  const delay = clean_(payload.delayReason, 500);
  const waits = awaitedReply_(found.r);
  // Changed after it was recorded in time: no reason is asked.
  if (isOverdue_(found.r) && !delay && !waits) throw new Error('This letter is past its due date. Write the reason for the delay.');
  if (waits && unsignedLetters_()[waits.docs[0]].key !== clean_(payload.key, 60)) {
    throw new Error('You have already made a reply to this letter. Change it with “Edit letter” in To do.');
  }

  const saved = saveUnsigned_(me, payload, itemId);
  let first = false;
  withScriptLock_(function() {
    const now = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === itemId; });
    if (!now) throw new Error('That letter is no longer in the list. Reload the page.');
    const r = now.r;
    check(r);
    const list = historyList_(r);
    const step = list.find(function(h) { return isReplyStep_(h, saved.id); });
    first = !step;
    if (step) r[LC['History']] = JSON.stringify(list.filter(function(h) { return h !== step; }));   // the changed one takes its place
    addHistory_(r, me.email, TO_SIGN.REPLY, note, [saved.id], checkLinkedIds_(me, payload.linkedIds), { orders: payload.orders, delay: delay });
    const ids = splitIds_(r[LC['Reply Document ID']]);
    if (ids.indexOf(saved.id) === -1) r[LC['Reply Document ID']] = ids.concat(saved.id).join(', ');
    writeLetterItem_(lettersSheet_(), now.row, r);
  });
  let unassigned = '';
  if (first) {
    audit_(me.email, 'REPLY_TO_SIGN', itemId, saved.id);
    PropertiesService.getScriptProperties().setProperty('REPLY_NUMBERS_PENDING', '1');
    try { assignSerials_(db_().getSheetByName(APP.SHEET)); } catch (e) { console.warn('Reply number not saved yet: ' + e.message); }
    if (payload.reply === true || isReplyId_(payload.itemId)) unassigned = unassignForReply_(me, found.r);
  }
  return { docId: saved.id, message: 'Recorded. When the reply is signed, open To do and press “Upload signed letter”.' + unassigned };
}

function historyList_(r) {
  try { return JSON.parse(String(r[LC['History']] || '[]')); } catch (e) { return []; }
}
function isReplyStep_(h, id) { return h.what === TO_SIGN.REPLY && (h.docs || []).indexOf(id) !== -1; }

/** The step of a reply that waits for its signed copy, made by the person who has the letter; or null. */
function awaitedReply_(r) {
  if (!isOpenStatus_(r[LC['Status']]) || String(r[LC['History']]).indexOf(TO_SIGN.REPLY) === -1) return null;
  const waiting = unsignedLetters_();
  return historyList_(r).filter(function(h) {
    return h.what === TO_SIGN.REPLY && (h.docs || []).length && waiting[h.docs[0]] && normaliseEmail_(h.by) === normaliseEmail_(r[LC['Assignee Email']]);
  }).pop() || null;
}

/** The signed copy of a letter is here: when it is a reply, its action is reported now. Returns text for the message. */
function finishReply_(id, fileId) {
  let r = null, step = null, reported = false;
  withScriptLock_(function() {
    const found = readLetterItems_().find(function(x) { return historyList_(x.r).some(function(h) { return isReplyStep_(h, id); }); });
    if (!found) return;
    r = found.r;
    const list = historyList_(r);
    const at = list.findIndex(function(h) { return isReplyStep_(h, id); });
    step = list[at];
    list[at] = { t: step.t, by: step.by, what: step.what, note: '' };   // the letter and the words go with the step below
    r[LC['History']] = JSON.stringify(list);
    // Not when it was given to someone else or closed in the meantime: then the letter is only added.
    reported = isOpenStatus_(r[LC['Status']]) && normaliseEmail_(r[LC['Assignee Email']]) === normaliseEmail_(step.by);
    if (reported) {
      r[LC['Action Note']] = step.note;
      r[LC['Action At']] = new Date();
      r[LC['Status']] = isHeadReply_(r) ? 'Closed' : LETTERS.WAITING_REVIEW;
      r[LC['Receipt Issue']] = receiptIssues_(r[LC['Receipt Issue']], true);
    }
    addHistory_(r, step.by, reported ? 'Action taken' : 'Signed copy of the reply uploaded', step.note, step.docs, step.linked, { orders: step.orders, delay: step.delay });
    writeLetterItem_(lettersSheet_(), found.row, r);
    if (reported) audit_(step.by, 'LETTER_ACTION_TAKEN', String(r[LC['ID']]), clean_(step.note, 200));
  });
  if (!r) return '';
  if (isHeadReply_(r)) return reported ? ' The letter that it answers is now under “Done”.' : '';
  const sender = normaliseEmail_(r[LC['Assigned By']]);
  const share = shareFileIdWith_(fileId, [sender]);
  if (!reported) return share;
  if (sender === normaliseEmail_(step.by)) return ' The letter that it answers is in “To review”: press Close there.' + share;
  const doc = documentsById_()[String(r[LC['Document ID']])] || {};
  sendLetterMail_(sender, 'Action taken: ' + (doc.title || 'letter'),
    String(r[LC['Assignee Name']] || step.by) + ' has replied to a letter you assigned, and the signed reply is on the website.\n\n' + letterSummary_(doc, r) +
    '\nAction taken: ' + step.note + '\n' + (step.orders ? 'Verbal orders: ' + step.orders + '\n' : '') + (step.delay ? 'Reason for the delay: ' + step.delay + '\n' : '') +
    '\nSign in and press "To review" to Close it, or Return it with a comment.');
  return ' The letter that it answers is now with ' + (peopleNames_()[sender] || sender) + ' to close.' + share;
}

/** Documents were deleted (ids: { id: true }): their open lines here and in the register go too. Holding the lock. */
function forgetUnsigned_(ids) {
  const waiting = unsignedLetters_();
  const some = Object.keys(waiting).filter(function(id) { return ids[id]; });
  const sh = db_().getSheetByName(TO_SIGN.SHEET);
  const rows = toSignRows_().map(function(r, i) { return ids[String(r[TS['Document ID']])] ? i + 2 : 0; }).filter(Boolean);   // the signed ones too
  const removeRows = function() { rows.reverse().forEach(function(row) { sh.deleteRow(row); }); };
  if (!some.length) { removeRows(); return; }
  forgetSaved_(function(r) { return ids[String(r[SL['Document ID']])]; });
  DESPATCH_BY_DOC_ = null;
  const by = despatchByDoc_();
  const down = function(a, b) { return b - a; };
  some.map(function(id) { return by[id] && by[id].row; }).filter(Boolean).sort(down).forEach(function(row) { despatchSheet_().deleteRow(row); });
  some.forEach(function(id) { if (waiting[id].file) trashDriveFile_(waiting[id].file.id); });
  removeRows();
  DESPATCH_BY_DOC_ = null;
}

/* ---------- Unsigned copies, for Administrators only (user, 27 Dec 2026) ---------- */

/** The list "Unsigned copies": every letter and reply whose signed copy is awaited, latest first. */
function unsignedCopiesForClient_(docs, me) {
  if (!me.isAdmin) return [];
  const all = unsignedLetters_();
  const names = peopleNames_();
  const time = function(id) { const t = toDate_(all[id].at); return t ? t.getTime() : 0; };
  return Object.keys(all).filter(function(id) { return docs[id]; }).sort(function(a, b) { return time(b) - time(a); }).map(function(id) {
    const d = docs[id];
    return { docId: id, title: d.title, serial: String(d.serial || ''), to: d.addressedTo, dated: d.issueDate, writer: names[all[id].writer] || all[id].writer };
  });
}

/** One of them to read: the letter made again from its words, marked on every page. It is kept nowhere. */
function getUnsignedCopy(documentId) {
  if (!letterUser_().isAdmin) throw new Error('Only an Administrator can open an unsigned copy.');
  const letter = unsignedLetters_()[String(documentId || '')];
  if (!letter) throw new Error('The signed copy of this letter is here now. Reload the page and press View.');
  if (!letter.source) throw new Error('This letter was made before unsigned copies were kept. Its writer can press “Edit letter” in To do and print it again; then it opens here.');
  if (letter.file) return ownCopy_(letter.file);
  const src = JSON.parse(letter.source);
  const L = letterLayout_(src.p);
  const fit = LETTER_FIT[Math.max(0, Math.min(LETTER_FIT.length - 1, Number(src.fit) || 0))];
  const pdf = letterDocPdf_(letterDocx_(L.o, fit, UNSIGNED_MARK), 'Unsigned - ' + L.name).blob;
  return { name: 'Unsigned ' + L.name + '.pdf', mimeType: 'application/pdf', data: Utilities.base64Encode(pdf.getBytes()), canSave: false };
}
/** An uploaded letter as the viewer shows it. The website cannot mark somebody's own file: the title says that it is unsigned. */
function ownCopy_(file) {
  let blob = DriveApp.getFileById(file.id).getBlob();
  const kind = VIEWER.CONVERT[file.mime];
  if (kind) blob = pdfOfOfficeFile_(blob, kind);
  if (!blob || !kind && !VIEWER.SHOWN.test(file.mime)) return { name: file.name, canSave: false, reason: 'type' };
  return { name: 'Unsigned ' + file.name, mimeType: kind ? 'application/pdf' : file.mime, data: Utilities.base64Encode(blob.getBytes()), canSave: false };
}
const UNSIGNED_MARK = 'UNSIGNED COPY - NOT ISSUED';

/** For "Upload signed letter" in To do: the letters this person wrote. */
function toSignForClient_(docs, me) {
  const all = unsignedLetters_();
  return Object.keys(all).filter(function(id) { return docs[id] && all[id].writer === me.email; }).map(function(id) { return unsignedForClient_(docs[id], all[id]); });
}
function unsignedForClient_(d, x) {
  return { docId: d.id, title: d.title, to: d.addressedTo, serial: String(d.serial || ''), dated: d.issueDate, datedIso: d.issueDateIso || '', prefix: x.prefix, number: x.number, own: x.own, upload: !!x.file, goes: goesToForClient_(x, d.addressedTo) };
}
