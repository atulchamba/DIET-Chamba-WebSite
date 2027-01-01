/**
 * DIET Chamba WebSite - documents open inside the website (user, 26 Dec 2026: "When view button is
 * pressed, select an account window pops up. It should open without that").
 *
 * That window belongs to the phone's Google Drive app, which catches every drive.google.com link.
 * So the staff pages ask the server for the file (openDocument) and show it themselves
 * (ViewerUi.html). The script runs as the website owner and can read every file: who may open
 * which one is therefore decided here, by the same rules that give people their links.
 */

const VIEWER = {
  MAX_BYTES: 10 * 1024 * 1024,   // the upload limit; a larger file (Drive inbox) opens in Google Drive
  SHOWN: /^(application\/pdf|image\/(jpeg|png|gif|webp)|text\/(plain|csv))$/,
  // Office files are turned into a PDF by Google: file type -> the Google type to convert with.
  CONVERT: {
    'application/msword': 'document',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
    'application/rtf': 'document',
    'text/rtf': 'document',
    'application/vnd.oasis.opendocument.text': 'document',
    'application/vnd.ms-excel': 'spreadsheet',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'spreadsheet',
    'application/vnd.oasis.opendocument.spreadsheet': 'spreadsheet',
    'application/vnd.ms-powerpoint': 'presentation',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'presentation',
    'application/vnd.oasis.opendocument.presentation': 'presentation'
  }
};

/**
 * The file behind a View button or link, for the person signed in.
 * original: true gives the file as it was uploaded (Download), not turned into a PDF.
 * A file that was replaced (Manage.gs) opens for those who may edit its document, with old set; an
 * older link to it shows everybody else the present file.
 * Returns { name, title, mimeType, data (base64), canSave, converted (shown as a PDF) } or, when it cannot be sent,
 * { name, title, canSave, reason: 'big' | 'type' }.
 */
function openDocument(fileId, original) {
  let id = String(fileId || '');
  if (!/^[\w-]{10,100}$/.test(id)) throw new Error('This document could not be found.');
  // One snapshot for the three questions: each sheet is read once.
  const access = withSnapshot_(function() {
    const me = letterUser_();
    id = presentFile_(me, id);
    if (unsignedFile_(id)) throw new Error(UNSIGNED_TEXT);   // for everyone; Administrators have getUnsignedCopy
    return fileAccess_(me, id);
  });
  if (!access) throw new Error('You cannot open this document. It may have been made private or unpublished. Reload the page to see the latest list. You are signed in as ' + currentUser_() + '.');
  if (original && !access.canSave) throw new Error('This document is private: it can be read here, but not downloaded.');

  let file;
  try {
    file = DriveApp.getFileById(id);
    if (file.isTrashed()) file = null;
  } catch (e) { file = null; }
  if (!file) throw new Error('The file of this document is no longer in Google Drive.');
  const out = { name: file.getName(), title: access.title, canSave: access.canSave };
  if (file.getSize() > VIEWER.MAX_BYTES) { out.reason = 'big'; return out; }

  let blob = file.getBlob();
  const type = String(blob.getContentType() || '').toLowerCase().split(';')[0];
  if (!original && VIEWER.CONVERT[type]) {
    blob = pdfOfOfficeFile_(blob, VIEWER.CONVERT[type]);
    if (!blob) { out.reason = 'type'; return out; }
    out.converted = true;
  } else if (!original && !VIEWER.SHOWN.test(type)) {
    out.reason = 'type';
    return out;
  }
  const bytes = blob.getBytes();
  if (bytes.length > VIEWER.MAX_BYTES) { out.reason = 'big'; return out; }
  out.mimeType = original ? type : String(blob.getContentType()).toLowerCase().split(';')[0];
  out.data = Utilities.base64Encode(bytes);
  return out;
}

/**
 * May this person open the file? null, or { canSave, title }.
 * canSave (Download, Print): as in Google Drive, where people who can only view a Private file get
 * neither; the person who wrote or uploaded it, and those who issue it, need it on paper.
 */
function fileAccess_(me, fileId) {
  const docs = documentsById_();
  const doc = documentOfFile_(docs, fileId);
  const access = accessFor_(me.email);
  const known = !!access.role || access.groups.length > 0 || !!access.letters;   // registered for the Users' area
  // Only files of the register, or linked in the person's own lists: the owner's Drive holds others.
  // An office that received the letter gets its signed copy, not the copies before it (Received.gs).
  const received = doc && !me.role && !isHeadOf_(me.email, doc.office) && normaliseEmail_(doc.uploadedBy) !== me.email && receivedBy_(me.email, doc);
  if (received && fileId !== doc.fileId) return null;
  if (!(doc && known && (me.role || canOpenLetter_(me, doc))) && !linkedForUser_(me, fileId)) return null;
  const canSave = !!me.role || !!received || (!!doc && (!isStaffOnly_(doc.visibility) && doc.status === 'Published' ||
    normaliseEmail_(doc.uploadedBy) === me.email || issuesLetter_(me, doc.id)));
  return { canSave: canSave, title: doc ? doc.title : '' };
}

/** True for the file of a letter whose signed copy is not here yet (ToSign.gs). */
function unsignedFile_(fileId) {
  const docs = documentsById_();
  return Object.keys(unsignedLetters_()).some(function(id) { return docs[id] && docs[id].fileId === fileId; });
}

/** The file to open for a link: the present one when the file was replaced and this person may not edit the document. */
function presentFile_(me, fileId) {
  const old = oldFiles_().find(function(f) { return f.fileId === fileId; });
  const doc = old && documentsById_()[old.doc];
  if (!doc) return fileId;
  return documentRights_(documentUser_(me.email), doc).edit ? fileId : doc.fileId;
}

/** The document a file belongs to: its own file, or the soft copy or signed letter kept at its issue. */
function documentOfFile_(docs, fileId) {
  const own = Object.keys(docs).find(function(k) { return docs[k].fileId === fileId; });
  if (own) return docs[own];
  const old = oldFiles_().find(function(f) { return f.fileId === fileId; });
  if (old) return docs[old.doc] || null;
  const by = despatchByDoc_();
  const issued = Object.keys(by).find(function(k) {
    return [by[k].r[DC['Soft Copy File ID']], by[k].r[DC['Signed File ID']]].map(String).indexOf(fileId) !== -1;
  });
  return issued ? docs[issued] || null : null;
}

/** True for the people who record the issue of this letter: they already get its file to number it. */
function issuesLetter_(me, docId) {
  const entry = despatchByDoc_()[docId];
  if (!entry) return false;
  try { issueItemFor_(me, entry); return true; } catch (e) { return false; }
}

/**
 * True when the person's own lists carry a link to this file: letters they wrote, act on, review
 * or issue, with their enclosures. Only the links that the server made count (LINK_KEYS_), never
 * text that somebody typed.
 */
const LINK_KEYS_ = { url: 1, viewUrl: 1, docUrl: 1, softUrl: 1, signedUrl: 1 };
function linkedForUser_(me, fileId) {
  const start = 'https://drive.google.com/file/d/' + fileId + '/view';
  const has = function(x) {
    if (!x || typeof x !== 'object') return false;
    return Object.keys(x).some(function(k) {
      const v = x[k];
      return typeof v === 'string' ? LINK_KEYS_[k] === 1 && v.indexOf(start) === 0 : has(v);
    });
  };
  return [getMyLetters, getMembersPageData].some(function(read) {
    try { return has(read()); } catch (e) { return false; }   // e.g. no Users' area for this person
  });
}

/** A Word, Excel or PowerPoint file as a PDF blob, or null when Google cannot convert it. */
function pdfOfOfficeFile_(blob, kind) {
  let temp = null;
  try {
    temp = Drive.Files.create({ name: 'To show on the website (deleted at once)', mimeType: 'application/vnd.google-apps.' + kind }, blob);
    return DriveApp.getFileById(temp.id).getAs('application/pdf');
  } catch (e) {
    console.warn('Not turned into a PDF: ' + e.message);
    return null;
  } finally {
    if (temp) { try { Drive.Files.remove(temp.id); } catch (e) { DriveApp.getFileById(temp.id).setTrashed(true); } }
  }
}
