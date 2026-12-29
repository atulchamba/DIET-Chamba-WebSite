/**
 * DIET Chamba WebSite - despatch register (HP Office Manual 2011, 11.5 and 11.6)
 *
 * "No communication should be issued unless it has been allotted a Despatch number and entered
 * in the Despatch Register." The office still keeps its despatch register by hand, so the website
 * never numbers letters itself (user, 19 Dec 2026): the number is TYPED as given there. Here:
 *   1. When a reviewer Closes (approves) a letter, every letter written in its last step is
 *      entered here as ready to issue, with an "issue by" date from its priority. The office
 *      (DIET or Samagra Shiksha) comes from the letter number's prefix.
 *   2. The writer (or a Publisher / Administrator) has it signed, takes its despatch number from
 *      the office register, issues it, and presses "Record issue": despatch number, date, mode
 *      (email, by hand, post ...), the final letter number and, if there is one, the signed
 *      scanned copy. The signed copy becomes the document's file on the website (same
 *      visibility); the unsigned draft is kept, private.
 *   3. At "Record issue" the soft copy gets the despatch number (user, 21 Dec 2026): a letter
 *      made here ("Write a letter with AI") is made again with the letter number and date of
 *      issue on it; another PDF is stamped in the browser. The soft copy and the final letter
 *      as sent (signed; it can also be uploaded later) are both kept and listed in the "Issued"
 *      step of View action history.
 * The register is the sheet "Despatch Register" (made on first use). The letters of block offices and schools
 * are in it too, with their office key in "Office"; each office sees its own only (OfficeRegisters.gs).
 */

const DESPATCH = {
  SHEET: 'Despatch Register',
  HEADERS: ['Despatch No.', 'Office', 'Year', 'Allotted At', 'Document ID', 'Serial No.', 'Subject',
    'Addressed To', 'Reference No.', 'Priority', 'Item ID', 'Approved By', 'Issue By', 'Issued At',
    'Mode', 'Issued By', 'Signed File ID', 'Draft File ID', 'Soft Copy File ID',
    'Emailed At', 'Emailed To'],   // "Email this letter" (OfficeMail.gs): the last time, and every time with its addresses
  MODES: ['Email', 'By hand', 'Post', 'Registered post', 'Speed post', 'Fax'],
  // Time allowed to issue an approved letter (11.6 (11)): Immediate the same day when approved
  // before 3 PM (else the next day), Urgent by the end of the next day, Ordinary within 72 hours.
  ISSUE_DAYS: { 'Most Immediate': 0, 'Immediate': 0, 'Time-bound': 0, 'Urgent': 1, 'Ordinary': 3 },
  SAME_DAY_BEFORE_HOUR: 15,
  MAX_LIST: 300
};

const DC = {};
DESPATCH.HEADERS.forEach(function(h, i) { DC[h] = i; });

function despatchSheet_() {
  const sh = ensureSheet_(db_(), DESPATCH.SHEET, DESPATCH.HEADERS);
  // A register made before a column was added gets its header.
  if (sh.getLastColumn() < DESPATCH.HEADERS.length) sh.getRange(1, 1, 1, DESPATCH.HEADERS.length).setValues([DESPATCH.HEADERS]);
  return sh;
}

function readDespatch_() {
  const sh = despatchSheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, DESPATCH.HEADERS.length).getValues()
    .map(function(r, i) { return { row: i + 2, r: r }; })
    .filter(function(x) { return x.r[DC['Document ID']]; });
}

/** { docId: register row } for this request. */
let DESPATCH_BY_DOC_ = null;
function despatchByDoc_() {
  if (!DESPATCH_BY_DOC_) {
    DESPATCH_BY_DOC_ = {};
    readDespatch_().forEach(function(x) { DESPATCH_BY_DOC_[String(x.r[DC['Document ID']])] = x; });
  }
  return DESPATCH_BY_DOC_;
}

/** The office a letter number belongs to: the sender whose prefix it starts with (default: the first). */
function despatchOffice_(referenceNumber) {
  const ref = String(referenceNumber || '').toUpperCase();
  const sender = LETTERS.SENDERS.find(function(x) { return ref.indexOf(x.prefix.toUpperCase()) === 0; }) || LETTERS.SENDERS[0];
  return sender.prefix.replace(/-+$/, '');
}

/** The date by which an approved letter must be issued (end of that day). */
function issueByDate_(priority, approvedAt) {
  const tz = Session.getScriptTimeZone();
  let days = DESPATCH.ISSUE_DAYS[letterPriority_(priority)];
  if (days === 0 && Number(Utilities.formatDate(approvedAt, tz, 'H')) >= DESPATCH.SAME_DAY_BEFORE_HOUR) days = 1;
  const d = new Date(approvedAt.getTime());
  d.setHours(23, 59, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * The letters a Close approves: those uploaded in the last step that had letters (a returned
 * report's earlier letters were replaced). A new letter with no corrected copy: the letter itself.
 */
function approvedLetterIds_(r) {
  const steps = historyOf_(r).filter(function(s) { return s.ids.length; });
  if (steps.length) return steps[steps.length - 1].ids.map(String);
  return String(r[LC['Assignee Type']]) === LETTERS.NEW_LETTER_TYPE ? [String(r[LC['Document ID']])] : [];
}

/**
 * Enters each approved letter of item r in the register, ready to issue (once, without a
 * number). Returns [{ title, issueBy }] for the letters entered now.
 * ids: the letters just written, entered when the action is reported with "Email the Dispatch
 * Clerk" ticked (user, 20 Dec 2026: the clerk numbers them at once, before approval); approver
 * is then '' and is filled in when the letter is Closed.
 * Letters of a block office or school go in the register of that office and are not in the list returned:
 * their head sees them there, and nobody is asked to do more with them.
 */
function allotDespatchNumbers_(r, approver, ids) {
  const place = despatchPlace_(r);
  ids = (ids || approvedLetterIds_(r)).filter(function(id) { return !isOwnLetter_(id); });   // "From me": no number
  if (!ids.length) return [];
  const docs = documentsById_();
  const tz = Session.getScriptTimeZone();
  const now = new Date();
  const year = Utilities.formatDate(now, tz, 'yyyy');
  const sh = despatchSheet_();
  const out = [];
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    DESPATCH_BY_DOC_ = null;
    const have = despatchByDoc_();
    ids.forEach(function(id) {
      const d = docs[id];
      if (have[id] && approver && !String(have[id].r[DC['Approved By']])) {
        sh.getRange(have[id].row, DC['Approved By'] + 1).setValue(approver);   // entered earlier, now approved
        return;
      }
      if (!d || have[id]) return;
      const office = place || despatchOffice_(d.referenceNumber);
      const issueBy = issueByDate_(r[LC['Priority']], now);
      const row = DESPATCH.HEADERS.map(function() { return ''; });
      row[DC['Despatch No.']] = '';   // typed at "Record issue", from the office despatch register
      row[DC['Office']] = office;
      row[DC['Year']] = year;
      row[DC['Allotted At']] = now;
      row[DC['Document ID']] = id;
      row[DC['Serial No.']] = String(d.serial || '');
      row[DC['Subject']] = clean_(d.title, 300);
      row[DC['Addressed To']] = clean_(d.addressedTo, 300);
      row[DC['Reference No.']] = clean_(d.referenceNumber, 100);
      row[DC['Priority']] = letterPriority_(r[LC['Priority']]);
      row[DC['Item ID']] = String(r[LC['ID']]);
      row[DC['Approved By']] = approver;
      row[DC['Issue By']] = issueBy;
      appendTextRow_(sh, row);
      have[id] = { row: sh.getLastRow(), r: row };
      audit_(approver || String(r[LC['Assignee Email']]), 'DESPATCH_READY', id, office + ' | issue by ' + formatDay_(issueBy));
      if (!place) out.push({ title: d.title, issueBy: formatDay_(issueBy) });
    });
  } finally {
    releaseLock_(lock);
  }
  return out;
}

function despatchEntryForClient_(x, docs, me) {
  const tz = Session.getScriptTimeZone();
  const r = x.r;
  const d = docs[String(r[DC['Document ID']])] || {};
  const issueBy = toDate_(r[DC['Issue By']]);
  const issuedAt = toDate_(r[DC['Issued At']]);
  const fmt = function(v) { return v ? Utilities.formatDate(v, tz, 'dd MMM yyyy') : ''; };
  const unsigned = unsignedLetters_()[String(r[DC['Document ID']])];   // no letter to open yet (ToSign.gs)
  const late = issueBy && (issuedAt ? issuedAt.getTime() > issueBy.getTime() : Date.now() > issueBy.getTime());
  return {
    docId: String(r[DC['Document ID']]),
    itemId: String(r[DC['Item ID']]),
    no: String(r[DC['Despatch No.']]),
    office: isOutsideLine_(r) ? officeName_(r[DC['Office']]) : String(r[DC['Office']]),
    outside: isOutsideLine_(r),
    title: d.title || String(r[DC['Subject']]),
    to: d.addressedTo || String(r[DC['Addressed To']]),
    serial: String(r[DC['Serial No.']] || d.serial || ''),
    reference: d.referenceNumber || String(r[DC['Reference No.']]),
    priority: String(r[DC['Priority']] || LETTERS.DEFAULT_PRIORITY),
    allotted: fmt(toDate_(r[DC['Allotted At']])),
    approvedBy: String(r[DC['Approved By']]),
    issueBy: fmt(issueBy),
    issued: fmt(issuedAt),
    mode: String(r[DC['Mode']]),
    issuedBy: String(r[DC['Issued By']]),
    late: !!late,
    unsigned: unsigned && d.id ? unsignedForClient_(d, unsigned) : null,
    url: d.fileId && !unsigned ? 'https://drive.google.com/file/d/' + encodeURIComponent(d.fileId) + '/view?authuser=' + encodeURIComponent(me.email) : '',
    signed: !!r[DC['Signed File ID']],
    emailed: fmt(toDate_(r[DC['Emailed At']])),
    emailedTo: String(r[DC['Emailed To']] || ''),
    softUrl: driveViewUrl_(r[DC['Soft Copy File ID']], me.email),
    signedUrl: driveViewUrl_(r[DC['Signed File ID']], me.email),
    // How the soft copy gets its despatch number: made again here, or stamped in the browser (a PDF).
    soft: letterSourceIds_()[String(r[DC['Document ID']])] ? 'remake' : /pdf/i.test(d.mimeType || '') ? 'stamp' : ''
  };
}

function driveViewUrl_(fileId, email) {
  return fileId ? 'https://drive.google.com/file/d/' + encodeURIComponent(String(fileId)) + '/view?authuser=' + encodeURIComponent(email) : '';
}

/** True for a line of a block office or school in the register. */
function isOutsideLine_(r) { return OUTSIDE_OFFICE.test(String(r[DC['Office']])); }

/**
 * The despatch entries of one item's letters, for its card in "Documents and letters". A letter of a block
 * office or school that has no number yet is only in the register of the office: it is not "To issue".
 */
function despatchForItem_(r, docs, me) {
  const by = despatchByDoc_();
  const id = String(r[LC['ID']]);
  return Object.keys(by).filter(function(k) { const x = by[k].r; return String(x[DC['Item ID']]) === id && (x[DC['Issued At']] || !isOutsideLine_(x)); })
    .map(function(k) { return despatchEntryForClient_(by[k], docs, me); });
}

/** The register of the DIET office, or of the block office or school with this key, newest first. */
function despatchRegisterForClient_(docs, me, office) {
  const by = despatchByDoc_();
  return Object.keys(by).map(function(k) { return by[k]; })
    .filter(function(x) { return office ? String(x.r[DC['Office']]) === office : !isOutsideLine_(x.r); })
    .sort(function(a, b) { return b.row - a.row; })
    .slice(0, DESPATCH.MAX_LIST)
    .map(function(x) { return despatchEntryForClient_(x, docs, me); });
}

/** The Documents sheet row (1-based) and values of a document, or null. */
function documentRow_(docId) {
  const sh = db_().getSheetByName(APP.SHEET);
  if (!sh || sh.getLastRow() < 2) return null;
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(docId)) {
      return { sh: sh, row: i + 2, r: sh.getRange(i + 2, 1, 1, sh.getLastColumn()).getValues()[0] };
    }
  }
  return null;
}

/**
 * "Record issue". payload: { documentId, despatchNo (typed from the office register), issuedOn 'yyyy-mm-dd', mode, referenceNumber,
 * file: { data, fileName, mimeType } (the final letter as sent, signed; optional, it can be uploaded later),
 * stampedCopy: { data } (a PDF draft not made here, with the despatch number stamped on it in the browser; optional) }.
 * Allowed for the diary and despatch coordinator, the person who wrote the letter, and Publishers and Administrators.
 */
function recordLetterIssue(payload) {
  const me = letterUser_();
  payload = payload || {};
  const docId = String(payload.documentId || '');
  const mode = DESPATCH.MODES.find(function(m) { return m === String(payload.mode || ''); });
  if (!mode) throw new Error('Choose how the letter was sent.');
  const issuedOn = issueDay_(payload.issuedOn);
  const ref = clean_(payload.referenceNumber, 100);
  if (!ref) throw new Error('Write the letter number as it is on the signed letter.');
  const despatchNo = typedNumber_(payload.despatchNo);
  if (!despatchNo) throw new Error('Type the despatch number from the office despatch register.');

  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[docId];
  if (!entry) throw new Error('This letter has no despatch number yet: it is entered when the letter is approved (Closed), or when the action is reported with “Email the Dispatch Clerk” ticked.');
  if (entry.r[DC['Issued At']]) throw new Error('The issue of this letter is already recorded.');
  if (unsignedLetters_()[docId]) throw new Error('This letter waits for its signed copy: the copy and the despatch number are given together with “Upload signed letter”.');
  const office = String(entry.r[DC['Office']]);
  const year = Utilities.formatDate(issuedOn, Session.getScriptTimeZone(), 'yyyy');
  checkDespatchNo_(docId, office, despatchNo, issuedOn);
  const item = issueItemFor_(me, entry);

  // The files, checked before anything is changed.
  const signed = issueUpload_(payload.file, 'final letter');
  let stamped = null;
  if (payload.stampedCopy && payload.stampedCopy.data) {
    stamped = issueUpload_({ data: payload.stampedCopy.data, fileName: 'letter.pdf', mimeType: 'application/pdf' }, 'soft copy');
  }

  const found = documentRow_(docId);
  if (!found) throw new Error('That document no longer exists.');
  const r = found.r;
  const title = String(r[1] || 'letter');
  const draftFileId = String(r[8] || '');

  // 1. The soft copy with the despatch number: made again here, or as stamped in the browser.
  let soft = null;
  try {
    const remade = numberedLetterPdf_(docId, ref, despatchNo, issuedOn);
    if (remade) soft = { bytes: remade.getBytes(), mime: 'application/pdf', fileName: 'letter.pdf' };
  } catch (e) {
    console.warn('Numbered copy not made: ' + e.message);
  }
  if (!soft && stamped) soft = stamped;
  // 2. Both are saved as files with the letter's access; the website's file becomes the signed
  //    letter, or else the soft copy with the number.
  const made = [];
  let softFileId = '';
  let signedFileId = '';
  try {
    if (soft) {
      softFileId = saveIssueFile_(r, soft, composeFileName_(('Despatch No. ' + despatchNo + ' ' + title).slice(0, 70), 'letter.pdf'), ref, issuedOn);
      made.push(softFileId);
    }
    if (signed) {
      signedFileId = saveIssueFile_(r, signed, composeFileName_(('Signed ' + title).slice(0, 70), signed.fileName), ref, issuedOn);
      made.push(signedFileId);
    }
  } catch (e) {
    made.forEach(function(id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (err) {} });
    throw new Error('The letter could not be saved: ' + e.message);
  }
  const mainFileId = signedFileId || softFileId;
  const main = signedFileId ? signed : soft;

  withScriptLock_(function() {
    const set = documentCellSetter_(found);
    set(4, ref);
    set(5, issuedOn);
    if (mainFileId) {
      set(7, signedFileId ? composeFileName_(('Signed ' + title).slice(0, 70), signed.fileName) : composeFileName_(('Despatch No. ' + despatchNo + ' ' + title).slice(0, 70), 'letter.pdf'));
      set(8, main.mime);
      set(9, mainFileId);
    }

    const er = entry.r;
    er[DC['Despatch No.']] = despatchNo;
    er[DC['Year']] = year;
    er[DC['Issued At']] = issuedOn;
    er[DC['Mode']] = mode;
    er[DC['Issued By']] = me.email;
    er[DC['Reference No.']] = ref;
    if (mainFileId) er[DC['Draft File ID']] = draftFileId;
    if (signedFileId) er[DC['Signed File ID']] = signedFileId;
    if (softFileId) er[DC['Soft Copy File ID']] = softFileId;
    writeDespatchRow_(entry);

    if (item) {
      const ir = item.r;
      const files = [];
      if (softFileId) files.push({ id: softFileId, kind: 'soft', doc: docId, no: despatchNo });
      if (signedFileId) files.push({ id: signedFileId, kind: 'signed', doc: docId, no: despatchNo });
      addHistory_(ir, me.email, 'Issued', 'Despatch No. ' + despatchNo + ', letter No. ' + ref + ', ' +
        mode.toLowerCase() + ', ' + formatDay_(issuedOn) + (signedFileId ? ' (final letter uploaded)' : ''), [], [], { files: files });
      writeLetterItem_(lettersSheet_(), item.row, ir);
    }
    audit_(me.email, 'LETTER_ISSUED', docId, despatchNo + ' | ' + mode + (softFileId ? ' | soft ' + softFileId : '') + (signedFileId ? ' | signed ' + signedFileId : ''));
  });
  // The unsigned, unnumbered draft stays in Drive for the record, but nobody else can open it now.
  if (mainFileId && draftFileId) hideDraft_(draftFileId);
  const goes = signedFileId ? deliverIssued_(me.email, docId, String(r[18] || '')) : '';   // Received.gs
  return { message: 'Issue recorded: despatch No. ' + despatchNo + ', ' + mode.toLowerCase() + ', ' + formatDay_(issuedOn) + '.' +
    (softFileId ? ' The soft copy now carries the despatch number.' : ' The soft copy could not be numbered (it is not a PDF made or uploaded here).') +
    (signedFileId ? ' The final letter is uploaded; both are in View action history.' : ' Upload the final letter as sent with “Upload final letter” once you have it.') + goes };
}

/** The date of issue typed on the page ('yyyy-mm-dd'), checked. */
function issueDay_(day) {
  day = String(day || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Enter the date of issue.');
  const on = new Date(day + 'T12:00:00');
  if (isNaN(on.getTime()) || on.getTime() > Date.now() + 86400000) throw new Error('The date of issue cannot be in the future.');
  return on;
}

/** Stops a despatch number that another letter of the same office has in that year. */
function checkDespatchNo_(docId, office, despatchNo, issuedOn) {
  const tz = Session.getScriptTimeZone();
  const year = Utilities.formatDate(issuedOn, tz, 'yyyy');
  const by = despatchByDoc_();
  const clash = Object.keys(by).find(function(k) {
    const x = by[k].r;
    return k !== docId && String(x[DC['Office']]) === office && String(x[DC['Despatch No.']]).toLowerCase() === despatchNo.toLowerCase() &&
      (!toDate_(x[DC['Issued At']]) || Utilities.formatDate(toDate_(x[DC['Issued At']]), tz, 'yyyy') === year);
  });
  if (clash) throw new Error('Despatch No. ' + despatchNo + ' is already recorded for "' + by[clash].r[DC['Subject']] + '". Check the office despatch register.');
}

/**
 * "Upload final letter": the signed letter as sent, for a letter whose issue is already recorded.
 * payload: { documentId, file: { data, fileName, mimeType } }.
 */
function uploadFinalLetter(payload) {
  const me = letterUser_();
  payload = payload || {};
  const docId = String(payload.documentId || '');
  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[docId];
  if (!entry || !entry.r[DC['Issued At']]) throw new Error('Record the issue of this letter first (despatch number, date, mode).');
  if (entry.r[DC['Signed File ID']]) throw new Error('The final letter of this issue is already uploaded.');
  const item = issueItemFor_(me, entry);
  const signed = issueUpload_(payload.file, 'final letter');
  if (!signed) throw new Error('Choose the file of the final letter (scan or photo of the signed letter).');
  const found = documentRow_(docId);
  if (!found) throw new Error('That document no longer exists.');
  const r = found.r;
  const ref = String(entry.r[DC['Reference No.']] || r[3] || '');
  const issuedOn = toDate_(entry.r[DC['Issued At']]) || new Date();
  const name = composeFileName_(('Signed ' + String(r[1] || 'letter')).slice(0, 70), signed.fileName);
  const fileId = saveIssueFile_(r, signed, name, ref, issuedOn);
  const previous = String(r[8] || '');
  const softFileId = String(entry.r[DC['Soft Copy File ID']] || '');

  withScriptLock_(function() {
    const set = documentCellSetter_(found);
    set(7, name);
    set(8, signed.mime);
    set(9, fileId);
    entry.r[DC['Signed File ID']] = fileId;
    // The file it replaces: the soft copy with the number is kept as it is; an unnumbered draft is put away.
    if (previous && previous !== softFileId) entry.r[DC['Draft File ID']] = previous;
    writeDespatchRow_(entry);
    if (item) {
      addHistory_(item.r, me.email, 'Final letter uploaded', 'Despatch No. ' + entry.r[DC['Despatch No.']] + ', the letter as sent (signed).',
        [], [], { files: [{ id: fileId, kind: 'signed', doc: docId, no: String(entry.r[DC['Despatch No.']]) }] });
      writeLetterItem_(lettersSheet_(), item.row, item.r);
    }
    audit_(me.email, 'LETTER_FINAL_UPLOADED', docId, String(entry.r[DC['Despatch No.']]) + ' | ' + fileId);
  });
  if (previous && previous !== softFileId) hideDraft_(previous);
  const goes = deliverIssued_(me.email, docId, String(r[18] || ''));   // Received.gs
  return { message: 'Final letter uploaded. It is now the letter on the website' + (softFileId ? ', and the soft copy with the despatch number is kept with it in View action history.' : '.') + goes };
}

/**
 * For a PDF letter not made here: its current file, so the browser can stamp the despatch number
 * on it. Returns { data (base64) } or { data: '' } when it is not a PDF or too large.
 */
function letterDraftForStamp(documentId) {
  const me = letterUser_();
  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[String(documentId || '')];
  if (!entry) throw new Error('This letter is not in the despatch register.');
  issueItemFor_(me, entry);
  const found = documentRow_(String(documentId));
  if (!found || !found.r[8]) return { data: '' };
  const blob = DriveApp.getFileById(String(found.r[8])).getBlob();
  if (!/pdf/i.test(blob.getContentType()) || blob.getBytes().length > APP.MAX_FILE_BYTES) return { data: '' };
  return { data: Utilities.base64Encode(blob.getBytes()) };
}

/** The letter's item, after checking that me may record its issue. */
function issueItemFor_(me, entry) {
  const item = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(entry.r[DC['Item ID']]); });
  const writer = item ? normaliseEmail_(item.r[LC['Assignee Email']]) : '';
  if (!(me.isManager || writer === me.email || (isOutsideLine_(entry.r) ? keepsOffice_(me.email, String(entry.r[DC['Office']])) : isDiaryClerk_(me.email)))) {
    throw new Error('Only the diary and despatch coordinator, the person who wrote the letter, or a Publisher, can record its issue.');
  }
  return item;
}

/** A file sent from the page, checked: { bytes, fileName, mime } or null. */
function issueUpload_(f, what) {
  if (!f || !f.data) return null;
  const bytes = Utilities.base64Decode(String(f.data));
  if (bytes.length > APP.MAX_FILE_BYTES) throw new Error('The ' + what + ' exceeds the 10 MB upload limit.');
  const fileName = safeFileName_(f.fileName || what);
  return { bytes: bytes, fileName: fileName, mime: validateFileType_(fileName, f.mimeType, bytes) };
}

/** Saves a copy of an issued letter with the letter's own access. Returns its Drive file id. */
function saveIssueFile_(r, f, storedName, ref, issuedOn) {
  const file = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).createFile(Utilities.newBlob(f.bytes, f.mime, storedName));
  try {
    const access = windowAccess_(String(r[10]), toDate_(r[14]), toDate_(r[15]), Date.now());
    applyDocumentAccess_(file, String(r[9]), access.effectiveStatus, r[25], docPlace_(r));
    const described = r.slice();
    described[3] = ref;
    described[4] = issuedOn;
    describeDriveFileFromRow_(file, described);
  } catch (e) {
    try { file.setTrashed(true); } catch (err) {}
    throw e;
  }
  return file.getId();
}

function documentCellSetter_(found) {
  return function(col, value) {
    const cell = found.sh.getRange(found.row, col);
    cell.setNumberFormat(value instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@');
    cell.setValue(value);
  };
}

function writeDespatchRow_(entry) {
  const er = entry.r.slice();
  while (er.length < DESPATCH.HEADERS.length) er.push('');
  const range = despatchSheet_().getRange(entry.row, 1, 1, DESPATCH.HEADERS.length);
  range.setNumberFormats([er.map(function(v) { return v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@'; })]);
  range.setValues([er]);
}

function hideDraft_(fileId) {
  try {
    const old = DriveApp.getFileById(fileId);
    old.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    try { syncGroupShares_(old, []); } catch (e) {}
    if (!/^\[Unsigned draft\]/.test(old.getName())) old.setName('[Unsigned draft] ' + old.getName());
  } catch (e) { console.warn('Unsigned draft not made private: ' + e.message); }
}

/**
 * The other kept copies of an issued letter (soft copy with the number, signed letter as sent)
 * when fileId is one of them, so they get the same access (applyDocumentAccess_) and go when
 * the letter is deleted.
 */
function issueCompanionFiles_(fileId) {
  const id = String(fileId || '');
  if (!id) return [];
  const out = [];
  try {
    const by = despatchByDoc_();
    Object.keys(by).forEach(function(k) {
      const r = by[k].r;
      const pair = [String(r[DC['Soft Copy File ID']] || ''), String(r[DC['Signed File ID']] || '')].filter(Boolean);
      if (pair.indexOf(id) !== -1) pair.forEach(function(x) { if (x !== id) out.push(x); });
    });
  } catch (e) { console.warn('Issued copies not read: ' + e.message); }
  return out;
}
