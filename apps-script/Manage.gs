/**
 * DIET Chamba WebSite - who may change which document (user, 26 Dec 2026: "The DPO uploaded this
 * document, but she is not able to edit this document ... not available even to the uploader").
 *
 *   Administrator, Publisher   every document
 *   Office Head                every document of their own office
 *   whoever uploaded it        that document, while they are still in the office it belongs to
 *
 * What the uploader alone may not do: publish, open to all users, or change who may see it and
 * for how long. That stays with a Publisher, an Administrator or the Office Head, as at the
 * upload itself (an Uploader's documents start as Private Drafts).
 *
 * Deleting: an Administrator any document; everyone else only one they uploaded themselves, and
 * only while nothing depends on it (deleteStops_). Every rule is checked here on the server; the
 * pages only use the answers to choose their buttons.
 */

/** Who is asking: { email, role, office, head }. head: the Office Head record, or null. */
function documentUser_(email) {
  email = normaliseEmail_(email);
  const p = officePeople_().byEmail[email] || {};
  const role = getStaffRole_(email);
  return { email: email, role: role, office: role ? OFFICE.DIET : p.office || '', head: role ? null : officeHead_(email) };
}

/** What this person may do with a document { uploadedBy, office }: { edit, publish, own, any }. */
function documentRights_(me, d) {
  const any = me.role === 'Administrator' || me.role === 'Publisher';
  const head = !!me.head && me.head.office === d.office;
  const own = !!me.email && normaliseEmail_(d.uploadedBy) === me.email && (!!me.role || me.office === d.office);
  return { any: any, publish: any || head, own: own, edit: any || head || own };
}

/**
 * Letters still waiting for approval, by document id (user, 27 Dec 2026: Publish and Assign only
 * after approval): a new letter sent for review, and the letters written in an action that is not
 * closed yet, returned ones too; and a letter whose signed copy is not here yet (ToSign.gs).
 */
function waitingLetters_() {
  const out = {};
  readLetterItems_().forEach(function(x) {
    if (isDoneStatus_(x.r[LC['Status']])) return;
    if (String(x.r[LC['Assignee Type']]) === LETTERS.NEW_LETTER_TYPE) out[String(x.r[LC['Document ID']])] = true;
    historyOf_(x.r).forEach(function(step) { step.ids.forEach(function(id) { out[String(id)] = true; }); });
  });
  Object.keys(unsignedLetters_()).forEach(function(id) { out[id] = true; });
  return out;
}

/** Puts waiting: true on each document that waits for approval; an enclosure waits with its letter. */
function markWaiting_(documents) {
  const waiting = waitingLetters_();
  const unsigned = unsignedLetters_();
  documents.forEach(function(d) {
    if (waiting[d.id] || waiting[d.enclosureOf]) d.waiting = true;
    if (unsigned[d.id]) d.unsigned = unsigned[d.id].reply ? 'reply' : 'new';
  });
}

/** Stops a step on a letter that waits for approval. */
function checkApproved_(id, enclosureOf) {
  const waiting = waitingLetters_();
  const unsigned = unsignedLetters_();
  if (unsigned[String(id)] || unsigned[String(enclosureOf || '')]) throw new Error('The signed copy of this letter has not been uploaded yet. It can be published, opened to others or assigned after that.');
  if (waiting[String(id)] || waiting[String(enclosureOf || '')]) {
    throw new Error('This letter is still waiting for approval. It can be published, opened to others or assigned once its review is closed.');
  }
}

/** The signed-in person, or a plain error. */
function requireDocumentUser_() {
  const email = currentUser_();
  if (!email) throw new Error('Please open the website, press "Log in" and sign in with an authorised Google account.');
  return documentUser_(email);
}

/** { uploadedBy, office } of a Documents row, for documentRights_. */
function ownerOfRow_(r) {
  return { uploadedBy: String(r[11] || ''), office: officeOfRow_(r).office };
}

/**
 * Why someone other than an Administrator cannot delete a document, by document id: once it has
 * action, a reply or someone else's enclosure, or is itself part of a letter's record.
 * docs: [{ id, uploadedBy, enclosureOf }]. A letter that was only assigned can still be deleted;
 * out.withWhom says who has it now, for the question before deleting.
 */
function deleteStops_(docs) {
  const out = { stop: {}, withWhom: {} };
  const unsigned = unsignedLetters_();   // a reply can be taken back until its signed copy is here
  const ask = ' An Administrator can delete it.';
  const say = function(id, why) { if (id && !out.stop[id]) out.stop[id] = why + ask; };
  readLetterItems_().forEach(function(x) {
    const id = String(x.r[LC['Document ID']]);
    const steps = historyOf_(x.r);
    if (String(x.r[LC['Assignee Type']]) === LETTERS.NEW_LETTER_TYPE) say(id, 'This letter was sent for review, so it stays in the record.');
    else if (!isAssignment_(x.r) || !canStillReassign_(x.r) || steps.some(function(s) { return s.ids.length || /^Action taken/.test(s.h.what); })) {
      say(id, 'This letter already has action or a reply, so it stays in the record.');
    } else {
      (out.withWhom[id] = out.withWhom[id] || []).push(String(x.r[LC['Assignee Name']] || x.r[LC['Assignee Email']]));
    }
    steps.forEach(function(s) {
      s.ids.forEach(function(reply) { if (!unsigned[reply]) say(String(reply), 'This is part of the action taken on a letter, so it stays in the record.'); });
      (s.h.linked || []).forEach(function(other) { say(String(other), 'This document is attached to another letter, so it stays in the record.'); });
    });
  });
  const byId = {};
  docs.forEach(function(d) { byId[d.id] = d; });
  docs.forEach(function(d) {
    if (d.enclosureOf && out.stop[d.enclosureOf]) say(d.id, 'The letter it was enclosed with already has action or a reply, so it stays in the record.');
  });
  docs.forEach(function(d) {
    const parent = byId[d.enclosureOf];
    if (parent && normaliseEmail_(parent.uploadedBy) !== normaliseEmail_(d.uploadedBy)) {
      say(parent.id, 'Someone else has added an enclosure to it.');
    }
  });
  return out;
}

/** deleteDocument (Code.gs, holding the lock): throws unless this person may delete row r. data: all rows. */
function checkDelete_(me, r, data) {
  if (me.role === 'Administrator') return;
  const may = documentRights_(me, ownerOfRow_(r));
  if (!may.own) throw new Error('You can delete only documents that you uploaded yourself. An Administrator can delete the others.');
  if (!may.publish && String(r[10]) === 'Published' && officeOfRow_(r).to !== me.email) {   // shown to nobody else: their own letter
    throw new Error('This document is published. Ask a Publisher, an Administrator or your Office Head to unpublish it first.');
  }
  const stops = deleteStops_(stopRows_(data));
  if (stops.stop[String(r[0])]) throw new Error(stops.stop[String(r[0])]);
}

/* ---------------- Replace file ---------------- */

/**
 * A wrong file is replaced in Edit (user, 27 Dec 2026): the document keeps its number, details and
 * action history. The old file is kept in Google Drive and listed in this sheet; only people who may
 * edit the document can still open it, because it can be a file that was never meant for the others.
 */
const FILE_HISTORY = { SHEET: 'File History', HEADERS: ['Document ID', 'Old File ID', 'Old File Name', 'Replaced At', 'Replaced By'] };

/** [{ doc, fileId, name, when, by }], oldest first. */
function oldFiles_() {
  let rows = snapRows_(FILE_HISTORY.SHEET, FILE_HISTORY.HEADERS.length);
  if (!rows) {
    const sh = db_().getSheetByName(FILE_HISTORY.SHEET);   // made with the first replaced file
    rows = sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, FILE_HISTORY.HEADERS.length).getValues() : [];
  }
  return rows.filter(function(r) { return r[0] && r[1]; }).map(function(r) {
    return { doc: String(r[0]), fileId: String(r[1]), name: String(r[2] || ''), when: toDate_(r[3]), by: String(r[4] || '') };
  });
}

/** Letters that have a reply, by document id: one written in action on them, or attached to the report by its number. */
function repliedLetters_() {
  const out = {};
  readLetterItems_().forEach(function(x) {
    if (historyOf_(x.r).some(function(step) {
      return step.ids.length || (/^Action taken/.test(step.h.what) && (step.h.linked || []).length);
    })) out[String(x.r[LC['Document ID']])] = true;
  });
  return out;
}

/**
 * Why this person cannot replace the file of a document { id, status, waiting, enclosureOf }, or ''.
 * replied: repliedLetters_(); stops: deleteStops_(), for an uploader.
 */
function replaceStop_(may, d, replied, stops) {
  if (unsignedLetters_()[d.id]) return 'This letter waits for its signed copy, which is added with “Upload signed letter”.';
  if (d.waiting) return 'This letter is waiting for approval, so its file cannot be replaced here.';
  if (despatchByDoc_()[d.id]) return 'This letter is in the despatch register. Its final copy is added with "Record issue" or "Upload final letter".';
  // For everyone, Administrators too (user, 27 Dec 2026): the reply answers the file as it was.
  if (replied[d.id] || replied[d.enclosureOf]) {
    return 'A reply to this letter has already been written, so its file cannot be replaced: the reply would then belong to a different letter. Upload the right file as a new document.';
  }
  if (may.publish) return '';
  // What was approved, published or acted on cannot be exchanged by its uploader alone.
  if (d.status === 'Published') return 'This document is published. Ask a Publisher, an Administrator or your Office Head to replace its file.';
  return stops().stop[d.id] ? 'This letter already has action. Ask a Publisher, an Administrator or your Office Head to replace its file.' : '';
}

/** updateDocumentMetadata (Code.gs): throws unless this person may replace the file of row r. data: all rows. */
function checkReplace_(may, r, data) {
  const id = String(r[0]);
  const letter = String(r[ENCLOSURE_COL - 1] || '');
  const waiting = waitingLetters_();
  const why = replaceStop_(may, { id: id, status: String(r[10]), waiting: waiting[id] || waiting[letter], enclosureOf: letter }, repliedLetters_(),
    function() { return deleteStops_(stopRows_(data)); });
  if (why) throw new Error(why);
}

/**
 * Puts a new file { bytes, fileName, mime } in place of the document's present one. Not inside the
 * script lock. Returns { fileId, message }.
 */
function replaceDocumentFile_(actor, id, up, nameBase) {
  const before = documentRow_(id);
  if (!before) throw new Error('Document not found.');
  const present = String(before.r[6] || '').replace(/\.[^.]+$/, '');
  const name = composeFileName_(nameBase || present, up.fileName);
  const fileId = saveIssueFile_(before.r, up, name, before.r[3], before.r[4]);   // with the document's own access
  let old = '';
  try {
    withScriptLock_(function() {
      const found = documentRow_(id);
      if (!found) throw new Error('Document not found.');
      const replied = repliedLetters_();   // a reply can have come in while the new file was being saved
      if (replied[id] || replied[String(found.r[ENCLOSURE_COL - 1] || '')]) throw new Error('a reply to this letter has just been written');
      old = String(found.r[8] || '');
      appendTextRow_(ensureSheet_(db_(), FILE_HISTORY.SHEET, FILE_HISTORY.HEADERS), [id, old, String(found.r[6] || ''), new Date(), actor]);
      const set = documentCellSetter_(found);
      set(7, name);
      set(8, up.mime);
      set(9, fileId);
      readLetterItems_().forEach(function(x) {
        if (String(x.r[LC['Document ID']]) !== id) return;
        addHistory_(x.r, actor, 'File replaced', 'The file of this letter was replaced with a new one.');
        writeLetterItem_(lettersSheet_(), x.row, x.r);
      });
      audit_(actor, 'REPLACE_FILE', id, old + ' | ' + fileId + ' | ' + name);
    });
  } catch (e) {
    // The new file is put away only while the document does not use it.
    const now = documentRow_(id);
    if (!now || String(now.r[8]) !== fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (err) {} }
    throw e;
  }
  // Whoever has the letter for action gets the new file in Google Drive too.
  let warning = isAllUsers_(before.r[9]) && String(before.r[10]) === 'Published' ? '' : shareFileIdWith_(fileId, letterHolders_(id));
  try {   // to the main folder, without any sharing
    const file = DriveApp.getFileById(old);
    applyDocumentAccessTo_(file, 'Private', 'Draft', '', docPlace_(before.r));
    dropDirectShares_(DriveApp.getFileById(old), '');
    if (!/^\[Replaced\]/.test(file.getName())) file.setName('[Replaced] ' + file.getName());
  } catch (e) {
    warning += ' WARNING: the sharing of the old file could not be ended (' + e.message + ').';
  }
  return { fileId: fileId, message: ' The file is replaced; the old one is kept under "Earlier files" in Edit.' + warning };
}

/** The document rows as deleteStops_ wants them. */
function stopRows_(data) {
  return data.slice(1).filter(function(x) { return x[0]; }).map(function(x) {
    return { id: String(x[0]), uploadedBy: String(x[11] || ''), enclosureOf: String(x[ENCLOSURE_COL - 1] || '') };
  });
}

/**
 * For the pages: { documentId: { edit, publish, remove, all, stop, withWhom, noReplace, old } } for each document
 * this person may change. remove: show Delete; stop: why it cannot be deleted now (said when pressed);
 * noReplace: why its file cannot be replaced; old: its earlier files [{ name, when, by, url }].
 */
function documentRightsFor_(me, documents) {
  const out = {};
  let stops = null;
  const replied = repliedLetters_();
  const earlier = {};
  oldFiles_().forEach(function(f) { (earlier[f.doc] = earlier[f.doc] || []).push(f); });
  documents.forEach(function(d) {
    const may = documentRights_(me, d);
    if (!may.edit) return;
    const admin = me.role === 'Administrator';
    const can = { edit: true, publish: may.publish, remove: admin || may.own };
    const noReplace = replaceStop_(may, d, replied, function() { return stops = stops || deleteStops_(documents); });
    if (noReplace) can.noReplace = noReplace;
    if (earlier[d.id]) {
      can.old = earlier[d.id].map(function(f) {
        return { name: f.name, when: formatDay_(f.when), by: f.by, url: 'https://drive.google.com/file/d/' + encodeURIComponent(f.fileId) + '/view' };
      });
    }
    if (admin) can.all = true;   // deletes the replies and the action history too
    if (can.remove && !admin) {
      stops = stops || deleteStops_(documents);
      const why = stops.stop[d.id] || (!may.publish && d.status === 'Published'
        ? 'This document is published. Ask a Publisher, an Administrator or your Office Head to unpublish it first.' : '');
      if (why) can.stop = why;
      else if (stops.withWhom[d.id]) can.withWhom = stops.withWhom[d.id].join(', ');
    }
    out[d.id] = can;
  });
  return out;
}

/**
 * For the Users' area: what an Office Head or an uploader needs to manage their documents, or {}.
 * People with a role do this in Administration. listed: ids already on the page, so only the rest of
 * their details is sent.
 */
function manageForMembers_(email, documents, listed) {
  const me = documentUser_(email);
  if (me.role) return {};
  const second = chargesOf_(email)[1];   // Charges.gs
  const can = documentRightsFor_(me, documents);
  if (!Object.keys(can).length && !(me.head && Object.keys(receivedLetters_()).length) && !second) return {};   // a head also has the trails of received letters
  const docs = {};
  documents.forEach(function(d) { docs[d.id] = d; });
  const auth = encodeURIComponent(me.email);
  Object.keys(can).forEach(function(id) {
    const d = docs[id];
    const c = can[id];
    const diet = d.office === OFFICE.DIET;
    c.more = { id: d.id, fileName: d.fileName, alternateUrl: d.alternateUrl, visibleFromInput: d.visibleFromInput, visibleUntilInput: d.visibleUntilInput,
      visibility: d.visibility, status: d.status, windowState: d.windowState, enclosureOf: d.enclosureOf, waiting: d.waiting, unsigned: d.unsigned, downloadUrl: d.downloadUrl + '&authuser=' + auth };
    // Coordinators' contact details go to DIET's heads only, as on the upload form.
    if (me.head && diet) {
      c.more.coordinatorDesignation = d.coordinatorDesignation; c.more.coordinatorPhone = d.coordinatorPhone; c.more.coordinatorEmail = d.coordinatorEmail;
    }
    if (listed[id]) return;   // an enclosure or a reply: the page has only its name
    ['title', 'category', 'referenceNumber', 'issueDateIso', 'description', 'addressedTo', 'sender', 'intervention', 'coordinator', 'serial']
      .forEach(function(k) { c.more[k] = d[k]; });
    c.more.viewUrl = d.viewUrl + '?authuser=' + auth;
  });
  const out = { can: can, likes: getLikesSummary_(me.email) };
  if (me.head) out.trails = officeTrails_(me.head, docs, me.email);
  else out.lists = { categories: getCategories_(), interventions: getInterventions_().map(function(x) { return { name: x.name }; }) };
  if (second) {
    const theirs = officeTrails_({ email: me.email, office: second.office }, docs, me.email);
    out.trails = out.trails || {};
    Object.keys(theirs).forEach(function(id) { out.trails[docKey_(me.email, id, second.office)] = theirs[id]; });
  }
  return out;
}

/**
 * The action history of an office's letters for its head, as in Administration: every step of the
 * office's own work. Of what other offices did on the letter only the letters the head may open
 * are shown, without notes.
 */
function officeTrails_(head, docs, viewerEmail) {
  const out = {};
  const see = function(id) { return !!docs[id] && officeOrOpen_(head, docs[id]); };
  readLetterItems_().forEach(function(x) {
    const id = String(x.r[LC['Document ID']]);
    const ours = itemOffice_(x.r) === head.office;
    // Of a letter that the office received (Received.gs): its own work on it only.
    if (!docs[id] || (docs[id].office !== head.office && !(ours && receivedBy_(head.email, docs[id])))) return;
    const steps = trailSteps_(x.r, docs, viewerEmail).map(function(st) {
      st.letters = st.letters.filter(function(l) { return see(l.id); });
      st.files = (st.files || []).filter(function(f) { return see(f.doc); });
      st.linked = (st.linked || []).filter(function(l) { return see(l.id); });
      if (!ours) { st.note = ''; st.orders = ''; st.delay = ''; st.by = ''; }
      return st;
    }).filter(function(st) { return ours || st.letters.length || st.files.length || st.linked.length; });
    if (steps.length) {
      (out[id] = out[id] || []).push({ coordinator: String(x.r[LC['Assignee Name']] || x.r[LC['Assignee Email']]),
        status: String(x.r[LC['Status']] || ''), due: formatDay_(toDate_(x.r[LC['Due Date']])), overdue: isOverdue_(x.r), steps: steps });
    }
  });
  return out;
}

/** True when the head may open the document: their office's own, or one shown to them now. */
function officeOrOpen_(head, d) {
  if (d.office === head.office) return true;
  if (d.status !== 'Published' || (d.windowState !== 'none' && d.windowState !== 'live')) return false;
  return isAllUsers_(d.visibility) || d.audience.some(function(g) { return accessFor_(head.email).groups.indexOf(g) !== -1; }) ||
    opensAsHead_(head.email, d) || isConcernedCoordinator_(head.email, d);
}
