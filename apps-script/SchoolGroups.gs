/**
 * DIET Chamba WebSite - ready-made groups of schools in "Send to" and "Copy to", and Forward (user, 29 Dec 2026)
 *
 * A BPO or BEEO writes to all schools of the block, to its GPS, GMS, GHS or GSSS only, or to some schools again
 * and again. The groups fill themselves from the Staff sheet (which has the DEO directory in it), so a school or
 * head that changes there changes here too. In the letter a group is ONE line:
 *   All Heads of GPS, Education Block Tissa          All Heads of Schools, Education Block Tissa
 *   All Heads of GPS, District Chamba                (DIET: all blocks)
 *   Heads of the Schools in the Group Cluster Bairagarh, Education Block Tissa      (a group of the office's own)
 * with "(except GPS A, GPS B)" at its end for schools that were taken out. groupKeys_ reads exactly these lines
 * back when the signed copy is here (Received.gs), so the words must stay the same as in SchoolGroupsUi.html.
 *
 * Who has them: everybody who writes for a BPO or BEEO office, for its own block only; and DIET's heads,
 * Publishers and Administrators, for any block or all.
 *
 * Forward gives a letter that is signed and out to more offices on the website: one more row in "Letters
 * Received". Email and WhatsApp are sent by the person, from their own Gmail and WhatsApp.
 */
const SCHOOL_GROUPS = {
  SHEET: 'School Groups',
  // A deleted group keeps its row: a letter to it may still wait for its signed copy.
  HEADERS: ['ID', 'Office', 'Name', 'Schools (UDISE)', 'Saved By', 'Saved At', 'Deleted At'],
  MAX: 40,             // groups of one office
  MAX_SCHOOLS: 1000,   // in one group
  STANDARD: /^All Heads of (Schools|GSSS|GHS|GMS|GPS), (?:Education Block (.+)|District Chamba)$/i,
  OWN: /\bSchools in the Group\b/i,
  EXCEPT: /\s*\(except ([^()]*)\)$/i
};

/* ---------------- who has groups ---------------- */

/** The office a person sends to groups of schools for: { office, block ('' = every block) }, or null. */
function groupScope_(email) {
  const by = assignerFor_(email);
  if (by && by.mode === 'office') return { office: OFFICE.DIET, block: '' };
  const offices = outsideOffices_(email);
  let office = offices.find(function(o) { return /^(BPO|BEEO):/.test(o); });
  if (!office && offices.length) {
    // The teachers of the school at the block headquarters work for the block office too (Charges.gs).
    const both = getPeople_().find(function(p) { return p.charge && offices.indexOf(officeKeyOf_(p)) !== -1 && secondCharge_(p); });
    office = both && secondCharge_(both);
  }
  return office ? { office: office, block: office.split(':')[1] } : null;
}

function requireGroupScope_(me) {
  const scope = groupScope_(me.email);
  if (!scope) throw new Error('Only a BPO or BEEO office, and the heads and Publishers of DIET, can send to groups of schools.');
  return scope;
}

/* ---------------- the schools ---------------- */

/** The person who gets the letters of a school or block office: its head; in an office without one, whoever has no designation (assignerFor_). */
function officeContact_(office) {
  return outsideHead_(office) || officeStaff_(office).find(function(p) { return !p.designation; }) || null;
}

/** Every school in Staff with a UDISE code: [{ udise, kind, block, name, head, email, mobile }]. block: '' for all. */
function groupSchools_(block) {
  const people = {}, seen = {};
  getPeople_().forEach(function(p) { people[p.email] = p; });
  Object.keys(people).forEach(function(e) {
    const p = people[e], office = officeKeyOf_(p);
    if (!/^SCHOOL:/.test(office)) return;
    const s = seen[office] = seen[office] || { udise: office.slice(7), kind: p.group, block: '', name: '', head: '', email: '', mobile: '' };
    s.block = s.block || blockName_(p.block);
    s.name = s.name || p.school;
  });
  return Object.keys(seen).map(function(office) {
    const s = seen[office], head = officeContact_(office), p = head && people[head.email];
    if (p) Object.assign(s, { kind: p.group, block: blockName_(p.block) || s.block, name: p.school || s.name, head: p.name || p.email, email: p.email, mobile: p.mobile });
    s.name = printedName_(s.name || p && p.name || 'School ' + s.udise);
    return s;
  }).filter(function(s) { return !block || s.block === block; })
    .sort(function(a, b) { return DIRECTORY_SCHOOL_GROUPS.indexOf(a.kind) - DIRECTORY_SCHOOL_GROUPS.indexOf(b.kind) || a.name.localeCompare(b.name); });
}

/** A name as it can stand in the lines above: no commas or brackets, which end a name there. */
function printedName_(v) { return String(v || '').replace(/[,;()\n]+/g, ' ').replace(/\s+/g, ' ').trim(); }

/* ---------------- groups of the office's own ---------------- */

/** [{ row, id, office, name, schools: [udise], line, deleted }], deleted ones too. */
function savedGroups_() {
  let rows = snapRows_(SCHOOL_GROUPS.SHEET, SCHOOL_GROUPS.HEADERS.length);
  if (!rows) {
    const sh = db_().getSheetByName(SCHOOL_GROUPS.SHEET);   // made with the first group
    rows = sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, SCHOOL_GROUPS.HEADERS.length).getValues() : [];
  }
  return rows.map(function(r, i) {
    return { row: i + 2, id: String(r[0]), office: String(r[1]), name: String(r[2]), schools: String(r[3]).split(',').map(udiseKey_).filter(Boolean),
      line: ownGroupLine_(String(r[1]), String(r[2])), deleted: !!r[6] };
  }).filter(function(g) { return g.id; });
}

function ownGroupLine_(office, name) {
  const block = office.split(':')[1];
  return 'Heads of the Schools in the Group ' + name + ', ' + (block ? 'Education Block ' + block : 'District Chamba');
}

function ownGroupsForClient_(office) {
  return savedGroups_().filter(function(g) { return g.office === office && !g.deleted; })
    .map(function(g) { return { id: g.id, name: g.name, line: g.line, schools: g.schools }; });
}

/** payload: { id ('' for a new group), name, schools: [udise] }. Returns { message, id, own }. */
function saveSchoolGroup(payload) {
  const me = letterUser_(), scope = requireGroupScope_(me);
  payload = payload || {};
  const name = clean_(payload.name, 60).replace(/[^\p{L}\p{M}\p{N} .&\/-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  if (name.length < 2) throw new Error('Write a name for the group.');
  const there = {};
  groupSchools_(scope.block).forEach(function(s) { there[s.udise] = true; });
  const schools = (Array.isArray(payload.schools) ? payload.schools : []).map(udiseKey_)
    .filter(function(u, i, all) { return there[u] && all.indexOf(u) === i; });
  if (!schools.length) throw new Error('Tick the schools of the group.');
  if (schools.length > SCHOOL_GROUPS.MAX_SCHOOLS) throw new Error('At most ' + SCHOOL_GROUPS.MAX_SCHOOLS + ' schools in one group.');
  let id = String(payload.id || '');
  withScriptLock_(function() {
    const live = savedGroups_().filter(function(g) { return !g.deleted; });
    const old = id ? live.find(function(g) { return g.id === id && g.office === scope.office; }) : null;
    if (id && !old) throw new Error('This group is not there any more. Reload the page.');
    const same = plainName_(ownGroupLine_(scope.office, name));
    if (live.some(function(g) { return g !== old && plainName_(g.line) === same; })) throw new Error('There is already a group with this name in ' + (scope.block ? 'your block' : 'DIET') + '. Choose another name.');
    if (!old && live.filter(function(g) { return g.office === scope.office; }).length >= SCHOOL_GROUPS.MAX) throw new Error('Your office already has ' + SCHOOL_GROUPS.MAX + ' groups. Delete one first.');
    const sh = ensureSheet_(db_(), SCHOOL_GROUPS.SHEET, SCHOOL_GROUPS.HEADERS);
    if (old && plainName_(old.line) === same) {
      sh.getRange(old.row, 3, 1, 3).setNumberFormat('@').setValues([[name, schools.join(', '), me.email]]);
    } else {
      // Another name: letters that are printed already carry the old one.
      if (old) sh.getRange(old.row, 7).setValue(new Date());
      id = Utilities.getUuid();
      appendTextRow_(sh, [id, scope.office, name, schools.join(', '), me.email, new Date(), '']);
    }
    audit_(me.email, 'SCHOOL_GROUP_SAVED', id, scope.office + ' | ' + name + ' | ' + schools.length + ' schools');
  });
  return { message: 'The group “' + name + '” is saved.', id: id, own: ownGroupsForClient_(scope.office) };
}

function deleteSchoolGroup(id) {
  const me = letterUser_(), scope = requireGroupScope_(me);
  withScriptLock_(function() {
    const g = savedGroups_().find(function(x) { return x.id === String(id) && x.office === scope.office && !x.deleted; });
    if (!g) throw new Error('This group is not there any more. Reload the page.');
    db_().getSheetByName(SCHOOL_GROUPS.SHEET).getRange(g.row, 7).setValue(new Date());
    audit_(me.email, 'SCHOOL_GROUP_DELETED', g.id, scope.office + ' | ' + g.name);
  });
  return { message: 'The group is deleted.', own: ownGroupsForClient_(scope.office) };
}

/* ---------------- for the page ---------------- */

/**
 * With the letters: { office, block, own, docs (ids that can be forwarded) or not (those that cannot, for DIET), sign }, or null.
 * The schools themselves come when they are needed (getSchoolGroups).
 */
function schoolGroupsForClient_(me, docs) {
  try {
    const scope = groupScope_(me.email);
    if (!scope) return null;
    const may = forwardable_(me, scope, docs), ids = Object.keys(docs);
    const p = getPeople_().find(function(x) { return x.email === me.email; }) || {};
    const out = { office: scope.office, block: scope.block, own: ownGroupsForClient_(scope.office),
      sign: [p.name, p.designation, officeName_(scope.office)].filter(Boolean) };
    if (scope.block) out.docs = ids.filter(may); else out.not = ids.filter(function(id) { return !docs[id].enclosureOf && !may(id); });
    return out;
  } catch (e) {
    console.warn('School groups not read: ' + e.message);
    return null;
  }
}

/** The schools and block offices of the person's groups, with whom to write to: { schools, offices: [{ key, name, head, email, mobile }], own }. */
function getSchoolGroups() {
  return withSnapshot_(function() {
    const scope = requireGroupScope_(letterUser_());
    const people = {};
    getPeople_().forEach(function(p) { people[p.email] = p; });
    const offices = [];
    (scope.block ? [scope.block] : getBlocks_()).forEach(function(b) {
      ['BPO:' + b, 'BEEO:' + b].filter(function(k) { return k !== scope.office; }).forEach(function(k) {
        const head = officeContact_(k), p = (head && people[head.email]) || {};
        offices.push({ key: k, name: k.replace(':', ' '), head: p.name || '', email: p.email || '', mobile: p.mobile || '' });
      });
    });
    return { schools: groupSchools_(scope.block), offices: offices, own: ownGroupsForClient_(scope.office) };
  });
}

/* ---------------- a line of "To" or "Copy to" ---------------- */

/** The office keys of a line that a group wrote; null when it is no such line. "-SCHOOL:<udise>": all of the group but this one. */
function groupKeys_(line) {
  const m = line.match(SCHOOL_GROUPS.EXCEPT);
  const base = m ? line.slice(0, m.index) : line;
  const std = base.match(SCHOOL_GROUPS.STANDARD);
  let keys = [], block = '';
  if (std) {
    block = std[2] ? blockName_(std[2]) : '';
    if (std[2] && !block) return [];
    keys = (/^schools$/i.test(std[1]) ? DIRECTORY_SCHOOL_GROUPS : [std[1].toUpperCase()]).map(function(k) { return k + ':' + (block || '*'); });
  } else if (SCHOOL_GROUPS.OWN.test(base)) {   // without its group it is for nobody, never for the whole block
    const same = savedGroups_().filter(function(g) { return plainName_(g.line) === plainName_(base); });
    const g = same.find(function(x) { return !x.deleted; }) || same.pop();
    if (!g) return [];
    block = g.office.split(':')[1] || '';
    keys = g.schools.map(function(u) { return 'SCHOOL:' + u; });
  } else return null;
  if (!m) return keys;
  const schools = groupSchools_(block), out = [];
  const known = m[1].split(',').every(function(name) {
    const code = name.match(/\b\d{11}\b/);
    const hits = schools.filter(function(s) { return code ? s.udise === code[0] : plainName_(s.name) === plainName_(name); });
    if (hits.length === 1) out.push(hits[0].udise);
    return hits.length === 1;
  });
  if (!known) return [];   // better nobody than a school that was taken out
  return std ? keys.concat(out.map(function(u) { return '-SCHOOL:' + u; })) : keys.filter(function(k) { return out.indexOf(k.slice(7)) === -1; });
}

/* ---------------- Forward ---------------- */

/**
 * Whether this person may forward a document: a function of its id. It must be signed and out. A block office
 * forwards what came to it, its own letters and what all users see. A DIET head without a role does not pass on
 * what a Publisher keeps private (Offices.gs, "Fixed rule"), except a letter that was issued.
 */
function forwardable_(me, scope, docs) {
  const waiting = waitingLetters_(), unsigned = unsignedLetters_(), issued = despatchByDoc_(), now = Date.now();
  return function(id) {
    const d = docs[id];
    if (!d || d.enclosureOf || !d.fileId || waiting[id] || unsigned[id] || d.status !== 'Published') return false;
    const out = issued[id] && issued[id].r[DC['Issued At']];
    const forAll = isAllUsers_(d.visibility) && (!d.fromMs || now >= d.fromMs) && (!d.untilMs || now <= d.untilMs);
    if (scope.office === OFFICE.DIET) return !!me.role || forAll || !!out || d.privateBy === OFFICE.BY_OFFICE;
    return forAll || d.office === scope.office || normaliseEmail_(d.uploadedBy) === me.email ||
      !!receivedBy_(me.email, d) || !!receivedByOffice_(scope.office, id);
  };
}

/** Puts a letter in the lists of more schools. payload: { documentId, to: [lines as the groups write them, or a block office] }. */
function forwardLetter(payload) {
  const me = letterUser_(), scope = requireGroupScope_(me);
  payload = payload || {};
  const id = docOfKey_(payload.documentId), docs = documentsById_(), d = docs[id];
  if (!d) throw new Error('That document no longer exists.');
  checkApproved_(id, d.enclosureOf);
  if (!forwardable_(me, scope, docs)(id) || !fileAccess_(me, d.fileId)) throw new Error('You cannot forward this document.');
  const lines = (Array.isArray(payload.to) ? payload.to : []).map(function(x) { return clean_(x, 4000); }).filter(Boolean);
  const read = officesIn_(lines);
  if (!read.keys.length || read.others.length) throw new Error('Choose the schools again.');
  if (scope.block) {
    const own = {};
    groupSchools_(scope.block).forEach(function(s) { own['SCHOOL:' + s.udise] = true; });
    if (!read.keys.every(function(k) { return /^-?SCHOOL:/.test(k) ? own[k.replace('-', '')] : k.split(':')[1] === scope.block; })) {
      throw new Error('You can only forward letters to the schools and offices of ' + scope.block + ' block.');
    }
  }
  withScriptLock_(function() {
    const sh = ensureSheet_(db_(), RECEIVED.SHEET, RECEIVED.HEADERS);
    ensureReceivedHeaders_(sh);
    appendTextRow_(sh, [id, new Date(), me.email, read.keys.join(', '), scope.office]);
    audit_(me.email, 'LETTER_FORWARDED', id, scope.office + ' | ' + read.keys.join(', '));
  });
  RECEIVED_MEMO_ = null;
  return { message: 'The letter is now on the website for: ' + officeKeysText_(read.keys).join(', ') + '.' };
}
