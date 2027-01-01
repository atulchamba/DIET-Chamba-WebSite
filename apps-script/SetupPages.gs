/**
 * DIET Chamba WebSite - the pages Schools, Staff, Blocks and offices, and Interventions (user, 31 Dec 2026)
 *
 * SetupUi.html shows them, in the Administration and in the Users' area. They work on the new sheets only
 * (Tables.gs). An Administrator has every block. A DEO has the schools, the staff and the two offices of their own block;
 * this file checks that for each change, whatever the page sends. A DEO never sets a role, never makes somebody
 * publish for an office, and does not touch DIET, another DEO, anybody who has a role, or the email of somebody who publishes.
 *
 * A person is saved here first, then Google Drive follows (accessFollows_): what a new person may open is shared by
 * shareNewPeople_ (ExcelUpload.gs), the same as after an upload.
 */

/** { email, admin, block } of somebody who may use these pages, or null. */
function setupPerson_(email) {
  if (!newSheets_() || !email) return null;
  const role = getStaffRole_(email);
  if (role) return role === 'Administrator' ? { email: email, admin: true, block: '' } : null;
  const m = memberMap_()[email];
  return m && m.group === 'DEOs' && m.block ? { email: email, admin: false, block: blockName_(m.block) } : null;
}

function setupUser_() {
  if (!newSheets_()) throw new Error('The new pages for schools and staff are not switched on yet.');
  const u = setupPerson_(normaliseEmail_(currentUser_()));
  if (!u) throw new Error('Only an Administrator, or the DEO of a block, can do this.');
  return u;
}

/* ---------------- what the pages show ---------------- */

function setupContext_(T) { return { T: T, schools: schoolsByCode_(T), open: openPostings_(T) }; }

function setupStaffRow_(s, c) {
  const at = c.open[s.id];
  return { id: s.id, name: s.name, mobile: s.mobile, email: s.email, role: s.role, drive: /^Not shared/.test(s.drive) ? s.drive : '',
    posts: at ? [at.main].concat(at.all.filter(function(p) { return p !== at.main; })).map(function(p) {
      return { office: p.office, designation: p.designation, head: p.head === TABLES.YES, publish: p.publish === TABLES.YES, from: p.from };
    }) : [],
    interventions: c.T.coordinators.filter(function(x) { return x.staff === s.id; }).map(function(x) { return [x.name, x.office]; }) };
}

function setupSchoolRow_(s) {
  return { udise: s.udise, name: s.name, type: s.type, block: s.block, cluster: s.cluster, pmshri: s.pmshri === TABLES.YES, cbse: s.cbse === TABLES.YES, kgbv: s.kgbv === TABLES.YES, kgbvName: s.kgbvName, email: s.email };
}

/** The block that an office belongs to; '' for DIET and for no office. */
function blockOfOffice_(office, schools) { return placeOfOffice_(office, schools).block; }

function setupSees_(u, s, c) {
  const at = c.open[s.id];
  if (u.admin) return !!(s.role || at);
  return !!at && at.all.some(function(p) { return blockOfOffice_(p.office, c.schools) === u.block; });
}

/** Everything these pages need, in one answer: { admin, block, blocks, schools, staff, interventions }. */
function getSetupData() {
  const u = setupUser_(), T = store_(false).T, c = setupContext_(T), hq = headquarters_();
  const by = {};   // the interventions of each person, once for all
  T.coordinators.forEach(function(x) { (by[x.staff] = by[x.staff] || []).push(x); });
  return {
    admin: u.admin, block: u.block, roles: APP.ROLES,
    blocks: getBlocks_().filter(function(b) { return u.admin || b === u.block; }).map(function(b) { return { name: b, hq: hq[b] || '' }; }),
    schools: T.schools.filter(function(s) { return s.type && s.status !== TABLES.CLOSED && (u.admin || s.block === u.block); }).map(setupSchoolRow_),
    staff: T.staff.filter(function(s) { return setupSees_(u, s, c); }).map(function(s) { return setupStaffRow_(s, { T: { coordinators: by[s.id] || [] }, open: c.open }); }),
    interventions: T.interventions.map(function(x) { return x.name; }),
    heads: EXCEL_UPLOAD.HEADS
  };
}

/** The answer after a change: the rows of these people and schools as they are now. Who is not in it any more has left the list. */
function setupAnswer_(u, message, ids, udises) {
  const T = store_(false).T, c = setupContext_(T);
  return { message: message, ids: ids, udises: udises || [],
    staff: T.staff.filter(function(s) { return ids.indexOf(s.id) !== -1 && setupSees_(u, s, c); }).map(function(s) { return setupStaffRow_(s, c); }),
    schools: T.schools.filter(function(s) { return (udises || []).indexOf(s.udise) !== -1 && s.status !== TABLES.CLOSED; }).map(setupSchoolRow_) };
}

/* ---------------- checks ---------------- */

/** Runs fn(T) under the lock and saves T. */
function setupChange_(fn) {
  const out = withScriptLock_(function() {
    const T = readTables_(), r = fn(T);
    writeTables_(T);
    return r;
  });
  setupForget_();
  return out;
}

function setupForget_() {
  tablesForget_();
  officeForget_();
  PEOPLE_CONTACTS_MEMO_ = null;
  PEOPLE_INDEX_MEMO_ = null;
}

function setupStaff_(T, u, id) {
  const s = T.staff.find(function(x) { return x.id === id; }), c = setupContext_(T);
  if (!s || !setupSees_(u, s, c)) throw new Error('This person is not in the list any more. Refresh the page and try again.');
  if (!u.admin) {
    if (s.role) throw new Error(s.name + ' has a role on the website. Only an Administrator can change this person.');
    if (/^DEO:/.test(c.open[s.id].main.office)) throw new Error('Only an Administrator can change a DEO.');
    if (blockOfOffice_((c.open[s.id].main || {}).office, c.schools) !== u.block) throw new Error(s.name + ' works in another block. Only an Administrator can change this person.');
  }
  return s;
}

function setupSchool_(T, u, udise) {
  const s = T.schools.find(function(x) { return x.udise === udise && x.status !== TABLES.CLOSED; });
  if (!s) throw new Error('This school is not in the list any more. Refresh the page and try again.');
  if (!u.admin && s.block !== u.block) throw new Error(s.name + ' is in ' + s.block + ' block. You enter data for ' + u.block + ' block.');
  return s;
}

/** The office as the page sent it, checked: { office, group, block, name }. */
function setupOffice_(T, u, office) {
  office = String(office || '').trim();
  const schools = schoolsByCode_(T), place = placeOfOffice_(office, schools), at = office.indexOf(':'), kind = at === -1 ? office : office.slice(0, at);
  if (!office) { if (!u.admin) throw new Error('Choose the office.'); return { office: '', group: '', block: '', name: '' }; }
  if (office === OFFICE.DIET) { if (!u.admin) throw new Error('Only an Administrator enters the staff of DIET.'); return { office: office, group: DIET_GROUP, block: '', name: 'DIET Chamba' }; }
  let name;
  if (kind === 'SCHOOL') {
    const s = place.record;
    if (!s || s.status === TABLES.CLOSED) throw new Error('This school is not in the list. Add the school first.');
    if (isHostel_(office) && s.kgbv !== TABLES.YES) throw new Error(s.name + ' has no KGBV hostel. Mark it on the page of the school first.');
    name = isHostel_(office) ? s.kgbvName || 'KGBV of ' + s.name : s.name;
  } else if (['BPO', 'BEEO', 'DEO'].indexOf(kind) !== -1 && getBlocks_().indexOf(place.block) !== -1) {
    if (kind === 'DEO' && !u.admin) throw new Error('Only an Administrator can add a DEO.');
    name = kind + ' office, ' + place.block;
  } else throw new Error('Choose the office from the list.');
  if (!u.admin && place.block !== u.block) throw new Error(name + ' is not in ' + u.block + ' block. You enter data for ' + u.block + ' block only.');
  return { office: office, group: place.group, block: place.block, name: name };
}

/** Puts a person at an office with this designation, when the office has room for them. Returns the posting. */
function setupPost_(T, s, place, designation, publish, by) {
  const now = openPostings_({ postings: T.postings.filter(function(p) { return p.staff === s.id; }) })[s.id];
  if (place.office && !designation) throw new Error('Enter the designation.');
  const head = !!place.office && (publish || isHeadDesignation_(place.group === DIET_GROUP ? 'DIET' : place.group, designation));
  if (head && place.office !== OFFICE.DIET && !/^DEO:/.test(place.office)) {
    const other = T.postings.find(function(p) { return p.office === place.office && !p.to && p.head === TABLES.YES && p.staff !== s.id; });
    const who = other && T.staff.find(function(x) { return x.id === other.staff; });
    if (who) throw new Error((who.name || who.email) + ' is the ' + (isHostel_(place.office) ? 'Warden' : 'head') + ' of ' + place.name + ' now. First transfer or remove ' + (who.name || who.email) + ', or change that designation.');
  }
  return postAt_(T, s, now, place.office, { designation: designation, head: head ? TABLES.YES : '', publish: publish ? TABLES.YES : '', by: now && now.main && now.main.office === place.office ? now.main.by : by || '' });
}

/** What decides somebody's access in Google Drive: { email, role, group }. */
function setupAccess_(T, s) {
  const at = openPostings_({ postings: T.postings.filter(function(p) { return p.staff === s.id; }) })[s.id];
  return { email: s.email, role: s.role, group: at ? placeOfOffice_(at.main.office, schoolsByCode_(T)).group : '' };
}

/** After fn has changed this person: new things to open are shared in the background. Returns { before, after }. */
function setupTracked_(T, s, fn) {
  const before = T.staff.indexOf(s) === -1 ? { email: '', role: '', group: '' } : setupAccess_(T, s);
  fn();
  const after = T.staff.indexOf(s) === -1 ? { email: '', role: '', group: '' } : setupAccess_(T, s);
  if (after.email && after.group && (after.group !== before.group || after.email !== before.email)) s.drive = EXCEL_UPLOAD.WAITING;
  return { before: before, after: after };
}

/** Google Drive follows what was saved. Never throws: returns '' or a warning for the message. */
function accessFollows_(changes) {
  let warning = '', locks = false;
  const attempt = function(what, fn) { try { fn(); } catch (e) { warning += ' WARNING: Google Drive did not ' + what + ' (' + String(e.message).slice(0, 120) + ').'; } };
  changes.forEach(function(x) {
    const a = x.before, b = x.after, email = b.email || a.email;
    if (!email) return;
    if (!a.role !== !b.role) {
      [function() { return DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')); }, function() { return DriveApp.getFileById(db_().getId()); }].forEach(function(of) {
        attempt(b.role ? 'let ' + email + ' work with the documents' : 'take the access of ' + email + ' away', function() { if (b.role) of().addEditor(email); else of().removeEditor(email); });
      });
    }
    if (a.role !== b.role && (a.role === 'Administrator' || b.role === 'Administrator')) locks = true;
    if (a.email && a.group && (a.group !== b.group || a.email !== b.email)) {
      attempt('take the access to ' + a.group + ' away from ' + a.email, function() {
        (a.group === DIET_GROUP ? DriveApp.getFolderById(prop_('RESTRICTED_FOLDER_ID')) : groupIndexFile_(a.group)).removeViewer(a.email);
      });
      warning += syncMemberDocShares_(a.email, a.group, a.email === b.email ? b.group || null : null, true);
    }
  });
  if (locks) warning += applySheetLocks_();
  refreshAccessListQuietly_();
  const waiting = changes.map(function(x) { return x.after; }).filter(function(b) { return b.email && b.group; }).map(function(b) { return b.email; });
  if (waiting.length) attempt('share everything yet; it is tried again every 15 minutes', function() { shareNewPeople_(15000, waiting); });
  shareWithHeadsNow_();
  setupForget_();
  return warning;
}

/* ---------------- staff ---------------- */

/**
 * Adds a person, or changes one. x: { id, name, mobile, email, office, designation, publish, role, interventions }.
 * The office counts for a new person only: a person who is in the list moves with transferStaff.
 */
function saveStaffRecord(x) {
  const u = setupUser_();
  x = x && typeof x === 'object' ? x : {};
  const name = clean_(x.name, 120), email = normaliseEmail_(x.email), d = cleanPersonDetails_({ designation: x.designation, mobile: x.mobile }, false), role = u.admin ? String(x.role || '') : '';
  if (!name) throw new Error('Enter the name.');
  if (email && !isValidEmail_(email)) throw new Error('Enter a valid email address, or leave it empty.');
  if (!d.mobile && !email) throw new Error('Enter the WhatsApp number or the email.');
  if (role && APP.ROLES.indexOf(role) === -1) throw new Error('Choose a role from the list.');
  if (role && !email) throw new Error('Somebody with a role needs an email to sign in.');
  let oldEmail = '', id = String(x.id || ''), before = '', after = '', oldMobile = '';
  const work = function(T) {
    const s = id ? setupStaff_(T, u, id) : null;
    const twin = email && T.staff.find(function(o) { return o.email === email && o !== s; });
    // Somebody who left, or a coordinator known by name only, comes back on the same record.
    const back = !s && twin && !twin.role && !openPostings_(T)[twin.id] ? twin : null;
    if (twin && !back) throw new Error(email + ' is already the email of ' + (twin.name || 'somebody') + ' in the list. Search for that person instead.');
    if (!s && !back && d.mobile) {
      const same = T.staff.find(function(o) { return mobileKey_(o.mobile) === mobileKey_(d.mobile) && sameName_(o.name, name) && (o.role || openPostings_(T)[o.id]); });
      if (same) throw new Error(same.name + ' is already in the list with this number. Open that person and transfer them, or change their details.');
    }
    const p = s || back || addStaff_(T, {}), now = s && openPostings_(T)[s.id], main = now && now.main;
    const place = setupOffice_(T, u, s ? (main || {}).office : x.office);
    if (role && place.office && place.office !== OFFICE.DIET) throw new Error('A role is for the staff of DIET. ' + name + ' works at ' + place.name + '.');
    if (s && s.role !== role) {
      if (s.email === u.email) throw new Error('You cannot change your own role.');
      if (s.role === 'Administrator' && T.staff.filter(function(o) { return o.role === 'Administrator'; }).length < 2) throw new Error('You cannot take the role from the last Administrator.');
    }
    const publish = !!place.office && !role && (u.admin ? !!x.publish : !!(main && main.publish === TABLES.YES));
    if (publish && !email) throw new Error('Somebody who publishes for an office needs an email to sign in.');
    oldEmail = s && s.email && s.email !== email ? s.email : '';
    if (oldEmail && !email) throw new Error('Keep an email: ' + name + ' signs in with it. To end the access, remove the person from the list.');
    if (oldEmail && !u.admin && publish) throw new Error(name + ' publishes for ' + place.name + '. Only an Administrator can change this email.');
    if (place.office && (!main || (main.publish === TABLES.YES) !== publish)) after = place.office;
    const change = setupTracked_(T, p, function() {
      if (!oldEmail) p.email = email;   // another email moves the letters too: changePersonEmailAs_, below
      oldMobile = p.mobile;
      Object.assign(p, { name: name, mobile: d.mobile, role: role });
      const post = setupPost_(T, p, place, d.designation, publish);
      if (role) T.postings.filter(function(o) { return o.staff === p.id && !o.to && o !== post; }).forEach(function(o) { endPosting_(T, o, tableToday_()); });   // a role takes the place of a second charge
      if (place.office && place.office !== OFFICE.DIET && Array.isArray(x.interventions)) {
        const known = T.interventions.map(function(i) { return i.name; }), had = T.coordinators.filter(function(c) { return c.staff === p.id && c.office === place.office; }).map(function(c) { return c.name; });
        setCoordinates_(T, p, place.office, x.interventions.map(String).filter(function(n, i, all) { return all.indexOf(n) === i && (known.indexOf(n) !== -1 || had.indexOf(n) !== -1); }));
      }
    });
    before = s ? 'changed' : 'added';
    return { id: p.id, change: change, place: place };
  };
  if (id && email) {   // tried without saving first, so that a mistake elsewhere on the page does not leave the email changed
    work(readTables_());
    if (oldEmail) changePersonEmailAs_(u.email, oldEmail, email);
    setupForget_();
  }
  after = '';
  const r = setupChange_(function(T) {
    const out = work(T);
    if (after) keepRoster_(after);   // the staff of the office as they were, so that sharing knows what changes
    return out;
  });
  audit_(u.email, before === 'added' ? 'ADD_STAFF_RECORD' : 'CHANGE_STAFF_RECORD', email || name, [name, r.place.name, d.designation, role].filter(Boolean).join(' | '));
  if (before === 'added' && email && isSchoolOffice_(r.place.office)) dropTeachers_([{ udise: r.place.office.slice(7), name: name, email: email }]);   // no longer waiting (UdiseTeachers.gs)
  let warning = accessFollows_([r.change]);
  if (after) officeSharingTick_(30 * 1000, after);
  return setupAnswer_(u, name + (before === 'added' ? ' was added' + (r.place.name ? ' to ' + r.place.name : '') + '.' : ': saved.') +
    (before === 'added' ? email ? ' They can sign in now with ' + email + '.' : ' Without an email they cannot sign in yet.' : '') + warning, [r.id]);
}

/** Moves a person to another office. x: { id, office, designation, from }. The old posting stays in the history. */
function transferStaff(x) {
  const u = setupUser_();
  x = x && typeof x === 'object' ? x : {};
  const designation = clean_(x.designation, 150), today = tableToday_(), from = String(x.from || today).trim();
  if (!/^\d{4}-\d\d-\d\d$/.test(from) || isNaN(new Date(from).getTime())) throw new Error('Choose the date of the transfer.');
  if (from > today) throw new Error('The date of the transfer is still to come. The transfer counts from the moment you save it, so do this on that day.');
  let left = '';
  const r = setupChange_(function(T) {
    const s = setupStaff_(T, u, String(x.id || '')), at = openPostings_(T)[s.id], old = at && at.main, was = old ? old.office : '';
    const place = setupOffice_(T, u, x.office);
    if (!place.office) throw new Error('Choose the new office.');
    if (place.office === was) throw new Error(s.name + ' works at ' + place.name + ' already.');
    if (s.role && place.office !== OFFICE.DIET) throw new Error(s.name + ' has the role ' + s.role + ', which is for the staff of DIET. Take the role away first.');
    if (old && old.from && from < old.from) throw new Error('The date is before ' + s.name + ' came to the present office.');
    if (at && at.main.publish === TABLES.YES) { keepRoster_(was); left = was; }
    const change = setupTracked_(T, s, function() {
      const post = setupPost_(T, s, place, designation, false);
      if (post !== old && old.to) old.to = from;
      post.from = from;
      T.postings.filter(function(p) { return p.staff === s.id && !p.to && p !== post; }).forEach(function(p) { endPosting_(T, p, today); });
    });
    return { id: s.id, name: s.name, change: change, place: place, was: was };
  });
  audit_(u.email, 'TRANSFER_STAFF', r.change.after.email || r.name, r.was + ' -> ' + r.place.office + ' | ' + designation + ' | ' + from);
  const warning = accessFollows_([r.change]);
  if (left) officeSharingTick_(30 * 1000, left);
  return setupAnswer_(u, r.name + ' now works at ' + r.place.name + '.' + warning, [r.id]);
}

/** The head of a school is also the Block Project Officer of their block, or not any more. */
function setSecondCharge(id, on) {
  const u = setupUser_();
  const r = setupChange_(function(T) {
    const s = setupStaff_(T, u, String(id || '')), at = openPostings_(T)[s.id];
    setupCharge_(T, s, at, on);
    return { id: s.id, name: s.name, block: blockOfOffice_(at.main.office, schoolsByCode_(T)) };
  });
  audit_(u.email, on ? 'BLOCK_CHARGE_ON' : 'BLOCK_CHARGE_OFF', r.name, 'BPO:' + r.block);
  accessFollows_([]);
  return setupAnswer_(u, r.name + (on ? ' is now also the Block Project Officer of ' + r.block + '.' : ' is no longer the Block Project Officer of ' + r.block + '.'), [r.id]);
}

function setupCharge_(T, s, at, on) {
  if (!on) {
    if (at && at.charge) endPosting_(T, at.charge, tableToday_());
    return;
  }
  if (at && at.charge) return;
  if (!at || at.main.head !== TABLES.YES || !isSchoolOffice_(at.main.office)) throw new Error(s.name + ' is not the head of a school, so cannot have this second charge.');
  if (!s.email) throw new Error('Add the email of ' + s.name + ' first. The Block Project Officer signs in to see the letters of the block.');
  const office = 'BPO:' + blockOfOffice_(at.main.office, schoolsByCode_(T));
  const now = T.postings.find(function(p) { return p.office === office && !p.to && p.head === TABLES.YES; }), who = now && T.staff.find(function(x) { return x.id === now.staff; });
  if (who) throw new Error(who.name + ' is the Block Project Officer of ' + office.slice(4) + ' now. End that first.');
  addPosting_(T, { staff: s.id, office: office, designation: 'BPO', head: TABLES.YES });
}

/** A person leaves the list: their access ends, their record stays for the history. */
function removeStaffRecord(id) {
  const u = setupUser_();
  let left = '';
  const r = setupChange_(function(T) {
    const s = setupStaff_(T, u, String(id || '')), at = openPostings_(T)[s.id];
    if (s.email && s.email === u.email) throw new Error('You cannot remove yourself.');
    if (s.role === 'Administrator' && T.staff.filter(function(o) { return o.role === 'Administrator'; }).length < 2) throw new Error('You cannot remove the last Administrator.');
    const looks = T.coordinators.filter(function(c) { return c.staff === s.id && c.office === OFFICE.DIET; }).map(function(c) { return c.name; });
    if (looks.length) throw new Error(s.name + ' is the DIET coordinator of ' + looks.slice(0, 3).join(', ') + (looks.length > 3 ? ' and ' + (looks.length - 3) + ' more' : '') + '. Choose another coordinator in Interventions first.');
    if (at && at.main.publish === TABLES.YES) { left = at.main.office; keepRoster_(left); }
    const change = { before: setupAccess_(T, s), after: { email: '', role: '', group: '' } };
    endStaff_(T, s);
    return { id: s.id, name: s.name || s.email, change: change };
  });
  audit_(u.email, 'REMOVE_STAFF_RECORD', r.change.before.email || r.name, r.change.before.role || r.change.before.group);
  const warning = accessFollows_([r.change]);
  if (left) officeSharingTick_(30 * 1000, left);
  return setupAnswer_(u, r.name + ' was removed from the list' + (r.change.before.email ? ' and can no longer sign in' : '') + '.' + warning, [r.id]);
}

/* ---------------- schools ---------------- */

/** Adds a school, or changes the one with the code x.was. */
function saveSchoolRecord(x) {
  const u = setupUser_();
  x = x && typeof x === 'object' ? x : {};
  const was = String(x.was || ''), name = clean_(x.name, 200), udise = excelUdise_(x.udise), type = String(x.type || '').trim(), block = normaliseBlock_(x.block, false), email = normaliseEmail_(x.email);
  if (!name) throw new Error('Enter the name of the school.');
  if (DIRECTORY_SCHOOL_GROUPS.indexOf(type) === -1) throw new Error('Choose the school type.');
  if (!u.admin && block !== u.block) throw new Error('You enter data for ' + u.block + ' block only.');
  if (email && !isValidEmail_(email)) throw new Error('Enter a valid email for the school, or leave it empty.');
  const cluster = type === 'GSSS' ? '' : String(x.cluster || '');
  const r = setupChange_(function(T) {
    let s = was ? setupSchool_(T, u, was) : null;
    const all = schoolsByCode_(T), twin = all[udise];
    if (twin && twin !== s && twin.status !== TABLES.CLOSED) throw new Error(twin.name + ' has the UDISE code ' + udise + ' already.');
    if (twin && s && twin !== s) throw new Error('The UDISE code ' + udise + ' was the code of ' + twin.name + ', which is closed.');
    if (cluster) {
      const c = all[cluster];
      if (!c || c.type !== 'GSSS' || c.status === TABLES.CLOSED) throw new Error('The cluster school must be a GSSS in the list.');
      if (c.block !== block) throw new Error(c.name + ' is in ' + c.block + ' block, not in ' + block + '. The cluster school is in the same block.');
    }
    const under = s ? T.schools.filter(function(o) { return o.cluster === s.udise && o !== s && o.status !== TABLES.CLOSED; }).length : 0;
    if (under && (type !== 'GSSS' || block !== s.block)) throw new Error(under + (under === 1 ? ' school has ' : ' schools have ') + s.name + ' as cluster school. Give ' + (under === 1 ? 'it' : 'them') + ' another cluster first.');
    const kgbv = !!x.kgbv, office = s && 'SCHOOL:' + s.udise, there = s ? T.postings.filter(function(p) { return !p.to && (p.office === office || p.office === hostelKey_(s.udise)); }) : [];
    if (s && !kgbv && there.some(function(p) { return p.office === hostelKey_(s.udise); })) throw new Error('The KGBV hostel still has a Warden or staff in the list. Transfer or remove them first.');
    if (s && udise !== s.udise) {
      // Letters and registers are kept under the code, so it can change only before somebody signs in for this school.
      if (there.some(function(p) { const w = T.staff.find(function(o) { return o.id === p.staff; }); return w && w.email; })) throw new Error('The letters and registers of ' + s.name + ' are kept under its UDISE code, and somebody signs in for this school already. The code cannot be changed any more. If it is wrong, tell the person who looks after the website.');
      const old = s.udise;
      T.postings.concat(T.coordinators).forEach(function(p) { if (p.office === office) p.office = 'SCHOOL:' + udise; else if (p.office === hostelKey_(old)) p.office = hostelKey_(udise); });
      T.schools.forEach(function(o) { if (o.cluster === old) o.cluster = udise; });
      s.udise = udise;
      headquartersFollow_(old, udise);
    }
    const people = there.map(function(p) { return T.staff.find(function(o) { return o.id === p.staff; }); }).filter(Boolean), before = people.map(function(p) { return setupAccess_(T, p); });
    const fresh = !s;
    s = s || twin || addRecord_(T, 'schools', { udise: udise });
    const typed = s.type && s.type !== type;
    Object.assign(s, { name: name, type: type, block: block, cluster: cluster, pmshri: x.pmshri ? TABLES.YES : '', cbse: x.cbse ? TABLES.YES : '', kgbv: kgbv ? TABLES.YES : '', kgbvName: kgbv ? clean_(x.kgbvName, 120) : '', email: email, status: 'Open' });
    // Another type of school: its staff open what is ticked for that type.
    const changes = !typed ? [] : people.map(function(p, i) {
      const after = setupAccess_(T, p);
      if (after.email && after.group !== before[i].group) p.drive = EXCEL_UPLOAD.WAITING;
      return { before: before[i], after: after };
    }).filter(function(c) { return c.before.group !== c.after.group; });
    return { fresh: fresh, changes: changes, ids: people.map(function(p) { return p.id; }), reload: !!was && was !== udise };
  });
  audit_(u.email, r.fresh ? 'ADD_SCHOOL' : 'CHANGE_SCHOOL', udise, [name, type, block].join(' | '));
  const warning = accessFollows_(r.changes);
  return Object.assign(setupAnswer_(u, name + (r.fresh ? ' was added.' : ': saved.') + warning, r.ids, [udise]), { reload: r.reload });
}

/** A school that closed, or was added by mistake, leaves the lists. Its letters and registers stay. */
function removeSchoolRecord(udise) {
  const u = setupUser_();
  udise = String(udise || '');
  const name = setupChange_(function(T) {
    const s = setupSchool_(T, u, udise);
    const at = T.postings.filter(function(p) { return !p.to && (p.office === 'SCHOOL:' + udise || p.office === hostelKey_(udise)); }).length, under = T.schools.filter(function(o) { return o.cluster === udise && o.status !== TABLES.CLOSED; }).length;
    if (at) throw new Error(at + (at === 1 ? ' person works' : ' people work') + ' at ' + s.name + '. Transfer or remove them first.');
    if (under) throw new Error(under + (under === 1 ? ' school has ' : ' schools have ') + s.name + ' as cluster school. Give ' + (under === 1 ? 'it' : 'them') + ' another cluster first.');
    const hq = headquarters_(), block = Object.keys(hq).find(function(b) { return hq[b] === udise; });
    if (block) throw new Error(s.name + ' is the headquarters school of ' + block + ' block. Choose another one in Blocks and offices first.');
    if (T.postings.some(function(p) { return p.office === 'SCHOOL:' + udise || p.office === hostelKey_(udise); })) s.status = TABLES.CLOSED;
    else dropRecord_(T, 'schools', s);
    return s.name;
  });
  audit_(u.email, 'REMOVE_SCHOOL', udise, name);
  setupForget_();
  return setupAnswer_(u, name + ' was removed from the list. Its letters stay.', [], [udise]);
}

/* ---------------- blocks ---------------- */

/** The headquarters school of a block. bpo: its head is also the Block Project Officer. */
function saveBlockRecord(block, udise, bpo) {
  const u = setupUser_();
  block = normaliseBlock_(block, false);
  udise = String(udise || '');
  if (!u.admin && block !== u.block) throw new Error('You enter data for ' + u.block + ' block only.');
  const r = setupChange_(function(T) {
    const s = udise ? setupSchool_(T, u, udise) : null, ids = [];
    if (s && s.block !== block) throw new Error(s.name + ' is in ' + s.block + ' block, not in ' + block + '.');
    if (bpo) {
      if (!s) throw new Error('Choose the headquarters school first.');
      const open = openPostings_(T), head = T.staff.find(function(o) { const at = open[o.id]; return at && at.main.office === 'SCHOOL:' + udise && at.main.head === TABLES.YES; });
      if (!head) throw new Error(s.name + ' has no head in the list yet. Add the head first.');
      setupCharge_(T, head, open[head.id], true);
      ids.push(head.id);
    }
    saveHeadquarters_(block, udise);
    return { ids: ids, name: s ? s.name : '' };
  });
  audit_(u.email, 'SAVE_BLOCK', block, udise);
  if (r.ids.length) accessFollows_([]);
  return Object.assign(setupAnswer_(u, block + ': saved.', r.ids), { block: { name: block, hq: udise } });
}

/* ---------------- upload ---------------- */

/** A filled-in sheet from these pages: as uploadPeopleSheet, for a DEO only the rows of their own block. */
function uploadSetupSheet(kind, rows, save) {
  const u = setupUser_();
  if (!u.admin && ['schools', 'offices', 'staff'].indexOf(kind) === -1) throw new Error('Only an Administrator can upload this sheet.');
  const r = uploadPeopleSheetAs_(u.email, kind, rows, save, u.block);
  setupForget_();
  return r;
}
