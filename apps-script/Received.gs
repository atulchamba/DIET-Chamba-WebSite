/**
 * DIET Chamba WebSite - signed letters reach the offices they are written to (user, 27 Dec 2026)
 *
 * As soon as the signed copy of a letter is uploaded (with its despatch number, where it has one), the
 * block offices and schools it is addressed or copied to have it in "Documents and letters", as if they
 * had received and uploaded it themselves. Nobody uploads it again: the head of the office assigns it
 * to their own staff with the usual Assign. The letter stays ONE document of the office that sent it:
 *  - each office has its own status of it, since every item belongs to the office that assigned it
 *    (itemOffice_, Assign.gs);
 *  - an office gets the signed copy and its enclosures, not the writer's notes, the action history at
 *    DIET or the copies before the signature;
 *  - it cannot change, publish or share the letter.
 *
 * Who gets it is read from the letter's own "To" and "Copy to" (officesIn_). The sheet "Letters
 * Received" keeps it, one row for each letter, as office keys (Offices.gs) or a whole group:
 *   BPO:Tissa   BEEO:Tissa   DEO:Tissa   SCHOOL:<udise>   GSSS:Tissa (all of the block)   GSSS:* (all)
 *   GPS:<udise>       every GPS under this GSSS
 *   PMSHRI:Tissa   CBSE:*   the schools with this mark
 *   -SCHOOL:<udise>   not this one of the groups beside it (SchoolGroups.gs)
 * A letter that somebody forwards gets one more row, with the office that forwarded it.
 * "To" and "Copy To" keep the recipients as they are written in the letter, for Forward (ForwardTo.gs); a letter
 * that is for no office of the website has only these.
 * So somebody who is entered in Staff later finds the letters that came to their office before.
 */

const RECEIVED = {
  SHEET: 'Letters Received',
  HEADERS: ['Document ID', 'Delivered At', 'Delivered By', 'Offices', 'Forwarded By Office', 'To', 'Copy To'],
  // How the offices of a block are written: as in the lists of recipients (BLOCK_OFFICES, LettersUi.html), or shorter.
  BLOCK: [
    { key: 'BPO', words: /\bBPO(s?)\b|\bBlock (?:Project|Programme?) Officer(s?)\b/i },
    { key: 'BEEO', words: /\bBEEO(s?)\b|\bBlock (?:Elementary |Primary )?Education Officer(s?)\b/i },
    { key: 'DEO', words: /\bDEO(s?)\b|\bDeputy Education Officer(s?)\b/i }
  ],
  SCHOOLS: [
    { key: 'GSSS', words: /\bGSSS\b|Senior Secondary School/i },
    { key: 'GHS', words: /\bGHS\b|Government High School/i },
    { key: 'GMS', words: /\bGMS\b|Government Middle School/i },
    { key: 'CGPS', words: /\bCGPS\b|(?:Centre|Center) Primary School/i },
    { key: 'GPS', words: /\bGPS\b|Government Primary School/i },
    { key: 'KGBV', words: /\bKGBV\b|Kasturba Gandhi Balika Vidyalaya/i }
  ],
  MANY: /\b(principals|head\s?masters|head\s?mistresses|head\s?teachers|heads|schools|wardens)\b/i
};

/* ---------------- whom a letter is for ---------------- */

/**
 * One recipient on each line of "To" and "Copy to"; an address that goes over several lines (they end with a comma) is one.
 * The AI ends every line with a comma, also between two recipients: a number, "The ..." or "All ..." begins the next one.
 */
function recipientLines_(text) {
  const out = [], post = /^(?:the |all )*(?:principals?|heads?|head\s?(?:masters?|mistress(?:es)?|teachers?)|centre head teachers?|incharges?|wardens?),$/i;
  let open = false;
  String(text || '').split(/[\n;]/).forEach(function(line) {
    const next = /^\d+\.\s/.test(line.trim());
    line = line.trim().replace(/^\d+\.\s+/, '');
    if (!line) return;
    const was = out[out.length - 1] || '';
    if (next || (/^(?:the|all|heads of)\s/i.test(line) && !post.test(was) && !/\([^)]*$/.test(was))) open = false;
    if (open) out[out.length - 1] += ' ' + line; else out.push(line);
    open = /,$/.test(line);
  });
  return out.map(function(x) { return x.replace(/\s+for n\/a(?: please)?\.?$/i, '').replace(/[\s,.]+$/, ''); }).filter(Boolean);
}

/** The office keys that one recipient stands for; [] when it is no block office or school of the website. */
function officesOfLine_(line, schools) {
  const group = groupKeys_(line);   // written by a group of schools (SchoolGroups.gs)
  if (group) return group;
  const blocks = getBlocks_();
  const text = line.replace(/\bthrough\b.*$/i, '').replace(/\bDistrict\s+Chamba\b|\bChamba\s+District\b|\bDIET,?\s+Chamba\b/gi, ' ');
  if (/\b(except|excluding|other than|but not)\b/i.test(text)) return [];   // better nobody than a wrong office
  const named = blocks.filter(function(b) { return new RegExp('(^|[^a-z])' + b + '($|[^a-z])', 'i').test(text); });
  const all = /\ball\b/i.test(text);
  const keys = [];
  RECEIVED.BLOCK.forEach(function(o) {
    const m = text.match(o.words);
    if (!m) return;
    (named.length ? named : all || m[1] || m[2] ? blocks : []).forEach(function(b) { keys.push(o.key + ':' + b); });
  });
  if (keys.length) return keys;

  if (RECEIVED.MANY.test(text) && (all || named.length)) {
    let kinds = RECEIVED.SCHOOLS.filter(function(s) { return s.words.test(text); });
    // "Heads of the schools with a KGBV": those schools, not their Wardens. With a kind beside it: better nobody than too many.
    if (!/\bwardens?\b/i.test(text) && kinds.some(function(s) { return s.key === 'KGBV'; })) {
      if (kinds.length > 1) return [];
      kinds = [{ key: 'KGBVSCHOOL' }];
    }
    (kinds.length ? kinds : /\bschools\b/i.test(text) ? RECEIVED.SCHOOLS.filter(function(s) { return s.key !== 'KGBV'; }) : []).forEach(function(s) {
      (named.length ? named : ['*']).forEach(function(b) { keys.push(s.key + ':' + b); });
    });
    return keys;
  }
  // One school, by its UDISE code or its name as in Staff; not when two schools have that name.
  const code = text.match(/\b\d{11}\b/);
  if (code) return schools.some(function(s) { return s.udise === code[0]; }) ? ['SCHOOL:' + code[0]] : [];
  const parts = line.split(',').map(plainName_), warden = /\bwarden\b/i.test(line);   // a hostel can have the school's name in its own
  const hits = {};
  schools.forEach(function(s) { if (s.name && isHostel_(s.udise) === warden && parts.some(function(p) { return (' ' + p).endsWith(' ' + s.name); })) hits[s.udise] = true; });
  const found = Object.keys(hits);
  return found.length === 1 ? ['SCHOOL:' + found[0]] : [];
}

function plainName_(v) { return String(v || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim(); }

/** The schools and KGBV hostels with somebody in Staff: [{ udise, name }]. */
function schoolsInStaff_() {
  const seen = {};
  const hostels = hostelNames_();
  return getPeople_().filter(function(p) { return !p.role && (p.group === WARDENS || DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) !== -1) && udiseKey_(p.udise); })
    .map(function(p) { return p.group === WARDENS ? { udise: hostelKey_(p.udise).slice(7), name: plainName_(hostels[hostelKey_(p.udise)]) } : { udise: udiseKey_(p.udise), name: plainName_(p.school) }; })
    .filter(function(s) { const k = s.udise + s.name; return !seen[k] && (seen[k] = true); });
}

/** texts: "To", "Copy to". Returns { keys, others: the recipients who are not offices of the website }. */
function officesIn_(texts) {
  const schools = schoolsInStaff_();
  const out = { keys: [], others: [] }, lists = [];
  texts.forEach(function(text) {
    const lines = recipientLines_(text);
    let found = lines.map(function(line) { return officesOfLine_(line, schools); });
    // One address written over several lines without commas.
    if (lines.length > 1 && !found.some(function(k) { return k.length; })) {
      const whole = officesOfLine_(lines.join(', '), schools);
      if (whole.length) found = [whole];
    }
    lists.push.apply(lists, found);
    found.forEach(function(keys, n) {
      if (!keys.length) out.others.push(lines[n]);
      keys.forEach(function(k) { if (out.keys.indexOf(k) === -1) out.keys.push(k); });
    });
  });
  // Taken out of one group, but in another one of the letter: the school gets it.
  if (out.keys.some(function(k) { return k[0] === '-'; })) {
    const all = groupSchools_('');
    out.keys = out.keys.filter(function(k) {
      const s = k[0] === '-' && all.find(function(x) { return '-SCHOOL:' + x.udise === k; });
      const of = s && ['SCHOOL:' + s.udise].concat(groupKeysOf_(s.udise, s.kind, s.block));
      return !s || !lists.some(function(keys) { return keys.indexOf(k) === -1 && keys.some(function(x) { return of.indexOf(x) !== -1; }); });
    });
  }
  return out;
}

/**
 * "To" and "Copy to" of a letter that waits for its signed copy (unsignedLetters_), as they are printed.
 * In a Hindi letter the AI writes the names in Hindi: there the choice in the two lists counts.
 */
function recipientsOf_(letter, addressedTo) {
  let was = {};
  try { was = JSON.parse(letter.answers || '{}'); } catch (e) { was = {}; }
  if (letter.file) return [was.nlTo || addressedTo, was.nlCopy || ''];
  let p = null;
  try { p = JSON.parse(letter.source).p; } catch (e) { p = null; }
  if (!p) return [addressedTo];
  if (p.language !== 'Hindi' || !was.ai) return [p.to, p.copyTo];
  const v = was.ai.v || {};
  const blocks = v.aiAllBlocks ? [] : was.ai.blocks || [];
  const chosen = function(state) {
    const sel = ((state || {}).chosen || {}).sel || {};
    return Object.keys(sel).map(function(name) { return name + ((sel[name] || {}).except || ''); });
  };
  const words = function(name) {   // a group of schools has its blocks beside it
    if (groupKeys_(name)) return name;
    return !RECEIVED.MANY.test(name) ? name : blocks.length ? name + ' (' + blocks.join(', ') + ')' : 'All ' + name;
  };
  return [chosen(was.ai.who).map(words).concat(v.aiAlso || '').join('\n'), chosen(was.ai.copy).map(words).concat(v.aiCopyOther || '').join('\n')];
}

/** Office keys in words: ["All BPOs", "BEEO Tissa", "all GSSS of Tissa block", "GSSS Tissa"]. */
function officeKeysText_(keys) {
  const blocks = getBlocks_();
  // Kinds of schools under one GSSS (GPS:<udise>, GSSS:<udise> the school itself): in words, before the others.
  const tops = {};
  keys = keys.filter(function(k) {
    const m = k.match(/^(G[A-Z]+|CGPS):(\d{11})$/);
    if (m) (tops[m[2]] = tops[m[2]] || []).push(m[1]);
    return !m;
  });
  const under = Object.keys(tops).map(function(u) {
    const name = officeName_('SCHOOL:' + u), kinds = tops[u].filter(function(k) { return k !== 'GSSS'; });
    const all = kinds.length > 1 ? 'all schools under ' : 'all ' + kinds[0] + ' under ';
    return !kinds.length ? name : kinds.length < tops[u].length ? name + ' and ' + all + 'it' : all + name;
  });
  const by = {};
  keys.forEach(function(k) { const n = k.indexOf(':'); (by[k.slice(0, n)] = by[k.slice(0, n)] || []).push(k.slice(n + 1)); });
  return Object.keys(by).reduce(function(out, kind) {
    if (kind === '-SCHOOL') return out.concat('except ' + by[kind].map(function(u) { return officeName_('SCHOOL:' + u); }).join(' and '));
    if (kind === 'SCHOOL' && by[kind].length > 8) return out.concat(by[kind].length + ' schools');
    if (kind === 'SCHOOL') return out.concat(by[kind].map(function(u) { return officeName_('SCHOOL:' + u); }));
    const mark = SCHOOL_GROUPS.MARKS[kind], said = mark || (kind === 'KGBV' ? 'KGBV Wardens' : kind);
    if (mark || kind === 'KGBV' || DIRECTORY_SCHOOL_GROUPS.indexOf(kind) !== -1) {
      return out.concat(by[kind].indexOf('*') !== -1 ? 'all ' + said : 'all ' + said + ' of ' + by[kind].join(', ') + (by[kind].length === 1 ? ' block' : ' blocks'));
    }
    return out.concat(by[kind].length > 1 && by[kind].length === blocks.length ? 'All ' + kind + 's' : by[kind].map(function(b) { return kind + ' ' + b; }));
  }, under);
}

/** The block offices among keys that nobody can open the letter for yet: no head (or DEO) of theirs is in Staff. */
function emptyOffices_(keys) {
  const there = {};
  getPeople_().forEach(function(p) {
    if (p.role) return;
    if (secondCharge_(p)) there[p.charge] = true;
    if (p.group === 'DEOs') { const b = blockName_(p.block); if (b) there['DEO:' + b] = true; return; }
    if (p.group !== 'BPOs' && p.group !== 'BEEOs') return;
    const office = officeKeyOf_(p);
    if (office && (officeHasHead_(office) || headsBlockOffice_(p))) there[office] = true;
  });
  return keys.filter(function(k) { return /^(BPO|BEEO|DEO):/.test(k) && !there[k]; });
}

function blockName_(v) {
  return getBlocks_().find(function(b) { return b.toLowerCase() === String(v || '').trim().toLowerCase(); }) || '';
}

/**
 * In a BPO or BEEO office without an Office Head: the person whose designation says so, or who is alone
 * there without a designation (the staff they added themselves not counted, SchoolStaff.gs). p: a person of getPeople_.
 */
function headsBlockOffice_(p) {
  if (p.designation) return isHeadDesignation_(p.group, p.designation);
  return !addedByHead_(p) && officeStaff_(officeKeyOf_(p)).filter(function(x) { return !addedByHead_(x); }).length === 1 && !chargeHolder_(officeKeyOf_(p));
}

/** For the window "Upload signed letter": { offices, empty, others }, each a list of names. */
function goesToForClient_(letter, addressedTo) {
  try {
    const x = officesIn_(recipientsOf_(letter, addressedTo));
    return { offices: officeKeysText_(x.keys), empty: officeKeysText_(emptyOffices_(x.keys)), others: x.others };
  } catch (e) {
    console.warn('Recipients not read: ' + e.message);
    return { offices: [], empty: [], others: [] };
  }
}

/* ---------------- giving it to them ---------------- */

/**
 * The signed copy of a letter is on the website: its offices get it. texts: its "To" and "Copy to".
 * Returns a sentence for the message, or ''. Never throws: the signed copy is saved already.
 */
function deliverLetter_(actor, docId, texts) {
  try {
    const x = officesIn_(texts);
    if (!x.keys.length && !x.others.length) return '';
    withScriptLock_(function() {
      const sh = ensureSheet_(db_(), RECEIVED.SHEET, RECEIVED.HEADERS);
      const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues() : [];
      if (ids.some(function(r) { return String(r[0]) === String(docId); })) return;   // it has them already
      ensureReceivedHeaders_(sh);
      appendTextRow_(sh, [docId, new Date(), actor, x.keys.join(', '), '', String(texts[0] || ''), String(texts[1] || '')]);
      if (x.keys.length) audit_(actor, 'LETTER_DELIVERED', docId, x.keys.join(', '));
    });
    RECEIVED_MEMO_ = null;
    if (!x.keys.length) return '';
    const empty = officeKeysText_(emptyOffices_(x.keys));
    return ' It is now in the letters of: ' + officeKeysText_(x.keys).join(', ') + '.' +
      (empty.length ? ' Nobody can open it yet for ' + empty.join(', ') + ': their head is not in the Staff list. They will find it there once they are added.' : '');
  } catch (e) {
    console.error('Letter not delivered: ' + e.message);
    return ' WARNING: the letter could not be given to the offices it is written to (' + e.message + '). Please tell the Administrator.';
  }
}

/** The same for a letter that was approved here and then issued (Despatch.gs), once its final signed copy is in. */
function deliverIssued_(actor, docId, addressedTo) {
  const src = letterSourceFor_(docId);
  const p = src && src.p && src.p.language !== 'Hindi' ? src.p : null;
  return deliverLetter_(actor, docId, p ? [p.to, p.copyTo] : [addressedTo]);
}

/** Documents were deleted (ids: { id: true }). Holding the lock. */
function forgetReceived_(ids) {
  const sh = db_().getSheetByName(RECEIVED.SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = rows.length - 1; i >= 0; i--) if (ids[String(rows[i][0])]) sh.deleteRow(i + 2);
  RECEIVED_MEMO_ = null;
}

/* ---------------- who has it ---------------- */

function receivedRows_() {
  const rows = snapRows_(RECEIVED.SHEET, RECEIVED.HEADERS.length);
  if (rows) return rows;
  const sh = db_().getSheetByName(RECEIVED.SHEET);
  return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(RECEIVED.HEADERS.length, sh.getMaxColumns())).getValues() : [];
}

let RECEIVED_MEMO_ = null;
/** { docId: [{ at, keys: { key: true }, by: the office that forwarded it, or '' }] }, in the order they were given. */
function receivedLetters_() {
  if (RECEIVED_MEMO_) return RECEIVED_MEMO_;
  const out = {};
  receivedRows_().forEach(function(r) {
    if (!r[0] || !String(r[3]).trim()) return;
    const keys = {};
    String(r[3]).split(',').forEach(function(k) { if (k.trim()) keys[k.trim()] = true; });
    (out[String(r[0])] = out[String(r[0])] || []).push({ at: toDate_(r[1]), keys: keys, by: String(r[4] || '') });
  });
  return RECEIVED_MEMO_ = out;
}

/** The delivery of a letter to the office that has these keys: the first of its rows that is for it, or null. */
function deliveryTo_(docId, keys) {
  return (receivedLetters_()[docId] || []).find(function(got) {
    const out = keys.some(function(k) { return got.keys['-' + k]; });   // taken out of a group; its own name still counts
    return keys.some(function(k) { return got.keys[k] && (!out || /^SCHOOL:/.test(k)); });
  }) || null;
}

function ensureReceivedHeaders_(sh) {   // the sheet was made before its last columns
  const n = RECEIVED.HEADERS.length, row = sh.getRange(1, 1, 1, n);
  if (row.getValues()[0].some(function(v) { return !v; })) row.setValues([RECEIVED.HEADERS]);
}

let RECEIVES_FOR_MEMO_ = {};
/** The keys whose letters this person receives in their own office: the head of a block office or school, and a DEO; [] for everyone else. */
function receivesFor_(email) {
  email = normaliseEmail_(email);
  if (Object.prototype.hasOwnProperty.call(RECEIVES_FOR_MEMO_, email)) return RECEIVES_FOR_MEMO_[email];
  let keys = [];
  const p = email && getPeople_().find(function(x) { return x.email === email; });
  if (p && !p.role && p.group === 'DEOs') {
    const block = blockName_(p.block);
    if (block) keys = ['DEO:' + block];
  } else if (p && !p.role) {
    const by = assignerFor_(email);
    if (by && by.mode === 'school') {
      keys = [by.office];
      const block = blockName_(p.block);
      if (by.udise) keys = keys.concat(groupKeysOf_(by.udise, p.group, block));
    }
  }
  return RECEIVES_FOR_MEMO_[email] = keys;
}

/**
 * The delivery of document d (or of the letter it encloses) to this person's office: { at }, or null.
 * office: only to this one of a person's two offices (Charges.gs).
 */
function receivedBy_(email, d, office) {
  const id = d && (d.enclosureOf || d.id);
  if (!id || !receivedLetters_()[id]) return null;
  const charges = chargesOf_(email);
  const second = charges.length > 1 ? charges[1].office : '';
  const own = office === undefined || !second || office !== second;
  return (own && deliveryTo_(id, receivesFor_(email))) ||
    (second && (office === undefined || office === second) && deliveryTo_(id, [second])) || null;
}

/** Puts on d, an entry of the documents list, how the office has the received letter full. Returns d. */
function asReceived_(d, full, got) {
  const tz = Session.getScriptTimeZone();
  const copy = receivedCopy_(full);
  d.received = got.at ? Utilities.formatDate(got.at, tz, 'dd MMM yyyy') : 'yes';
  d.sender = copy.sender;
  if (got.by) d.through = officeName_(got.by);   // forwarded by this office
  d.description = copy.description;
  delete d.waiting;   // for the office that sent it, perhaps; it is signed and out
  if (got.at) {   // it stands in the list by the day it came
    d.uploadedAt = Utilities.formatDate(got.at, tz, 'dd MMM yyyy HH:mm');
    d.uploadedAtIso = Utilities.formatDate(got.at, tz, 'yyyy-MM-dd');
  }
  return d;
}

/** The letter as the receiving office sees it: from the office that sent it, without what is written for DIET's own use. */
function receivedCopy_(d) {
  const line = despatchByDoc_()[d.enclosureOf || d.id];
  const office = line && LETTERS.SENDERS.find(function(x) { return x.prefix.replace(/-+$/, '') === String(line.r[DC['Office']]); });
  return Object.assign({}, d, { description: '', sender: office ? office.name : line && isOutsideLine_(line.r) ? officeName_(line.r[DC['Office']]) : d.sender });
}

/** True for an item of an office that received the letter: its people see the letter as received too. */
function onReceived_(r) {
  return isSchoolItem_(r) && !!receivedLetters_()[String(r[LC['Document ID']])];
}
