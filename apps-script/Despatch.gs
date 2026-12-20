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
    signed: !!r[DC['Signed File ID']]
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
 * "Record issue". payload: { documentId, despatchNo (typed from the office register), issuedOn 'yyyy-mm-dd', mode, referenceNumber,
 * file: { data, fileName, mimeType } (the signed copy, optional) }.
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
  const item = readLetterItems_().find(function(x) { return String(x.r[LC['ID']]) === String(entry.r[DC['Item ID']]); });
  const writer = item ? normaliseEmail_(item.r[LC['Assignee Email']]) : '';
  if (!(me.isManager || writer === me.email || isDiaryClerk_(me.email))) {
    throw new Error('Only the diary and despatch coordinator, the person who wrote the letter, or a Publisher, can record its issue.');
  }

  // The signed copy, checked before anything is changed.
  let signed = null;
  if (payload.file && payload.file.data) {
    const bytes = Utilities.base64Decode(String(payload.file.data));
    if (bytes.length > APP.MAX_FILE_BYTES) throw new Error('File exceeds the 10 MB upload limit.');
    const fileName = safeFileName_(payload.file.fileName || 'signed letter');
    signed = { bytes: bytes, fileName: fileName, mime: validateFileType_(fileName, payload.file.mimeType, bytes) };
  }

  const found = documentRow_(docId);
  if (!found) throw new Error('That document no longer exists.');
  const r = found.r;
  let newFileId = '';
  const draftFileId = String(r[8] || '');
  if (signed) {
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
      throw new Error('The signed copy could not be saved: ' + e.message);
    }
    newFileId = file.getId();
    r[6] = storedName;
    r[7] = signed.mime;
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
    if (newFileId) { set(7, r[6]); set(8, r[7]); set(9, newFileId); }

    const reg = despatchSheet_();
    const er = entry.r;
    er[DC['Despatch No.']] = despatchNo;
    er[DC['Year']] = year;
    er[DC['Issued At']] = issuedOn;
    er[DC['Mode']] = mode;
    er[DC['Issued By']] = me.email;
    er[DC['Reference No.']] = ref;
    if (newFileId) { er[DC['Signed File ID']] = newFileId; er[DC['Draft File ID']] = draftFileId; }
    const range = reg.getRange(entry.row, 1, 1, DESPATCH.HEADERS.length);
    range.setNumberFormats([er.map(function(v) { return v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@'; })]);
    range.setValues([er]);

    if (item) {
      const ir = item.r;
      addHistory_(ir, me.email, 'Issued', 'Despatch No. ' + er[DC['Despatch No.']] + ', letter No. ' + ref + ', ' +
        mode.toLowerCase() + ', ' + formatDay_(issuedOn) + (newFileId ? ' (signed copy uploaded)' : ''), [], []);
      writeLetterItem_(lettersSheet_(), item.row, ir);
    }
    audit_(me.email, 'LETTER_ISSUED', docId, er[DC['Despatch No.']] + ' | ' + mode + (newFileId ? ' | signed ' + newFileId : ''));
  } finally {
    lock.releaseLock();
  }
  // The unsigned draft stays in Drive for the record, but nobody else can open it now.
  if (newFileId && draftFileId) {
    try {
      const old = DriveApp.getFileById(draftFileId);
      old.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      try { syncGroupShares_(old, []); } catch (e) {}
      old.setName('[Unsigned draft] ' + old.getName());
    } catch (e) { console.warn('Unsigned draft not made private: ' + e.message); }
  }
  clearPublicCache_();
  return { message: 'Issue recorded: despatch No. ' + entry.r[DC['Despatch No.']] + ', ' + mode.toLowerCase() + ', ' + formatDay_(issuedOn) + '.' +
    (newFileId ? ' The signed copy is now the letter on the website.' : '') };
}
