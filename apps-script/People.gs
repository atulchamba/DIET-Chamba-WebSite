/**
 * DIET Chamba WebSite - one list of people (user, 19 Dec 2026)
 *
 * The Staff sheet is the one list of everyone who can sign in, one row per person:
 *   A Email | B Role | C Added At | D Name | E Group | F Source | G Block
 *  - Role: Uploader, Publisher or Administrator (a "manager"), or blank.
 *  - Group: Staff, DEOs, BPOs, BEEOs, GSSS, GHS, GMS or GPS, or blank.
 *  - Source: "Interventions" (a coordinator, kept in step with the Interventions sheet),
 *    "Directory" (entered by a DEO in the DEO directory) or blank (added by an administrator).
 * A person has a role, a group, or both. The old Members sheet is merged into this sheet once,
 * the first time the website changes a person (or within 15 minutes), and is then renamed
 * "Members (old)". Until then everything reads the Members sheet as before.
 */

const PEOPLE_HEADERS = ['Email', 'Role', 'Added At', 'Name', 'Group', 'Source', 'Block'];
const PC = { email: 1, role: 2, added: 3, name: 4, group: 5, source: 6, block: 7 };   // Staff sheet columns
const STAFF_MERGED_PROP = 'STAFF_MERGED';
const OLD_MEMBERS_NAME = 'Members (old)';

function staffMerged_() {
  return PropertiesService.getScriptProperties().getProperty(STAFF_MERGED_PROP) === '1';
}

/** The Staff sheet, with its people columns, merged with Members. The caller holds the script lock. */
function peopleSheet_() {
  const ss = db_();
  const sh = ensureSheet_(ss, APP.STAFF, PEOPLE_HEADERS);
  ensurePeopleHeaders_(sh);
  if (!staffMerged_()) mergeMembersIntoStaff_(sh);
  return sh;
}

function ensurePeopleHeaders_(sh) {
  const n = PEOPLE_HEADERS.length;
  if (sh.getMaxColumns() < n) sh.insertColumnsAfter(sh.getMaxColumns(), n - sh.getMaxColumns());
  const head = sh.getRange(1, 1, 1, n);
  const v = head.getValues()[0];
  if (v.some(function(x, i) { return String(x || '').trim() !== PEOPLE_HEADERS[i]; })) {
    head.setValues([PEOPLE_HEADERS.map(function(h, i) { return String(v[i] || '').trim() || h; })]);
    sh.getRange(1, 1, 1, n).setFontWeight('bold');
  }
}

/**
 * Once: copies every row of the Members sheet into the Staff sheet (the same person's row if they
 * are a manager, else a new row with the coordinator's name when known), then renames Members.
 * The caller holds the script lock.
 */
function mergeMembersIntoStaff_(sh) {
  const ss = db_();
  const msh = ss.getSheetByName(APP.MEMBERS);
  let copied = 0;
  if (msh && msh.getLastRow() >= 2) {
    const names = {};
    try {
      getInterventions_().forEach(function(i) {
        const e = normaliseEmail_(i.email);
        if (e && i.coordinator && !names[e]) names[e] = String(i.coordinator).trim();
      });
    } catch (e) { /* names are only a help */ }
    const last = sh.getLastRow();
    const rows = last >= 2 ? sh.getRange(2, 1, last - 1, PEOPLE_HEADERS.length).getValues() : [];
    const at = {};
    rows.forEach(function(r, i) { const e = normaliseEmail_(r[0]); if (e && at[e] === undefined) at[e] = i + 2; });
    msh.getRange(2, 1, msh.getLastRow() - 1, Math.min(5, msh.getMaxColumns())).getValues().forEach(function(r) {
      const e = normaliseEmail_(r[0]);
      if (!e || at[e] === -1) return;
      const g0 = String(r[2] || '').trim();
      const g = APP.GROUPS.indexOf(g0) !== -1 ? g0 : 'Staff';   // older rows have no group: Staff
      const tail = [g, String(r[3] || '').trim(), String(r[4] || '').trim()];
      if (at[e] !== undefined) {
        const row = at[e];
        if (!String(sh.getRange(row, PC.group).getValue() || '').trim()) {
          const range = sh.getRange(row, PC.group, 1, 3);
          range.setNumberFormat('@');
          range.setValues([tail]);
        }
      } else {
        const added = r[1] instanceof Date ? r[1] : (String(r[1] || '').trim() || new Date());
        appendTextRow_(sh, [e, '', added, names[e] || ''].concat(tail));
      }
      at[e] = -1;
      copied++;
    });
  }
  if (msh) {
    try {
      const old = ss.getSheetByName(OLD_MEMBERS_NAME);
      msh.setName(old ? OLD_MEMBERS_NAME + ' ' + Date.now() : OLD_MEMBERS_NAME);
    } catch (e) { console.warn('Members sheet not renamed: ' + e.message); }
  }
  PropertiesService.getScriptProperties().setProperty(STAFF_MERGED_PROP, '1');
  try { audit_('Website', 'MERGE_MEMBERS_INTO_STAFF', '', copied + ' row(s) copied'); } catch (e) { /* not critical */ }
}

/**
 * email -> { row, role, group, source, block, name } of the person rows (merged Staff sheet), or of
 * the old Members sheet (role '' there) before the merge. Reads only.
 */
function memberMap_() {
  const out = {};
  if (staffMerged_()) {
    const sh = db_().getSheetByName(APP.STAFF);
    if (!sh || sh.getLastRow() < 2) return out;
    const cols = Math.min(PEOPLE_HEADERS.length, sh.getMaxColumns());
    sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues().forEach(function(r, k) {
      const e = normaliseEmail_(r[0]);
      if (!e || out[e]) return;
      const g = String(r[4] || '').trim();
      const role = String(r[1] || '').trim();
      out[e] = {
        row: k + 2, role: APP.ROLES.indexOf(role) !== -1 ? role : '',
        group: APP.GROUPS.indexOf(g) !== -1 ? g : '',
        source: String(r[5] || '').trim(), block: String(r[6] || '').trim(), name: String(r[3] || '').trim()
      };
    });
    return out;
  }
  const msh = db_().getSheetByName(APP.MEMBERS);
  if (!msh || msh.getLastRow() < 2) return out;
  msh.getRange(2, 1, msh.getLastRow() - 1, Math.min(5, msh.getMaxColumns())).getValues().forEach(function(r, k) {
    const e = normaliseEmail_(r[0]);
    if (!e || out[e]) return;
    const g = String(r[2] || '').trim();
    out[e] = { row: k + 2, role: '', group: APP.GROUPS.indexOf(g) !== -1 ? g : 'Staff',
      source: String(r[3] || '').trim(), block: String(r[4] || '').trim(), name: '' };
  });
  return out;
}

/** Writes a person's group, source and block (merged Staff sheet). */
function setMemberCells_(sh, row, group, source, block) {
  const range = sh.getRange(row, PC.group, 1, 3);
  range.setNumberFormat('@');
  range.setValues([[group || '', source || '', block || '']]);
}

/** Takes a person out of their group: clears it when they are also a manager, else deletes the row. */
function dropMemberRow_(sh, row) {
  const role = String(sh.getRange(row, PC.role).getValue() || '').trim();
  if (APP.ROLES.indexOf(role) !== -1) setMemberCells_(sh, row, '', '', '');
  else sh.deleteRow(row);
}

/** Adds a person to a group: on their row when they have one, else on a new row. */
function putMemberRow_(sh, email, group, source, block, name) {
  const m = memberMap_()[normaliseEmail_(email)];
  if (m) {
    setMemberCells_(sh, m.row, group, source, block);
    if (name && !m.name) sh.getRange(m.row, PC.name).setNumberFormat('@').setValue(name);
  } else {
    appendTextRow_(sh, [normaliseEmail_(email), '', new Date(), name || '', group, source || '', block || '']);
  }
}

/* ------------------------------------------------------------------ */
/*  The "People" screen (Admin > Staff tab)                            */
/* ------------------------------------------------------------------ */

/** Everyone who can sign in, for administrators: [{ email, name, role, group, block, source }]. */
function getPeople_() {
  const names = peopleNames_();
  const map = memberMap_();
  // Before the merge the managers are only in the Staff sheet.
  if (!staffMerged_()) {
    getStaffList_().forEach(function(s) {
      const e = normaliseEmail_(s.email);
      if (!e) return;
      if (map[e]) { map[e].role = s.role; map[e].name = s.name; }
      else map[e] = { role: s.role, group: '', source: '', block: '', name: s.name };
    });
  }
  return Object.keys(map)
    .filter(function(e) { return map[e].role || map[e].group; })
    .map(function(e) {
      const m = map[e];
      return { email: e, name: m.name || names[e] || '', role: m.role, group: m.group, block: m.block, source: m.source };
    })
    .sort(function(a, b) {
      const rank = function(p) { return p.role ? APP.ROLES.length - APP.ROLES.indexOf(p.role) : 10; };
      return rank(a) - rank(b) || (a.name || a.email).toLowerCase().localeCompare((b.name || b.email).toLowerCase());
    });
}

/**
 * Administrators: one form for everyone. access = a role (Uploader, Publisher, Administrator)
 * or a group (Staff, DEOs, ...). Managers get the folder and database as before; others a group.
 */
function addPerson(email, access, name, block) {
  access = String(access || '').trim();
  if (APP.ROLES.indexOf(access) !== -1) return addAuthorisedStaff(email, access, name);
  return addMember(email, access, block, name);
}

/** Administrators: what an email can do on the website, in plain words. */
function checkAccess(email) {
  requireRole_(['Administrator']);
  email = normaliseEmail_(email);
  if (!isValidEmail_(email)) throw new Error('Enter a valid email.');
  const lines = [];
  const role = getStaffRole_(email);
  const m = memberMap_()[email];
  const access = getAccess_(email);
  if (role) lines.push('Manager (' + role + '): signs in to the administration area and sees every document.');
  if (m && m.group) {
    lines.push('In the ' + m.group + ' group' + (m.block ? ' (' + m.block + ' block)' : '') + ': ' +
      (m.group === 'Staff' ? 'signs in to the Staff area and sees the Restricted documents ticked for Staff.'
        : 'signs in to the Staff area and sees the Restricted documents ticked for ' + m.group + '.'));
    lines.push(m.source === INTERVENTIONS_SOURCE ? 'Added automatically: their email is in the Interventions sheet.'
      : m.source === DIRECTORY_SOURCE ? 'Added automatically from the DEO directory.' : 'Added by an administrator.');
  }
  if (access.letters) lines.push('Has a letter to act on, so can sign in for "My letters".');
  if (!lines.length) {
    const inIv = interventionEmails_()[email];
    lines.push('Cannot sign in: not in the Staff sheet and has no letter to act on.' +
      (inIv !== undefined ? ' Their email is in the Interventions sheet, so they will be added within 15 minutes.' : ''));
  } else if (!access.role && !access.groups.length && !access.letters) {
    lines.push('The sign-in list has not caught up yet: they can sign in within 15 minutes.');
  }
  return { email: email, canSignIn: !!(role || (m && m.group) || access.letters), lines: lines };
}

/** Administrators: ends all of a person's access (manager role and group). */
function removePerson(email) {
  requireRole_(['Administrator']);
  email = normaliseEmail_(email);
  const messages = [];
  if (getStaffRole_(email)) messages.push(removeAuthorisedStaff(email).message);
  const m = memberMap_()[email];
  if (m && m.group) messages.push(removeMember(email).message);
  if (!messages.length) throw new Error('Person not found. Refresh the page and try again.');
  return { message: messages.join(' ') };
}
