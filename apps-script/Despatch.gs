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
 *      scanned copy. The browser first prints the despatch number on the soft copy (the typed
 *      letter as uploaded: PDF, image or Word). The signed copy (the final letter, which can
 *      also be uploaded later with "Upload final letter") becomes the document's file on the
 *      website; the soft copy is kept beside it with the same access and both open from
 *      View action history (user, 21 Dec 2026).
 * The register is the sheet "Despatch Register" (made on first use).
 */

const DESPATCH = {
  SHEET: 'Despatch Register',
  HEADERS: ['Despatch No.', 'Office', 'Year', 'Allotted At', 'Document ID', 'Serial No.', 'Subject',
    'Addressed To', 'Reference No.', 'Priority', 'Item ID', 'Approved By', 'Issue By', 'Issued At',
    'Mode', 'Issued By', 'Signed File ID', 'Draft File ID'],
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
  return ensureSheet_(db_(), DESPATCH.SHEET, DESPATCH.HEADERS);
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
 */
function allotDespatchNumbers_(r, approver, ids) {
  ids = ids || approvedLetterIds_(r);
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
      const office = despatchOffice_(d.referenceNumber);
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
      out.push({ title: d.title, issueBy: formatDay_(issueBy) });
    });
  } finally {
    lock.releaseLock();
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
  const late = issueBy && (issuedAt ? issuedAt.getTime() > issueBy.getTime() : Date.now() > issueBy.getTime());
  return {
    docId: String(r[DC['Document ID']]),
    itemId: String(r[DC['Item ID']]),
    no: String(r[DC['Despatch No.']]),
    office: String(r[DC['Office']]),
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
    url: d.fileId ? 'https://drive.google.com/file/d/' + encodeURIComponent(d.fileId) + '/view?authuser=' + encodeURIComponent(me.email) : '',
    signed: !!r[DC['Signed File ID']],
    // The soft copy (with the despatch number on it), kept beside the final letter.
    softUrl: r[DC['Signed File ID']] && r[DC['Draft File ID']] ? 'https://drive.google.com/file/d/' +
      encodeURIComponent(String(r[DC['Draft File ID']])) + '/view?authuser=' + encodeURIComponent(me.email) : ''
  };
}

/** The despatch entries of one item's letters, for its card in "My letters". */
function despatchForItem_(r, docs, me) {
  const by = despatchByDoc_();
  const id = String(r[LC['ID']]);
  return Object.keys(by).filter(function(k) { return String(by[k].r[DC['Item ID']]) === id; })
    .map(function(k) { return despatchEntryForClient_(by[k], docs, me); });
}

/** The whole register for Publishers and Administrators, newest first. */
function despatchRegisterForClient_(docs, me) {
  const by = despatchByDoc_();
  return Object.keys(by).map(function(k) { return by[k]; })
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
 * Who may record the issue of a letter, or upload its final letter: the diary and despatch
 * coordinator, the person who wrote the letter, and Publishers and Administrators.
 * Returns the letter's "Letter Actions" item ({ row, r }) or null.
 */
function despatchIssuer_(me, entry) {
  const item = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(entry.r[DC['Item ID']]); });
  const writer = item ? normaliseEmail_(item.r[LC['Assignee Email']]) : '';
  if (!(me.isManager || writer === me.email || isDiaryClerk_(me.email))) {
    throw new Error('Only the diary and despatch coordinator, the person who wrote the letter, or a Publisher, can record its issue.');
  }
  return item || null;
}

/**
 * The soft copy (the typed letter as uploaded) and how the browser can put the despatch number
 * on it: 'pdf' (pdf-lib), 'image' (canvas), 'docx' (a line at the top), or '' (cannot).
 */
const SOFT_COPY_KINDS = {
  'application/pdf': 'pdf', 'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
};

/**
 * "Record issue" step 1 (from the browser, before recordLetterIssue): the soft copy of a letter
 * not yet issued, so the browser can print the despatch number on it. { kind, data, mimeType,
 * fileName }; data is '' when the file type cannot take the number.
 */
function getLetterSoftCopy(documentId) {
  const me = letterUser_();
  const docId = String(documentId || '');
  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[docId];
  if (!entry) throw new Error('This letter is not in the despatch register.');
  if (entry.r[DC['Issued At']]) throw new Error('The issue of this letter is already recorded.');
  despatchIssuer_(me, entry);
  const found = documentRow_(docId);
  if (!found || !found.r[8]) throw new Error('That document no longer exists.');
  const mime = String(found.r[7] || '');
  const kind = SOFT_COPY_KINDS[mime] || '';
  if (!kind) return { kind: '', data: '', mimeType: mime, fileName: String(found.r[6] || '') };
  const blob = DriveApp.getFileById(String(found.r[8])).getBlob();
  const bytes = blob.getBytes();
  if (bytes.length > APP.MAX_FILE_BYTES) return { kind: '', data: '', mimeType: mime, fileName: String(found.r[6] || '') };
  return { kind: kind, data: Utilities.base64Encode(bytes), mimeType: mime, fileName: String(found.r[6] || '') };
}

/** A file sent from the browser, checked: { bytes, fileName, mime }. */
function checkedUpload_(f, defaultName) {
  const bytes = Utilities.base64Decode(String(f.data));
  if (bytes.length > APP.MAX_FILE_BYTES) throw new Error('File exceeds the 10 MB upload limit.');
  const fileName = safeFileName_(f.fileName || defaultName);
  return { bytes: bytes, fileName: fileName, mime: validateFileType_(fileName, f.mimeType, bytes) };
}

/**
 * Saves the final (signed) letter as a new Drive file with the document's access. Nothing in
 * the sheets changes here. Returns { fileId, storedName, mime }.
 */
function saveFinalLetterFile_(r, signed, ref, issuedOn) {
  const storedName = composeFileName_(('Signed ' + String(r[1] || 'letter')).slice(0, 70), signed.fileName);
  const file = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).createFile(Utilities.newBlob(signed.bytes, signed.mime, storedName));
  try {
    const access = windowAccess_(String(r[10]), toDate_(r[14]), toDate_(r[15]), Date.now());
    applyDocumentAccess_(file, String(r[9]), access.effectiveStatus, r[25], String(r[2] || ''));
    const described = r.slice();
    described[3] = ref;
    described[4] = issuedOn;
    describeDriveFileFromRow_(file, described);
  } catch (e) {
    try { file.setTrashed(true); } catch (err) {}
    throw new Error('The final letter could not be saved: ' + e.message);
  }
  return { fileId: file.getId(), storedName: storedName, mime: signed.mime };
}

/**
 * The soft copy stays beside the final letter (user, 21 Dec 2026: "the final letter sent must
 * then be uploaded and be available for future view along with the soft copy in View action
 * history"). It gets the same access as the letter, now and whenever the letter's access
 * changes (applySoftCopyAccess_, called by applyDocumentAccess_). Returns a warning or ''.
 */
function keepSoftCopy_(softFileId, finalFileId, r) {
  if (!softFileId || !finalFileId) return '';
  try {
    PropertiesService.getScriptProperties().setProperty(SOFT_COPY_PREFIX + finalFileId, softFileId);
    const soft = DriveApp.getFileById(softFileId);
    const name = soft.getName().replace(/^\[Unsigned draft\]\s*/, '');
    if (name.indexOf('Soft copy - ') !== 0) soft.setName('Soft copy - ' + name);
    const access = windowAccess_(String(r[10]), toDate_(r[14]), toDate_(r[15]), Date.now());
    return applyDocumentAccess_(soft, String(r[9]), access.effectiveStatus, r[25], String(r[2] || '')) || '';
  } catch (e) {
    console.warn('Soft copy not shared like its letter: ' + e.message);
    return ' The soft copy could not be shared like the letter (' + e.message + ').';
  }
}

const SOFT_COPY_PREFIX = 'SOFT_COPY_';

/**
 * Called at the end of applyDocumentAccess_ (Code.gs): a final letter's soft copy gets the
 * same access as the final letter. Never throws. Returns a warning or ''.
 */
let SOFT_COPY_BUSY_ = false;
function applySoftCopyAccess_(file, visibility, status, audience, category) {
  if (SOFT_COPY_BUSY_) return '';   // never a soft copy of a soft copy
  let softId = '';
  try { softId = PropertiesService.getScriptProperties().getProperty(SOFT_COPY_PREFIX + file.getId()) || ''; } catch (e) { return ''; }
  if (!softId || softId === file.getId()) return '';
  SOFT_COPY_BUSY_ = true;
  try {
    return applyDocumentAccess_(DriveApp.getFileById(softId), visibility, status, audience, category) || '';
  } catch (e) {
    return ' WARNING: the soft copy kept with this letter could not be given the same access (' + e.message + ').';
  } finally {
    SOFT_COPY_BUSY_ = false;
  }
}

/** trashDriveFile_ (Code.gs): a deleted letter's soft copy goes to the trash with it. */
function trashSoftCopyOf_(fileId) {
  try {
    const props = PropertiesService.getScriptProperties();
    const softId = props.getProperty(SOFT_COPY_PREFIX + fileId);
    if (!softId) return;
    try { DriveApp.getFileById(softId).setTrashed(true); } catch (e) { console.warn('Soft copy not trashed: ' + e.message); }
    props.deleteProperty(SOFT_COPY_PREFIX + fileId);
  } catch (e) {}
}

/**
 * Puts the soft copy with the despatch number on it (made in the browser by "Record issue")
 * in place of the soft copy, keeping its Drive file (same link and sharing). The new bytes must
 * be the same kind of file. Returns '' or a note for the person.
 */
function saveStampedSoftCopy_(softFileId, storedName, storedMime, stamped) {
  if (!stamped || !stamped.data || !softFileId) return '';
  try {
    const bytes = Utilities.base64Decode(String(stamped.data));
    if (bytes.length > APP.MAX_FILE_BYTES) throw new Error('it is larger than 10 MB');
    const mime = validateFileType_(storedName || 'letter', storedMime, bytes);
    if (mime !== storedMime) throw new Error('it is a different kind of file');
    Drive.Files.update({}, softFileId, Utilities.newBlob(bytes, mime, storedName));
    return '';
  } catch (e) {
    console.warn('Soft copy not stamped: ' + e.message);
    return ' The despatch number could not be put on the soft copy (' + e.message + ').';
  }
}

/**
 * "Record issue". payload: { documentId, despatchNo (typed from the office register), issuedOn 'yyyy-mm-dd', mode, referenceNumber,
 * file: { data, fileName, mimeType } (the final, signed letter, optional: it can be uploaded later),
 * softCopy: { data } (the soft copy with the despatch number printed on it by the browser, optional) }.
 * Allowed for the diary and despatch coordinator, the person who wrote the letter, and Publishers and Administrators.
 */
function recordLetterIssue(payload) {
  const me = letterUser_();
  payload = payload || {};
  const docId = String(payload.documentId || '');
  const mode = DESPATCH.MODES.find(function(m) { return m === String(payload.mode || ''); });
  if (!mode) throw new Error('Choose how the letter was sent.');
  const day = String(payload.issuedOn || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Enter the date of issue.');
  const issuedOn = new Date(day + 'T12:00:00');
  if (isNaN(issuedOn.getTime()) || issuedOn.getTime() > Date.now() + 86400000) throw new Error('The date of issue cannot be in the future.');
  const ref = clean_(payload.referenceNumber, 100);
  if (!ref) throw new Error('Write the letter number as it is on the signed letter.');
  const despatchNo = typedNumber_(payload.despatchNo);
  if (!despatchNo) throw new Error('Type the despatch number from the office despatch register.');

  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[docId];
  if (!entry) throw new Error('This letter has no despatch number yet: it is entered when the letter is approved (Closed), or when the action is reported with “Email the Dispatch Clerk” ticked.');
  if (entry.r[DC['Issued At']]) throw new Error('The issue of this letter is already recorded.');
  const office = String(entry.r[DC['Office']]);
  const year = Utilities.formatDate(issuedOn, Session.getScriptTimeZone(), 'yyyy');
  const by = despatchByDoc_();
  const clash = Object.keys(by).find(function(k) {
    const x = by[k].r;
    return k !== docId && String(x[DC['Office']]) === office && String(x[DC['Despatch No.']]).toLowerCase() === despatchNo.toLowerCase() &&
      (!toDate_(x[DC['Issued At']]) || Utilities.formatDate(toDate_(x[DC['Issued At']]), Session.getScriptTimeZone(), 'yyyy') === year);
  });
  if (clash) throw new Error('Despatch No. ' + despatchNo + ' is already recorded for "' + by[clash].r[DC['Subject']] + '". Check the office despatch register.');
  const item = despatchIssuer_(me, entry);

  // The final letter, checked before anything is changed.
  const signed = payload.file && payload.file.data ? checkedUpload_(payload.file, 'signed letter') : null;

  const found = documentRow_(docId);
  if (!found) throw new Error('That document no longer exists.');
  const r = found.r;
  const softFileId = String(r[8] || '');
  const softName = String(r[6] || '');
  const softMime = String(r[7] || '');
  let saved = null;
  if (signed) {
    saved = saveFinalLetterFile_(r, signed, ref, issuedOn);
    r[6] = saved.storedName;
    r[7] = saved.mime;
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = found.sh;
    const set = function(col, value) {
      const cell = sh.getRange(found.row, col);
      cell.setNumberFormat(value instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@');
      cell.setValue(value);
    };
    set(4, ref);
    set(5, issuedOn);
    if (saved) { set(7, r[6]); set(8, r[7]); set(9, saved.fileId); }

    const reg = despatchSheet_();
    const er = entry.r;
    er[DC['Despatch No.']] = despatchNo;
    er[DC['Year']] = year;
    er[DC['Issued At']] = issuedOn;
    er[DC['Mode']] = mode;
    er[DC['Issued By']] = me.email;
    er[DC['Reference No.']] = ref;
    // Draft File ID: the soft copy (with the despatch number on it), kept beside the final letter.
    er[DC['Draft File ID']] = softFileId;
    if (saved) er[DC['Signed File ID']] = saved.fileId;
    const range = reg.getRange(entry.row, 1, 1, DESPATCH.HEADERS.length);
    range.setNumberFormats([er.map(function(v) { return v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@'; })]);
    range.setValues([er]);

    if (item) {
      const ir = item.r;
      addHistory_(ir, me.email, 'Issued', 'Despatch No. ' + er[DC['Despatch No.']] + ', letter No. ' + ref + ', ' +
        mode.toLowerCase() + ', ' + formatDay_(issuedOn) + (saved ? ' (final letter uploaded)' : ''), [], []);
      writeLetterItem_(lettersSheet_(), item.row, ir);
    }
    audit_(me.email, 'LETTER_ISSUED', docId, er[DC['Despatch No.']] + ' | ' + mode + (saved ? ' | final ' + saved.fileId : ''));
  } finally {
    lock.releaseLock();
  }
  // The soft copy gets the despatch number (same Drive file), then stays beside the final letter.
  const stampNote = payload.softCopy && payload.softCopy.data ? saveStampedSoftCopy_(softFileId, softName, softMime, payload.softCopy) : '';
  const keepNote = saved ? keepSoftCopy_(softFileId, saved.fileId, r) : '';
  clearPublicCache_();
  return { message: 'Issue recorded: despatch No. ' + despatchNo + ', ' + mode.toLowerCase() + ', ' + formatDay_(issuedOn) + '.' +
    (payload.softCopy && payload.softCopy.data && !stampNote ? ' The despatch number is on the soft copy.' : '') +
    (saved ? ' The final letter is now the letter on the website; the soft copy is kept with it in View action history.'
      : ' Upload the final (signed) letter when you have it: "Upload final letter" in My letters.') + stampNote + keepNote };
}

/**
 * "Upload final letter": the signed letter as sent, for a letter whose issue is recorded without
 * one. payload: { documentId, file: { data, fileName, mimeType } }. It becomes the letter on the
 * website; the soft copy (with the despatch number) is kept beside it in View action history.
 */
function uploadFinalLetter(payload) {
  const me = letterUser_();
  payload = payload || {};
  const docId = String(payload.documentId || '');
  if (!payload.file || !payload.file.data) throw new Error('Choose the final letter (scan or photo of the signed letter).');
  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[docId];
  if (!entry) throw new Error('This letter is not in the despatch register.');
  if (!entry.r[DC['Issued At']]) throw new Error('Record the issue of this letter first (despatch number, date and mode).');
  if (entry.r[DC['Signed File ID']]) throw new Error('The final letter is already uploaded.');
  const item = despatchIssuer_(me, entry);
  const signed = checkedUpload_(payload.file, 'signed letter');

  const found = documentRow_(docId);
  if (!found) throw new Error('That document no longer exists.');
  const r = found.r;
  const softFileId = String(r[8] || '');
  const saved = saveFinalLetterFile_(r, signed, String(r[3] || entry.r[DC['Reference No.']] || ''), toDate_(entry.r[DC['Issued At']]) || toDate_(r[4]));
  r[6] = saved.storedName;
  r[7] = saved.mime;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // The row may have moved while the file was saved: find it again.
    const again = documentRow_(docId);
    if (!again || String(again.r[8]) !== softFileId) {
      try { DriveApp.getFileById(saved.fileId).setTrashed(true); } catch (e) {}
      throw new Error('This letter changed while the file was uploading. Reload the page and try again.');
    }
    [[7, saved.storedName], [8, saved.mime], [9, saved.fileId]].forEach(function(x) {
      const cell = again.sh.getRange(again.row, x[0]);
      cell.setNumberFormat('@');
      cell.setValue(x[1]);
    });
    DESPATCH_BY_DOC_ = null;
    const current = despatchByDoc_()[docId];
    const reg = despatchSheet_();
    reg.getRange(current.row, DC['Signed File ID'] + 1).setNumberFormat('@').setValue(saved.fileId);
    reg.getRange(current.row, DC['Draft File ID'] + 1).setNumberFormat('@').setValue(softFileId);
    if (item) {
      addHistory_(item.r, me.email, 'Final letter uploaded', 'Despatch No. ' + String(current.r[DC['Despatch No.']]) + ': the signed letter as sent.', [], []);
      writeLetterItem_(lettersSheet_(), item.row, item.r);
    }
    audit_(me.email, 'FINAL_LETTER_UPLOADED', docId, saved.fileId);
  } finally {
    lock.releaseLock();
  }
  const keepNote = keepSoftCopy_(softFileId, saved.fileId, r);
  clearPublicCache_();
  return { message: 'Final letter uploaded. It is now the letter on the website; the soft copy is kept with it in View action history.' + keepNote };
}

/**
 * Owner tool, run once: letters issued before 21 Dec 2026 had their soft copy made private
 * ("[Unsigned draft]"). This keeps each one beside its final letter with the same access, so it
 * opens from View action history. Safe to run again.
 */
function shareSoftCopies() {
  requireRole_(['Administrator']);
  DESPATCH_BY_DOC_ = null;
  const by = despatchByDoc_();
  let done = 0;
  let notes = '';
  Object.keys(by).forEach(function(docId) {
    const er = by[docId].r;
    const finalId = String(er[DC['Signed File ID']] || '');
    const softId = String(er[DC['Draft File ID']] || '');
    if (!finalId || !softId) return;
    const found = documentRow_(docId);
    if (!found) return;
    const note = keepSoftCopy_(softId, finalId, found.r);
    if (note) notes += note; else done++;
  });
  const message = done + ' soft cop' + (done === 1 ? 'y is' : 'ies are') + ' now kept with their final letters.' + notes;
  Logger.log(message);
  clearPublicCache_();
  return { message: message };
}

/** For "View action history": a letter's despatch number and the link to its soft copy, or null. */
function despatchForTrail_(docId, viewerEmail) {
  let x = null;
  try { x = despatchByDoc_()[String(docId)]; } catch (e) { return null; }
  if (!x || !x.r[DC['Issued At']]) return null;
  const softId = String(x.r[DC['Draft File ID']] || '');
  const finalId = String(x.r[DC['Signed File ID']] || '');
  return {
    no: String(x.r[DC['Despatch No.']] || ''),
    issued: formatDay_(toDate_(x.r[DC['Issued At']])),
    final: !!finalId,
    softUrl: softId && finalId ? 'https://drive.google.com/file/d/' + encodeURIComponent(softId) + '/view' +
      (viewerEmail ? '?authuser=' + encodeURIComponent(viewerEmail) : '') : ''
  };
}
