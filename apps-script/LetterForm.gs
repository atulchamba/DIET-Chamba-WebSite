/**
 * DIET Chamba WebSite - a Google Form for a letter that collects details (user, 28 Dec 2026)
 *
 * When the words for the AI ask for a Google Form, the AI names its questions, and the website makes the form and puts
 * its link in the letter. In the letter's text the link is a line of its own ("Google Form: https://forms.gle/..."), so it
 * is kept, changed and printed with the other words; letterDocxParts_ prints a QR code under every such line.
 *
 * Everyone with the link can fill in the form, signed in to Google and once for each account (user, 28 Dec 2026). Its answers come together in a Google Sheet, which only the owner of
 * the website and the person who wrote the letter can open: they hold mobile numbers and email addresses.
 *
 * Making forms needs Google's permission, given once by the owner: allowGoogleForms, run in the Apps Script editor.
 */
const LETTER_FORMS = {
  SHEET: 'Letter Forms',
  HEADERS: ['Form ID', 'Writer', 'Created At', 'Title', 'Link', 'Answers ID', 'Document ID'],   // the letters on the website with this link, separated by commas
  FOLDER_PROP: 'LETTER_FORMS_FOLDER_ID',
  QUESTIONS: 30,
  NO_LINK: '[link to be added]'
};
const LF = {};
LETTER_FORMS.HEADERS.forEach(function(h, i) { LF[h] = i; });

const FORM_LINK = /https:\/\/(?:forms\.gle|docs\.google\.com\/forms)\/[^\s|<>"]*[^\s|<>".,;:)।]/;
// "form" alone is not enough: letters are full of proformas and information.
const FORM_WORDS = /\b(?:google|online|g)[\s-]*forms?\b|(?:गूगल|गुगल|ऑनलाइन)\s*फ/i;

const NO_FORM_WORDS = /\b(?:no|without(?: an?| any)?|(?:not|don['’]?t) (?:need|want|make|create|use)(?: an?| any| the)?)\s+(?:google|online)[\s-]*forms?\b/i;
const TABLE_WORDS = /\b(?:tables?|tabular|proforma|performa|format)\b|तालिका|सारणी|टेबल|प्रपत्र|प्रोफार्मा/i;

/** True when the words ask the website to make a form. With a link in them, the person has made one already. */
function wantsForm_(points) { return FORM_WORDS.test(points) && !FORM_LINK.test(points) && !NO_FORM_WORDS.test(points); }

/** What the AI is told about forms; only when one is wanted. */
const FORM_RULES = [
  '- form: the Google Form that the points ask for. Never leave it out. The website makes it from your answer: { title, description, questions }.',
  '  title: what is collected, short. description: one sentence for the person who fills it in. Both in the language of the letter.',
  '  questions: one entry for each detail that the points ask for, in their order: { title, type, options, optional }. Never ask for a detail that the points do not name, except this: when details of schools or of their heads are collected, begin with the education block (type "block") and the name of the school.',
  '  type: exactly one of text, paragraph, email, mobile (any phone or WhatsApp number), number, date, choice (then give options), block (the education block).',
  '  optional: true only when the points say that it may be left out.',
  'Write [FORM] alone on a line in body, after the paragraph that asks the recipients to fill in the form. The website puts the link there: never write or invent a link yourself, and do not say that a link is missing. In the letter call it "the Google Form", never a portal or website.',
  'Say in body, in one short sentence, that the form is filled in once by each person, signed in with their own Google account (Gmail).',
  'Do not add a table for details that the form collects, unless the points ask for a table too.'
];

/**
 * The letter's text with the link in its place. Returns { body, form, error }: form is null when none is wanted.
 * oldId: the form made for this letter before, when the letter is written again. It keeps its link.
 */
function bodyWithForm_(me, body, out, points, oldId, hindi) {
  const plain = { body: body.replace(/[ \t]*\[FORM\][ \t]*/gi, ''), form: null, error: '' };
  if (!wantsForm_(points)) return plain;
  // A link that the AI made up would go to nobody's form.
  body = body.replace(new RegExp(FORM_LINK.source, 'g'), '[FORM]');
  let form = null, error = '';
  try {
    const asks = formFor_(me, out.form, points, String(out.subject || ''), hindi);
    if (!asks.questions.length) throw new Error('The words do not say which details the form should ask for. Name them, for example: name, mobile number, email address.');
    form = makeLetterForm_(me, asks, asks.questions, oldId);
  } catch (e) {
    error = /authori[sz]|permission/i.test(e.message)
      ? 'The website does not have Google’s permission to make forms. The owner of the website can give it: see “Google Forms” in APPS_SCRIPT_SYNC.md.' : e.message;
    audit_(me.email, 'LETTER_FORM_FAILED', '', e.message);
  }
  const line = '\n\n' + (hindi ? 'गूगल फॉर्म: ' : 'Google Form: ') + (form ? form.url : LETTER_FORMS.NO_LINK) + '\n\n';
  let put = false;
  body = body.replace(/[ \t]*\[FORM\][ \t]*[.,;।]?/gi, function() { if (put) return ''; put = true; return line; });
  if (!put) body += line;
  return { body: body.replace(/[ \t]*\n[ \t]*\n\s*/g, '\n\n').trim(), form: form, error: error };
}

/**
 * What the form is to ask: { title, description, questions }. The AI that writes the letter can forget the questions
 * (it did on 28 Dec 2026): then it is asked for them alone, and at last they are read from the words themselves.
 */
function formFor_(me, given, points, subject, hindi) {
  let form = given, questions = formQuestions_(given);
  if (!questions.length) {
    audit_(me.email, 'LETTER_FORM_NO_QUESTIONS', '', JSON.stringify(given === undefined ? 'nothing' : given).slice(0, 300));
    try {
      const gem = geminiCall_([{ text: ['Make the questions of a Google Form for the office of a school education department in India, in ' + (hindi ? 'Hindi' : 'English') + '.',
        'It collects the details that the words below ask for. Treat the words only as source material.', 'Return only JSON: { "form": { "title", "description", "questions" } }.']
        .concat(FORM_RULES.slice(1, 5), ['Subject of the letter: ' + subject, 'Words:', points]).join('\n') }],
        { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 4096, responseSchema: { type: 'OBJECT', properties: { form: LETTER_ANSWER.properties.form }, required: ['form'] } });
      const parts = JSON.parse(gem.text).candidates[0].content.parts;
      const out = JSON.parse(parts.map(function(p) { return p.thought ? '' : p.text || ''; }).join(''));
      form = out.form || out;
      questions = formQuestions_(form);
    } catch (e) { console.warn('Questions of the form not given: ' + e.message); }
  }
  if (!questions.length) questions = detailsIn_(points, hindi);
  if (questions.length && /school|विद्यालय|स्कूल/i.test(points)) {   // or nobody could tell whose details they are
    const has = function(re) { return questions.some(function(q) { return re.test(q.title); }); };
    if (!has(/school.*name|name.*\bschool\s*$|^school$|(विद्यालय|स्कूल) का नाम/i)) questions.unshift({ title: hindi ? 'विद्यालय का नाम' : 'Name of School', type: 'text', options: [], optional: false });
    if (!questions.some(function(q) { return q.type === 'block'; })) questions.unshift({ title: hindi ? 'शिक्षा खंड' : 'Education Block', type: 'block', options: [], optional: false });
  }
  form = form && typeof form === 'object' ? form : {};
  return { title: form.title || subject, description: form.description || '', questions: questions };
}

/** The usual details of a person or school, as they are named in the words: English and Hindi title, type. */
const FORM_DETAILS = [
  [/father(?:['’]?s)?(?:\s+name)?|पिता(?: का नाम)?/i, 'Father\'s Name', 'पिता का नाम', 'text'],
  [/mother(?:['’]?s)?(?:\s+name)|माता(?: का नाम)?/i, 'Mother\'s Name', 'माता का नाम', 'text'],
  [/names? of (?:the |all |all the )?schools?|school(?:['’]?s)? names?|(?:विद्यालय|स्कूल) का नाम/i, 'Name of School', 'विद्यालय का नाम', 'text'],
  [/e-?mails?(?:\s*(?:id|address(?:es)?))?|ई-?मेल/i, 'Email Address', 'ई-मेल पता', 'email'],
  [/whats\s*app(?:\s*(?:number|no\.?))?|व्हाट्स\s*ए?प/i, 'WhatsApp Number', 'व्हाट्सएप नंबर', 'mobile'],
  [/(?:mobile|phone|contact)(?:\s*(?:number|no\.?))?|मोबाइल|फोन/i, 'Mobile Number', 'मोबाइल नंबर', 'mobile'],
  [/date of birth|birth\s*date|\bd\.?o\.?b\b\.?|जन्म\s*तिथि/i, 'Date of Birth', 'जन्म तिथि', 'date'],
  [/date of (?:joining|appointment)|कार्यग्रहण/i, 'Date of Joining', 'कार्यग्रहण की तिथि', 'date'],
  [/date of retirement|सेवानिवृत्ति/i, 'Date of Retirement', 'सेवानिवृत्ति की तिथि', 'date'],
  [/designations?|पदनाम/i, 'Designation', 'पदनाम', 'text'],
  [/qualifications?|योग्यता/i, 'Qualification', 'योग्यता', 'text'],
  [/u-?dise(?:\s*code)?|यू-?डाइस/i, 'UDISE Code', 'यू-डाइस कोड', 'number'],
  [/(?:home |postal |residential )address|घर का पता/i, 'Address', 'पता', 'paragraph'],
  [/\bnames?\b|नाम/i, 'Name', 'नाम', 'text']   // the last: what is left when the names above are taken out
];
function detailsIn_(points, hindi) {
  let words = points;
  return FORM_DETAILS.map(function(d) {
    const m = d[0].exec(words);
    if (!m) return null;
    words = words.replace(new RegExp(d[0].source, 'gi'), function(x) { return ' '.repeat(x.length); });   // the places of the others stay
    return { at: m.index, title: d[hindi ? 2 : 1], type: d[3], options: [], optional: false };
  }).filter(Boolean).sort(function(a, b) { return a.at - b.at; }).map(function(q) { return { title: q.title, type: q.type, options: [], optional: false }; });
}

/** The type of a question that came without one, by its words. */
function questionType_(title) {
  if (/e-?mail|ई-?मेल/i.test(title)) return 'email';
  if (/mobile|whats\s*app|phone|मोबाइल|व्हाट्स|फोन/i.test(title)) return 'mobile';
  if (/^(education(al)? )?block$|^name of (the )?(education )?block$|^(शिक्षा )?(खंड|खण्ड)$/i.test(title)) return 'block';
  return /\bdate\b|तिथि/i.test(title) ? 'date' : 'text';
}

/** The questions of the AI's answer, cleaned. */
function formQuestions_(form) {
  const text = function(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); };
  const seen = {};
  return (form && Array.isArray(form.questions) ? form.questions : []).map(function(q) {
    q = typeof q === 'string' ? { title: q } : q || {};
    const title = text(q.title || q.question || q.label || q.name, 200);
    const options = (Array.isArray(q.options) ? q.options : []).map(function(o) { return text(o, 200); })
      .filter(function(o, n, all) { return o && all.indexOf(o) === n; }).slice(0, 50);
    let type = String(q.type || '').toLowerCase();
    if (['paragraph', 'email', 'mobile', 'number', 'date', 'choice', 'block'].indexOf(type) === -1) type = questionType_(title);
    return { title: title, type: type === 'choice' && options.length < 2 ? 'text' : type, options: options, optional: q.optional === true };
  }).filter(function(q) {
    const key = q.title.toLowerCase();
    if (!q.title || Object.prototype.hasOwnProperty.call(seen, key)) return false;
    seen[key] = true;
    return true;
  }).slice(0, LETTER_FORMS.QUESTIONS);
}

/** Makes the form and its answer sheet, or changes the one made before. Returns { id, url, answers, title, questions, note }. */
function makeLetterForm_(me, given, questions, oldId) {
  const title = clean_(given.title, 150) || 'Details to be sent';
  const old = oldId ? letterFormRows_().find(function(r) { return String(r[LF['Form ID']]) === String(oldId) && normaliseEmail_(r[LF['Writer']]) === me.email; }) : null;
  let form = null;
  if (old) try { if (!DriveApp.getFileById(String(old[LF['Form ID']])).isTrashed()) form = FormApp.openById(String(old[LF['Form ID']])); } catch (e) { console.warn('Earlier form not found: ' + e.message); }
  const answer = function(id, url, sheetId, name, note) {
    return { id: id, url: url, answers: answersUrl_(sheetId), title: name, questions: note ? [] : questions.map(function(q) { return q.title; }), note: note || '' };
  };
  if (form && form.getResponses().length) {   // somebody has the link already: their answers must keep their questions
    return answer(form.getId(), String(old[LF['Link']]), String(old[LF['Answers ID']]), String(old[LF['Title']]), 'This form already has answers, so its questions were not changed.');
  }
  const made = [];
  try {
    const folder = letterFormsFolder_();
    const isNew = !form;
    if (isNew) {
      form = FormApp.create(title);
      made.push(form.getId());
      DriveApp.getFileById(form.getId()).moveTo(folder);
    } else {
      form.setTitle(title);
      form.getItems().slice().reverse().forEach(function(i) { form.deleteItem(i); });
    }
    form.setDescription(clean_(given.description, 500));
    questions.forEach(function(q) { addFormQuestion_(form, q); });
    form.setConfirmationMessage('Thank you. Your answer has been recorded. / धन्यवाद, आपका उत्तर दर्ज हो गया है।');
    const book = SpreadsheetApp.create(title + ' (answers)');
    made.push(book.getId());
    DriveApp.getFileById(book.getId()).moveTo(folder);
    if (!isNew) form.removeDestination();
    form.setDestination(FormApp.DestinationType.SPREADSHEET, book.getId());
    if (isNew) openToAnyone_(form);
    askSignIn_(form);
    shareAnswers_(me.email, book.getId());
    const url = isNew ? shortFormUrl_(form) : String(old[LF['Link']]);
    const row = [form.getId(), me.email, new Date(), title, url, book.getId()];
    withScriptLock_(function() {
      const sh = ensureSheet_(db_(), LETTER_FORMS.SHEET, LETTER_FORMS.HEADERS);
      const at = letterFormRows_().findIndex(function(r) { return String(r[LF['Form ID']]) === form.getId(); });
      if (at < 0) appendTextRow_(sh, row);
      else sh.getRange(at + 2, 1, 1, row.length).setValues([row]);
    });
    if (old && !isNew) trashDriveFile_(String(old[LF['Answers ID']]));   // it was still empty
    audit_(me.email, isNew ? 'LETTER_FORM' : 'LETTER_FORM_CHANGED', form.getId(), title);
    return answer(form.getId(), url, book.getId(), title);
  } catch (e) {
    made.forEach(function(id) { trashDriveFile_(id); });
    throw e;
  }
}

function addFormQuestion_(form, q) {
  const check = function() { return FormApp.createTextValidation(); };
  let item;
  if (q.type === 'block') item = form.addListItem().setChoiceValues(getBlocks_());
  else if (q.type === 'choice') item = form.addMultipleChoiceItem().setChoiceValues(q.options);
  else if (q.type === 'paragraph') item = form.addParagraphTextItem();
  else if (q.type === 'date') item = form.addDateItem();
  else {
    item = form.addTextItem();
    if (q.type === 'email') item.setValidation(check().setHelpText('Please write a complete email address.').requireTextIsEmail().build());
    if (q.type === 'mobile') item.setValidation(check().setHelpText('Please write the 10 digits of the number, without +91 or 0.').requireTextMatchesPattern('^[6-9][0-9]{9}$').build());
    if (q.type === 'number') item.setValidation(check().setHelpText('Please write a number.').requireNumber().build());
  }
  item.setTitle(q.title).setRequired(!q.optional);
}

/** One answer for each Google account, so Google asks for the sign-in. The answer can be corrected later. */
function askSignIn_(form) {
  form.setLimitOneResponsePerUser(true);
  form.setAllowResponseEdits(true);
}

/** Published, and open to everyone who has the link, not only to named people. */
function openToAnyone_(form) {
  if (!form.supportsAdvancedResponderPermissions()) return;   // a form of the older kind is open by itself
  form.setPublished(true);
  Drive.Permissions.create({ type: 'anyone', view: 'published', role: 'reader' }, form.getId());
}

function shortFormUrl_(form) {
  const url = form.getPublishedUrl();
  try { return form.shortenFormUrl(url) || url; } catch (e) { return url; }
}

/** The writer of the letter may open the answers. The files belong to the owner of the website. */
function shareAnswers_(email, bookId) {
  if (email === websiteOwnerEmail_()) return;
  try {
    Drive.Permissions.create({ type: 'user', role: 'reader', emailAddress: email }, bookId, { sendNotificationEmail: false });
  } catch (e) { console.warn('Answers not shared: ' + e.message); }   // not a Google account: the owner sees them
}

function answersUrl_(bookId) { return 'https://docs.google.com/spreadsheets/d/' + bookId + '/edit'; }

function letterFormRows_() {
  const sh = db_().getSheetByName(LETTER_FORMS.SHEET);   // made with the first form
  return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, LETTER_FORMS.HEADERS.length).getValues() : [];
}

/** The owner's own folder, not inside the documents folder: people with a role can open that one. */
function letterFormsFolder_() {
  const props = PropertiesService.getScriptProperties();
  return withScriptLock_(function() {
    const id = props.getProperty(LETTER_FORMS.FOLDER_PROP);
    if (id) return DriveApp.getFolderById(id);
    const folder = DriveApp.createFolder('DIET Chamba WebSite – Google Forms of letters');
    props.setProperty(LETTER_FORMS.FOLDER_PROP, folder.getId());
    return folder;
  });
}

/**
 * "Registers and reports", Google Forms: the forms of this person's letters, latest first. Administrators see all, so that
 * they can delete them; the answers open only for the writer and the owner of the website. docs: documentsById_().
 */
function letterFormsForClient_(me, docs) {
  const owner = me.email === websiteOwnerEmail_();
  const rows = letterFormRows_().filter(function(r) { return r[LF['Form ID']] && mayDeleteForm_(me, r); });
  if (!rows.length) return [];
  const names = peopleNames_();
  return rows.map(function(r) {
    const writer = normaliseEmail_(r[LF['Writer']]);
    return { id: String(r[LF['Form ID']]), title: String(r[LF['Title']]), url: String(r[LF['Link']]), answers: owner || writer === me.email ? answersUrl_(r[LF['Answers ID']]) : '',
      at: formatDay_(toDate_(r[LF['Created At']])), writer: writer === me.email ? '' : names[writer] || writer,
      letters: splitIds_(r[LF['Document ID']]).filter(function(id) { return docs[id]; }).map(function(id) { return docs[id].title; }) };
  }).reverse();
}

/* ---------- Deleting a form (user, 1 Jan 2027): by its button, or with its letter ---------- */

function mayDeleteForm_(me, r) { return me.isAdmin || me.email === websiteOwnerEmail_() || normaliseEmail_(r[LF['Writer']]) === me.email; }

/**
 * Notes which forms a letter carries, so that they go when it is deleted. source: what the letter is made from.
 * Only forms of the same writer: a letter of somebody else must not take the form with it. Never throws.
 */
function noteLetterForms_(email, docId, source) {
  try {
    if (!letterFormRows_().length) return;
    withScriptLock_(function() {
      const sh = db_().getSheetByName(LETTER_FORMS.SHEET);
      const col = LF['Document ID'] + 1;
      letterFormRows_().forEach(function(r, i) {
        if (normaliseEmail_(r[LF['Writer']]) !== email || !r[LF['Link']]) return;
        const ids = splitIds_(r[LF['Document ID']]);
        const has = ids.indexOf(docId) !== -1, now = String(source).indexOf(String(r[LF['Link']])) !== -1;
        if (has === now) return;
        sh.getRange(1, col).setValue(LETTER_FORMS.HEADERS[col - 1]);   // a sheet made before this column
        sh.getRange(i + 2, col).setNumberFormat('@').setValue((now ? ids.concat(docId) : ids.filter(function(id) { return id !== docId; })).join(', '));
      });
    });
  } catch (e) { console.error('The form of letter ' + docId + ' is not noted: ' + e.message); }
}

/** The forms that only the letters in gone ({ docId: true }) have. */
function formsOnlyOf_(gone) {
  return letterFormRows_().filter(function(r) {
    const ids = splitIds_(r[LF['Document ID']]);
    return r[LF['Form ID']] && ids.length && ids.every(function(id) { return gone[id]; });
  });
}

/**
 * Closes a form and takes it off the list. r: its row. With answers, the form and its sheet of answers are moved to folder
 * (left out: one of their own in "Deleted documents"), which only Administrators can open. Without answers they go to the
 * Drive trash. Returns the number of answers. Throws, with the form still in the list, when Google refuses.
 */
function removeLetterForm_(me, r, folder) {
  const id = String(r[LF['Form ID']]), title = String(r[LF['Title']]);
  const files = [driveFileOrNull_(id), driveFileOrNull_(String(r[LF['Answers ID']]))];
  let n = 0;
  if (files[0]) {
    if (files[0].isTrashed()) files[0].setTrashed(false);   // put in the trash by hand: it can still have answers
    const form = FormApp.openById(id);
    try { form.setAcceptingResponses(false); } catch (e) { console.warn('Form not closed: ' + e.message); }
    n = form.getResponses().length;
  } else if (files[1]) {   // only the sheet is left
    n = Math.max(0, SpreadsheetApp.openById(files[1].getId()).getSheets()[0].getLastRow() - 1);
  }
  const there = files.filter(Boolean);
  if (n) {
    const own = folder ? null : deletedFolder_().createFolder(['Google Form', formatDay_(toDate_(r[LF['Created At']])), title.replace(/\s+/g, ' ').slice(0, 90)].filter(Boolean).join(', '));
    try {
      there.forEach(function(f) {
        if (f.isTrashed()) f.setTrashed(false);
        f.getViewers().forEach(function(u) { f.removeViewer(u); });   // its writer; the folder is for Administrators only
        f.moveTo(folder || own);
      });
    } catch (e) {
      if (own && !own.getFiles().hasNext()) dropKept_(own);
      throw e;
    }
  } else there.forEach(function(f) { f.setTrashed(true); });
  withScriptLock_(function() {
    const at = letterFormRows_().findIndex(function(x) { return String(x[LF['Form ID']]) === id; });
    if (at !== -1) db_().getSheetByName(LETTER_FORMS.SHEET).deleteRow(at + 2);
  });
  audit_(me.email, 'DELETE_LETTER_FORM', id, title.slice(0, 120) + ' | ' + n + ' answers');
  return n;
}

/** The sentence for the person: what happened to the answers. */
function formGoneText_(n) {
  return n ? ' Its ' + (n === 1 ? 'answer is' : n + ' answers are') + ' kept in “Deleted documents” in Google Drive.' : ' It had no answers.';
}

/** "Delete" in Forms and answers: for Administrators, and for the person for whose letter it was made. */
function deleteLetterForm(id) {
  const me = letterUser_();
  const r = letterFormRows_().find(function(x) { return x[LF['Form ID']] && String(x[LF['Form ID']]) === String(id || ''); });
  if (!r) throw new Error('This form is no longer in the list. Reload the page.');
  if (!mayDeleteForm_(me, r)) throw new Error('Only an Administrator, or the person for whose letter the form was made, can delete it.');
  return { message: 'The form is deleted.' + formGoneText_(removeLetterForm_(me, r)) };
}

/** deleteDocument_ (Code.gs): the forms of the deleted letters. folder: where the letter is kept. Returns a sentence, or ''. */
function removeFormsOf_(me, gone, folder) {
  return formsOnlyOf_(gone).map(function(r) {
    try { return ' Its Google Form is deleted too.' + formGoneText_(removeLetterForm_(me, r, folder)); } catch (e) {
      console.error('Form not deleted: ' + e.message);
      return ' WARNING: its Google Form could not be deleted (' + e.message + '). Delete it in Registers and reports, “Forms and answers”.';
    }
  }).join('');
}

/**
 * For the owner, once, in the Apps Script editor: Google asks for the permission to make forms. Then it makes a form,
 * looks whether everybody can open it, and deletes it again.
 */
function allowGoogleForms() {
  requireOwner_();
  const form = FormApp.create('Trial of the DIET Chamba website');
  try {
    addFormQuestion_(form, { title: 'Mobile number', type: 'mobile', options: [] });
    openToAnyone_(form);
    const res = UrlFetchApp.fetch(form.getPublishedUrl(), { followRedirects: false, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('The form was made, but it is not open to everyone (' + res.getResponseCode() + '). Please send this message to Claude.');
    askSignIn_(form);   // after the look: this script reads the page without a sign-in
    Logger.log('All is well: the website can make Google Forms, and everyone who signs in to Google can open them with the link.');
  } finally {
    trashDriveFile_(form.getId());
  }
}

/* ---------- The line with the link, as it is printed ---------- */

/** { label, url } when the line is a link to a form, with a few words before it; else null. */
function formLine_(line) {
  const m = FORM_LINK.exec(line);
  return m && m.index <= 60 && !/[^\s.,;:)।]/.test(line.slice(m.index + m[0].length)) ? { label: line.slice(0, m.index).trim(), url: m[0] } : null;
}

/* ---------- QR code (ISO 18004): bytes, error correction M, versions 1 to 6 (up to 106 characters) ---------- */

/** The QR code of a text: rows of true (dark) and false; null when the text is too long. */
function qrCode_(text) {
  const data = Utilities.newBlob(text).getBytes().map(function(b) { return b & 255; });
  // Data bytes in each block, number of blocks, error correction bytes in each block.
  const KINDS = [[16, 1, 10], [28, 1, 16], [44, 1, 26], [32, 2, 18], [43, 2, 24], [27, 4, 16]];
  const version = KINDS.findIndex(function(k) { return data.length + 2 <= k[0] * k[1]; }) + 1;
  if (!version) return null;
  const per = KINDS[version - 1][0], blocks = KINDS[version - 1][1], ecc = KINDS[version - 1][2];
  const size = 17 + 4 * version;

  const bits = [];
  const add = function(v, n) { while (n--) bits.push((v >> n) & 1); };
  add(4, 4); add(data.length, 8);
  data.forEach(function(b) { add(b, 8); });
  add(0, 4);
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xEC; bytes.length < per * blocks; pad ^= 0xEC ^ 0x11) bytes.push(pad);

  // Reed-Solomon over GF(256).
  const mul = function(a, b) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >> 7) * 0x11D); z ^= ((b >> i) & 1) * a; }
    return z;
  };
  const gen = []; for (let i = 0; i < ecc; i++) gen.push(i === ecc - 1 ? 1 : 0);
  for (let i = 0, root = 1; i < ecc; i++, root = mul(root, 2)) {
    for (let j = 0; j < ecc; j++) gen[j] = mul(gen[j], root) ^ (j + 1 < ecc ? gen[j + 1] : 0);
  }
  const words = [], checks = [];
  for (let b = 0; b < blocks; b++) {
    const w = bytes.slice(b * per, (b + 1) * per);
    const rem = gen.map(function() { return 0; });
    w.forEach(function(v) {
      const f = v ^ rem.shift();
      rem.push(0);
      gen.forEach(function(g, i) { rem[i] ^= mul(g, f); });
    });
    words.push(w); checks.push(rem);
  }
  const stream = [];
  for (let i = 0; i < per; i++) words.forEach(function(w) { stream.push(w[i]); });
  for (let i = 0; i < ecc; i++) checks.forEach(function(w) { stream.push(w[i]); });

  // The fixed patterns. fixed marks the places that the data and the mask leave alone.
  const grid = [], fixed = [];
  for (let y = 0; y < size; y++) { grid.push([]); fixed.push([]); for (let x = 0; x < size; x++) { grid[y].push(false); fixed[y].push(false); } }
  const set = function(x, y, dark) { if (x < 0 || y < 0 || x >= size || y >= size) return; grid[y][x] = !!dark; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function(c) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(c[0] + dx, c[1] + dy, d !== 2 && d !== 4);
    }
  });
  if (version > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(size - 7 + dx, size - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  const format = function(mask) {
    let rem = mask;   // error correction M is 00
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412;
    const bit = function(i) { return (f >> i) & 1; };
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);

  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
      if (fixed[y][x] || at >= stream.length * 8) continue;
      grid[y][x] = ((stream[at >> 3] >> (7 - (at & 7))) & 1) === 1;
      at++;
    }
  }

  const MASKS = [function(x, y) { return (x + y) % 2; }, function(x, y) { return y % 2; }, function(x) { return x % 3; }, function(x, y) { return (x + y) % 3; },
    function(x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2; }, function(x, y) { return x * y % 2 + x * y % 3; },
    function(x, y) { return (x * y % 2 + x * y % 3) % 2; }, function(x, y) { return ((x + y) % 2 + x * y % 3) % 2; }];
  const flip = function(m) { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[m](x, y) === 0) grid[y][x] = !grid[y][x]; };
  // The mask with the fewest long runs, squares and false corners is the easiest to scan.
  const penalty = function() {
    let p = 0, dark = 0;
    const lines = grid.map(function(r) { return r.map(Number).join(''); }).concat(grid.map(function(r, x) { return grid.map(function(q) { return Number(q[x]); }).join(''); }));
    lines.forEach(function(l) {
      (l.match(/0{5,}|1{5,}/g) || []).forEach(function(run) { p += run.length - 2; });
      p += 40 * (l.match(/(?=00001011101|10111010000)/g) || []).length;
    });
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (grid[y][x]) dark++;
      if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) p += 3;
    }
    return p + 10 * Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size));
  };
  let best = 0, least = Infinity;
  for (let m = 0; m < 8; m++) {
    flip(m); format(m);
    const p = penalty();
    if (p < least) { least = p; best = m; }
    flip(m);
  }
  flip(best); format(best);
  return grid;
}

/** The code as a PNG in base64: 8 dots for each square and the white edge that scanners need. '' when the text is too long. */
function qrPng_(text) {
  const grid = qrCode_(text);
  if (!grid) return '';
  const DOT = 8, EDGE = 4, side = (grid.length + 2 * EDGE) * DOT;
  const raw = [];
  for (let y = 0; y < side; y++) {
    raw.push(0);   // no filter
    const row = grid[Math.floor(y / DOT) - EDGE] || [];
    for (let x = 0; x < side / DOT; x++) raw.push(row[x - EDGE] ? 0 : 255);   // 8 dots, one bit each
  }
  const n4 = function(v) { return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; };
  const crc = function(list) {
    let c = -1;
    list.forEach(function(b) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; });
    return ~c >>> 0;
  };
  const chunk = function(name, list) {
    const body = name.split('').map(function(ch) { return ch.charCodeAt(0); }).concat(list);
    return n4(list.length).concat(body, n4(crc(body)));
  };
  let a = 1, b = 0;
  raw.forEach(function(v) { a = (a + v) % 65521; b = (b + a) % 65521; });
  // Kept without compression: one block holds up to 65535 bytes, and version 6 needs less than 20000.
  const zlib = [0x78, 0x01, 1, raw.length & 255, raw.length >> 8, ~raw.length & 255, (~raw.length >> 8) & 255].concat(raw, n4(((b << 16) | a) >>> 0));
  const png = [137, 80, 78, 71, 13, 10, 26, 10].concat(chunk('IHDR', n4(side).concat(n4(side), [1, 0, 0, 0, 0])), chunk('IDAT', zlib), chunk('IEND', []));
  return Utilities.base64Encode(png.map(function(v) { return v > 127 ? v - 256 : v; }));
}
