/**
 * DIET Chamba WebSite - letters of block offices and schools (user, 27 Dec 2026)
 *
 * Their letters are never on the letterhead of DIET or of the DPO. They have a plain heading: the name of
 * the office and its address in bold, in line with the addressee below it, and a line under it (letterDocxParts_).
 * The head of the office can upload the office's own letterhead, which takes its place. That picture is kept in the
 * owner's own Drive folder (savedFolder_) and named in the script property LETTERHEAD_<office key>.
 *
 * The office is that of the letter which is answered, not of the person's group: staff of a block office also work
 * for the school of the Block Project Officer, and the head of that school has two offices (Charges.gs).
 * These offices number their letters themselves, in their own despatch register (OfficeRegisters.gs).
 */
const OWN_LETTERHEAD = {
  PROP: 'LETTERHEAD_',
  MAX_BYTES: 5 * 1024 * 1024,
  MIN_RATIO: 0.05, MAX_RATIO: 0.4   // height / width: the heading only, not the whole page
};
const OUTSIDE_OFFICE = /^(BPO|BEEO|SCHOOL):/;

/** The offices outside DIET that this person writes letters for, their own one first. */
function outsideOffices_(email) {
  const p = getPeople_().find(function(x) { return x.email === normaliseEmail_(email); });
  return [officeKeyOf_(p), secondCharge_(p)].filter(function(o) { return OUTSIDE_OFFICE.test(o); });
}

/** The head of this office, one of getPeople_ or officeStaff_, or undefined. */
function outsideHead_(office) {
  const staff = officeStaff_(office);
  const group = { BPO: 'BPOs', BEEO: 'BEEOs' }[office.split(':')[0]] || (getPeople_().find(function(p) { return officeKeyOf_(p) === office; }) || {}).group;
  return (group === 'BPOs' && chargeHolder_(office)) || staff.find(function(p) { return p.head; }) ||
    staff.find(function(p) { return isHeadDesignation_(group, p.designation); });
}

/** Their own picture: { id, ratio }, or null. */
function ownLetterhead_(office) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(OWN_LETTERHEAD.PROP + office) || 'null'); } catch (e) { return null; }
}

/** "GSSS Karian" as it is written in a letter: "Government Senior Secondary School Karian". */
function fullSchoolName_(name) {
  const full = { GSSS: 'Senior Secondary', GHS: 'High', GMS: 'Middle', CGPS: 'Centre Primary', GPS: 'Primary' };
  return String(name).replace(/^\s*K\.?\s?G\.?\s?B\.?\s?V\b\.?[\s,]*/i, 'Kasturba Gandhi Balika Vidyalaya ').replace(/^\s*(G\.?\s?S\.?\s?S\.?\s?S|G\.?\s?H\.?\s?S|G\.?\s?M\.?\s?S|C\.?\s?G\.?\s?P\.?\s?S|G\.?\s?P\.?\s?S)\b\.?[\s,]*/i, function(m, short) {
    return 'Government ' + full[short.replace(/[^a-z]/gi, '').toUpperCase()] + ' School ';
  }).trim();
}

/** This office as the sender of a letter, like an entry of LETTERS.SENDERS. heading: its lines at the top of the letter. */
function officeSender_(office) {
  const type = office.split(':')[0], place = office.slice(type.length + 1);
  const own = ownLetterhead_(office);
  let post, name, address;
  if (type === 'SCHOOL') {
    const one = getPeople_().find(function(p) { return officeKeyOf_(p) === office; });
    const head = outsideHead_(office);
    const said = String(head && head.designation || '').match(/principal|warden|(?:cent(?:re|er)\s+)?head\s*-?\s*(?:master|mistress|teacher)/i);
    post = said ? said[0].toLowerCase().replace(/^./, function(c) { return c.toUpperCase(); }).replace(/\s*-?\s*teacher$/, ' Teacher').replace(/^Head\s*-?\s*m/, 'Headm').replace(/^Cent(?:re|er)\s+head/, 'Centre Head')
      : one && one.group === 'GSSS' ? 'Principal' : one && one.group === 'GHS' ? 'Headmaster' : one && one.group === 'GMS' ? 'Incharge' : one && one.group === 'CGPS' ? 'Centre Head Teacher' : one && one.group === WARDENS ? 'Warden' : 'Head Teacher';
    name = officeName_(office);
    const block = one ? blockName_(one.block) : '';
    address = [name, block ? 'Education Block ' + block : ''].filter(Boolean);
  } else {
    post = type === 'BPO' ? 'Block Project Officer' : 'Block Elementary Education Officer';
    name = place;
    address = ['Education Block ' + place];
  }
  // The user's own wording (27 Dec 2026).
  const title = post + (type === 'BPO' ? ' (Samagra Shiksha)' : ''), district = 'District Chamba, Himachal Pradesh.';
  return { name: post + ', ' + name, office: office, prefix: '', fileId: own ? own.id : '', ratio: own ? own.ratio : 0,
    heading: ['Office of the ' + title].concat(address).map(function(l) { return (l === name ? fullSchoolName_(l) : l) + ','; }).concat(district),   // a line each: together they are too long
    signature: ['Yours faithfully,\n\n\n\n' + title].concat(address, district.replace(', ', ',\n')).join(',\n') };
}

/**
 * The office outside DIET whose heading this letter gets, or '' (DIET's letterheads, and "From me").
 * r: the "Letter Actions" row that is answered, or null. Refuses the name of an office that is not theirs.
 */
function letterOffice_(me, sender, r) {
  sender = String(sender || '');
  if (OWN_LETTER.test(sender)) return '';
  const offices = r && isSchoolItem_(r) ? [itemOffice_(r)] : outsideOffices_(me.email);
  const office = offices.find(function(o) { return officeSender_(o).name === sender; });
  if (!office && (offices.length || sender && !LETTERS.SENDERS.some(function(x) { return x.name === sender; }))) {
    throw new Error('This letterhead is not of your office. Reload the page and choose who the letter is from.');
  }
  return office || '';
}

/** The office for the page. charge: which of a person's offices it is, as in the letters (itemForClient_). */
function officeSenderForClient_(office, me) {
  const x = officeSender_(office), head = outsideHead_(office);
  return { name: x.name, prefix: '', signature: x.signature, office: office, charge: officeName_(office),
    canChange: outsideOffices_(me.email).indexOf(office) !== -1 && canChangeLetterhead_(me, office),
    people: head ? [{ email: head.email, name: head.name, designation: head.designation }] : [] };
}

/** For the page: whom this person's letters can be from, besides themselves. */
function sendersForClient_(me) {
  const offices = outsideOffices_(me.email);
  return offices.length ? offices.map(function(o) { return officeSenderForClient_(o, me); })
    : LETTERS.SENDERS.map(function(x) { return { name: x.name, prefix: x.prefix, signature: x.signature, people: signatories_(x.post) }; });
}

/** The head of the office; anybody of the office while Staff names no head. */
function canChangeLetterhead_(me, office) {
  const head = outsideHead_(office);
  return !head || head.email === me.email;
}
function letterheadOffice_(office) {
  const me = letterUser_();
  office = String(office || '');
  if (outsideOffices_(me.email).indexOf(office) === -1) throw new Error('This is not the letterhead of your office.');
  if (!canChangeLetterhead_(me, office)) throw new Error('Only the head of the office can change its letterhead.');
  return { me: me, office: office };
}

/** The heading in use: { heading: [lines], data (PNG of their own letterhead, or '') }. */
function getOfficeLetterhead(office) {
  return shownLetterhead_(letterheadOffice_(office).office);
}
function shownLetterhead_(office) {
  const x = officeSender_(office);
  return { heading: x.heading, data: x.fileId ? letterheadData_(x) : '' };
}

/** payload: { office, data (PNG, made on the page from any picture) }. */
function saveOfficeLetterhead(payload) {
  payload = payload || {};
  const at = letterheadOffice_(payload.office);
  const bytes = Utilities.base64Decode(String(payload.data || ''));
  if (bytes.length < 100 || (bytes[0] & 255) !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) throw new Error('Choose a picture (JPG or PNG).');
  if (bytes.length > OWN_LETTERHEAD.MAX_BYTES) throw new Error('This picture is too large.');
  const size = function(n) { return bytes.slice(n, n + 4).reduce(function(v, b) { return v * 256 + (b & 255); }, 0); };
  const ratio = size(20) / size(16);
  if (!(ratio >= OWN_LETTERHEAD.MIN_RATIO && ratio <= OWN_LETTERHEAD.MAX_RATIO)) {
    throw new Error('Choose a picture of the heading only, not of the whole page: it must be much wider than it is high.');
  }
  const id = savedFolder_().createFile(Utilities.newBlob(bytes, 'image/png', 'Letterhead ' + at.office.replace(':', ' ') + '.png')).getId();
  putLetterhead_(at, JSON.stringify({ id: id, ratio: ratio }));
  return shownLetterhead_(at.office);
}

/** Back to the plain heading. */
function removeOfficeLetterhead(office) {
  const at = letterheadOffice_(office);
  putLetterhead_(at, '');
  return shownLetterhead_(at.office);
}

function putLetterhead_(at, value) {
  let old = null;
  withScriptLock_(function() {
    const props = PropertiesService.getScriptProperties(), key = OWN_LETTERHEAD.PROP + at.office;
    old = ownLetterhead_(at.office);
    if (value) props.setProperty(key, value); else props.deleteProperty(key);
  });
  if (old) trashDriveFile_(old.id);
  audit_(at.me.email, value ? 'LETTERHEAD_SAVED' : 'LETTERHEAD_REMOVED', at.office, '');
}
