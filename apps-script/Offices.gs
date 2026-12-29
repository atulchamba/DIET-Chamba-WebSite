/**
 * DIET Chamba WebSite - Offices and Office Heads (user, 25 Dec 2026)
 *
 * Every document belongs to one office (Documents column AC, empty = DIET). An Office Head sees
 * every document of their own office, uploads, publishes and unpublishes them, and chooses who of
 * their own staff may open the private ones.
 *
 * Office keys:
 *   DIET            the DIET office: group DIET, all its employees (the Principal and the DPO are both here)
 *   SCHOOL:<udise>  a school: group GSSS, GHS, GMS, CGPS or GPS with a UDISE code; or a KGBV hostel (hostelKey_)
 *   BPO:<block>     a BPO's office: group BPOs with a block
 *   BEEO:<block>    a BEEO's office: group BEEOs with a block
 *
 * Who is a head: Staff sheet column L "Office Head Of", written only by an administrator
 * (setOfficeHead). It holds the office key of that moment and counts only while it is still the
 * person's office, so a change of group, block or UDISE code (also one made by a DEO in the
 * directory) ends it and can never move a head to another office. People with a role (Uploader,
 * Publisher, Administrator) are not Office Heads.
 *
 * Fixed rule (user, 25 Dec 2026): a document made Private by an Administrator, Publisher or
 * Uploader cannot be opened to all users by an Office Head or office staff. (Until 25 Dec 2026 the
 * rule said "made public"; no document is public now.) Documents column AE "Private
 * Set By" says "Office" only when the office itself made it private; anything else, also empty
 * (older documents), counts as made private by a role holder.
 *
 * Google Drive: a private document of an office is shared, file by file, with its heads and with
 * the staff allowed on it (syncGroupShares_). When heads or staff change, officeSharingTick_
 * brings the sharing of that office's files up to date, in steps when there are many.
 */

const OFFICE = {
  DIET: 'DIET',
  OWN: 'Own office',            // in Audience (column Z): this office's own staff, see "to" below
  HEAD_ONLY: 'Head only',       // in column AD: nobody but the head; empty = all staff; else emails
  COL: 29,                      // AC Office
  TO_COL: 30,                   // AD Office Staff Allowed
  PRIVATE_BY_COL: 31,           // AE Private Set By
  BY_ROLE: 'Role holder',
  BY_OFFICE: 'Office',
  ROSTER_PREFIX: 'OFFICE_ROSTER_'
};

/* ---------------- who belongs to which office ---------------- */

/** The office of a person of the Staff list { role, group, block, udise }, or ''. */
function officeKeyOf_(p) {
  if (!p) return '';
  if (p.role || p.group === DIET_GROUP) return OFFICE.DIET;
  if (DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) !== -1) {
    const udise = udiseKey_(p.udise);
    return udise ? 'SCHOOL:' + udise : '';
  }
  if (p.group === WARDENS) return hostelKey_(p.udise);
  if (p.group === 'BPOs' || p.group === 'BEEOs') {
    const block = getBlocks_().find(function(b) { return b.toLowerCase() === String(p.block || '').trim().toLowerCase(); });
    return block ? (p.group === 'BPOs' ? 'BPO:' : 'BEEO:') + block : '';
  }
  return '';
}

/** The office key of the KGBV hostel attached to this school, not the school's own: real codes here begin with 02. */
function hostelKey_(udise) {
  udise = udiseKey_(udise);
  return udise ? 'SCHOOL:9' + udise.slice(1) : '';
}

/** True for the office key, or the code in it, of a hostel. */
function isHostel_(office) { return /^(SCHOOL:)?9\d{10}$/.test(String(office)); }

/** { office key of a hostel: its name, "KGBV Mehla" }; without a name of its own "KGBV Hostel, GSSS Mehla". */
function hostelNames_() {
  const named = {}, out = {};
  getPeople_().forEach(function(p) {
    const key = hostelKey_(p.udise);
    if (!key) return;
    if (p.hostel) named[key] = /\bK\.?\s?G\.?\s?B\.?\s?V\b|Kasturba/i.test(p.hostel) ? p.hostel : 'KGBV ' + p.hostel;
    if (p.group === WARDENS || p.hostel) out[key] = out[key] || (p.school ? 'KGBV Hostel, ' + p.school : 'KGBV Hostel');
  });
  return Object.assign(out, named);
}

let OFFICE_PEOPLE_MEMO_ = null;
/** { byEmail: { email: { email, name, designation, role, source, office, head } }, byOffice: { key: [person] } }. */
function officePeople_() {
  if (OFFICE_PEOPLE_MEMO_) return OFFICE_PEOPLE_MEMO_;
  const out = { byEmail: {}, byOffice: {}, schools: {} };   // schools: { office key: the school's name }, also without anybody who signs in
  const map = memberMap_();
  getPeople_().forEach(function(p) {
    const office = officeKeyOf_(p);
    if (office && p.school && !out.schools[office]) out.schools[office] = p.school;
    if (!office || !isValidEmail_(p.email)) return;
    const pinned = String((map[p.email] || {}).headOf || '');
    const person = { email: p.email, name: p.name || p.email, designation: p.designation, school: p.school, group: p.group,
      role: p.role, source: p.source, office: office, head: !p.role && !!pinned && pinned === office };
    out.byEmail[p.email] = person;
    (out.byOffice[office] = out.byOffice[office] || []).push(person);
  });
  OFFICE_PEOPLE_MEMO_ = out;
  return out;
}

function officeForget_() { OFFICE_PEOPLE_MEMO_ = null; HEADS_MEMO_ = null; ASSIGNERS_ = {}; CHARGES_ = {}; KEPT_OFFICES_ = {}; }

/** The Office Head with this email { email, name, office }, or null. */
function officeHead_(email) {
  const p = officePeople_().byEmail[normaliseEmail_(email)];
  return p && p.head ? p : null;
}

/** The heads of this person's own office as people call them: "Dr. X, District Project Officer". [] for the head. */
function myOfficeHeads_(email) {
  const me = officePeople_().byEmail[normaliseEmail_(email)];
  if (!me || me.head) return [];
  return officeStaff_(me.office).filter(function(p) { return p.head; }).map(function(p) { return p.name + (p.designation ? ', ' + p.designation : ''); });
}

function officeStaff_(office) { return officePeople_().byOffice[office] || []; }
function officeHasHead_(office) { return officeStaff_(office).some(function(p) { return p.head; }); }

/** The office's name for people: "GSSS Tissa", "BPO office, Tissa", "DIET Chamba". */
function officeName_(office) {
  const m = String(office || OFFICE.DIET).match(/^(SCHOOL|BPO|BEEO):(.+)$/);
  if (!m) return 'DIET Chamba';
  if (m[1] !== 'SCHOOL') return m[1] + ' office, ' + m[2];
  if (isHostel_(office)) return hostelNames_()[office] || 'KGBV Hostel';
  const named = officeStaff_(office).find(function(p) { return p.school; });
  return named ? named.school : officePeople_().schools[office] || 'School ' + m[2];
}

/**
 * The office a new document of this person belongs to. Offices without a head keep what they had
 * before: their documents (replies to DIET) are DIET's.
 */
function officeForUpload_(email) {
  const p = officePeople_().byEmail[normaliseEmail_(email)];
  return p && p.office !== OFFICE.DIET && officeHasHead_(p.office) ? p.office : OFFICE.DIET;
}

/* ---------------- "heads only" of a group ---------------- */
/*
 * A Private document ticked for BPOs, BEEOs or a school group is for everyone in it ("GSSS") or
 * for the heads only ("GSSS heads"); whoever shares it chooses (user, 25 Dec 2026). The head of an
 * office is its Office Head; where there is none, the person whose designation says so. A DEO's
 * directory entry has no designation and is the office's one contact, so it counts as the head.
 */

const HEAD_WORDS = {
  DIET: 'principal',
  DPO: 'd\\.?\\s?p\\.?\\s?o|district\\s+project\\s+officer|deputy\\s+director',
  SCHOOL: '(?:(?:centre|center|central)\\s+)?head\\s*-?\\s*(?:master|mistress|teacher)|principal|hm|cht|ht|' +
    'in-?\\s?charge(?=\\s*(?:$|[(,]?\\s*(?:gsss|ghs|gms|cgps|gps|(?:middle\\s+)?school)\\b))',   // the head of a GMS (user, 29 Dec 2026), not "Incharge MDM"
  'KGBV Wardens': '(?:hostel\\s+)?warden',
  BPOs: 'b\\.?\\s?p\\.?\\s?o|block\\s+(?:project|programme?)\\s+officer',
  BEEOs: 'b\\.?\\s?e\\.?\\s?(?:e\\.?\\s?)?o|block\\s+(?:(?:elementary|primary)\\s+)?education\\s+officer'
};

/** True when a designation is that of the head of an office of this group ("Officiating Principal", not "Vice Principal"). */
function isHeadDesignation_(group, designation) {
  return new RegExp('^(?:the\\s+)?(?:(?:officiating|acting|offg\\.?|i\\s?/\\s?c|in-?\\s?charge)\\s+)*(?:' +
    (HEAD_WORDS[group] || HEAD_WORDS.SCHOOL) + ')\\b(?![\'’]s\\b|\\s*(?:office|clerk))', 'i').test(String(designation || '').trim());
}

let HEADS_MEMO_ = null;
/** The heads of each group: { GSSS: { heads: [email], all: number of people } }. */
function groupHeads_() {
  if (HEADS_MEMO_) return HEADS_MEMO_;
  const out = {};
  headGroups_().forEach(function(g) { out[g] = { heads: [], all: 0 }; });
  const ofOffice = officePeople_().byEmail;
  getPeople_().forEach(function(p) {
    if (!out[p.group] || !isValidEmail_(p.email)) return;
    out[p.group].all++;
    const office = officeKeyOf_({ group: p.group, block: p.block, udise: p.udise });
    const head = office && officeHasHead_(office) ? !!(ofOffice[p.email] || {}).head
      : p.designation ? isHeadDesignation_(p.group, p.designation) : p.source === DIRECTORY_SOURCE;
    if (head) out[p.group].heads.push(p.email);
    if (secondCharge_(p)) { out.BPOs.all++; out.BPOs.heads.push(p.email); }   // also the Block Project Officer (Charges.gs)
  });
  HEADS_MEMO_ = out;
  return out;
}

/** For the page: { GSSS: { heads: 3, all: 12 } }. */
function headCounts_() {
  const by = groupHeads_();
  const out = {};
  Object.keys(by).forEach(function(g) { out[g] = { heads: by[g].heads.length, all: by[g].all }; });
  return out;
}

/** Emails of the heads an audience ("GSSS heads", ...) is for. */
function headsOfAudience_(audience) {
  const groups = headGroups_().filter(function(g) { return (audience || []).indexOf(headsOnly_(g)) !== -1; });
  if (!groups.length) return [];
  const by = groupHeads_();
  return groups.reduce(function(all, g) { return all.concat(by[g].heads); }, []);
}

/** True when a published Private document is open to this person as the head of an office. */
function opensAsHead_(email, d) {
  return d.status === 'Published' && isStaffOnly_(d.visibility) && headsOfAudience_(d.audience).indexOf(normaliseEmail_(email)) !== -1;
}

const HEADS_SHARED_PROP = 'HEADS_SHARED';
/**
 * Brings Drive sharing of "heads only" documents in step with who the heads are now. Works until
 * budgetMs is used up and goes on from there next time. Returns true when finished.
 */
function headsSharingTick_(budgetMs) {
  const started = Date.now();
  officeForget_();
  LETTER_HOLDERS_MEMO_ = null;
  const props = PropertiesService.getScriptProperties();
  let old = {};
  try { old = JSON.parse(props.getProperty(HEADS_SHARED_PROP) || '{}') || {}; } catch (e) { old = {}; }
  const by = groupHeads_();
  const now = {};
  Object.keys(by).forEach(function(g) {
    now[g] = by[g].heads.length ? Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, by[g].heads.slice().sort().join(','))) : '';
  });
  const done = old.done || {};
  const changed = Object.keys(now).filter(function(g) { return now[g] !== (done[g] || ''); });
  if (!changed.length) {
    if (old.run) props.setProperty(HEADS_SHARED_PROP, JSON.stringify({ done: now }));
    return true;
  }
  const sig = JSON.stringify(now);
  const sh = db_().getSheetByName(APP.SHEET);
  const data = sh && sh.getLastRow() >= 2 ? sh.getDataRange().getValues().slice(1) : [];
  const mine = data.map(function(r, i) { return { id: String(r[0] || ''), row: i + 2, r: r }; }).filter(function(x) {
    const audience = matchGroups_(x.r[AUDIENCE_COL - 1]);
    return x.id && isStaffOnly_(String(x.r[9])) && changed.some(function(g) { return audience.indexOf(headsOnly_(g)) !== -1; });
  });
  const run = old.run && old.run.sig === sig ? old.run : { sig: sig, last: '' };
  let at = run.last ? mine.findIndex(function(x) { return x.id === run.last; }) + 1 : 0;
  for (; at < mine.length && Date.now() - started < budgetMs; at++) {
    const x = mine[at];
    try {
      // Read again: the document may have been changed since the list was read.
      const r = sh.getRange(x.row, 1, 1, Math.max(sh.getLastColumn(), OFFICE.PRIVATE_BY_COL)).getValues()[0];
      if (String(r[0]) === x.id) reshareRow_(r, []);
    } catch (e) { console.warn('Sharing ' + x.id + ' with heads: ' + e.message); }
    run.last = x.id;
  }
  const finished = at >= mine.length;
  props.setProperty(HEADS_SHARED_PROP, JSON.stringify(finished ? { done: now } : { done: done, run: run }));
  return finished;
}

/** Straight after a change to a person; what does not fit goes on every 15 minutes. Never throws. */
function shareWithHeadsNow_() {
  try { headsSharingTick_(20 * 1000); } catch (e) { console.warn('Sharing with heads: ' + e.message); }
}

/** True for someone in the DIET group whose details point to a school or a block office. */
function looksLikeOtherOffice_(p) {
  return p.group === DIET_GROUP && !p.role && (!!udiseKey_(p.udise) || !!p.block || (!!p.school && !/\bdiet\b/i.test(p.school)) ||
    /\b(bpo|beeo|cht|jbt|tgt|pgt|head\s*-?\s*(master|mistress|teacher))\b/i.test(p.designation || ''));
}

/* ---------------- one document ---------------- */

/** { office, to, privateBy } from a Documents row. */
function officeOfRow_(r) {
  return { office: String(r[OFFICE.COL - 1] || '').trim() || OFFICE.DIET, to: String(r[OFFICE.TO_COL - 1] || '').trim(),
    privateBy: String(r[OFFICE.PRIVATE_BY_COL - 1] || '').trim() };
}

/** Emails the office's private document is shown to, among its present staff (its heads not counted). */
function officeAllowed_(office, to) {
  if (to === OFFICE.HEAD_ONLY) return [];
  const staff = officeStaff_(office).map(function(p) { return p.email; });
  if (!to) return staff;
  const chosen = to.split(',').map(normaliseEmail_);
  return staff.filter(function(e) { return chosen.indexOf(e) !== -1; });
}

function isHeadOf_(email, office) {
  const h = officeHead_(email);
  return !!h && h.office === (office || OFFICE.DIET);
}

/** True when the person may open the document as its Office Head, or as staff it is shown to. */
function officeCanSee_(email, d) {
  if (isHeadOf_(email, d.office)) return true;
  return d.status === 'Published' && isStaffOnly_(d.visibility) && (d.audience || []).indexOf(OFFICE.OWN) !== -1 &&
    officeAllowed_(d.office || OFFICE.DIET, d.officeTo || '').indexOf(normaliseEmail_(email)) !== -1;
}

/**
 * What the head chose as { who: 'staff' | 'head' | 'chosen', emails } -> { audience, to }.
 * The DIET office's "all staff" is the DIET group, as everywhere else on the website.
 */
function officePrivacy_(head, privacy) {
  const who = String((privacy || {}).who || '');
  if (who === 'staff') return { audience: head.office === OFFICE.DIET ? DIET_GROUP : OFFICE.OWN, to: '' };
  if (who === 'head') return { audience: OFFICE.OWN, to: OFFICE.HEAD_ONLY };
  if (who !== 'chosen') throw new Error('Choose who may open this private document.');
  const emails = (Array.isArray(privacy.emails) ? privacy.emails : []).map(normaliseEmail_).filter(Boolean);
  const staff = officeStaff_(head.office).map(function(p) { return p.email; });
  if (!emails.length) throw new Error('Tick at least one person of your staff.');
  if (emails.some(function(e) { return staff.indexOf(e) === -1; })) {
    throw new Error('You can only choose people of the document’s own office. Reload the page and try again.');
  }
  return { audience: OFFICE.OWN, to: emails.filter(function(e, i) { return emails.indexOf(e) === i; }).join(', ') };
}

/** Who of the office may open a private document, in words: "the Office Head only", names, or "all staff of ...". */
function officeWhoText_(office, to) {
  if (to === OFFICE.HEAD_ONLY) return 'the Office Head only';
  if (!to) return 'all staff of ' + officeName_(office);
  return 'the Office Head and ' + (officeAllowed_(office, to).map(function(e) {
    return (officePeople_().byEmail[e] || {}).name || e;
  }).join(', ') || 'nobody else');
}

/**
 * For the cards and the Privacy window: the offices with a document (all: false = only those with a
 * document shown to their own staff),
 * { office: { name, isDiet, heads: [name], staff: [{ email, name, designation, role }] } }.
 */
function officesForEdit_(documents, all) {
  const out = {};
  documents.forEach(function(d) {
    if (out[d.office] || (!all && d.audience.indexOf(OFFICE.OWN) === -1)) return;
    const people = officeStaff_(d.office);
    out[d.office] = { name: officeName_(d.office), isDiet: d.office === OFFICE.DIET,
      heads: people.filter(function(p) { return p.head; }).map(function(p) { return p.name; }),
      staff: people.filter(function(p) { return !p.head; })
        .map(function(p) { return { email: p.email, name: p.name, designation: p.designation, role: p.role || '' }; }) };
  });
  return out;
}

/** True when only an Administrator or Publisher may open this row to all users (see "Fixed rule" above). */
function privateByRole_(r) {
  return normaliseVisibility_(r[9], 'Private') !== APP.ALL_USERS && officeOfRow_(r).privateBy !== OFFICE.BY_OFFICE;
}

/** The rows (by id) a document belongs under: the letter it encloses or replies to, and so on up. */
function parentRows_(id, rowsById) {
  const replyTo = {};
  replyOrder_().forEach(function(x) { replyTo[x.id] = (replyTo[x.id] || []).concat(x.root); });
  const seen = {};
  const out = [];
  let next = [String(id)];
  seen[next[0]] = true;
  while (next.length) {
    const here = next.pop();
    const row = rowsById[here];
    (replyTo[here] || []).concat(row ? String(row[ENCLOSURE_COL - 1] || '') : []).forEach(function(p) {
      if (!p || seen[p]) return;
      seen[p] = true;
      if (rowsById[p]) out.push(rowsById[p]);
      next.push(p);
    });
  }
  return out;
}

/**
 * Checks a status change of row r and says what else to save: { audience, to, privateBy, ex }.
 * who: { email, head } with head null for a Publisher or Administrator. data: all rows of the
 * Documents sheet (with the heading). privacy: null keeps who may open it. ex: people who may lose access.
 */
function officeChange_(who, r, vis, privacy, data) {
  const now = officeOfRow_(r);
  const out = { audience: r[AUDIENCE_COL - 1], to: now.to, privateBy: now.privateBy, ex: [] };
  // Empty means the DIET group, which is never meant for another office's document.
  if (now.office !== OFFICE.DIET && !matchGroups_(out.audience).length) out.audience = OFFICE.OWN;
  if (!who.head) {
    // Choosing who sees a document that is private already does not change who made it private.
    if (!privacy || isAllUsers_(r[9])) out.privateBy = vis === 'Private' ? OFFICE.BY_ROLE : '';
    if (vis === 'Private' && privacy) {
      choosePrivacy_(out, r, now.office, privacy);
      // Besides the office itself, other groups can be ticked. DIET's "all staff" is the DIET group.
      out.audience = matchGroups_([out.audience].concat(matchGroups_(privacy.groups)
        .filter(function(g) { return g !== OFFICE.OWN && (g !== DIET_GROUP || now.office !== OFFICE.DIET); }))).join(', ');
    }
    return out;
  }
  if (now.office !== who.head.office) throw new Error('This document belongs to another office. Only that office or DIET can change it.');
  if (isAllUsers_(vis)) {
    if (privateByRole_(r)) {
      throw new Error('DIET made this document private. Only an Administrator or Publisher can open it to all users.');
    }
    const byId = {};
    data.slice(1).forEach(function(x) { byId[String(x[0])] = x; });
    if (parentRows_(r[0], byId).some(privateByRole_)) {
      throw new Error('This belongs to a letter that DIET made private. Only an Administrator or Publisher can open it to all users.');
    }
    out.privateBy = '';
  } else if (isAllUsers_(r[9])) {
    out.privateBy = OFFICE.BY_OFFICE;   // the office itself makes an All users document private
  }
  if (vis === 'Private' && privacy) choosePrivacy_(out, r, now.office, privacy);
  return out;
}

/** Puts what was chosen in the Privacy window for row r into out (officeChange_). */
function choosePrivacy_(out, r, office, privacy) {
  const p = officePrivacy_({ office: office }, privacy);
  if (parseAudience_(r[AUDIENCE_COL - 1]).indexOf(OFFICE.OWN) !== -1) out.ex = officeAllowed_(office, out.to);
  out.audience = p.audience;
  out.to = p.to;
}

/** Office Heads: publish, unpublish, open to all users or make private, and choose who may open a private one. */
function setOfficeDocument(id, visibility, status, privacy) {
  const head = requireOfficeHead_();
  return updateDocumentStatusAs_({ email: head.email, head: head }, id, visibility, status, privacy || null);
}

function requireOfficeHead_() {
  const email = currentUser_();
  const head = email ? officeHead_(email) : null;
  if (!head) throw new Error('Only an Office Head can do this.');
  return head;
}

/** Who may use the upload form's AI/OCR auto-fill: role holders and Office Heads. Returns the email. */
function requireUploader_() {
  const email = currentUser_();
  const head = email ? officeHead_(email) : null;
  return head ? head.email : requireRole_(['Uploader','Publisher','Administrator']).email;
}

/**
 * Office Heads: upload a document of their own office. payload: the same as saveDocument, plus
 * privacy { who, emails } for a Private one.
 */
function saveOfficeDocument(payload) {
  const head = requireOfficeHead_();
  const p = payload && typeof payload === 'object' ? payload : {};
  const vis = normaliseVisibility_(p.visibility, null);
  if (!vis) throw new Error('Choose All users or Private.');
  // Coordinators and the diary are DIET's own: from any other office these are never taken, whatever
  // the page sends. (assignLetter checks again that a DIET head may send the letter for action.)
  const diet = head.office === OFFICE.DIET;
  return saveDocumentAs_({ email: head.email, role: 'Office Head', head: head }, {
    title: p.title, category: p.category, newCategoryRequest: p.newCategoryRequest, referenceNumber: p.referenceNumber,
    issueDate: p.issueDate, description: p.description, sender: p.sender, addressedTo: p.addressedTo,
    data: p.data, fileName: p.fileName, mimeType: p.mimeType, newFileName: p.newFileName, visibility: vis, status: p.status,
    visibleFrom: p.visibleFrom, visibleUntil: p.visibleUntil, privacy: p.privacy,
    intervention: p.intervention, coordinator: diet ? p.coordinator : '',
    emailCoordinator: diet && p.emailCoordinator === true, dueDate: p.dueDate, priority: p.priority,
    emailDiaryClerk: diet && p.emailDiaryClerk === true
  });
}

/* ---------------- Staff area ---------------- */

/**
 * For the Users' area of an Office Head: { name, isDiet, staff: [{ email, name, designation }] } and
 * the lists of the upload form (UploadUi.html), or null. Coordinators' contact details and the
 * diary clerks go to DIET's heads only; the others get the names of the interventions.
 */
function officeForClient_(email) {
  const h = officeHead_(email);
  if (!h) return null;
  const diet = h.office === OFFICE.DIET;
  return { name: officeName_(h.office), isDiet: diet, categories: getCategories_(),
    interventions: diet ? getInterventions_() : getInterventions_().map(function(x) { return { name: x.name }; }),
    coordinators: diet ? getCoordinators_() : [], clerks: diet ? { diary: clerks_().diary } : {},
    staff: officeStaff_(h.office).filter(function(p) { return p.email !== h.email; })
      .map(function(p) { return { email: p.email, name: p.name, designation: p.designation }; }) };
}

/**
 * What the page needs to manage each document of the head's office:
 * { documentId: { status, visibility, who, emails, locked, period } }. locked: it cannot be opened to all
 * users here. period: "from ... until ..." when it is shown for a time only.
 */
function officeControls_(email, documents) {
  const out = {};
  const h = officeHead_(email);
  if (!h) return out;
  const docs = {};
  documents.forEach(function(d) { docs[d.id] = d; });
  const parentsOf = {};
  replyOrder_().forEach(function(x) { parentsOf[x.id] = (parentsOf[x.id] || []).concat(x.root); });
  const closed = function(d) { return !isAllUsers_(d.visibility) && d.privateBy !== OFFICE.BY_OFFICE; };
  const locked = function(d, seen) {
    if (closed(d)) return true;
    seen[d.id] = true;
    return (parentsOf[d.id] || []).concat(d.enclosureOf || []).some(function(p) { return docs[p] && !seen[p] && locked(docs[p], seen); });
  };
  documents.forEach(function(d) {
    if (d.office !== h.office) return;
    const own = d.audience.indexOf(OFFICE.OWN) !== -1;
    out[d.id] = { status: d.status, visibility: d.visibility, locked: locked(d, {}),
      period: [d.visibleFrom && 'from ' + d.visibleFrom, d.visibleUntil && 'until ' + d.visibleUntil].filter(Boolean).join(' '),
      // Shown to other groups too (a DIET role holder chose them): the head can keep it as it is.
      who: d.audience.length > 1 || (!own && d.audience[0] !== DIET_GROUP) ? 'groups'
        : !own ? 'staff' : d.officeTo === OFFICE.HEAD_ONLY ? 'head' : d.officeTo ? 'chosen' : 'staff',
      groups: d.audience.map(function(g) { return g === OFFICE.OWN ? officeWhoText_(d.office, d.officeTo) : g; }),
      emails: own && d.officeTo && d.officeTo !== OFFICE.HEAD_ONLY ? officeAllowed_(d.office, d.officeTo) : [] };
  });
  return out;
}

/* ---------------- Administrators: who is an Office Head ---------------- */

/** getPeople_ for the Staff tab, with headOf (the office a person heads, or '') and canHead. */
function peopleWithHeads_() {
  return getPeople_().map(function(p) {
    const h = officeHead_(p.email);
    p.headOf = h ? officeName_(h.office) : '';
    p.noEmail = noEmail_(p.email);
    p.canHead = !p.role && !p.noEmail && (p.group === DIET_GROUP || p.group === 'BPOs' || p.group === 'BEEOs' || DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) !== -1);
    const second = secondCharge_(p);
    p.chargeOf = second ? second.slice(4) : '';   // also the Block Project Officer of this block (Charges.gs)
    p.canCharge = !p.role && !p.noEmail && p.group !== WARDENS && !!(assignerFor_(p.email) || {}).udise;   // the head of a school
    p.checkOffice = looksLikeOtherOffice_(p);
    return p;
  });
}

/** Administrators: makes a person the head of the office they are in, or ends it. */
function setOfficeHead(email, on) {
  const actor = requireRole_(['Administrator']).email;
  email = normaliseEmail_(email);
  const p = getPeople_().find(function(x) { return x.email === email; });
  if (!p) throw new Error('Person not found. Refresh the page and try again.');
  let office = '';
  if (on) {
    if (noEmail_(email)) throw new Error('Add the email of this head first.');
    if (p.role) {
      throw new Error((p.name || email) + ' has the role ' + p.role + '. ' + (p.role === 'Uploader'
        ? 'Remove that role first, then make them Office Head.' : 'That role already lets them do all this for every office.'));
    }
    office = officeKeyOf_(p);
    if (!office) {
      throw new Error(DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) !== -1 ? 'Add the school\'s UDISE code in Edit details first.'
        : p.group === 'BPOs' || p.group === 'BEEOs' ? 'Choose their block in Edit details first.'
        : 'Only people in DIET, BPOs, BEEOs or a school group can be an Office Head.');
    }
  }
  withScriptLock_(function() {
    const sh = peopleSheet_();
    const m = memberMap_()[email];
    if (!m) throw new Error('Person not found. Refresh the page and try again.');
    const was = String(m.headOf || '');
    if (!on) office = was;
    // The office's staff as they are now, so that sharing knows what changes.
    if (office) keepRoster_(office);
    sh.getRange(m.row, PC.head).setNumberFormat('@').setValue(on ? office : '');
    audit_(actor, on ? 'OFFICE_HEAD_ON' : 'OFFICE_HEAD_OFF', email, office);
  });
  officeForget_();
  const left = office ? officeSharingTick_(60 * 1000, office) : 0;
  shareWithHeadsNow_();
  return { message: (on ? (p.name || email) + ' is now the Office Head of ' + officeName_(office) + '.'
      : (p.name || email) + ' is no longer an Office Head.') +
    (left ? ' The Google Drive sharing of the files is still being updated: it continues every 15 minutes until done.' : '') };
}

/* ---------------- Google Drive sharing ---------------- */

/**
 * Who a document's file is shared with because of its office, for syncGroupShares_:
 * { want: [emails], managed: [emails] }. managed people who are not wanted lose direct access.
 * place: docPlace_ of its row (with ex: people who may lose access). groups: its audience while
 * it is Private and visible, else [].
 */
function officeShares_(place, groups) {
  const office = place.office || OFFICE.DIET;
  const people = officeStaff_(office).filter(function(p) { return !p.role; });   // role holders reach every file through the folder
  const heads = people.filter(function(p) { return p.head; }).map(function(p) { return p.email; });
  const own = groups.indexOf(OFFICE.OWN) !== -1;
  const plain = {};
  people.forEach(function(p) { plain[p.email] = true; });
  const allowed = own ? officeAllowed_(office, place.to || '').filter(function(e) { return plain[e]; }) : [];
  const managed = (place.ex || []).concat(heads);
  if (own || office !== OFFICE.DIET) people.forEach(function(p) { managed.push(p.email); });
  return { want: heads.concat(allowed), managed: managed };
}

let LETTER_HOLDERS_MEMO_ = null;
/** People with an unfinished letter on this document: they keep the file they must act on. */
function letterHolders_(docId) {
  if (!LETTER_HOLDERS_MEMO_) {
    LETTER_HOLDERS_MEMO_ = {};
    readLetterItems_().forEach(function(x) {
      if (isDoneStatus_(x.r[LC['Status']])) return;
      const id = String(x.r[LC['Document ID']]);
      (LETTER_HOLDERS_MEMO_[id] = LETTER_HOLDERS_MEMO_[id] || []).push(normaliseEmail_(x.r[LC['Assignee Email']]));
    });
  }
  return LETTER_HOLDERS_MEMO_[String(docId || '')] || [];
}

/** { h: heads, s: other staff } of an office, sorted, without role holders. */
function rosterOf_(office) {
  const people = officeStaff_(office).filter(function(p) { return !p.role; });
  const pick = function(head) { return people.filter(function(p) { return p.head === head; }).map(function(p) { return p.email; }).sort(); };
  return { h: pick(true), s: pick(false) };
}

/** Notes the office's present people once, before its first change. */
function keepRoster_(office) {
  const props = PropertiesService.getScriptProperties();
  const key = OFFICE.ROSTER_PREFIX + office;
  if (!props.getProperty(key)) props.setProperty(key, JSON.stringify(rosterOf_(office)));
}

/**
 * Brings Drive sharing in step with the people of each office that has, or had, a head: a new
 * head gets the office's files, someone who left loses them. Works through the documents until
 * budgetMs is used up and goes on from there next time. onlyOffice: just that one.
 * The website itself follows such changes at once; only Drive links wait for this.
 * Returns how many offices are not finished.
 */
function officeSharingTick_(budgetMs, onlyOffice) {
  const started = Date.now();
  officeForget_();
  LETTER_HOLDERS_MEMO_ = null;
  const props = PropertiesService.getScriptProperties();
  const known = {};
  Object.keys(props.getProperties()).forEach(function(k) {
    if (k.indexOf(OFFICE.ROSTER_PREFIX) === 0) known[k.slice(OFFICE.ROSTER_PREFIX.length)] = true;
  });
  Object.keys(officePeople_().byOffice).forEach(function(k) { if (officeHasHead_(k)) known[k] = true; });
  let unfinished = 0;
  let data = null;
  Object.keys(known).filter(function(k) { return !onlyOffice || k === onlyOffice; }).forEach(function(office) {
    const key = OFFICE.ROSTER_PREFIX + office;
    let old = {};
    try { old = JSON.parse(props.getProperty(key) || '{}') || {}; } catch (e) { old = {}; }
    const now = rosterOf_(office);
    const sig = JSON.stringify(now);
    if (JSON.stringify({ h: old.h || [], s: old.s || [] }) === sig && !old.sig) {
      if (!props.getProperty(key)) props.setProperty(key, sig);
      return;
    }
    // Everyone who was here before this change, and since, may have to lose a file.
    let ex = (old.h || []).concat(old.s || [], old.ex || []);
    if (old.sig && old.sig !== sig) {
      try { const mid = JSON.parse(old.sig); ex = ex.concat(mid.h, mid.s); } catch (e) { /* only a help */ }
    }
    ex = ex.filter(function(e, i) { return ex.indexOf(e) === i; });
    const sh = db_().getSheetByName(APP.SHEET);
    if (!data) data = sh && sh.getLastRow() >= 2 ? sh.getDataRange().getValues().slice(1) : [];
    // DIET's ordinary staff open its files through the Staff folder: when only they changed, just
    // the documents shown to chosen people matter.
    const all = office !== OFFICE.DIET || !!old.all || JSON.stringify(old.h || []) !== JSON.stringify(now.h);
    const mine = data.map(function(r, i) { return { id: String(r[0] || ''), row: i + 2, r: r }; })
      .filter(function(x) {
        return x.id && officeOfRow_(x.r).office === office && (all || matchGroups_(x.r[AUDIENCE_COL - 1]).indexOf(OFFICE.OWN) !== -1);
      });
    // Where the last run stopped, when nothing changed since.
    let at = 0;
    if (old.sig === sig && old.last) at = mine.findIndex(function(x) { return x.id === old.last; }) + 1;
    let last = at ? old.last : '';
    for (; at < mine.length && Date.now() - started < budgetMs; at++) {
      const x = mine[at];
      try {
        // Read again: the document may have been changed since the list was read.
        const r = sh.getRange(x.row, 1, 1, Math.max(sh.getLastColumn(), OFFICE.PRIVATE_BY_COL)).getValues()[0];
        if (String(r[0]) === x.id) reshareRow_(r, ex);
      } catch (e) { console.warn('Office sharing of ' + x.id + ': ' + e.message); }
      last = x.id;
    }
    if (at >= mine.length) props.setProperty(key, sig);
    else {
      unfinished++;
      props.setProperty(key, JSON.stringify({ h: old.h || [], s: old.s || [], ex: ex, sig: sig, last: last, all: all }));
    }
  });
  return unfinished;
}

/** Direct sharing of one Documents row's file (and its other issued copy), without moving it. */
function reshareRow_(r, ex) {
  const access = windowAccess_(String(r[10]), toDate_(r[14]), toDate_(r[15]), Date.now());
  const isPrivate = isStaffOnly_(String(r[9]));
  const place = docPlace_(r);
  place.ex = ex;
  const groups = access.live && isPrivate ? parseAudience_(r[AUDIENCE_COL - 1]) : [];
  [String(r[8])].concat(issueCompanionFiles_(String(r[8]))).forEach(function(id) {
    const warning = syncGroupShares_(DriveApp.getFileById(id), groups, place.coordinatorEmail, place, access.live && !isPrivate);
    if (warning) console.warn('Office sharing:' + warning);
  });
}

/** A person's email changed (changePersonEmail, holding the lock): also where they are chosen on documents. */
function replaceOfficeStaffEmail_(oldEmail, newEmail) {
  const sh = db_().getSheetByName(APP.SHEET);
  if (!sh || sh.getLastRow() < 2 || sh.getMaxColumns() < OFFICE.TO_COL) return;
  const range = sh.getRange(2, OFFICE.TO_COL, sh.getLastRow() - 1, 1);
  range.getValues().forEach(function(r, i) {
    const list = String(r[0] || '').split(',').map(function(e) { return e.trim(); });
    if (list.map(normaliseEmail_).indexOf(oldEmail) === -1) return;
    sh.getRange(i + 2, OFFICE.TO_COL).setNumberFormat('@')
      .setValue(list.map(function(e) { return normaliseEmail_(e) === oldEmail ? newEmail : e; }).join(', '));
  });
}
