/**
 * DIET Chamba WebSite - the letterheads of the block offices (user, 27 Dec 2026)
 *
 * A letter of a block project office is never on the letterhead of DIET or of the DPO. Each block has a
 * colourful letterhead of its own without a logo, letterheads/bpo-<block>.png in the website's GitHub
 * repository (made with tools/block-letterheads.js). The Block Project Officer can put their logo on it, or
 * upload their own letterhead in its place. That picture is kept in the owner's own Drive folder
 * (savedFolder_) and named in the script property LETTERHEAD_BPO:<block>.
 *
 * The block office numbers its letters itself: they are not in the despatch register of DIET.
 */
const BLOCK_LETTERHEAD = {
  NAME: 'Block Project Officer, ',
  RATIO: 220 / 1400,
  COLOR: '#075e3a',
  PROP: 'LETTERHEAD_',
  MAX_BYTES: 5 * 1024 * 1024,
  MIN_RATIO: 0.05, MAX_RATIO: 0.4   // height / width: the heading only, not the whole page
};

/** The block project office of this person ('BPO:<block>'), also as a second charge, or ''. */
function blockOfficeOf_(email) {
  const p = getPeople_().find(function(x) { return x.email === normaliseEmail_(email); });
  const office = officeKeyOf_(p);
  return /^BPO:/.test(office) ? office : secondCharge_(p);
}

/** The Block Project Officer of this office, one of getPeople_, or undefined. */
function blockOfficer_(office) {
  const staff = officeStaff_(office);
  return chargeHolder_(office) || staff.find(function(p) { return p.head; }) ||
    staff.find(function(p) { return isHeadDesignation_('BPOs', p.designation); });
}

/** Their own picture: { id, ratio, logo (true: the website's letterhead with their logo on it) }, or null. */
function ownLetterhead_(office) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(BLOCK_LETTERHEAD.PROP + office) || 'null'); } catch (e) { return null; }
}

/** The block office as the sender of a letter, like an entry of LETTERS.SENDERS. */
function blockSender_(office) {
  const block = office.slice('BPO:'.length);
  const own = ownLetterhead_(office);
  const officer = blockOfficer_(office);
  return { name: BLOCK_LETTERHEAD.NAME + block, office: office, block: block, prefix: '', color: BLOCK_LETTERHEAD.COLOR,
    letterhead: 'letterheads/bpo-' + block.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png',
    fileId: own ? own.id : '', ratio: own ? own.ratio : BLOCK_LETTERHEAD.RATIO,
    email: (!own || own.logo) && officer && isValidEmail_(officer.email) ? officer.email : '',   // from Staff; their own letterhead has its own
    signature: 'Yours faithfully,\n\n\n\nBlock Project Officer,\nSamagra Shiksha,\nBlock ' + block + ',\nDistrict Chamba (H.P.).' };
}

/** The sender with this name, or undefined. Whether the person may use it: checkSender_. */
function senderNamed_(name) {
  name = String(name || '');
  return LETTERS.SENDERS.find(function(x) { return x.name === name; }) ||
    (name.indexOf(BLOCK_LETTERHEAD.NAME) === 0 ? blockSender_('BPO:' + name.slice(BLOCK_LETTERHEAD.NAME.length)) : undefined);
}

/** A block office writes on its own letterhead, and nobody else does. "From me" is checked by itself. */
function checkSender_(me, name) {
  if (OWN_LETTER.test(String(name))) return;
  const mine = blockOfficeOf_(me.email), sender = senderNamed_(name);
  if (mine ? !sender || sender.office !== mine : sender && sender.block) throw new Error('This letterhead is not of your office. Reload the page and choose who the letter is from.');
}

/** For the page: whom this person's letters can be from, besides themselves. */
function sendersForClient_(me) {
  const office = blockOfficeOf_(me.email);
  if (!office) return LETTERS.SENDERS.map(function(x) { return { name: x.name, prefix: x.prefix, signature: x.signature, people: signatories_(x.post) }; });
  const x = blockSender_(office), officer = blockOfficer_(office);
  return [{ name: x.name, prefix: '', signature: x.signature, block: x.block, canChange: canChangeLetterhead_(me, office),
    people: officer ? [{ email: officer.email, name: officer.name, designation: officer.designation }] : [] }];
}

/** The officer of the block; anybody of the office while Staff names no officer. */
function canChangeLetterhead_(me, office) {
  const officer = blockOfficer_(office);
  return !officer || officer.email === me.email;
}
function letterheadOffice_(change) {
  const me = letterUser_();
  const office = blockOfficeOf_(me.email);
  if (!office) throw new Error('Only a block project office has a letterhead of its own here.');
  if (change && !canChangeLetterhead_(me, office)) throw new Error('Only the Block Project Officer can change the letterhead.');
  return { me: me, office: office };
}

/** The letterhead in use: { data (PNG), own (their own picture), logo, plain (PNG without their logo, when a logo is on it) }. */
function getOfficeLetterhead() {
  const sender = blockSender_(letterheadOffice_(false).office), own = ownLetterhead_(sender.office);
  return { data: letterheadData_(sender), own: !!own, logo: !!(own && own.logo), email: sender.email,
    blank: own ? letterheadData_(Object.assign({}, sender, { fileId: '' })) : '' };
}

/** payload: { data (PNG, made on the page from any picture), ratio, logo }. */
function saveOfficeLetterhead(payload) {
  const at = letterheadOffice_(true);
  payload = payload || {};
  const bytes = Utilities.base64Decode(String(payload.data || ''));
  if (bytes.length < 100 || (bytes[0] & 255) !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) throw new Error('Choose a picture (JPG or PNG).');
  if (bytes.length > BLOCK_LETTERHEAD.MAX_BYTES) throw new Error('This picture is too large.');
  const size = function(n) { return bytes.slice(n, n + 4).reduce(function(v, b) { return v * 256 + (b & 255); }, 0); };
  const ratio = size(20) / size(16);
  if (!(ratio >= BLOCK_LETTERHEAD.MIN_RATIO && ratio <= BLOCK_LETTERHEAD.MAX_RATIO)) {
    throw new Error('Choose a picture of the heading only, not of the whole page: it must be much wider than it is high.');
  }
  const id = savedFolder_().createFile(Utilities.newBlob(bytes, 'image/png', 'Letterhead ' + at.office.replace(':', ' ') + '.png')).getId();
  putLetterhead_(at, JSON.stringify({ id: id, ratio: ratio, logo: payload.logo === true }));
  return getOfficeLetterhead();
}

/** Back to the website's letterhead without a logo. */
function removeOfficeLetterhead() {
  putLetterhead_(letterheadOffice_(true), '');
  return getOfficeLetterhead();
}

function putLetterhead_(at, value) {
  let old = null;
  withScriptLock_(function() {
    const props = PropertiesService.getScriptProperties(), key = BLOCK_LETTERHEAD.PROP + at.office;
    old = ownLetterhead_(at.office);
    if (value) props.setProperty(key, value); else props.deleteProperty(key);
  });
  if (old) trashDriveFile_(old.id);
  audit_(at.me.email, value ? 'LETTERHEAD_SAVED' : 'LETTERHEAD_REMOVED', at.office, '');
}
