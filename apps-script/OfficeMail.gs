/**
 * DIET Chamba WebSite - emails from the office address (user, 25 Dec 2026)
 *
 * 1. sendWebsiteMail_() is the one way the website sends email. When the office mail helper
 *    (apps-script-mailer/, in the office Gmail account) is connected in Owner tools, emails go
 *    from the office address. Until then, or when the helper says it did not send, the website's
 *    own notices go from the owner's account as before.
 * 2. "Email this letter": an issued letter goes to the offices in its "To" and "Copy to" from the
 *    office address only, after a person has checked the list and pressed Send. The despatch
 *    register keeps when and to whom.
 *
 * Setup: OFFICE_MAIL.md. The helper's link and key are in Script Properties, never in the repository.
 */

const OFFICE_MAIL = {
  URL: 'OFFICE_MAIL_URL', KEY: 'OFFICE_MAIL_KEY', ADDRESS: 'OFFICE_MAIL_ADDRESS',
  MAX_PER_MESSAGE: 50,                      // Google's limit for scripts
  MAX_ATTACHMENTS: 17 * 1024 * 1024,        // all files of one email (Gmail allows 25 MB after encoding)
  SHEET: 'Office Emails',
  HEADERS: ['Office', 'Email', 'Saved By', 'Saved At']
};

/** { url, key, address } when the office mail helper is connected, else null. */
function officeMail_() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty(OFFICE_MAIL.URL), key = p.getProperty(OFFICE_MAIL.KEY);
  return url && key ? { url: url, key: key, address: p.getProperty(OFFICE_MAIL.ADDRESS) || '' } : null;
}

/**
 * One signed request to the helper. Returns its answer { ok, sent, error, address, left };
 * sent is null when no clear answer came. Asked again once with the same id, which the helper
 * answers without sending a second email. Never throws.
 */
function askOfficeMail_(box, payload, id) {
  // Plain ASCII, so Hindi text is signed and received exactly the same at both ends.
  const text = JSON.stringify(payload).replace(/[\u007f-\uffff]/g, function(c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
  id = id || Utilities.getUuid();
  let last = '';
  for (let i = 0; i < 2; i++) {
    if (i) Utilities.sleep(1500);
    try {
      const ts = String(Date.now());
      const sig = Utilities.base64EncodeWebSafe(
        Utilities.computeHmacSha256Signature(id + '.' + ts + '.' + text, box.key, Utilities.Charset.UTF_8));
      const res = UrlFetchApp.fetch(box.url, {
        method: 'post', contentType: 'text/plain; charset=utf-8', muteHttpExceptions: true,
        payload: JSON.stringify({ id: id, ts: ts, payload: text, sig: sig })
      });
      const out = JSON.parse(res.getContentText());
      if (out && typeof out.ok === 'boolean') {
        if (out.sent !== null || i) return out;
        last = out.error;   // still being sent: ask once more
      }
    } catch (e) {
      last = e instanceof SyntaxError ? 'the mail helper did not answer properly (check that "Who has access" is Anyone)' : e.message;
    }
  }
  return { ok: false, sent: null, error: last || 'no answer' };
}

/** Notices may be sent now: the office helper is connected, or the owner's account has some left today. */
function canSendMail_(need) {
  return !!officeMail_() || MailApp.getRemainingDailyQuota() >= need;
}

/**
 * Sends one of the website's own notices, like MailApp.sendEmail(to, subject, body, { name,
 * attachments }). From the office address when connected; otherwise, or when the helper fails,
 * from the owner's account (a notice twice is better than a notice lost). Throws when it cannot.
 */
function sendWebsiteMail_(to, subject, body, options) {
  options = options || {};
  const box = officeMail_();
  if (box) {
    let out;
    try {
      out = askOfficeMail_(box, {
        do: 'send', to: String(to).split(',').map(function(x) { return x.trim(); }).filter(Boolean),
        subject: subject, body: body, name: options.name || 'DIET Chamba WebSite',
        attachments: (options.attachments || []).map(mailFile_)
      });
    } catch (e) {
      out = { sent: null, error: e.message };
    }
    if (out.sent === true) return;
    console.warn('Office address did not send "' + subject + '" (' + out.error + '); sending from the owner\'s account.');
  }
  MailApp.sendEmail(to, subject, body, options);
}

function mailFile_(blob) {
  return { name: blob.getName() || 'document', mime: blob.getContentType() || 'application/octet-stream',
    data: Utilities.base64Encode(blob.getBytes()) };
}

/* ------------------------------------------------------------------ */
/*  Owner tools: connect, test, disconnect                             */
/* ------------------------------------------------------------------ */

/** For the Owner tools tab: never includes the key. */
function officeMailForOwner_() {
  const box = officeMail_();
  return { on: !!box, address: box ? box.address : '' };
}

/** Saves the helper's link and key after checking that it answers. payload: { url, key }. */
function connectOfficeMail(payload) {
  const ctx = requireOwner_();
  payload = payload || {};
  // Only an Apps Script web app link is accepted, whatever account number is in it (/u/1/).
  const m = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros(?:\/u\/\d+)?)\/s\/(AKfy[\w-]{20,})\/exec\s*$/.exec(String(payload.url || '').trim());
  if (!m) throw new Error('Paste the whole "Web app" link of the mail helper. It starts with https://script.google.com/macros/s/ and ends with /exec.');
  const key = String(payload.key || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Paste the whole key that setup shows: 64 letters and digits.');
  const box = { url: 'https://script.google.com/macros/s/' + m[1] + '/exec', key: key };
  const out = askOfficeMail_(box, { do: 'status' });
  if (!out.ok) throw new Error('Not connected: ' + out.error);
  const p = {};
  p[OFFICE_MAIL.URL] = box.url;
  p[OFFICE_MAIL.KEY] = key;
  p[OFFICE_MAIL.ADDRESS] = normaliseEmail_(out.address);
  PropertiesService.getScriptProperties().setProperties(p);
  audit_(ctx.email, 'OFFICE_MAIL_ON', '', p[OFFICE_MAIL.ADDRESS]);
  return { officeMail: officeMailForOwner_(), message: 'Connected. The website now sends email from ' + p[OFFICE_MAIL.ADDRESS] + ' (' + out.left + ' recipients left today).' };
}

/** Sends a test email to the owner only, from the office address. */
function testOfficeMail() {
  const ctx = requireOwner_();
  const box = officeMail_();
  if (!box) throw new Error('Connect the office address first.');
  const out = askOfficeMail_(box, { do: 'send', to: [ctx.email], subject: '[DIET Chamba] Test from the office address',
    body: 'This is a test. The website can send email from ' + box.address + '.', name: 'DIET Chamba WebSite' });
  if (out.sent !== true) throw new Error('The test email was not sent: ' + out.error);
  return { message: 'A test email was sent to ' + ctx.email + ' from ' + box.address + '.' };
}

/** Forgets the helper: emails go from the owner's account again. */
function disconnectOfficeMail() {
  const ctx = requireOwner_();
  const p = PropertiesService.getScriptProperties();
  [OFFICE_MAIL.URL, OFFICE_MAIL.KEY, OFFICE_MAIL.ADDRESS].forEach(function(k) { p.deleteProperty(k); });
  audit_(ctx.email, 'OFFICE_MAIL_OFF', '', '');
  return { officeMail: officeMailForOwner_(), message: 'Disconnected. Emails go from the website owner\'s account again.' };
}

/* ------------------------------------------------------------------ */
/*  Email this letter                                                  */
/* ------------------------------------------------------------------ */

const LETTER_BLOCK_OFFICES = [
  { short: 'BPO', group: 'BPOs', match: /\bBPOs?\b|Block Project Officer/i },
  { short: 'BEEO', group: 'BEEOs', match: /\bBEEOs?\b|Block Elementary Education Officer/i }
];

/** An office's name without the list number and the "for n/a please" words of a printed letter. */
function recipientName_(line) {
  return clean_(line, 300).replace(/\s+/g, ' ').replace(/^\d+\.\s+/, '')
    .replace(/\s*,?\s*\(?for (?:n\/a|necessary action)(?: please)?\)?\.?$/i, '').replace(/[\s,;.]+$/, '');
}

/**
 * The offices written in "To" or "Copy to" lines. "All Block Project Officers ..." becomes one
 * office per block and "The Block Project Officer, ..., Tissa, ..." becomes "BPO Tissa", so each
 * keeps one saved address however the letter words it.
 */
function officesInLines_(lines, blocks) {
  const out = [];
  const add = function(name) { if (name && out.indexOf(name) === -1) out.push(name); };
  lines.forEach(function(line) {
    const name = recipientName_(line);
    const kind = LETTER_BLOCK_OFFICES.find(function(o) { return o.match.test(name); });
    if (!kind) { add(name); return; }
    const inside = blocks.filter(function(b) {
      // "District Chamba" is in every address; it is not Chamba block.
      const text = name.replace(/\b(District|Distt?\.?)\s+Chamba\b/gi, '').replace(/\bChamba\s+at\s+Saru\b/gi, '');
      return new RegExp('(^|[^\\w])' + b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\w])', 'i').test(text);
    });
    if (inside.length) inside.forEach(function(b) { add(kind.short + ' ' + b); });
    else if (/^all\b|officers\b|\b(BPOs|BEEOs)\b/i.test(name)) blocks.forEach(function(b) { add(kind.short + ' ' + b); });
    else add(name);
  });
  return out;
}

/** The offices of a letter: { to: [], cc: [] }. From its kept words, else from its "Addressed to". */
function letterOffices_(docId, found) {
  const blocks = getBlocks_();
  const src = letterSourceFor_(docId);
  const split = function(text, sep) { return String(text || '').split(sep).map(function(x) { return x.trim(); }).filter(Boolean); };
  let to, cc = [];
  if (src && src.p) {
    to = split(src.p.to, /\r?\n/);
    if (src.p.kind === LETTERS.AI_KINDS[0]) to = [to.join(', ')];   // a reply: one address, maybe on several lines
    cc = split(src.p.copyTo, /\r?\n/);
  } else {
    to = split(found.r[18], /;|\r?\n/);
  }
  const a = officesInLines_(to, blocks);
  return { to: a, cc: officesInLines_(cc, blocks).filter(function(x) { return a.indexOf(x) === -1; }) };
}

function officeEmailsSheet_() {
  return ensureSheet_(db_(), OFFICE_MAIL.SHEET, OFFICE_MAIL.HEADERS);
}

/** Saved addresses: { office in small letters: { row, email } }. */
function savedOfficeEmails_() {
  const sh = db_().getSheetByName(OFFICE_MAIL.SHEET);
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function(r, i) {
    const k = String(r[0]).trim().toLowerCase();
    if (k) out[k] = { row: i + 2, email: String(r[1] || '').trim() };
  });
  return out;
}

/**
 * A function: office name -> { email, saved }. A saved office address comes first; else a BPO's or
 * BEEO's own email from the Staff sheet (the head of that block's office), which is not copied.
 */
function officeEmailFinder_() {
  const saved = savedOfficeEmails_();
  const staff = {};
  const people = memberMap_();
  const heads = groupHeads_();   // not the office's other staff (Offices.gs)
  LETTER_BLOCK_OFFICES.forEach(function(o) {
    ((heads[o.group] || {}).heads || []).forEach(function(email) {
      const block = (people[email] || {}).block;
      if (!block) return;
      const k = (o.short + ' ' + block).toLowerCase();
      staff[k] = (staff[k] ? staff[k] + ', ' : '') + email;
    });
  });
  return function(office) {
    const k = office.toLowerCase();
    return { email: (saved[k] && saved[k].email) || staff[k] || '', saved: saved[k] || null };
  };
}

/** The addresses typed in one box (separated by commas, semicolons, spaces or lines), checked. */
function emailList_(text, office) {
  const list = String(text || '').split(/[\s,;]+/).map(normaliseEmail_).filter(Boolean);
  if (!list.length) throw new Error('Type the email address of ' + office + ', or untick it.');
  list.forEach(function(x) {
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(x)) throw new Error('"' + x + '" (' + office + ') is not a valid email address.');
  });
  return list;
}

/** The issued letter, after checking that me may email it: { entry, item, found }. */
function letterToEmail_(me, docId) {
  DESPATCH_BY_DOC_ = null;
  const entry = despatchByDoc_()[docId];
  if (!entry || !entry.r[DC['Issued At']]) throw new Error('Record the issue of this letter first (despatch number, date, mode).');
  if (isOutsideLine_(entry.r)) throw new Error('Only letters of the DIET office can be emailed from its address.');   // a block office's or school's own register
  const item = issueItemFor_(me, entry);
  if (!entry.r[DC['Signed File ID']]) throw new Error('Upload the final signed letter first: that is the file that is emailed.');
  const found = documentRow_(docId);
  if (!found) throw new Error('That document no longer exists.');
  return { entry: entry, item: item, found: found };
}

/**
 * Documents that can go with the letter: its enclosures, documents attached by number when it was
 * written, and the original letter. on = ticked at first (the original only when the letter's
 * "Encl." list names it).
 */
function letterEmailExtras_(docId, item, docs) {
  const out = [];
  const add = function(id, on) {
    if (id && id !== docId && docs[id] && docs[id].fileId && !out.some(function(x) { return x.id === id; })) {
      out.push({ id: id, title: docs[id].title, no: String(docs[id].serial || ''), on: on });
    }
  };
  Object.keys(docs).forEach(function(id) { if (docs[id].enclosureOf === docId) add(id, true); });
  if (item) {
    historyOf_(item.r).forEach(function(s) {
      const its = String(item.r[LC['Document ID']]) === docId || s.ids.map(String).indexOf(docId) !== -1;
      if (its) (s.h.linked || []).forEach(function(id) { add(String(id), true); });
    });
    const src = letterSourceFor_(docId);
    add(String(item.r[LC['Document ID']]), !!(src && src.p && /^\s*Copy of the letter\b/im.test(String(src.p.enclosures || ''))));
  }
  return out;
}

/** What the "Email this letter" window shows. Sends nothing. */
function letterEmailData(documentId) {
  const me = letterUser_();
  const docId = String(documentId || '');
  const x = letterToEmail_(me, docId);
  const box = officeMail_();
  if (!box) throw new Error('The office email address is not connected yet. The website owner connects it in Owner tools.');
  const status = askOfficeMail_(box, { do: 'status' });
  if (!status.ok) throw new Error('The office mail helper does not answer: ' + status.error);
  const r = x.entry.r;
  const title = String(x.found.r[1] || r[DC['Subject']]);
  const no = String(r[DC['Reference No.']]);
  const dated = formatDay_(toDate_(r[DC['Issued At']]));
  const find = officeEmailFinder_();
  const before = String(r[DC['Emailed To']] || '').toLowerCase();
  const offices = letterOffices_(docId, x.found);
  const row = function(kind) {
    return function(name) {
      const email = find(name).email;
      const list = email.toLowerCase().split(/[\s,;]+/).filter(Boolean);
      return { office: name, kind: kind, email: email,
        sent: list.length > 0 && list.every(function(e) { return before.indexOf('<' + e + '>') !== -1; }) };
    };
  };
  // All blocks of one kind chosen: first a row for their one Google Group address (user, 25 Dec 2026).
  // When it is saved the letter goes there instead of to the 15 offices; "of" ties them together.
  const part = function(kind, names) {
    const list = names.map(row(kind));
    LETTER_BLOCK_OFFICES.forEach(function(o) {
      const its = getBlocks_().map(function(b) { return o.short + ' ' + b; });
      if (!its.length || !its.every(function(n) { return names.indexOf(n) !== -1; })) return;
      const members = list.filter(function(r) { return its.indexOf(r.office) !== -1; });
      const group = row(kind)('All ' + o.short + 's');
      group.group = o.short;
      members.forEach(function(r) { r.of = o.short; if (group.sent) r.sent = true; });
      // Some offices have it already: the rest get it at their own addresses, not all of them again.
      group.on = !!group.email && !members.some(function(r) { return r.sent; }) && !group.sent;
      if (group.on) members.forEach(function(r) { r.on = false; });
      list.splice(list.indexOf(members[0]), 0, group);
    });
    return list;
  };
  const docs = documentsById_();
  return {
    documentId: docId, title: title, from: box.address || status.address, left: status.left,
    max: OFFICE_MAIL.MAX_PER_MESSAGE,
    rows: part('to', offices.to).concat(part('cc', offices.cc)),
    subject: ('Letter No. ' + no + ' dated ' + dated + ': ' + title).slice(0, 240),
    message: 'Sir/Madam,\n\nPlease find attached letter No. ' + no + ' dated ' + dated + ' on the subject "' + title + '".\n\n' + letterOfficeName_(r[DC['Office']]),
    extras: letterEmailExtras_(docId, x.item, docs),
    emailed: String(r[DC['Emailed To']] || '')
  };
}

function letterOfficeName_(office) {
  return /SS$/i.test(String(office)) ? 'Office of the District Project Officer (SS), Chamba' : 'DIET Chamba';
}

/**
 * Sends the issued letter. payload: { documentId, requestId (the same for a repeated press),
 * rows: [{ office, kind 'to' | 'cc', email }] (the ticked ones), subject, message, extras: [document ids] }.
 */
function emailLetter(payload) {
  const me = letterUser_();
  payload = payload || {};
  const docId = String(payload.documentId || '');
  const x = letterToEmail_(me, docId);
  const box = officeMail_();
  if (!box) throw new Error('The office email address is not connected yet.');
  const requestId = String(payload.requestId || '');
  if (!/^[\w-]{8,60}$/.test(requestId)) throw new Error('Please open the window again.');
  const subject = clean_(payload.subject, 240).replace(/\s+/g, ' ');
  const message = clean_(payload.message, 5000);
  if (!subject || !message) throw new Error('Write the subject and the message.');

  const rows = (Array.isArray(payload.rows) ? payload.rows : []).slice(0, 200).map(function(k) {
    const office = clean_(k.office, 300).replace(/\s+/g, ' ');
    if (!office) throw new Error('Write the name of each office.');
    return { office: office, kind: k.kind === 'cc' ? 'cc' : 'to', emails: emailList_(k.email, office) };
  });
  if (!rows.length) throw new Error('Tick at least one office.');
  LETTER_BLOCK_OFFICES.forEach(function(o) {
    const has = function(test) { return rows.some(function(k) { return test(k.office); }); };
    if (has(function(n) { return n === 'All ' + o.short + 's'; }) && has(function(n) { return n.indexOf(o.short + ' ') === 0; })) {
      throw new Error('Tick either "All ' + o.short + 's" or the single ' + o.short + ' offices, so nobody gets the letter twice.');
    }
  });
  const seen = {};
  const to = [], cc = [];
  ['to', 'cc'].forEach(function(kind) {
    rows.filter(function(k) { return k.kind === kind; }).forEach(function(k) {
      k.emails.forEach(function(e) { if (!seen[e]) { seen[e] = true; (kind === 'to' ? to : cc).push(e); } });
    });
  });
  if (!to.length) to.push.apply(to, cc.splice(0));   // only copies are being sent now
  const count = to.length + cc.length;
  if (count > OFFICE_MAIL.MAX_PER_MESSAGE) {
    throw new Error('Google allows ' + OFFICE_MAIL.MAX_PER_MESSAGE + ' addresses in one email and you ticked ' + count + '. Send it in parts, or use a Google Group address.');
  }

  // The files: the signed letter, and the ticked documents offered with it.
  const docs = documentsById_();
  const allowed = letterEmailExtras_(docId, x.item, docs).map(function(d) { return d.id; });
  const wanted = (Array.isArray(payload.extras) ? payload.extras : []).map(String).filter(function(id) { return allowed.indexOf(id) !== -1; });
  let blobs;
  try {
    blobs = [letterPdfBlob_(String(x.entry.r[DC['Signed File ID']]), String(x.found.r[1] || 'letter'))]
      .concat(wanted.map(function(id) { return DriveApp.getFileById(docs[id].fileId).getBlob(); }));
  } catch (e) {
    throw new Error('Nothing was sent: a file could not be opened (' + e.message + ').');
  }
  const size = blobs.reduce(function(n, b) { return n + b.getBytes().length; }, 0);
  if (size > OFFICE_MAIL.MAX_ATTACHMENTS) throw new Error('Nothing was sent: the files are too large together for one email (17 MB). Untick some enclosures.');

  saveOfficeEmails_(me.email, rows);
  const out = askOfficeMail_(box, { do: 'send', to: to, cc: cc, subject: subject, body: message,
    name: letterOfficeName_(x.entry.r[DC['Office']]), attachments: blobs.map(mailFile_) }, requestId);
  if (out.sent === null || out.sent === undefined) {
    audit_(me.email, 'LETTER_EMAIL_UNKNOWN', docId, count + ' addresses | ' + out.error);
    throw new Error('It is not certain that the email went (' + out.error + '). Look in the Sent folder of ' + box.address + ' before you send it again.');
  }
  if (out.sent !== true) throw new Error('Nothing was sent: ' + out.error);

  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd MMM yyyy HH:mm');
  const names = rows.map(function(k) { return (k.kind === 'cc' ? 'copy: ' : '') + k.office + ' ' + k.emails.map(function(e) { return '<' + e + '>'; }).join(' '); }).join('; ');
  let note = '';
  // Send pressed again because the answer was lost: no second email went, so no second entry either.
  const cache = CacheService.getScriptCache();
  try {
    if (!cache.get('MAILED_' + requestId)) recordLetterEmail_(me, docId, stamp + ' from ' + box.address + ': ' + names, count, x.entry.r[DC['Despatch No.']]);
    try { cache.put('MAILED_' + requestId, '1', 21600); } catch (e) { /* only a help */ }
  } catch (e) {
    console.error('Emailed letter not recorded: ' + e.message);
    note = ' But the despatch register could not be updated (' + e.message + '), so note it there by hand. Do not send it again.';
  }
  return { message: 'The letter was emailed to ' + count + ' address' + (count === 1 ? '' : 'es') + ' from ' + box.address + '.' + note };
}

/** The signed letter as a PDF (a photo or scan picture is turned into one). */
function letterPdfBlob_(fileId, title) {
  let blob = DriveApp.getFileById(fileId).getBlob();
  if (/^image\//i.test(blob.getContentType())) {
    try { blob = blob.getAs('application/pdf'); } catch (e) { console.warn('Picture sent as it is: ' + e.message); }
  }
  const ext = /pdf/i.test(blob.getContentType()) ? '.pdf' : (/\.\w{2,5}$/.exec(String(blob.getName() || '')) || [''])[0];
  return blob.setName(cleanFileBase_(title, 80) + ext);
}

/** Keeps the typed addresses for the next letters (only those that are new or were changed). */
function saveOfficeEmails_(actor, rows) {
  withScriptLock_(function() {
    const find = officeEmailFinder_();
    const sh = officeEmailsSheet_();
    rows.forEach(function(k) {
      const now = find(k.office);
      const email = k.emails.join(', ');
      if (now.email.toLowerCase().split(/[\s,;]+/).filter(Boolean).join(', ') === email) return;
      if (now.saved) {
        const range = sh.getRange(now.saved.row, 1, 1, 4);
        range.setNumberFormats([['@', '@', '@', 'yyyy-mm-dd hh:mm:ss']]);
        range.setValues([[k.office, email, actor, new Date()]]);
      } else {
        appendTextRow_(sh, [k.office, email, actor, new Date()]);
      }
      audit_(actor, 'OFFICE_EMAIL', '', k.office + ' | ' + (now.email || '-') + ' -> ' + email);
    });
  });
}

/** Writes the sending in the despatch register, the letter's history and the audit log. */
function recordLetterEmail_(me, docId, line, count, despatchNo) {
  withScriptLock_(function() {
    DESPATCH_BY_DOC_ = null;
    const entry = despatchByDoc_()[docId];
    if (!entry) throw new Error('its register entry is gone');
    entry.r[DC['Emailed At']] = new Date();
    entry.r[DC['Emailed To']] = [String(entry.r[DC['Emailed To']] || ''), line].filter(Boolean).join('\n').slice(-45000);
    writeDespatchRow_(entry);
    const item = readLetterItems_().find(function(i) { return String(i.r[LC['ID']]) === String(entry.r[DC['Item ID']]); });
    if (item) {
      addHistory_(item.r, me.email, 'Emailed', 'Despatch No. ' + despatchNo + ', ' + line, [], []);
      writeLetterItem_(lettersSheet_(), item.row, item.r);
    }
    audit_(me.email, 'LETTER_EMAILED', docId, count + ' addresses | ' + line);
  });
}
