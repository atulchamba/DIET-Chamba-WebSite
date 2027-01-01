/**
 * DIET Chamba WebSite - deleted letters are kept in Google Drive (user, 29 Dec 2026).
 *
 * "Delete" first makes a folder for the letter in "Deleted documents", with a record page and every file of the
 * letter, its enclosures and its replies, numbered in the order they happened:
 *   00 Record, 01 Letter, 02 Enclosure, 03 Reply, 04 Enclosure of the reply ...
 * Only then is the letter deleted (deleteDocument in Code.gs). If one file cannot be kept, nothing is deleted.
 *
 * The files are copied and the originals go to the Drive trash as before: a copy has none of the shares of the
 * original, so only the owner and the Administrators, who can see the folder, can open it.
 * A Google Form made for the letter is closed, and moved here with its answers if it has any (LetterForm.gs).
 * A letter that was written here and never signed has no file; the record says so. "Start afresh" keeps no copies.
 */
const DELETED = { FOLDER_PROP: 'DELETED_FOLDER_ID', NAME: 'DIET Chamba WebSite – Deleted documents' };

/** The owner's own folder, not inside the documents folder: people with a role can open that one. */
function deletedFolder_() {
  const props = PropertiesService.getScriptProperties();
  const known = function() {
    const id = props.getProperty(DELETED.FOLDER_PROP);
    if (!id) return null;
    const folder = DriveApp.getFolderById(id);
    if (folder.isTrashed()) folder.setTrashed(false);
    return folder;
  };
  return known() || withScriptLock_(function() {
    const made = known();
    if (made) return made;
    const folder = DriveApp.createFolder(DELETED.NAME);
    props.setProperty(DELETED.FOLDER_PROP, folder.getId());
    shareDeletedFolder_();
    return folder;
  });
}

/** Exactly the Administrators can look into the folder. Also called when they change (applySheetLocks_). Never throws. */
function shareDeletedFolder_() {
  try {
    const id = PropertiesService.getScriptProperties().getProperty(DELETED.FOLDER_PROP);
    if (!id) return;
    const folder = DriveApp.getFolderById(id);
    const owner = websiteOwnerEmail_();
    const want = getStaffList_().filter(function(s) { return s.role === 'Administrator'; })
      .map(function(s) { return normaliseEmail_(s.email); }).filter(function(e) { return e && e !== owner; });
    const have = folder.getViewers().map(function(u) { return normaliseEmail_(u.getEmail()); });
    have.filter(function(e) { return e && want.indexOf(e) === -1; }).forEach(function(e) { folder.removeViewer(e); });
    want.filter(function(e) { return have.indexOf(e) === -1; }).forEach(function(e) {
      try { folder.addViewer(e); } catch (err) { console.warn('Deleted documents not shared with ' + e + ': ' + err.message); }
    });
  } catch (e) { console.error('Sharing of the deleted documents not updated: ' + e.message); }
}

/** The documents deleted with this one: { id: true }. data: all rows of Documents. Changes nothing. */
function deletedWith_(id, data) {
  const gone = {};
  gone[id] = true;
  readLetterItems_().forEach(function(x) {
    if (String(x.r[LC['Document ID']]) === id) splitIds_(x.r[LC['Reply Document ID']]).forEach(function(reply) { gone[reply] = true; });
  });
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 1; i < data.length; i++) {
      const did = String(data[i][0]);
      if (did && !gone[did] && gone[String(data[i][ENCLOSURE_COL - 1] || '')]) { gone[did] = true; grew = true; }
    }
  }
  return gone;
}

/**
 * What is to be kept, in the order it happened: the letter with its enclosures, then each reply with its own.
 * Returns [{ id, what, files: [{ id, what }] }].
 */
function deletedPlan_(id, data, gone) {
  const rows = data.filter(function(r, i) { return i > 0 && gone[String(r[0])]; });
  const time = function(r) { const t = toDate_(r[12]); return t ? t.getTime() : 0; };
  rows.sort(function(a, b) { return time(a) - time(b); });
  const parent = function(r) { return String(r[ENCLOSURE_COL - 1] || ''); };
  const unsigned = unsignedLetters_();
  const old = oldFiles_();
  const despatch = despatchByDoc_();
  const out = [];
  const seen = {};
  const add = function(r, what) {
    const did = String(r[0]);
    if (seen[did]) return;
    seen[did] = true;
    const files = [];
    const file = function(fid, name) {
      fid = String(fid || '');
      if (fid && !files.some(function(f) { return f.id === fid; })) files.push({ id: fid, what: name });
    };
    old.filter(function(f) { return f.doc === did; }).forEach(function(f) { file(f.fileId, what + ' (earlier file, replaced)'); });
    if (unsigned[did]) {   // the document's own file is only a page saying that the signed copy is awaited
      if (unsigned[did].file) file(unsigned[did].file.id, what + ' (unsigned)');
    } else {
      const line = despatch[did] && despatch[did].r;
      if (line) {
        if (String(line[DC['Draft File ID']] || '') !== String(r[8])) file(line[DC['Draft File ID']], what + ' (unsigned draft)');
        if (String(line[DC['Soft Copy File ID']] || '') !== String(r[8])) file(line[DC['Soft Copy File ID']], what + ' (copy with despatch number)');
      }
      file(r[8], what);
      issueCompanionFiles_(String(r[8])).forEach(function(fid) { file(fid, what + ' (other issued copy)'); });
    }
    out.push({ id: did, what: what, unsigned: !!unsigned[did], files: files });
    rows.filter(function(x) { return parent(x) === did; }).forEach(function(x) {
      add(x, /^Reply|of the reply$/.test(what) ? 'Enclosure of the reply' : 'Enclosure');
    });
  };
  const first = rows.find(function(r) { return String(r[0]) === id; });
  add(first, parent(first) ? 'Enclosure' : 'Letter');
  rows.filter(function(r) { return !gone[parent(r)]; }).forEach(function(r) { add(r, 'Reply'); });
  return out;
}

/** The same text for the same letters and files: compared again before the delete, as a reply may come in between. */
function deletedPlanKey_(plan) {
  return JSON.stringify(plan.map(function(x) { return [x.id, x.files.map(function(f) { return f.id; })]; }));
}

/**
 * Keeps a copy of a document that is about to be deleted. me: from requireDocumentUser_. Returns
 * { folder, key, drafts: the unsigned drafts, which nothing else removes }. Throws, with nothing left behind and nothing deleted, when anything cannot be kept.
 */
function keepDeleted_(me, id) {
  const data = db_().getSheetByName(APP.SHEET).getDataRange().getValues();
  const target = data.find(function(r, i) { return i > 0 && String(r[0]) === id; });
  if (!target) throw new Error('Document not found.');
  checkDelete_(me, target, data);
  let folder = null;
  try {
    const plan = deletedPlan_(id, data, deletedWith_(id, data));
    const docs = documentsById_();
    folder = deletedFolder_().createFolder(deletedName_(docs[id]));
    let n = 0;
    plan.forEach(function(x) {
      x.files.forEach(function(f) {
        n++;
        f.no = ('0' + n).slice(-2);
        const file = driveFileOrNull_(f.id);
        if (!file) { f.missing = true; return; }
        f.name = f.no + ' ' + f.what + ' - ' + file.getName();
        const binned = file.isTrashed();   // someone put it in the Drive trash by hand
        if (binned) file.setTrashed(false);
        try { file.makeCopy(f.name, folder); } finally { if (binned) file.setTrashed(true); }
      });
    });
    Drive.Files.create({ name: '00 Record', mimeType: 'application/vnd.google-apps.document', parents: [folder.getId()] },
      Utilities.newBlob(deletedRecord_(me, id, plan, docs), 'text/html', 'record.html'));
    const drafts = [];
    plan.forEach(function(x) { x.files.forEach(function(f) { if (/unsigned draft/.test(f.what) && !f.missing) drafts.push(f.id); }); });
    return { folder: folder, key: deletedPlanKey_(plan), drafts: drafts };
  } catch (e) {
    dropKept_(folder);
    throw new Error('Nothing is deleted, because its files could not be kept in “Deleted documents” (' + e.message + '). Please try again.');
  }
}

/** The delete did not happen: its folder goes. */
function dropKept_(folder) {
  if (folder) try { folder.setTrashed(true); } catch (e) { console.error('Folder of a letter that was not deleted is left: ' + e.message); }
}

/** The file, or null when it is not in Google Drive any more. Any other fault of Drive is thrown. */
function driveFileOrNull_(fileId) {
  try { return DriveApp.getFileById(fileId); } catch (e) {
    if (/no item with the given id|not found/i.test(e.message)) return null;
    throw e;
  }
}

/** "Diary 2346, 28 Dec 2026, Subject". Without a diary number: the despatch number, else the number on the website. */
function deletedName_(d) {
  const no = deletedDiary_(d.id)[0];
  const line = despatchByDoc_()[d.id];
  const sent = line && String(line.r[DC['Despatch No.']] || '');
  return [no ? 'Diary ' + no.no : sent ? 'Despatch ' + sent : 'No. ' + (d.serial || '-'), d.issueDate || d.uploadedAt.slice(0, 11),
    d.title.replace(/\s+/g, ' ').trim().slice(0, 90)].filter(Boolean).join(', ');
}

/** The diary numbers of a document, DIET's first; the same letter can be in the diaries of several offices. */
function deletedDiary_(id) {
  const sh = diarySheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, DIARY.HEADERS.length).getValues()
    .filter(function(r) { return String(r[YC['Document ID']]) === id && r[YC['Diary No.']]; })
    .sort(function(a, b) { return (a[YC['Office']] ? 1 : 0) - (b[YC['Office']] ? 1 : 0); })
    .map(function(r) { return { no: String(r[YC['Diary No.']]), office: r[YC['Office']] ? officeName_(r[YC['Office']]) : '' }; });
}

/** The record page (HTML, which Google makes a Google Doc of). */
function deletedRecord_(me, id, plan, docs) {
  const e = function(v) {
    return String(v === undefined || v === null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  };
  const names = peopleNames_();
  const who = function(v) { const n = names[normaliseEmail_(v)]; return n ? n + ' (' + v + ')' : String(v || ''); };
  const table = function(widths, head, rows) {
    const cell = function(i, html) { return '<td width="' + widths[i] + '">' + html + '</td>'; };
    return '<table border="1" cellpadding="4" style="border-collapse:collapse;width:100%">' +
      (head ? '<tr>' + head.map(function(h, i) { return cell(i, '<b>' + e(h) + '</b>'); }).join('') + '</tr>' : '') +
      rows.map(function(r) { return '<tr>' + r.map(function(c, i) { return cell(i, !head && !i ? '<b>' + e(c) + '</b>' : e(c)); }).join('') + '</tr>'; }).join('') + '</table><p></p>';
  };
  const d = docs[id];
  const gone = {};
  plan.forEach(function(x) { gone[x.id] = true; });
  const despatch = despatchByDoc_();
  const sent = function(did) {
    const line = despatch[did] && despatch[did].r;
    return line && line[DC['Despatch No.']] ? String(line[DC['Despatch No.']]) + (line[DC['Issued At']] ? ', ' + formatDay_(toDate_(line[DC['Issued At']])) : '') : '';
  };
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd MMM yyyy, HH:mm');
  const facts = [['Subject', d.title], ['Number on the website', d.serial], ['Diary number', deletedDiary_(id).map(function(x) { return x.no + (x.office ? ' (' + x.office + ')' : ''); }).join(', ')], ['Despatch number', sent(id)],
    ['Letter number', d.referenceNumber], ['Dated', d.issueDate], ['From', d.sender], ['To', d.addressedTo], ['Category', d.category],
    ['Intervention', d.intervention], ['Coordinator', d.coordinator], ['Description', d.description], ['Who could see it', d.visibility + ', ' + d.status],
    ['Uploaded', d.uploadedAt + ' by ' + who(d.uploadedBy)], ['Alternate link', d.alternateUrl],
    ['Google Form', formsOnlyOf_(gone).map(function(r) { return r[LF['Title']] + ', ' + r[LF['Link']] + '. Closed. If it had answers, they are in this folder.'; }).join('\n')], ['Deleted', now + ' by ' + who(me.email)]]
    .filter(function(x) { return String(x[1] || '').trim(); });
  const list = [];
  plan.forEach(function(x) {
    const doc = docs[x.id];
    const says = [doc.title, doc.serial ? 'No. ' + doc.serial : '', sent(x.id) ? 'Despatch ' + sent(x.id) : '', doc.addressedTo && x.id !== id ? 'To: ' + doc.addressedTo : ''].filter(Boolean).join('\n');
    const by = doc.uploadedAt + '\n' + who(doc.uploadedBy);
    if (!x.files.length) list.push(['-', x.what, says + '\n' + (x.unsigned ? 'No file: its signed copy was never uploaded.' : 'No file.'), by]);
    x.files.forEach(function(f) { list.push([f.no, f.what, says + (f.missing ? '\nThis file was no longer in Google Drive, so it could not be kept.' : ''), by]); });
  });
  let action = '';
  readLetterItems_().filter(function(x) { return gone[String(x.r[LC['Document ID']])]; }).forEach(function(x) {
    const r = x.r;
    const about = String(r[LC['Document ID']]);
    action += '<h3>' + e((String(r[LC['Assignee Type']]) === LETTERS.NEW_LETTER_TYPE ? 'Written by ' : 'Assigned to ') + (r[LC['Assignee Name']] || who(r[LC['Assignee Email']]))) + '</h3><p>' +
      e([about !== id ? 'On: ' + docs[about].title : '', r[LC['Assigned By']] ? 'By: ' + who(r[LC['Assigned By']]) : '', r[LC['Due Date']] ? 'Due: ' + formatDay_(toDate_(r[LC['Due Date']])) : '',
        'Status when deleted: ' + r[LC['Status']]].filter(Boolean).join('\n')) + '</p>' +
      table([110, 150, 120, 240], ['When', 'Who', 'What', 'Note'], trailSteps_(r, docs, '').map(function(s) {
        return [s.when, who(s.by), s.what, [s.note, s.orders ? 'Verbal orders: ' + s.orders : '', s.delay ? 'Reason for the delay: ' + s.delay : '',
          s.letters.length ? 'Letters: ' + s.letters.map(function(l) { return l.title; }).join('; ') : '',
          s.linked.length ? 'Attached: ' + s.linked.map(function(l) { return 'No. ' + l.no + ' ' + l.title; }).join('; ') : ''].filter(Boolean).join('\n')];
      }));
  });
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial;font-size:10pt"><h2>Record of a deleted letter</h2>' + table([150, 470], null, facts) +
    '<h2>Files, in the order they happened</h2>' + table([40, 130, 300, 150], ['No.', 'What', 'Subject', 'Uploaded'], list) +
    '<h2>Action taken</h2>' + (action || '<p>It was not assigned to anyone.</p>') + '</body></html>';
}
