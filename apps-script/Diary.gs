/**
 * DIET Chamba WebSite - diary register and receipt checks (HP Office Manual 2011, 11.2)
 *
 * Diary: when a received letter is sent to a coordinator for action ("Track a letter"), it is
 * entered once in the sheet "Diary Register" with its diary number, the date and mode of
 * receipt, and the letter's own number, date and sender. The office still keeps its diary by
 * hand, so the number is TYPED as given in the office diary (user, 19 Dec 2026); the website
 * never numbers letters itself. Time-bound and D.O. letters are marked as the separate register
 * (11.2.1: "a separate diary register ... for important and time bound communications and D.O. letters").
 *
 * Receipt checks (11.2.2 (1)): the coordinator (who does the dealing assistant's work) can report
 *   - "Not my subject": the letter goes back to whoever marked it, to mark it to someone else;
 *   - "Not signed", "Not legible": recorded on the letter (shown until the action is reported) and
 *     the person who marked it is told, so the sender can be asked;
 *   - "Enclosure missing": whoever uploaded the letter is told, and it stays in their To do until they
 *     add the enclosure, or the letter is closed (user, 27 Dec 2026).
 */

const DIARY = {
  SHEET: 'Diary Register',
  HEADERS: ['Diary No.', 'Register', 'Year', 'Received On', 'Mode', 'Document ID', 'Serial No.', 'Letter No.',
    'Letter Dated', 'From', 'Subject', 'Item ID', 'Marked To', 'Entered By', 'Entered At', 'Office'],   // Office: empty = DIET (OfficeRegisters.gs)
  REGISTERS: { GENERAL: 'General', SEPARATE: 'Time-bound / D.O.' },
  MODES: ['Email', 'Post', 'By hand', 'Drive inbox', 'Fax', 'Other'],   // and OFFICE_REGISTERS.WEBSITE
  PROBLEMS: ['Not my subject', 'Enclosure missing', 'Not signed', 'Not legible'],
  MISSING: 'Enclosure missing',
  NOT_MINE: 'Not my subject',       // item status while it waits to be marked to someone else
  // The office's Diary Clerk and Dispatch Clerk (see clerks_ below). They type the diary and
  // despatch numbers and record the issue of approved letters.
  DIARY_CLERK: /diary/i,                 // Staff designation (or intervention name) of the Diary Clerk
  DESPATCH_CLERK: /despatch|dispatch/i,  // ... of the Dispatch Clerk
  MAX_LIST: 300
};

const YC = {};
DIARY.HEADERS.forEach(function(h, i) { YC[h] = i; });

/**
 * The Diary Clerk(s) and the Dispatch Clerk(s): { diary: [{ name, email }], despatch: [...] }.
 * (user, 20 Dec 2026: "ask to send email to Diary Clerk, who will issue Diary number ... when action
 * is taken send mail to Dispatch Clerk who will issue dispatch number").
 * The coordinator of an intervention named "Diary" (or "Dispatch" / "Despatch") in the Interventions
 * sheet, and anyone of the DIET office in Staff whose Designation has that word. "Diary and Dispatch" is both.
 * The clerks of a block office or school keep their own office's registers only (keptOffices_, OfficeRegisters.gs).
 */
let CLERKS_ = null;
function clerks_() {
  if (CLERKS_) return CLERKS_;
  const pick = function(re) {
    const seen = {};
    const out = [];
    const add = function(email, name) {
      const e = normaliseEmail_(email);
      if (!isValidEmail_(e) || seen[e]) return;
      seen[e] = true;
      out.push({ email: e, name: String(name || '').trim() || e });
    };
    // The coordinator of the intervention "Diary" / "Dispatch" (how the office set them up, 20 Dec 2026) ...
    getInterventions_().filter(function(x) { return re.test(x.name); })
      .forEach(function(x) { add(x.email, x.coordinator); });
    // ... and anyone in Staff whose designation says so.
    let map = {};
    try { map = memberMap_(); } catch (e) { map = {}; }
    Object.keys(map).forEach(function(e) {
      const outside = !map[e].role && map[e].group && map[e].group !== DIET_GROUP;
      if (!outside && re.test(map[e].designation || '')) add(e, map[e].name);
    });
    return out;
  };
  CLERKS_ = { diary: pick(DIARY.DIARY_CLERK), despatch: pick(DIARY.DESPATCH_CLERK) };
  return CLERKS_;
}

/** Emails of the Diary and Dispatch Clerks together (both keep the two registers). */
function diaryClerks_() {
  const c = clerks_();
  const seen = {};
  return c.diary.concat(c.despatch).map(function(p) { return p.email; })
    .filter(function(e) { if (seen[e]) return false; seen[e] = true; return true; });
}

/** Emails of the Diary Clerk(s) only, or of the Dispatch Clerk(s) only. */
function diaryClerkEmails_() { return clerks_().diary.map(function(p) { return p.email; }); }
function despatchClerkEmails_() { return clerks_().despatch.map(function(p) { return p.email; }); }

/** "Name (email), Name (email)" for messages. */
function clerkNames_(list) {
  return list.map(function(p) { return p.name === p.email ? p.email : p.name + ' (' + p.email + ')'; }).join(', ');
}

function isDiaryClerk_(email) {
  return diaryClerks_().indexOf(normaliseEmail_(email)) !== -1;
}

function diarySheet_() {
  const sh = ensureSheet_(db_(), DIARY.SHEET, DIARY.HEADERS);
  // A register made before a column was added gets its header.
  if (sh.getLastColumn() < DIARY.HEADERS.length) sh.getRange(1, 1, 1, DIARY.HEADERS.length).setValues([DIARY.HEADERS]);
  return sh;
}

let DIARY_BY_DOC_ = null;   // { office: { docId: { row, r } } }
/** The diary of one office (default: DIET) as { docId: { row, r } }. The same letter can be in the diaries of several offices. */
function diaryByDoc_(office) {
  if (!DIARY_BY_DOC_) {
    DIARY_BY_DOC_ = {};
    const sh = diarySheet_();
    const last = sh.getLastRow();
    if (last >= 2) {
      sh.getRange(2, 1, last - 1, DIARY.HEADERS.length).getValues().forEach(function(r, i) {
        if (!r[YC['Document ID']]) return;
        const key = String(r[YC['Office']] || OFFICE.DIET);
        (DIARY_BY_DOC_[key] = DIARY_BY_DOC_[key] || {})[String(r[YC['Document ID']])] = { row: i + 2, r: r };
      });
    }
  }
  return DIARY_BY_DOC_[office || OFFICE.DIET] || {};
}

/** A diary or despatch number as typed: trimmed, at most 60 characters. */
function typedNumber_(value) {
  return clean_(value, 60).replace(/^(no\.?|dy\.?\s*no\.?|diary\s*no\.?)\s*/i, '').trim();
}

/** The day of receipt typed on the page ('yyyy-mm-dd', else today), checked. */
function receiptDay_(receivedOn) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(receivedOn || '')) ? new Date(receivedOn + 'T12:00:00') : new Date();
  if (day.getTime() > Date.now() + 86400000) throw new Error('The date of receipt cannot be in the future.');
  return day;
}

/** Throws when another letter in the diary of the same office already has this number. A new year starts again from 1. */
function checkDiaryNumberFree_(no, docId, office, receivedOn) {
  if (!no) return;
  const by = diaryByDoc_(office);
  const have = by[String(docId)];
  const year = have ? String(have.r[YC['Year']]) : Utilities.formatDate(receiptDay_(receivedOn), Session.getScriptTimeZone(), 'yyyy');
  const clash = Object.keys(by).find(function(k) {
    return k !== String(docId) && String(by[k].r[YC['Year']]) === year && String(by[k].r[YC['Diary No.']]).toLowerCase() === no.toLowerCase();
  });
  if (clash) throw new Error('Diary No. ' + no + ' is already given to "' + by[clash].r[YC['Subject']] + '". Check the number in the office diary.');
}

/**
 * Enters a received letter in the diary once (call while holding the script lock).
 * info: { diaryNo (typed from the office diary, may be blank), receivedOn 'yyyy-mm-dd', mode,
 *         isDo (D.O. letter), priority, itemId, markedTo, by }.
 * A letter already in the diary keeps its entry; a number typed later fills a blank one.
 * office: whose diary (default: DIET). Returns the diary number ('' if none was typed).
 */
function diariseLetter_(doc, info, office) {
  DIARY_BY_DOC_ = null;
  const typed = typedNumber_(info.diaryNo);
  checkDiaryNumberFree_(typed, doc.id, office, info.receivedOn);
  const have = diaryByDoc_(office)[doc.id];
  if (have) {
    // Entered at upload (for the Diary Clerk) and now sent for action: fill in what was blank.
    const sh = diarySheet_();
    if (info.itemId && !String(have.r[YC['Item ID']])) sh.getRange(have.row, YC['Item ID'] + 1).setValue(info.itemId);
    if (info.markedTo && !String(have.r[YC['Marked To']])) sh.getRange(have.row, YC['Marked To'] + 1).setValue(clean_(info.markedTo, 200));
    if (typed && !String(have.r[YC['Diary No.']])) {
      sh.getRange(have.row, YC['Diary No.'] + 1).setNumberFormat('@').setValue(typed);
      return typed;
    }
    return String(have.r[YC['Diary No.']]);
  }
  const tz = Session.getScriptTimeZone();
  const day = receiptDay_(info.receivedOn);
  const year = Utilities.formatDate(day, tz, 'yyyy');
  const separate = !!info.isDo || letterPriority_(info.priority) === 'Time-bound';
  const no = typed;
  const row = DIARY.HEADERS.map(function() { return ''; });
  row[YC['Diary No.']] = no;
  row[YC['Register']] = separate ? DIARY.REGISTERS.SEPARATE : DIARY.REGISTERS.GENERAL;
  row[YC['Year']] = year;
  row[YC['Received On']] = day;
  row[YC['Mode']] = DIARY.MODES.concat(OFFICE_REGISTERS.WEBSITE).indexOf(String(info.mode)) !== -1 ? String(info.mode) : '';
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
  row[YC['Office']] = OUTSIDE_OFFICE.test(office) ? office : '';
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
    by: String(r[YC['Entered By']]),
    office: String(r[YC['Office']] || '')   // '' = DIET
  };
}

/** The entry of a letter in the diary of an office (default: DIET), or null. */
function diaryForDoc_(docId, office) {
  const x = diaryByDoc_(office)[String(docId)];
  return x ? diaryEntryForClient_(x) : null;
}

/** DIET's diary for Publishers and Administrators, newest first. */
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
    releaseLock_(lock);
  }
  const doc = documentsById_()[String(r[LC['Document ID']])] || {};
  const who = String(r[LC['Assignee Name']] || me.email);
  const to = normaliseEmail_(r[LC['Assigned By']]);
  if (problem === DIARY.NOT_MINE) {
    sendLetterMail_(to, 'Not my subject: ' + (doc.title || 'letter'),
      who + ' says this letter is not their subject and has sent it back to you.\n\n' + letterSummary_(doc, r) +
      '\nThey wrote: ' + note + '\n\nSign in, press "To review" and mark it to the right coordinator.');
    return { message: 'Sent back to ' + to + ' to mark it to the right person.' };
  }
  if (problem === DIARY.MISSING) return askForEnclosure_(me, r, doc, who, to, note);
  sendLetterMail_(to, problem + ': ' + (doc.title || 'letter'),
    who + ' checked this letter on receipt: ' + problem.toLowerCase() + '.' + (note ? '\n' + note : '') + '\n\n' + letterSummary_(doc, r) +
    '\nPlease ask the sender for ' + ({ 'Not signed': 'a signed copy',
      'Not legible': 'a legible copy' }[problem] || 'a correct copy') + ' (Office Manual 11.2.2).');
  return { message: 'Recorded: ' + problem.toLowerCase() + '. ' + to + ' has been told.' };
}

/* ---------------- Missing enclosures ---------------- */

/**
 * Who has to add the missing enclosure of a letter: whoever uploaded it. When that is nobody who can
 * (the Drive inbox, someone who has left the office) or the very person who misses it: whoever assigned it.
 */
function enclosureFrom_(doc, r) {
  const up = normaliseEmail_(doc.uploadedBy);
  const can = isValidEmail_(up) && up !== normaliseEmail_(r[LC['Assignee Email']]) && documentRights_(documentUser_(up), doc).edit;
  return can ? up : normaliseEmail_(r[LC['Assigned By']]);
}

/** True while an item still waits for a missing enclosure. */
function missesEnclosure_(r) {
  return !isDoneStatus_(r[LC['Status']]) && String(r[LC['Receipt Issue']] || '').indexOf(DIARY.MISSING) !== -1;
}

/** A "Receipt Issue" cell without the missing enclosure, or with nothing else. */
function receiptIssues_(cell, onlyMissing) {
  return String(cell || '').split(/;\s*/).filter(function(x) { return x && (x.indexOf(DIARY.MISSING) === 0) === onlyMissing; }).join('; ');
}

/** For the pages: { to (email), from (name), who asked, note, on } of an item that misses an enclosure, else null. */
function enclosureAsk_(r, docs) {
  const doc = docs[String(r[LC['Document ID']])];
  if (!doc || !missesEnclosure_(r)) return null;
  const step = historyOf_(r).map(function(x) { return x.h; }).filter(function(h) { return h.what === 'Receipt check: ' + DIARY.MISSING; }).pop() || {};
  const names = peopleNames_();
  const to = enclosureFrom_(doc, r);
  const by = normaliseEmail_(step.by) || normaliseEmail_(r[LC['Assignee Email']]);
  return { to: to, from: names[to] || to, who: names[by] || by, note: String(step.note || ''), on: formatDay_(toDate_(step.t)) };
}

/** Tells the person who has to add the enclosure, and whoever assigned the letter. */
function askForEnclosure_(me, r, doc, who, assigner, note) {
  const to = enclosureFrom_(doc, r);
  const name = peopleNames_()[to] || to;
  const found = who + ' checked this letter on receipt: an enclosure is missing.' + (note ? '\n' + note : '') + '\n\n' + letterSummary_(doc, r);
  sendLetterMail_(to, 'Please add the missing enclosure: ' + (doc.title || 'letter'),
    found + '\nPlease upload the enclosure: sign in, press "To do" and then "Add enclosure". The letter stays in your To do until then.');
  if (assigner !== to && assigner !== me.email) {
    sendLetterMail_(assigner, DIARY.MISSING + ': ' + (doc.title || 'letter'), found + '\n' + name + ' has been asked to upload it.');
  }
  return { message: 'Recorded: enclosure missing. ' + (to === me.email ? 'It is in your To do until you add the enclosure.' : name + ' has been asked to upload it.') };
}

/**
 * An enclosure was added to a letter (addEnclosure, Letters.gs): it is no longer asked for, and whoever
 * misses it is told and can open it. nos: the numbers of the letter's enclosures. Returns a sentence for
 * the message. Never throws: the enclosure is saved.
 */
function enclosureCame_(me, doc, nos) {
  try {
    const waited = [];
    withScriptLock_(function() {
      readLetterItems_().forEach(function(x) {
        const r = x.r;
        if (String(r[LC['Document ID']]) !== doc.id || !missesEnclosure_(r)) return;
        r[LC['Receipt Issue']] = receiptIssues_(r[LC['Receipt Issue']], false);
        addHistory_(r, me.email, 'Missing enclosure added', nos.length ? 'Enclosures of this letter: ' + nos.join(', ') : '');
        writeLetterItem_(lettersSheet_(), x.row, r);
        waited.push(r);
      });
    });
    let warning = '';
    const told = [];
    waited.forEach(function(r) {
      const to = normaliseEmail_(r[LC['Assignee Email']]);
      if (!to || to === me.email) return;
      enclosuresByParent_(documentsById_(), function(d) { return d.enclosureOf === doc.id; }, me.email)[doc.id].forEach(function(x) {
        warning = shareDocWith_(documentsById_()[x.id], [to]) || warning;
      });
      sendLetterMail_(to, 'Enclosure added: ' + (doc.title || 'letter'),
        'The missing enclosure of this letter has been uploaded.\n\n' + letterSummary_(doc, r) +
        '\nSign in and press "To do" to open it: it is under "Enclosures" on the letter.');
      told.push(String(r[LC['Assignee Name']] || to));
    });
    return (told.length ? ' ' + told.join(', ') + ' has been told.' : '') + warning;
  } catch (e) {
    console.error('Missing enclosure not cleared: ' + e.message);
    return ' WARNING: the letter still says that an enclosure is missing (' + e.message + ').';
  }
}

/** Marks a letter that came back as "Not my subject" to a coordinator (reassignLetter, Assign.gs). */
function remarkLetter(itemId, coordinator, note) {
  return reassignLetter({ itemId: itemId, coordinator: coordinator, note: note });
}

/**
 * The diary and despatch coordinator, Publishers and Administrators: type (or correct) the diary number of a letter already in
 * the diary, e.g. one sent for action before its number was known. office: the key of a block office or school, for whoever
 * keeps its registers (OfficeRegisters.gs); there a letter that came through the website gets its line now.
 */
function setDiaryNumber(docId, diaryNo, office) {
  const me = letterUser_();
  docId = docOfKey_(docId);
  office = OUTSIDE_OFFICE.test(office) ? String(office) : OFFICE.DIET;
  if (office !== OFFICE.DIET && !keepsOffice_(me.email, office)) throw new Error('Only the head of the office, or its diary and despatch clerk, can enter diary numbers.');
  if (!keepsDiary_(me, office)) throw new Error('Only the diary and despatch coordinator, or a Publisher, can enter diary numbers.');
  const no = typedNumber_(diaryNo);
  if (!no) throw new Error('Type the diary number from the office diary.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    DIARY_BY_DOC_ = null;
    const have = diaryByDoc_(office)[docId];
    const doc = !have && office !== OFFICE.DIET ? documentsById_()[docId] : null;
    const got = doc && receivedByOffice_(office, docId);
    if (got) {
      const x = receivedForDiary_(doc, got);
      diariseLetter_(x.doc, Object.assign(x.info, { diaryNo: no, by: me.email }), office);
      audit_(me.email, 'DIARY_NUMBER', docId, office + ' | ' + no);
      return { message: 'Diary No. ' + no + ' saved.' };
    }
    if (!have) throw new Error('This letter is not in the diary yet: it is entered when it is uploaded with "Email the Diary Clerk" ticked, or when it is sent for action.');
    checkDiaryNumberFree_(no, docId, office);
    diarySheet_().getRange(have.row, YC['Diary No.'] + 1).setNumberFormat('@').setValue(no);
    DIARY_BY_DOC_ = null;
    audit_(me.email, 'DIARY_NUMBER', docId, (office === OFFICE.DIET ? '' : office + ' | ') + no);
  } finally {
    releaseLock_(lock);
  }
  return { message: 'Diary No. ' + no + ' saved.' };
}

/**
 * Upload form, "Email the Diary Clerk for a diary number" ticked: the letter is entered in the
 * diary register without a number (so the clerk can press "Add diary no.") and the Diary Clerk
 * is emailed, with the letter attached when it is small enough. Returns a sentence for the
 * person uploading. Never throws: the upload already worked.
 * d: { id, title, referenceNumber, issueDate (Date or ''), sender }.
 */
function askDiaryNumber_(actor, d, blob) {
  const note = function(reason, text) {
    try { audit_(actor, 'EMAIL_DIARY_CLERK_NOT_SENT', d.id, reason); } catch (e) { /* ignore */ }
    return text;
  };
  try {
    const clerks = clerks_().diary;
    if (!clerks.length) {
      return note('no diary clerk', ' No email went to the Diary Clerk: no intervention is named "Diary" with a coordinator who has an email.');
    }
    const tz = Session.getScriptTimeZone();
    const dated = d.issueDate instanceof Date ? Utilities.formatDate(d.issueDate, tz, 'dd MMM yyyy') : String(d.issueDate || '');
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      diariseLetter_({ id: d.id, serial: '', referenceNumber: d.referenceNumber, issueDate: dated, sender: d.sender, title: d.title },
        { diaryNo: '', receivedOn: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), mode: '', by: actor });
    } finally {
      releaseLock_(lock);
    }
    const to = clerks.map(function(p) { return p.email; }).filter(function(e) { return e !== normaliseEmail_(actor); });
    if (!to.length) return ' It is in the diary register; you are the Diary Clerk, so add its diary number there.';
    if (MailApp.getRemainingDailyQuota() < 5) {
      return note('daily quota', ' It is in the diary register, but the email to the Diary Clerk was not sent: the daily email limit is used up.');
    }
    const attach = blob && blob.getBytes().length <= COORDINATOR_MAIL_MAX_ATTACHMENT;
    const lines = [
      'A letter has been uploaded to the DIET Chamba website by ' + actor + ' and needs a diary number.',
      '',
      'Subject: ' + d.title
    ];
    if (d.referenceNumber) lines.push('Letter No.: ' + d.referenceNumber);
    if (dated) lines.push('Dated: ' + dated);
    if (d.sender) lines.push('From: ' + d.sender);
    lines.push('', attach ? 'The letter is attached.' : 'The file is too large to attach; open it in the users’ area.',
      '', 'Enter it in the office diary, then sign in, press "To do" (or "Registers and reports" > Diary in the menu), press "Add diary no." next to it and type the number.',
      '', 'Users’ area: ' + lettersLink_(), '', 'This is an automatic message from the DIET Chamba website.');
    const options = { name: 'DIET Chamba WebSite' };
    if (attach) options.attachments = [blob];
    MailApp.sendEmail(to.join(','), '[DIET Chamba] Diary number needed: ' + String(d.title).slice(0, 150), lines.join('\n'), options);
    // The same message is offered on WhatsApp to the person uploading (WhatsApp.gs).
    whatsAppNote_(to.join(','), 'Diary number needed: ' + String(d.title).slice(0, 150),
      lines.filter(function(l) { return !/^(The letter is attached|The file is too large|This is an automatic)/.test(l); }).join('\n'));
    audit_(actor, 'EMAIL_DIARY_CLERK', d.id, to.join(', '));
    return ' The Diary Clerk (' + clerkNames_(clerks.filter(function(p) { return to.indexOf(p.email) !== -1; })) + ') has been emailed for its diary number.';
  } catch (e) {
    console.error('Diary Clerk not emailed: ' + e.message);
    return note('error: ' + e.message, ' The email to the Diary Clerk could not be sent (' + e.message + ').');
  }
}
