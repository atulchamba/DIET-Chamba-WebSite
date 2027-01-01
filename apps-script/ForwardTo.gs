/**
 * DIET Chamba WebSite - Forward fills in the emails by itself (user, 1 Jan 2027)
 *
 * The addressees of a letter in "To" and those of its "Copy to" in "Copy to", with the emails from Staff. The
 * person can change both before Gmail opens. A block office or cluster school gets only the offices and schools
 * that it can forward to, and the heads of DIET; the others are counted in outside.
 */

/** "To" and "Copy to" of a letter: { to, copy (texts), keys (offices that had it in copy, when the words are not kept) }. */
function letterTexts_(id, d) {
  const rows = receivedRows_().filter(function(r) { return String(r[0]) === id && !r[4]; }), row = rows[0];
  if (row && (row[5] || row[6])) return { to: String(row[5] || ''), copy: String(row[6] || ''), keys: [] };
  const src = letterSourceFor_(id), p = src && src.p;
  if (p && p.language !== 'Hindi') return { to: p.to || '', copy: p.copyTo || '', keys: [] };
  // From before the two columns: who got the letter and is not in "Addressed To" had a copy.
  const to = String(d.addressedTo || ''), had = row ? String(row[3]).split(',').map(function(k) { return k.trim(); }).filter(Boolean) : [];
  const inTo = had.length ? officesIn_([to]).keys : [];
  return { to: to, copy: '', keys: had.filter(function(k) { return inTo.indexOf(k) === -1; }) };
}

/** The offices and schools behind keys of "Letters Received": [{ key, block, name, email }]. */
function keyContacts_(keys) {
  const has = {};
  keys.forEach(function(k) { has[k] = true; });
  const people = getPeople_(), out = [];
  const mail = function(p) { return !p ? '' : noEmail_(p.email) ? p.contact || '' : p.email; };
  keys.forEach(function(k) {
    const kind = k.split(':')[0], block = k.slice(kind.length + 1);
    if (kind === 'DEO') people.filter(function(p) { return p.group === 'DEOs' && blockName_(p.block) === block; })
      .forEach(function(p) { out.push({ key: k, block: block, name: p.name || 'DEO ' + block, email: mail(p) }); });
    if (kind !== 'BPO' && kind !== 'BEEO') return;
    const head = officeContact_(k), p = head && people.find(function(x) { return x.email === head.email; });
    out.push({ key: k, block: block, name: kind + ' ' + block, email: mail(p) });
  });
  if (keys.some(function(k) { return !/^-|^(BPO|BEEO|DEO):/.test(k); })) groupSchools_('').forEach(function(s) {
    const own = 'SCHOOL:' + s.udise;
    if (!has[own] && (has['-' + own] || !groupKeysOf_(s.udise, s.kind, s.block).some(function(k) { return has[k]; }))) return;
    out.push({ key: own, block: s.block, name: s.name, email: s.email });
  });
  return out;
}

/** A recipient who is no office of a block: a head of DIET, somebody in Staff by the full name, or an email that is written there. [{ name, email, diet }] */
function lineContacts_(line) {
  const written = line.match(/[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+/g);
  if (written) return written.map(function(x) { return { name: x, email: normaliseEmail_(x) }; });
  const post = /\bDPO\b|District Project Officer/i.test(line) ? 'DPO' : /^(?:the\s+)?principal\b/i.test(line) && /\bDIET\b|District Institute of Education/i.test(line) ? 'DIET' : '';
  if (post) return signatories_(post).slice(0, 1).map(function(p) { return { name: line, email: p.email, diet: true }; });
  const bare = function(v) { return plainName_(v).replace(/^(?:(?:sh|shri|smt|ms|mr|mrs|dr|miss|kumari)\s+)+/, ''); };
  const parts = line.split(',').map(bare).filter(function(x) { return x.indexOf(' ') !== -1; });
  const hits = getPeople_().filter(function(p) { return p.name && !noEmail_(p.email) && parts.indexOf(bare(p.name)) !== -1; });
  return hits.length === 1 ? [{ name: hits[0].name, email: hits[0].email }] : [];
}

/** For the window of Forward: { to, copy: each { people: [{ name, email }], none: [names without an email here] }, outside }. */
function getForwardTo(documentId) {
  return withSnapshot_(function() {
    const me = letterUser_(), scope = requireGroupScope_(me);
    const id = docOfKey_(documentId), docs = documentsById_(), d = docs[id];
    if (!d) throw new Error('That document no longer exists.');
    if (!forwardable_(me, scope, docs)(id) || !fileAccess_(me, d.fileId)) throw new Error('You cannot forward this document.');
    const own = {}, above = scope.top ? chainAbove_(scope.top.udise, schoolsAbove_()) : [];
    if (scope.block) scopeSchools_(scope).forEach(function(s) { own['SCHOOL:' + s.udise] = true; });
    above.forEach(function(u) { own['SCHOOL:' + u] = true; });
    const reach = function(c) { return !scope.block || (/^SCHOOL:/.test(c.key) ? own[c.key] : c.block === scope.block); };
    const seen = {};
    seen[me.email] = true;
    let outside = 0;
    const list = function(text, keys) {
      const read = officesIn_([text]), all = read.keys.concat(keys).filter(function(k, n, a) { return a.indexOf(k) === n; }), out = { people: [], none: [] };
      const add = function(c) {
        if (!c.email || !isValidEmail_(c.email)) { out.none.push(c.name); return; }
        if (seen[c.email]) return;
        seen[c.email] = true;
        out.people.push({ name: c.name, email: c.email });
      };
      keyContacts_(all).forEach(function(c) { if (c.key === scope.office) return; if (reach(c)) add(c); else outside++; });
      read.others.forEach(function(line) {
        const found = lineContacts_(line).filter(function(c) { return !scope.block || c.diet; });
        if (found.length) found.forEach(add); else out.none.push(line);
      });
      return out;
    };
    const t = letterTexts_(id, d);
    return { to: list(t.to, []), copy: list(t.copy, t.keys), outside: outside };
  });
}
