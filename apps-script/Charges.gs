/**
 * DIET Chamba WebSite - one person with two charges (user, 27 Dec 2026)
 *
 * The Principal of the school at the block headquarters is also the Block Project Officer of that
 * block: one person, one row in the Staff sheet, two offices. The row stays in the school's group;
 * column N "Second Charge" holds the other office, BPO:<block>. Only an administrator writes it
 * (setBlockCharge). Like "Office Head Of" it counts only while it still fits the row: the person heads
 * their school, and the school is in that block.
 *
 * What the second charge gives:
 *  - the letters written to the block office (Received.gs), which they assign to the staff of the
 *    block office, reply to and close. Everything of the school stays as it was;
 *  - the documents shared with the group BPOs, and with "BPOs heads".
 *
 * The staff of the block office and the teachers of that school work for both charges: a letter of either
 * office can be assigned to any of them (assigneesFor_).
 *
 * The letters are never mixed: one that came to both offices is there twice, each with its own status.
 * On the page the one of the second charge has the id "<document id>@BPO:<block>"
 * (docKey_); the server takes the office from it (assignerOn_).
 */

/** The second charge of a person of getPeople_, 'BPO:<block>', or ''. */
function secondCharge_(p) {
  if (!p || !p.charge || p.role || DIRECTORY_SCHOOL_GROUPS.indexOf(p.group) === -1 || p.charge !== 'BPO:' + blockName_(p.block)) return '';
  const by = assignerFor_(p.email);
  return by && by.udise ? p.charge : '';
}

let CHARGES_ = {};
/** Every office this person assigns letters in, as assignerFor_ gives it, their own one first. */
function chargesOf_(email) {
  email = normaliseEmail_(email);
  if (Object.prototype.hasOwnProperty.call(CHARGES_, email)) return CHARGES_[email];
  const by = assignerFor_(email);
  const office = by && by.udise ? secondCharge_(getPeople_().find(function(p) { return p.email === email; })) : '';
  return CHARGES_[email] = !by ? [] : office ? [by, { mode: 'school', any: true, udise: '', office: office }] : [by];
}

/** The office of theirs in which this person deals with an item, as assignerFor_ gives it, or null. */
function chargeOfItem_(email, r) {
  const office = itemOffice_(r);
  return chargesOf_(email).find(function(by) { return by.office === office; }) || null;
}

/** The document's id on this person's pages, for a letter dealt with in that office. */
function docKey_(email, docId, office) {
  const second = chargesOf_(email)[1];
  return second && second.office === office ? docId + '@' + office : String(docId);
}

/** The document id of a docKey_. */
function docOfKey_(key) { return String(key || '').split('@')[0]; }

/** Who assigns the document with this docKey_: as requireAssigner_, in the office that the key names. */
function assignerOn_(me, key) {
  const by = requireAssigner_(me);
  const office = String(key || '').split('@')[1];
  if (!office) return by;
  const charge = chargesOf_(me.email).find(function(c) { return c.office === office; });
  if (!charge) throw new Error('You no longer have the charge of the ' + officeName_(office) + '. Reload the page.');
  return charge;
}

/** The person who has this block office as their second charge (one of getPeople_), or undefined. */
function chargeHolder_(office) {
  return getPeople_().find(function(p) { return p.charge === office && secondCharge_(p) === office; });
}

/**
 * The person's own copy of the documents list: the letters that came to the office of their second charge
 * stand by themselves, and each received letter says for which office (d.charge). Changes nothing for others.
 * byId: every document. shown: { id: true } of the documents that they may see without the second charge.
 */
function splitCharges_(email, documents, byId, shown) {
  const charges = chargesOf_(email);
  if (charges.length < 2) return documents;
  const second = charges[1].office;
  const trails = readerTrails_(byId, function(d) { return canSeeDoc_({ email: email, isManager: false }, d); }, email, second).trails;
  const out = [];
  documents.forEach(function(d) {
    const got = !byId[d.id].enclosureOf && receivedBy_(email, byId[d.id], second);
    if (got) {
      const copy = asReceived_(Object.assign({}, d), byId[d.id], got);
      delete copy.toCharge;
      delete copy.trail;
      if (trails[d.id]) copy.trail = trails[d.id];
      copy.id = docKey_(email, d.id, second);
      copy.charge = officeName_(second);
      out.push(copy);
    }
    delete d.toCharge;
    if (d.received) d.charge = officeName_(charges[0].office);
    if (!got || shown[d.id]) out.push(d);
  });
  return out;
}

/** Administrators: gives the head of a school the block project office of their block too, or ends it. */
function setBlockCharge(email, on) {
  const actor = requireRole_(['Administrator']).email;
  email = normaliseEmail_(email);
  const p = getPeople_().find(function(x) { return x.email === email; });
  if (!p) throw new Error('Person not found. Refresh the page and try again.');
  const who = p.name || email;
  let office = '';
  if (on) {
    if (noEmail_(email)) throw new Error('Add the email of this head first.');
    if (!schoolHead_(email)) throw new Error(who + ' is not the head of a school. Press "Make Office Head" first, in the group of their school.');
    const block = blockName_(p.block);
    if (!block) throw new Error('Choose their block in Edit details first.');
    office = 'BPO:' + block;
    const now = chargeHolder_(office) || officeStaff_(office).find(function(x) { return x.head; });
    if (now && now.email !== email) throw new Error((now.name || now.email) + ' already has the ' + officeName_(office) + '. End that first.');
  }
  withScriptLock_(function() {
    const sh = peopleSheet_();
    const m = memberMap_()[email];
    if (!m) throw new Error('Person not found. Refresh the page and try again.');
    if (!on) office = m.charge;
    sh.getRange(m.row, PC.charge).setNumberFormat('@').setValue(on ? office : '');
    audit_(actor, on ? 'BLOCK_CHARGE_ON' : 'BLOCK_CHARGE_OFF', email, office);
  });
  officeForget_();
  refreshAccessListQuietly_();
  shareWithHeadsNow_();
  return { message: on ? who + ' is now also the Block Project Officer of ' + office.slice(4) + '.'
    : who + ' is no longer the Block Project Officer.' };
}
