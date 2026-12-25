/**
 * DIET Chamba website - office mail helper
 *
 * A very small Apps Script project that lives in the OFFICE Gmail account (not the website
 * owner's). The website asks it to send an email, so the email comes from the office address.
 * It can only send email: it cannot read the mailbox, Drive or anything else.
 *
 * It obeys only this website. Every request is signed with a secret key that is made here by
 * setup() and saved once in the website's Owner tools. The key itself is never sent with a
 * request and must never be put in the (public) GitHub repository. A request that is unsigned,
 * changed, or older than 10 minutes is refused, and a repeated request does not send twice.
 *
 * How to set it up: OFFICE_MAIL.md in the website's repository.
 */

// Only for the tests below. Type the addresses between the quotes, here in the office account only.
const TEST_PERSON = '';   // your own email address
const TEST_GROUP = '';    // a small Google Group with at least 3 members who know about the test

const KEY_PROP = 'MAIL_KEY';
const MAX_AGE_MS = 10 * 60 * 1000;
const REMEMBER_SECONDS = 6 * 60 * 60;   // answers are kept, so a repeated request is not sent again
const MAX_PER_MESSAGE = 50;             // Google's limit for scripts

/** Run this once in the editor. It shows the key to paste into the website's Owner tools. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(KEY_PROP)) {
    props.setProperty(KEY_PROP, (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  }
  Logger.log('This helper sends from: ' + Session.getEffectiveUser().getEmail());
  Logger.log('Emails left today: ' + MailApp.getRemainingDailyQuota() + ' recipients');
  Logger.log('KEY (paste it only into the website\'s Owner tools, show it to nobody):');
  Logger.log(props.getProperty(KEY_PROP));
}

/** If the key was seen by someone: run this, then paste the new key into Owner tools. */
function makeNewKey() {
  PropertiesService.getScriptProperties().deleteProperty(KEY_PROP);
  setup();
}

/** Test 1: one email with a small PDF to TEST_PERSON only. The website is not involved. */
function testEmail() {
  runTest_(TEST_PERSON, 'TEST_PERSON');
}

/** Test 2: one email to TEST_GROUP. Shows whether Google counts the group as one recipient. */
function testGroup() {
  const used = runTest_(TEST_GROUP, 'TEST_GROUP');
  if (used === null) return;
  Logger.log(used === 1 ? 'RESULT: the group counted as ONE recipient.'
    : used > 1 ? 'RESULT: the group counted as ' + used + ' recipients.'
    : 'RESULT: not clear yet. Wait a minute, run setup and compare "Emails left today" with the number before.');
}

/** Sends the test to one address and returns how many recipients it used, or null when not sent. */
function runTest_(address, name) {
  address = String(address).trim();
  if (!address) { Logger.log('Nothing was sent. Type the address between the quotes of ' + name + ' at the top, press Save and run again.'); return null; }
  const before = MailApp.getRemainingDailyQuota();
  const pdf = Utilities.newBlob('<h2>DIET Chamba</h2><p>Test attachment. \u092a\u0930\u0940\u0915\u094d\u0937\u0923</p>', 'text/html', 'test.html').getAs('application/pdf');
  const out = send_({ to: [address], subject: '[DIET Chamba] Test email, please ignore', name: 'DIET Chamba',
    body: 'This is a test of the office mail helper. No action is needed.',
    attachments: [{ name: 'Test letter.pdf', mime: 'application/pdf', data: Utilities.base64Encode(pdf.getBytes()) }] });
  if (!out.sent) { Logger.log('NOT SENT: ' + out.error); return null; }
  Utilities.sleep(5000);   // Google may take a moment to update the number
  const after = MailApp.getRemainingDailyQuota();
  Logger.log('Sent to ' + address + ' from ' + Session.getEffectiveUser().getEmail());
  Logger.log('Recipients left today: before ' + before + ', after ' + after);
  return before - after;
}

function doGet() {
  return ContentService.createTextOutput('The DIET Chamba mail helper is running. It only answers the website.');
}

/**
 * Body: { id, ts, payload (JSON text), sig }. sig = HMAC-SHA256 of "id.ts.payload" with the key.
 * payload: { do: 'status' } or { do: 'send', to: [], cc: [], subject, body, name, attachments: [{ name, mime, data }] }.
 * Answer: { ok, sent, error, address, left }. sent is true, false (certainly not sent) or null (not known).
 */
function doPost(e) {
  let out;
  try {
    out = answer_(JSON.parse(e.postData.contents));
  } catch (err) {
    out = { ok: false, sent: false, error: 'The request could not be read.' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function answer_(req) {
  const refused = { ok: false, sent: false, error: 'Refused: the request is not from the website, or the key is different.' };
  const key = PropertiesService.getScriptProperties().getProperty(KEY_PROP);
  if (!key) return { ok: false, sent: false, error: 'Run setup() in the mail helper first.' };
  const id = String(req.id || ''), ts = String(req.ts || ''), payload = String(req.payload || '');
  if (!/^[\w-]{8,80}$/.test(id) || !/^\d{13}$/.test(ts)) return refused;
  if (!same_(sign_(id + '.' + ts + '.' + payload, key), String(req.sig || ''))) return refused;
  if (Math.abs(Date.now() - Number(ts)) > MAX_AGE_MS) return { ok: false, sent: false, error: 'Refused: the request is too old.' };

  const p = JSON.parse(payload);
  if (p.do === 'status') {
    return { ok: true, sent: false, address: Session.getEffectiveUser().getEmail(), left: MailApp.getRemainingDailyQuota() };
  }
  if (p.do !== 'send') return { ok: false, sent: false, error: 'Unknown request.' };

  // The same request again (the website did not hear the answer): the first answer, no second email.
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, sent: false, error: 'The mail helper is busy. Try again in a minute.' };
  try {
    const before = cache.get('ID_' + id);
    if (before) return JSON.parse(before);
    cache.put('ID_' + id, JSON.stringify({ ok: false, sent: null, error: 'This email is still being sent.' }), REMEMBER_SECONDS);
  } finally {
    lock.releaseLock();
  }
  const out = send_(p);
  try {
    if (out.sent === false) cache.remove('ID_' + id);   // certainly not sent: it may be tried again
    else cache.put('ID_' + id, JSON.stringify(out), REMEMBER_SECONDS);
  } catch (err) { /* the email itself is done: its answer must still reach the website */ }
  return out;
}

function send_(p) {
  const no = function(text) { return { ok: false, sent: false, error: text }; };
  const valid = function(x) { return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(x); };
  const to = (p.to || []).map(String), cc = (p.cc || []).map(String);
  const all = to.concat(cc);
  if (!to.length) return no('No recipient.');
  if (!all.every(valid)) return no('An email address is not valid.');
  if (all.length > MAX_PER_MESSAGE) return no('At most ' + MAX_PER_MESSAGE + ' addresses in one email.');
  let options;
  try {
    const left = MailApp.getRemainingDailyQuota();
    if (left < all.length) return no('The office address can reach only ' + left + ' more recipient(s) today.');
    options = { name: String(p.name || 'DIET Chamba').slice(0, 100) };
    if (cc.length) options.cc = cc.join(',');
    options.attachments = (p.attachments || []).map(function(a) {
      return Utilities.newBlob(Utilities.base64Decode(String(a.data)), String(a.mime), String(a.name));
    });
  } catch (err) {
    return no(String(err && err.message ? err.message : err));
  }
  try {
    MailApp.sendEmail(to.join(','), String(p.subject || '').slice(0, 240), String(p.body || ''), options);
  } catch (err) {
    return no(String(err && err.message ? err.message : err));
  }
  let left = null;
  try { left = MailApp.getRemainingDailyQuota(); } catch (err) { /* it was sent */ }
  return { ok: true, sent: true, left: left };
}

function sign_(text, key) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, key, Utilities.Charset.UTF_8));
}

function same_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
