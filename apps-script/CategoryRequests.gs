/* ------------------------------------------------------------------ */
/*  REQUESTS FOR NEW CATEGORIES                                        */
/* ------------------------------------------------------------------ */
//
// When none of the categories fits, the person uploading files the document under
// "Miscellaneous" and asks for a new category. The request is kept in the "Category Requests"
// sheet and emailed to the owner of the website. An Administrator approves it in the Admin page
// (Categories tab): the category is created and the document moves into it. Declining leaves
// the document under Miscellaneous.

const CATEGORY_REQUESTS_SHEET = 'Category Requests';
const CATEGORY_REQUEST_HEADERS = ['Request ID', 'Requested At', 'Requested By', 'Category Asked For',
  'Document ID', 'Document', 'Status', 'Handled By', 'Handled At', 'Category Used'];
const MISC_CATEGORY = 'Miscellaneous';

/** The Miscellaneous category, added to the list if it is missing. Call inside the script lock or not at all. */
function miscellaneousCategory_() {
  const hit = getCategories_().find(c => c.toLowerCase() === MISC_CATEGORY.toLowerCase());
  if (hit) return hit;
  appendTextRow_(db_().getSheetByName(APP.CATEGORIES), [MISC_CATEGORY]);
  return MISC_CATEGORY;
}

function categoryRequestsSheet_() {
  return ensureSheet_(db_(), CATEGORY_REQUESTS_SHEET, CATEGORY_REQUEST_HEADERS);
}

/**
 * Saves a request for a new category for the document just uploaded and emails the website
 * owner. Returns a sentence for the person who uploaded. Never throws: the upload already worked.
 */
function recordCategoryRequest_(actor, askedFor, docId, title) {
  try {
    appendTextRow_(categoryRequestsSheet_(),
      [Utilities.getUuid(), new Date(), actor, askedFor, docId, title, 'Pending', '', '', '']);
    audit_(actor, 'REQUEST_CATEGORY', docId, askedFor);
  } catch (e) {
    console.error('Could not save the category request: ' + e.message);
    return ' It is filed under ' + MISC_CATEGORY + '. Your request for the category "' + askedFor +
      '" could not be saved (' + e.message + '); please tell the administrator.';
  }
  try {
    const to = websiteOwnerEmail_() || normaliseEmail_(Session.getEffectiveUser().getEmail());
    if (to) {
      MailApp.sendEmail(to, '[DIET Chamba WebSite] New category requested: ' + askedFor,
        actor + ' uploaded a document and asked for a new category.\n\n' +
        'Category asked for: ' + askedFor + '\n' +
        'Document: ' + title + '\n' +
        'For now it is filed under ' + MISC_CATEGORY + '.\n\n' +
        'To approve or decline, sign in and open the Categories tab:\n' + staffSignInLink_() + '\n');
    }
  } catch (e) {
    // The request is still listed in the Admin page's Categories tab.
    console.error('Could not email the category request: ' + e.message);
  }
  return ' It is filed under ' + MISC_CATEGORY + ' for now. Your request for a new category "' + askedFor +
    '" was sent to the administrator.';
}

/** Requests for Administrators: every pending one, then the 10 most recently handled. */
function getCategoryRequests_() {
  const sh = db_().getSheetByName(CATEGORY_REQUESTS_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const tz = Session.getScriptTimeZone();
  const day = v => v instanceof Date ? Utilities.formatDate(v, tz, 'dd MMM yyyy') : String(v || '');
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, CATEGORY_REQUEST_HEADERS.length).getValues()
    .filter(r => r[0])
    .map(r => ({
      id: String(r[0]), requestedAt: day(r[1]), requestedBy: String(r[2] || ''),
      askedFor: String(r[3] || ''), documentId: String(r[4] || ''), document: String(r[5] || ''),
      status: String(r[6] || 'Pending'), handledBy: String(r[7] || ''), handledAt: day(r[8]),
      categoryUsed: String(r[9] || '')
    }));
  const pending = rows.filter(r => r.status === 'Pending');
  const handled = rows.filter(r => r.status !== 'Pending').reverse().slice(0, 10);
  return pending.concat(handled);
}

/** Finds a pending request's row (1-based) or throws. */
function pendingRequestRow_(sh, requestId) {
  requestId = String(requestId || '').trim();
  if (!requestId || sh.getLastRow() < 2) throw new Error('Request not found.');
  const data = sh.getRange(2, 1, sh.getLastRow() - 1, CATEGORY_REQUEST_HEADERS.length).getValues();
  const i = data.findIndex(r => String(r[0]) === requestId);
  if (i < 0) throw new Error('Request not found.');
  if (String(data[i][6] || 'Pending') !== 'Pending') throw new Error('This request was already ' + String(data[i][6]).toLowerCase() + '.');
  return { row: i + 2, values: data[i] };
}

/**
 * Administrators: approve a request. Creates the category (named as given, which may differ from
 * what was asked for, or an existing category) and moves the document into it if it is still
 * under Miscellaneous.
 */
function approveCategoryRequest(requestId, categoryName) {
  const actor = requireRole_(['Administrator']).email;
  categoryName = clean_(categoryName, 150);
  if (!categoryName) throw new Error('Enter the category name.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let moved = [];
  let created = false;
  let category = '';
  let folderWarning = '';
  let docTitle = '';
  try {
    const sh = categoryRequestsSheet_();
    const req = pendingRequestRow_(sh, requestId);
    docTitle = String(req.values[5] || '');

    category = getCategories_().find(c => c.toLowerCase() === categoryName.toLowerCase()) || '';
    if (!category) {
      appendTextRow_(db_().getSheetByName(APP.CATEGORIES), [categoryName]);
      audit_(actor, 'ADD_CATEGORY', '', categoryName + ' (requested by ' + req.values[2] + ')');
      category = categoryName;
      created = true;
    }

    const docId = String(req.values[4] || '');
    moved = docId ? updateLinkedDocuments_(
      r => String(r[0]) === docId && String(r[2] || '').trim().toLowerCase() === MISC_CATEGORY.toLowerCase(),
      { 3: category }) : [];
    moved.forEach(function(r) {
      try {
        const access = windowAccess_(String(r[10]), toDate_(r[14]), toDate_(r[15]), Date.now());
        folderWarning += applyDocumentAccess_(DriveApp.getFileById(String(r[8])), String(r[9]),
          access.effectiveStatus, parseAudience_(r[25]).join(', '), docPlace_(r));
      } catch (e) {
        folderWarning += ' WARNING: the Google Drive file could not be moved to the new folder (' + e.message + '). Run organiseDriveFolders().';
      }
    });

    const cells = sh.getRange(req.row, 7, 1, 4);
    cells.setNumberFormats([['@', '@', 'yyyy-mm-dd hh:mm:ss', '@']]);
    cells.setValues([['Approved', actor, new Date(), category]]);
    audit_(actor, 'APPROVE_CATEGORY_REQUEST', docId, req.values[3] + ' -> ' + category);
    clearPublicCache_();
  } finally {
    lock.releaseLock();
  }
  const syncWarning = moved.some(r => isStaffOnly_(String(r[9]))) ? trySyncMembersIndex_() : '';
  return {
    message: (created ? 'Category "' + category + '" added.' : 'Used the existing category "' + category + '".') +
      (moved.length ? ' "' + docTitle + '" moved into it.' : ' The document was not moved (it is no longer under ' + MISC_CATEGORY + ' or was deleted).') +
      folderWarning + syncWarning + refreshDriveDescriptions_(moved)
  };
}

/** Administrators: decline a request. The document stays under Miscellaneous. */
function declineCategoryRequest(requestId) {
  const actor = requireRole_(['Administrator']).email;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = categoryRequestsSheet_();
    const req = pendingRequestRow_(sh, requestId);
    const cells = sh.getRange(req.row, 7, 1, 3);
    cells.setNumberFormats([['@', '@', 'yyyy-mm-dd hh:mm:ss']]);
    cells.setValues([['Declined', actor, new Date()]]);
    audit_(actor, 'DECLINE_CATEGORY_REQUEST', String(req.values[4] || ''), String(req.values[3] || ''));
    return { message: 'Request for "' + req.values[3] + '" declined. The document stays under ' + MISC_CATEGORY + '.' };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/*  COORDINATORS (any coordinator from the list may be chosen)         */
/* ------------------------------------------------------------------ */

/**
 * Every coordinator named in the Interventions sheet, once each, with their fullest details.
 * Rows with a coordinator but no intervention count too, so people can be listed on their own.
 */
function getCoordinators_() {
  const people = {};
  const sh = db_().getSheetByName(APP.INTERVENTIONS);
  if (!sh || sh.getLastRow() < 2) return [];
  const t = v => String(v == null ? '' : v).trim();
  // People (Staff sheet) details win: they are kept there. Found by mobile, or email + same name.
  sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(6, sh.getMaxColumns())).getValues().forEach(function(r) {
    const p = interventionPerson_(r) || {};
    const i = { coordinator: t(r[1]), designation: p.designation || t(r[2]), phone: p.mobile || t(r[3]), email: p.email || t(r[4]) };
    const key = i.coordinator.toLowerCase();
    if (!key) return;
    const score = [i.designation, i.phone, i.email].filter(Boolean).length;
    if (!people[key] || score > people[key].score) {
      people[key] = { name: i.coordinator, designation: i.designation, phone: i.phone, email: i.email, score: score };
    }
  });
  return Object.keys(people).sort().map(k => people[k]);
}

/** A coordinator from the list by name (ignoring capital letters), or null. */
function findCoordinator_(name) {
  const target = String(name || '').trim().toLowerCase();
  if (!target) return null;
  return getCoordinators_().find(p => p.name.toLowerCase() === target) || null;
}

/* ------------------------------------------------------------------ */
/*  EMAIL THE UPLOADED DOCUMENT TO ITS COORDINATOR                     */
/* ------------------------------------------------------------------ */

// Larger files are not attached (Gmail limit and daily attachment quota); the email still goes.
const COORDINATOR_MAIL_MAX_ATTACHMENT = 10 * 1024 * 1024;

/**
 * Sends the uploaded document to the coordinator chosen on the upload form, with the file
 * attached. Returns a sentence for the person uploading. Never throws: the upload already worked.
 */
function emailDocumentToCoordinator_(actor, name, email, blob, d) {
  // Every outcome is written to the Audit Log, so a missing email can be traced.
  const skip = function(reason, note) {
    try { audit_(actor, 'EMAIL_COORDINATOR_NOT_SENT', d.id, (name || '-') + ' <' + (email || '') + '> | ' + reason); } catch (e) { /* ignore */ }
    return note;
  };
  email = normaliseEmail_(email);
  if (!name) return skip('no coordinator chosen', ' No email was sent: no coordinator is chosen.');
  if (!isValidEmail_(email)) return skip('no valid email', ' No email was sent: ' + name + ' has no email address in the Interventions list.');
  if (email === normaliseEmail_(actor)) {
    return skip('uploader is the coordinator', ' No email was sent: you are the coordinator (' + email + ').');
  }
  // The same message is offered on WhatsApp to the person uploading (WhatsApp.gs).
  whatsAppNote_(email, d.title.slice(0, 150),
    'A document concerning you has been uploaded to the DIET Chamba website by ' + actor + '.' +
    (d.category ? '\nCategory: ' + d.category : '') + (d.intervention ? '\nIntervention: ' + d.intervention : '') +
    (d.referenceNumber ? '\nReference number: ' + d.referenceNumber : '') +
    '\n\nStaff area: ' + staffSignInLink_());
  try {
    const left = MailApp.getRemainingDailyQuota();
    if (left < 5) {
      return skip('daily quota ' + left, ' The email to ' + name + ' was not sent: the daily email limit is used up. Send it tomorrow or by hand.');
    }
    const tz = Session.getScriptTimeZone();
    const issued = d.issueDate instanceof Date ? Utilities.formatDate(d.issueDate, tz, 'dd MMM yyyy') : '';
    const lines = [
      'Dear ' + name + ',',
      '',
      'A document concerning you has been uploaded to the DIET Chamba website by ' + actor + '.',
      '',
      'Subject: ' + d.title,
      'Category: ' + d.category
    ];
    if (d.intervention) lines.push('Intervention: ' + d.intervention);
    if (d.referenceNumber) lines.push('Reference number: ' + d.referenceNumber);
    if (issued) lines.push('Issue date: ' + issued);
    if (d.sender) lines.push('Sender: ' + d.sender);
    lines.push('On the website: ' + (d.status === 'Published' ? d.visibility : 'Draft, waiting for review'));
    const attach = blob && blob.getBytes().length <= COORDINATOR_MAIL_MAX_ATTACHMENT;
    lines.push('', attach ? 'The document is attached.' : 'The file is too large to attach; sign in to the staff area to open it.');
    lines.push('', 'Staff area: ' + staffSignInLink_(), '', 'This is an automatic message from the DIET Chamba website.');
    const options = { name: 'DIET Chamba WebSite' };
    if (attach) options.attachments = [blob];
    MailApp.sendEmail(email, '[DIET Chamba] ' + d.title.slice(0, 150), lines.join('\n'), options);
    audit_(actor, 'EMAIL_COORDINATOR', d.id, name + ' <' + email + '>');
    return ' It was emailed to ' + name + ' (' + email + ').';
  } catch (e) {
    console.error('Could not email the coordinator: ' + e.message);
    return skip('error: ' + e.message, ' The email to ' + name + ' could not be sent (' + e.message + ').');
  }
}
