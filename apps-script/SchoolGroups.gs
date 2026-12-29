/**
 * DIET Chamba WebSite - ready-made groups of schools in "Send to" and "Copy to", and Forward (user, 29 Dec 2026)
 *
 * A BPO or BEEO writes to all schools of the block, to its GPS, GMS, GHS or GSSS only, or to some schools again
 * and again. The groups fill themselves from the Staff sheet (which has the DEO directory in it), so a school or
 * head that changes there changes here too. In the letter a group is ONE line:
 *   All Heads of GPS, Education Block Tissa          All Heads of Schools, Education Block Tissa
 *   All Heads of GMS / CGPS / GPS, Education Block Tissa          (a BEEO: user, 29 Dec 2026)
 *   All Heads of GPS, District Chamba                (DIET: all blocks)
 *   All Heads of Schools in the Cluster GSSS Karian, Education Block Tissa   (the GSSS and every school under it)
 *   All Heads of GPS under GSSS Karian, Education Block Tissa                (only the schools below it)
 *   Heads of the Schools in the Group Cluster Bairagarh, Education Block Tissa      (a group of the office's own)
 * with "(except GPS A, GPS B)" at its end for schools that were taken out. groupKeys_ reads exactly these lines
 * back when the signed copy is here (Received.gs), so the words must stay the same as in SchoolGroupsUi.html.
 *
 * A block has clusters (user, 29 Dec 2026): a GSSS is the cluster school of its GHS, GMS, CGPS and GPS (a GPS is not
 * under a CGPS: user, later that day). Staff has the cluster school in "Reports To".
 *
 * Some schools are PM SHRI or CBSE schools too (user, 29 Dec 2026): marks on a school that keeps its own type. A
 * school that is in two groups gets the letter once. A KGBV is a hostel attached to
 * a school: a letter for it goes to the head of that school, with a copy to its Warden, who is not one of "all schools" or of a cluster.
 *   All Heads of PM SHRI Schools, District Chamba
 *   All Heads of Schools with KGBV, Education Block Tissa         All Wardens of KGBV, Education Block Tissa   (Copy to)
 *
 * Who has them: everybody who writes for a BPO or BEEO office, for its own block only; the head of a GSSS,
 * for the schools under it; and DIET's heads, Publishers and Administrators, for any block or all.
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
  STANDARD: /^All Heads of (Schools|GMS \/ CGPS \/ GPS|GSSS|GHS|GMS|CGPS|GPS)(?: (in the Cluster|under) ([^,]+))?, (?:Education Block (.+)|District Chamba)$/i,
  MARK_LINE: /^All (Heads of PM SHRI Schools|Heads of CBSE Schools|Heads of Schools with KGBV|Wardens of KGBV), (?:Education Block (.+)|District Chamba)$/i,
  MARKS: { PMSHRI: 'PM SHRI schools', CBSE: 'CBSE schools', KGBVSCHOOL: 'schools with a KGBV hostel' },   // in messages
  TYPES: ['GSSS', 'GHS', 'GMS', 'CGPS', 'GPS'],   // "all schools"
  BELOW: { GSSS: ['GHS', 'GMS', 'CGPS', 'GPS'] },   // who can come under a school
  OWN: /\bSchools in the Group\b/i,
  EXCEPT: /\s*\(except ([^()]*)\)$/i
};

/* ---------------- who has groups ---------------- */

/** The office a person sends to groups of schools for: { office, block ('' = every block), top (only the schools under this one, of groupSchools_) }, or null. */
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
  if (office) return { office: office, block: office.split(':')[1] };
  const top = by && by.udise && groupSchools_('').find(function(s) { return s.udise === by.udise; });
  return top && top.block && SCHOOL_GROUPS.BELOW[top.kind] ? { office: by.office, block: top.block, top: top } : null;
}

function requireGroupScope_(me) {
  const scope = groupScope_(me.email);
  if (!scope) throw new Error('Only a BPO or BEEO office, the head of a GSSS, and the heads and Publishers of DIET can send to groups of schools.');
  return scope;
}

/* ---------------- the schools ---------------- */

/** The person who gets the letters of a school or block office: its head; in an office without one, whoever has no designation (assignerFor_). */
function officeContact_(office) {
  return outsideHead_(office) || officeStaff_(office).find(function(p) { return !p.designation; }) || null;
}

/** { udise: the UDISE code of the school directly above it }. */
function schoolsAbove_() {
  const up = {};
  getPeople_().forEach(function(p) {
    if (p.group === WARDENS && udiseKey_(p.udise)) { up[hostelKey_(p.udise).slice(7)] = udiseKey_(p.udise); return; }   // a hostel: its school
    const own = udiseKey_(p.udise), above = udiseKey_(p.parent);
    if (own && above && above !== own && DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) !== -1) up[own] = above;
  });
  return up;
}

/** { udise: its marks, ['PMSHRI', 'KGBVSCHOOL'] }. KGBVSCHOOL: a KGBV hostel is attached to it. */
function schoolMarks_() {
  const out = {};
  getPeople_().forEach(function(p) {
    const u = udiseKey_(p.udise);
    if (u) (p.group === WARDENS ? ['KGBV'] : p.marks || []).forEach(function(m) { m = m === 'KGBV' ? 'KGBVSCHOOL' : String(m).replace(/\s/g, '').toUpperCase(); out[u] = out[u] || []; if (SCHOOL_GROUPS.MARKS[m] && out[u].indexOf(m) === -1) out[u].push(m); });
  });
  return out;
}

/** The groups a school is in: every GPS, those of its block, those in its cluster; and the same for its marks. */
function groupKeysOf_(udise, kind, block) {
  if (kind === WARDENS) kind = 'KGBV';
  const places = ['*'].concat(block || [], udise, chainAbove_(udise, schoolsAbove_()));
  return [].concat.apply([], [kind].concat(schoolMarks_()[udise] || []).map(function(k) { return places.map(function(of) { return k + ':' + of; }); }));
}

/** The schools above this one, the nearest first: [its GSSS]. up: of schoolsAbove_. */
function chainAbove_(udise, up) {
  const out = [];
  for (let u = up[udise]; u && u !== udise && out.indexOf(u) === -1; u = up[u]) out.push(u);
  return out;
}

/** One school as a recipient; with its code where officesOfLine_ (Received.gs) would find another one by the name too. all: of schoolsInStaff_. */
function oneSchoolLine_(s, all) {
  const post = { GSSS: 'Principal', GHS: 'Head Master', GMS: 'Incharge', CGPS: 'Centre Head Teacher', GPS: 'Head Teacher', KGBV: 'Warden' }[s.kind];
  const name = ' ' + plainName_(s.name);
  all = all.filter(function(x) { return isHostel_(x.udise) === isHostel_(s.udise); });
  const sure = all.some(function(x) { return x.udise === s.udise && x.name === name.slice(1); }) &&
    !all.some(function(x) { return x.udise !== s.udise && x.name && name.endsWith(' ' + x.name); });
  return 'The ' + post + ', ' + s.name + (sure ? '' : ' ' + s.udise) + ', Education Block ' + s.block;
}

/** The schools a person's groups are made of. */
function scopeSchools_(scope) {
  const all = groupSchools_(scope.block);
  if (!scope.top) return all;
  const up = schoolsAbove_();
  return all.filter(function(s) { return chainAbove_(s.udise, up).indexOf(scope.top.udise) !== -1; });
}

/**
 * Every school in Staff with a UDISE code: [{ udise, kind, block, name, ref, up, marks, head, post, email, mobile, signIn, contact }]. block: '' for all.
 * signIn: its head has an email here. Without one, email is the school's own address (contact), to write to.
 * ref: the name as the lines have it, with the code where another school of the block has the same name. up: the school directly above.
 */
function groupSchools_(block) {
  const people = {}, seen = {}, up = schoolsAbove_(), marks = schoolMarks_(), same = {}, hostels = hostelNames_(), kinds = DIRECTORY_SCHOOL_GROUPS.concat('KGBV');
  getPeople_().forEach(function(p) { people[p.email] = p; });
  Object.keys(people).forEach(function(e) {
    const p = people[e], office = officeKeyOf_(p);
    if (!/^SCHOOL:/.test(office)) return;
    const s = seen[office] = seen[office] || { udise: office.slice(7), kind: p.group, block: '', name: '', head: '', post: '', email: '', mobile: '', contact: '' };
    s.block = s.block || blockName_(p.block);
    s.name = s.name || p.school;
    s.contact = s.contact || p.contact;
    if (noEmail_(p.email)) s.kept = p;
  });
  return Object.keys(seen).map(function(office) {
    const s = seen[office], head = officeContact_(office), p = head ? people[head.email] : s.kept;
    s.signIn = !!head;
    if (p) Object.assign(s, { kind: p.group, block: blockName_(p.block) || s.block, name: p.school || s.name, head: p.name || (head ? p.email : ''), post: p.designation, email: head ? p.email : '', mobile: p.mobile });
    s.email = s.email || s.contact;
    delete s.kept;
    if (isHostel_(office)) Object.assign(s, { kind: 'KGBV', name: hostels[office] });
    s.name = printedName_(s.name || head && p.name || 'School ' + s.udise);
    s.up = up[s.udise] || '';
    s.marks = marks[s.udise] || [];
    const k = s.block + '|' + plainName_(s.name);
    same[k] = (same[k] || 0) + 1;
    return s;
  }).map(function(s) { return Object.assign(s, { ref: same[s.block + '|' + plainName_(s.name)] > 1 ? s.name + ' ' + s.udise : s.name }); })
    .filter(function(s) { return !block || s.block === block; })
    .sort(function(a, b) { return kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name); });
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
  let names = null;
  const nameOf = function(office) {   // read only when a school has groups
    if (!/^SCHOOL:/.test(office)) return '';
    if (!names) { names = {}; groupSchools_('').forEach(function(s) { names['SCHOOL:' + s.udise] = s; }); }
    return names[office] ? names[office].ref + ', Education Block ' + names[office].block : office;
  };
  return rows.map(function(r, i) {
    return { row: i + 2, id: String(r[0]), office: String(r[1]), name: String(r[2]), schools: String(r[3]).split(',').map(udiseKey_).filter(Boolean),
      line: ownGroupLine_(String(r[1]), String(r[2]), nameOf(String(r[1]))), deleted: !!r[6] };
  }).filter(function(g) { return g.id; });
}

/** school: of a group that a GSSS made, its name and block. */
function ownGroupLine_(office, name, school) {
  if (school) return 'Heads of the Schools in the Group ' + name + ' of ' + school;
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
  scopeSchools_(scope).forEach(function(s) { there[s.udise] = true; });
  const schools = (Array.isArray(payload.schools) ? payload.schools : []).map(udiseKey_)
    .filter(function(u, i, all) { return there[u] && all.indexOf(u) === i; });
  if (!schools.length) throw new Error('Tick the schools of the group.');
  if (schools.length > SCHOOL_GROUPS.MAX_SCHOOLS) throw new Error('At most ' + SCHOOL_GROUPS.MAX_SCHOOLS + ' schools in one group.');
  let id = String(payload.id || '');
  withScriptLock_(function() {
    const live = savedGroups_().filter(function(g) { return !g.deleted; });
    const old = id ? live.find(function(g) { return g.id === id && g.office === scope.office; }) : null;
    if (id && !old) throw new Error('This group is not there any more. Reload the page.');
    const same = plainName_(ownGroupLine_(scope.office, name, scope.top ? scope.top.ref + ', Education Block ' + scope.top.block : ''));
    if (live.some(function(g) { return g !== old && plainName_(g.line) === same; })) throw new Error('There is already a group with this name in ' + (scope.top ? 'your school' : scope.block ? 'your block' : 'DIET') + '. Choose another name.');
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
 * With the letters: { office, block, top: { udise, kind, name, ref }, own, docs (ids that can be forwarded) or not (those that cannot, for DIET), sign }, or null.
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
    if (scope.top) out.top = { udise: scope.top.udise, kind: scope.top.kind, name: scope.top.name, ref: scope.top.ref };
    if (scope.block) out.docs = ids.filter(may); else out.not = ids.filter(function(id) { return !docs[id].enclosureOf && !may(id); });
    return out;
  } catch (e) {
    console.warn('School groups not read: ' + e.message);
    return null;
  }
}

/** The schools and block offices of the person's groups, with whom to write to: { schools, offices: [{ key, name, head, email, mobile }], own }. For a school also those above it, with their line. */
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
    const all = scope.block ? schoolsInStaff_() : [];
    if (scope.top) chainAbove_(scope.top.udise, schoolsAbove_()).forEach(function(u) {
      const s = groupSchools_(scope.block).find(function(x) { return x.udise === u; });
      if (s) offices.push({ key: 'SCHOOL:' + u, name: s.name, head: s.head, email: s.email, mobile: s.mobile,
        line: oneSchoolLine_(s, all) });
    });
    const schools = scopeSchools_(scope);
    if (scope.block) schools.forEach(function(s) { s.line = oneSchoolLine_(s, all); });
    return { schools: schools, offices: offices, own: ownGroupsForClient_(scope.office) };
  });
}

/* ---------------- a line of "To" or "Copy to" ---------------- */

/** The office keys of a line that a group wrote; null when it is no such line. "-SCHOOL:<udise>": all of the group but this one. */
function groupKeys_(line) {
  const m = line.match(SCHOOL_GROUPS.EXCEPT);
  const base = m ? line.slice(0, m.index) : line;
  const std = base.match(SCHOOL_GROUPS.STANDARD);
  const mark = base.match(SCHOOL_GROUPS.MARK_LINE);
  let keys = [], block = '';
  if (mark) {
    block = mark[2] ? blockName_(mark[2]) : '';
    if (mark[2] && !block) return [];
    keys = [(/^wardens/i.test(mark[1]) ? 'KGBV' : /kgbv/i.test(mark[1]) ? 'KGBVSCHOOL' : /cbse/i.test(mark[1]) ? 'CBSE' : 'PMSHRI') + ':' + (block || '*')];
  } else if (std) {
    block = std[4] ? blockName_(std[4]) : '';
    if (std[4] && !block) return [];
    let of = block || '*', kinds = SCHOOL_GROUPS.TYPES;
    if (std[3]) {   // under one GSSS
      const tops = groupSchools_(block).filter(function(s) { return block && SCHOOL_GROUPS.BELOW[s.kind] && plainName_(s.ref) === plainName_(std[3]); });
      if (tops.length !== 1) return [];
      of = tops[0].udise;
      kinds = (/^in/i.test(std[2]) ? [tops[0].kind] : []).concat(SCHOOL_GROUPS.BELOW[tops[0].kind]);
    }
    keys = (/^schools$/i.test(std[1]) ? kinds : kinds.filter(function(k) { return std[1].toUpperCase().split(' / ').indexOf(k) !== -1; })).map(function(k) { return k + ':' + of; });
  } else if (SCHOOL_GROUPS.OWN.test(base)) {   // without its group it is for nobody, never for the whole block
    const same = savedGroups_().filter(function(g) { return plainName_(g.line) === plainName_(base); });
    const g = same.find(function(x) { return !x.deleted; }) || same.pop();
    if (!g) return [];
    block = g.office.split(':')[1] || '';
    if (/^SCHOOL:/.test(g.office)) block = (groupSchools_('').find(function(s) { return 'SCHOOL:' + s.udise === g.office; }) || {}).block || '';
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
  return std || mark ? keys.concat(out.map(function(u) { return '-SCHOOL:' + u; })) : keys.filter(function(k) { return out.indexOf(k.slice(7)) === -1; });
}

/* ---------------- Forward ---------------- */

/**
 * Whether this person may forward a document: a function of its id. It must be signed and out. A block office
 * forwards what came to it, its own letters and what all users see. A DIET head without a role does not pass on
 * what a Publisher keeps private (Offices.gs, "Fixed rule"), except a letter that was issued.
 */
function forwardable_(me, scope, docs) {
  const keys = officeReceives_(scope.office), waiting = waitingLetters_(), unsigned = unsignedLetters_(), issued = despatchByDoc_(), now = Date.now();
  return function(id) {
    const d = docs[id];
    if (!d || d.enclosureOf || !d.fileId || waiting[id] || unsigned[id] || d.status !== 'Published') return false;
    const out = issued[id] && issued[id].r[DC['Issued At']];
    const forAll = isAllUsers_(d.visibility) && (!d.fromMs || now >= d.fromMs) && (!d.untilMs || now <= d.untilMs);
    if (scope.office === OFFICE.DIET) return !!me.role || forAll || !!out || d.privateBy === OFFICE.BY_OFFICE;
    return forAll || d.office === scope.office || normaliseEmail_(d.uploadedBy) === me.email ||
      !!receivedBy_(me.email, d) || !!deliveryTo_(id, keys);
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
    const own = {};   // UDISE codes
    scopeSchools_(scope).forEach(function(s) { own[s.udise] = true; });
    const above = scope.top ? chainAbove_(scope.top.udise, schoolsAbove_()) : [];
    if (!read.keys.every(function(k) {
      const kind = k.split(':')[0], of = k.split(':')[1];
      if (/^-?SCHOOL$/.test(kind)) return own[of] || above.indexOf(of) !== -1;
      if (DIRECTORY_SCHOOL_GROUPS.indexOf(kind) === -1 && (scope.top || !SCHOOL_GROUPS.MARKS[kind])) return of === scope.block;   // BPO, BEEO
      return own[of] || (scope.top ? of === scope.top.udise : of === scope.block);
    })) {
      throw new Error('You can only forward letters to the schools ' + (scope.top ? 'under ' + scope.top.name + ' and the offices above it.' : 'and offices of ' + scope.block + ' block.'));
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
