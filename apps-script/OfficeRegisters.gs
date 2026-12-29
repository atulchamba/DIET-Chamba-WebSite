/**
 * DIET Chamba WebSite - every office has its own diary and despatch registers (user, 28 Dec 2026)
 *
 * A BPO's or BEEO's office and a school keep their registers as DIET does, each with its own letters and
 * its own numbers. They are the same two sheets as DIET's: the column "Office" of "Diary Register" (empty
 * = DIET) and of "Despatch Register" holds the office key (Offices.gs). As in DIET, every number is typed.
 *
 * Diary: a letter is entered when it is assigned, or by hand ("Enter a letter"). A signed letter that came
 * to the office through the website (Received.gs) stands in it by itself, without a number; its line is
 * written when it gets one, since a letter to all schools would need hundreds of lines at once.
 * Despatch: a letter written on the website for the office is entered when it is printed or downloaded
 * (ToSign.gs), an uploaded one with its number, and letters uploaded with a reply when that is closed.
 *
 * Who keeps them: the head of the office, and anyone of its staff whose designation has "Diary" or
 * "Despatch" in it. A Principal who is also the BPO has two offices (Charges.gs), each with its own
 * registers; the staff who work for both charges keep both.
 */

const OFFICE_REGISTERS = { WEBSITE: 'Website' };   // the mode of receipt of a letter that came through the website

let KEPT_OFFICES_ = {};
/** The offices outside DIET whose registers this person keeps, their own one first: [{ office, head }]. */
function keptOffices_(email) {
  email = normaliseEmail_(email);
  if (!KEPT_OFFICES_[email]) KEPT_OFFICES_[email] = findKeptOffices_(email);
  return KEPT_OFFICES_[email];
}

function findKeptOffices_(email) {
  const heads = chargesOf_(email).filter(function(by) { return by.mode === 'school' && OUTSIDE_OFFICE.test(by.office); });
  if (heads.length) return heads.map(function(by) { return { office: by.office, head: true }; });
  const p = getPeople_().find(function(x) { return x.email === email; });
  const own = officeKeyOf_(p);
  if (!OUTSIDE_OFFICE.test(own) || !(DIARY.DIARY_CLERK.test(p.designation) || DIARY.DESPATCH_CLERK.test(p.designation))) return [];
  // The head of the school who is also the BPO: the staff of either office work for both.
  const both = getPeople_().find(function(x) { const second = secondCharge_(x); return second && (second === own || officeKeyOf_(x) === own); });
  const other = both ? [officeKeyOf_(both), secondCharge_(both)].filter(function(o) { return o !== own; }) : [];
  return [own].concat(other).map(function(o) { return { office: o, head: false }; });
}

function keepsOffice_(email, office) {
  return keptOffices_(email).some(function(x) { return x.office === office; });
}

/** Who may enter numbers in the diary of this office. */
function keepsDiary_(me, office) {
  return OUTSIDE_OFFICE.test(office) ? keepsOffice_(me.email, office) : me.isManager || isDiaryClerk_(me.email);
}

/** The delivery of a letter to this office through the website: { at }, or null. */
function receivedByOffice_(office, docId) {
  const got = receivedLetters_()[docId];
  return got && officeReceives_(office).some(function(k) { return got.keys[k]; }) ? got : null;
}

/** The keys whose letters come to this office (Received.gs): its own, and those of all schools of its kind. */
function officeReceives_(office) {
  if (!/^SCHOOL:/.test(office)) return [office];
  const p = getPeople_().find(function(x) { return !x.role && officeKeyOf_(x) === office; });
  const block = p ? blockName_(p.block) : '';
  return [office].concat(p ? p.group + ':*' : [], block ? p.group + ':' + block : []);
}

/** A received letter as diariseLetter_ takes it: { doc, info }. */
function receivedForDiary_(doc, got) {
  return { doc: receivedCopy_(doc), info: { receivedOn: got.at ? Utilities.formatDate(got.at, Session.getScriptTimeZone(), 'yyyy-MM-dd') : '', mode: OFFICE_REGISTERS.WEBSITE } };
}

/**
 * For the page: the registers of each office that this person keeps:
 * [{ office, name, diary, register, toEnter: letters of the office that "Enter a letter" offers }].
 */
function officeRegistersForClient_(docs, me) {
  return keptOffices_(me.email).map(function(x) {
    const opens = function(d) { return !!d && (x.head || canOpenLetter_(me, d)); };
    return { office: x.office, name: officeName_(x.office), diary: officeDiary_(x.office, docs),
      register: officeDespatch_(x.office, docs, me, opens), toEnter: lettersToEnter_(x.office, docs, opens) };
  });
}

/** The diary of an office, latest received first: its lines, and the received letters without one. */
function officeDiary_(office, docs) {
  const tz = Session.getScriptTimeZone();
  const by = diaryByDoc_(office);
  const time = function(v) { const t = toDate_(v); return t ? t.getTime() : 0; };
  const rows = Object.keys(by).map(function(k) { return { at: time(by[k].r[YC['Received On']]), row: by[k].row, entry: function() { return diaryEntryForClient_(by[k]); } }; });
  const got = receivedLetters_();
  const keys = officeReceives_(office);
  Object.keys(got).forEach(function(id) {
    if (by[id] || !docs[id] || !keys.some(function(k) { return got[id].keys[k]; })) return;
    const d = receivedCopy_(docs[id]);
    rows.push({ at: time(got[id].at), row: 0, entry: function() {
      return { no: '', register: DIARY.REGISTERS.GENERAL, receivedOn: got[id].at ? Utilities.formatDate(got[id].at, tz, 'dd MMM yyyy') : '', mode: OFFICE_REGISTERS.WEBSITE,
        docId: id, serial: String(d.serial || ''), letterNo: d.referenceNumber || '', dated: d.issueDate || '', from: d.sender || '', subject: d.title, markedTo: '', by: '', office: office };
    } });
  });
  return rows.sort(function(a, b) { return b.at - a.at || b.row - a.row; }).slice(0, DIARY.MAX_LIST).map(function(x) { return x.entry(); });
}

/** The despatch register of an office, newest first. opens(d): may this person open the letter? Else it is only named. */
function officeDespatch_(office, docs, me, opens) {
  return despatchRegisterForClient_(docs, me, office).map(function(x) {
    return opens(docs[x.docId]) ? x : Object.assign(x, { url: '', softUrl: '', signedUrl: '' });
  });
}

/** The office's own documents that are in neither register: "Enter a letter" offers them. Not what was written here. */
function lettersToEnter_(office, docs, opens) {
  const diary = diaryByDoc_(office);
  const issued = despatchByDoc_();
  const written = {};
  readLetterItems_().forEach(function(x) {
    if (String(x.r[LC['Assignee Type']]) === LETTERS.NEW_LETTER_TYPE) written[String(x.r[LC['Document ID']])] = true;
  });
  toSignRows_().forEach(function(r) { written[String(r[TS['Document ID']])] = true; });
  return Object.keys(docs).map(function(k) { return docs[k]; }).filter(function(d) {
    return d.office === office && !d.enclosureOf && !diary[d.id] && !issued[d.id] && !written[d.id] && !isLetterUpload_(d.id) && opens(d);
  }).slice(0, DIARY.MAX_LIST).map(function(d) {
    return { id: d.id, title: d.title, serial: String(d.serial || ''), reference: d.referenceNumber || '', uploadedIso: d.uploadedAtIso || '' };
  });
}

/**
 * "Enter a letter": puts a document of the office in its diary.
 * payload: { office, documentId, diaryNo, receivedOn 'yyyy-mm-dd', mode, isDo }.
 */
function enterInOfficeDiary(payload) {
  const me = letterUser_();
  payload = payload || {};
  const office = String(payload.office || '');
  const kept = keptOffices_(me.email).find(function(x) { return x.office === office; });
  if (!kept) throw new Error('Only the head of the office, or its diary and despatch clerk, can enter letters in its diary.');
  const no = typedNumber_(payload.diaryNo);
  if (!no) throw new Error('Type the diary number from the office diary.');
  const id = String(payload.documentId || '');
  withScriptLock_(function() {
    const docs = documentsById_();
    DIARY_BY_DOC_ = null;
    const opens = function(d) { return kept.head || canOpenLetter_(me, d); };
    if (!lettersToEnter_(office, docs, opens).some(function(x) { return x.id === id; })) {
      throw new Error('This letter is in the register already, or is not a letter that your office received. Reload the page.');
    }
    diariseLetter_(docs[id], { diaryNo: no, receivedOn: payload.receivedOn, mode: payload.mode, isDo: !!payload.isDo, by: me.email }, office);
    audit_(me.email, 'DIARY_ENTERED', id, office + ' | ' + no);
  });
  return { message: 'Diary No. ' + no + ' saved. The letter is in the diary.' };
}

/**
 * The office outside DIET in whose despatch register the letters of a "Letter Actions" row go, or '' for DIET.
 */
function despatchPlace_(r) {
  if (isSchoolItem_(r)) return itemOffice_(r);
  return String(r[LC['Assignee Type']]) === LETTERS.NEW_LETTER_TYPE ? outsideOffices_(r[LC['Assignee Email']])[0] || '' : '';
}
