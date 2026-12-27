/**
 * DIET Chamba WebSite - "Save" beside Print and Download PDF (user, 27 Dec 2026).
 *
 * A letter or reply that was made with the questions can be saved without printing it, and opened
 * again later from To do. It is a private note of its writer: no document, no number, no line in the
 * despatch register, no step in the history of the letter that it answers, and nobody else sees it.
 * Its first Print or Download PDF records it (ToSign.gs) and removes the saved one. A letter that is
 * recorded already can be saved too: then "Edit letter" opens the saved words, and the record keeps
 * the letter as it was printed until it is printed again.
 *
 * Attachments chosen from the phone or computer are kept as files in the owner's own Drive folder.
 */
const SAVED_LETTERS = {
  SHEET: 'Saved Letters',
  // Files: [{ n (place in the list), title, and id, name, mime of a file kept here, or doc: an enclosure on the website }]
  HEADERS: ['Key', 'Writer', 'Saved At', 'Title', 'Addressed To', 'Item ID', 'Document ID', 'Files', 'Answers'],
  FOLDER_PROP: 'SAVED_LETTERS_FOLDER_ID',
  MAX_FILES: 20
};
const SL = {};
SAVED_LETTERS.HEADERS.forEach(function(h, i) { SL[h] = i; });

function savedRows_() {
  const rows = snapRows_(SAVED_LETTERS.SHEET, SAVED_LETTERS.HEADERS.length);
  if (rows) return rows;
  const sh = db_().getSheetByName(SAVED_LETTERS.SHEET);
  return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, SAVED_LETTERS.HEADERS.length).getValues() : [];
}

/** The saved letter of this person with this key: { row, r, files }, or null. */
function savedLetter_(email, key) {
  const rows = savedRows_();
  const at = rows.findIndex(function(r) { return String(r[SL['Key']]) === String(key) && normaliseEmail_(r[SL['Writer']]) === email; });
  return at < 0 ? null : { row: at + 2, r: rows[at], files: savedFiles_(rows[at]) };
}
function savedFiles_(r) {
  try { return JSON.parse(String(r[SL['Files']] || '[]')); } catch (e) { return []; }
}
function mySavedLetter_(key) {
  const found = savedLetter_(letterUser_().email, key);
  if (!found) throw new Error('This saved letter is not here any more. It was deleted, or printed or downloaded in the meantime. Reload the page.');
  return found;
}

/** The owner's own folder, not inside the documents folder: people with a role can open that one. */
function savedFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(SAVED_LETTERS.FOLDER_PROP);
  if (id) return DriveApp.getFolderById(id);
  return withScriptLock_(function() {
    const made = props.getProperty(SAVED_LETTERS.FOLDER_PROP);
    if (made) return DriveApp.getFolderById(made);
    const folder = DriveApp.createFolder('DIET Chamba WebSite – Saved letters (do not delete)');
    props.setProperty(SAVED_LETTERS.FOLDER_PROP, folder.getId());
    return folder;
  });
}

/**
 * "Save". payload: { key, title, to, itemId ('' for a new letter), docId (when it is recorded already), answers,
 * files: [{ n, title, id (kept here already) or doc (an enclosure on the website) }] }. New files follow with
 * addSavedFile. Returns { savedAt }.
 */
function saveLetterForLater(payload) {
  const me = letterUser_();
  payload = payload || {};
  const key = clean_(payload.key, 60);
  const answers = String(payload.answers || '');
  if (!key || !answers) throw new Error('The letter could not be saved. Reload the page.');
  if (answers.length > TO_SIGN.MAX) throw new Error('This letter is too long to be saved.');
  const docId = String(payload.docId || '');
  const record = docId ? unsignedLetters_()[docId] : null;
  if (docId && !(record && record.writer === me.email && record.key === key)) throw new Error('The signed copy of this letter is already here, so it cannot be changed. Reload the page.');
  const now = new Date();
  let gone = [];
  withScriptLock_(function() {
    const sh = ensureSheet_(db_(), SAVED_LETTERS.SHEET, SAVED_LETTERS.HEADERS);
    const old = savedLetter_(me.email, key);
    const files = [];
    (Array.isArray(payload.files) ? payload.files : []).slice(0, SAVED_LETTERS.MAX_FILES).forEach(function(x) {
      const kept = x.id && old && old.files.find(function(f) { return f.id === String(x.id); });
      if (kept) files.push(Object.assign({}, kept, { n: Number(x.n) || 0, title: clean_(x.title, 300) }));
      else if (x.doc) files.push({ n: Number(x.n) || 0, title: clean_(x.title, 300), doc: String(x.doc) });
    });
    gone = old ? old.files.filter(function(f) { return f.id && !files.some(function(x) { return x.id === f.id; }); }) : [];
    const row = [key, me.email, now, clean_(payload.title, 400), clean_(payload.to, 300), String(payload.itemId || ''), docId, JSON.stringify(files), answers];
    if (!old) { appendTextRow_(sh, row); return; }
    const cells = sh.getRange(old.row, 1, 1, row.length);
    cells.setNumberFormats([row.map(function(v) { return v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : '@'; })]);
    cells.setValues([row]);
  });
  gone.forEach(function(f) { trashDriveFile_(f.id); });
  noteChange_();
  return { savedAt: Utilities.formatDate(now, Session.getScriptTimeZone(), 'h:mm a') };
}

/** One attachment of a saved letter. payload: { key, n, title, data, fileName, mimeType }. Returns { id }. */
function addSavedFile(payload) {
  const me = letterUser_();
  payload = payload || {};
  if (mySavedLetter_(payload.key).files.length >= SAVED_LETTERS.MAX_FILES) throw new Error('At most ' + SAVED_LETTERS.MAX_FILES + ' attachments can be saved.');
  const f = issueUpload_(payload, 'attachment');
  if (!f) throw new Error('Choose the file.');
  const id = savedFolder_().createFile(Utilities.newBlob(f.bytes, f.mime, f.fileName)).getId();
  try {
    withScriptLock_(function() {
      const found = mySavedLetter_(payload.key);
      const files = found.files.concat({ n: Number(payload.n) || 0, title: clean_(payload.title, 300), id: id, name: f.fileName, mime: f.mime });
      db_().getSheetByName(SAVED_LETTERS.SHEET).getRange(found.row, SL['Files'] + 1).setNumberFormat('@').setValue(JSON.stringify(files));
    });
  } catch (e) {
    trashDriveFile_(id);
    throw e;
  }
  return { id: id };
}

/** Opens a saved letter: as getUnsignedLetter, and { itemId, files: with file: true for those to be read with getSavedFile }. */
function getSavedLetter(key) {
  return savedAnswer_(mySavedLetter_(key));
}
function savedAnswer_(found) {
  const docs = documentsById_();
  return { docId: String(found.r[SL['Document ID']] || ''), key: String(found.r[SL['Key']]), itemId: String(found.r[SL['Item ID']] || ''), saved: true,
    answers: String(found.r[SL['Answers']]),
    enclosures: found.files.filter(function(f) { return f.id || docs[f.doc]; }).sort(function(a, b) { return a.n - b.n; }).map(function(f) {
      return f.id ? { id: f.id, title: f.title, name: f.name, file: true } : { id: f.doc, title: f.title, name: docs[f.doc].fileName };
    }) };
}

/** An attachment of the person's own saved letter: { data (base64), name, mimeType }. */
function getSavedFile(key, fileId) {
  const f = mySavedLetter_(key).files.find(function(x) { return x.id && x.id === String(fileId); });
  if (!f) throw new Error('This attachment is not here any more.');
  return { data: Utilities.base64Encode(DriveApp.getFileById(f.id).getBlob().getBytes()), name: f.name, mimeType: f.mime };
}

/** "Delete" on a saved letter. A letter that was printed stays recorded as it was printed. */
function deleteSavedLetter(key) {
  mySavedLetter_(key);
  forgetSaved_(function(r) { return String(r[SL['Key']]) === String(key) && normaliseEmail_(r[SL['Writer']]) === letterUser_().email; });
  noteChange_();
  return { message: 'The saved letter is deleted.' };
}

/** Removes the saved letters that test(row) is true for, with their files: deleted, or recorded now, or signed. */
function forgetSaved_(test) {
  const gone = [];
  withScriptLock_(function() {
    const rows = savedRows_();
    for (let i = rows.length - 1; i >= 0; i--) {
      if (!rows[i][SL['Key']] || !test(rows[i])) continue;
      savedFiles_(rows[i]).forEach(function(f) { if (f.id) gone.push(f.id); });
      db_().getSheetByName(SAVED_LETTERS.SHEET).deleteRow(i + 2);
    }
  });
  gone.forEach(function(id) { trashDriveFile_(id); });
}

/** For To do: the letters this person saved. Nobody else gets them. */
function savedForClient_(me) {
  return savedRows_().filter(function(r) { return r[SL['Key']] && normaliseEmail_(r[SL['Writer']]) === me.email; }).map(function(r) {
    const at = toDate_(r[SL['Saved At']]);
    return { key: String(r[SL['Key']]), title: String(r[SL['Title']] || 'Letter without a subject'), to: String(r[SL['Addressed To']] || ''),
      itemId: String(r[SL['Item ID']] || ''), docId: String(r[SL['Document ID']] || ''),
      at: at ? Utilities.formatDate(at, Session.getScriptTimeZone(), 'd MMM yyyy, h:mm a') : '' };
  });
}
