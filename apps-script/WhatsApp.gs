/**
 * DIET Chamba WebSite - WhatsApp alongside emails (user, 20 Dec 2026)
 *
 * Free "tap to send": whenever a staff action emails someone, the same message is offered on
 * WhatsApp to the person who did the action. The page shows a "Send on WhatsApp" button per
 * person; it opens WhatsApp (phone or WhatsApp Web) with the message typed in, and the sender
 * presses Send there. Nothing is sent by itself, so no WhatsApp Business account is needed.
 * The number is the person's WhatsApp number in the Staff sheet (column I), found by email.
 * Automatic emails from timers (morning reminders) are not offered: nobody is there to tap.
 *
 * How it works: the email senders call whatsAppNote_(); staffCall() (StaffSignIn.gs) empties the
 * list before each staff action and adds it to the action's answer as "whatsapp".
 */

const WHATSAPP_MAX_TEXT = 1500;   // keeps the wa.me link a safe length

let WA_OUTBOX_ = [];

/** Notes that an email went (or was meant to go) to these addresses. Never throws. */
function whatsAppNote_(to, subject, body) {
  try {
    String(to || '').split(',').forEach(function(e) {
      e = normaliseEmail_(e);
      if (!isValidEmail_(e)) return;
      WA_OUTBOX_.push({ email: e, subject: String(subject || ''), body: String(body || '') });
    });
  } catch (e) { /* only a help */ }
}

/** Starts a new staff action with an empty list. */
function whatsAppReset_() {
  WA_OUTBOX_ = [];
}

/** A WhatsApp number for wa.me links: 91 and the 10 digits, or '' when there is none. */
function whatsAppNumber_(mobile) {
  const k = mobileKey_(mobile);
  return k ? '91' + k : '';
}

/**
 * The noted messages, one per person, with their name and WhatsApp number from the Staff sheet:
 * [{ email, name, number, text }]. number is '' when the person has no WhatsApp number there.
 */
function whatsAppTake_() {
  const list = WA_OUTBOX_;
  WA_OUTBOX_ = [];
  if (!list.length) return [];
  PEOPLE_CONTACTS_MEMO_ = null;   // the action may just have changed a person
  let people = {};
  try { people = peopleContacts_(); } catch (e) { people = {}; }
  let names = {};
  try { names = peopleNames_(); } catch (e) { names = {}; }
  const byEmail = {};
  const order = [];
  list.forEach(function(x) {
    if (!byEmail[x.email]) { byEmail[x.email] = []; order.push(x.email); }
    byEmail[x.email].push(x);
  });
  return order.map(function(email) {
    const p = people[email] || {};
    const parts = byEmail[email].map(function(x) {
      return '*' + x.subject + '*' + (x.body ? '\n\n' + x.body : '');
    });
    let text = '[DIET Chamba]\n' + parts.join('\n\n---\n\n');
    if (text.length > WHATSAPP_MAX_TEXT) text = text.slice(0, WHATSAPP_MAX_TEXT - 3) + '...';
    return { email: email, name: p.name || names[email] || email, number: whatsAppNumber_(p.mobile), text: text };
  });
}

/** Adds the noted WhatsApp messages to a staff action's answer (an object), if any. */
function withWhatsApp_(result) {
  if (!WA_OUTBOX_.length) return result;
  const list = whatsAppTake_();
  if (!list.length) return result;
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    result.whatsapp = list;
    return result;
  }
  return result;   // other answers stay as they are
}
