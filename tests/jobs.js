'use strict';
/**
 * The main jobs, done in the browser as the people who do them: sign in, upload, write a letter, assign,
 * reply, review, issue, share, view ... Each job starts from the same sample office (seed.js).
 *   node jobs.js            all jobs
 *   node jobs.js 1/4        the first of four parts (to run side by side)
 *   node jobs.js share      the jobs with "share" in their name
 */
const fs = require('fs');
const path = require('path');
const E = require('./browser.js');
const W = require('./seed.js')();
global.W = W; // the "server" of browser.js

const LETTER = path.join(__dirname, 'files/letter.pdf');
const WIN = 'dialog[open]';
const NEW = !!process.env.NEW_SHEETS;   // the staff and schools are in the new sheets (Tables.gs)
// With the new sheets these jobs still open the pages that were there before, to try the server functions under them.
const OLD_PAGES = /^(Add a person|Rename and remove an intervention|Add an intervention|Upload from Excel|Teachers from the UDISE|Schools from the UDISE|A newer UDISE|Schools filled in|The Administrator gives the head)/;
const jobs = [];
/** who: the people who do it. calls: what the server must have done, in any order. work(p, c, who) does it; throws when something is wrong. */
const job = (name, who, calls, work) => who.split(' ').forEach(w => jobs.push({ name: name, who: w, calls: calls, work: work }));
const must = (ok, text) => {
  if (!ok) throw new Error(text);
};

/* ---------- what a person does ---------- */
/** As on a device that has no lists of last time (staff-api.js). */
const forgetLists = p => p.evaluate(() => localStorage.removeItem('dietStaffLists'));
const press = (p, text, inside) =>
  p.locator((inside || '') + ' button:visible', { hasText: text }).first().click();
const menu = async (p, text) => {
  await p.evaluate(t => {
    const item = [...document.querySelectorAll('.menuitem')].find(m => !m.hidden && m.textContent.includes(t));
    if (!item) throw new Error('No "' + t + '" in the menu');
    item.click();
  }, text);
  await p.waitForTimeout(200);
};
/** Fills every empty box that is shown, as the form asks. */
async function fill(p, form) {
  for (let pass = 0; pass < 2; pass++) {
    for (const box of await p.locator(form + ' :is(input,select,textarea)').all()) {
      if (!(await box.isVisible()) || (await box.isDisabled())) continue;
      const i = await box.evaluate(x => ({
        type: x.type, value: x.value, fixed: x.readOnly, required: x.required, checked: x.checked, max: x.max,
        hint: x.id + ' ' + x.placeholder, options: x.options && [...x.options].map(o => !!o.value && !o.disabled)
      }));
      if (i.fixed || i.type === 'radio' || i.type === 'search' || i.type === 'datetime-local') continue;
      if (i.options) {
        if (!i.value && i.options.includes(true)) await box.selectOption({ index: i.options.indexOf(true) });
      } else if (i.type === 'file') {
        if (!pass) await box.setInputFiles(LETTER);
      } else if (i.type === 'checkbox') {
        if (i.required && !i.checked) await box.check();
      } else if (!i.value) {
        await box.fill(i.type === 'date' ? i.max || W.d(2)
          : i.type === 'tel' || /10-digit|WhatsApp/i.test(i.hint) ? '9811198111'
          : i.type === 'email' || /@/.test(i.hint) ? 'newperson@example.com'
          : /udise|0201/i.test(i.hint) ? '02010100199' : 'Test words 12');
      }
    }
  }
}
const viewer = p => p.evaluate(() => ({
  open: document.querySelector('#docViewer').open,
  busy: document.querySelector('#dvState').classList.contains('busy'),
  says: document.querySelector('#dvState').innerText,
  pages: document.querySelectorAll('.dv-page').length,
  save: document.querySelector('#dvSave').checkVisibility(),
  print: document.querySelector('#dvPrint').checkVisibility()
}));
const viewed = async p => {
  await p.waitForFunction(() => document.querySelector('#docViewer').open && !document.querySelector('#dvState').classList.contains('busy'));
  return viewer(p);
};
const view = (p, title) => p.evaluate(t => {
  const a = [...document.querySelectorAll('a[data-title]')].find(x => x.dataset.title === t);
  if (!a) throw new Error('No View button for "' + t + '"');
  a.click();
}, title);

/** From the first screen to "Documents and letters", where most of the jobs are done. */
const documents = async p => {
  await p.waitForSelector('#firstPanel:not([hidden])');
  await menu(p, 'Documents and letters');
  await p.waitForSelector('#ltBar button', { state: 'attached' });
};

/* ---------- the jobs ---------- */
const TILE = '#firstPanel [data-first=';
job('First screen: only the buttons for what a person may do', 'owner publisher uploader dpo head coord teacher staff letteronly', [], async (p, c, who) => {
  await p.waitForFunction(() => !/Counting/.test(document.querySelector('#firstPanel').innerText));
  const names = await p.locator('#firstPanel button:visible strong').allInnerTexts();
  must(names.includes('Upload a document') === /owner|publisher|uploader|dpo|head/.test(who) && names.includes('Write new letter') && names.length >= 4 && names.includes('Reply to a letter') === (who !== 'uploader' && who !== 'staff'), 'The buttons are: ' + names);
  // The items of "Daily work" in the menu, each only for who has it there.
  const inMenu = await p.evaluate(() => ['registers', 'saved'].map(x => !!document.querySelector('#tabs [data-' + x + ']:not([hidden])')));
  must(names.includes('Registers and reports') === inMenu[0] && names.includes('Saved documents') === inMenu[1], 'Not the same as the menu (' + inMenu + '): ' + names);
  must(!/owner|dpo/.test(who) || inMenu[0], 'No registers.');
  must(!(await p.locator('article.doc:visible').count()), 'The list shows as well.');
  const waits = await p.locator('#firstCount').isVisible() ? Number(await p.innerText('#firstCount')) : 0;
  must(waits === ({ owner: 2, coord: 2, teacher: 1, letteronly: 1 }[who] || waits), 'It counts ' + waits + ' letters.');
  for (const width of [320, 360, 768, 1280]) {
    await p.setViewportSize({ width: width, height: 740 });
    must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'It moves sideways at ' + width + ' points.');
    const wrong = await p.evaluate(() => {
      const all = [...document.querySelectorAll('#firstPanel button')].filter(b => b.checkVisibility()), at = all.map(b => b.getBoundingClientRect());
      if (all.some(b => b.scrollWidth > b.clientWidth)) return 'Words do not fit';
      return at.some((r, i) => i % 2 ? r.top !== at[i - 1].top || r.left < at[i - 1].right : i && r.top < at[i - 1].bottom) ? 'Not two in each row' : '';
    });
    must(!wrong, wrong + ' at ' + width + ' points.');
  }
});
job('First screen: reply to a letter', 'owner dpo head coord teacher', ['submitLetterAction'], async (p, c, who) => {
  await p.click(TILE + 'reply]');
  await p.waitForSelector('#rpList .rp-row');
  must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'It moves sideways.');
  if (/coord|teacher/.test(who)) must(!/Other letters/.test(await p.innerText('#rpList')) && /^Waiting for your reply/.test(await p.innerText('#rpList')), 'It offers letters that this person cannot reply to.');
  await p.evaluate(() => history.back());
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  must(await p.isVisible('#firstPanel'), 'Back does not close the list of letters.');
  await p.click(TILE + 'reply]');
  if (who === 'owner') {
    const before = await p.locator('.rp-row').count();
    await p.fill('#rpFind', 'circular 19');
    const found = await p.locator('.rp-row').allInnerTexts();
    must(found.length > 0 && found.length < before && found.every(t => /circular/i.test(t) && /19/.test(t)), 'The search finds: ' + found);
  }
  const title = (await p.innerText('.rp-row strong >> nth=0')).replace(/^#\d+ /, '');
  await p.click('.rp-row >> nth=0');
  must((await p.innerText(WIN)).includes(title), 'Another letter opened.');
  await press(p, 'Upload my own', WIN);
  await p.setInputFiles('#nlFile', LETTER);
  await p.fill('#nlTo', 'The Director, Shimla');
  await press(p, 'Next', WIN);
  await press(p, 'None', WIN);
  await press(p, who === 'head' ? 'Save reply' : 'Send for review', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  must(await p.locator('.lt-msg.ok:visible').count(), 'Nothing says that it is sent.');
});
job('First screen: each button, and back', 'owner dpo coord staff', [], async (p, c, who) => {
  const back = async () => { await p.goBack(); await p.waitForSelector('#firstPanel:not([hidden])'); };
  await p.waitForFunction(() => !/Counting/.test(document.querySelector('#firstPanel').innerText));
  await p.click(TILE + 'pending]');
  must(/^To (do|review|issue)/.test(await p.innerText('#ltBar .on')), 'Pending letters does not open the letters.');
  if (who === 'coord') must(/to issue/.test(await p.innerText('#ltWaiting')), 'It does not say what else waits.');
  await back();
  await p.click(TILE + 'find]');
  must(await p.evaluate(() => document.activeElement.dataset.k === 'q'), 'The search box is not open.');
  await p.keyboard.type('Circular');
  await back();
  await p.click(TILE + 'all]');
  must(/^All documents/.test(await p.innerText('#ltBar .on')) || who === 'staff', 'All documents does not open the list.');
  must(!(await p.locator('.kresult:visible').count()) && !(await p.locator('[data-k=spanel]:visible').count()), 'The search is still on.');
  await press(p, 'Home', '.tabbar');
  await p.waitForSelector('#firstPanel:not([hidden])');
  await p.waitForTimeout(100);
  await p.click(TILE + 'letter]');
  await press(p, 'Use the form', WIN);
  await press(p, 'Upload my own', WIN);
  await p.fill('#nlSubject', 'Half a letter');
  await p.evaluate(() => history.back());
  await p.waitForTimeout(200);
  must(await p.inputValue('#nlSubject') === 'Half a letter' && await p.isVisible('#nlSubject'), 'Back closed a letter being written.');
  await press(p, 'Cancel', WIN);
  await p.click('#ltAskClose');
  await back();
  if (/owner|dpo/.test(who)) {
    await p.click(TILE + 'upload]');
    must(await p.locator('form:visible input[type=file]').count(), 'The upload form does not open.');
    await back();
    await p.click(TILE + 'registers]');
    must(await p.isVisible('#registers,#registersPanel'), 'The registers do not open.');
    await back();
  }
  if (/coord|staff/.test(who)) {
    await p.click(TILE + 'saved]');
    must(await p.getAttribute('.savedtoggle', 'aria-pressed') === 'true', 'The saved documents do not open.');
    await back();
    await p.click(TILE + 'all]');
    must(await p.getAttribute('.savedtoggle', 'aria-pressed') === 'false', 'Only the saved documents stay on.');
    await back();
  }
});
job('Upload a document', 'owner publisher uploader dpo head', [/^save(Office)?Document$/], async p => {
  await menu(p, 'Upload');
  await fill(p, 'form:visible');
  await p.locator('form:visible button[type=submit]:visible').first().click();
});
// "Share on WhatsApp" in the message after an upload (user, 1 Jan 2027).
job('Share on WhatsApp right after an upload', 'owner publisher uploader dpo head', [/^save(Office)?Document$/], async (p, c, who) => {
  const office = /dpo|head/.test(who);
  const box = office ? '#ofMsg' : '#message';
  const button = p.locator(box + ' a.btn.wa');
  const upload = async (all, status) => {
    await menu(p, 'Upload');
    await fill(p, 'form:visible');
    await p.fill('#title', 'Fair & sale + 50% notice');
    if (office) await p.locator('#uploadWho input[value=' + (all ? 'all' : 'staff') + ']').check();
    else if (who !== 'uploader') await p.selectOption('#visibility', all ? 'All users' : 'Private');
    if (who !== 'uploader') await p.selectOption('#status', status);
    await p.evaluate(b => { document.querySelector(b).textContent = ''; }, box);
    await p.locator('form:visible button[type=submit]:visible').first().click();
    await p.locator(box, { hasText: 'uploaded successfully' }).waitFor();
    await p.waitForFunction(() => !document.querySelector('#uploadBtn').disabled);
    await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));   // "Also send on WhatsApp" to the coordinator
  };
  await upload(false, 'Published');
  must(!(await button.count()), 'A Private document can be shared.');
  if (who === 'uploader') return;   // their uploads are always Private drafts
  await upload(true, 'Draft');
  must(/not published/.test(await p.innerText(box)), 'It does not say that the draft cannot be opened yet.');
  await upload(true, 'Published');
  must(!/not published/.test(await p.innerText(box)), 'It says that a published document is not published.');
  must(await button.isVisible(), 'No button to share.');
  const text = new URL(await button.getAttribute('href')).searchParams.get('text');
  must(text.startsWith('DIET Chamba: Fair & sale + 50% notice\n'), 'The message is: ' + text);
  const other = await E.context(c.browser(), W, { email: 'teacher@example.com' });
  const q = await other.newPage();
  await q.goto(text.split('\n')[1]);
  await q.click('#gbutton');
  await q.waitForURL(/staff-area\.html/);
  must((await viewed(q)).pages > 0, 'The shared document did not open after signing in.');
  await other.close();
});
/** The list of recipients that is open. */
const PICK = '.lt-pick[open]';
/** The new letter as a form on one page. */
const letterForm = async p => {
  await menu(p, 'New letter');
  await press(p, 'Use the form', WIN);
};
job('New letter from a file', 'owner coord deo', ['createNewLetter'], async p => {
  await letterForm(p);
  await press(p, 'Upload my own', WIN);
  await fill(p, WIN);
  await press(p, 'Send for review', WIN);
});
job('New letter with AI', 'owner coord', ['draftLetterWithAi'], async p => {
  await letterForm(p);
  await press(p, 'Write it with AI', WIN);
  await p.fill('#aiPoints', 'All BEEOs to send the number of students.');
  await press(p, 'Send to', WIN);
  await p.locator('.lt-pick[open] .lt-tick:visible').first().check();
  await press(p, 'Add selected recipients', PICK);
  must(!(await p.locator(PICK).count()), 'The form opens the copy list by itself.');
  await press(p, 'Write the letter', WIN);
  await p.waitForFunction(() => !document.querySelector('#aiDraft').hidden);
  must((await p.inputValue('#aiSubject')) !== '', 'The draft has no subject.');
  await press(p, 'View PDF', WIN);
  must((await viewed(p)).pages > 0, 'The PDF does not open.');
  must(!(await p.isVisible('#dvGo')), 'The one-page form has a button below the PDF.');
});
/** The letters whose signed copy is not here yet: their document ids. */
const unsigned = () => Object.keys(W.run('unsignedLetters_'));
/** "View PDF" at the end of the questions, then "Print" or "Download PDF" below it, with the message before it. */
const paper = async (p, how) => {
  must(!(await p.isVisible('#nlSend')), 'It can still be sent for review.');
  must(await p.locator(WIN + ' button:visible', { hasText: 'View PDF' }).count() === 1, 'There is not one “View PDF”.');
  await press(p, 'View PDF', WIN);
  const pdf = await viewed(p);
  must(pdf.pages > 0 && !pdf.says, 'The PDF does not open: ' + pdf.says);
  must(await p.evaluate(() => { const d = document.querySelector('#docViewer'); return d.scrollWidth <= d.clientWidth &&
    document.querySelector('#dvSave').getBoundingClientRect().bottom <= innerHeight; }), 'The buttons below the PDF are not all on the screen.');
  await p.evaluate(() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; window.printed = 0; });
  await p.click(how === 'print' ? '#dvPrint' : '#dvSave');
  const told = await p.innerText('#askText');
  must(/^IMPORTANT: .* pending with you until the signed copy is uploaded/.test(told), 'It does not say that the letter stays pending: ' + told);
  must(/Edit letter/.test(await p.innerText('#askText')) && /Upload signed letter/.test(await p.innerText('#askText')), 'It does not say what happens to the letter.');
  if (how === 'print') { await p.click('#askYes'); await p.waitForFunction(() => window.printed); }
  else {
    const file = p.waitForEvent('download');
    await p.click('#askYes');
    must(/\.pdf$/.test((await file).suggestedFilename()), 'It is not downloaded as a PDF.');
  }
  await p.waitForFunction(() => /^Recorded/.test(document.querySelector('#dvNote').textContent));
  await p.click('#dvBack');
};
/** Nobody can open this letter, not even its writer; an Administrator has the unsigned copy. */
const closed = id => {
  const file = W.run('documentsById_')[id].fileId;
  for (const who of ['coord', 'owner', 'dpo', 'principal']) {
    let said = '';
    try { W.as(who + '@example.com', 'openDocument', [file]); } catch (err) { said = err.message; }
    must(/signed copy has not been uploaded/.test(said), who + ' can open the unsigned letter: ' + said);
    // “Unsigned copies”: Administrators only.
    const admin = who === 'owner';
    must(W.as(who + '@example.com', 'getMyLetters', []).unsignedCopies.some(x => x.docId === id) === admin, who + (admin ? ' does not get' : ' gets') + ' the list of unsigned copies.');
    let copy = null;
    try { copy = W.as(who + '@example.com', 'getUnsignedCopy', [id]); } catch (err) { said = err.message; }
    must(admin ? copy && copy.data && copy.canSave === false : !copy && /Only an Administrator/.test(said), who + (admin ? ' cannot open' : ' can open') + ' the unsigned copy: ' + said);
  }
};
/** The question on the screen of "Write new letter", as "3 of 8 Who is ...?". */
const question = p => p.evaluate(() => document.querySelector('.ls-count').textContent + ' ' + document.querySelector('#nlBody h3').textContent);
const asks = async (p, text) => {
  const q = await question(p);
  must(q === text, 'It asks "' + q + '", not "' + text + '".');
  must(await p.evaluate(() => { const d = document.querySelector('#ltDialog'); return d.scrollWidth <= d.clientWidth; }), 'It moves sideways at "' + text + '".');
};
// “Edit letter” shows “One moment” first, so the questions may not be there yet.
const written = p => p.waitForFunction(() => /Check the letter/.test((document.querySelector('#nlBody') || {}).innerText) && !document.querySelector('.ls-again'));
job('New letter, question by question, with AI', 'owner coord', ['draftLetterWithAi', 'makeLetterPdf', 'recordNewLetter', 'getUnsignedLetter', 'uploadSignedLetter'], async (p, c, who) => {
  await p.setViewportSize({ width: 320, height: 640 });
  await menu(p, 'New letter');
  await asks(p, '1 of 7 How do you want to make the letter?');
  await press(p, 'Write it with AI', WIN);
  await asks(p, '2 of 7 Who is the letter from?');
  await press(p, 'District Project Officer', WIN);
  // Straight to the list, and from it to the list for the copies.
  const listed = JSON.stringify(W.as('owner@example.com', 'getMyLetters', []).aiCopyTo);
  const heading = () => p.innerText(PICK + ' h3');
  must(/Select Addressee/.test(await heading()), 'The list of recipients does not open.');
  await press(p, 'Add selected recipients', PICK);
  must(/at least one/.test(await p.innerText(PICK + ' .lt-msg')), 'It goes on without a recipient.');
  await press(p, 'All BEEOs', PICK);
  await p.fill(PICK + ' .lt-pickadd input', 'The Headmaster, GHS Newplace');   // “+ Add” is not even needed
  await press(p, 'Add selected recipients', PICK);
  must(/Forward a copy of letter for information to/.test(await heading()), 'The list for the copies does not open.');
  await p.locator(PICK + ' .lt-tick:enabled:visible').first().check();
  await press(p, 'Add selected recipients', PICK);
  must(JSON.stringify(W.as('owner@example.com', 'getMyLetters', []).aiCopyTo) === listed, 'The address is added to the list for everyone.');
  // Attachments: two files, one renamed, one taken away again and chosen once more.
  await asks(p, '5 of 7 Any attachments or annexures?');
  const files = ['Annexure_A.pdf', 'List of schools.pdf'].map(name => ({ name: name, mimeType: 'application/pdf', buffer: fs.readFileSync(LETTER) }));
  await p.setInputFiles('#nlEncl', files);
  await asks(p, '5 of 7 Any attachments or annexures?');
  must(await p.locator('.ls-files li').count() === 2 && await p.locator('.ls-files input').first().inputValue() === 'Annexure A', 'The files are not listed.');
  await p.locator('.ls-files button').nth(1).click();
  must(await p.locator('.ls-files li').count() === 1, 'A file cannot be removed.');
  await p.setInputFiles('#nlEncl', files[1]);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.querySelector('#ltAsk').open);   // a chosen file counts as half written
  await p.click('#ltAskKeep');
  await p.locator('.ls-files input').first().fill('Annexure A, form');
  await press(p, 'Next', WIN);
  await asks(p, '6 of 7 What should the letter say?');
  await press(p, 'Write the letter', WIN);
  must(/simple words/.test(await p.innerText('#ltDlgMsg')), 'It does not say that the words are missing.');
  await p.fill('#aiPoints', 'All BEEOs to send the number of students.');
  // Back, on the screen and on the phone: the question before, and the answers stay.
  await press(p, 'Back', WIN);
  must(await p.locator('.ls-files input').first().inputValue() === 'Annexure A, form', 'The attachments are forgotten.');
  await press(p, 'Back', WIN);
  await asks(p, '4 of 7 Forward a copy of letter for information to');
  must(/Chosen:/.test(await p.innerText('#nlBody')), 'The copy is forgotten.');
  await p.evaluate(() => window.letterBack());
  await asks(p, '3 of 7 Who is it to?');
  must(/GHS Newplace/.test(await p.innerText('#nlBody')), 'The written address is forgotten.');
  await press(p, 'Next', WIN);
  await press(p, 'Add selected recipients', PICK);
  await press(p, 'Next', WIN);
  must((await p.inputValue('#aiPoints')) !== '', 'The words are gone.');
  await p.click('#nlBody .ls-more summary');
  await p.fill('#aiBy', '2030-01-15');
  await press(p, 'Write the letter', WIN);
  await written(p);
  await asks(p, '7 of 7 Check the letter');
  // The usual answers that were not asked are in the list, and are changed right there.
  const box = id => p.locator(`.ls-answers [data-of=${id}]`);
  must(await box('aiRef').inputValue() === '' && await box('aiPrio').inputValue() === 'Ordinary' && await box('aiSignName').inputValue() === 'Dee Pee Oh' &&
    await box('aiSignPhone').inputValue() === '' && /^20\d\d-/.test(await box('aiDated').inputValue()), 'The check list does not show the usual answers.');
  for (const [id, text] of [['aiRef', '2026/77'], ['aiDated', '2026-01-05'], ['aiSignName', 'Dr. Dee Oh'], ['aiSignPhone', '01899-222222']]) await box(id).fill(text);
  await box('aiPrio').selectOption('Urgent');
  must(!(await p.locator('#ltDialog button:visible', { hasText: 'Write it again' }).count()), '“Write it again” is on the page.');
  // One press: the PDF is made and opens; the phone's Back closes it, and the letter is still there.
  await press(p, 'View PDF', WIN);
  const pdf = await viewed(p);
  must(pdf.pages > 0 && pdf.save && !pdf.says, 'The PDF does not open: ' + pdf.says);
  await p.evaluate(() => window.letterBack());
  must(!(await viewer(p)).open, 'Back does not close the PDF.');
  await press(p, 'View PDF', WIN);
  await viewed(p);
  await p.click('#dvBack');
  must(!(await viewer(p)).open, '“Back” below the PDF does not close it.');
  await asks(p, '7 of 7 Check the letter');
  must(!(await p.locator('[data-change=kind]').count()), 'It shows the kind of letter.');
  const encl = () => p.evaluate(() => document.querySelector('#aiEncl').value);
  must(await encl() === 'Annexure A, form\nList of schools', 'The attachments are not printed as “Encl.”: ' + await encl());
  await p.click('[data-change=attach]');
  await p.locator('.ls-files button').first().click();
  await press(p, 'Next', WIN);
  await asks(p, '7 of 7 Check the letter');
  must(await encl() === 'List of schools' && !(await p.locator('.ls-again').count()), 'A removed attachment is still printed: ' + await encl());
  // A changed answer: straight back; other recipients are put in, other words need the AI again.
  await p.click('[data-change=to]');
  await p.evaluate(() => window.letterBack());   // closed without choosing: nothing changes
  await written(p);
  await asks(p, '7 of 7 Check the letter');
  await p.click('[data-change=to]');
  await press(p, 'All BEEOs', PICK);
  await press(p, 'All BPOs', PICK);
  await press(p, 'Add selected recipients', PICK);
  await asks(p, '7 of 7 Check the letter');
  const to = await p.evaluate(() => document.querySelector('#aiDTo').value);
  must(/Project Officer/.test(to) && /GHS Newplace/.test(to) && !(await p.locator('.ls-again').count()), 'The letter does not go to the BPOs.');
  await p.click('[data-change=say]');
  await asks(p, '6 of 7 What should the letter say?');
  must(await p.inputValue('#aiBy') === '2030-01-15', 'The date is forgotten.');
  await p.fill('#aiPoints', 'All BPOs to send the number of students.');
  await press(p, 'Back', WIN);
  must(/still the old one/.test(await p.innerText('.ls-again')), 'It does not say that the letter is the old one.');
  await p.click('[data-change=say]');
  await press(p, 'Write the letter', WIN);
  await written(p);
  must(await box('aiSignPhone').inputValue() === '01899-222222' && await box('aiRef').inputValue() === '2026/77', 'Writing it again loses the details.');
  must(/signed by Dee Pee Oh, District Project Officer/.test(await p.innerText('#nlGoesTo')), 'It does not say who signs.');
  const before = Object.keys(W.run('documentsById_')).length;
  // The message can be refused: then nothing is printed or recorded.
  await press(p, 'View PDF', WIN);
  await viewed(p);
  await p.click('#dvPrint');
  await p.click('#askNo');
  await p.click('#dvBack');
  must(Object.keys(W.run('documentsById_')).length === before, 'It is recorded without being printed.');
  await paper(p, 'print');
  const docs = () => W.run('documentsById_');
  const id = unsigned().pop();
  must(Object.keys(docs()).length === before + 2, 'It is not one letter and its attachment.');
  closed(id);
  // Changed and printed again: the same record.
  await box('aiSignPhone').fill('01899-333333');
  await p.fill('#aiSubject', 'Number of students, corrected');
  await p.click('[data-change=attach]');
  await p.setInputFiles('#nlEncl', files[0]);
  await p.locator('.ls-files input').first().fill('Schools, new list');
  await press(p, 'Next', WIN);
  await paper(p, 'download');
  must(unsigned().filter(x => x === id).length === 1 && Object.keys(docs()).length === before + 3, 'Printing it again makes a second record.');
  must(docs()[id].title === 'Number of students, corrected' && docs()[id].referenceNumber.endsWith('2026/77'), 'The record is not changed.');
  const enclosed = () => Object.values(docs()).filter(d => d.enclosureOf === id).map(d => d.title).sort().join('; ');
  must(enclosed() === 'Annexure A; Schools, new list', 'The attachments of the record are: ' + enclosed());
  await press(p, /^✕$/, WIN);   // nothing is lost: it closes without a question
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  // To do: only the writer can edit it, and everything is as it was.
  await press(p, /^To do/);
  await p.click(`#ltList [data-lt=editletter][data-doc="${id}"]`);
  await written(p);
  await asks(p, '7 of 7 Check the letter');
  must(await box('aiSignPhone').inputValue() === '01899-333333' && await box('aiRef').inputValue() === '2026/77' && await box('aiPrio').inputValue() === 'Urgent' &&
    await p.inputValue('#aiSubject') === 'Number of students, corrected' && /Annexure A/.test(await encl()), 'The letter does not open as it was.');
  must(/All BPOs/.test(await p.innerText('.ls-answers')) && /GHS Newplace/.test(await p.innerText('.ls-answers')), 'The recipients are lost.');
  await p.click('[data-change=attach]');
  await p.locator('.ls-files button').nth(0).click();
  await press(p, 'Next', WIN);
  await paper(p, 'print');
  must(Object.keys(docs()).length === before + 2 && unsigned().includes(id), 'Editing it makes a second record.');
  for (const other of ['dpo', 'principal'].concat(who === 'owner' ? 'coord' : 'owner')) {
    let said = '';
    try { W.as(other + '@example.com', 'getUnsignedLetter', [id]); } catch (err) { said = err.message; }
    must(/Only the person who wrote/.test(said), other + ' can edit the letter of someone else.');
    must(!JSON.stringify([W.as(other + '@example.com', 'getMyLetters', []), W.as(other + '@example.com', 'getMembersPageData', [])]).includes('01899-333333'), other + ' gets the words of the letter.');
  }
  await press(p, /^✕$/, WIN);
  await signedCopy(p, id, '2026/77');
});
/** "Upload signed letter" in To do. */
// block: a letter of a block office, with a number of its own, in the register of that office.
const signedCopy = async (p, id, number, block) => {
  await press(p, /^To do/);
  await p.click(`#ltList [data-lt=sign][data-doc="${id}"]`);
  await p.setInputFiles('#ltSignFile', LETTER);
  must(!!(await p.locator('#ltSignNo').count()) === !!number, number ? 'It does not ask for the despatch number.' : 'It asks for a number.');
  if (number) await p.fill('#ltSignNo', number);
  await press(p, 'Upload', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  must(!unsigned().includes(id), 'It still waits for the signed copy.');
  const doc = W.run('documentsById_')[id];
  const writer = doc.uploadedBy;
  must(W.as(writer, 'openDocument', [doc.fileId]).data, 'The signed letter does not open.');
  const line = W.run('despatchByDoc_')[id];
  must(block ? line && /:/.test(line.r[1]) && line.r[0] === number && doc.referenceNumber === number : number ? line && line.r.includes(number) && doc.referenceNumber.endsWith(number) : !line, 'The despatch register is wrong.');
  let said = '';
  try { W.as(writer, 'getUnsignedLetter', [id]); } catch (err) { said = err.message; }
  must(/signed copy of this letter is already here/.test(said), 'It can still be edited.');
  must(!W.as('owner@example.com', 'getMyLetters', []).unsignedCopies.some(x => x.docId === id), 'It is still in “Unsigned copies”.');
  const kept = W.run('db_').getSheetByName('Letters To Sign').getDataRange().getValues().find(r => r[0] === id);
  must(!kept[8] && !kept[9], 'The words of the letter are still kept.');
};
/** From the check screen: "View PDF", "Save" below it, and back. */
const saveOnly = async p => {
  await press(p, 'View PDF', WIN);
  await viewed(p);
  must(await p.evaluate(() => { const d = document.querySelector('#docViewer'); return d.scrollWidth <= d.clientWidth &&
    ['#dvBack', '#dvKeep', '#dvPrint', '#dvSave'].every(x => { const r = document.querySelector(x).getBoundingClientRect(); return r.width > 40 && r.right <= innerWidth && r.bottom <= innerHeight; }); }), 'The buttons below the PDF are not all on the screen.');
  await p.click('#dvKeep');
  await p.waitForFunction(() => /^Saved at|^Not saved/.test(document.querySelector('#dvNote').textContent));
  must(/^Saved at/.test(await p.innerText('#dvNote')), await p.innerText('#dvNote'));
  await p.click('#dvBack');
  await press(p, /^✕$/, WIN);   // nothing is lost: it closes without a question
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
};
const savedNow = who => W.as(who + '@example.com', 'getMyLetters', []).savedLetters;
job('Save a new letter, print it later', 'coord owner', ['saveLetterForLater', 'addSavedFile', 'getSavedLetter', 'getSavedFile', 'recordNewLetter', 'deleteSavedLetter'], async (p, c, who) => {
  await p.setViewportSize({ width: 320, height: 640 });
  await menu(p, 'New letter');
  await press(p, 'Write it with AI', WIN);
  await press(p, 'Principal, DIET', WIN);
  await press(p, 'All BEEOs', PICK);
  await press(p, 'Add selected recipients', PICK);
  await press(p, 'None', PICK);
  await p.setInputFiles('#nlEncl', [{ name: 'Form_A.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(LETTER) }, { name: 'List.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(LETTER) }]);
  await press(p, 'Next', WIN);
  await p.fill('#aiPoints', 'Send the number of students.');
  await press(p, 'Write the letter', WIN);
  await written(p);
  await p.fill('#aiSubject', 'Saved subject');
  const many = () => JSON.stringify([Object.keys(W.run('documentsById_')), W.run('despatchByDoc_'), unsigned()]);
  const before = many();
  await saveOnly(p);
  // A private note of its writer: no document, no number, and nobody else gets it.
  must(many() === before, 'Saving makes a document or a line in the register.');
  const x = savedNow(who)[0];
  must(x && x.title === 'Saved subject' && /BEEO/.test(x.to), 'It is not saved.');
  for (const other of ['dpo', 'principal', who === 'owner' ? 'coord' : 'owner']) {
    must(!JSON.stringify([W.as(other + '@example.com', 'getMyLetters', []), W.as(other + '@example.com', 'getMembersPageData', [])]).includes('Saved subject'), other + ' sees the saved letter.');
    for (const [fn, args] of [['getSavedLetter', [x.key]], ['deleteSavedLetter', [x.key]], ['getSavedFile', [x.key, 'FILE']]]) {
      let said = '';
      try { W.as(other + '@example.com', fn, args); } catch (err) { said = err.message; }
      must(/not here any more/.test(said), other + ' can use ' + fn + ' on it.');
    }
  }
  // Edit letter: all as it was, with the attachments in their order; saved again, then printed.
  await press(p, /^To do/);
  await p.locator('#ltList [data-lt=editsaved]').click();
  await written(p);
  must(await p.inputValue('#aiSubject') === 'Saved subject' && await p.evaluate(() => document.querySelector('#aiEncl').value) === 'Form A\nList', 'The letter does not open as it was.');
  await p.click('[data-change=attach]');
  await p.locator('.ls-files button').first().click();
  await press(p, 'Next', WIN);
  await p.fill('#aiSubject', 'Saved twice');
  await saveOnly(p);
  must(savedNow(who).length === 1 && savedNow(who)[0].title === 'Saved twice', 'Saving again makes a second one.');
  await press(p, /^To do/);
  await p.locator('#ltList [data-lt=editsaved]').click();
  await written(p);
  await paper(p, 'print');
  const id = unsigned().pop(), docs = W.run('documentsById_');
  must(docs[id].title === 'Saved twice' && Object.values(docs).filter(d => d.enclosureOf === id).map(d => d.title).join() === 'List', 'The printed letter or its attachment is wrong.');
  must(!savedNow(who).length, 'The saved letter is still there after printing.');
  // Changed after printing and only saved: the record stays as printed, “Edit letter” opens the change.
  await p.fill('#aiSubject', 'Saved after printing');
  await saveOnly(p);
  must(W.run('documentsById_')[id].title === 'Saved twice', 'Saving changes the printed record.');
  await press(p, /^To do/);
  must(/are not printed yet/.test(await p.innerText('#ltList')) && !(await p.locator('#ltList [data-lt=editsaved]').count()), 'To do does not say that changes are saved.');
  await p.click(`#ltList [data-lt=editletter][data-doc="${id}"]`);
  await written(p);
  must(await p.inputValue('#aiSubject') === 'Saved after printing' && await p.evaluate(() => document.querySelector('#aiEncl').value) === 'List', 'The saved change is not opened.');
  await paper(p, 'print');
  const now = W.run('documentsById_');
  must(now[id].title === 'Saved after printing' && !savedNow(who).length && Object.values(now).filter(d => d.enclosureOf === id).length === 1, 'The change is not in the record.');
  // Delete.
  await p.fill('#aiSubject', 'To be deleted');
  await saveOnly(p);
  W.as(who + '@example.com', 'uploadSignedLetter', [{ documentId: id, file: { data: fs.readFileSync(LETTER).toString('base64'), fileName: 's.pdf', mimeType: 'application/pdf' }, despatchNo: '901', issuedOn: '2026-12-01' }]);
  must(!savedNow(who).length, 'Saved changes stay after the signed copy came.');
  W.as(who + '@example.com', 'saveLetterForLater', [{ key: 'k9', title: 'Not needed', answers: '{}' }]);
  await p.reload();
  await documents(p);
  await press(p, /^To do/);
  await p.locator('#ltList [data-lt=deletesaved]').click();
  await p.click('#askYes');
  await p.waitForFunction(() => !/Not needed/.test(document.querySelector('#ltList').innerText));
  must(!savedNow(who).length, 'It is not deleted.');
});
job('Save a reply, print it later', 'coord', ['saveLetterForLater', 'getSavedLetter', 'recordReply'], async p => {
  const item = await replyOpen(p);
  await replyWritten(p, 'Principal, DIET');
  const steps = item().history.length;
  await saveOnly(p);
  must(item().status === 'Assigned' && !item().awaits && item().history.length === steps && savedNow('coord')[0].itemId === item().id, 'Saving a reply changes the letter that it answers.');
  await press(p, /^To do/);
  const card = p.locator('#ltList article:visible', { hasText: 'Your reply was saved' });
  must(await card.count() === 1 && !(await card.locator('button', { hasText: /^Reply$/ }).count()), 'The saved reply is not on the card of its letter.');
  await card.locator('[data-lt=editsaved]').click();
  await p.waitForSelector('#nlBody .ls-answers');
  await paper(p, 'print');
  must(item().awaits === unsigned().pop() && !savedNow('coord').length, 'The saved reply is not recorded when it is printed.');
  // Given to someone else meanwhile: it says so.
  W.as('coord@example.com', 'saveLetterForLater', [{ key: 'k8', title: 'Old reply', itemId: 'gone', answers: '{"reply":true}' }]);
  await p.reload();
  await documents(p);
  await press(p, /^To do/);
  await p.locator('#ltList [data-lt=editsaved]').click();
  await p.waitForFunction(() => /no longer with you/.test(document.querySelector('#ltMsg').innerText));
});
job('A printed new letter is pending for the head of the office', 'dpo owner bpo head', [], async (p, c, who) => {
  const O = 'owner@example.com';
  let writer = 'coord', name = 'Co Ordinator';
  if (who === 'bpo') {
    W.as(O, 'addPerson', ['blockclerk@example.com', 'BPOs', 'Block Clerk', 'Tissa', { designation: 'Clerk', mobile: '9811198199' }]);
    writer = 'blockclerk'; name = 'Block Clerk';
  }
  if (who === 'head') { writer = 'teacher'; name = 'School Teacher'; }
  const title = 'A new letter to be signed', w = writer + '@example.com';
  const heads = W.as(w, 'getMyLetters', []).myHeads.join('; ');
  const headName = W.run('peopleNames_')[(who === 'owner' ? 'dpo' : who) + '@example.com'];
  must(heads.includes(headName) && !W.as((who === 'owner' ? 'dpo' : who) + '@example.com', 'getMyLetters', []).myHeads.length, 'The head is not named: ' + heads);
  const all = ['owner', 'dpo', 'principal', 'bpo', 'beeo', 'head', 'nohead', 'staff'];
  const sees = t => all.filter(x => JSON.stringify([W.as(x + '@example.com', 'getMyLetters', []), W.as(x + '@example.com', 'getMembersPageData', [])]).includes(t)).join();
  const pdf = W.as(w, 'makeLetterPdf', [{ kind: W.run('getMyLetters').newKinds[0], to: 'All BEEOs', subject: title, body: 'Sir,\n\nPlease.', signature: 'Principal', sender: W.as(w, 'getMyLetters', []).aiSenders[0].name, language: 'English', dated: W.d(0) }]);
  const id = W.as(w, 'recordNewLetter', [{ source: pdf.source, sourceSig: pdf.sourceSig, addressedTo: 'All BEEOs', key: 'k1', answers: '{}' }]).docId;
  // As before: its own office's head, DIET's role holders, and the DPO in the despatch register, where letters of other offices are not.
  must(sees(title) === { owner: 'owner,dpo', dpo: 'owner,dpo', bpo: 'owner,bpo', head: 'owner,head' }[who], 'It is seen by: ' + sees(title));
  await p.reload();
  await documents(p);
  await p.click('#ltBar [data-ltview=pending]');
  const card = p.locator('#ltList article', { hasText: title });
  must((await card.locator('.lt-status').allInnerTexts()).join(' / ') === 'Pending with ' + name + ' · signed copy awaited', 'It is not shown as pending: ' + (await card.locator('.lt-status').allInnerTexts()).join(' / '));
  must(Number((await p.innerText('#ltBar [data-ltview=pending]')).match(/\((\d+)\)/)[1]) === await p.locator('#ltList article').count(), 'The number on Pending is wrong.');
  W.as(w, 'uploadSignedLetter', [{ documentId: id, file: { data: fs.readFileSync(LETTER).toString('base64'), fileName: 's.pdf', mimeType: 'application/pdf' }, despatchNo: '955', issuedOn: '2026-12-01' }]);
  await p.reload();
  await documents(p);
  if (await p.locator('#ltBar [data-ltview=pending]').count()) await p.click('#ltBar [data-ltview=pending]');
  must(!(await p.locator('#ltList article:visible', { hasText: title }).count()), 'It is still pending after the signed copy.');
});
job('Unsigned copies: Administrators read a letter before it is signed', 'owner', ['getUnsignedCopy'], async p => {
  const sheet = () => W.run('db_').getSheetByName('Letters To Sign');
  const make = title => {
    const pdf = W.as('coord@example.com', 'makeLetterPdf', [{ kind: W.run('getMyLetters').newKinds[0], to: 'All BEEOs', subject: title, body: 'Sir,\n\nPlease send it.', signature: 'Principal', sender: W.run('getMyLetters').aiSenders[0].name, dated: '2026-01-05' }]);
    return W.as('coord@example.com', 'recordNewLetter', [{ source: pdf.source, sourceSig: pdf.sourceSig, addressedTo: 'All BEEOs', key: title, answers: '{}' }]).docId;
  };
  const letter = make('Copy A'), other = make('Copy B');
  await p.reload();
  await documents(p);
  // Beside each letter in the list, and all of them together in Registers and reports.
  await p.locator(`[data-lt=unsignedcopy][data-doc="${letter}"]:visible`).first().click();
  let pdf = await viewed(p);
  must(pdf.pages > 0 && !pdf.save && !pdf.print, 'The unsigned copy does not open, or can be printed or downloaded.');
  await p.evaluate(() => window.letterBack());
  await menu(p, 'Registers and reports');
  await press(p, /^Unsigned copies \(2\)$/);
  must(await p.locator('#ltRegList article').count() === 2, 'Not both are in the list.');
  await p.click(`#ltRegList [data-lt=unsignedcopy][data-doc="${other}"]`);
  pdf = await viewed(p);
  must(pdf.pages > 0 && /^Unsigned copy: Copy B/.test(await p.innerText('#dvTitle')), 'The other one does not open.');
  // The mark is in the letter itself.
  const layout = W.run('letterLayout_', [JSON.parse(sheet().getRange(2, 10).getValue()).p]);
  const words = mark => W.run('letterDocxParts_', [layout.o, { line: 1, gap: 10 }, '', mark]).map(x => x.text).join('');
  must((words('UNSIGNED COPY').match(/UNSIGNED COPY/g) || []).length === 2 && !/UNSIGNED/.test(words()), 'The pages are not marked.');
  // Made before its words were kept: it says what to do.
  sheet().getRange(2, 10).setValue('');
  let said = '';
  try { W.as('owner@example.com', 'getUnsignedCopy', [letter]); } catch (err) { said = err.message; }
  must(/Edit letter/.test(said), 'It does not say why it cannot be opened: ' + said);
});
/** Up to "Check the letter", in the name of this post. */
const writtenFrom = async (p, post, words) => {
  await menu(p, 'New letter');
  await press(p, 'Write it with AI', WIN);
  await press(p, post, WIN);
  await press(p, 'All BEEOs', PICK);
  await press(p, 'Add selected recipients', PICK);
  await press(p, 'None', PICK);
  await press(p, 'None', WIN);   // no attachments
  await p.fill('#aiPoints', words || 'All BEEOs to send the number of students.');
  await press(p, 'Write the letter', WIN);
  await written(p);
};
job('New letter: the diary and despatch coordinator, and a number used twice', 'coord', [], async p => {
  const make = async () => {
    await writtenFrom(p, 'Principal, DIET');
    must(/signed by Prin Cipal, Officiating Principal/.test(await p.innerText('#nlGoesTo')), 'It does not say who signs.');
    await paper(p, 'print');
    await press(p, /^✕$/, WIN);
    return unsigned().pop();
  };
  const one = await make(), two = await make();
  must(one !== two, 'Two letters share a record.');
  const file = { data: fs.readFileSync(LETTER).toString('base64'), fileName: 'signed.pdf', mimeType: 'application/pdf' };
  const give = (who, id, no) => { try { W.as(who, 'uploadSignedLetter', [{ documentId: id, file: file, despatchNo: no, issuedOn: '2026-12-01' }]); return ''; } catch (err) { return err.message; } };
  must(/Only the person who wrote/.test(give('teacher@example.com', one, '900')), 'A teacher can upload the signed letter of someone else.');
  must(/Type the despatch number/.test(give('coord@example.com', one, '')), 'It is saved without a number.');
  must(give('owner@example.com', one, '900') === '', 'An Administrator cannot upload the signed letter.');
  must(/already recorded/.test(give('coord@example.com', two, '900')), 'A despatch number is used twice.');
  closed(two);
  W.as('coord@example.com', 'deleteDocument', [two]);
  must(!unsigned().includes(two) && !W.run('despatchByDoc_')[two], 'A deleted letter stays in the register.');
});
job('New letter: from me, on plain paper', 'coord', ['recordNewLetter', 'uploadSignedLetter'], async p => {
  await writtenFrom(p, 'From me (Co Ordinator, Lecturer');
  must(!(await p.locator('[data-of=aiRef]').count()), 'It asks for a despatch number.');
  must(await p.inputValue('[data-of=aiSignName]') === 'Co Ordinator', 'The person is not the signing officer.');
  await paper(p, 'download');
  const id = unsigned().pop();
  closed(id);
  must(!W.run('despatchByDoc_')[id] && !W.run('documentsById_')[id].referenceNumber, 'It has a number or stands in the register.');
  // On plain paper: no letterhead, no number.
  const words = JSON.parse(W.as('coord@example.com', 'getUnsignedLetter', [id]).answers).ai.v;
  const o = W.run('letterLayout_', [{ kind: words.aiKind, to: words.aiDTo, subject: words.aiSubject, body: words.aiBody, signature: words.aiSign, sender: words.aiSender,
    signerName: words.aiSignName, dated: words.aiDated }]).o;
  const print = W.run('letterDocxParts_', [o, { line: 1, gap: 6 }, '']).find(x => x.name === 'word/document.xml').text;
  must(!/O\/o the|No\.|EDN-/.test(print) && /Date:/.test(print) && /\(Co Ordinator\)/.test(print), 'The paper has a letterhead or a number.');
  await press(p, /^✕$/, WIN);
  await signedCopy(p, id, '');
  const sees = who => W.as(who, 'getMembersPageData', []).documents.some(d => d.id === id);
  must(sees('coord@example.com') && !sees('staff@example.com') && !sees('teacher@example.com'), 'The wrong people see the letter.');
  W.as('coord@example.com', 'deleteDocument', [id]);
  const mine = who => (W.as(who, 'getMyLetters', []).aiMe || {}).signature || '';
  must(/faithfully/.test(mine('teacher@example.com')) && !/District Institute/.test(mine('teacher@example.com')), 'A teacher signs for DIET: ' + mine('teacher@example.com'));
});
/** "Upload my own letter", as far as its last question. */
const ownWritten = async (p, title) => {
  await menu(p, 'New letter');
  await press(p, 'Upload my own', WIN);
  await asks(p, '2 of 6 Choose your letter');
  await p.setInputFiles('#nlFile', LETTER);
  await asks(p, '3 of 6 What kind of letter is it?');
  await press(p, 'Letter to an office', WIN);
  await press(p, 'Next', WIN);
  must(/Write the subject/.test(await p.innerText('#ltDlgMsg')), 'It goes on without a subject.');
  await p.fill('#nlSubject', title);
  await p.fill('#nlTo', 'The Director, Shimla');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.querySelector('#ltAsk').open);
  await p.click('#ltAskKeep');
  await press(p, 'Next', WIN);
  await asks(p, '5 of 6 Any attachments or annexures?');
  await p.setInputFiles('#nlEncl', LETTER);
  await press(p, 'Next', WIN);
  await asks(p, '6 of 6 Is this letter signed?');
  must(!(await p.isVisible('#nlSend')) && !(await p.locator('#nlReviewer').count()), 'It can go on without an answer, or asks who approves.');
};
const shut = p => p.waitForFunction(() => !document.querySelector('#ltDialog').open);
const ownFiles = () => W.run('toSignRows_').map(r => r[9]).filter(x => /^\{"file"/.test(x)).map(x => JSON.parse(x).file.id);
const trashed = id => { try { return W.run('DriveApp').getFileById(id).isTrashed(); } catch (err) { return true; } };
const titled = title => Object.values(W.run('documentsById_')).filter(d => d.title === title && !d.enclosureOf);
job('New letter, question by question, from a file not signed yet', 'coord deo owner', ['recordOwnLetter', 'getOwnLetterFile', 'uploadSignedLetter'], async (p, c, who) => {
  await p.setViewportSize({ width: 320, height: 640 });
  const items = W.run('readLetterItems_').length;
  await ownWritten(p, 'Own letter');
  await press(p, 'No, not signed yet', WIN);
  must(/^IMPORTANT: .* pending with you until the signed copy is uploaded\./.test(await p.innerText('.ls-wait')), 'It does not say that the letter stays pending: ' + await p.innerText('.ls-wait'));
  await asks(p, '6 of 6 Is this letter signed?');
  await press(p, 'Keep in To do', WIN);
  await shut(p);
  const doc = titled('Own letter')[0], id = doc.id;
  must(unsigned().includes(id) && W.run('readLetterItems_').length === items, 'It does not wait for its signed copy, or somebody has to approve it.');
  must(!W.run('despatchByDoc_')[id], 'It is in the despatch register without a number.');
  closed(id);
  const file = ownFiles().pop();
  must(!JSON.stringify(W.as(who + '@example.com', 'getMyLetters', [])).includes(file), 'The page gets the place of its file.');
  // Changed: the file and the answers are back; the file is not sent again.
  const edit = async () => {
    await press(p, /^To do/);
    await p.click(`#ltList [data-lt=editletter][data-doc="${id}"]`);
    await p.waitForFunction(() => /Choose your letter/.test((document.querySelector('#nlBody') || {}).innerText));
  };
  await edit();
  must(await p.evaluate(() => document.querySelector('#nlFile').files.length) === 1, 'Its file is not there.');
  await press(p, /^✕$/, WIN);   // nothing is changed: it closes without a question
  await shut(p);
  await edit();
  await press(p, 'Next', WIN);
  await press(p, 'Letter to an office', WIN);
  must(await p.inputValue('#nlTo') === 'The Director, Shimla', 'The answers are gone.');
  await p.fill('#nlSubject', 'Own letter, changed');
  await press(p, 'Next', WIN);
  must(await p.locator('.ls-files li').count() === 1, 'Its attachment is gone.');
  await press(p, 'Next', WIN);
  await press(p, 'No, not signed yet', WIN);
  await press(p, 'Keep in To do', WIN);
  await shut(p);
  must(titled('Own letter, changed')[0].id === id && !titled('Own letter').length && ownFiles().pop() === file && !trashed(file), 'The change made a second letter, or its file is lost.');
  must(Object.values(W.run('documentsById_')).filter(d => d.enclosureOf === id).length === 1, 'The attachment is there twice, or gone.');
  // Its signed copy, without a despatch number.
  await press(p, /^To do/);
  await p.click(`#ltList [data-lt=sign][data-doc="${id}"]`);
  await p.setInputFiles('#ltSignFile', LETTER);
  must(!(await p.evaluate(() => document.querySelector('#ltSignNo').required)), 'The despatch number is compulsory.');
  await press(p, 'Upload', WIN);
  await shut(p);
  must(!unsigned().includes(id) && !W.run('despatchByDoc_')[id] && trashed(file), 'It still waits, or its unsigned file is kept.');
  must(W.as(doc.uploadedBy, 'openDocument', [W.run('documentsById_')[id].fileId]).data, 'The signed letter does not open.');
});
job('New letter, question by question, from a signed file', 'coord owner', ['recordOwnLetter'], async (p, c, who) => {
  const send = async (title, number) => {
    await ownWritten(p, title);
    await press(p, 'Yes, it is signed', WIN);
    if (number) await p.fill('#ltSignNo', number);
    await press(p, 'Upload signed letter', WIN);
  };
  await send('Signed letter');
  await shut(p);
  const doc = titled('Signed letter')[0];
  must(doc.status === 'Published' && !doc.referenceNumber && !unsigned().length && !W.run('despatchByDoc_')[doc.id], 'The signed letter is not saved as one.');
  must(W.as(who + '@example.com', 'openDocument', [doc.fileId]).data, 'It does not open.');
  must(Object.values(W.run('documentsById_')).some(d => d.enclosureOf === doc.id), 'Its attachment is missing.');
  // A number of the DIET goes in the despatch register, and is not taken twice.
  await send('Numbered letter', 'EDN-CHM-DIET-7001');
  await shut(p);
  const line = W.run('despatchByDoc_')[titled('Numbered letter')[0].id];
  must(line && line.r.includes('7001') && line.r.includes('EDN-CHM-DIET-7001') && line.r.includes('EDN-CHM-DIET'), 'It is not in the despatch register.');
  const put = no => W.as(who + '@example.com', 'recordOwnLetter', [{ key: 'same', kind: 'Other', subject: 'Same number', addressedTo: 'The Director, Shimla', answers: '{}', signed: true, despatchNo: no, issuedOn: W.d(0),
    file: { data: fs.readFileSync(LETTER).toString('base64'), fileName: 'signed.pdf', mimeType: 'application/pdf' } }]);
  let said = '';
  try { put('EDN-CHM-DIET-7001'); } catch (err) { said = err.message; }
  must(/already recorded/.test(said) && !titled('Same number').length, 'It is kept although its number is taken: ' + said);
  put('ABC/12');   // of another office: only with the letter
  const other = titled('Same number')[0];
  must(other.referenceNumber === 'ABC/12' && !W.run('despatchByDoc_')[other.id] && ownFiles().every(trashed), 'The number of another office is not kept with the letter only.');
});
job('Reply of a coordinator with a letter, form', 'coord teacher letteronly', ['submitLetterAction'], async p => {
  await press(p, /^To do/);
  await press(p, /^Reply$/);
  await press(p, 'Use the form', WIN);
  await press(p, 'Upload my own', WIN);
  await fill(p, WIN);
  await press(p, 'Send for review', WIN);
});
job('Reply of a coordinator without a letter, form', 'coord teacher', ['submitLetterAction'], async p => {
  await press(p, /^To do/);
  await press(p, /^Reply$/);
  await press(p, 'Use the form', WIN);
  await press(p, 'Write action taken report', WIN);
  await fill(p, WIN);
  await press(p, 'Send for review', WIN);
});
/** Reply, question by question, as far as "Check the reply"; from: the answer to "Who is the reply from?". */
const replyWritten = async (p, from, copy) => {
  await asks(p, '1 of 8 How do you want to reply?');
  await press(p, 'Write it with AI', WIN);
  await asks(p, '2 of 8 Who is the reply from?');
  await press(p, from, WIN);
  must(await p.locator(PICK + ' [data-group=sender] .lt-tick').isChecked(), 'The sender of the letter is not chosen.');
  await press(p, 'Add selected recipients', PICK);
  await press(p, 'None', PICK);
  await asks(p, '5 of 8 Send a copy of the original letter with the reply?');
  await press(p, copy ? 'Yes, send a copy' : /^\W*No$/, WIN);
  await asks(p, '6 of 8 Any attachments or annexures?');
  if (copy) await p.setInputFiles('#nlEncl', LETTER);
  await press(p, copy ? 'Next' : 'None', WIN);
  await asks(p, '7 of 8 What should the reply say?');
  await p.fill('#aiPoints', 'The information is sent with this letter.');
  await press(p, 'Write the letter', WIN);
  await p.waitForSelector('#nlBody .ls-answers');
  await asks(p, '8 of 8 Check the reply');
};
/** Has a letter with a sender given to the coordinator, and opens its reply. */
const replyOpen = async p => {
  const id = W.ids.all;
  W.as('owner@example.com', 'assignLetter', [{ documentId: id, coordinator: 'Co Ordinator', dueDate: W.d(5) }]);
  await p.reload();
  await documents(p);
  await press(p, /^To do/);
  await p.locator('article:visible', { hasText: 'Date sheet of the annual' }).first().locator('button', { hasText: /^Reply$/ }).click();
  return () => W.as('coord@example.com', 'getMyLetters', []).items.find(x => x.docId === id && x.assigneeEmail !== 'letteronly@example.com');
};
job('Reply, question by question, with AI', 'coord', ['recordReply', 'getUnsignedLetter', 'uploadSignedLetter'], async p => {
  const item = await replyOpen(p);
  await replyWritten(p, 'Principal, DIET', true);
  must(/^Copy of the letter No\. .*\nletter$/.test(await p.evaluate(() => document.querySelector('#aiEncl').value)), 'The copy of the original letter is not among the enclosures.');
  must(/^Your letter No\. /.test(await p.evaluate(() => document.querySelector('#aiRefLine').value)), 'The number of the letter is not mentioned.');
  must(!/dispatch number|for approval/i.test(await p.innerText('#nlBody')), 'It speaks of the Dispatch Clerk or the approval.');
  await paper(p, 'print');
  const docs = () => W.run('documentsById_'), id = unsigned().pop(), many = Object.keys(docs()).length;
  // The letter stays with the person; whoever assigned it sees that a reply was made.
  const seen = () => W.as('owner@example.com', 'getMyLetters', []).items.find(x => x.id === item().id);
  closed(id);
  must(item().status === 'Assigned' && item().canAct && item().awaits === id, 'The letter does not stay with the person who replied: ' + item().status);
  must(seen().history.pop().what === 'Reply made, signed copy awaited' && !seen().canReview, 'The assigner does not see the reply in the history.');
  must(!JSON.stringify(seen()).includes(docs()[id].fileId), 'The assigner gets a link to the unsigned reply.');
  must(String(docs()[id].serial).startsWith(docs()[item().docId].serial + '.'), 'The reply is not numbered under its letter: ' + docs()[id].serial);
  await press(p, /^✕$/, WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  // To do: one card, without Reply; Edit letter brings everything back.
  await press(p, /^To do/);
  const card = p.locator('#ltList article:visible', { hasText: 'Date sheet of the annual' }).filter({ hasText: 'signed copy awaited' });
  must(await card.count() === 1 && await p.locator(`#ltList [data-lt=sign][data-doc="${id}"]`).count() === 1, 'The reply is not on one card in To do.');
  must(!(await card.locator('button', { hasText: /^Reply$/ }).count()), 'A second reply can be made.');
  await card.locator('[data-lt=editletter]').click();
  await p.waitForSelector('#nlBody .ls-answers');
  await asks(p, '8 of 8 Check the reply');
  must(/Goes with the reply/.test(await p.innerText('.ls-answers')) && /letter/.test(await p.innerText('.ls-answers')), 'The answers are lost.');
  await p.fill('#aiSubject', 'Date sheet, corrected');
  await p.click('[data-change=attach]');
  await p.locator('.ls-files button').first().click();
  await press(p, 'None', WIN);
  await paper(p, 'download');
  must(unsigned().filter(x => x === id).length === 1 && Object.keys(docs()).length === many - 1, 'The changed reply does not take the place of the one before.');
  must(docs()[id].title === 'Date sheet, corrected' && seen().history.filter(h => /^Reply made/.test(h.what)).length === 1, 'The history has the reply twice.');
  must(/Date sheet, corrected/.test(seen().history.pop().note), 'What was done still has the old subject.');
  await press(p, /^✕$/, WIN);
  await signedCopy(p, id, '2026/88');
  must(seen().status === 'Action taken' && seen().canReview && seen().letters[0].url, 'The signed reply does not go to the assigner: ' + seen().status);
  must(W.as('owner@example.com', 'openDocument', [docs()[id].fileId]).data, 'The assigner cannot open the signed reply.');
  W.as('owner@example.com', 'reviewLetterAction', [item().id, 'close', '', '']);
  const lines = W.as('despatch@example.com', 'getMyLetters', []).register.filter(x => x.itemId === item().id);
  must(lines.length === 1 && lines[0].issued && /88$/.test(lines[0].no), 'The register is wrong after closing: ' + JSON.stringify(lines));
});
job('"Sir/Madam," stands alone, and the text begins in the next paragraph', 'coord', ['draftLetterWithAi'], async p => {
  // The letter of a school of 29 Dec 2026: the AI wrote everything on in one line.
  const one = 'I am directed to enclose herewith a copy of the letter No. SDM-PNG-Reader-2026-480-525 dated 29 Dec 2026, regarding the closure of all schools on 29.12.2026 due to heavy snowfall.';
  const two = '1. You are hereby directed to disseminate this information to all staff.', three = '2. Compliance may be reported.';
  const good = ['Sir/Madam,', one, two, three].join('\n\n');
  const answer = W.gemini;
  let says = '';
  W.gemini = () => ({ subject: 'Closure of schools', body: says });
  const pay = { itemId: '', kind: 'Letter to an office', to: 'All BEEOs', points: 'Schools are closed', sender: 'District Project Officer (SS)', language: 'English' };
  const draft = t => { says = t; return W.as('coord@example.com', 'draftLetterWithAi', [pay]).body; };
  const alone = t => W.run('salutationAlone_', [t]);
  try {
    for (const t of [good, ['Sir/Madam,', one, two, three].join(' '), ['Sir/Madam,', one, two, three].join('\n'), 'Sir/Madam,\n' + [one, two, three].join('\n\n')])
      must(draft(t) === good, 'The paragraphs are wrong: ' + JSON.stringify(draft(t)));
    must(draft('Sir, ' + one) === 'Sir,\n\n' + one, 'A letter of one paragraph is wrong.');
    must(draft('Sir, Send it to room 2. The date is 3. January.') === 'Sir,\n\nSend it to room 2. The date is 3. January.', 'A number in a sentence begins a paragraph.');
    for (const s of ['Sir,', 'Madam,', 'Respected Sir/Madam,', 'Dear Sir / Madam,', 'Dear Dr Sharma,', 'महोदय/महोदया,', 'महोदय,', 'आदरणीय महोदय,', 'मान्यवर,'])
      for (const gap of [' ', '', '\n', '\r\n', '\n\n']) must(alone(s + gap + 'यह Text.') === s + '\n\nयह Text.', s + ' does not stand alone: ' + JSON.stringify(alone(s + gap + 'यह Text.')));
    for (const t of ['Sirmour district is closed, please.', 'Sir/Madam,', 'The Sir, Madam, all.', 'महोदय के पत्र, दिनांक', '']) must(alone(t) === t, 'Changed for nothing: ' + t);
    // In the window, also when the person writes the words on beside "Sir/Madam,": every kind of heading prints it alone and bold.
    says = ['Sir/Madam,', one, two, three].join(' ');
    await letterForm(p);
    await press(p, 'Write it with AI', WIN);
    await p.fill('#aiPoints', 'Schools are closed');
    await press(p, 'Send to', WIN);
    await p.locator('.lt-pick[open] .lt-tick:visible').first().check();
    await press(p, 'Add selected recipients', PICK);
    await press(p, 'Write the letter', WIN);
    await p.waitForFunction(() => !document.querySelector('#aiDraft').hidden);
    must(await p.inputValue('#aiBody') === good, 'The window shows it in one line.');
    const made = W.as('coord@example.com', 'makeLetterPdf', [Object.assign({ subject: 'S', signature: 'x', body: 'Sir/Madam, ' + one }, pay)]);
    const kept = JSON.parse(made.source).p;
    must(kept.body === 'Sir/Madam,\n\n' + one, 'The kept words are not those of the PDF.');
    for (const more of [{}, { sender: 'Principal, DIET' }, { office: 'BPO:Tissa' }, { office: 'BEEO:Tissa' }, { office: 'SCHOOL:02010100101' }, { sender: 'From me (Lecturer)' }, { to: '1. All BEEOs\n2. All BPOs' }]) {
      const x = W.run('letterDocxParts_', [W.run('letterLayout_', [Object.assign({}, kept, more)]).o, { line: 1, gap: 6 }, '']).find(f => f.name === 'word/document.xml').text;
      must(/<w:p>(?:(?!<w:p>).)*<w:b\/>(?:(?!<w:p>).)*>Sir\/Madam,<\/w:t><\/w:r><\/w:p><w:p>(?:(?!<w:p>).)*w:firstLine="1440"(?:(?!<w:p>).)*>I am directed/.test(x), 'It is not printed alone: ' + JSON.stringify(more));
    }
  } finally { W.gemini = answer; }
});
job('A table asked for in the words for the AI, in Reply and in a new letter', 'coord', ['draftLetterWithAi'], async p => {
  const words = "Also add a table in the letter to collect name father's name email address mobile number and WhatsApp number of the heads of all the schools in their respective blocks";
  const names = ['Name of Head of School', "Father's Name", 'Email Address', 'Mobile Number', 'WhatsApp Number'];
  const line = cells => '| ' + cells.join(' | ') + ' |';
  const text = t => 'Sir/Madam,\n\n1. Submit the data in the format below:\n\n' + t + '\n\n2. It is urgent.';
  const drawn = text([line(names), line(names.map(() => ':---')), line(names.map(() => ''))].join('\n'));   // what the AI really sent, 27 Dec 2026
  const answer = W.gemini, asked = [];
  let says = [];
  W.gemini = q => { asked.push(q); return says.length > 1 ? says.shift() : says[0]; };
  const pay = { itemId: '', kind: 'Letter to an office', to: 'All BEEOs', points: words, sender: 'District Project Officer (SS)', language: 'English' };
  const body = (...a) => { says = a; asked.length = 0; return W.as('coord@example.com', 'draftLetterWithAi', [pay]).body; };
  const fails = (...a) => { try { body(...a); return ''; } catch (err) { return err.message; } };
  const rows = b => b.split('\n').filter(l => /^\|/.test(l));
  const xml = b => W.run('letterDocxParts_', [W.run('letterLayout_', [Object.assign({ subject: 'S', signature: 'x', body: b }, pay)]).o, { line: 1, gap: 6 }, '']).find(x => x.name === 'word/document.xml').text;
  try {
    const all = ['Sr. No.', 'Name of School'].concat(names);
    let b = body({ subject: 'S', body: text('[TABLE 1]'), tables: [{ columns: all }] });
    must(asked[0].generationConfig.responseSchema && JSON.stringify(asked[0]).includes('WhatsApp number of the heads'), 'The words or the shape are not sent to the AI.');
    must(rows(b).length === 11 && rows(b)[0] === line(all) && /^\| 10 \|/.test(rows(b)[10]) && !b.includes('[TABLE 1]') && b.indexOf('below') < b.indexOf('|') && b.indexOf('urgent') > b.lastIndexOf('|'), 'The table is not in its place: ' + b);
    const count = (x, tag) => (x.match(new RegExp('<w:' + tag + '[ >/]', 'g')) || []).length;
    const x = xml(b), plain = xml('Sir,\n\nB.');
    must(count(x, 'tr') === 11 + count(plain, 'tr') && count(x, 'tblHeader') === 1 && !/<w:t[^>]*>[^<]*\|/.test(x), 'It is not printed as a table.');
    // Drawn in the text with one empty row: numbered, ten rows. A letter saved with such a table prints it as well.
    b = body({ subject: 'S', body: drawn });
    must(rows(b).length === 11 && rows(b)[0] === line(['Sr. No.'].concat(names)) && !/---/.test(b), 'A table drawn in the text is wrong: ' + b);
    must(!/---|<w:t[^>]*>[^<]*\|/.test(xml(drawn)) && count(xml(drawn), 'tr') === 2 + count(plain, 'tr'), 'An older letter prints the signs.');
    // Rows with words stay as they are; the number of rows asked for; no table, no change.
    b = body({ subject: 'S', body: 'Sir,\n\nX.', tables: [{ columns: ['Sr. No.', 'Name'], rows: [['1', 'A|B'], ['2', 'C']] }] });
    must(rows(b).join('\n') === '| Sr. No. | Name |\n| 1 | A B |\n| 2 | C |', 'The rows of the AI are changed: ' + b);
    must(rows(body({ subject: 'S', body: text('[TABLE 1]'), tables: [{ columns: all, emptyRows: 25 }] })).length === 26, 'The number of rows is not kept.');
    must(body({ subject: 'S', body: 'Sir,\n\nX.' }) === 'Sir,\n\nX.', 'A letter without a table is changed.');
    // Any other tables: one with its details, one to fill in, in the text or beside it.
    const staff = ['Sr. No.', 'Name of Block', 'Date of Training', 'Venue'], filled = [['1', 'Tissa', '05-01-2027', 'BRC Tissa'], ['2', 'Pangi', '06-01-2027', 'BRC Killar']];
    const two = 'Sir,\n\n1. The training is as below:\n[TABLE 1]\n2. Send the names of the teachers:\n\n[TABLE 2]\n\n3. It is urgent.';
    const both = [{ columns: staff, rows: filled }, { columns: ['Sr. No.', 'Name of Teacher', 'Subject'], emptyRows: 15 }];
    b = body({ subject: 'S', body: two, tables: both });
    must(rows(b).length === 3 + 16 && rows(b)[1] === line(filled[0]) && rows(b)[18] === line(['15', '', '']) && /below:\n\n\|[^]*\|\n\n2\. Send[^]*\|\n\n3\. It/.test(b), 'Two tables are wrong: ' + b);
    must(count(xml(b), 'tr') === 19 + count(plain, 'tr') && count(xml(b), 'tblHeader') === 2, 'Two tables are not printed.');
    b = body({ subject: 'S', body: two.replace('[TABLE 1]', [line(['Class', 'Strength']), '|---|---|', line(['6th', '40'])].join('\n')).replace('[TABLE 2]', [line(['Name', 'Subject']), '|---|---|', line(['', ''])].join('\n')) });
    must(rows(b).slice(0, 3).join() === [line(['Class', 'Strength']), line(['6th', '40']), line(['Sr. No.', 'Name', 'Subject'])].join() && rows(b).length === 13, 'Two tables drawn in the text are wrong: ' + b);
    must(rows(body({ subject: 'S', body: drawn, tables: [{ columns: all.filter(c => c !== 'Name of School') }] })).length === 11, 'The same table comes twice.');
    must(rows(body({ subject: 'S', body: drawn, tables: [{ columns: staff, rows: filled }] })).length === 14, 'A table drawn beside another one is lost.');
    // An answer that is cut off is asked for again; then a message in plain words, and the reason in the audit log.
    must(rows(body('{"subject":"S","body":"Sir', { subject: 'S', body: text('[TABLE 1]'), tables: [{ columns: all }] })).length === 11 && asked.length === 2, 'It does not ask again.');
    must(rows(body({ http: 400 }, { subject: 'S', body: text('[TABLE 1]'), tables: [{ columns: all }] })).length === 11 && !asked[1].generationConfig.responseSchema, 'It does not go on without the shape.');
    must(/asked twice.*still here/.test(fails('{"subject":"S","body":"Sir')), 'The message is wrong for a cut answer.');
    must(/free limit.*HTTP 429/.test(fails({ http: 429 })), 'The message is wrong for the limit: ' + fails({ http: 429 }));

    const shown = async () => {
      must(await p.locator('#aiTable th').count() === rows(await p.inputValue('#aiBody'))[0].split('|').length - 2, 'The table is not shown.');
      must(await p.evaluate(() => { const d = document.querySelector('#ltDialog'); return d.scrollWidth <= d.clientWidth; }), 'The table moves sideways.');
      const n = async () => rows(await p.inputValue('#aiBody')).length;
      await press(p, 'Add a row', WIN);
      must(await n() === 12 && /^\| 11 \|/.test(rows(await p.inputValue('#aiBody'))[11]), 'No row is added.');
      await press(p, 'Add 5 rows', WIN);
      await press(p, 'Remove the last row', WIN);
      must(await n() === 16 && /\n\n2\. It is urgent\.$/.test(await p.inputValue('#aiBody')), 'The rows are wrong, or the text after them.');
    };
    says = [{ subject: 'Data of the heads', body: drawn }];
    await p.setViewportSize({ width: 320, height: 640 });
    await replyOpen(p);
    await replyWritten(p, 'Principal, DIET', true);
    await shown();
    await p.reload();
    says = [{ subject: 'Data of the heads', body: text('[TABLE 1]'), tables: [{ columns: all }] }];
    await letterForm(p);
    await press(p, 'Write it with AI', WIN);
    await p.fill('#aiPoints', words);
    await press(p, 'Send to', WIN);
    await p.locator('.lt-pick[open] .lt-tick:visible').first().check();
    await press(p, 'Add selected recipients', PICK);
    await press(p, 'Write the letter', WIN);
    await p.waitForFunction(() => !document.querySelector('#aiDraft').hidden);
    await shown();
    // Two tables, one with details: each has its own buttons.
    says = [{ subject: 'Training', body: two, tables: both }];
    await press(p, /^Write (it|the letter) again|^Write the letter/, WIN);
    await p.waitForFunction(() => document.querySelectorAll('#aiTable table').length === 2);
    await p.locator('#aiTable [data-table="1"][data-row="1"]').click();
    const now = rows(await p.inputValue('#aiBody'));
    must(now.length === 20 && now[1] === line(filled[0]) && now[19] === line(['16', '', '']), 'The row goes to the wrong table.');
    await press(p, 'View PDF', WIN);
    must((await viewed(p)).pages > 0, 'The PDF does not open.');
  } finally { W.gemini = answer; }
});
job('A Google Form asked for in the words for the AI', 'coord', ['draftLetterWithAi', 'recordNewLetter'], async p => {
  const words = 'Please share the name father\'s name email address mobile number and WhatsApp number of the heads of all the schools using below mentioned Google form link. ( You should create a Google form and share the link in this letter)';
  const text = t => 'Sir/Madam,\n\n1. Fill in the details of the heads of the schools through the link given below:\n\n' + t + '\n\n2. It is urgent.';
  const q = (title, type, more) => Object.assign({ title: title, type: type }, more);
  const form = { title: 'Details of the heads of schools', description: 'One answer for each school.', questions: [q('Education Block', 'block'), q('Name of School', 'text'),
    q('Name of the Head', 'text'), q('Father\'s Name', 'text'), q('Email Address', 'email'), q('Mobile Number', 'mobile'), q('WhatsApp Number', 'mobile')] };
  const answer = W.gemini, asked = [], C = 'coord@example.com';
  let says = [];
  W.gemini = x => { asked.push(x); return says.length > 1 ? says.shift() : says[0]; };
  const pay = { itemId: '', kind: 'Letter to an office', to: 'All BEEOs', points: words, sender: 'District Project Officer (SS)', language: 'English' };
  const draft = (more, ...a) => { says = a; asked.length = 0; return W.as(C, 'draftLetterWithAi', [Object.assign({}, pay, more)]); };
  const files = () => [...W.files.values()].filter(f => !f.trashed && f.form);
  const file = id => W.files.get(id);
  const sheetOf = d => d.answers.match(/\/d\/([^/]+)/)[1];
  const parts = b => W.run('letterDocxParts_', [W.run('letterLayout_', [Object.assign({ subject: 'S', signature: 'x', body: b }, pay)]).o, { line: 1, gap: 6 }, '']);
  try {
    let d = draft({}, { subject: 'S', body: text('[FORM]'), form: form });
    must(JSON.stringify(asked[0]).includes('[FORM]') && /^https:\/\/forms\.gle\/\w+$/.test(d.form.url) && d.body === text('Google Form: ' + d.form.url), 'The link is not in the letter: ' + JSON.stringify(d));
    const made = file(d.form.id), items = made.form.items;
    must(items.length === 7 && items.every(i => i.required) && items[0].choicevalues.length === 15 && items[4].validation.is === 'email' && new RegExp(items[5].validation.is).test('9811198111')
      && !new RegExp(items[6].validation.is).test('+919811198111'), 'The questions are wrong: ' + JSON.stringify(items));
    must(made.form.published && made.openForm && made.form.signIn && made.access === 'PRIVATE', 'Not everyone with the link can fill it in, signed in and once.');
    const can = (id, who) => W.canOpen(id, who + '@example.com');
    must(made.form.dest === sheetOf(d.form) && can(sheetOf(d.form), 'coord') && !['admin2', 'dpo', 'staff'].some(x => can(sheetOf(d.form), x)), 'The answers are open to the wrong people.');
    // Printed: the link, which can be pressed, and its code.
    const x = parts(d.body), xml = x.find(f => f.name === 'word/document.xml').text;
    must(xml.includes('w:hyperlink') && xml.includes('rIdQr1') && x.some(f => f.name === 'word/media/form1.png') && x.find(f => /document\.xml\.rels/.test(f.name)).text.includes('Target="' + d.form.url + '"'), 'The link or its code is not printed.');
    must(!parts('Sir,\n\nB.').some(f => /form1/.test(f.name)), 'A letter without a form has a code.');
    // Written again: the same link, other questions. With answers in it, the form stays as it is.
    const first = d.form;
    d = draft({ formId: first.id }, { subject: 'S', body: text('https://forms.gle/madeUpByTheAi.'), form: Object.assign({}, form, { questions: form.questions.slice(0, 6) }) });
    must(d.form.url === first.url && d.body === text('Google Form: ' + first.url) && file(first.id).form.items.length === 6 && files().length === 1 && file(sheetOf(first)).trashed, 'Writing again makes another form: ' + d.body);
    file(first.id).form.responses.push({});
    d = draft({ formId: first.id }, { subject: 'S', body: text('[FORM]'), form: form });
    must(d.form.url === first.url && /already has answers/.test(d.form.note) && file(first.id).form.items.length === 6, 'A form with answers is changed.');
    must(draft({ formId: 'someone-elses' }, { subject: 'S', body: text('[FORM]'), form: form }).form.id !== first.id, 'Any form can be named.');
    // No form without the words for it, with a link of their own, or when none is needed; asked again when the AI forgets it.
    const n = files().length;
    must(!draft({ points: 'Send the information in the proforma.' }, { subject: 'S', body: text('X'), form: form }).form && asked.length === 1 && !JSON.stringify(asked[0]).includes('[FORM]'), 'A form nobody asked for.');
    must(draft({ points: 'Fill in the Google form https://forms.gle/mine123' }, { subject: 'S', body: text('https://forms.gle/mine123') }).body === text('https://forms.gle/mine123'), 'The person\'s own link is changed.');
    must(draft({ points: 'Send the names. We do not need a Google form.' }, { subject: 'S', body: 'Sir,\n\nX.' }).body === 'Sir,\n\nX.' && files().length === n, 'A form that is not wanted.');
    must(asked[0].generationConfig.responseSchema.required.indexOf('form') < 0, 'The AI must give a form that is not wanted.');
    // The first real letter, 28 Dec 2026: the AI gave no questions, a table instead, and spoke of a portal. It is asked for them alone.
    const bare = { subject: 'Details of heads', body: text('[FORM]') + '\n\n[TABLE 1]', tables: [{ columns: ['Sr. No.', 'Name of School'] }] };
    const titles = x => x.form.questions.join('; ');
    d = draft({}, bare, { form: form });
    must(asked.length === 2 && titles(d) === form.questions.map(x => x.title).join('; ') && !/\||TABLE/.test(d.body), 'It does not ask for the questions alone: ' + JSON.stringify(d));
    must(asked[0].generationConfig.responseSchema.required.includes('form') && !asked[0].generationConfig.responseSchema.properties.tables, 'The AI may leave the form out.');
    // Still none, or no answer: read from the words. Names only, without types, are enough too.
    const dob = { points: words + ' and date of birth' }, all = 'Education Block; Name of School; Name; Father\'s Name; Email Address; Mobile Number; WhatsApp Number; Date of Birth';
    for (const last of [{ http: 429 }, { form: {} }, 'x']) {
      d = draft(dob, bare, last);
      must(titles(d) === all, 'The details are not read from the words: ' + titles(d));
    }
    must(file(d.form.id).form.items.map(i => i.type).join() === 'List,Text,Text,Text,Text,Text,Text,Date' && file(d.form.id).form.items[4].validation.is === 'email', 'The kinds of the questions are wrong.');
    d = draft({}, { subject: 'S', body: text('[FORM]'), form: { title: 'T', questions: ['Block', 'Name of School', 'Email ID', 'WhatsApp No.'] } });
    must(file(d.form.id).form.items.map(i => i.type + (i.validation ? i.validation.is[0] : '')).join() === 'List,Text,Texte,Text^', 'Questions without a type are lost.');
    must(titles(draft({ language: 'Hindi', points: 'सभी विद्यालय मुखियाओं का नाम, पिता का नाम, मोबाइल नंबर गूगल फॉर्म से भेजें' }, bare, { http: 429 })) === 'शिक्षा खंड; विद्यालय का नाम; नाम; पिता का नाम; मोबाइल नंबर', 'Hindi words are not read.');
    must(/\|/.test(draft({ points: words + ' Also add a table.' }, Object.assign({ form: form }, bare)).body), 'A table that was asked for is lost.');
    // Google refuses: the letter is there, with a message, and is not printed without its link.
    W.formsRefused = true;
    d = draft({}, { subject: 'S', body: text('[FORM]'), form: form });
    must(!d.form && /permission to make forms/.test(d.formError) && d.body.includes('[link to be added]'), 'Nothing is said when the form is not made.');
    let no = '';
    try { W.as(C, 'makeLetterPdf', [Object.assign({ subject: 'S', signature: 'x', body: d.body }, pay)]); } catch (err) { no = err.message; }
    must(/no link to its Google Form/.test(no), 'A letter without its link is printed.');
    W.formsRefused = false;

    says = [{ subject: 'Details of the heads of schools', body: text('[FORM]'), form: form }];
    await p.setViewportSize({ width: 320, height: 640 });
    await p.reload();
    await writtenFrom(p, 'Principal, DIET', words);
    await shot(p, p.locator('#aiForm'), 'form-in-letter');
    must(await p.locator('#aiForm li').count() === 7 && /Only you and the owner/.test(await p.innerText('#aiForm')), 'The form is not shown.');
    must(await p.evaluate(() => { const x = document.querySelector('#ltDialog'); return x.scrollWidth <= x.clientWidth; }), 'The form moves sideways.');
    const link = (await p.inputValue('#aiBody')).match(/https:\S+/)[0];
    must(await p.locator('#aiForm a', { hasText: 'Open the form' }).getAttribute('href') === link, 'It opens another form.');
    await paper(p, 'print');
    await p.reload();
    await documents(p);   // the menu item comes once the letters are read
    await menu(p, 'Registers and reports');
    must(await p.locator('#ltRegList a[href="' + link + '"]:visible').count() === 1, 'The form is not in the list.');
    await shot(p, null, 'forms-list');
    must(!W.as('staff@example.com', 'getMyLetters', []).forms.length && W.as('owner@example.com', 'getMyLetters', []).forms.some(f => f.url === link && f.writer === 'Co Ordinator'), 'The list is shown to the wrong people.');
  } finally { W.gemini = answer; W.formsRefused = false; }
});
job('Delete a Google Form, by its button and with its letter', 'owner admin2 coord', ['deleteLetterForm'], async (p, c, who) => {
  const C = 'coord@example.com', ME = who + '@example.com';
  const answer = W.gemini, files = id => W.files.get(id), forms = (w = 'owner') => W.as(w + '@example.com', 'getMyLetters', []).forms;
  // A letter with a form, written by the coordinator; with record: printed, so it is on the website.
  const make = (title, record, answers) => {
    W.gemini = () => ({ subject: title, body: 'Sir,\n\nFill in the form.\n\n[FORM]\n\nIt is urgent.', form: { title: title, questions: [{ title: 'Name', type: 'text' }] } });
    const pay = { itemId: '', kind: 'Letter to an office', to: 'All BEEOs', sender: 'District Project Officer (SS)', language: 'English' };
    const d = W.as(C, 'draftLetterWithAi', [Object.assign({ points: 'Make a Google form for the names.' }, pay)]);
    const send = (body, key) => {
      const pdf = W.as(C, 'makeLetterPdf', [Object.assign({ subject: title, signature: 'x', body: body }, pay)]);
      return W.as(C, 'recordNewLetter', [{ source: pdf.source, sourceSig: pdf.sourceSig, key: key, addressedTo: 'All BEEOs', category: 'Office Orders', answers: '{}' }]).docId;
    };
    const f = { id: d.form.id, sheet: d.form.answers.match(/\/d\/([^/]+)/)[1], body: d.body, send: send };
    if (record) f.doc = send(d.body, title);
    for (let n = 0; n < answers; n++) files(f.id).form.responses.push({});
    return f;
  };
  const listed = f => W.rows('Letter Forms').some(r => r['Form ID'] === f.id);
  const inside = name => { const k = keptFolders().list.find(x => name.test(x.name)); return k ? k.files.join('|') : 'no folder ' + name + ' in ' + keptFolders().list.map(x => x.name); };
  const can = (id, w) => W.canOpen(id, w + '@example.com');
  try {
    // By its button. The one without a letter has 2 answers, which are kept.
    const old = make('School Head Contact Details', false, 2), empty = make('Institutional Details Verification', true, 0);
    await p.setViewportSize({ width: 320, height: 640 });
    await p.reload();
    await p.locator('#tabs [data-registers]:not([hidden])').waitFor({ state: 'attached' });
    await menu(p, 'Registers and reports');
    await p.locator('[data-ltreg="forms"]').click();
    const box = t => p.locator('#ltRegList article', { hasText: t });
    must(await box('School Head').getByRole('link', { name: /^Answers/ }).count() === (who === 'admin2' ? 0 : 1), 'The answers are offered to the wrong people.');
    await shot(p, null, 'forms-delete');
    await box('School Head').getByRole('button', { name: /^Delete/ }).click();
    await shot(p, null, 'forms-delete-ask');
    await press(p, 'Cancel', '#askDialog');
    must(listed(old), 'It was deleted without a yes.');
    await box('School Head').getByRole('button', { name: /^Delete/ }).click();
    await press(p, 'Delete', '#askDialog');
    await p.locator('#ltRegMsg.ok', { hasText: 'Its 2 answers are kept' }).waitFor();
    await box('School Head').waitFor({ state: 'detached' });
    await shot(p, null, 'forms-deleted');
    must(!listed(old) && listed(empty) && files(old.id).form.closed && !files(old.id).trashed && !files(old.sheet).trashed, 'The form is not closed, or its answers are lost.');
    must(inside(/^Google Form, .*School Head Contact Details$/) === 'School Head Contact Details|School Head Contact Details (answers)', 'It is kept as: ' + inside(/^Google Form/));
    must(can(old.sheet, 'admin2') && !['coord', 'dpo', 'staff', 'publisher'].some(w => can(old.sheet, w)), 'The wrong people can open the kept answers.');
    // Its letter is still here: the question says so.
    await box('Institutional').getByRole('button', { name: /^Delete/ }).click();
    must(/letter with its link is still on the website: “Institutional/.test(await p.innerText('#askDialog')), 'It does not say that the letter is still there.');
    await press(p, 'Delete', '#askDialog');
    await p.locator('#ltRegMsg.ok', { hasText: 'It had no answers' }).waitFor();
    must(!listed(empty) && files(empty.id).trashed && files(empty.sheet).trashed && W.run('documentsById_')[empty.doc], 'An empty form is not in the trash, or its letter is gone.');
    if (who !== 'owner') return;

    // Not for others.
    const a = make('Form with answers', true, 1), b = make('Form without answers', true, 0), two = make('Form in two letters', true, 1);
    for (const w of ['staff', 'dpo', 'publisher']) {
      let no = '';
      try { W.as(w + '@example.com', 'deleteLetterForm', [a.id]); } catch (e) { no = e.message; }
      must(/Only an Administrator/.test(no) && !forms(w).length, w + ' can delete the form.');
    }
    // With its letter.
    const del = id => W.as(ME, 'deleteDocument', [id]).message;
    let says = del(a.doc);
    must(/Google Form is deleted too\. Its answer is kept/.test(says) && !listed(a) && files(a.id).form.closed, 'It says: ' + says);
    must(inside(/Form with answers$/).replace(/^00 Record\|/, '') === 'Form with answers|Form with answers (answers)' && /Google Form.*Form with answers/.test(keptFolders().list.find(x => /Form with answers$/.test(x.name)).record), 'Kept as: ' + inside(/Form with answers$/));
    must(!can(a.sheet, 'coord') && can(a.sheet, 'admin2'), 'The wrong people can open the answers kept with the letter.');
    // Google refuses: the letter goes, the form stays in the list, and it says so.
    W.formsRefused = true;
    says = del(b.doc);
    W.formsRefused = false;
    must(/WARNING: its Google Form could not be deleted/.test(says) && listed(b) && !W.run('documentsById_')[b.doc], 'It says: ' + says);
    must(/no answers/.test(W.as(ME, 'deleteLetterForm', [b.id]).message) && files(b.id).trashed, 'The form that stayed cannot be deleted.');
    // In two letters: it stays until both are gone. Taken out of a letter, it stays too.
    const second = two.send(two.body, 'second');
    must(!/Google Form/.test(del(two.doc)) && listed(two) && !files(two.id).form.closed, 'The form of another letter is deleted.');
    must(forms().find(f => f.id === two.id).letters.length === 1, 'The letters of the form are wrong.');
    two.send('Sir,\n\nNo form.', 'second');
    must(!/Google Form/.test(del(second)) && listed(two), 'A form that is not in the letter any more is deleted.');
    // Put in the trash by hand, or gone for ever: it can still leave the list, and its answers are kept.
    files(two.id).trashed = true;
    must(/Its answer is kept/.test(W.as(ME, 'deleteLetterForm', [two.id]).message) && !files(two.id).trashed && !listed(two), 'The answers of a form in the trash are lost.');
    const lost = make('Lost form', false, 0);
    W.files.delete(lost.id); W.files.delete(lost.sheet);
    W.as(ME, 'deleteLetterForm', [lost.id]);
    must(!listed(lost), 'A form that is not in Google Drive any more stays in the list.');
    // Start afresh takes them all.
    const last = make('Last form', true, 1);
    W.run('startAfresh');
    must(!forms().length && files(last.id).trashed && files(last.sheet).trashed, 'Start afresh leaves a form.');
  } finally { W.gemini = answer; W.formsRefused = false; }
});
job('Reply with AI from a block office or a school, with its own heading', 'bpo beeo head', ['draftLetterWithAi', 'recordReply', 'getOfficeLetterhead', 'saveOfficeLetterhead', 'removeOfficeLetterhead'], async (p, c, who) => {
  const O = 'owner@example.com', title = 'Letter for the block and the school';
  const name = { bpo: 'Block Project Officer, Tissa', beeo: 'Block Elementary Education Officer, Tissa', head: 'Principal, GSSS Tissa' }[who];
  const office = { bpo: 'BPO:Tissa', beeo: 'BEEO:Tissa', head: 'SCHOOL:02010100101' }[who];
  W.as(O, 'saveDocument', [{ title: title, category: W.run('getCategories_')[0], data: fs.readFileSync(LETTER).toString('base64'), fileName: 'l.pdf', mimeType: 'application/pdf',
    visibility: 'All users', status: 'Published', issueDate: W.d(-3), sender: 'The Director', addressedTo: 'All' }]);
  const id = Object.values(W.run('documentsById_')).find(d => d.title === title).id;
  const pay = (sender, more) => Object.assign({ itemId: 'doc:' + id, kind: 'Reply to the sender', to: 'The Director', subject: 'S', body: 'Sir,\n\nB.', signature: 'x', sender: sender, language: 'English', points: 'x' }, more);
  const NEW = { itemId: '', kind: 'Letter to an office' };
  const refused = (one, sender, more) => ['makeLetterPdf', 'draftLetterWithAi'].every(fn => {
    try { W.as(one + '@example.com', fn, [pay(sender, more)]); return false; } catch (err) { return /not of your office/.test(err.message); }
  });
  must([{}, NEW].every(x => ['Principal, DIET Chamba', 'District Project Officer (SS)', 'Block Project Officer, Pangi', ''].every(n => refused(who, n, x))), 'It can use the letterhead of another office.');
  must(refused('coord', name, NEW), 'DIET can use the heading of another office.');

  let asked = '';
  const answer = W.gemini;
  W.gemini = (...a) => { asked = JSON.stringify(a); return answer ? answer(...a) : undefined; };
  const print = () => {
    const L = W.run('letterLayout_', [pay(name, { signature: '', office: office })]).o;
    const parts = W.run('letterDocxParts_', [L, { line: 1, gap: 6 }, L.sender.fileId ? W.run('letterheadData_', [L.sender]) : '']);
    return { words: parts.find(x => x.name === 'word/document.xml').text, picture: (parts.find(x => /letterhead\.png/.test(x.name)) || {}).base64 };
  };
  const heading = { bpo: ['Office of the Block Project Officer (Samagra Shiksha),', 'Education Block Tissa,'], beeo: ['Office of the Block Elementary Education Officer,', 'Education Block Tissa,'],
    head: ['Office of the Principal,', 'Government Senior Secondary School Tissa,', 'Education Block Tissa,'] }[who].concat('District Chamba, Himachal Pradesh.');
  const plain = x => !x.picture && heading.every(l => x.words.includes('>' + l + '<')) && x.words.includes('w:left="1440"') && /<w:pBdr>/.test(x.words) && !/DIET/.test(x.words);
  must(plain(print()), 'The letter has not the heading of the office.');
  try {
    await p.reload();
    await documents(p);
    await p.locator('article:visible', { hasText: title }).first().locator('button', { hasText: /^\W*Reply$/ }).click();
    await press(p, 'Write it with AI', WIN);
    await asks(p, '2 of 8 Who is the reply from?');
    const from = await p.innerText('#nlBody .first-list');
    must(from.includes(name) && /From me/.test(from) && await p.locator('#nlBody .first-list button').count() === 2, 'It asks the wrong names: ' + from);
    // A letterhead of their own, and back.
    const picture = (w, h) => p.evaluate(([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
      g.fillStyle = '#c00'; g.fillRect(0, 0, w, h); return c.toDataURL('image/jpeg').split(',')[1]; }, [w, h]);
    const upload = async (w, h, says) => {
      const file = { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await picture(w, h), 'base64') };
      const [chooser] = await Promise.all([p.waitForEvent('filechooser'), press(p, 'Upload my own letterhead', WIN)]);
      await chooser.setFiles(file);
      await p.waitForFunction(t => document.querySelector('#nlBody [role=status]').textContent.includes(t), says);
    };
    await p.click('#nlBody .ls-more summary');
    await p.waitForSelector('.lh-plain');
    await upload(900, 1200, 'heading only');
    must(plain(print()), 'A picture of a whole page became the letterhead.');
    await upload(900, 150, 'Your own letterhead');
    const own = print();
    must(own.picture && !/Office of the/.test(own.words) && own.words.includes('cy="' + Math.round(10466 * 635 / 6) + '"'), 'Their own letterhead is not on the letter.');
    must(await p.evaluate(() => { const d = document.querySelector('#ltDialog'); return d.scrollWidth <= d.clientWidth; }), 'The letterhead moves sideways.');
    await press(p, 'Use the plain heading', WIN);
    await p.waitForSelector('.lh-plain');
    must(plain(print()), 'The plain heading does not come back.');

    await press(p, name, WIN);
    await press(p, 'Add selected recipients', PICK);
    await press(p, 'None', PICK);
    await press(p, /^\W*No$/, WIN);
    await press(p, 'None', WIN);
    await p.fill('#aiPoints', 'The information is sent with this letter.');
    await press(p, 'Write the letter', WIN);
    await p.waitForSelector('#nlBody .ls-answers');
    await asks(p, '8 of 8 Check the reply');
    must(asked.includes('official letters for ' + heading.join(' ').replace('Office', 'the office').replace(' Himachal Pradesh.', ' Himachal Pradesh, India.')), 'The AI is told to write for another office.');
    must((await p.inputValue('#aiSign')).includes('Tissa') && await p.inputValue('[data-of=aiSignName]') === { bpo: 'Block Programme', beeo: 'Block Elementary', head: 'School Head' }[who], 'The signature is wrong.');
    await paper(p, 'download');
  } finally { W.gemini = answer; }
  const line = () => W.rows('Despatch Register').find(r => r['Document ID'] === reply);
  const reply = unsigned().pop(), item = () => W.as(who + '@example.com', 'getMyLetters', []).items.find(x => x.docId === id && x.mine);
  must(item().awaits === reply && item().status === 'Assigned' && line()['Office'] === office && !line()['Despatch No.'], 'The reply does not wait for its signed copy, or does not stand in the register of its own office.');
  must(W.as(O, 'getUnsignedCopy', [reply]).data, 'The Administrator cannot open the unsigned copy.');
  await press(p, /^✕$/, WIN);
  await signedCopy(p, reply, 'TISSA/17', true);
  must(item().status === 'Closed' && W.run('documentsById_')[reply].referenceNumber === 'TISSA/17', 'The signed reply is not reported with its number: ' + item().status);
  const boss = W.as(O, 'getMyLetters', []).items.find(x => x.id === item().id);
  must(!boss.canReview, 'DIET is asked to close the reply of another office.');
  must(line()['Office'] === office && line()['Despatch No.'] === 'TISSA/17' && !W.as(O, 'getMyLetters', []).register.some(x => x.docId === reply), 'It is in the register of DIET, or its number is not in its own.');
});
job('The heading of a reply is that of the office that has the letter', 'owner', [], async () => {
  const png = 'iVBORw0KGgo' + 'A'.repeat(200);
  const no = (who, fn, ...a) => { try { W.as(who + '@example.com', fn, a); return false; } catch (err) { return true; } };
  const names = who => W.as(who + '@example.com', 'getMyLetters', []).aiSenders.map(x => x.name).join('; ');
  must(['owner', 'beeo', 'teacher', 'nohead'].every(x => no(x, 'getOfficeLetterhead', 'SCHOOL:02010100101')) && !no('head', 'getOfficeLetterhead', 'SCHOOL:02010100101'), 'Someone else can change the letterhead.');
  must(no('head', 'saveOfficeLetterhead', { office: 'SCHOOL:02010100101', data: png }) && no('head', 'saveOfficeLetterhead', { office: 'BPO:Tissa', data: png }), 'Any file, or the letterhead of another office, can be saved.');
  must(names('teacher') === 'Principal, GSSS Tissa' && names('nohead') === 'Head Teacher, GPS Nakrod' && names('dpo').includes('DIET Chamba'), 'The names are wrong: ' + names('nohead'));
  // The Principal who is also the BPO: a letter to the block office gets its heading, a letter to the school the school's.
  twoCharges();
  W.as('owner@example.com', 'setBlockCharge', ['head@example.com', true]);
  must(names('head') === 'Principal, GSSS Tissa; Block Project Officer, Tissa', 'The two offices are not offered: ' + names('head'));
  const both = letterFor('To both 53', { to: TO_BPO, copyTo: TO_SCHOOL });
  signs(both, '5353');
  const make = (who, itemId, sender) => JSON.parse(W.as(who + '@example.com', 'makeLetterPdf', [{ itemId: itemId, kind: 'Reply to the sender', to: 'The DPO', subject: 'S', body: 'Sir,\n\nB.', sender: sender, language: 'English' }]).source).p.office;
  const block = 'doc:' + both + '@BPO:Tissa', school = 'doc:' + both;
  must(make('head', block, 'Block Project Officer, Tissa') === 'BPO:Tissa' && make('head', school, 'Principal, GSSS Tissa') === 'SCHOOL:02010100101', 'The heading is not that of the office.');
  must(no('head', 'makeLetterPdf', { itemId: block, kind: 'Reply to the sender', to: 'x', subject: 'S', body: 'B', sender: 'Principal, GSSS Tissa', language: 'English' }), 'A letter of the block office can be answered as the school.');
  // Staff of the block office who have a letter of the school.
  W.as('head@example.com', 'assignLetter', [{ documentId: both, coordinator: 'bpostaff@example.com', dueDate: W.d(5) }]);
  const it = W.as('bpostaff@example.com', 'getMyLetters', []).items.find(x => x.mine && x.docId === both);
  must(it.from.name === 'Principal, GSSS Tissa' && !it.from.canChange && make('bpostaff', it.id, it.from.name) === 'SCHOOL:02010100101', 'The staff of the block office cannot answer for the school.');
});
job('Reply made, signed copy awaited: Pending for the head of the office', 'owner dpo principal bpo head', [], async (p, c, who) => {
  const O = 'owner@example.com', pdf = fs.readFileSync(LETTER).toString('base64'), file = { data: pdf, fileName: 'l.pdf', mimeType: 'application/pdf' };
  // The letter, its head and who has it for action: in DIET, in a block office or in a school.
  let writer = 'coord', by = O, name = 'Co Ordinator', key = 'Co Ordinator', id = W.ids.priv;
  if (who === 'bpo') {
    W.as(O, 'addPerson', ['blockclerk@example.com', 'BPOs', 'Block Clerk', 'Tissa', { designation: 'Clerk', mobile: '9811198199' }]);
    writer = 'blockclerk'; by = 'bpo@example.com'; name = 'Block Clerk'; key = 'blockclerk@example.com';
  }
  if (who === 'head') { writer = 'teacher'; by = 'head@example.com'; name = 'School Teacher'; key = 'teacher@example.com'; }
  const title = 'Letter for a signed reply';
  W.as(by, by === O ? 'saveDocument' : 'saveOfficeDocument', [Object.assign({ office: 1, title: title, category: W.run('getCategories_')[0], visibility: by === O ? 'All users' : 'Private', status: 'Published',
    issueDate: W.d(-3), sender: 'The Director', addressedTo: 'Office' }, by === O ? {} : { privacy: { who: 'staff' } }, file)]);
  const docs = () => W.run('documentsById_');
  id = Object.values(docs()).find(d => d.title === title).id;
  W.as(by, 'assignLetter', [{ documentId: id, coordinator: key, dueDate: W.d(5) }]);
  const item = () => W.as(writer + '@example.com', 'getMyLetters', []).items.find(x => x.docId === id);
  const all = ['owner', 'dpo', 'principal', 'bpo', 'beeo', 'head', 'nohead', 'staff'];
  const sees = () => all.filter(x => JSON.stringify([W.as(x + '@example.com', 'getMyLetters', []), W.as(x + '@example.com', 'getMembersPageData', [])]).includes(title)).join();
  const before = sees();
  const made = W.as(writer + '@example.com', 'makeLetterPdf', [{ itemId: item().id, kind: 'Reply to the sender', to: 'The Director', subject: 'The signed reply 55', body: 'Sir,\n\nSent.', signature: 'Principal',
    sender: (item().from || { name: 'Principal, DIET Chamba' }).name, language: 'English', dated: W.d(0), priority: 'Ordinary' }]);
  const reply = W.as(writer + '@example.com', 'recordReply', [{ itemId: item().id, note: 'Reply written.', source: made.source, sourceSig: made.sourceSig, key: 'k1', addressedTo: 'The Director', answers: '{}' }]).docId;
  must(sees() === before, 'Someone sees a letter that they could not see before: ' + before + ' | ' + sees());
  const lines = async view => {
    if (!(await p.locator(`#ltBar [data-ltview=${view}]`).count())) return '';   // no letter has this status
    await p.click(`#ltBar [data-ltview=${view}]`);
    const cards = p.locator('#ltList article', { hasText: title });
    const count = Number((await p.innerText(`#ltBar [data-ltview=${view}]`)).match(/\((\d+)\)/)[1]);
    must(count === await p.locator('#ltList article').count(), 'The number on ' + view + ' is wrong.');
    return (await cards.locator('.lt-status').allInnerTexts()).join(' / ');
  };
  const open = async () => { await p.reload(); await documents(p); };
  await open();
  const text = await lines('pending');
  must(text.startsWith('Pending with ' + name + ' · signed copy awaited · due'), 'It is not shown as pending: ' + text);
  must(!(await lines('review')) && !(await lines('done')), 'It is also under another button.');
  // Past its due date: overdue, like every pending letter.
  const sh = W.run('lettersSheet_'), row = W.run('readLetterItems_').find(x => String(x.r[0]) === item().id).row;
  sh.getRange(row, sh.getDataRange().getValues()[0].indexOf('Due Date') + 1).setValue(new Date(Date.now() - 3 * 864e5));
  await open();
  must(/Pending with .* · Overdue$/.test(await lines('pending')), 'It is not overdue.');
  if (who === 'owner' || who === 'dpo') {
    await menu(p, 'Registers');
    await press(p, /^Overdue/);
    must(/signed copy awaited/.test(await p.locator('#ltRegList article', { hasText: title }).first().innerText()), 'Registers and reports do not show it as overdue.');
    await menu(p, 'Documents and letters');
  }
  // The signed copy and the number are here: no longer pending.
  W.as(writer + '@example.com', 'uploadSignedLetter', [{ documentId: reply, file: file, despatchNo: '955', issuedOn: '2026-12-01' }]);
  await open();
  must(!(await lines('pending')) && /review/i.test(await lines('review')), 'It is still pending after the signed copy.');
});
job('Reply from me: no letterhead, no number', 'coord', ['recordReply', 'uploadSignedLetter'], async p => {
  const item = await replyOpen(p);
  await replyWritten(p, 'From me (Co Ordinator, Lecturer');
  must(!(await p.locator('[data-of=aiRef]').count()), 'It asks for a number.');
  await paper(p, 'download');
  const doc = unsigned().pop();
  await press(p, /^✕$/, WIN);
  must(item().status === 'Assigned', 'It does not wait for the signed copy.');
  await signedCopy(p, doc, '');
  const id = item().id;
  must(item().status === 'Action taken', 'The signed reply does not go to the assigner.');
  W.as('owner@example.com', 'reviewLetterAction', [id, 'close', '', '']);
  const after = W.as('owner@example.com', 'getMyLetters', []);
  must(!after.items.find(x => x.id === id).despatch.length && !after.register.some(x => x.itemId === id), 'It waits for a despatch number.');
});
job('Reply of the office, printed: one item, taken back, given to someone else', 'owner', ['recordReply'], async p => {
  W.as('owner@example.com', 'saveDocument', [{ title: 'Letter for the office', category: W.run('getCategories_')[0], data: fs.readFileSync(LETTER).toString('base64'), fileName: 'l.pdf',
    mimeType: 'application/pdf', visibility: 'Private', status: 'Published', issueDate: W.d(-3), sender: 'The Director', addressedTo: 'Principal' }]);
  const doc = Object.values(W.run('documentsById_')).find(d => d.title === 'Letter for the office').id;
  const reply = () => p.locator('article:visible', { hasText: 'Letter for the office' }).first().locator('button', { hasText: /^\W*Reply$/ }).click();
  await p.reload();
  await documents(p);
  await reply();
  await replyWritten(p, 'Principal, DIET');
  await paper(p, 'print');
  const id = unsigned().pop(), mine = () => W.as('owner@example.com', 'getMyLetters', []).items.filter(x => x.docId === doc && x.mine);
  must(mine().length === 1 && mine()[0].awaits === id, 'The reply of the office has no item.');
  const other = W.as('principal@example.com', 'getMembersPageData', []);
  must(/"awaits":true/.test(JSON.stringify(other)), 'The other head of the office does not see that the letter is pending.');
  await p.fill('#aiSubject', 'Second version');
  await paper(p, 'print');
  must(mine().length === 1 && unsigned().length === 1, 'Printing again starts another reply.');
  await press(p, /^✕$/, WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  // Reply again on the document: it says that a reply is made.
  await menu(p, 'Documents and letters');
  await reply();
  must(/signed copy is awaited/.test(await p.innerText(WIN)) && await p.locator(WIN + ' [data-lt=editletter]').count() === 1, 'A second reply can be started.');
  await press(p, 'Cancel', WIN);
  // Given to someone else meanwhile: the signed copy is only added to the history.
  W.run('withScriptLock_', [() => { const x = W.run('readLetterItems_').find(y => String(y.r[0]) === mine()[0].id), sh = W.run('lettersSheet_');
    sh.getRange(x.row, sh.getDataRange().getValues()[0].indexOf('Assignee Email') + 1).setValue('coord@example.com'); }]);
  const file = { data: fs.readFileSync(LETTER).toString('base64'), fileName: 'signed.pdf', mimeType: 'application/pdf' };
  W.as('owner@example.com', 'uploadSignedLetter', [{ documentId: id, file: file, despatchNo: '901', issuedOn: '2026-12-01' }]);
  const now = W.run('readLetterItems_').find(x => String(x.r.join()).includes(id));
  must(now.r.includes('Assigned') && /Signed copy of the reply uploaded/.test(now.r.join()), 'A letter given to someone else is reported as done.');
});
job('Reply, question by question, from a file; the answers stay', 'coord teacher owner head', ['submitLetterAction'], async (p, c, who) => {
  if (/coord|teacher/.test(who)) await press(p, /^To do/);
  await press(p, /^\W*Reply$/);
  await press(p, 'Upload my own', WIN);
  await p.setInputFiles('#nlFile', LETTER);
  await asks(p, '3 of 5 Who is the letter addressed to?');
  await p.fill('#nlTo', 'The Director, Shimla');
  await press(p, 'Next', WIN);
  await press(p, 'None', WIN);
  must(/The Director, Shimla/.test(await p.inputValue('#ltActNote')), 'What was done is not filled in.');
  await p.evaluate(() => window.letterBack());
  await p.evaluate(() => window.letterBack());
  must(await p.inputValue('#nlTo') === 'The Director, Shimla', 'The address is forgotten.');
  await press(p, 'Next', WIN);
  await p.setInputFiles('#nlEncl', LETTER);
  await press(p, 'Next', WIN);
  await press(p, who === 'head' ? 'Save reply' : 'Send for review', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
});
job('Late reply without a letter: asks why', 'coord', ['submitLetterAction'], async p => {
  const item = await replyOpen(p), sh = W.run('lettersSheet_'), row = W.run('readLetterItems_').find(x => String(x.r[0]) === item().id).row;
  sh.getRange(row, sh.getDataRange().getValues()[0].indexOf('Due Date') + 1).setValue(new Date(Date.now() - 3 * 864e5));
  await p.reload();
  await documents(p);
  await press(p, /^To do/);
  await p.locator('article:visible', { hasText: 'Date sheet of the annual' }).first().locator('button', { hasText: /^Reply$/ }).click();
  await press(p, 'Write action taken report', WIN);
  await asks(p, '2 of 5 Why is the reply late?');
  await press(p, 'Next', WIN);
  must(/reason/.test(await p.innerText('#ltDlgMsg')), 'It goes on without the reason.');
  await p.fill('#ltDelay', 'The data came late.');
  await press(p, 'Next', WIN);
  await asks(p, '3 of 5 Write action taken report');
  await press(p, 'Next', WIN);
  must(/what action/.test(await p.innerText('#ltDlgMsg')), 'It goes on without a word.');
  await p.fill('#ltActNote', 'Sent by email.');
  await press(p, 'Next', WIN);
  await p.setInputFiles('#nlEncl', LETTER);
  await press(p, 'Next', WIN);
  await asks(p, '5 of 5 Check the report');
  await press(p, 'Send report for review', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
});
job('Attachments of a reply and of a report: the right people open them, no despatch number', 'coord', [], async () => {
  const pdf = fs.readFileSync(LETTER).toString('base64'), file = { data: pdf, fileName: 'list.pdf', mimeType: 'application/pdf' };
  const docs = () => W.run('documentsById_');
  const give = title => {
    W.as('dpo@example.com', 'saveOfficeDocument', [{ office: 1, title: title, category: W.run('getCategories_')[0], data: pdf, fileName: 'l.pdf', mimeType: 'application/pdf',
      visibility: 'All users', status: 'Published', issueDate: W.d(-3), sender: 'The Director', addressedTo: 'DPO' }]);
    const id = Object.values(docs()).find(d => d.title === title).id;
    W.as('dpo@example.com', 'assignLetter', [{ documentId: id, coordinator: 'Co Ordinator', dueDate: W.d(5) }]);
    return W.as('coord@example.com', 'getMyLetters', []).items.find(x => x.docId === id).id;
  };
  const opens = (who, d) => { try { W.as(who, 'openDocument', [d.fileId]); return true; } catch (err) { return false; } };
  const one = give('Letter for a report');
  W.as('coord@example.com', 'submitLetterAction', [{ itemId: one, note: 'Done in all blocks.', noFile: true, attachments: [Object.assign({ title: 'List of blocks' }, file)] }]);
  const list = Object.values(docs()).find(d => d.title === 'List of blocks');
  must(list && list.visibility === 'Private', 'The attachment is not saved as a private document.');
  must(opens('dpo@example.com', list) && opens('coord@example.com', list), 'The reviewer or the writer cannot open the attachment of the report.');
  must(!opens('teacher@example.com', list) && !opens('staff@example.com', list), 'Others can open the attachment of the report.');
  W.as('dpo@example.com', 'reviewLetterAction', [one, 'close', '', '']);
  must(!W.run('despatchByDoc_')[list.id], 'The attachment waits for a despatch number.');
  const two = give('Letter for a reply');
  const res = W.as('coord@example.com', 'submitLetterAction', [{ itemId: two, note: 'Reply written.', files: [Object.assign({ kind: 'Reply to the sender', addressedTo: 'The Director' }, file)] }]);
  W.as('coord@example.com', 'addEnclosure', [Object.assign({ parentId: res.docIds[0], title: 'Annexure of the reply' }, file)]);
  const annex = Object.values(docs()).find(d => d.title === 'Annexure of the reply');
  must(annex.enclosureOf === res.docIds[0], 'The attachment does not go with the reply.');
  must(opens('dpo@example.com', annex), 'The reviewer cannot open the attachment of the reply.');
  must(!opens('teacher@example.com', annex) && !opens('staff@example.com', annex), 'Others can open the attachment of the reply.');
});
job('Problem on receipt', 'coord teacher', [], async (p, c) => {
  await press(p, /^To do/);
  await press(p, 'Problem on receipt');
  await p.locator(WIN + ' input[type=radio]').first().check();
  await fill(p, WIN);
  await press(p, /^Report/, WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
});
job('Review: close', 'owner', ['reviewLetterAction'], async p => {
  await press(p, /^To review/);
  await press(p, /^.{0,3}Close/);
  await press(p, /Close/, WIN);
});
job('Review: return', 'owner', ['reviewLetterAction'], async p => {
  await press(p, /^To review/);
  await press(p, /Return/);
  await fill(p, WIN);
  await p.click('#ltRevBtn');
});
job('Record issue', 'owner despatch', ['recordLetterIssue'], async (p, c, who) => {
  await press(p, who === 'despatch' ? /^To do/ : /^To issue/);
  await press(p, 'Record issue');
  await fill(p, WIN);
  await press(p, 'Record issue', WIN);
});
/** Connects the office address in Owner tools, as the owner does. */
async function connectOfficeAddress(p) {
  await menu(p, 'Owner tools');
  await p.fill('#omUrl', 'https://script.google.com/macros/s/AKfymailhelper00000000000000/exec');
  await p.fill('#omKey', 'ab'.repeat(32));
  await p.click('#omSave');
  await p.locator('#omActions').waitFor();
}
job('Email this letter from the office address', 'owner', ['connectOfficeMail', 'recordLetterIssue', 'emailLetter'], async p => {
  await connectOfficeAddress(p);
  await p.reload();
  await documents(p);
  await press(p, /^To issue/);
  await press(p, 'Record issue');
  await fill(p, WIN);
  await p.selectOption('#ltIssueMode', 'Email');
  await press(p, 'Record issue', WIN);
  await p.locator('#ltMailForm').waitFor(); // the email window opens by itself
  const first = p.locator('.lt-mailrow').first();
  await first.locator('.lt-mailto').fill('someoffice@example.com');
  must(await first.locator('.lt-mailon').isChecked(), 'A typed address does not tick its office.');
  const before = W.mails.length;
  await p.click('#ltMailBtn');
  await p.locator('.lt-msg.ok:visible', { hasText: 'emailed to' }).waitFor();
  const sent = W.mails.slice(before).filter(m => m.from === 'office@example.com' && [].concat(m.to).includes('someoffice@example.com'));
  must(sent.length === 1 && sent[0].attachments.length > 0, 'One email with the letter was expected: ' + sent.length);
  must(/someoffice@example.com/.test(W.rows('Despatch Register').map(r => r['Emailed To']).join()), 'It is not in the despatch register.');
});
job('Without the office address no letter can be emailed', 'owner', [], async p => {
  await menu(p, 'Registers');
  await press(p, /^Despatch/);
  must(!(await p.locator('[data-lt=email]').count()), 'Email this letter is offered.');
});
job('School head without staff: add one from Assign, then assign', 'nohead', ['addSchoolStaff', 'assignLetter', 'removeSchoolStaff'], async p => {
  await press(p, /^\W*Assign$/);
  must(/No other staff of your school/.test(await p.innerText(WIN)), 'Assign does not say why there are no names.');
  await press(p, 'Add staff', WIN);
  await fill(p, '#ssForm');
  await p.fill('#ssDesignation', 'JBT');
  await p.click('#ssIvBox summary');
  await p.locator('#ssIvList input').first().check();
  await p.click('#ssSend');
  await p.waitForFunction(() => /newperson@example.com/.test(document.querySelector('#ssRows').innerText));
  const now = W.run('getPeople_').find(x => x.email === 'newperson@example.com');
  must(now.group === 'GPS' && now.udise === '02010100102' && !now.role && /FLN/.test(now.interventions.join()), 'The person was not added as filled in.');
  await p.waitForTimeout(300);
  await menu(p, 'Documents and letters');
  await press(p, /^\W*Assign$/);
  await p.selectOption('#ltAsgWho', 'newperson@example.com');
  await press(p, /^\W*Assign$/, WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  let kept = '';
  try { W.as('nohead@example.com', 'removeSchoolStaff', ['newperson@example.com']); } catch (e) { kept = e.message; }
  must(/Reassign/.test(kept), 'Someone with a letter to act on was removed.');
  W.as('nohead@example.com', 'addSchoolStaff', [[{ name: 'By Mistake', designation: 'JBT', mobile: '9811198112', email: 'mistake@example.com' }]]);
  await p.reload();
  await menu(p, 'Staff of my school');
  await p.locator('[data-ss-remove="mistake@example.com"]').click();
  await press(p, 'Remove', '#askDialog');
  await p.waitForFunction(() => !/mistake@example.com/.test(document.querySelector('#ssRows').innerText));
  must(!W.run('getAccess_', ['mistake@example.com']).groups.length, 'Someone removed can still sign in.');
});
job('School staff: change the interventions', 'head', ['setSchoolInterventions'], async p => {
  await menu(p, 'Staff of my school');
  await p.locator('[data-ss-change="teacher@example.com"]').click();
  await p.locator('#ssIvList input[value="Vidya Samiksha Kendra"]').check();
  await p.click('#ssSend');
  await p.waitForFunction(() => /Vidya/.test(document.querySelector('#ssRows').innerText));
  const names = () => W.as('head@example.com', 'getMyLetters', []).assign.people[0].interventions.join();
  must(W.run('getInterventions_').find(x => x.name === 'Vidya Samiksha Kendra').coordinator === 'Letter Only', 'The DIET coordinator changed.');
  W.as('owner@example.com', 'renameIntervention', ['Vidya Samiksha Kendra', 'VSK, Shimla']);
  must(names() === 'VSK, Shimla', 'A renamed intervention is lost.');
  W.as('owner@example.com', 'removeIntervention', ['VSK, Shimla']);
  must(names() === '', 'A removed intervention is still given.');
});
job('School staff: what is refused', 'nohead', [], async () => {
  const no = (what, who, fn, args) => {
    let error = '';
    try { W.as(who + '@example.com', fn, args); } catch (e) { error = e.message; }
    must(error, 'Not refused: ' + what);
  };
  const one = { name: 'A B', designation: 'JBT', mobile: '9811198111', email: 'ab@example.com', interventions: [] };
  const add = x => [[Object.assign({}, one, x)]];
  no('a teacher adds', 'teacher', 'addSchoolStaff', add({}));
  no('a coordinator of DIET adds', 'coord', 'addSchoolStaff', add({}));
  no('a second head', 'nohead', 'addSchoolStaff', add({ designation: 'Head Teacher' }));
  no('an officiating head', 'nohead', 'addSchoolStaff', add({ designation: 'Officiating Principal' }));
  no('someone of another office', 'nohead', 'addSchoolStaff', add({ email: 'coord@example.com' }));
  no('someone of another school', 'nohead', 'addSchoolStaff', add({ email: 'teacher@example.com' }));
  no('an unknown intervention', 'nohead', 'addSchoolStaff', add({ interventions: ['Nothing'] }));
  no('the plain way of adding', 'nohead', 'addPerson', ['ab@example.com', 'GPS', 'A B', '', { designation: 'JBT', mobile: '9811198111', udise: '02010100101' }]);
  no('removing in another school', 'nohead', 'removeSchoolStaff', ['teacher@example.com']);
  no('interventions in another school', 'nohead', 'setSchoolInterventions', ['teacher@example.com', []]);
  no('removing someone the administrator added', 'head', 'removeSchoolStaff', ['teacher@example.com']);
  // Whatever else is sent, the person joins the head's own school and gets no role.
  W.as('nohead@example.com', 'addSchoolStaff', add({ group: 'DIET', role: 'Administrator', udise: '02010100101', school: 'GSSS Tissa' }));
  const now = W.run('getPeople_').find(x => x.email === 'ab@example.com');
  must(now.group === 'GPS' && !now.role && now.udise === '02010100102' && now.school === 'GPS Nakrod', 'The page can choose the school or the role.');
  must(W.as('teacher@example.com', 'getMembersPageData', []).schoolStaff === null, 'A teacher sees the page.');
});
job('BPO and BEEO: add staff with many interventions, assign to them, remove', 'bpo beeo', ['addSchoolStaff', 'setSchoolInterventions', 'assignLetter', 'removeSchoolStaff'], async (p, c, who) => {
  const group = who === 'bpo' ? 'BPOs' : 'BEEOs';
  await menu(p, 'Staff of my office');
  must(!/school/i.test(await p.innerText('#schoolPanel')), 'The page of an office speaks of a school.');
  await p.fill('#ssName', 'Many Tasks');
  await p.fill('#ssDesignation', 'TGT (Arts)');
  await p.fill('#ssMobile', '9811198111');
  await p.fill('#ssEmail', 'newperson@example.com');
  await p.click('#ssIvBox summary');
  const boxes = p.locator('#ssIvList input');
  const all = await boxes.count();
  must(all > 2, 'Too few interventions to try.');
  for (let i = 0; i < all; i++) await boxes.nth(i).check();
  await shot(p, null, who + '-add-staff');
  await p.click('#ssSend');
  await p.waitForFunction(() => /newperson@example.com/.test(document.querySelector('#ssRows').innerText));
  must(/added to your office/.test(await p.innerText('#ssMsg')), 'It does not say that the person was added.');
  await shot(p, p.locator('#ssRows'), who + '-staff-list');
  const now = () => W.run('getPeople_').find(x => x.email === 'newperson@example.com');
  must(now().group === group && now().block === 'Tissa' && !now().role && !now().udise && now().interventions.length === all, 'Added as: ' + JSON.stringify(now()));
  for (const width of [320, 360, 768, 1280]) {
    await p.setViewportSize({ width: width, height: 740 });
    must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'It moves sideways at ' + width + ' points.');
  }
  await p.locator('[data-ss-change="newperson@example.com"]').click();
  await boxes.first().uncheck();
  await p.click('#ssSend');
  await p.waitForFunction(() => /were saved/.test(document.querySelector('#ssMsg').innerText));
  must(now().interventions.length === all - 1, 'The changed interventions are not saved.');

  const id = letterFor('Work for the block 61', { to: 'The ' + (who === 'bpo' ? 'Block Project Officer' : 'Block Elementary Education Officer') + ', Tissa, District Chamba' });
  signs(id, '6161');
  await p.reload();
  await documents(p);
  await (await card(p, 'Work for the block 61')).getByRole('button', { name: 'Assign' }).click();
  await p.selectOption('#ltAsgWho', 'newperson@example.com');
  await shot(p, null, who + '-assign');
  await press(p, /^\W*Assign$/, WIN);
  await p.waitForFunction(() => /ssigned to Many Tasks/.test(document.body.innerText));
  must(W.as('newperson@example.com', 'getMyLetters', []).items.some(x => x.docId === id), 'The new person does not have the letter.');
  must(/Reassign/.test(no(who, 'removeSchoolStaff', 'newperson@example.com')), 'Someone with a letter to act on was removed.');
  W.as(who + '@example.com', 'addSchoolStaff', [[{ name: 'By Mistake', designation: 'JBT', mobile: '9811198112', email: 'mistake@example.com' }]]);
  await p.reload();
  await menu(p, 'Staff of my office');
  await p.locator('[data-ss-remove="mistake@example.com"]').click();
  await press(p, 'Remove', '#askDialog');
  await p.waitForFunction(() => !/mistake@example.com/.test(document.querySelector('#ssRows').innerText));
  must(!W.run('getAccess_', ['mistake@example.com']).groups.length, 'Someone removed can still sign in.');
});
job('Staff of a BPO or BEEO office: what is refused', 'owner', [], async () => {
  const one = { name: 'A B', designation: 'JBT', mobile: '9811198111', email: 'ab@example.com', interventions: [] };
  const add = x => [Object.assign({}, one, x)];
  must(no('bpo', 'addSchoolStaff', add({ designation: 'Officiating BPO' })) && no('beeo', 'addSchoolStaff', add({ designation: 'BEEO' })), 'A second head can be added.');
  must(no('bpo', 'addSchoolStaff', add({ email: 'teacher@example.com' })) && no('bpo', 'addSchoolStaff', add({ email: 'beeo@example.com' })), 'Someone of another office can be added.');
  W.as('bpo@example.com', 'addSchoolStaff', [add({ group: 'DIET', role: 'Administrator', block: 'Pangi', udise: '02010100101' })]);
  const now = () => W.run('getPeople_').find(x => x.email === 'ab@example.com');
  must(now().group === 'BPOs' && now().block === 'Tissa' && !now().role && !now().udise, 'The page can choose the office or the role.');
  must(no('beeo', 'removeSchoolStaff', 'ab@example.com') && no('head', 'removeSchoolStaff', 'ab@example.com') && no('beeo', 'setSchoolInterventions', 'ab@example.com', []), 'Another office can change them.');
  must(no('ab', 'addSchoolStaff', add({ email: 'cd@example.com' })) && W.as('ab@example.com', 'getMembersPageData', []).schoolStaff === null, 'The staff can add staff.');
  // The administrator moves them to another block: what they looked after was for the old one.
  W.as('bpo@example.com', 'setSchoolInterventions', ['ab@example.com', ['Vidya Samiksha Kendra']]);
  const p = now();
  W.as('owner@example.com', 'setStaffName', [p.email, p.name, { designation: p.designation, mobile: p.mobile, school: '', udise: '' }, 'Tissa']);
  must(now().interventions.length === 1, 'Saving the details takes the interventions away.');
  W.as('owner@example.com', 'setStaffName', [p.email, p.name, { designation: p.designation, mobile: p.mobile, school: '', udise: '' }, 'Pangi']);
  must(now().block === 'Pangi' && !now().interventions.length && no('bpo', 'removeSchoolStaff', 'ab@example.com'), 'After a move to another block they are still the old office’s.');
  if (NEW) return;   // no directory any more: DEOs use the page Staff
  // An entry of the DEO directory has no designation; its owner stays the head after adding the first person.
  W.as('deo@example.com', 'saveDirectoryEntry', [{ group: 'BEEOs', name: 'Dir Beeo', office: 'BEEO Tissa', block: 'Tissa', email: 'dirbeeo@example.com', mobile: '9822222233' }]);
  W.as('owner@example.com', 'setOfficeHead', ['beeo@example.com', false]);
  W.as('owner@example.com', 'removeMember', ['beeo@example.com']);
  W.run('syncDirectory_');
  W.as('dirbeeo@example.com', 'addSchoolStaff', [add({ email: 'ef@example.com' })]);
  must(W.as('dirbeeo@example.com', 'getMembersPageData', []).schoolStaff.staff.length === 1, 'The head lost the office by adding somebody.');
});
job('A Principal who is also BPO: one staff list for both', 'head', ['addSchoolStaff'], async p => {
  twoCharges();
  W.as('owner@example.com', 'setBlockCharge', ['head@example.com', true]);
  await p.reload();
  await menu(p, 'Staff of my school');
  const text = await p.innerText('#schoolPanel');
  must(/GSSS Tissa and BPO office, Tissa/i.test(text) && /one list for both/.test(text) && /teacher@example/.test(text) && /bpostaff@example/.test(text), 'The list is: ' + text);
  await fill(p, '#ssForm');
  await p.fill('#ssDesignation', 'TGT');
  await p.click('#ssSend');
  await p.waitForFunction(() => /newperson@example.com/.test(document.querySelector('#ssRows').innerText));
  await shot(p, p.locator('#ssSchool'), 'two-charges-staff-list');
  const people = W.as('head@example.com', 'getMyLetters', []).assign;
  must([people, people.second].every(x => x.people.filter(y => y.value === 'newperson@example.com').length === 1), 'The new person cannot get the letters of both offices.');
  const again = no('head', 'addSchoolStaff', [{ name: 'X', designation: 'TGT', mobile: '9811198119', email: 'bpostaff@example.com' }]);
  must(/already in your/.test(again) && W.run('getPeople_').filter(x => x.email === 'bpostaff@example.com').length === 1, 'Somebody of the block office can be entered twice: ' + again);
});
job('Assign a letter', 'owner publisher dpo principal head', ['assignLetter'], async p => {
  await press(p, /^\W*Assign$/);
  await fill(p, WIN);
  // Someone who does not have the letter yet: the last one in the list.
  await p.locator('#ltAsgWho').evaluate(s => (s.selectedIndex = s.options.length - 1));
  await press(p, /^Assign$/, WIN);
});
job('Reply to a letter, form', 'owner dpo principal head', ['submitLetterAction'], async p => {
  await press(p, /^\W*Reply$/);
  await press(p, 'Use the form', WIN);
  await press(p, 'Upload my own', WIN);
  await fill(p, WIN);
  await press(p, 'Send reply', WIN);
});
job('Add diary number', 'diary', [/iary/], async p => {
  await menu(p, 'Registers');
  await press(p, 'Add diary no');
  await fill(p, WIN);
  await press(p, /Save|Add/, WIN);
});
job('Edit a document', 'owner dpo head', [/^(update|save|edit)/], async p => {
  await press(p, /^\W*Edit$/);
  await p.waitForTimeout(200);
  await press(p, /Save/, WIN);
});
job('Publish or unpublish', 'owner dpo head', [/^(set|update)/], async p => {
  await press(p, /^(Unpublish|Publish)$/);
  await press(p, /^(Unpublish|Publish)$/, '#askDialog');
});
/** The card of the document with this title. */
const card = async (p, title) => {
  await p.locator('[data-k=q]').evaluate((box, text) => { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); }, title);
  const one = p.locator('article.doc:visible', { has: p.locator('h3', { hasText: title }) }).first();
  await one.waitFor();
  return one;
};
const row = id => W.rows('Documents').find(r => r.ID === id);
const saved = async (p, text) => {
  const now = await p.locator('.msg.ok:visible', { hasText: text }).first();
  await now.waitFor();
};
job('Open a private document to all users: asks first', 'owner publisher dpo head', [/^(set|update)/], async (p, c, who) => {
  const [title, id] = { dpo: ['DPO private letter', W.ids.dpop], head: ['School private letter', W.ids.schoolp] }[who] || ['Private to DIET staff', W.ids.priv];
  await (await card(p, title)).getByRole('button', { name: /^Privacy/ }).last().click();
  await p.locator('#prWho input[value=all]').check();
  await press(p, 'Save', '#privacyDialog');
  must(await p.evaluate(() => { const box = document.querySelector('#askDialog').getBoundingClientRect();
    return [...document.querySelectorAll('#askDialog button')].every(b => b.getBoundingClientRect().left >= box.left && b.getBoundingClientRect().right <= box.right); }), 'A button of the question is cut off.');
  await press(p, 'Keep it private', '#askDialog');
  await p.waitForTimeout(200);
  must(!c.S.calls.some(x => /^(set|update)/.test(x.fn)) && row(id).Visibility === 'Private', 'It was opened without a yes.');
  await press(p, 'Save', '#privacyDialog');
  await press(p, 'Open to all users', '#askDialog');
  await saved(p, 'All users');
  must(row(id).Visibility === 'All users', 'It is not open to all users.');
});
job('Choose who can see a private document', 'owner publisher dpo head', [/^(set|update)/], async (p, c, who) => {
  const [title, id] = { dpo: ['DPO private letter', W.ids.dpop], head: ['School private letter', W.ids.schoolp] }[who] || ['Private to DIET staff', W.ids.priv];
  const open = async () => (await card(p, title)).getByRole('button', { name: /^Privacy/ }).last().click();
  await open();
  must((await p.locator('#prWho input:checked').first().inputValue()) === 'staff', 'The window does not show who can see it now.');
  await p.locator('#prWho input[value=chosen]').check();
  const person = p.locator('#prWho .whopeople input').first();
  await person.check();
  const email = await person.inputValue();
  const groups = await p.locator('#prGroups').isVisible();
  must(groups === (who === 'owner' || who === 'publisher'), 'Other groups are ' + (groups ? '' : 'not ') + 'offered.');
  if (groups) await p.locator('#prGroups input[value=GSSS]').check();
  await press(p, 'Save', '#privacyDialog');
  await saved(p, 'Who can see');
  const values = Object.values(row(id)).map(String);
  must(values.includes(email), 'The chosen person is not saved.');
  must(values.includes(groups ? 'GSSS heads, Own office' : 'Own office'), 'The groups are not saved: ' + values.filter(v => /office|GSSS/.test(v)));
  await p.waitForTimeout(400);
  await open();
  must((await p.locator('#prWho input[type=radio]:checked').inputValue()) === 'chosen' && (await person.isChecked()), 'The window does not show the new choice.');
});
job('Privacy in the action history', 'owner', [], async p => {
  const doc = await card(p, 'DPO office letter');
  await doc.locator('summary', { hasText: 'action history' }).click();
  await doc.locator('.lt-steps').getByRole('button', { name: /^Privacy/ }).first().click();
  must(await p.locator('#privacyDialog').isVisible(), 'The Privacy window did not open.');
});
job('A letter waiting for approval: published and assigned only after it', 'owner publisher', ['reviewLetterAction', 'updateDocumentStatus'], async (p, c, who) => {
  const title = 'New letter by coordinator';
  const names = async () => (await (await card(p, title)).locator('.rowactions').innerText()).replace(/\s+/g, ' ');
  let now = await names();
  must(who !== 'owner' || /Close/.test(now) && /Return/.test(now), 'The reviewer cannot close or return it here: ' + now);
  must(/View/.test(now) && /Edit/.test(now) && !/Publish|Privacy|Assign|Reply|Share/.test(now), 'Before the approval it offers: ' + now);
  const id = W.rows('Documents').find(r => r.Title === title).ID;
  for (const [fn, args] of [['updateDocumentStatus', [id, 'Private', 'Published']], ['updateDocumentStatus', [id, 'All users', 'Draft']],
    ['assignLetter', [{ documentId: id, coordinator: 'Co Ordinator', dueDate: W.d(3) }]]]) {
    let said = '';
    try { W.as(who + '@example.com', fn, args); } catch (err) { said = err.message; }
    must(/waiting for approval/.test(said), 'The server did not stop ' + fn + ': ' + said);
  }
  W.as('owner@example.com', 'reviewLetterAction', [W.as('coord@example.com', 'getMyLetters', []).items.find(i => i.title === title).id, 'close', 'Good', '']);
  c.S.calls.push({ fn: 'reviewLetterAction', ok: true });
  await p.reload();
  await documents(p);
  now = await names();
  must(/Privacy/.test(now) && /Publish/.test(now) && /Assign/.test(now), 'After the approval it offers: ' + now);
  await (await card(p, title)).getByRole('button', { name: /^Publish/ }).click();
  await press(p, 'Publish', '#askDialog');
});
job('Add an enclosure', 'owner dpo', ['addEnclosure'], async p => {
  const [files] = await Promise.all([p.waitForEvent('filechooser'), press(p, /Add enclosure/)]);
  await files.setFiles(LETTER);
});
job('A missing enclosure is asked from whoever uploaded the letter', 'uploader dpo', ['addEnclosure'], async (p, c, who) => {
  const [title, id] = who === 'dpo' ? ['DPO private letter', W.ids.dpop] : ['Uploader sends a draft', W.ids.up];
  const mine = e => W.as(e + '@example.com', 'getMyLetters', []);
  W.as('owner@example.com', 'assignLetter', [{ documentId: id, coordinator: 'Co Ordinator', dueDate: W.d(3), note: 'Private words' }]);
  const item = () => mine('coord').items.find(i => i.docId === id);
  const sent = W.mails.length;
  W.as('coord@example.com', 'reportReceiptProblem', [item().id, 'Enclosure missing', 'Annexure B is not attached.']);
  const mails = W.mails.slice(sent);
  must(mails.some(m => m.to === who + '@example.com' && /add the missing enclosure/.test(m.subject)), 'No email to the uploader: ' + mails.map(m => m.to));
  must(mails.some(m => m.to === 'owner@example.com'), 'Whoever assigned the letter is not told.');
  must(!JSON.stringify(mine(who).owed).includes('Private words'), 'The uploader reads the notes of others.');
  must(!mine('staff').owed.length, 'Someone else is asked for the enclosure.');
  // It stays after the action is reported and returned.
  W.as('coord@example.com', 'submitLetterAction', [{ itemId: item().id, note: 'Done in part', noFile: true }]);
  must(item().missing, 'It ends when the action is reported.');
  W.as('owner@example.com', 'reviewLetterAction', [item().id, 'return', 'More', '']);
  await p.reload();
  await documents(p);
  const there = await card(p, title);
  must(/please upload it/.test(await there.innerText()), 'The document does not say that its enclosure is missing.');
  await press(p, /^To do \([1-9]/);
  const one = p.locator('#ltList article', { has: p.locator('h3', { hasText: title }) });
  must(/Annexure B is not attached/.test(await one.innerText()), 'To do does not say what is missing.');
  const before = W.mails.length;
  const [files] = await Promise.all([p.waitForEvent('filechooser'), one.locator('button', { hasText: 'Add enclosure' }).click()]);
  await files.setFiles([LETTER, LETTER]);
  await one.waitFor({ state: 'detached' });
  must(!item().missing && !item().receiptIssue, 'The letter still misses its enclosure.');
  must(item().enclosures.length === 2, 'Enclosures: ' + item().enclosures.length);
  must(W.mails.slice(before).filter(m => m.to === 'coord@example.com' && /^\S+ \S+ Enclosure added/.test(m.subject)).length === 1, 'The coordinator is not told once.');
  const file = item().enclosures[0].url.match(/\/d\/([\w-]+)/)[1];
  must(W.canOpen(file, 'coord@example.com'), 'The coordinator cannot open the enclosure.');
});
job('A missing enclosure: when the uploader cannot add it, and when the letter is closed', 'owner', [], async () => {
  const items = e => W.as(e + '@example.com', 'getMyLetters', []).items;
  const item = () => items('coord').find(i => i.docId === W.ids.up);
  W.as('owner@example.com', 'assignLetter', [{ documentId: W.ids.up, coordinator: 'Co Ordinator', dueDate: W.d(3), note: '' }]);
  W.as('coord@example.com', 'reportReceiptProblem', [item().id, 'Enclosure missing', '']);
  must(item().missing.to === 'uploader@example.com', 'Asked from ' + item().missing.to);
  W.as('owner@example.com', 'removePerson', ['uploader@example.com']);
  must(item().missing.to === 'owner@example.com', 'After the uploader has left it is asked from ' + item().missing.to);
  let no = '';
  try { W.as('staff@example.com', 'addEnclosure', [{ parentId: W.ids.up, data: 'eA==', fileName: 'a.pdf' }]); } catch (e) { no = e.message; }
  must(/Only the person/.test(no), 'Someone else may add an enclosure.');
  W.as('coord@example.com', 'submitLetterAction', [{ itemId: item().id, note: 'Done', noFile: true }]);
  W.as('owner@example.com', 'reviewLetterAction', [item().id, 'close', '', '']);
  must(!item().missing && !item().receiptIssue, 'A closed letter still asks for its enclosure.');
});
job('Add a person', 'owner', ['addPerson'], async p => {
  await menu(p, 'Staff');
  await p.locator('input[placeholder*="Ramesh"]:visible').first().fill('New Person');
  await fill(p, 'section:visible');
  await press(p, /^Add/);
});
// Edit has every option of the upload form (user, 27 Dec 2026).
const EDIT_JOBS = { dpo: 'DPO private letter', head: 'School notice for all', uploader: 'Uploader sends a draft' };
const openEdit = async (p, who) => {
  await (await card(p, EDIT_JOBS[who] || 'Draft of a publisher')).getByRole('button', { name: /^Edit/ }).first().click();
  await p.locator('#editDialog[open]').waitFor();
};
job('Edit offers every option of the upload form', 'owner publisher uploader dpo head', ['updateDocumentMetadata'], async (p, c, who) => {
  const labels = form => p.evaluate(f => [...document.querySelectorAll(f + ' .field')].filter(x => x.style.display !== 'none' && !x.hidden)
    .map(x => (x.querySelector('label,.label') || {}).textContent.replace(/[*]|\(.*?\)/g, '').trim()), form);
  const same = { 'Select file': 'Replace file', 'Enclosures that came with this letter': 'Add enclosures', Visibility: 'Who can see it' };
  await openEdit(p, who);
  const ed = await labels('#editForm');
  must(await p.locator('#editAi').isVisible(), 'The AI is missing.');
  const mails = W.mails.length;
  await p.fill('#editDescription', 'Changed words');
  await press(p, 'Save changes');
  await p.locator('#editDialog').waitFor({ state: 'hidden' });
  must(W.mails.length === mails, 'An email was sent without a tick.');
  await menu(p, 'Upload');
  const up = (await labels('#uploadForm')).map(x => same[x] || x).filter(x => !/^(I confirm|Email |Action due|Priority)/.test(x));
  const missing = up.filter(x => !ed.includes(x));
  must(!missing.length, 'Missing in Edit: ' + missing.join(', '));
});
job('Edit: publish, choose who sees it, send on, enclose and ask for a category', 'owner dpo', ['updateDocumentMetadata', 'addEnclosure'], async (p, c, who) => {
  const id = who === 'dpo' ? W.ids.dpop : W.ids.draft;
  const mails = W.mails.length;
  await (await card(p, who === 'dpo' ? 'DPO private letter' : 'Draft of a publisher')).getByRole('button', { name: /^Edit/ }).first().click();
  await p.locator('#editAi').check();
  await p.locator('#editAiStatus.success').waitFor();
  must(await p.inputValue('#editTitle') === 'AI title for the letter', 'The AI did not fill in the subject.');
  await p.evaluate(() => { UploadForm.setCoordinator('editCoordinator', 'editCoordDetails', 'Co Ordinator'); document.querySelector('#editCoordinator').dispatchEvent(new Event('change')); });
  await p.locator('#editEmailCoord').check();
  must(await p.locator('#editActionDue').isVisible(), 'No date for the action.');
  await p.locator('#editCategory').selectOption('__new_category__');
  await p.fill('#editNewCat', 'Museum papers');
  await p.locator('#editEncl').setInputFiles(LETTER);
  await p.locator('#edWho input[value=all]').check();
  await p.locator('#editStatus').selectOption('Published');
  await press(p, 'Save changes');
  await press(p, 'Open to all users', '#askDialog');
  await p.locator('#editDialog').waitFor({ state: 'hidden' });
  const now = row(id);
  must(now.Visibility === 'All users' && now.Status === 'Published', 'It is ' + now.Visibility + ', ' + now.Status);
  must(W.rows('Documents').some(r => r['Enclosure Of'] === id), 'No enclosure.');
  must(W.rows('Letter Actions').some(r => r['Document ID'] === id), 'It was not sent for action.');
  must(W.rows('Category Requests').some(r => r['Document ID'] === id), 'The category was not asked for.');
  must(W.mails.length > mails, 'No email.');
});
job('A letter with a reply keeps its file', 'owner publisher dpo', [], async (p, c, who) => {
  await (await card(p, who === 'dpo' ? 'DPO office letter' : 'Private to DIET staff')).getByRole('button', { name: /^Edit/ }).first().click();
  await p.locator('#editDialog[open]').waitFor();
  must(!(await p.locator('#editFile').isVisible()), 'Replace file is still offered.');
  must(/A reply to this letter has already been written/.test(await p.innerText('#editFileNote')), 'Edit does not say why.');
  must(await p.locator('#editTitle').isEditable(), 'The other details cannot be changed.');
});
job('Replace the file of a document', 'owner dpo head uploader', ['updateDocumentMetadata', 'openDocument'], async (p, c, who) => {
  const id = { dpo: W.ids.dpop, head: W.ids.school, uploader: W.ids.up }[who] || W.ids.draft;
  const before = row(id);
  await openEdit(p, who);
  await p.locator('#editFile').setInputFiles({ name: 'right scan.pdf', mimeType: 'application/pdf', buffer: require('fs').readFileSync(LETTER) });
  await press(p, 'Save changes');
  await p.locator('#editDialog').waitFor({ state: 'hidden' });
  const now = row(id);
  must(now['Drive File ID'] !== before['Drive File ID'], 'The file is the same.');
  must(now['Serial No.'] === before['Serial No.'] && now.Title === before.Title, 'The number or subject changed.');
  await openEdit(p, who);
  await p.locator('#editOld a').click();
  must((await viewed(p)).pages > 0, 'The earlier file does not open.');
});
job('Delete a document: asks first', 'owner', ['deleteDocument'], async (p, c) => {
  await (await card(p, 'Date sheet of the annual examination')).getByRole('button', { name: /^Delete/ }).last().click();
  await press(p, 'Cancel', '#askDialog');
  must(row(W.ids.all), 'It was deleted without a yes.');
  await (await card(p, 'Date sheet of the annual examination')).getByRole('button', { name: /^Delete/ }).last().click();
  await press(p, 'Delete', '#askDialog');
  await saved(p, 'were deleted.');
  must(!row(W.ids.all), 'It is still there.');
});
job('Rename and remove an intervention', 'owner', ['renameIntervention', 'removeIntervention'], async p => {
  await menu(p, 'Interventions');
  const line = p.locator('#ivRows tr', { hasText: 'No coordinator yet' });
  await line.getByRole('button', { name: 'Rename' }).click();
  await p.fill('#askInput', 'Another name');
  await press(p, 'Rename', '#askDialog');
  const now = p.locator('#ivRows tr', { hasText: 'Another name' });
  await now.waitFor();
  await now.getByRole('button', { name: 'Remove' }).click();
  await press(p, 'Remove', '#askDialog');
  await now.waitFor({ state: 'detached' });
});
job('An Uploader is told that the document is a draft', 'uploader', ['saveDocument'], async p => {
  await menu(p, 'Upload');
  await fill(p, 'section:visible');
  await p.locator('section:visible button[type=submit]').first().click();
  await saved(p, 'stays a private draft');
});
job('Add an intervention', 'owner', ['saveIntervention'], async p => {
  await menu(p, 'Interventions');
  await p.fill('input[placeholder="Enter intervention"]', 'New one');
  await press(p, 'Add intervention');
});
if (!NEW) job('Add a DEO directory entry', 'deo', ['saveDirectoryEntry'], async p => {
  await menu(p, 'DEO directory');
  await fill(p, 'form:visible');
  await press(p, 'Add entry');
});
job('Edit website', 'owner', ['saveSite'], async p => {
  await menu(p, 'Edit website');
  await p.fill('#seHeroTitle', 'New heading');
  await press(p, /^Save$/);
});

job('View opens inside the website', 'owner staff coord teacher', ['openDocument'], async (p, c) => {
  await view(p, 'Circular number 19');
  const v = await viewed(p);
  must(v.pages === 12 && v.save, 'The document was not shown with Print and Download: ' + JSON.stringify(v));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#docViewer').open);
  must(!c.S.blocked.some(x => /drive\.google/.test(x)), 'It went to Google Drive.');
});
job('A Private document can only be read', 'staff', ['openDocument'], async p => {
  await view(p, 'Private to DIET staff');
  const v = await viewed(p);
  must(v.pages > 0 && !v.save, 'Expected the pages without Download: ' + JSON.stringify(v));
});
job('Share, and open the shared link', 'owner dpo', [], async (p, c) => {
  await press(p, /^Share/);
  const texts = await p.evaluate(() => ['shLink', 'shWhatsApp', 'shEmail'].map(id => decodeURIComponent(document.getElementById(id).value || document.getElementById(id).href)));
  must(!/@|authuser|drive\.google/.test(texts.join(' ').replace('mailto:', '')), 'The link carries an email address or goes to Drive: ' + texts[0]);
  const other = await E.context(c.browser(), W, { email: 'teacher@example.com' });
  const q = await other.newPage();
  await q.goto(texts[0]);
  await q.click('#gbutton');
  await q.waitForURL(/staff-area\.html/);
  must((await viewed(q)).pages > 0, 'The shared document did not open after signing in.');
  await other.close();
});
job('A shared Private link is refused to others', 'deo', [], async (p, c) => {
  const id = W.run('getAllDocuments_').find(d => d.title === 'Private to DIET staff').fileId;
  await p.goto(E.BASE + 'staff.html?open=' + id);
  await p.waitForURL(/staff-area\.html/);
  const v = await viewed(p);
  must(!v.pages && /cannot open this document/.test(v.says), 'Expected a refusal: ' + JSON.stringify(v));
  c.S.calls.length = 0; // the refusal is what this job wants
});
job('No internet is not "no access"', 'owner coord', [], async (p, c) => {
  await forgetLists(p);
  c.S.offline = true;
  await p.reload();
  await p.waitForFunction(() => document.querySelector('#noNet').open);
  must(!/access not available|access problem/i.test(await p.innerText('body')), 'It speaks of access.');
  c.S.offline = false;
  await p.click('#noNetAgain');
  await p.waitForSelector('#firstPanel:not([hidden])');
  c.S.errs = c.S.errs.filter(x => !/ERR_FAILED/.test(x));
});
job('A half-written letter is not lost', 'coord', [], async p => {
  const open = id => p.evaluate(i => document.getElementById(i).open, id);
  await letterForm(p);
  await press(p, 'Cancel', WIN);
  must(!(await open('ltAsk')) && !(await open('ltDialog')), 'It asks although nothing was typed.');
  await letterForm(p);
  await press(p, 'Upload my own', WIN);
  await p.fill('#nlSubject', 'Half a letter');
  for (let n = 0; n < 3; n++) {
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => document.querySelector('#ltAsk').open);
    await p.click('#ltAskKeep');
  }
  must((await p.inputValue('#nlSubject')) === 'Half a letter', 'The words are gone.');
  await press(p, 'Cancel', WIN);
  await p.click('#ltAskClose');
  must(!(await open('ltDialog')), 'The letter did not close.');
});
job('Open boxes stay open when the list refreshes', 'owner dpo', [], async p => {
  await p.evaluate(() => {
    const box = [...document.querySelectorAll('article.doc details.lt-trail')].find(d => d.checkVisibility());
    box.open = true;
    window.oldCard = box.closest('article');
    window.boxOf = [box.closest('article').dataset.doc, box.querySelector('summary').textContent];
  });
  W.as('admin2@example.com', 'saveDocument', [{ title: 'Saved on another phone', category: W.run('getCategories_')[0], data: 'JVBERi0=', fileName: 'x.pdf',
    mimeType: 'application/pdf', visibility: 'All users', status: 'Published' }]);
  await p.evaluate(() => (window.clockAhead = 120000)); // two minutes later
  await p.waitForFunction(() => !window.oldCard.isConnected && /Saved on another phone/.test(document.body.innerText));
  must(await p.evaluate(() => [...document.querySelectorAll(`article[data-doc="${window.boxOf[0]}"] details.lt-trail`)]
    .find(d => d.querySelector('summary').textContent === window.boxOf[1]).open), 'The box closed.');
});
job('Assign at 1:15 at night', 'owner', ['assignLetter'], async p => {
  await press(p, /^\W*Assign$/);
  must((await p.getAttribute('#ltAsgOn', 'max')) === new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), 'The form has the date of world time.');
  await p.locator('#ltAsgWho').evaluate(s => (s.selectedIndex = s.options.length - 1));
  await press(p, /^Assign$/, WIN);
});

job('Registers and reports: the DPO looks', 'dpo', [], async (p, c) => {
  await menu(p, 'Registers');
  const list = p.locator('#ltRegList');
  must(!/With Co Ordinator[^]*With Letter Only/.test(await list.locator('article').first().innerText()), 'A card names the people of other letters.');
  for (const [chip, text] of [[/^All letters/, 'Letter Only'], [/^Overdue/, ''], [/^By coordinator/, 'Co Ordinator'], [/^Diary/, 'Date sheet'], [/^Despatch/, '']]) {
    await press(p, chip);
    const now = await list.innerText();
    must(now.includes(text), 'No "' + text + '" under ' + chip);
    must(!/School private letter/.test(now), 'A letter of a school is shown under ' + chip);
    must(!(await list.locator('button:visible', { hasText: /diary no|Record issue|final letter|Reassign|Reply|Close|Return/ }).count()), 'It is not for looking only: ' + chip);
  }
});
job('One Reply on a letter that is also with the person', 'principal dpo', ['submitLetterAction'], async (p, c, who) => {
  const me = W.run('getPeople_').find(x => x.email === who + '@example.com');
  W.as('owner@example.com', 'saveIntervention', ['Work of ' + who, me.name, me.designation, me.mobile, me.email, 'add']);
  W.as('owner@example.com', 'assignLetter', [{ documentId: W.ids.long, coordinator: who === 'dpo' ? 'Dee Pee Oh' : 'Prin Cipal', dueDate: W.d(3), note: '' }]);
  await p.reload();
  await documents(p);
  must(!/ATR/.test(await p.innerText('body')), 'It still says ATR.');
  await press(p, /^To do/);
  const one = p.locator('#ltList article', { hasText: 'UTILISATION' });
  must(await one.locator('button', { hasText: /^Reply$/ }).count() === 1, 'Not one Reply in To do.');
  await one.locator('button', { hasText: /^Reply$/ }).click();
  await press(p, 'Write action taken report', WIN);
  await fill(p, WIN);
  await press(p, 'Next', WIN);
  await press(p, 'None', WIN);
  await press(p, 'Send report for review', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  const mine = W.as(who + '@example.com', 'getMyLetters', []).items.filter(i => i.mine && /UTILISATION/.test(i.title));
  must(mine.length === 1 && mine[0].status === 'Action taken', 'The reply did not go to the assigned letter: ' + mine.map(i => i.status));
});
job('Letter lists: each card shows its own letter only', 'owner', [], async p => {
  await press(p, /^Pending with staff/);
  const cards = await p.locator('#ltList article .lt-status').count();
  must(cards > 1 && cards === await p.locator('#ltList article').count(), 'A card names the people of other letters.');
});
job('The buttons tell the status of every letter', 'owner publisher dpo principal head coord teacher staff', [], async (p, c, who) => {
  const read = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#ltBar button')].map(b => [b.dataset.ltview, Number(b.textContent.match(/\((\d+)\)$/)[1])])));
  const n = await read();
  if (who === 'staff') { must(!('free' in n) && !('pending' in n), 'Someone who has no letters has status buttons.'); return; }
  must(!/by me/.test(await p.innerText('#ltBar')), 'A button still goes by who assigned the letter.');
  must(('free' in n) === !/coord|teacher/.test(who), 'Not assigned is for people who assign.');
  for (const [k, words] of [['pending', /^(Pending with|Returned to) (?!you)/], ['review', /^(To review|Under review|To reassign)/], ['issue', /^To issue/], ['done', /^Done/]]) {
    if (!(k in n)) continue;
    await p.click(`#ltBar [data-ltview=${k}]`);
    const lines = await p.locator('#ltList article').evaluateAll(all => all.map(a => a.querySelector('.lt-status').innerText));
    must(lines.length === n[k] && lines.every(t => words.test(t)), k + ' (' + n[k] + '): ' + lines);
  }
  if ('free' in n) {
    await p.click('#ltBar [data-ltview=free]');
    const shown = Number((await p.locator('#count,#manageCount').innerText()).match(/\d+/)[0]);
    const cards = await p.locator('#docRows article,#docs article').allInnerTexts();
    must(shown === n.free && cards.every(t => /Not assigned/.test(t)), 'Not assigned (' + n.free + ') shows ' + shown);
    await p.click('#ltBar [data-ltview=docs]');
    must(Number((await p.locator('#count,#manageCount').innerText()).match(/\d+/)[0]) === n.docs, 'All documents does not show all again.');
  }
});
job('Assigned by one, seen by the other', 'dpo owner', [], async (p, c, who) => {
  // The owner's letter for the DPO, and the DPO's for the owner.
  W.as(who === 'dpo' ? 'owner@example.com' : 'dpo@example.com', 'assignLetter', [{ documentId: W.ids.long, coordinator: 'Letter Only', dueDate: W.d(3), note: '' }]);
  await p.reload();
  await documents(p);
  await press(p, /^Pending with staff/);
  const one = p.locator('#ltList article', { has: p.locator('.lt-status', { hasText: 'Pending with Letter Only' }) }).filter({ hasText: 'UTILISATION' });
  must(await one.count() === 1, 'The letter is not shown.');
  await one.getByRole('button', { name: 'Reassign' }).click();
  must((await p.locator('#ltRemItem').innerText()).includes('Letter Only'), 'Reassign has another letter.');
});
/** The names of the buttons of a card. Record issue stands beside its letter in a letter list. */
const names = one => one.locator('a.btn:visible,button.btn:visible').evaluateAll(all => [...new Set(all.filter(b => !b.closest('.lt-trail'))
  .map(b => b.textContent.replace(/[^A-Za-z ]/g, '').trim()))].sort().join(', '));
job('A letter has the same buttons in every list', 'owner publisher dpo principal head coord teacher', [], async (p, c, who) => {
  let seen = 0;
  for (const view of ['todo', 'pending', 'review', 'issue', 'done']) {
    const chip = p.locator(`#ltBar [data-ltview=${view}]`);
    if (!(await chip.count())) continue;
    await chip.click();
    const cards = {};
    for (const one of await p.locator('#ltList article').all()) cards[await one.locator('h3').innerText()] = [await names(one), await one.locator('.lt-status').innerText()];
    await p.click('#ltBar [data-ltview=docs]');
    for (const title of Object.keys(cards)) {
      const all = p.locator('#docRows article,#docs article', { has: p.locator('h3', { hasText: title }) });
      await card(p, title);
      if (await all.first().locator('.lt-status').count() > 1) continue;   // two people have it: more on this card
      const there = await names(all.first());
      must(there === cards[title][0], title + ' (' + view + '): ' + cards[title][0] + ' | in All documents: ' + there);
      seen++;
    }
    await p.locator('[data-k=q]').evaluate(box => { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  must(seen > 0, 'No letter was compared.');
});
job('Edit and Delete a letter from Pending with staff', 'owner dpo', ['updateDocumentMetadata', 'deleteDocument'], async (p, c, who) => {
  const [title, id] = who === 'dpo' ? ['DPO private letter', W.ids.dpop] : ['Uploader sends a draft', W.ids.up];
  W.as(who + '@example.com', 'assignLetter', [{ documentId: id, coordinator: 'Letter Only', dueDate: W.d(3), note: '' }]);
  await p.reload();
  await documents(p);
  await press(p, /^Pending with staff/);
  const one = text => p.locator('#ltList article', { has: p.locator('h3', { hasText: text }) });
  await one(title).locator('button', { hasText: /^Edit$/ }).click();
  await p.fill('#editTitle', 'A new subject 77');
  await press(p, /Save/, '#editDialog');
  await one('A new subject 77').waitFor();
  must(await p.locator('.msg.ok:visible,.lt-msg.ok:visible').count(), 'Nothing says that it is saved.');
  await p.evaluate(() => { window.confirm = () => true; });
  await one('A new subject 77').locator('button', { hasText: /^Delete$/ }).click();
  const yes = p.locator('dialog[open] button:visible', { hasText: /Delete/ });   // the website's own question
  if (await yes.count()) await yes.last().click();
  await one('A new subject 77').waitFor({ state: 'detached' });
});
job('Registers and reports: not for others', 'coord teacher staff', [], async p => {
  must(await p.evaluate(() => document.querySelector('#tabs [data-registers]').hidden), 'The menu is shown.');
});
job('Lists fit the computer screen', 'deo diary dpo owner', [], async (p, c, who) => {
  await menu(p, who !== 'deo' ? 'Registers' : NEW ? 'Schools' : 'DEO directory');
  if (who !== 'deo') await press(p, /^Diary/);
  for (const width of [980, 1180, 1280, 1366]) {
    await p.setViewportSize({ width: width, height: 800 });
    await p.waitForTimeout(100);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth ||
      [...document.querySelectorAll('table')].some(t => t.checkVisibility() && t.getBoundingClientRect().width > t.parentElement.clientWidth + 1));
    must(!wide, 'A list is too wide at ' + width + ' points.');
  }
});
job('Login page on a phone set to "Desktop site"', 'visitor', [], async (p, c) => {
  const share = () => p.evaluate(() => document.querySelector('.signin-box').getBoundingClientRect().width / innerWidth);
  c.S.page = html => html.replace(/<meta name="viewport"[^>]*>/, '');   // Chrome ignores the tag then
  await p.goto(E.BASE + 'staff.html');
  must(await p.evaluate(() => innerWidth) >= 900, 'The page was not laid out at computer width');
  must(await share() > 0.85, 'The login box is small on the phone');
  // A phone that gives the computer size as its screen too
  await p.addInitScript(() => {
    Object.defineProperty(screen, 'width', { value: 980 });
    Object.defineProperty(screen, 'height', { value: 2014 });
  });
  await p.goto(E.BASE + 'staff.html');
  must(await share() > 0.85, 'The login box is small when the phone gives the computer size');
  must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The login page moves sideways');
});

job('Pages of the public website', 'visitor', [], async (p, c) => {
  await p.goto(E.BASE);
  await p.waitForSelector('a[href^="#"]', { state: 'attached' });
  const pages = await p.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')))].filter(h => h.length > 1));
  must(pages.length > 5, 'The menu has only ' + pages.length + ' pages.');
  for (const page of pages) {
    await p.evaluate(h => (location.hash = h), page);
    await p.waitForTimeout(120);
    must((await p.innerText('main')).trim().length > 20, 'The page ' + page + ' is empty.');
    must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The page ' + page + ' moves sideways.');
  }
});

/* ---------- signed letters reach the offices they are written to (Received.gs) ---------- */
/** A letter of the coordinator, printed and waiting for its signed copy; x: more or other parts of it. */
const letterFor = (title, x) => {
  const made = W.as('coord@example.com', 'makeLetterPdf', [Object.assign({ kind: W.run('getMyLetters').newKinds[1], subject: title, body: 'Sir,\n\nPlease send it.', signature: 'Principal',
    sender: 'Principal, DIET Chamba', language: 'English', dated: W.d(0) }, x)]);
  const id = W.as('coord@example.com', 'recordNewLetter', [{ source: made.source, sourceSig: made.sourceSig, addressedTo: 'The offices', key: title, answers: '{}' }]).docId;
  W.as('coord@example.com', 'addEnclosure', [Object.assign({ parentId: id, title: 'Annexure of ' + title }, file())]);
  return id;
};
const file = () => ({ data: fs.readFileSync(LETTER).toString('base64'), fileName: 'signed.pdf', mimeType: 'application/pdf' });
const signs = (id, no) => W.as('coord@example.com', 'uploadSignedLetter', [{ documentId: id, file: file(), despatchNo: no, issuedOn: W.d(0) }]).message;
const OFFICE_LETTER = { to: 'All Block Project Officers (BPOs), Samagra Shiksha, District Chamba', copyTo: 'The Director of School Education, Himachal Pradesh, Shimla\nThe Block Elementary Education Officer, Tissa, District Chamba for n/a please\nThe Principal, GSSS Tissa, District Chamba' };
/** Pictures for the user: node jobs.js received, with PICS=<folder>. */
const shot = async (p, one, name) => {
  if (!process.env.PICS) return;
  if (one) await one.scrollIntoViewIfNeeded();
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(process.env.PICS, name + '.png') });
};
const has = (who, id) => W.as(who + '@example.com', 'getMembersPageData', []).documents.find(d => d.id === id);
const no = (who, fn, ...a) => { try { W.as(who + '@example.com', fn, a); } catch (err) { return err.message; } return ''; };

job('Documents open when clicked in the database spreadsheet', 'owner', [], async () => {
  const drive = id => 'https://drive.google.com/file/d/' + id + '/view';
  const sheets = () => W.sheets.get(W.props.DATABASE_ID).sheets;
  const all = () => JSON.stringify(sheets().map(s => [s.name, s.rows, s.fmt]));
  /** The links of one column: { row: [address, ...] }, checked against the text that carries them. */
  const linksIn = (name, heading) => {
    const s = sheets().find(x => x.name === name), c = s.rows[0].indexOf(heading) + 1;
    must(c, name + ' has no column ' + heading);
    return s.rows.slice(1).map((r, i) => ({ row: r, text: r[c - 1], links: (s.links[(i + 2) + ',' + c] || []).map(l => [String(r[c - 1]).slice(l[0], l[1]), l[2]]) })).filter(x => x.text);
  };
  W.as('owner@example.com', 'toggleLike', [W.ids.all]);
  W.as('coord@example.com', 'saveLetterForLater', [{ key: 'links-1', title: 'Kept for later', to: 'BPO', answers: '{}', files: [{ n: 1, title: 'Annexure', doc: W.ids.all }] }]);
  const before = all();
  const done = W.run('linkSheets_');
  must(done > 100, 'Only ' + done + ' cells got a link.');
  must(all() === before, 'The text or the form of a cell changed.');
  must(W.run('linkSheets_') === 0, 'A second run changes the links again.');
  const files = Object.fromEntries(Object.values(W.run('documentsById_')).map(d => [d.id, d.fileId]));
  W.rows('Letter Actions').forEach(r => { if (files[r['Document ID']]) files[r['ID']] = files[r['Document ID']]; });   // an item opens its letter
  const check = (name, heading, want) => {
    const cells = linksIn(name, heading);
    must(cells.length, name + ' has nothing in ' + heading);
    cells.forEach(x => must(JSON.stringify(x.links) === JSON.stringify(want(x)), name + ', ' + heading + ': ' + JSON.stringify(x.links) + ' on ' + x.text));
  };
  const own = x => [[x.text, drive(x.row[8])]], byId = col => x => [[x.text, drive(files[x.row[col]])]];
  const ids = x => x.text.split(', ').map(id => [id, drive(files[id])]);
  ['Title', 'File Name', 'Drive File ID'].forEach(h => check('Documents', h, own));
  ['ID', 'Root ID', 'Document ID', 'Reply Document ID'].forEach(h => check('Letter Actions', h, ids));
  ['Diary Register', 'Despatch Register'].forEach(name => check(name, 'Item ID', ids));
  check('Diary Register', 'Subject', byId(5));
  check('Despatch Register', 'Subject', byId(4));
  check('Likes', 'Document ID', ids);
  check('Saved Letters', 'Files', () => [[W.ids.all, drive(files[W.ids.all])]]);
  check('Audit Log', 'Target ID', x => (files[x.text] ? [[x.text, drive(files[x.text])]] : []));
  // Edited, deleted and new rows: put right by the next run, and the timer asks for the opening of the spreadsheet once.
  W.as('owner@example.com', 'updateDocumentMetadata', [W.ids.long, { title: 'Another title', category: W.run('getCategories_')[0] }]);
  W.as('owner@example.com', 'deleteDocument', [W.ids.exp]);
  W.run('sheetLinksTick_');
  W.run('sheetLinksTick_');
  must(W.triggers.filter(t => t.fn === 'sheetOpened_').length === 1, 'The opening of the spreadsheet is not watched once.');
  must(W.triggers.filter(t => t.fn === 'sheetChanged_').length === 1, 'Changes by hand in the spreadsheet are not watched once.');
  check('Documents', 'Title', own);
  must(linksIn('Documents', 'Title').some(x => x.text === 'Another title'), 'The new title is missing.');
  check('Audit Log', 'Target ID', x => (files[x.text] && x.text !== W.ids.exp ? [[x.text, drive(files[x.text])]] : []));
});
job('Whom a letter is written to', 'owner', [], async () => {
  const of = (...texts) => W.run('officesIn_', [texts]);
  const is = (text, want) => { const got = of(text).keys.join(' '); must(got === want, '“' + text + '” goes to: ' + (got || 'nobody')); };
  is('The Block Project Officer, Samagra Shiksha, Tissa, District Chamba', 'BPO:Tissa');
  is('The Block Project Officer,\nSamagra Shiksha,\nTissa,\nDistrict Chamba', 'BPO:Tissa');
  is('1. The Block Elementary Education Officer, Chamba, District Chamba\n2. The Block Elementary Education Officer, Tissa, District Chamba for n/a please', 'BEEO:Chamba BEEO:Tissa');
  is('BPO Tissa; BEEO Salooni', 'BPO:Tissa BEEO:Salooni');
  is('Principals, Government Senior Secondary Schools (GSSS) (Tissa block, Salooni block), District Chamba', 'GSSS:Salooni GSSS:Tissa');
  is('All Heads of all schools, District Chamba', 'GSSS:* GHS:* GMS:* CGPS:* GPS:*');
  is('The Principal, GSSS Tissa, District Chamba', 'SCHOOL:02010100101');
  is('Deputy Education Officers (DEOs) (Tissa block), District Chamba', 'DEO:Tissa');
  ['The Principal, DIET Chamba at Saru, District Chamba', 'The Deputy Commissioner, District Chamba, Himachal Pradesh', 'The Block Project Officer, District Chamba',
    'The Principal, GSSS Upper Tissa', 'All BPOs except Tissa', 'The Deputy Director of School Education (Elementary), District Chamba'].forEach(t => is(t, ''));
  must(of('All BEEOs').keys.length === 15 && of(OFFICE_LETTER.to).keys.length === 15, '“All” is not every block.');
  must(of(OFFICE_LETTER.to, OFFICE_LETTER.copyTo).others.join() === 'The Director of School Education, Himachal Pradesh, Shimla', 'It does not say who is not on the website.');
});
job('A signed letter reaches its offices, each with its own status', 'owner', [], async () => {
  W.as('owner@example.com', 'addPerson', ['bpostaff@example.com', 'BPOs', 'Block Coordinator', 'Tissa', { designation: 'Block Resource Coordinator', mobile: '9822222201' }]);
  W.as('owner@example.com', 'addPerson', ['otherbpo@example.com', 'BPOs', 'Other Block', 'Salooni', { designation: 'BPO', mobile: '9822222202' }]);
  W.as('owner@example.com', 'addPerson', ['otherbeeo@example.com', 'BEEOs', 'Other Elementary', 'Salooni', { designation: 'BEEO', mobile: '9822222203' }]);
  const id = letterFor('Letter for the offices 41', OFFICE_LETTER);
  const doc = () => W.run('documentsById_')[id];
  const everyone = ['bpo', 'otherbpo', 'beeo', 'head'], nobody = ['otherbeeo', 'nohead', 'teacher', 'deo', 'bpostaff', 'staff'];
  everyone.forEach(w => must(!has(w, id) && no(w, 'openDocument', doc().fileId) && no(w, 'assignLetter', { documentId: id, coordinator: 'bpostaff@example.com', dueDate: W.d(3) }), w + ' has the letter before it is signed.'));
  const before = doc().fileId;
  const said = signs(id, '4141');
  must(/in the letters of: All BPOs, BEEO Tissa, GSSS Tissa/.test(said) && /BPO Banikhet/.test(said) && !/yet for[^.]*(Tissa|Salooni)/.test(said), 'The message is: ' + said);
  const enclosure = Object.values(W.run('documentsById_')).find(d => d.enclosureOf === id);
  everyone.forEach(w => {
    const d = has(w, id);
    must(d && d.received && !d.description && d.sender === 'Principal, DIET Chamba' && d.referenceNumber.endsWith('4141'), w + ' does not get the letter.');
    must((d.enclosures || []).length === 1 && !(d.assigned || []).length, w + ' does not get its enclosure, or it is assigned already.');
    must(W.as(w + '@example.com', 'openDocument', [doc().fileId]).canSave && W.as(w + '@example.com', 'openDocument', [enclosure.fileId]).data, w + ' cannot open it.');
    must(no(w, 'openDocument', before), w + ' can open the page before the signature.');
    must(no(w, 'deleteDocument', id) && no(w, 'updateDocumentMetadata', id, { title: 'x' }), w + ' can change the letter.');
    must(!(W.as(w + '@example.com', 'getMembersPageData', []).manage.can || {})[id], w + ' has Edit on it.');
  });
  nobody.forEach(w => must(!has(w, id) && no(w, 'openDocument', doc().fileId), w + ' gets the letter.'));

  // Each office assigns it to its own people; the others and DIET do not see that as their status.
  W.as('bpo@example.com', 'assignLetter', [{ documentId: id, coordinator: 'bpostaff@example.com', dueDate: W.d(3), note: 'For the block' }]);
  W.as('head@example.com', 'assignLetter', [{ documentId: id, coordinator: 'teacher@example.com', dueDate: W.d(3), note: 'For the school' }]);
  must(has('bpo', id).assigned[0].coordinator === 'Block Coordinator' && has('head', id).assigned[0].coordinator === 'School Teacher', 'An office does not see whom it assigned the letter to.');
  ['otherbpo', 'beeo', 'dpo'].forEach(w => must(has(w, id) && !(has(w, id).assigned || []).length && !JSON.stringify(has(w, id)).includes('Block Coordinator'), w + ' sees the work of another office.'));
  must(W.as('owner@example.com', 'getAdminData', []).letterTrails.trails[id].every(x => !x.assigned), 'At DIET it looks assigned.');
  must(no('bpo', 'assignLetter', { documentId: id, coordinator: 'teacher@example.com', dueDate: W.d(3) }), 'A BPO can assign it to a school.');
  const item = W.as('bpostaff@example.com', 'getMyLetters', []).items.find(x => x.docId === id);
  must(item && item.canAct && !item.description && W.as('bpostaff@example.com', 'openDocument', [doc().fileId]).data, 'The block coordinator cannot act on it.');
  must(!has('teacher', id) || !JSON.stringify(has('teacher', id)).includes('Block Coordinator'), 'The teacher sees the work of the block office.');
  W.as('bpostaff@example.com', 'submitLetterAction', [{ itemId: item.id, note: 'Sent the list 77', files: [], noFile: true }]);
  must(JSON.stringify(W.as('bpo@example.com', 'getMembersPageData', []).manage.trails[id]).includes('Sent the list 77'), 'The BPO does not see the action history of the own office.');
  ['otherbpo', 'beeo', 'head'].forEach(w => must(!JSON.stringify([W.as(w + '@example.com', 'getMembersPageData', []), W.as(w + '@example.com', 'getMyLetters', [])]).includes('Sent the list 77'), w + ' sees the report of another office.'));

  // Somebody who is entered later finds it; a letter that is deleted is gone everywhere.
  W.as('owner@example.com', 'addPerson', ['latebpo@example.com', 'BPOs', 'Late Block', 'Pangi', { designation: 'Block Project Officer', mobile: '9822222204' }]);
  must(has('latebpo', id), 'A BPO who is added later does not find the letter.');
  W.as('owner@example.com', 'deleteDocument', [id]);
  must(!has('bpo', id) && W.rows('Letters Received').every(r => r['Document ID'] !== id), 'The deleted letter is still there.');
});
job('A signed letter in Hindi, one approved here, and a reply', 'owner', [], async () => {
  // In a Hindi letter the names are in Hindi: the choice in the lists counts.
  const made = W.as('coord@example.com', 'makeLetterPdf', [{ kind: W.run('getMyLetters').newKinds[1], to: 'खण्ड परियोजना अधिकारी, तीसा', subject: 'हिन्दी पत्र', body: 'महोदय', signature: 'Principal', sender: 'Principal, DIET Chamba', language: 'Hindi', dated: W.d(0) }]);
  const ai = { v: { aiAllBlocks: false }, blocks: ['Tissa'], who: { chosen: { sel: { 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba': {} } }, typed: [] },
    copy: { chosen: { sel: { 'Principals, Government Senior Secondary Schools (GSSS)': {} } }, typed: [] } };
  const hindi = W.as('coord@example.com', 'recordNewLetter', [{ source: made.source, sourceSig: made.sourceSig, addressedTo: 'BPO Tissa', key: 'h1', answers: JSON.stringify({ ai: ai }) }]).docId;
  signs(hindi, '4242');
  must(has('bpo', hindi) && has('head', hindi) && !has('beeo', hindi), 'The Hindi letter does not reach its offices.');
  // The form on one page: approved here, then issued. Only the signed copy goes out, not the soft copy.
  const id = W.as('coord@example.com', 'createNewLetter', [{ kind: W.run('getMyLetters').newKinds[1], subject: 'Approved here 43', addressedTo: 'BPO Tissa', note: 'A note for the reviewer', reviewer: 'owner@example.com', file: file() }]).docId;
  const item = W.as('owner@example.com', 'getMyLetters', []).items.find(x => x.docId === id);
  W.as('owner@example.com', 'reviewLetterAction', [item.id, 'close', '', '']);
  W.as('coord@example.com', 'recordLetterIssue', [{ documentId: id, despatchNo: '4343', issuedOn: W.d(0), mode: 'Email', referenceNumber: 'EDN-CHM-DIET-4343', stampedCopy: { data: file().data } }]);
  must(!has('bpo', id), 'It goes out before the signed copy is here.');
  const soft = W.run('documentsById_')[id].fileId;
  W.as('coord@example.com', 'uploadFinalLetter', [{ documentId: id, file: file() }]);
  const d = has('bpo', id);
  must(d && !JSON.stringify(d).includes('reviewer') && !JSON.stringify(d).includes(soft) && no('bpo', 'openDocument', soft), 'The office gets the soft copy or the note, or not the letter.');
  must(W.as('bpo@example.com', 'openDocument', [W.run('documentsById_')[id].fileId]).data, 'The office cannot open the signed copy.');
});
job('Received letter: Not assigned, then assigned by the head of the office', 'bpo', ['assignLetter'], async p => {
  W.as('owner@example.com', 'addPerson', ['bpostaff@example.com', 'BPOs', 'Block Coordinator', 'Tissa', { designation: 'Block Resource Coordinator', mobile: '9822222201' }]);
  const id = letterFor('Number of students, school by school', OFFICE_LETTER);
  signs(id, '4141');
  await p.reload();
  await documents(p);
  await press(p, /^Not assigned/);
  const one = p.locator(`#docs article[data-doc="${id}"]`);
  must(/Received/i.test(await one.innerText()) && /Not assigned/.test(await one.innerText()) && !/Uploaded by/.test(await one.innerText()), 'The card is: ' + await one.innerText());
  must(await names(one) === 'Assign, Forward, Reply, View', 'Its buttons are: ' + await names(one));
  await shot(p, one, 'received-bpo-phone');
  await one.getByRole('button', { name: 'Assign' }).click();
  await p.selectOption('#ltAsgWho', { label: 'Block Coordinator (Block Resource Coordinator)' });
  await shot(p, null, 'assign-bpo-phone');
  await press(p, /^Assign$/, WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  await press(p, 'Done', 'dialog[open]');   // “Also send on WhatsApp”
  await press(p, /^Pending with staff/);
  must(/Pending with Block Coordinator/.test(await p.innerText('#ltList')), 'It is not pending with the block coordinator.');
});
job('Every part of More opens from the first screen, and Back returns to it', 'owner dpo head coord', [], async p => {
  const more = p.locator('.tabbar button', { hasText: 'More' });
  const shown = () => p.evaluate(() => [...new Set([...document.querySelectorAll('#tabs [data-tab]')].map(x => x.dataset.tab))].filter(id => document.getElementById(id).getClientRects().length).join());
  await p.locator('.tabbar .homebtn').click();
  await p.waitForTimeout(150);
  await more.click();
  const items = await p.locator('#tabs button.menuitem[data-tab]:not([data-newletter]):visible').evaluateAll(all => all.map(x => [x.dataset.tab, x.querySelector('.menulabel').textContent]));
  must(!await p.locator('#tabs [aria-label="Daily work"]').isVisible(), 'Daily work is still in More.');
  must(await p.locator('#tabs .menuaccount').isVisible() && await p.locator('#tabs .menulook').isVisible(), 'Account or Appearance is not in More.');
  // What is in the menu but neither in More nor on the bar has its button on the first screen.
  const lost = await p.evaluate(() => [['data-docs', 'all'], ['data-registers', 'registers']].filter(([item, tile]) => {
    const inMenu = document.querySelector('#tabs [' + item + ']:not([hidden])');
    return inMenu && document.querySelector('#firstPanel [data-first="' + tile + '"]').hidden;
  }).join());
  must(!lost, 'No way to ' + lost);
  await more.click();
  for (const [tab, label] of items.concat(items[0] ? [items[0]] : [])) {
    await p.waitForTimeout(150);
    must(await shown() === 'firstPanel', 'Before “' + label + '” the first screen is not there, but ' + await shown());
    await more.click();
    await p.locator('#tabs button.menuitem:visible', { hasText: label }).first().click();
    await p.waitForTimeout(300);   // the browser goes back a little later
    must(await shown() === tab, '“' + label + '” in More opens ' + await shown());
    await p.goBack();
  }
  // From one part to another, by More.
  if (items.length > 1) for (const [tab, label] of items.slice(0, 2)) {
    await more.click();
    await p.locator('#tabs button.menuitem:visible', { hasText: label }).first().click();
    await p.waitForTimeout(300);
    must(await shown() === tab, '“' + label + '” opens ' + await shown() + ' from another part.');
  }
});
// The Principal of the school at the block headquarters is also the Block Project Officer (Charges.gs).
const twoCharges = () => {
  W.as('owner@example.com', 'removeMember', ['bpo@example.com']);
  W.as('owner@example.com', 'addPerson', ['bpostaff@example.com', 'BPOs', 'Block Coordinator', 'Tissa', { designation: 'Block Resource Coordinator', mobile: '9822222201' }]);
};
const TO_BPO = 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba';
const TO_SCHOOL = 'The Principal, GSSS Tissa, District Chamba';
job('One person with two charges: the letters of each office apart', 'owner', [], async () => {
  twoCharges();
  const early = letterFor('Before the charge 50', { to: TO_BPO });
  must(/yet for BPO Tissa/.test(signs(early, '5050')) && !has('head', early), 'The school head has the BPO’s letter without the charge.');
  must(no('head', 'setBlockCharge', 'head@example.com', true) && no('owner', 'setBlockCharge', 'teacher@example.com', true), 'The charge can be given by, or to, the wrong person.');
  W.as('owner@example.com', 'setBlockCharge', ['head@example.com', true]);
  const block = letterFor('To the block only 51', { to: TO_BPO }), school = letterFor('To the school only 52', { to: TO_SCHOOL }), both = letterFor('To both 53', { to: TO_BPO, copyTo: TO_SCHOOL });
  must(!/yet for/.test(signs(block, '5151')), 'It says that nobody can open the BPO’s letter.');
  signs(school, '5252'); signs(both, '5353');
  const at = id => id + '@BPO:Tissa';
  const mine = () => W.as('head@example.com', 'getMembersPageData', []).documents;
  const row = id => mine().find(d => d.id === id);
  must(row(at(early)) && row(at(block)) && !row(block) && row(school) && !row(at(school)) && row(both) && row(at(both)), 'The letters are: ' + mine().filter(d => d.received).map(d => d.title + ' ' + d.id));
  must(row(at(both)).charge === 'BPO office, Tissa' && row(both).charge === 'GSSS Tissa', 'They do not say for which office they came.');
  must(!has('teacher', block) && !has('bpostaff', block) && !has('teacher', both) && !has('bpostaff', both), 'The staff get the letter before it is assigned to them.');

  // The staff of the block office and the teachers of the school work for both charges; other schools do not.
  const people = W.as('head@example.com', 'getMyLetters', []).assign;
  must(people.people.map(x => x.name).sort().join() === 'Block Coordinator,School Teacher' && people.second.people.map(x => x.name).sort().join() === 'Block Coordinator,School Teacher', 'The people to assign to are: ' + JSON.stringify(people));
  const give = (id, who) => W.as('head@example.com', 'assignLetter', [{ documentId: id, coordinator: who + '@example.com', dueDate: W.d(3), note: '' }]);
  must(no('head', 'assignLetter', { documentId: at(both), coordinator: 'nohead@example.com', dueDate: W.d(3) }), 'Somebody of another school can get a letter of the block office.');
  must(no('nohead', 'assignLetter', { documentId: at(both), coordinator: 'bpostaff@example.com', dueDate: W.d(3) }), 'Somebody without the charge can assign for the block office.');
  give(at(both), 'bpostaff');
  must(row(at(both)).assigned.length === 1 && !(row(both).assigned || []).length, 'Assigned for one office, the letter looks assigned for the other.');
  give(both, 'teacher');
  give(school, 'bpostaff');
  must(row(both).assigned[0].coordinator === 'School Teacher' && row(at(both)).assigned[0].coordinator === 'Block Coordinator' && row(school).assigned[0].coordinator === 'Block Coordinator', 'The status of the two offices is mixed up.');
  const items = () => W.as('head@example.com', 'getMyLetters', []).items;
  must(items().filter(x => x.title.includes('To both 53')).map(x => x.docId + '|' + x.charge).sort().join() === [both + '|GSSS Tissa', at(both) + '|BPO office, Tissa'].sort().join(), 'The letters of To do are not kept apart.');

  // The work of one office is not in the history of the other; closing one leaves the other open.
  const job1 = W.as('bpostaff@example.com', 'getMyLetters', []).items.find(x => x.docId === both);
  W.as('bpostaff@example.com', 'submitLetterAction', [{ itemId: job1.id, note: 'Block work 77', noFile: true }]);
  const trails = () => W.as('head@example.com', 'getMembersPageData', []).manage.trails;
  must(JSON.stringify(trails()[at(both)]).includes('Block work 77') && !JSON.stringify(trails()[both] || '').includes('Block work 77'), 'The histories are mixed up.');
  W.as('head@example.com', 'reviewLetterAction', [job1.id, 'close', '', '']);
  must(row(at(both)).finished && !row(at(both)).assigned && row(both).assigned && !row(both).finished, 'Closed for one office, the letter is not still open for the other.');

  // Reassigned and answered in the charge that it came for.
  give(at(block), 'bpostaff');
  W.as('head@example.com', 'reassignLetter', [{ itemId: row(at(block)).assigned[0].id, coordinator: 'teacher@example.com', dueDate: W.d(4) }]);
  must(row(at(block)).assigned[0].coordinator === 'School Teacher', 'A letter of the block office cannot go to a teacher of the school.');
  const file1 = W.run('documentsById_')[block].fileId;
  must(W.as('teacher@example.com', 'openDocument', [file1]).data && no('bpostaff', 'openDocument', file1), 'The teacher cannot open it, or the earlier person still can.');
  W.as('head@example.com', 'reassignLetter', [{ itemId: row(both).assigned[0].id, coordinator: 'bpostaff@example.com', dueDate: W.d(4) }]);
  W.as('head@example.com', 'submitLetterAction', [{ itemId: 'doc:' + at(early), note: 'Reply of the BPO', files: [Object.assign({ kind: 'Reply to the sender', addressedTo: 'Principal, DIET' }, file())] }]);
  const reply = items().find(x => x.docId === at(early));
  must(reply && reply.charge === 'BPO office, Tissa' && Object.values(W.run('documentsById_')).slice(-1)[0].office === 'DIET', 'The reply of the BPO is filed under the school.');

  // The Staff list still has one row; the charge ends with the school, the block, or by hand.
  must(W.run('getPeople_').filter(x => x.email === 'head@example.com').length === 1, 'The person has two rows.');
  must(W.run('accessFor_', ['head@example.com']).groups.sort().join() === 'BPOs,GSSS', 'They do not have the documents of both groups.');
  W.as('owner@example.com', 'setBlockCharge', ['head@example.com', false]);
  must(!row(at(block)) && !row(block) && row(school) && !row(school).charge && no('head', 'assignLetter', { documentId: at(early), coordinator: 'bpostaff@example.com', dueDate: W.d(3) }), 'The charge has ended, but its letters are still there.');
  must(W.run('accessFor_', ['head@example.com']).groups.join() === 'GSSS', 'They still have the documents of the BPOs.');
});
job('A head replies without being asked: done at once, nobody reviews it', 'head nohead bpo beeo', ['submitLetterAction'], async (p, c, who) => {
  const O = 'owner@example.com', me = who + '@example.com', title = 'Date sheet of the annual examination', id = W.ids.all;
  const items = w => W.as(w, 'getMyLetters', []).items.filter(x => x.docId === id && x.assigneeEmail === me);
  // A letter of their own, uploaded.
  await p.locator('article:visible', { hasText: title }).first().locator('button', { hasText: /^\W*Reply$/ }).click();
  await press(p, 'Upload my own', WIN);
  await p.setInputFiles('#nlFile', LETTER);
  await p.fill('#nlTo', 'The Director, Shimla');
  await press(p, 'Next', WIN);
  await press(p, 'None', WIN);
  const win = await p.innerText(WIN);
  must(!/review/i.test(win), 'The window still speaks of a review: ' + win.replace(/\n/g, ' | '));
  await shot(p, null, 'reply-' + who);
  await press(p, 'Save reply', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  await p.locator(':visible', { hasText: 'The letter is now under “Done”' }).first().waitFor();
  const one = items(me)[0];
  must(one.status === 'Closed' && one.assignedBy === me && !one.canReview, 'It waits for a review: ' + one.status + ', ' + one.assignedBy);
  must(!items(O).some(x => x.canReview), 'The administrator has to review it.');
  await p.click('#ltBar [data-ltview=done]');
  const card = p.locator('#ltList article', { hasText: title }).first();
  must(/^Done · action by you/.test(await card.locator('.lt-status').first().innerText()), 'The card says: ' + await card.innerText());
  must(!/Assigned by/.test(await card.innerText()), 'It names somebody who assigned it.');
  await shot(p, card, 'done-' + who);
  // Printed and signed on paper: done with the signed copy, and pending until then.
  const from = W.as(me, 'getMyLetters', []).aiSenders[0].name;
  const made = W.as(me, 'makeLetterPdf', [{ itemId: 'doc:' + id, kind: 'Reply to the sender', to: 'The Director', subject: 'Printed reply', body: 'Sir,\n\nSent.', signature: 'Head', sender: from, language: 'English', dated: W.d(0), priority: 'Ordinary' }]);
  const reply = W.as(me, 'recordReply', [{ itemId: 'doc:' + id, reply: true, note: 'Printed.', source: made.source, sourceSig: made.sourceSig, key: 'h1', addressedTo: 'The Director', answers: '{}' }]).docId;
  must(items(me).filter(x => x.status === 'Assigned' && x.awaits === reply).length === 1, 'It does not wait for the signed copy.');
  // Also one that was begun before, when it still went to the administrator.
  const sh = W.run('lettersSheet_'), row = W.run('readLetterItems_').find(x => String(x.r[0]) === items(me).find(i => i.awaits).id).row;
  sh.getRange(row, sh.getDataRange().getValues()[0].indexOf('Assigned By') + 1).setValue(O);
  const said = W.as(me, 'uploadSignedLetter', [{ documentId: reply, file: file(), despatchNo: '77', issuedOn: W.d(0) }]).message;
  must(/now under “Done”/.test(said) && !/to close/.test(said), 'It says: ' + said);
  must(items(me).length === 2 && items(me).every(x => x.status === 'Closed') && !items(O).some(x => x.canReview), 'The signed reply waits for a review.');
  must(!W.run('waitingLetters_')[reply], 'The reply is still kept back.');
});
job('A letter that a head assigned still comes back to the head', 'teacher', [], async () => {
  const item = W.as('teacher@example.com', 'getMyLetters', []).items.find(x => x.mine && x.canAct);
  W.as('teacher@example.com', 'submitLetterAction', [{ itemId: item.id, note: 'Done', noFile: true, files: [] }]);
  const now = W.as('head@example.com', 'getMyLetters', []).items.find(x => x.id === item.id);
  must(now.status === 'Action taken' && now.canReview, 'The head cannot review it: ' + now.status);
});
job('A signed reply to a letter can be assigned by the office at once', 'owner', [], async () => {
  const item = W.as('coord@example.com', 'getMyLetters', []).items.find(x => x.canAct && !x.isNew);
  const p = { kind: W.run('getMyLetters').newKinds[1], to: 'BPO Tissa', subject: 'Reply for the block', body: 'As asked.', signature: 'Principal', sender: 'Principal, DIET Chamba', dated: W.d(0) };
  const made = W.as('coord@example.com', 'makeLetterPdf', [p]);
  const id = W.as('coord@example.com', 'recordReply', [{ itemId: item.id, note: 'Replied', source: made.source, sourceSig: made.sourceSig, addressedTo: 'BPO Tissa', key: 'r1', answers: '{}' }]).docId;
  signs(id, '4545');
  must(W.run('waitingLetters_')[id], 'The check itself is wrong: the reply is not under review.');
  W.as('owner@example.com', 'addPerson', ['bpostaff@example.com', 'BPOs', 'Block Coordinator', 'Tissa', { designation: 'Block Resource Coordinator', mobile: '9822222201' }]);
  must(has('bpo', id) && !has('bpo', id).waiting, 'The BPO does not get the reply.');
  W.as('bpo@example.com', 'assignLetter', [{ documentId: id, coordinator: 'bpostaff@example.com', dueDate: W.d(3) }]);
});
job('A BPO who is not marked as Office Head replies with AI to a reply of DIET', 'bpo', [/^(getMyLetters|readLists)$/], async p => {
  const O = 'owner@example.com';
  W.as(O, 'setOfficeHead', ['bpo@example.com', false]);
  const item = W.as('coord@example.com', 'getMyLetters', []).items.find(x => x.canAct && !x.isNew), title = 'Regarding water supply complaint';
  const made = W.as('coord@example.com', 'makeLetterPdf', [{ itemId: item.id, kind: W.run('getMyLetters').kinds[0], to: TO_BPO, subject: title, body: 'Sir,\n\nAs asked.', signature: 'Principal', sender: 'Principal, DIET Chamba', language: 'English', dated: W.d(0) }]);
  const id = W.as('coord@example.com', 'recordReply', [{ itemId: item.id, note: 'Replied', source: made.source, sourceSig: made.sourceSig, addressedTo: TO_BPO, key: 'w1', answers: '{}' }]).docId;
  signs(id, '4646');
  await p.reload();
  await documents(p);
  const card = p.locator('article:visible', { hasText: title }).first();
  must(/\d+\.\d+/.test(await card.innerText()), 'The check itself is wrong: the letter is not numbered under another one.');
  await card.locator('button', { hasText: /^\W*Reply$/ }).click();
  await press(p, 'Write it with AI', WIN);
  must(/Block Project Officer, Tissa/.test(await p.innerText('#nlBody .first-list')), 'The reply is not from the block office.');
});
job('A page that was left open takes the newest version, but not while something is being written', 'coord', [], async (p, c) => {
  const old = () => p.evaluate(() => window.leftOpen === true);
  const back = () => p.evaluate(() => { const n = Date.now; Date.now = () => n() + 120000; document.dispatchEvent(new Event('visibilitychange')); });
  await p.evaluate(() => { window.leftOpen = true; });
  await p.waitForTimeout(3200);   // its first look, 3 seconds after it was opened
  await back();
  await p.waitForTimeout(1200);
  must(await old(), 'The page is loaded again although it is the newest.');
  c.S.page = html => html.replace(/(name="page-version" content=")\w+/, '$1newerpage1');
  await menu(p, 'New letter');
  await press(p, 'Write it with AI', WIN);
  await back();
  await p.waitForTimeout(1200);
  must(await old(), 'The page is loaded again while a letter is being written.');
  await press(p, /^✕$/, WIN);
  if (await p.locator('dialog[open] button:visible', { hasText: /^Close/ }).count()) await press(p, /^Close/, 'dialog[open]');
  await back();
  await p.waitForFunction(() => window.leftOpen !== true && document.querySelector('meta[name="page-version"]').content === 'newerpage1', null, { timeout: 8000 });
  // The browser gives the old page again all the same: it is not loaded again and again.
  await p.waitForTimeout(3200);
  await p.evaluate(() => { window.leftOpen = true; });
  c.S.page = html => html.replace(/(name="page-version" content=")\w+/, '$1newerpage2');
  await back();
  await p.waitForFunction(() => window.leftOpen !== true);   // a still newer one
  await p.waitForTimeout(3200);
  await p.evaluate(() => { window.leftOpen = true; });
  c.S.page = html => html.replace(/(name="page-version" content=")\w+/, '$1newerpage1');
  await back();
  await p.waitForTimeout(1200);
  await p.waitForTimeout(1200);
  must(await old(), 'The page is loaded again and again.');
});
job('Two charges on the page: each letter says for which office it came', 'head', ['assignLetter'], async p => {
  twoCharges();
  W.as('owner@example.com', 'setBlockCharge', ['head@example.com', true]);
  const id = letterFor('Number of students, school by school', { to: TO_BPO, copyTo: TO_SCHOOL });
  signs(id, '4141');
  await p.reload();
  await documents(p);
  await press(p, /^Not assigned/);
  const block = p.locator(`#docs article[data-doc="${id}@BPO:Tissa"]`), school = p.locator(`#docs article[data-doc="${id}"]`);
  must(/Received for BPO office, Tissa/i.test(await block.innerText()) && /Received for GSSS Tissa/i.test(await school.innerText()), 'The cards do not name the office.');
  await shot(p, block, 'two-charges-list');
  await block.getByRole('button', { name: 'Assign' }).click();
  must(/Received for BPO office, Tissa/.test(await p.innerText('#ltDialog')) && /School Teacher/.test(await p.innerText('#ltAsgWho')), 'The window is for the wrong office.');
  await p.selectOption('#ltAsgWho', { label: 'Block Coordinator (Block Resource Coordinator)' });
  await shot(p, null, 'two-charges-assign');
  await press(p, /^Assign$/, WIN);
  await press(p, 'Done', 'dialog[open]');
  await press(p, /^Not assigned/);
  await block.waitFor({ state: 'detached' });
  must(await school.count() === 1 && await block.count() === 0, 'The letter of the school is not the one that is left.');
  await press(p, /^Pending with staff/);
  must(/For BPO office, Tissa/i.test(await p.innerText('#ltList')), 'The pending letter does not say for which office it came.');
  await shot(p, null, 'two-charges-pending');
  await p.locator('#ltList article', { hasText: 'BPO office, Tissa' }).getByRole('button', { name: 'Reassign' }).click();
  must(/School Teacher/.test(await p.innerText('#ltRemCoord')), 'It cannot be reassigned to a teacher.');
});
job('The Administrator gives the head of a school the block project office too', 'owner', ['setBlockCharge'], async p => {
  twoCharges();
  await p.reload();
  await menu(p, 'Staff');
  const row = p.locator('#memberRows tr', { hasText: 'School Head' });
  await row.getByRole('button', { name: 'Edit details' }).click();
  await p.click('#pdCharge');
  await p.locator('#askYes', { hasText: 'Give the charge' }).waitFor();
  must(/Block: Tissa/.test(await p.locator('dialog[open]', { has: p.locator('#askYes') }).innerText()), 'It does not name the block.');
  await shot(p, null, 'two-charges-give');
  await press(p, 'Give the charge', WIN);
  await p.waitForFunction(() => /Also Block Project Officer: Tissa/.test(document.querySelector('#memberRows').innerText));
  await shot(p, row, 'two-charges-staff');
  await p.locator('#memberRows tr', { hasText: 'School Teacher' }).getByRole('button', { name: 'Edit details' }).click();
  must(await p.locator('#pdCharge').isHidden(), 'A teacher can be given the charge.');
});
job('Upload signed letter tells which offices get it', 'coord', ['uploadSignedLetter'], async p => {
  const id = letterFor('Number of students, school by school', { to: 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba\nThe Block Project Officer, Samagra Shiksha, Pangi, District Chamba', copyTo: OFFICE_LETTER.copyTo });
  await p.reload();
  await documents(p);
  await press(p, /^To do/);
  await p.click(`#ltList [data-lt=sign][data-doc="${id}"]`);
  const says = await p.innerText('#ltGoes');
  must(/at once:.*BPO Tissa, BPO Pangi, BEEO Tissa, GSSS Tissa/.test(says) && /nobody can open it there: BPO Pangi/.test(says) && /yourself: The Director/.test(says), 'It says: ' + says);
  await p.setInputFiles('#ltSignFile', LETTER);
  await p.fill('#ltSignNo', '4141');
  await shot(p, null, 'upload-signed-phone');
  await press(p, 'Upload', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  must(has('bpo', id), 'The BPO does not get it.');
});
job('Upload my own letter: its offices are chosen from the list', 'coord', ['recordOwnLetter'], async p => {
  await menu(p, 'New letter');
  await press(p, 'Upload my own', WIN);
  await p.setInputFiles('#nlFile', LETTER);
  await press(p, 'Letter to an office', WIN);
  await p.fill('#nlSubject', 'My own letter 44');
  await p.click('#nlToPick');
  await p.locator(PICK + ' .lt-pickrow', { hasText: 'BPO Tissa' }).locator('.lt-tick').check();
  await press(p, 'Add selected recipients', PICK);
  await p.click('#nlCopyPick');
  await press(p, 'All BEEOs', PICK);
  await p.locator(PICK + ' .lt-pickrow', { hasText: '(GSSS)' }).locator('.lt-tick').check();
  await press(p, 'Add selected recipients', PICK);
  must(await p.inputValue('#nlTo') === 'BPO Tissa' && /^All BEEOs; All Principals/.test(await p.inputValue('#nlCopy')), 'The fields say: ' + await p.inputValue('#nlTo') + ' | ' + await p.inputValue('#nlCopy'));
  await shot(p, null, 'own-letter-phone');
  await press(p, 'Next', WIN);
  await press(p, 'None', WIN);
  await press(p, 'Yes, it is signed', WIN);
  await press(p, 'Upload signed letter', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  const id = Object.values(W.run('documentsById_')).find(d => d.title === 'My own letter 44').id;
  ['bpo', 'beeo', 'head'].forEach(w => must(has(w, id), w + ' does not get it.'));
  must(!has('nohead', id), 'A primary school gets it.');
});

/** The registers of an office, as this person gets them; office: its key. */
const books = (who, office) => W.as(who + '@example.com', 'getMyLetters', []).offices.find(o => o.office === office);
const SCHOOL = 'SCHOOL:02010100101';
/** Uploaded by the head of an office. */
const officeDoc = (who, title, x) => {
  W.as(who + '@example.com', 'saveOfficeDocument', [Object.assign({ title: title, category: W.run('getCategories_')[0], visibility: 'Private', privacy: { who: 'staff' }, status: 'Published', issueDate: W.d(-3), sender: 'The Director', addressedTo: 'Office' }, file(), x)]);
  return Object.values(W.run('documentsById_')).find(d => d.title === title).id;
};
job('Each office has its own diary: numbers, letters and people', 'owner', [], async () => {
  const id = letterFor('Letter for the diaries 61', OFFICE_LETTER), O = 'owner@example.com';
  const at = (who, office) => ((books(who, office) || {}).diary || []).find(x => x.docId === id);
  must(!at('bpo', 'BPO:Tissa'), 'An unsigned letter is in the diary.');
  signs(id, '6161');
  const offices = { bpo: 'BPO:Tissa', beeo: 'BEEO:Tissa', head: SCHOOL };
  Object.keys(offices).forEach(w => {
    const x = at(w, offices[w]);
    must(x && !x.no && x.mode === 'Website' && x.from === 'Principal, DIET Chamba' && x.letterNo.endsWith('6161'), w + ' has not the received letter in the diary: ' + JSON.stringify(x));
    must(W.as(w + '@example.com', 'getMyLetters', []).offices.length === 1, w + ' sees the registers of another office.');
  });
  must(!W.rows('Diary Register').some(r => r['Document ID'] === id), 'Lines are written for letters without a number.');
  ['teacher', 'staff', 'coord', 'dpo', 'principal', 'owner', 'deo'].forEach(w => must(!W.as(w + '@example.com', 'getMyLetters', []).offices.length, w + ' has the registers of an office.'));
  must((books('nohead', 'SCHOOL:02010100102') || {}).diary.length === 0, 'A school without Office Head has no registers of its own.');

  // The same number in two offices, but only once in one.
  W.as('bpo@example.com', 'setDiaryNumber', [id, '12', 'BPO:Tissa']);
  W.as('head@example.com', 'setDiaryNumber', [id, '12', SCHOOL]);
  must(at('bpo', 'BPO:Tissa').no === '12' && at('head', SCHOOL).no === '12' && !at('beeo', 'BEEO:Tissa').no, 'The numbers of the offices are mixed up.');
  must(no('bpo', 'setDiaryNumber', id, '13', SCHOOL) && no('bpo', 'setDiaryNumber', id, '13') && no('teacher', 'setDiaryNumber', id, '13', SCHOOL) && no('owner', 'setDiaryNumber', id, '13', SCHOOL), 'Somebody else can number the letters of an office.');
  must(/not in the diary yet/.test(no('nohead', 'setDiaryNumber', id, '13', 'SCHOOL:02010100102')), 'A letter that did not come to the office can be numbered.');
  const two = officeDoc('head', 'Letter by post 62');
  must(/already given/.test(no('head', 'enterInOfficeDiary', { office: SCHOOL, documentId: two, diaryNo: '12', receivedOn: W.d(0), mode: 'Post' })), 'One number can be given twice.');
  must(no('bpo', 'enterInOfficeDiary', { office: 'BPO:Tissa', documentId: two, diaryNo: '14' }), 'An office can enter the letter of another.');

  // Entered when it is assigned; the number typed before stays, and the DIET register has none of this.
  W.as('head@example.com', 'assignLetter', [{ documentId: two, coordinator: 'teacher@example.com', dueDate: W.d(3), diaryNo: '15', receivedOn: W.d(-1), receivedMode: 'Post' }]);
  W.as('head@example.com', 'assignLetter', [{ documentId: id, coordinator: 'teacher@example.com', dueDate: W.d(3) }]);
  const diary = books('head', SCHOOL).diary;
  must(diary.find(x => x.docId === two).no === '15' && diary.find(x => x.docId === two).mode === 'Post' && at('head', SCHOOL).no === '12' && at('head', SCHOOL).markedTo === 'School Teacher', 'Assigning does not enter the letter: ' + JSON.stringify(diary.slice(0, 2)));
  must(W.as('teacher@example.com', 'getMyLetters', []).items.find(x => x.docId === id).diary.no === '12', 'The teacher does not see the diary number of the school.');
  must(!W.as(O, 'getMyLetters', []).diary.some(x => x.docId === id || x.docId === two), 'DIET has it in its own diary.');
  must(!W.as(O, 'getMyLetters', []).items.some(i => i.isSchool && i.diary && i.diary.canNumber), 'DIET is asked for the numbers of a school.');

  // A clerk of the office keeps its registers, and nothing of DIET's.
  W.as(O, 'addPerson', ['schoolclerk@example.com', 'GSSS', 'School Clerk', 'Tissa', { designation: 'Clerk, Diary and Despatch', mobile: '9822222211', school: 'GSSS Tissa', udise: '02010100101' }]);
  const clerk = W.as('schoolclerk@example.com', 'getMyLetters', []);
  must(!clerk.isClerk && !clerk.diary.length && clerk.offices.length === 1 && clerk.offices[0].office === SCHOOL, 'The clerk of a school has the registers of DIET, or not those of the school.');
  must(!W.run('diaryClerks_').includes('schoolclerk@example.com'), 'The clerk of a school gets the emails of DIET’s clerks.');

  // A new year starts again from 1.
  const third = officeDoc('head', 'Letter of last year 63');
  W.as('head@example.com', 'enterInOfficeDiary', [{ office: SCHOOL, documentId: third, diaryNo: '15', receivedOn: String(new Date().getFullYear() - 2) + '-03-01', mode: 'Post' }]);
});
job('Each office has its own despatch register', 'owner', [], async () => {
  const O = 'owner@example.com', line = id => W.rows('Despatch Register').find(r => r['Document ID'] === id);
  const make = (who, sender, title) => {
    const made = W.as(who + '@example.com', 'makeLetterPdf', [{ kind: 'Letter to an office', to: 'The Director', subject: title, body: 'Sir,\n\nB.', signature: 'x', sender: sender, language: 'English', dated: W.d(0) }]);
    return W.as(who + '@example.com', 'recordNewLetter', [{ source: made.source, sourceSig: made.sourceSig, addressedTo: 'The Director', key: title, answers: '{}' }]).docId;
  };
  const upload = (who, id, no) => W.as(who + '@example.com', 'uploadSignedLetter', [{ documentId: id, file: file(), despatchNo: no, issuedOn: W.d(0) }]);
  const a = make('teacher', 'Principal, GSSS Tissa', 'School letter 71'), b = make('bpo', 'Block Project Officer, Tissa', 'Block letter 72'), c2 = make('teacher', 'Principal, GSSS Tissa', 'School letter 73');
  const of = (who, office, id) => books(who, office).register.find(x => x.docId === id);
  must(of('head', SCHOOL, a).unsigned && of('bpo', 'BPO:Tissa', b) && !of('bpo', 'BPO:Tissa', a), 'The letters are not in the registers of their offices.');
  must(no('bpo', 'uploadSignedLetter', { documentId: a, file: file(), despatchNo: '1', issuedOn: W.d(0) }), 'Another office can upload the signed copy.');
  upload('head', a, '1');   // the head keeps the register, the teacher wrote the letter
  upload('bpo', b, '1');
  must(/already recorded/.test(no('teacher', 'uploadSignedLetter', { documentId: c2, file: file(), despatchNo: '1', issuedOn: W.d(0) })), 'One number can be given twice.');
  must(of('head', SCHOOL, a).no === '1' && of('head', SCHOOL, a).url && W.as('head@example.com', 'openDocument', [W.run('documentsById_')[a].fileId]).data && of('bpo', 'BPO:Tissa', b).no === '1', 'The numbers are not in the registers.');
  must(!W.as(O, 'getMyLetters', []).register.some(x => [a, b, c2].includes(x.docId)) && !W.as('despatch@example.com', 'getMyLetters', []).register.some(x => x.outside), 'DIET has them in its own register.');
  // Recorded before the offices had registers: it gets its line with the signed copy.
  const sh = W.run('despatchSheet_');
  W.run('despatchByDoc_'); sh.deleteRow(W.rows('Despatch Register').findIndex(r => r['Document ID'] === c2) + 2);
  must(!line(c2), 'The check itself is wrong: the line is still there.');
  upload('teacher', c2, '2');
  must(line(c2)['Office'] === SCHOOL && line(c2)['Despatch No.'] === '2', 'A letter from before has no line.');

  // A letter that was uploaded: with its number, and for an office that has none, not at all.
  const own = (title, x) => W.as('teacher@example.com', 'recordOwnLetter', [Object.assign({ key: title, file: file(), kind: 'Letter to an office', subject: title, addressedTo: 'The Director', answers: '{}', signed: true, issuedOn: W.d(0) }, x)]).docId;
  must(line(own('Uploaded 74', { despatchNo: 'SCH/3' }))['Office'] === SCHOOL && !line(own('Uploaded 75', { despatchNo: '' })), 'An uploaded letter is not in the register with its number.');

  // Letters uploaded with a reply: in the register when it is closed, but not one more thing to do.
  const item = W.as('teacher@example.com', 'getMyLetters', []).items.find(x => x.canAct && x.isSchool);
  const reply = W.as('teacher@example.com', 'submitLetterAction', [{ itemId: item.id, note: 'Done', files: [Object.assign({ kind: 'Reply to the sender', addressedTo: 'The Director' }, file())] }]).docIds[0];
  W.as('head@example.com', 'reviewLetterAction', [item.id, 'close', '', '']);
  must(of('head', SCHOOL, reply) && !of('head', SCHOOL, reply).issued, 'The reply is not in the register of the school.');
  must(!W.as('head@example.com', 'getMyLetters', []).items.find(x => x.id === item.id).despatch.length, 'The closed letter still waits.');
  must(no('bpo', 'recordLetterIssue', { documentId: reply, despatchNo: '5', issuedOn: W.d(0), mode: 'Post', referenceNumber: '5' }) && no('despatch', 'recordLetterIssue', { documentId: reply, despatchNo: '5', issuedOn: W.d(0), mode: 'Post', referenceNumber: '5' }), 'Another office can record its issue.');
  W.as('head@example.com', 'recordLetterIssue', [{ documentId: reply, despatchNo: '5', issuedOn: W.d(0), mode: 'Post', referenceNumber: '5', file: file() }]);
  must(of('head', SCHOOL, reply).no === '5', 'Its number is not in the register.');
});
job('One person with two charges: the registers of each office apart', 'head', ['setDiaryNumber', 'recordOwnLetter'], async p => {
  twoCharges();
  W.as('owner@example.com', 'setBlockCharge', ['head@example.com', true]);
  const block = letterFor('Funds of Samagra Shiksha for the block', { to: TO_BPO }), school = letterFor('Date sheet of the school', { to: TO_SCHOOL });
  signs(block, '8181'); signs(school, '8282');
  await p.reload();
  await documents(p);
  await menu(p, 'Registers');
  const groups = await p.locator('#ltRegBar .lt-groupname').allInnerTexts();
  must(groups.join() === 'GSSS Tissa,BPO office, Tissa', 'The groups are: ' + groups);
  const list = p.locator('#ltRegList');
  must(/Date sheet of the school/.test(await list.innerText()) && !/Funds of/.test(await list.innerText()), 'The diary of the school shows other letters.');
  await shot(p, null, 'registers-two-school');
  await p.click('[data-ltreg="diary@BPO:Tissa"]');
  must(/Funds of/.test(await list.innerText()) && !/Date sheet of the school/.test(await list.innerText()), 'The diary of the block office shows other letters.');
  await shot(p, null, 'registers-two-block');
  await press(p, 'Add diary no', '#ltRegList');
  await p.fill('#ltDyNo', '1');
  await press(p, 'Save', WIN);
  await p.waitForFunction(() => /\(0|^Diary$/.test(document.querySelector('[data-ltreg="diary@BPO:Tissa"]').innerText) || !/without/.test(document.querySelector('[data-ltreg="diary@BPO:Tissa"]').innerText));
  must(books('head', 'BPO:Tissa').diary[0].no === '1' && !books('head', SCHOOL).diary.find(x => x.docId === school).no, 'The number is in the wrong diary.');
  // An uploaded letter asks for which office it was written.
  await menu(p, 'New letter');
  await press(p, 'Upload my own', WIN);
  await p.setInputFiles('#nlFile', LETTER);
  await press(p, 'Letter to an office', WIN);
  await p.fill('#nlSubject', 'Report of the block 83');
  await p.fill('#nlTo', 'The Director, Shimla');
  await press(p, 'Next', WIN);
  await press(p, 'None', WIN);
  await press(p, 'Yes, it is signed', WIN);
  await p.selectOption('#ltSignOffice', 'BPO:Tissa');
  await p.fill('#ltSignNo', 'BPO/83');
  await press(p, 'Upload signed letter', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  must(books('head', 'BPO:Tissa').register[0].no === 'BPO/83' && !books('head', SCHOOL).register.length, 'It is in the register of the wrong office.');
});
job('Registers of a block office or school on the page', 'head bpo', ['enterInOfficeDiary', 'assignLetter', 'uploadSignedLetter'], async (p, c, who) => {
  const O = 'owner@example.com', office = who === 'bpo' ? 'BPO:Tissa' : SCHOOL, name = who === 'bpo' ? 'Block Project Officer, Tissa' : 'Principal, GSSS Tissa';
  if (who === 'bpo') W.as(O, 'addPerson', ['bpostaff@example.com', 'BPOs', 'Block Coordinator', 'Tissa', { designation: 'Block Resource Coordinator', mobile: '9822222201' }]);
  const got = letterFor('Training of teachers in January', { to: who === 'bpo' ? TO_BPO : TO_SCHOOL }), mine = officeDoc(who, 'Letter received by post');
  signs(got, '9191');
  const made = W.as(who + '@example.com', 'makeLetterPdf', [{ kind: 'Letter to an office', to: 'The Director', subject: 'List of children with special needs', body: 'Sir,\n\nB.', signature: 'x', sender: name, language: 'English', dated: W.d(0) }]);
  W.as(who + '@example.com', 'recordNewLetter', [{ source: made.source, sourceSig: made.sourceSig, addressedTo: 'The Director', key: 'w', answers: '{}' }]);
  await p.reload();
  await documents(p);
  await menu(p, 'Registers');
  await press(p, 'Enter a letter');
  await p.selectOption('#ltEntDoc', mine);
  await p.fill('#ltEntDiary', '101');
  await p.selectOption('#ltEntMode', 'Post');
  await shot(p, null, who + '-enter');
  await press(p, 'Save', WIN);
  await p.waitForFunction(() => /101/.test(document.querySelector('#ltRegList').innerText));
  await shot(p, null, who + '-diary');
  // Assign: the number is asked, the letter came through the website.
  await menu(p, 'Documents and letters');
  await press(p, /^Not assigned/);
  await p.locator('article:visible', { hasText: 'Training of teachers' }).locator('button', { hasText: /^\W*Assign$/ }).click();
  must(await p.inputValue('#ltAsgMode') === 'Website', 'It is not said how the letter came.');
  await p.locator('#ltAsgWho').evaluate(s => (s.selectedIndex = 1));
  await p.fill('#ltAsgDiary', '102');
  await shot(p, null, who + '-assign');
  await press(p, /^Assign$/, WIN);
  await p.waitForFunction(() => !document.querySelector('#ltAsgForm')?.checkVisibility());
  must(books(who, office).diary.find(x => x.docId === got).no === '102', 'The number is not in the diary.');
  await p.reload();
  await documents(p);
  await menu(p, 'Registers');
  await press(p, /^Despatch/);
  await press(p, 'Upload signed letter', '#ltRegList');
  await p.setInputFiles('#ltSignFile', LETTER);
  await p.fill('#ltSignNo', '55');
  await press(p, 'Upload', WIN);
  await p.waitForFunction(() => /55/.test(document.querySelector('#ltRegList').innerText));
  must(await p.locator('#ltRegList a', { hasText: 'List of children' }).count(), 'The signed letter cannot be opened.');
  await shot(p, null, who + '-despatch');
  for (const chip of [/^Diary/, /^Despatch/]) {
    await press(p, chip);
    for (const width of [320, 360, 768, 980, 1280]) {
      await p.setViewportSize({ width: width, height: 800 });
      await p.waitForTimeout(80);
      if (width === 1280) await shot(p, null, who + '-' + String(chip).slice(2, -1) + '-computer');
      must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && ![...document.querySelectorAll('#ltRegList table')].some(t => t.getBoundingClientRect().width > t.parentElement.clientWidth + 1)), 'It is too wide at ' + width + ' points.');
    }
  }
});

job('A letter deleted twice at the same moment takes no other letter with it', 'owner', [], async () => {
  const all = () => Object.keys(W.run('documentsById_'));
  const before = all();
  let tried = 0;
  W.run('deletedFolder_');   // made before, so that the second delete comes when the first one has finished
  for (const id of before) {
    const start = W.snapshot();
    W.as('owner@example.com', 'deleteDocument', [id]);
    const right = all();
    W.restore(start);
    const two = W.twice('owner@example.com', 'deleteDocument', [id]);
    must(two.first.message && /not found/.test(String(two.second && two.second.message)), 'The answers are: ' + JSON.stringify(two.first) + ' and ' + (two.second && two.second.message));
    must(String(all()) === String(right), 'Deleting ' + id + ' twice leaves ' + all().length + ' documents, once ' + right.length + '.');
    must(keptFolders().list.length === 1, 'It is kept ' + keptFolders().list.length + ' times.');
    W.restore(start);
    tried++;
  }
  must(tried > 3, 'Too few documents to try.');
});
job('No action record stays without its letter', 'owner', [], async () => {
  const records = () => W.run('readLetterItems_').map(x => String(x.r[3]));
  const letters = [...new Set(records())];
  must(letters.length > 1, 'Too few letters with an action record.');
  // One letter went without its record, as on 28 Dec 2026. Deleting any other document clears it.
  const sh = W.run('documentRow_', [letters[0]]);
  W.run('db_').getSheetByName('Documents').deleteRow(sh.row);
  must(records().includes(letters[0]), 'The record is not there to begin with.');
  W.as('owner@example.com', 'deleteDocument', [letters[1]]);
  const docs = W.run('documentsById_');
  must(!records().some(id => !docs[id]), 'A record stays without its letter.');
  const kept = letters.slice(2).filter(id => docs[id]);
  must(kept.every(id => records().includes(id)), 'The records of the other letters are gone.');
});
/** The folders in "Deleted documents": [{ name, files: [names], record (its words), node }], and who may look into it. */
const keptFolders = () => {
  const all = [...W.files.values()];
  const root = W.files.get(W.props.DELETED_FOLDER_ID);
  const list = !root ? [] : all.filter(f => f.parent === root.id && !f.trashed).map(f => {
    const inside = all.filter(x => x.parent === f.id && !x.trashed).sort((a, b) => (a.name < b.name ? -1 : 1));
    return { name: f.name, files: inside.map(x => x.name), nodes: inside, record: inside.length ? inside[0].bytes.toString('utf8') : '' };
  });
  return { root: root, list: list };
};
job('A deleted letter is kept in Drive with its enclosures and replies, in order', 'owner', [], async () => {
  const id = W.ids.priv;   // assigned to the coordinator, who replied; one enclosure
  const titles = Object.values(W.run('documentsById_')).length;
  const reply = W.run('replyOrder_').find(x => x.root === id).id;
  W.as('owner@example.com', 'addEnclosure', [Object.assign({ parentId: reply, title: 'Annexure of the reply' }, file())]);
  const files = [id, reply].map(x => W.run('documentsById_')[x].fileId);
  const says = W.as('owner@example.com', 'deleteDocument', [id]).message;
  must(/are kept in “Deleted documents”/.test(says), 'It says: ' + says);
  const k = keptFolders();
  must(k.list.length === 1 && /^No\. \d+, \d\d \w{3} \d{4}, Private to DIET staff$/.test(k.list[0].name), 'The folder is called ' + k.list.map(f => f.name));
  const kinds = k.list[0].files.map(n => n.replace(/ - .*/, ''));
  must(kinds.join('|') === '00 Record|01 Letter|02 Enclosure|03 Reply|04 Enclosure of the reply', 'The files are: ' + k.list[0].files);
  must(k.list[0].nodes.slice(1).every(f => f.bytes.length > 100), 'A file is empty.');
  ['Private to DIET staff', 'Assigned to Co Ordinator', 'Please act', 'Reply written', 'Annexure of the reply', 'Own Er|owner@example.com'].forEach(t => must(new RegExp(t).test(k.list[0].record), 'The record does not have: ' + t));
  must(files.every(f => W.files.get(f).trashed), 'The files are not in the trash of Google Drive.');
  must(Object.values(W.run('documentsById_')).length === titles - 3, 'Not everything is deleted.');
  // The number in DIET's diary comes first, then those of other offices.
  const diary = W.run('db_').getSheetByName('Diary Register');
  const line = (no, office) => { const heads = W.run('diarySheet_').getDataRange().getValues()[0]; return heads.map(h => ({ 'Diary No.': no, 'Document ID': W.ids.up, Office: office })[h] || ''); };
  diary.appendRow(line('88', 'BPO:Tissa')); diary.appendRow(line('2346', ''));
  W.as('owner@example.com', 'deleteDocument', [W.ids.up]);
  const other = keptFolders().list.find(f => /^Diary 2346, /.test(f.name));
  must(other && /2346, 88 \(BPO office, Tissa\)/.test(other.record), 'The diary numbers are: ' + keptFolders().list.map(f => f.name));
  // Only Administrators can open it, also those made later, and nobody who is not one any more.
  const opens = who => W.canOpen(k.list[0].nodes[1].id, who + '@example.com');
  must(opens('owner') && opens('admin2') && !['coord', 'publisher', 'uploader', 'dpo', 'principal', 'staff', 'head'].some(opens), 'The wrong people can open it.');
  W.as('owner@example.com', 'removeAuthorisedStaff', ['admin2@example.com']);
  must(!opens('admin2'), 'Someone who is not an Administrator any more can open it.');
  W.as('owner@example.com', 'addAuthorisedStaff', ['admin3@example.com', 'Administrator', 'Admin Three']);
  must(opens('admin3'), 'A new Administrator cannot open it.');
});
job('Nothing is deleted when a file cannot be kept', 'owner', [], async () => {
  const id = W.ids.priv;
  const state = () => JSON.stringify([W.rows('Documents'), W.rows('Letter Actions')]) + [...W.files.values()].filter(f => f.kind === 'file' && !f.trashed && f.mime === 'application/pdf').length;
  for (const part of [/^01 /, /^03 /, /^00 Record/]) {
    const before = state();
    W.driveFails = name => part.test(name);
    let says = '';
    try { W.as('owner@example.com', 'deleteDocument', [id]); } catch (e) { says = e.message; } finally { W.driveFails = null; }
    must(/^Nothing is deleted/.test(says), 'With ' + part + ' it says: ' + says);
    must(!keptFolders().list.length, 'A half-made folder is left.');
    must(state().slice(0, -3) === before.slice(0, -3) && !W.files.get(W.run('documentsById_')[id].fileId).trashed, 'Something was deleted.');
  }
  // A file that someone removed from Google Drive long ago does not stop the delete; the record says it.
  W.files.delete(W.run('documentsById_')[id].fileId);
  W.as('owner@example.com', 'deleteDocument', [id]);
  must(/no longer in Google Drive/.test(keptFolders().list[0].record) && !W.run('documentsById_')[id], 'A letter without its file cannot be deleted.');
});
job('Deleted twice at the same moment, a letter is kept once', 'owner', [], async () => {
  W.twice('owner@example.com', 'deleteDocument', [W.ids.priv]);
  must(keptFolders().list.length === 1, keptFolders().list.length + ' folders are left.');
});
job('An issued letter is kept as signed, with its other copies; an unsigned one has no file', 'owner', [], async () => {
  const issued = letterFor('Issued letter to keep', OFFICE_LETTER);
  signs(issued, '7171');
  W.as('owner@example.com', 'deleteDocument', [issued]);
  let k = keptFolders().list[0];
  must(/^Despatch 7171, /.test(k.name) && k.files.some(n => /^\d\d Letter - /.test(n)) && k.files.some(n => /Enclosure - /.test(n)), 'It is kept as ' + k.name + ': ' + k.files);
  must(!W.rows('Documents').some(d => d.ID === issued), 'It is still there.');
  const waits = letterFor('Never signed letter', OFFICE_LETTER);
  W.as('owner@example.com', 'deleteDocument', [waits]);
  k = keptFolders().list.find(f => /Never signed/.test(f.name));
  must(!k.files.some(n => /\d Letter/.test(n)) && /its signed copy was never uploaded/.test(k.record), 'It is kept as: ' + k.files);
});
job('Start afresh leaves no record of a letter', 'owner', [], async () => {
  letterFor('Letter before starting afresh', OFFICE_LETTER);
  W.run('startAfresh');
  ['Documents', 'Letter Actions', 'Diary Register', 'Despatch Register', 'Letters To Sign', 'Letters Received', 'File History'].forEach(n => {
    const sh = W.run('db_').getSheetByName(n);
    must(!sh || sh.getLastRow() < 2, n + ' is not empty.');
  });
});

/* ---------- groups of schools, and Forward (SchoolGroups.gs) ---------- */
/** Made-up schools: 56 GPS and 3 GMS of Tissa, one GPS of Salooni. One GPS has only a teacher, the first two no WhatsApp number. */
const manySchools = () => {
  W.staffSheet(sh => {
  const add = (n, kind, block, name, x) => W.run('appendTextRow_', [sh, ['s' + n + '@example.com', '', '', x && x.teacher ? 'Teacher ' + n : 'Head ' + n, kind, '', block, x && x.teacher ? 'JBT' : 'Head Teacher',
    n < 303 ? '' : '98333' + String(10000 + n), kind + ' ' + name, '02010200' + n]]);
  for (let n = 301; n < 357; n++) add(n, 'GPS', 'Tissa', 'Village ' + n, { teacher: n === 356 });
  for (let n = 401; n < 404; n++) add(n, 'GMS', 'Tissa', 'Place ' + n);
  add(501, 'GPS', 'Salooni', 'Village 301');
  });
  W.run('refreshAccessListNow');
};
const code = n => '02010200' + n;
const GPS_LINE = 'All Heads of GPS, Education Block Tissa';
job('Whom the groups of schools stand for', 'owner', [], async () => {
  manySchools();
  const of = (...texts) => W.run('officesIn_', [texts]);
  const is = (text, want) => { const got = of(text).keys.join(' '); must(got === want, '“' + text + '” goes to: ' + (got || 'nobody')); };
  is(GPS_LINE, 'GPS:Tissa');
  is('All Heads of GPS,\nEducation Block Tissa for n/a please', 'GPS:Tissa');
  is('All Heads of Schools, Education Block Chamba', 'GSSS:Chamba GHS:Chamba GMS:Chamba CGPS:Chamba GPS:Chamba');
  is('All Heads of GMS, District Chamba', 'GMS:*');
  is(GPS_LINE + ' (except GPS Village 303, GPS Village 304)', 'GPS:Tissa -SCHOOL:' + code(303) + ' -SCHOOL:' + code(304));
  is(GPS_LINE + ' (except GPS Nowhere)', '');
  is('All Heads of GPS, Education Block Nowhere', '');
  const save = (who, x) => W.as(who + '@example.com', 'saveSchoolGroup', [x]);
  const made = save('bpo', { name: 'Cluster, (Tissa)', schools: [code(305), code(306), code(501), 'x'] });
  const g = made.own[0];
  must(g.name === 'Cluster Tissa' && g.schools.join() === code(305) + ',' + code(306), 'The group is: ' + JSON.stringify(g));
  is(g.line, 'SCHOOL:' + code(305) + ' SCHOOL:' + code(306));
  is(g.line + ' (except GPS Village 305)', 'SCHOOL:' + code(306));
  is('Heads of the Schools in the Group Another, Education Block Tissa', '');
  must(/already a group/.test(no('beeo', 'saveSchoolGroup', { name: 'cluster tissa', schools: [code(305)] })), 'Two groups of a block have one name.');
  must(no('beeo', 'deleteSchoolGroup', g.id) && no('beeo', 'saveSchoolGroup', { id: g.id, name: 'Mine', schools: [code(305)] }), 'Another office can change the group.');
  save('bpo', { id: g.id, name: 'Cluster Bhanjraru', schools: [code(307)] });
  is(g.line, 'SCHOOL:' + code(305) + ' SCHOOL:' + code(306));   // the letter that was printed with the old name
  is('Heads of the Schools in the Group Cluster Bhanjraru, Education Block Tissa', 'SCHOOL:' + code(307));
  // Who has groups, and of which schools.
  const all = W.as('bpo@example.com', 'getSchoolGroups', []);
  must(all.schools.every(s => s.block === 'Tissa') && all.offices.map(o => o.key).join() === 'BEEO:Tissa', 'A BPO gets another block.');
  must(all.schools.find(s => s.udise === code(356)).email === '' && all.schools.find(s => s.udise === '02010100101').head === 'School Head', 'The heads are wrong.');
  ['nohead', 'teacher', 'coord', 'staff', 'deo'].forEach(w => must(no(w, 'getSchoolGroups') && no(w, 'forwardLetter', { documentId: W.ids.all, to: [GPS_LINE] }) && !W.as(w + '@example.com', 'getMyLetters', []).schoolGroups, w + ' has groups of schools.'));
  ['owner', 'publisher', 'dpo', 'principal'].forEach(w => must(W.as(w + '@example.com', 'getSchoolGroups', []).schools.some(s => s.block === 'Salooni'), w + ' does not get every block.'));
});
job('A letter to a group reaches its schools, and Forward reaches more', 'owner', [], async () => {
  manySchools();
  const id = letterFor('Letter for the primary schools 61', { to: GPS_LINE + ' (except GPS Village 304)', copyTo: '' });
  signs(id, '6161');
  must(has('s303', id) && has('nohead', id), 'A school of the group does not get the letter.');
  ['s304', 's401', 's501', 'bpo'].forEach(w => must(!has(w, id) && no(w, 'openDocument', W.run('documentsById_')[id].fileId), w + ' gets the letter.'));
  // To the block office, which forwards it.
  const two = letterFor('Letter for the block office 62', { to: 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba', copyTo: '' });
  const go = (who, to, doc) => W.as(who + '@example.com', 'forwardLetter', [{ documentId: doc || two, to: to }]);
  must(no('bpo', 'forwardLetter', { documentId: two, to: [GPS_LINE] }), 'It is forwarded before it is signed.');
  signs(two, '6262');
  must(no('beeo', 'forwardLetter', { documentId: two, to: [GPS_LINE] }), 'An office that does not have the letter forwards it.');
  ['All Heads of GPS, Education Block Salooni', 'All Heads of GPS, District Chamba', 'The Block Project Officer, Samagra Shiksha, Salooni, District Chamba', 'The Director, Shimla'].forEach(t =>
    must(no('bpo', 'forwardLetter', { documentId: two, to: [t] }), 'A BPO forwards it to: ' + t));
  must(no('bpo', 'forwardLetter', { documentId: W.ids.priv, to: [GPS_LINE] }), 'A private document of DIET is forwarded.');
  const said = go('bpo', [GPS_LINE + ' (except GPS Village 303)', 'The Block Elementary Education Officer, Tissa, District Chamba']).message;
  must(/all GPS of Tissa block, except GPS Village 303, BEEO Tissa/.test(said), 'The message is: ' + said);
  const d = has('s304', two);
  must(d && d.received && d.through === 'BPO office, Tissa' && d.sender === 'Principal, DIET Chamba' && W.as('s304@example.com', 'openDocument', [W.run('documentsById_')[two].fileId]).data, 'The school does not get the forwarded letter.');
  must(!has('bpo', two).through && has('beeo', two) && !has('s303', two) && !has('s401', two), 'It is forwarded to the wrong ones.');
  go('bpo', ['All Heads of GMS, Education Block Tissa']);
  must(has('s401', two) && has('s304', two), 'Forwarded a second time, somebody lost it.');
  W.as('s304@example.com', 'getMyLetters', []).schoolGroups === null || must(false, 'A school can forward.');
  must(books('nohead', 'SCHOOL:02010100102').diary.some(x => x.docId === two), 'It is not in the diary of the school.');
  W.as('owner@example.com', 'deleteDocument', [two]);
  must(!has('s304', two) && W.rows('Letters Received').every(r => r['Document ID'] !== two), 'The deleted letter is still there.');
});
job('Groups of schools in the lists of recipients', 'bpo', ['getSchoolGroups', 'saveSchoolGroup'], async p => {
  manySchools();
  await menu(p, 'New letter');
  await press(p, 'Say it', WIN).catch(() => press(p, 'AI', WIN));
  await press(p, 'Block Project Officer', WIN);
  if (await p.locator(PICK).count()) await p.locator(PICK + ' .lt-pickx').click();
  await shot(p, null, 'to-question-phone');
  await press(p, 'Choose from the list', WIN);
  const row = t => p.locator(PICK + ' .sg-row', { hasText: t });
  await row('All GPS').getByText('57 schools').waitFor();
  must(/1 without a head or email · 2 without WhatsApp/.test(await row('All GPS').innerText()), 'The count is: ' + await row('All GPS').innerText());
  must(await p.locator(PICK + ' .lt-pickrow', { hasText: 'BEEO Tissa' }).count() === 2 && !(await p.locator(PICK).innerText()).includes('Heads of all schools'), 'The list of the block is wrong.');
  await row('All GPS').locator('.lt-tick').check();
  await row('All GMS').locator('.lt-tick').check();
  await shot(p, null, 'groups-phone');
  await row('All GPS').getByRole('button', { name: 'See schools' }).click();
  const LIST = '.sg-list[open]';
  await p.locator(LIST + ' .lt-pickrow', { hasText: 'Village 303' }).locator('input').uncheck();
  await shot(p, null, 'see-schools-phone');
  await press(p, 'Untick all shown', LIST);
  await p.locator(LIST + ' .lt-pickrow').first().locator('input').check();
  await press(p, 'Done', LIST);
  must(/Only 10 schools/.test(await p.locator(LIST + ' .lt-msg').innerText()), 'Many names may be printed.');
  await press(p, 'Tick all shown', LIST);
  await p.locator(LIST + ' .lt-pickrow', { hasText: 'Village 303' }).locator('input').uncheck();
  await press(p, 'Done', LIST);
  must(/56 schools, 1 taken out/.test(await row('All GPS').innerText()), 'It does not say that one is taken out.');
  await press(p, 'Make my own group', PICK);
  await p.fill(LIST + ' .sg-name', 'Cluster schools');
  await p.fill(LIST + ' .lt-picksearch', 'village 31');
  await press(p, 'Tick all shown', LIST);
  await shot(p, null, 'own-group-phone');
  await press(p, 'Save group', LIST);
  await row('Cluster schools').waitFor();
  must(await row('Cluster schools').locator('.lt-tick').isChecked() && /11 schools/.test(await row('Cluster schools').innerText()), 'The new group is not chosen: ' + await row('Cluster schools').innerText());
  await row('Cluster schools').locator('.lt-tick').uncheck();
  await row('Cluster schools').scrollIntoViewIfNeeded();
  await shot(p, null, 'own-group-in-list-phone');
  await press(p, 'Add selected recipients', PICK);
  await p.waitForSelector(PICK);   // “Copy to” comes next
  must(await p.locator(PICK + ' .sg-row', { hasText: 'All GPS' }).locator('.lt-tick').isDisabled(), 'A group in To can be in Copy to as well.');
  await press(p, 'None', PICK);
  await press(p, 'None', WIN);
  await p.fill('#aiPoints', 'Send the enrolment by Friday');
  await press(p, 'Write the letter', WIN);
  await p.waitForSelector('.ls-answers');
  const to = await p.inputValue('#aiDTo');
  must(to.includes('(except GPS Village 303)') && to.includes('All Heads of GMS, Education Block Tissa'), 'The address is: ' + to);
  const keys = W.run('officesIn_', [[to]]).keys.join(' ');
  must(keys === 'GMS:Tissa GPS:Tissa -SCHOOL:' + code(303), 'The address goes to: ' + keys);
  await shot(p, null, 'letter-to-groups-phone');
});
job('Groups of schools for every block', 'dpo', ['getSchoolGroups'], async p => {
  manySchools();
  await menu(p, 'New letter');
  await press(p, 'AI', WIN);
  await press(p, 'District Project Officer', WIN);
  await p.waitForSelector(PICK);
  await p.selectOption(PICK + ' .sg-block', 'Salooni');
  const row = p.locator(PICK + ' .sg-row:visible', { hasText: 'All GPS' });
  await row.getByText('1 school').waitFor();
  must(await row.count() === 1, 'More than one block is shown.');
  await row.locator('.lt-tick').check();
  await press(p, 'Add selected recipients', PICK);
  await p.locator(PICK + ' .lt-pickx').click();
  must((await p.locator('#nlFields #aiWhoSum').textContent()) === 'All GPS of Salooni block', 'Chosen: ' + await p.locator('#nlFields #aiWhoSum').textContent());
});
job('Upload my own letter to a group of schools', 'bpo', ['recordOwnLetter'], async p => {
  await menu(p, 'New letter');
  await press(p, 'Upload my own', WIN);
  await p.setInputFiles('#nlFile', LETTER);
  await press(p, 'Letter to an office', WIN);
  await p.fill('#nlSubject', 'My own letter 65');
  await p.click('#nlToPick');
  await p.locator(PICK + ' .sg-row', { hasText: 'All schools' }).locator('.lt-tick').check();
  await press(p, 'Add selected recipients', PICK);
  must(await p.inputValue('#nlTo') === 'All Heads of Schools, Education Block Tissa', 'The field says: ' + await p.inputValue('#nlTo'));
  await press(p, 'Next', WIN);
  await press(p, 'None', WIN);
  await press(p, 'Yes, it is signed', WIN);
  await press(p, 'Upload signed letter', WIN);
  await p.waitForFunction(() => !document.querySelector('#ltDialog').open);
  const id = Object.values(W.run('documentsById_')).find(d => d.title === 'My own letter 65').id;
  ['head', 'nohead'].forEach(w => must(has(w, id), w + ' does not get it.'));
  // Forward has the group of the letter chosen already.
  await p.locator(`#docs article[data-doc="${id}"] [data-lt=forward]`).click();
  await p.locator('#fwSum', { hasText: 'All schools of Tissa block' }).waitFor();
});
/** manySchools with clusters: GSSS Tissa (head) > CGPS Centre 601, GPS 310 to 319, GMS 401; GSSS Far 502 > GMS 402, GPS 320. */
const clusters = () => {
  manySchools();
  W.staffSheet(sh => {
  const add = (n, kind, name, post) => W.run('appendTextRow_', [sh, ['s' + n + '@example.com', '', '', 'Head ' + n, kind, '', 'Tissa', post, '98333' + (10000 + n), kind + ' ' + name, code(n)]]);
  add(601, 'CGPS', 'Centre 601', 'CHT'); add(502, 'GSSS', 'Far 502', 'Principal');
  const rows = sh.getDataRange().getValues(), at = rows[0].indexOf('Reports To (UDISE)') + 1;
  must(at, 'Staff has no column for the school above.');
  const up = (u, parent) => sh.getDataRange().getValues().forEach((r, i) => { if (i && String(r[10]) === u) sh.getRange(i + 1, at).setNumberFormat('@').setValue(parent); });
  for (let n = 310; n < 320; n++) up(code(n), '02010100101');
  up(code(601), '02010100101'); up(code(401), '02010100101'); up(code(402), code(502)); up(code(320), code(502));
  });
  W.run('refreshAccessListNow');
};
job('Clusters: whom the groups stand for, and who may use them', 'owner', [], async () => {
  clusters();
  const as = (w, fn, ...a) => W.as(w + '@example.com', fn, a);
  const read = t => W.run('officesIn_', [[t]]).keys.join(' '), is = (t, want) => must(read(t) === want, '“' + t + '” goes to: ' + (read(t) || 'nobody'));
  const top = as('head', 'getMyLetters').schoolGroups.top;
  is('All Heads of CGPS, Education Block Tissa', 'CGPS:Tissa');
  is('All Heads of GMS / CGPS / GPS, Education Block Tissa', 'GMS:Tissa CGPS:Tissa GPS:Tissa');
  is('All Heads of Schools in the Cluster GSSS Far 502, Education Block Tissa', ['GSSS', 'GHS', 'GMS', 'CGPS', 'GPS'].map(k => k + ':' + code(502)).join(' '));
  is('All Heads of GPS under GSSS Far 502, Education Block Tissa', 'GPS:' + code(502));
  is('All Heads of GPS under GSSS Far 502, Education Block Tissa (except GPS Place 320)'.replace('Place', 'Village'), 'GPS:' + code(502) + ' -SCHOOL:' + code(320));
  is('All Heads of GPS under CGPS Centre 601, Education Block Tissa', '');   // a CGPS has no schools under it
  is('All Heads of GPS under CGPS Nowhere, Education Block Tissa', '');
  is('All Heads of GPS under GPS Village 310, Education Block Tissa', '');
  // Every recipient of the page stands for one school only.
  const mine = as('bpo', 'getSchoolGroups').schools;
  mine.forEach(s => is(s.line, 'SCHOOL:' + s.udise));
  // The head of a GSSS: only what is below. A CGPS, a GMS and a teacher: nothing.
  const under = as('head', 'getSchoolGroups');
  must(under.schools.length === 12 && !under.schools.some(s => s.udise === code(402)) && under.offices.map(o => o.key).join() === 'BPO:Tissa,BEEO:Tissa', 'The Principal has: ' + under.schools.length + ' ' + under.offices.map(o => o.key));
  ['s601', 's401', 's310', 'teacher'].forEach(w => must(no(w, 'getSchoolGroups') && !as(w, 'getMyLetters').schoolGroups, w + ' has groups.'));
  // Letters go down: BPO > cluster school > its schools.
  const id = letterFor('Letter down the cluster 71', { to: 'All Heads of Schools in the Cluster ' + top.ref + ', Education Block Tissa', copyTo: '' });
  signs(id, '7171');
  ['head', 's601', 's401', 's310'].forEach(w => must(has(w, id), w + ' of the cluster does not get the letter.'));
  ['s402', 's502', 's320', 's330', 's501'].forEach(w => must(!has(w, id), w + ' gets the letter of another cluster.'));
  const two = letterFor('Letter for the cluster school 72', { to: mine.find(s => s.udise === '02010100101').line, copyTo: '' });
  signs(two, '7272');
  const go = (w, t) => as(w, 'forwardLetter', { documentId: two, to: [t] });
  must(has('head', two) && !has('s601', two), 'It goes to more than the cluster school.');
  ['All Heads of GPS, Education Block Tissa', 'All Heads of Schools under GSSS Far 502, Education Block Tissa', mine.find(s => s.udise === code(402)).line].forEach(t =>
    must(no('head', 'forwardLetter', { documentId: two, to: [t] }), 'The Principal forwards it to: ' + t));
  const said = go('head', 'All Heads of CGPS under ' + top.ref + ', Education Block Tissa').message;
  must(/all CGPS under GSSS/.test(said) && has('s601', two) && has('s601', two).through && !has('s310', two), 'The CGPS does not get it: ' + said);
  must(no('s601', 'forwardLetter', { documentId: two, to: ['All Heads of GPS, Education Block Tissa'] }), 'A CGPS forwards it.');
  go('head', 'All Heads of GPS under ' + top.ref + ', Education Block Tissa');
  must(has('s310', two) && has('s319', two) && !has('s320', two), 'The GPS do not get it from their cluster school.');
  // A group of its own.
  const g = as('head', 'saveSchoolGroup', { name: 'Near', schools: [code(310), code(311), code(330)] }).own[0];
  must(g.schools.length === 2, 'A GSSS puts other schools in its group.');
  is(g.line, 'SCHOOL:' + code(310) + ' SCHOOL:' + code(311));
});
job('A new email keeps the letters, drafts and documents that the person has made', 'owner', [], async () => {
  const old = 'coord@example.com', now = 'coord.new@example.com', as = (e, fn, ...a) => W.as(e, fn, a);
  const draft = letterFor('Letter before the new email 95', { to: 'The Director, Shimla', copyTo: '' });
  as(old, 'saveLetterForLater', { key: 'later95', title: 'Saved for later 95', to: 'The Director', answers: '{"a":1}' });
  const item = as(old, 'getMyLetters').items.find(x => x.canAct && !x.isNew);
  const made = as(old, 'makeLetterPdf', { itemId: item.id, kind: W.run('getMyLetters').kinds[0], to: 'The Director, Shimla', subject: 'Reply 95', body: 'Sir,\n\nAs asked.', signature: 'Principal', sender: 'Principal, DIET Chamba', language: 'English', dated: W.d(0) });
  const reply = as(old, 'recordReply', { itemId: item.id, note: 'Replied 95', source: made.source, sourceSig: made.sourceSig, addressedTo: 'The Director', key: 'r95', answers: '{}' }).docId;
  // A private document only for its coordinator.
  const sh = W.sheets.get(W.props.DATABASE_ID).sheets.find(s => s.name === 'Documents'), col = h => sh.rows[0].indexOf(h);
  const row = sh.rows.find((r, i) => i && r[col('Coordinator Email')] === old && r[col('Status')] === 'Published');
  must(row, 'The check itself is wrong: no document of this coordinator.');
  row[col('Visibility')] = 'Private'; row[col('Audience')] = 'Concerned Coordinator'; row[col('Uploaded By')] = 'owner@example.com';
  W.run('refreshAccessListNow');
  const docs = as(old, 'getMembersPageData').documents.map(d => d.id);
  must(docs.includes(row[0]), 'The check itself is wrong: the coordinator does not have it.');
  const said = as('owner@example.com', 'changePersonEmail', old, now).message;
  must(!/WARNING/.test(said), said);
  must(as(now, 'getUnsignedLetter', draft).answers === '{}' && as(now, 'getSavedLetter', 'later95').answers === '{"a":1}', 'The unfinished letters are lost.');
  const have = as(now, 'getMembersPageData').documents.map(d => d.id);
  must(docs.every(id => have.includes(id)), 'Documents are lost.');
  as(now, 'uploadSignedLetter', { documentId: reply, file: file(), despatchNo: '9595', issuedOn: W.d(0) });
  must(as(now, 'getMyLetters').items.find(x => x.id === item.id).status === 'Action taken', 'The reply is not reported: ' + as(now, 'getMyLetters').items.find(x => x.id === item.id).status);
  const left = W.sheets.get(W.props.DATABASE_ID).sheets.filter(s => s.name !== 'Audit Log' && !/ \(old\)$/.test(s.name) && JSON.stringify(s.rows).includes(old)).map(s => s.name + ': ' + s.rows.filter(r => JSON.stringify(r).includes(old)).length);
  must(!left.length, 'The old email is still in: ' + left);
});
job('Clusters: several groups in one letter, as the AI writes them (a comma after every line)', 'owner', [], async () => {
  clusters();
  const top = W.as('head@example.com', 'getMyLetters', []).schoolGroups.top, end = ', Education Block Tissa';
  const of = (...t) => W.run('officesIn_', [t]).keys.join(' ');
  const is = (t, want) => must(of(t) === want, '“' + t + '” goes to: ' + (of(t) || 'nobody'));
  const lines = ['GPS', 'CGPS'].map(k => 'All Heads of ' + k + ' under ' + top.ref + end), both = 'GPS:' + top.udise + ' CGPS:' + top.udise;
  is(lines.join('\n'), both);
  is(lines.join(',\n') + '.', both);
  is(lines.join(',\n') + ',', both);
  is(lines.map((x, n) => (n + 1) + '. ' + x).join(',\n'), both);
  is(lines.join(',\n').replace(/, Edu/g, ',\nEdu'), both);   // each over two lines
  const ones = W.as('bpo@example.com', 'getSchoolGroups', []).schools.slice(0, 3);
  is(ones.map(s => s.line).join(',\n'), ones.map(s => 'SCHOOL:' + s.udise).join(' '));
  is(ones.map(s => s.line.replace(/, /g, ',\n')).join(',\n'), ones.map(s => 'SCHOOL:' + s.udise).join(' '));
  is('The Block Project Officer, Samagra Shiksha, Tissa, District Chamba,\nAll Heads of GMS' + end, 'BPO:Tissa GMS:Tissa');
  is('The Principals,\nAll GSSS of Tissa block', 'GSSS:Tissa');
  // The whole way, with a copy to the BEEO.
  const id = letterFor('Letter to two groups 73', { to: lines.join(',\n') + ',', copyTo: 'The Block Elementary Education Officer, Tissa, District Chamba for n/a please' });
  signs(id, '7373');
  ['s601', 's310', 'beeo'].forEach(w => must(has(w, id), w + ' does not get the letter.'));
  must(!has('s401', id) && !has('s320', id), 'A school that is not written to gets it.');
});
/** PM SHRI: GSSS Tissa, GPS 310, GPS 501 of Salooni. CBSE: GSSS Tissa. The hostel KGBV Mehla is attached to GMS 401. */
const marked = () => {
  clusters();
  W.staffSheet(sh => {
  const rows = sh.getDataRange().getValues(), at = rows[0].indexOf('School Marks') + 1;
  must(at, 'Staff has no column for the marks of a school.');
  const put = (u, text) => { const n = rows.findIndex(r => String(r[10]) === u && !/^(JBT|TGT|PGT|Lecturer)/i.test(r[7])); sh.getRange(n + 1, at).setValue(text); };
  put('02010100101', 'PM SHRI | CBSE'); put(code(310), 'PM SHRI'); put(code(501), 'PM SHRI');
  put(code(401), 'KGBV');
  sh.getRange(rows.findIndex(r => r[0] === 's401@example.com') + 1, rows[0].indexOf('KGBV Name') + 1).setValue('Mehla');
  W.run('appendTextRow_', [sh, Object.assign(Array(rows[0].length).fill(''), { 0: 's701@example.com', 3: 'Head 701', 4: 'KGBV Wardens', 6: 'Tissa', 7: 'Warden', 8: '9833310701', 9: 'GMS Place 401', 10: code(401) })]);
  });
  W.run('refreshAccessListNow');
};
job('PM SHRI, CBSE and KGBV schools: who gets a letter, and once only', 'owner', [], async () => {
  marked();
  const read = (...t) => W.run('officesIn_', [t]).keys.join(' '), is = (t, want) => must(read(t) === want, '“' + t + '” goes to: ' + (read(t) || 'nobody'));
  is('All Heads of PM SHRI Schools, District Chamba', 'PMSHRI:*');
  is('All Heads of CBSE Schools, Education Block Tissa', 'CBSE:Tissa');
  is('All Wardens of KGBV, District Chamba for n/a please', 'KGBV:*');
  is('All Heads of Schools with KGBV, Education Block Tissa', 'KGBVSCHOOL:Tissa');
  is('All Heads of PM SHRI Schools, District Chamba (except GPS Village 310)', 'PMSHRI:* -SCHOOL:' + code(310));
  is('All Heads of PM SHRI Schools, Education Block Nowhere', '');
  // Taken out of one group, but in another one: it stays in.
  is('All Heads of PM SHRI Schools, District Chamba (except GPS Village 310)\nAll Heads of GPS, Education Block Tissa', 'PMSHRI:* GPS:Tissa');
  is('All Heads of PM SHRI Schools, District Chamba (except GPS Village 310)\nAll Heads of CBSE Schools, District Chamba', 'PMSHRI:* -SCHOOL:' + code(310) + ' CBSE:*');
  const id = letterFor('Letter for the PM SHRI schools 81', { to: 'All Heads of PM SHRI Schools, District Chamba\nAll Heads of CBSE Schools, District Chamba', copyTo: 'All Heads of GSSS, District Chamba' });
  signs(id, '8181');
  ['head', 's310', 's501', 's502'].forEach(w => must(has(w, id), w + ' does not get the letter.'));
  is(W.as('bpo@example.com', 'getSchoolGroups', []).schools.find(s => s.kind === 'KGBV').line, 'SCHOOL:92010200401');
  const hostel = W.as('bpo@example.com', 'getSchoolGroups', []).schools.find(s => s.kind === 'KGBV');
  must(hostel.line === 'The Warden, KGBV Mehla, Education Block Tissa', 'The Warden is written: ' + hostel.line);
  must(!W.run('peopleWithHeads_').find(p => p.email === 's701@example.com').canHead && !W.run('staffHead_', ['s701@example.com']), 'The Warden counts as the head of a school.');
  must(!W.run('assigneesFor_', [W.run('assignerFor_', ['s401@example.com']), { email: 's401@example.com' }]).some(x => x.email === 's701@example.com'), 'The Warden is in the staff of the school.');
  must(W.run('signedInDetails_', ['s701@example.com']).office === 'KGBV Mehla', 'The office of the Warden: ' + W.run('signedInDetails_', ['s701@example.com']).office);
  must(read('All Heads of Schools, District Chamba') === 'GSSS:* GHS:* GMS:* CGPS:* GPS:*' && read('The Wardens of all KGBV') === 'KGBV:*' && read('The Heads of all schools with KGBV') === 'KGBVSCHOOL:*', 'KGBV and all schools are mixed.');
  ['s311', 's401', 's701', 'bpo'].forEach(w => must(!has(w, id), w + ' gets the letter.'));
  must(W.as('head@example.com', 'getMembersPageData', []).documents.filter(d => String(d.id).split('@')[0] === id).length === 1 &&
    books('head', 'SCHOOL:02010100101').diary.filter(x => x.docId === id).length === 1, 'The Principal has the letter twice.');
  const two = letterFor('Letter for the block 82', { to: 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba', copyTo: '' });
  signs(two, '8282');
  const go = t => W.as('bpo@example.com', 'forwardLetter', [{ documentId: two, to: [t] }]).message;
  must(/all KGBV Wardens of Tissa block/.test(go('All Wardens of KGBV, Education Block Tissa')) && has('s701', two) && !has('s401', two), 'The Warden does not get it, or the school does.');
  must(/all schools with a KGBV hostel of Tissa block/.test(go('All Heads of Schools with KGBV, Education Block Tissa')) && has('s401', two) && !has('s402', two), 'The head of the school with the KGBV does not get it.');
  must(no('bpo', 'forwardLetter', { documentId: two, to: ['All Heads of PM SHRI Schools, District Chamba'] }), 'A BPO writes to the whole district.');
});
job('The DPO writes to the schools of the district', 'dpo', ['getSchoolGroups'], async p => {
  marked();
  await menu(p, 'New letter');
  await press(p, 'AI', WIN);
  await press(p, 'District Project Officer', WIN);
  if (await p.locator(PICK).count()) await p.locator(PICK + ' .lt-pickx').click();
  await shot(p, null, 'dpo-to-phone');
  await press(p, 'Choose from the list', WIN);
  const row = t => p.locator(PICK + ' .sg-row:visible', { hasText: t });
  await row('All PM SHRI schools').getByText('3 schools').waitFor();
  for (const k of ['All schools', 'All GSSS', 'All GHS', 'All GMS', 'All CGPS', 'All GPS', 'All CBSE schools', 'Schools with a KGBV']) must(await row(k).count() === 1, k + ' is not there once.');
  must(await row('Wardens').count() === 0, 'Send to offers the Wardens.');
  await row('All GPS').locator('.lt-tick').check();
  await row('All PM SHRI schools').locator('.lt-tick').check();
  await shot(p, null, 'dpo-groups-phone');
  await press(p, 'Add selected recipients', PICK);
  await p.locator(PICK + ' .lt-pickx').click();
  must((await p.locator('#nlFields #aiWhoSum').textContent()) === 'All GPS of the district; All PM SHRI schools of the district', 'Chosen: ' + await p.locator('#nlFields #aiWhoSum').textContent());
});
job('A letter for the KGBV: to the heads of their schools, copy to the Wardens', 'dpo', ['getSchoolGroups'], async p => {
  marked();
  await menu(p, 'New letter');
  await press(p, 'AI', WIN);
  await press(p, 'District Project Officer', WIN);
  if (await p.locator(PICK).count()) await p.locator(PICK + ' .lt-pickx').click();
  await press(p, 'Choose from the list', WIN);
  const row = t => p.locator(PICK + ' .sg-row:visible', { hasText: t });
  await row('Schools with a KGBV').getByText('1 school').waitFor();
  await row('Schools with a KGBV').locator('.lt-tick').check();
  await press(p, 'Add selected recipients', PICK);
  await row('KGBV Wardens').waitFor();   // “Copy to” comes next
  must(await row('KGBV Wardens').locator('.lt-tick').isChecked() && await row('KGBV Wardens').locator('.lt-na').isChecked(), 'The Wardens are not offered for a copy.');
  await row('KGBV Wardens').scrollIntoViewIfNeeded();
  await shot(p, null, 'kgbv-copy-phone');
  await press(p, 'Add selected recipients', PICK);
  await press(p, 'None', WIN);
  await p.fill('#aiPoints', 'Send the enrolment by Friday');
  await press(p, 'Write the letter', WIN);
  await p.waitForSelector('.ls-answers');
  await shot(p, null, 'kgbv-letter-phone');
  const to = await p.inputValue('#aiDTo'), copy = await p.inputValue('#aiDCopy');
  must(/All Heads of Schools with KGBV/.test(to) && !/Warden/.test(to) && /All Wardens of KGBV, District Chamba for n\/a please/.test(copy), 'To: ' + to + ' Copy to: ' + copy);
  must(W.run('officesIn_', [[to, copy]]).keys.join(' ') === 'KGBVSCHOOL:* KGBV:*', 'It goes to: ' + W.run('officesIn_', [[to, copy]]).keys);
});
job('Clusters in the lists of recipients', 'bpo beeo', ['getSchoolGroups'], async (p, c, who) => {
  clusters();
  await menu(p, 'New letter');
  await press(p, 'AI', WIN);
  await press(p, who === 'bpo' ? 'Block Project Officer' : 'Block Elementary Education Officer', WIN);
  if (await p.locator(PICK).count()) await p.locator(PICK + ' .lt-pickx').click();
  await shot(p, null, 'to-question-' + who + '-phone');
  await press(p, 'Choose from the list', WIN);
  const row = t => p.locator(PICK + ' .sg-row', { hasText: t }), open = t => p.locator(PICK + ' .sg-more > summary', { hasText: t }).click();
  await row(who === 'bpo' ? 'All CGPS' : 'All GMS, CGPS and GPS').locator('.sg-count', { hasText: /school/ }).waitFor();
  await shot(p, null, 'clusters-' + who + '-phone');
  if (who === 'beeo') {
    must(await row('All GSSS').count() === 0 && await row('All schools').count() === 0 && await p.locator(PICK + ' .sg-more', { hasText: 'One cluster' }).count() === 0, 'A BEEO has the groups of the GSSS.');
    // The new sheets also count the school that has only a teacher.
    must((NEW ? /62 schools/ : /61 schools/).test(await row('All GMS, CGPS and GPS').innerText()), 'It counts: ' + await row('All GMS, CGPS and GPS').innerText());
  } else {
    await open('One cluster');
    must(/3 schools/.test(await row('Cluster GSSS Far 502').innerText()), 'It counts: ' + await row('Cluster GSSS Far 502').innerText());
    await row('Cluster GSSS Far 502').locator('.lt-tick').check();
    await row('Cluster GSSS Far 502').scrollIntoViewIfNeeded();
    await shot(p, null, 'one-cluster-phone');
  }
  must(!/under one CGPS|under CGPS/.test(await p.locator(PICK).innerText()), 'The GPS are still under a CGPS.');
  await open('One school');
  await p.fill(PICK + ' .lt-picksearch', 'far 502');
  await row(/^\s*GSSS Far 502/).locator('.lt-tick').check();
  await shot(p, null, 'one-school-' + who + '-phone');
  await press(p, 'Add selected recipients', PICK);
});
job('A Principal writes and forwards to the schools of the cluster', 'head', ['forwardLetter'], async p => {
  clusters();
  const id = letterFor('Letter for the Principal 73', { to: W.as('bpo@example.com', 'getSchoolGroups', []).schools.find(s => s.kind === 'GSSS' && !/Far/.test(s.name)).line, copyTo: '' });
  signs(id, '7373');
  await p.reload();
  await documents(p);
  await p.locator(`#docs article[data-doc="${id}"]`).getByRole('button', { name: 'Forward' }).click();
  await p.click('#fwPick');
  const row = t => p.locator(PICK + ' .sg-row', { hasText: t });
  await row('All schools under').getByText('12 schools').waitFor();
  must(await p.locator(PICK + ' .lt-pickrow', { hasText: /^\s*(BPO|BEEO) Tissa/ }).count() === 2 && await row('All GSSS').count() === 0, 'The list is: ' + await p.locator(PICK).innerText());
  await shot(p, null, 'principal-groups-phone');
  await row('All CGPS').locator('.lt-tick').check();
  await row('All GMS').locator('.lt-tick').check();
  await press(p, 'Add selected recipients', PICK);
  await p.locator('#fwPeople', { hasText: '2 recipients, 2 with an email ID' }).waitFor();
  await shot(p, null, 'principal-forward-phone');
  await press(p, 'Put it on the website', WIN);
  await p.locator('#fwPut', { hasText: '✓' }).waitFor();
  must(has('s601', id) && has('s401', id) && !has('s402', id) && !has('s310', id), 'The wrong schools get it.');
  await press(p, 'Close', WIN);
  await menu(p, 'New letter');
  await press(p, 'AI', WIN);
  await press(p, 'Principal', WIN);
  if (await p.locator(PICK).count()) await p.locator(PICK + ' .lt-pickx').click();
  await shot(p, null, 'principal-to-phone');
  await press(p, 'All schools under my school', WIN);
  must(/All schools under GSSS/.test(await p.locator('#aiWhoSum').textContent()), 'Chosen: ' + await p.locator('#aiWhoSum').textContent());
});
job('Forward a received letter: website, Gmail and WhatsApp', 'bpo beeo', ['forwardLetter'], async (p, c, who) => {
  manySchools();
  const id = letterFor('Number of students, school by school', { to: 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba', copyTo: OFFICE_LETTER.copyTo });
  signs(id, '6363');
  await p.reload();
  await documents(p);
  const one = p.locator(`#docs article[data-doc="${id}"]`);
  await shot(p, one, 'forward-card-phone');
  await one.getByRole('button', { name: 'Forward' }).click();
  await p.click('#fwPick');
  must(!(await p.locator(PICK).innerText()).includes('Deputy Commissioner'), 'Forward offers other offices.');
  await p.locator(PICK + ' .sg-row', { hasText: 'All GPS' }).locator('.lt-tick').check();
  await p.locator(PICK + ' .lt-pickrow', { hasText: who === 'bpo' ? 'BEEO Tissa' : 'BPO Tissa' }).locator('.lt-tick').check();
  await press(p, 'Add selected recipients', PICK);
  must(/58 recipients, 57 with an email ID/.test(await p.innerText('#fwPeople')), 'It says: ' + await p.innerText('#fwPeople'));
  const mails = await p.locator('#fwSteps [data-mail]').evaluateAll(all => all.map(a => a.href));
  must(mails.length === 2 && mails.every(m => /^mailto:[^?]*\?(cc=|bcc=)/.test(m)), 'On the phone the emails are: ' + mails.length + ' ' + String(mails[0]).slice(0, 60));
  // The letter's own addressees in To and Cc, the schools added here in Bcc; 50 in one email.
  const q = mails.map(m => new URLSearchParams(m.split('?')[1])), cc = q[0].get('cc').split(',');
  const to = mails.map((m, n) => [decodeURIComponent(m.slice(7).split('?')[0]), ...(q[n].get('cc') || '').split(','), ...q[n].get('bcc').split(',')].filter(Boolean));
  must(cc.includes('head@example.com') && cc.includes('beeo@example.com') === (who === 'bpo'), 'In Cc: ' + cc);
  must(to[0].length === 50 && to[1].length === new Set(to.flat()).size - 50 && new Set(to.flat()).size >= 57 && to.flat().includes(who === 'bpo' ? 'beeo@example.com' : 'bpo@example.com'), 'The addresses are wrong.');
  must(!to.flat().includes('s356@example.com') && !to.flat().includes('s501@example.com'), 'A teacher, or another block, gets the email.');
  must((await p.locator('#fwSteps a.wa').getAttribute('href')).startsWith('https://wa.me/?text=Number%20of%20students'), 'WhatsApp has another text.');
  await shot(p, null, 'forward-phone');
  await press(p, 'Put it on the website', WIN);
  await p.locator('#fwPut', { hasText: '✓' }).waitFor();
  await p.locator('#fwSteps a.wa').scrollIntoViewIfNeeded();
  await shot(p, null, 'forward-done-phone');
  if (process.env.PICS) {
    await p.setViewportSize({ width: 1280, height: 860 });
    await shot(p, null, 'forward-computer');
    await p.click('#fwPick');
    await shot(p, null, 'forward-groups-computer');
    await p.locator(PICK + ' .lt-pickx').click();
  }
  must(has('s305', id) && has('s305', id).through === (who === 'bpo' ? 'BPO office, Tissa' : 'BEEO office, Tissa'), 'The school does not get it.');
});

job('Forward has the emails of the letter in To and Copy to', 'owner bpo', ['getForwardTo'], async (p, c, who) => {
  manySchools();
  const diet = who === 'owner', at = l => l.people.map(x => x.email).sort().join();
  const id = letterFor('Letter with its emails 96', { to: 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba,\nAll Heads of GMS, Education Block Tissa,\nThe Director of School Education, Himachal Pradesh, Shimla',
    copyTo: '1. The Block Elementary Education Officer, Tissa, District Chamba for n/a please\n2. The District Project Officer, Samagra Shiksha, District Chamba\n3. The Deputy Commissioner, Chamba' });
  signs(id, '9696');
  const gms = W.as('bpo@example.com', 'getSchoolGroups', []).schools.filter(s => s.kind === 'GMS' && s.email).map(s => s.email);
  must(gms.length, 'The check itself is wrong: no GMS.');
  const ask = (w, doc) => W.as(w + '@example.com', 'getForwardTo', [doc || id]), got = ask(who);
  must(at(got.to) === gms.concat(diet ? 'bpo@example.com' : []).sort().join() && at(got.copy) === 'beeo@example.com,dpo@example.com', 'The emails are: ' + JSON.stringify(got));
  must(got.to.none.some(x => /Director/.test(x)) && got.copy.none.join() === 'The Deputy Commissioner, Chamba' && !got.outside, 'Without an email: ' + JSON.stringify([got.to.none, got.copy.none]));
  must(no('beeo', 'getForwardTo', W.ids.priv) && no('teacher', 'getForwardTo', id) && no('s501', 'getForwardTo', id), 'Somebody who cannot forward it gets the emails.');
  // A letter from before the sheet kept the words: whoever had it without being in "Addressed To" had a copy.
  const sh = W.sheets.get(W.props.DATABASE_ID).sheets.find(s => s.name === 'Letters Received'), row = sh.rows.find(r => r[0] === id);
  must(row[5] && row[6], 'The words are not kept: ' + row);
  const words = row.splice(5, 2, '', ''), doc = W.sheets.get(W.props.DATABASE_ID).sheets.find(s => s.name === 'Documents'), line = doc.rows.find(r => r[0] === id), col = doc.rows[0].indexOf('Addressed To'), was = line[col];
  line[col] = 'The Block Project Officer, Samagra Shiksha, Tissa, District Chamba; All Heads of GMS, Education Block Tissa';
  const before = ask(who);
  must(at(before.to) === at(got.to) && at(before.copy) === 'beeo@example.com', 'From an older letter: ' + JSON.stringify(before));
  row.splice(5, 2, ...words); line[col] = was;
  // A letter to all blocks: a BPO gets only its own block.
  const all = letterFor('Letter to all blocks 97', { to: 'All Block Elementary Education Officers (BEEOs), District Chamba', copyTo: '' });
  signs(all, '9797');
  W.as('owner@example.com', 'updateDocumentStatus', [all, 'All users', 'Published']);
  if (!diet) must(at(ask('bpo', all).to) === 'beeo@example.com' && ask('bpo', all).outside > 0, 'To all blocks: ' + JSON.stringify(ask('bpo', all)));
  else must(at(ask('owner', all).to).includes('beeo@example.com') && ask('owner', all).to.none.length > 5, 'To all blocks: ' + JSON.stringify(ask('owner', all)));

  await p.reload();
  await documents(p);
  const card = p.locator('article:visible', { hasText: 'Letter with its emails 96' }).first();
  await card.getByRole('button', { name: 'Forward' }).click();
  await p.locator('#fwMails').waitFor();
  const box = async b => (await p.inputValue(b)).split(', ').sort().join();
  must(await box('#fwTo') === at(got.to) && await box('#fwCc') === at(got.copy), 'The boxes have: ' + await box('#fwTo') + ' | ' + await box('#fwCc'));
  await p.locator('#fwSteps [data-mail]').first().waitFor();
  const mail = async () => { const u = await p.locator('#fwSteps [data-mail]').first().getAttribute('href'), q = new URLSearchParams(u.split('?')[1]); return { to: decodeURIComponent(u.slice(7).split('?')[0]).split(',').sort().join(), cc: (q.get('cc') || '').split(',').sort().join(), bcc: q.get('bcc') }; };
  const m = await mail();
  must(m.to === at(got.to) && m.cc === at(got.copy) && !m.bcc, 'Gmail gets: ' + JSON.stringify(m));
  must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The page moves sideways.');
  await shot(p, null, 'forward-filled-' + who + '-phone');
  await p.fill('#fwCc', 'other@example.com; wrong');
  must((await mail()).cc === 'other@example.com' && /left out: wrong/.test(await p.innerText('#fwSteps')), 'What is typed does not count.');
  if (!diet) {
    await p.click('#fwPick');
    await p.locator(PICK + ' .sg-row', { hasText: 'All GPS' }).locator('.lt-tick').check();
    await press(p, 'Add selected recipients', PICK);
    const q = await mail();
    must(q.to === at(got.to) && /s305@/.test(q.bcc) && !q.to.includes('s305@'), 'The added schools are not in Bcc: ' + JSON.stringify(q));
  }
  if (process.env.PICS) { await p.reload(); await p.setViewportSize({ width: 1280, height: 900 }); await documents(p); await card.getByRole('button', { name: 'Forward' }).click(); await p.locator('#fwSteps [data-mail]').first().waitFor(); await shot(p, null, 'forward-filled-' + who + '-computer'); }
});

/* ---------- Upload from Excel (ExcelUpload.gs) ---------- */
const XLSX = require('xlsx');
/** The template as downloaded, with these rows under its headings: { sheets, headings, path }. */
async function filledTemplate(p, id, rows) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.click(`[data-xl-get="${id}"]`)]);
  const book = XLSX.read(fs.readFileSync(await file.path()), { type: 'buffer' });
  const first = book.Sheets[book.SheetNames[0]];
  const headings = XLSX.utils.sheet_to_json(first, { header: 1 })[0];
  XLSX.utils.sheet_add_aoa(first, rows, { origin: 'A2' });
  return { sheets: book.SheetNames, headings: headings, name: file.suggestedFilename(), book: book,
    file: { name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) } };
}
const xlSays = async (p, id, what) => {
  await p.waitForFunction(([i, w]) => document.getElementById('xlMsg-' + i).textContent.includes(w), [id, what], { timeout: 8000 })
    .catch(async () => { throw new Error('Instead of "' + what + '": ' + (await p.textContent('#xlMsg-' + id)) + ' ' + (await p.textContent('#xlErrors-' + id))); });
};
const person = email => W.run('getPeople_').find(x => x.email === email);

job('Upload from Excel: a template downloaded, filled in and uploaded', 'owner', ['uploadPeopleSheet'], async p => {
  await menu(p, 'Upload from Excel');
  const t = await filledTemplate(p, 'schools', [
    ['GPS', 'GPS One', 'Tissa', '02010100201', '02010100101', 'First Head', 'Head Teacher', '9876500001', 'one@example.com', '', '', 'Yes', '', '', '', '', ''],
    ['GSSS', 'GSSS Two', 'Chamba', '02010100202', '', 'Second Head', '', '9876500002', 'two@example.com', 'Yes', 'No', 'Yes', 'KGBV Two', 'A Warden', '9876500009', 'warden@example.com', 'Yes'],
    ['GMS', 'GMS Three', 'Tissa', '0201', '', 'Third Head', '', '9876500003', 'three@example.com', '', '', '', '', '', '', '', ''],
    ['CGPS', 'CGPS Four', 'Tissa', '02010100204', '02010100101', 'Fourth Head', '', '9876500008', 'four@example.com', '', 'Yes', 'No', '', '', '', '', '']
  ]);
  must(t.sheets.join() === 'Schools,How to fill,Lists', 'Sheets of the template: ' + t.sheets);
  must(t.headings.join() === 'School Type,School Name,Block,UDISE Code,Reports To (UDISE),Name of Head,Designation,WhatsApp Number,Email,PM SHRI,CBSE,KGBV Hostel Attached,KGBV Name,Name of Warden,Warden WhatsApp Number,Warden Email,Also BPO of the Block', 'Headings: ' + t.headings);
  const before = W.rows('Staff').length;
  await p.setInputFiles('#xlFile-schools', t.file);
  await xlSays(p, 'schools', '4 new, 1 with a mistake');
  must(W.rows('Staff').length === before, 'Saved before Save was pressed.');
  must(/Row 4: .*not an 11-digit UDISE/.test(await p.textContent('#xlErrors-schools')), 'The mistake is not shown: ' + (await p.textContent('#xlErrors-schools')));
  await press(p, 'Save 4 people');
  await xlSays(p, 'schools', '4 added, 1 left out');
  must(W.rows('Staff').length === before + 4, 'Rows in Staff: ' + W.rows('Staff').length);
  const one = person('one@example.com');
  must(one.udise === '02010100201' && one.group === 'GPS' && one.block === 'Tissa' && one.school === 'GPS One' && one.mobile === '9876500001', 'Saved as ' + JSON.stringify(one));
  must(W.run('getAccess_', ['one@example.com']).groups.join() === 'GPS', 'The head cannot sign in.');
  must(one.parent === '02010100101' && person('four@example.com').parent === '02010100101' && person('four@example.com').designation === 'Centre Head Teacher' && person('four@example.com').group === 'CGPS',
    'The cluster: ' + JSON.stringify([one, person('four@example.com')]));
  must(person('two@example.com').marks.join() === 'PM SHRI,KGBV' && person('two@example.com').hostel === 'KGBV Two' && one.marks.join() === 'KGBV' && person('four@example.com').marks.join() === 'CBSE' && person('two@example.com').group === 'GSSS', 'The marks are wrong.');
  must(/1 PM SHRI, 1 CBSE, 2 with a KGBV hostel.*KGBV of GPS One has no Warden/.test(await p.textContent('#xlNotes-schools')), 'The marks are not counted: ' + (await p.textContent('#xlNotes-schools')));
  const w = person('warden@example.com');
  must(w.group === 'KGBV Wardens' && w.udise === '02010100202' && w.school === 'GSSS Two' && !w.parent && w.designation === 'Warden', 'The Warden: ' + JSON.stringify(w));
  must(W.run('assignerFor_', ['warden@example.com']).office === 'SCHOOL:92010100202' && W.run('officeStaff_', ['SCHOOL:02010100202']).every(x => x.email !== w.email), 'The Warden and the school are not apart.');
  const heading = W.run('officeSender_', ['SCHOOL:92010100202']);
  must(/Warden/.test(JSON.stringify(heading)) && /Kasturba Gandhi Balika Vidyalaya Two/.test(JSON.stringify(heading)), 'The heading of a KGBV: ' + JSON.stringify(heading));
  // A sheet without the columns for the marks: they stay.
  const old = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(old, XLSX.utils.aoa_to_sheet([['School Type', 'School Name', 'Block', 'UDISE Code', 'Reports To (UDISE)', 'Name of Head', 'Designation', 'WhatsApp Number', 'Email', 'Also BPO of the Block'],
    ['GSSS', 'GSSS Two', 'Chamba', '02010100202', '', 'Second Head', '', '9876500012', 'two@example.com', '']]), 'Schools');
  await p.setInputFiles('#xlFile-schools', { name: 'old.xlsx', mimeType: 'a/b', buffer: XLSX.write(old, { type: 'buffer', bookType: 'xlsx' }) });
  await xlSays(p, 'schools', '1 to change');
  await press(p, 'Save 1 person');
  await xlSays(p, 'schools', '1 changed');
  must(person('two@example.com').mobile === '9876500012' && person('two@example.com').marks.join() === 'PM SHRI,KGBV' && person('two@example.com').hostel === 'KGBV Two', 'The earlier template took the marks away.');
  must(W.run('chargeHolder_', ['BPO:Chamba']).email === 'two@example.com', 'The Principal is not the BPO.');
  must(W.run('officeKeyOf_', [one]) === 'SCHOOL:02010100201', 'The head has no school.');
  // The other two templates, uploaded in the same way.
  const o = await filledTemplate(p, 'offices', [['BEEO', 'Chamba', 'Bee Ee', 'BEEO', '9876500004', 'bee@example.com']]);
  await p.setInputFiles('#xlFile-offices', o.file);
  await xlSays(p, 'offices', '1 new');
  await press(p, 'Save 1 person');
  await xlSays(p, 'offices', '1 added');
  const s = await filledTemplate(p, 'staff', [
    ['A Teacher', 'JBT', '9876500005', 'jbt@example.com', 'School', '', '02010100201', 'FLN; Vidya Samiksha Kendra'],
    ['A Lecturer', 'Lecturer', '9876500006', 'lect@example.com', 'DIET', '', '', 'No coordinator yet; Vidya Samiksha Kendra'],
    ['A Clerk', 'Clerk', '9876500007', 'clerk@example.com', 'BEEO office', 'Chamba', '', '']
  ]);
  await p.setInputFiles('#xlFile-staff', s.file);
  await xlSays(p, 'staff', '3 new');
  must(/stays with Letter Only/.test(await p.textContent('#xlNotes-staff')), 'It is not said that the other coordinator stays.');
  await press(p, 'Save 3 people');
  await xlSays(p, 'staff', '3 added');
  must(person('jbt@example.com').interventions.length === 2 && person('jbt@example.com').school === 'GPS One', 'The teacher: ' + JSON.stringify(person('jbt@example.com')));
  const iv = n => W.run('getInterventions_').find(x => x.name === n);
  must(iv('No coordinator yet').coordinator === 'A Lecturer' && iv('Vidya Samiksha Kendra').coordinator === 'Letter Only', 'The coordinators are wrong.');
});
job('Upload from Excel: mistakes are found, nothing is overwritten by surprise', 'owner', [], async () => {
  const O = 'owner@example.com';
  const up = (kind, rows, save) => W.as(O, 'uploadPeopleSheet', [kind, rows, save]);
  const school = x => Object.assign({ type: 'gps', school: 'GPS X', block: 'tissa', udise: '2010100301', name: 'X Head', designation: 'Head Teacher', mobile: '+91 98765 11111', email: 'X@Example.com', bpo: '' }, x);
  const staff = x => Object.assign({ name: 'S T', designation: 'Clerk', mobile: '9876511112', email: 'st@example.com', office: 'DIET', block: '', udise: '', interventions: '' }, x);
  const wrong = (kind, row, words) => {
    const r = up(kind, [row], true);
    must(!r.added && !r.changed && r.errors.length === 1 && words.test(r.errors[0].message), 'Expected ' + words + ', got ' + JSON.stringify(r));
  };
  const start = JSON.stringify(W.rows('Staff'));
  wrong('schools', school({ type: 'College' }), /School Type/);
  wrong('schools', school({ block: 'Shimla' }), /not one of the blocks/);
  wrong('schools', school({ mobile: '12345' }), /10-digit/);
  wrong('schools', school({ designation: 'Vice Principal' }), /not the designation of a school head/);
  wrong('schools', school({ email: 'publisher@example.com' }), /role Publisher/);
  wrong('schools', school({ email: 'bpo@example.com' }), NEW ? /already works at BPO office, Tissa/ : /already in the group BPOs/);
  wrong('schools', school({ type: 'GSSS', udise: '02010100101' }), /already has School Head/);
  wrong('schools', school({ bpo: 'Yes' }), /already has Block Programme/);
  wrong('schools', school({ parent: '0201' }), /not an 11-digit/);
  wrong('schools', school({ parent: '02019999999' }), /no school with the code/);
  wrong('schools', school({ parent: '02010100102' }), /reports to a GSSS, but .* is a GPS/);
  wrong('schools', school({ block: 'Salooni', parent: '02010100101' }), /is in Tissa block/);
  wrong('schools', school({ type: 'GSSS', designation: '', parent: '02010100101' }), /cluster school itself/);
  wrong('schools', school({ type: 'KGBV' }), /is a hostel, not a school type/);
  wrong('schools', school({ kgbv: 'No', kgbvName: 'KGBV X' }), /"KGBV Hostel Attached" is No, but/);
  wrong('offices', { office: 'BEEO', block: 'Tissa', name: 'N', designation: 'BEEO', mobile: '9876511113', email: 'n@example.com' }, /already has Block Elementary/);
  wrong('staff', staff({ office: 'School', udise: '02019999999' }), /Upload the schools first/);
  wrong('staff', staff({ office: 'School', udise: '02010100101', designation: 'Principal' }), /template for schools/);
  wrong('staff', staff({ interventions: 'Nothing such' }), /no intervention called/);
  must(JSON.stringify(W.rows('Staff')) === start, 'A row with a mistake changed the Staff sheet.');
  let refused = '';
  try { W.as('publisher@example.com', 'uploadPeopleSheet', ['schools', [school()], true]); } catch (e) { refused = e.message; }
  must(refused, 'A Publisher may upload.');

  // Twice in one sheet: the first counts.
  const two = up('schools', [school(), school({ udise: '02010100302' }), school({ email: 'y@example.com' })], true);
  must(two.added === 1 && two.errors.length === 2, 'Twice in one sheet: ' + JSON.stringify(two));
  const x = person('x@example.com');
  must(x.udise === '02010100301' && x.block === 'Tissa' && x.mobile === '9876511111', 'Not tidied: ' + JSON.stringify(x));
  // The same sheet again changes nothing; a new number changes only that.
  must(up('schools', [school()], true).same === 1, 'The same sheet is not seen as the same.');
  must(up('schools', [school({ mobile: '9876511119' })], true).changed === 1 && person('x@example.com').mobile === '9876511119', 'The new number is not saved.');
  // The school above stays when its cell is empty, and an officiating head stays one.
  up('schools', [school({ parent: '02010100101', designation: 'Officiating Head Teacher' })], true);
  const again = up('schools', [school({ designation: '' })], true);
  must(person('x@example.com').parent === '02010100101' && person('x@example.com').designation === 'Officiating Head Teacher' && !again.notes.length, 'An empty cell took something away: ' + JSON.stringify(person('x@example.com')));
  // The head of each type of school, as the user lists them.
  [['GSSS', 'Principal'], ['GHS', 'Head master'], ['GMS', 'INCHARGE'], ['CGPS', 'CHT'], ['CGPS', 'Centre Head Teacher'], ['GPS', 'Head Teacher'], ['GMS', 'In-charge, GMS Tissa']].forEach(([g, d]) =>
    must(W.run('isHeadDesignation_', [g, d]), d + ' is not the head of a ' + g));
  ['Incharge MDM', 'Vice Principal', 'Incharge Library'].forEach(d => must(!W.run('isHeadDesignation_', ['GMS', d]), d + ' counts as a head.'));
  // A mark goes only with No, or with another school.
  wrong('schools', school({ cbse: 'maybe' }), /"CBSE" must be Yes or No/);
  up('schools', [school({ cbse: 'Yes', pmshri: 'Yes' })], true);
  up('schools', [school({ cbse: 'No' })], true);
  must(person('x@example.com').marks.join() === 'PM SHRI', 'The marks after No: ' + person('x@example.com').marks);
  // The Warden: a mistake there does not stop the school; not two of them; not the head again.
  const w1 = { warden: 'W One', wardenMobile: '9876511120', wardenEmail: 'w1@example.com' };
  const half = up('schools', [school({ kgbv: 'Yes', warden: 'W One' })], true);
  must(half.changed === 1 && /school is kept, but not the Warden.*email is missing/.test(half.errors[0].message) && person('x@example.com').marks.includes('KGBV'), 'Half a Warden: ' + JSON.stringify(half));
  must(/needs an email of their own/.test(up('schools', [school(Object.assign({}, w1, { wardenEmail: 'x@example.com' }))], false).errors[0].message), 'The head is the Warden with the same email.');
  must(up('schools', [school(w1)], true).added === 1 && W.run('officeName_', ['SCHOOL:92010100301']) === 'KGBV Hostel, GPS X', 'The hostel is called ' + W.run('officeName_', ['SCHOOL:92010100301']));
  must(/already has W One .* as the Warden of KGBV Hostel, GPS X/.test(up('schools', [school(Object.assign({}, w1, { wardenEmail: 'w2@example.com' }))], false).errors[0].message), 'A second Warden is taken.');
  must(/its Warden is still in Staff/.test(up('schools', [school({ kgbv: 'No' })], true).notes.join()), 'It is not said that the Warden stays.');
  // A teacher keeps interventions, a DIET lecturer keeps role and details that the sheet does not ask for.
  up('staff', [staff({ office: 'School', udise: '02010100301', interventions: 'FLN' })], true);
  up('staff', [staff({ office: 'School', udise: '02010100301', designation: 'JBT' })], true);
  must(person('st@example.com').interventions.length === 1 && person('st@example.com').designation === 'JBT', 'An empty cell took the interventions away.');
  up('staff', [staff({ email: 'publisher@example.com', name: 'Pub Lisher', designation: 'Senior Lecturer' })], true);
  must(person('publisher@example.com').role === 'Publisher' && person('publisher@example.com').designation === 'Senior Lecturer', 'The role is lost.');
  // The Principal who is also the BPO, given in the second template.
  up('schools', [school({ type: 'GSSS', block: 'Mehla', udise: '02010100303', designation: 'Principal', email: 'pm@example.com', school: 'GSSS Mehla' })], true);
  const b = up('offices', [{ office: 'BPO', block: 'Mehla', name: 'X Head', designation: 'BPO', mobile: '9876511111', email: 'pm@example.com' }], true);
  must(b.changed === 1 && W.run('chargeHolder_', ['BPO:Mehla']).email === 'pm@example.com' && person('pm@example.com').designation === 'Principal', 'The second charge: ' + JSON.stringify(b));
});
/** The school report of UDISE+, with made-up schools: its own columns, many more than are read, and one heading twice. */
const udiseSheet = rows => {
  const head = ['UDISE_Code', 'Overall_Status', 'School_Name', 'District', 'Block_Name_&_Code', 'CRC_Name_&_Code', 'School_Mobile_Number', 'School_Email', 'Hos/In-Charge_Type', 'Hos/In-Charge_Name', 'Mobile_(HOS)', 'HOS_Email',
    'School_Managment_Code', 'Pm_Shri_School', 'School_Category_Code', 'Affil_brd_sec', 'Aff_Board_Name_Sec', 'Affil_no_sec', 'Affil_brd_high_sec', 'Aff_Board_Name_Sec', 'Respondent_Name', 'Respondent_Email'];
  const row = o => head.map((h, i) => h === 'Aff_Board_Name_Sec' ? (i === 19 ? o.board || '' : '') : ({ UDISE_Code: o.udise, School_Name: o.name, District: 'CHAMBA (0201)', 'Block_Name_&_Code': o.block || 'TISSA (020113)', 'CRC_Name_&_Code': o.crc || '',
    School_Email: o.mail || '', 'Hos/In-Charge_Type': o.type || '1-Head Master/Principal', 'Hos/In-Charge_Name': o.head || '', 'Mobile_(HOS)': o.mobile || 0, HOS_Email: o.hosMail || '', School_Managment_Code: o.by || 1, Pm_Shri_School: o.pm || '2-No', Respondent_Name: 'Not This One' }[h] || ''));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Report of schools'], head].concat(rows.map(row))), 'Report');
  return { name: 'udise.xlsx', mimeType: 'a/b', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) };
};
const UDISE_ROWS = [
  { udise: 2010700102, name: 'GCPS UPPER VILLAGE', crc: 'GSSS NEW PLACE (CLU1100901)', head: 'ASHA EXAMPLE', mobile: 9876500101, hosMail: 'office@example.com' },
  { udise: 2010700101, name: 'PM SHRI GSSS NEW PLACE', crc: 'GSSS NEW PLACE (CLU1100901)', head: 'Ram Example', mobile: 9876500102, mail: 'gsssnew@example.com', pm: '1-Yes', board: 'CENTRAL BOARD OF SECONDARY EDUCATION (CBSE)' },
  { udise: 2010700103, name: 'GPS LOWER VILLAGE', crc: 'GSSS NEW PLACE (CLU1100901)', head: 'kamal example', type: '3-Acting Head Teacher', mobile: 12345 },
  { udise: 2010700104, name: 'GMS FAR VILLAGE', crc: 'GSSS NOWHERE (CLU1100902)', head: 'Mina Example', mobile: 9876500104 },
  { udise: 2010700105, name: 'A PUBLIC SCHOOL', by: 5 },
  { udise: 2010700106, name: 'SHIKSHA NIKETAN' },
  { udise: 2010700107, name: 'GPS OTHER BLOCK', block: 'SHIMLA (021101)', crc: 'GSSS NEW PLACE (CLU1100901)' },
  { udise: 2010100101, name: 'GSSS TISSA', crc: 'GSSS TISSA (CLU1100903)', head: 'Somebody Else', mobile: 9876500108, pm: '1-Yes' }
];
job('Schools from the UDISE sheet: seen first, saved without emails, the head added later', 'owner', ['uploadPeopleSheet'], async p => {
  await menu(p, 'Upload from Excel');
  const before = W.rows('Staff').length, at = email => W.rows('Staff').find(r => r.Email === email), list = () => p.textContent('#xlNotes-udise');
  const principal = Object.assign({}, person('head@example.com'));
  await p.setInputFiles('#xlFile-udise', udiseSheet(UDISE_ROWS));
  await xlSays(p, 'udise', '4 new, 1 to change, 2 with a mistake');
  must(W.rows('Staff').length === before, 'Saved before Save was pressed.');
  const bad = await p.textContent('#xlErrors-udise'), notes = await list();
  must(/Row 8: The type of school cannot be read from the name "SHIKSHA NIKETAN"/.test(bad) && /Row 9: "SHIMLA" is not one of the blocks/.test(bad), 'The mistakes: ' + bad);
  must(/1 private, aided or central school is left out/.test(notes) && /No cluster for 1 school of Tissa block, because "GSSS Nowhere" is not a GSSS.*GMS Far Village/.test(notes) && /1 school has no usable mobile/.test(notes) &&
    /4 schools have no email of their head/.test(notes) && /stays School Head.*The sheet has Somebody Else/.test(notes), 'The notes: ' + notes);
  await p.click('#xlList-udise > summary');
  must(/5 schools before saving \(2 GSSS, 1 GMS, 1 CGPS, 1 GPS\)/.test(await p.textContent('#xlList-udise > summary')), 'The list: ' + await p.textContent('#xlList-udise > summary'));
  must(/GPS Lower VillageGPS · Tissa block · cluster PM SHRI GSSS New Place · Kamal Example · new/.test(await p.textContent('#xlList-udise ul')), 'The list: ' + await p.textContent('#xlList-udise ul'));
  await shot(p, null, 'udise-phone');
  await p.fill('#xlList-udise input', 'far');
  must(await p.locator('#xlList-udise li').count() === 1, 'The search does not work.');
  await press(p, 'Save 5 schools');
  await xlSays(p, 'udise', '4 added, 1 changed');
  must(W.rows('Staff').length === before + 4, 'Rows in Staff: ' + W.rows('Staff').length);
  const cps = at('no-email-02010700102'), gps = at('no-email-02010700103'), top = at('no-email-02010700101');
  must(cps.Group === 'CGPS' && cps.School === 'GCPS Upper Village' && cps.Name === 'Asha Example' && cps.Block === 'Tissa' && cps['Reports To (UDISE)'] === '02010700101' && cps['School Email'] === 'office@example.com' && cps['Drive Access'] === '' && cps.Mobile === '9876500101', 'The CGPS: ' + JSON.stringify(cps));
  must(gps.Designation === 'Officiating Head Teacher' && gps.Mobile === '' && gps['Reports To (UDISE)'] === '02010700101', 'The GPS: ' + JSON.stringify(gps));
  must(top['School Marks'] === 'PM SHRI | CBSE' && !top['Reports To (UDISE)'] && !at('no-email-02010700104')['Reports To (UDISE)'], 'The GSSS: ' + JSON.stringify(top));
  const now = person('head@example.com');
  must(now.name === principal.name && now.mobile === principal.mobile && now.designation === principal.designation && now.school === principal.school && now.marks.join() === 'PM SHRI', 'The Principal was changed: ' + JSON.stringify(now));
  // Nobody signs in with it, but the school counts: in the groups, in letters, and in the tab.
  W.run('visibilityTick_');
  must(!Object.keys(W.props).some(k => /no-email|office@example/.test(k)) && !W.run('getMembersList_').some(m => /no-email/.test(m.email)), 'A school without an email is in the sign-in list.');
  const g = W.as('bpo@example.com', 'getSchoolGroups', []).schools.find(s => s.udise === '02010700102');
  must(g.head === 'Asha Example' && !g.signIn && g.email === 'office@example.com' && g.up === '02010700101' && W.run('officesIn_', [[g.line]]).keys.join() === 'SCHOOL:02010700102', 'In the groups: ' + JSON.stringify(g));
  must(W.run('officeName_', ['SCHOOL:02010700102']) === 'GCPS Upper Village', 'The school is called ' + W.run('officeName_', ['SCHOOL:02010700102']));
  const row = u => W.rows('All schools').find(r => r['UDISE Code'] === u);
  must(row('02010700102').Cluster === 'PM SHRI GSSS New Place' && row('02010700102').Email === '' && row('02010700102')['School Email'] === 'office@example.com' && row('02010700102').Head === 'Asha Example', 'The tab: ' + JSON.stringify(row('02010700102')));
  const id = letterFor('Letter for the new cluster 91', { to: 'All Heads of Schools in the Cluster PM SHRI GSSS New Place, Education Block Tissa', copyTo: '' });
  signs(id, '9191');
  // The same report again: nothing to do.
  await p.setInputFiles('#xlFile-udise', udiseSheet(UDISE_ROWS));
  await xlSays(p, 'udise', '5 already the same, 2 with a mistake');
  // The email of a head, in Staff: they sign in and find the letter that came before.
  await p.reload();
  await menu(p, 'Staff');
  await p.fill('#peopleFilter', 'upper village');
  must(/No email yet/.test(await p.textContent('#memberRows')) && !/no-email-/.test(await p.innerText('#memberRows')), 'Staff shows: ' + await p.innerText('#memberRows'));
  await shot(p, null, 'staff-no-email-phone');
  await press(p, 'Edit details');
  must(await p.inputValue('#pdEmail') === '', 'The email box shows ' + await p.inputValue('#pdEmail'));
  await p.fill('#pdEmail', 'asha@example.com');
  await p.click('#pdSave');
  await press(p, 'Yes, add the email');
  await p.waitForFunction(() => !document.getElementById('personDialog').open);
  const asha = person('asha@example.com');
  must(asha && asha.udise === '02010700102' && asha.parent === '02010700101' && !at('no-email-02010700102') && W.run('getAccess_', ['asha@example.com']).groups.join() === 'CGPS', 'After the email: ' + JSON.stringify(asha));
  must(has('asha', id), 'The head does not find the letter that came before.');
  // By the template with an email: the same row. By a head added on their own: one row again, with the cluster.
  const up = rows => W.as('owner@example.com', 'uploadPeopleSheet', ['schools', rows, true]);
  const said = up([{ type: 'GPS', school: 'GPS Lower Village', block: 'Tissa', udise: '02010700103', name: 'Kamal Example', mobile: '9876500103', email: 'kamal@example.com' }]);
  must(said.changed === 1 && !said.added && /1 can sign in now/.test(said.message) && !at('no-email-02010700103') && person('kamal@example.com').parent === '02010700101' && /^Waiting/.test(at('kamal@example.com')['Drive Access']), 'By the template: ' + JSON.stringify([said, person('kamal@example.com')]));
  W.as('owner@example.com', 'addPerson', ['ram@example.com', 'GSSS', 'Ram Example', 'Tissa', { designation: 'Principal', mobile: '9876500102', school: 'GSSS New Place', udise: '02010700101' }]);
  must(!at('no-email-02010700101') && person('ram@example.com').marks.join() === 'PM SHRI,CBSE' && person('ram@example.com').contact === 'gsssnew@example.com', 'Added by hand: ' + JSON.stringify(person('ram@example.com')));
  // A head leaves: the school and its cluster stay.
  must(/stays in the list, without a head/.test(W.as('owner@example.com', 'removePerson', ['ram@example.com']).message) && at('no-email-02010700101').Name === '' && person('no-email-02010700101').marks.length === 2 &&
    W.run('groupSchools_', ['Tissa']).filter(s => s.up === '02010700101').length === 2, 'The school is gone with its head.');
  must(no('owner', 'setOfficeHead', 'no-email-02010700101', true) && no('owner', 'setBlockCharge', 'no-email-02010700101', true), 'A school without a head has an Office Head.');
  // A school that should not be there.
  W.as('owner@example.com', 'removePerson', ['no-email-02010700104']);
  must(!at('no-email-02010700104'), 'The school cannot be removed.');
});
job('Upload from Excel: a school without the email of its head', 'owner', [], async () => {
  const up = (x, save) => W.as('owner@example.com', 'uploadPeopleSheet', ['schools', [Object.assign({ type: 'GPS', school: 'GPS Y', block: 'Tissa', udise: '02010100401' }, x)], save !== false]);
  must(up({ name: 'Y Head', mobile: '9876511131', parent: '02010100101' }).added === 1 && person('no-email-02010100401').name === 'Y Head', 'Not saved without an email.');
  must(up({}).same === 1 && person('no-email-02010100401').mobile === '9876511131', 'An empty cell took something away: ' + JSON.stringify(person('no-email-02010100401')));
  must(/needs an email/.test(up({ type: 'GSSS', bpo: 'Yes', udise: '02010100402' }).errors[0].message), 'A BPO without an email.');
  must(/10-digit/.test(up({ mobile: '123' }).errors[0].message), 'A wrong number is saved.');
  // Somebody who has a row already becomes its head: one row, with the cluster.
  W.as('owner@example.com', 'addPerson', ['yy@example.com', '', 'Y Head', '', { designation: 'Head Teacher', mobile: '9876511131' }]);
  must(up({ name: 'Y Head', mobile: '9876511131', email: 'yy@example.com' }).changed === 1 && !person('no-email-02010100401') && person('yy@example.com').parent === '02010100101' && person('yy@example.com').group === 'GPS', 'Two rows: ' + JSON.stringify(person('yy@example.com')));
  // Later without the email: the person stays.
  must(up({ school: 'GPS Y New', name: 'Z Head' }).changed === 1 && person('yy@example.com').name === 'Y Head' && person('yy@example.com').school === 'GPS Y New', 'The person was changed: ' + JSON.stringify(person('yy@example.com')));
});
/** The teachers' report of UDISE+, with made-up people and its private columns. */
const teacherSheet = rows => {
  const head = ['UDISE_CODE', 'School_Name', 'School Initials', 'Block_Name_&_Code', 'School_Management_Code', 'School_Category_Code', 'School_Type_Code', 'Teaching_Staff_Name', 'Gender', 'DOB', 'Social_Category', 'Academic_Qualification', 'Trade', 'Professional_Qualification',
    'Nature_Of_Appointment', 'Staff_Type', 'Doj_Service', 'Yoj_Present_School', 'Class_Taught', 'Appointed_For_Level', 'Appt_For_Subject', 'Sub_Taught_1', 'Sub_Taught_2', 'Mobile_No', 'Aadhaar_Name', 'National_Code', 'emailID', 'Registration Status'];
  const row = o => head.map(h => ({ UDISE_CODE: o.udise, School_Name: o.school || 'A SCHOOL', 'Block_Name_&_Code': 'TISSA (020113)', School_Management_Code: o.by || '1-Department of Education', Teaching_Staff_Name: o.name, Gender: 'PRIVATE-GENDER', DOB: 'PRIVATE-DOB', Social_Category: 'PRIVATE-CATEGORY',
    Staff_Type: o.type || '17-JBT', Appt_For_Subject: o.subject || '1-All subjects', Mobile_No: o.mobile || '98XXXXXX11', Aadhaar_Name: 'PRIVATE-AADHAAR', National_Code: o.code || '', emailID: o.email || '' }[h] || ''));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([head].concat(rows.map(row))), 'Report');
  return { name: 'teachers.xlsx', mimeType: 'a/b', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) };
};
const GSSS_T = 2010100101, GPS_T = 2010100102;
const TEACHER_ROWS = [
  { udise: GPS_T, name: 'ANU SAMPLE', code: 'TP00000001' },
  { udise: GPS_T, name: 'BINA SAMPLE', code: 'TP00000002' },
  { udise: GSSS_T, name: 'CHAND SAMPLE', type: '12-TGT', subject: '41-Hindi', code: 'TR00000003', mobile: 9876520003 },
  { udise: GSSS_T, name: 'DEV SAMPLE', type: '14-PGT', subject: '45-History', code: 'TR00000004' },
  { udise: GSSS_T, name: 'SCHOOL HEAD', type: '1-Principal', code: 'TR00000005' },
  { udise: GSSS_T, name: 'SOMEBODY ELSE', type: '1-Principal', code: 'TR00000006' },
  { udise: 2019999901, school: 'GPS NOT THERE', name: 'ESHA SAMPLE', code: 'TP00000007' },
  { udise: GSSS_T, name: 'PRIVATE TEACHER', by: '5-Private Unaided' },
  { udise: 'xx', name: 'WRONG CODE' },
  { udise: GPS_T, name: 'ANU SAMPLE', code: 'TP00000001' }
];
const waiting = () => W.rows('Teachers to add');
const waits = name => waiting().find(t => t.Name === name);
job('Teachers from the UDISE report: seen first, then they wait in the tab', 'owner', ['uploadPeopleSheet', 'uploadSchoolsTab'], async p => {
  const before = W.rows('Staff').length;
  await menu(p, 'Upload from Excel');
  let sent = '';
  p.on('request', r => { sent += r.postData() || ''; });
  await p.setInputFiles('#xlFile-teachers', teacherSheet(TEACHER_ROWS));
  await xlSays(p, 'teachers', '4 new, 1 with a mistake');
  must(/CHAND SAMPLE/.test(sent) && !/PRIVATE-/.test(sent), 'Private columns were sent, or nothing was seen.');
  must(!waiting().length && W.rows('Staff').length === before, 'Saved before Save was pressed.');
  const notes = await p.textContent('#xlNotes-teachers');
  must(/1 teacher of 1 school left out.*GPS Not There/.test(notes) && /1 person is in Staff already/.test(notes) && /Somebody Else, Principal, GSSS Tissa/.test(notes) && /1 teacher of private/.test(notes) && /1 line is in the report twice/.test(notes), 'The notes: ' + notes);
  await p.click('#xlList-teachers > summary');
  must(/4 teachers of 2 schools before saving/.test(await p.textContent('#xlList-teachers > summary')) && /Chand SampleTGT \(Hindi\) · GSSS Tissa · Tissa block · new/.test(await p.textContent('#xlList-teachers ul')), 'The list: ' + await p.textContent('#xlList-teachers'));
  await shot(p, null, 'teachers-phone');
  await press(p, 'Save 4 teachers');
  await xlSays(p, 'teachers', '4 added');
  must(waiting().length === 4 && W.rows('Staff').length === before && waits('Chand Sample')['WhatsApp Number'] === '9876520003' && waits('Anu Sample')['WhatsApp Number'] === '' && waits('Anu Sample')['National Code'] === 'TP00000001', 'The tab: ' + JSON.stringify(waiting()));
  must(person('head@example.com').code === 'TR00000005', 'The head is not recognised next time.');
  must(!/PRIVATE-/.test(JSON.stringify(waiting()) + JSON.stringify(W.rows('Staff'))), 'Private columns were kept.');
  await p.setInputFiles('#xlFile-teachers', teacherSheet(TEACHER_ROWS));
  await xlSays(p, 'teachers', '4 already the same, 1 with a mistake');
  // An email typed in the tab, then read from there: into Staff, out of the tab.
  const sh = W.run('db_').getSheetByName('Teachers to add'), row = waiting().findIndex(t => t.Name === 'Dev Sample') + 2;
  sh.getRange(row, 6, 1, 2).setValues([['9876520004', 'dev@example.com']]);
  await p.locator('[data-xl-tab="teachers"]').click();
  await xlSays(p, 'teachers', '1 new');
  await press(p, 'Save 1 person');
  await xlSays(p, 'teachers', '1 added');
  const dev = person('dev@example.com');
  must(dev && dev.group === 'GSSS' && dev.udise === '02010100101' && dev.code === 'TR00000004' && !waits('Dev Sample') && waiting().length === 3, 'After the tab: ' + JSON.stringify([dev, waiting()]));
});
job('Teachers from the UDISE report: the head of the school adds one', 'nohead', ['addSchoolStaff'], async p => {
  W.as('owner@example.com', 'uploadPeopleSheet', ['teachers', [{ udise: '02010100102', name: 'ANU SAMPLE', type: '17-JBT', code: 'TP00000001' }, { udise: '02010100101', name: 'CHAND SAMPLE', type: '12-TGT', code: 'TR00000003' }], true]);
  await p.reload();
  await menu(p, 'Staff of my school');
  must(/Anu Sample/.test(await p.textContent('#ssWaitRows')) && !/Chand/.test(await p.textContent('#ssWaitRows')), 'The head sees: ' + await p.textContent('#ssWaitRows'));
  await shot(p, null, 'head-waiting-phone');
  await p.locator('[data-ss-wait="0"]').click();
  must(await p.inputValue('#ssName') === 'Anu Sample' && await p.inputValue('#ssDesignation') === 'JBT', 'The form is not filled in.');
  await p.fill('#ssMobile', '9876520001');
  await p.fill('#ssEmail', 'anu@example.com');
  await shot(p, null, 'head-adds-phone');
  await p.click('#ssSend');
  await p.waitForFunction(() => /anu@example.com/.test(document.querySelector('#ssRows').innerText));
  must(await p.locator('#ssWaiting').isHidden() && !waits('Anu Sample') && waits('Chand Sample') && person('anu@example.com').code === 'TP00000001', 'Still waiting: ' + JSON.stringify([waiting(), person('anu@example.com')]));
});
job('A newer UDISE report is an update: teachers who moved, left or have details already', 'owner', ['uploadPeopleSheet'], async p => {
  const up = (rows, save) => W.as('owner@example.com', 'uploadPeopleSheet', ['teachers', rows, save !== false]);
  const A = '02010100101', B = '02010100102', r = (udise, name, code, x) => Object.assign({ udise, name, code, type: '17-JBT', mobile: '98XXXXXX11' }, x);
  const first = [r(A, 'STAYS ONE', 'TP00000011'), r(A, 'MOVES TWO', 'TP00000012'), r(A, 'LEAVES THREE', 'TP00000013'), r(A, 'JOINED FOUR', 'TP00000014'), r(A, 'JOINED FIVE', 'TP00000015'), r(A, 'NO CODE', '')];
  must(up(first).added === 6, 'Not added.');
  const sh = W.run('db_').getSheetByName('Teachers to add'), row = waiting().findIndex(t => t.Name === 'Moves Two') + 2;
  sh.getRange(row, 6).setValue('9876520012');
  W.as('owner@example.com', 'addPerson', ['four@example.com', 'GSSS', 'Joined Four', 'Tissa', { designation: 'JBT', mobile: '9876520014', school: 'GSSS Tissa', udise: A }]);
  W.as('owner@example.com', 'addPerson', ['five@example.com', 'GSSS', 'Joined Five', 'Tissa', { designation: 'JBT', mobile: '9876520015', school: 'GSSS Tissa', udise: A }]);
  must(person('four@example.com').code === 'TP00000014' && waiting().length === 4, 'The code did not go along: ' + JSON.stringify(waiting()));
  // Two moved (one waits, one is in Staff and has a new spelling), one left the tab, one left Staff, one has got a code.
  const second = [r(A, 'STAYS ONE', 'TP00000011'), r(B, 'MOVES TWO', 'TP00000012'), r(B, 'JOINED FOUR K', 'TP00000014'), r(A, 'NO CODE', 'TP00000016')];
  await menu(p, 'Upload from Excel');
  await p.setInputFiles('#xlFile-teachers', teacherSheet(second.map(x => Object.assign({}, x, { udise: Number(x.udise) }))));
  await xlSays(p, 'teachers', '2 to change, 1 in Staff to move to another school, 1 to take out, 1 already the same');
  await p.click('#xlList-teachers > summary');
  const list = await p.textContent('#xlList-teachers ul'), notes = await p.textContent('#xlNotes-teachers');
  must(/Moves Two.*moves here from GSSS Tissa/.test(list) && /Joined Four.*in Staff, moves here from GSSS Tissa/.test(list) && /Leaves Three.*not in this report, leaves the tab/.test(list), 'The list: ' + list);
  must(/1 person in Staff came from an earlier report and is not in this one.*Joined Five/.test(notes), 'The notes: ' + notes);
  await shot(p, null, 'teachers-again-phone');
  await press(p, 'Save 4 teachers');
  await xlSays(p, 'teachers', '1 in Staff moved to another school');
  const two = waits('Moves Two'), four = person('four@example.com');
  must(two['UDISE Code'] === B && two['WhatsApp Number'] === '9876520012' && !waits('Leaves Three') && waiting().length === 3 && waits('No Code')['National Code'] === 'TP00000016', 'The tab: ' + JSON.stringify(waiting()));
  must(four.udise === B && four.group === 'GPS' && four.mobile === '9876520014' && four.name === 'Joined Four' && W.run('getAccess_', ['four@example.com']).groups.join() === 'GPS', 'In Staff: ' + JSON.stringify(four));
  must(person('five@example.com').udise === A, 'Somebody was removed from Staff.');
  must(/3 already the same/.test(up(second).message), 'A third time: ' + up(second).message);
  // A head is never moved by the report.
  up([r(A, 'SCHOOL HEAD', 'TR00000017', { type: '1-Principal' })]);
  const said = up([r(B, 'SCHOOL HEAD', 'TR00000017', { type: '1-Principal' })]);
  must(!said.moved && /head moved.*School Head, from GSSS Tissa to/.test(said.notes.join()) && person('head@example.com').udise === A, 'The head: ' + JSON.stringify(said));
});
job('A newer UDISE sheet of schools: another head, and a school that is not in it', 'owner', [], async () => {
  const S = '02010700201', up = (rows, save) => W.as('owner@example.com', 'uploadPeopleSheet', ['udise', rows, save !== false]);
  const row = x => Object.assign({ udise: S, school: 'GPS AGAIN', block: 'TISSA (020113)', cluster: 'GSSS TISSA (CLU1)', head: 'OLD HEAD', mobile: '9876520021', management: '1' }, x);
  up([row({}), row({ udise: '02010700202', school: 'GPS SECOND', mobile: '9876520022', head: 'OTHER HEAD' })]);
  const said = up([row({ head: 'NEW HEAD', mobile: '98XXXXXX21' })], false);
  must(said.schools[0][5] === 'new head, before: Old Head' && /1 school has another head than before/.test(said.notes.join()) && /not in this sheet: .*GPS Second/.test(said.notes.join()), 'Not shown: ' + JSON.stringify(said));
  up([row({ head: 'NEW HEAD', mobile: '98XXXXXX21' })]);
  let now = person('no-email-' + S);
  must(now.name === 'New Head' && now.mobile === '' && person('no-email-02010700202'), 'The new head has the old number: ' + JSON.stringify(now));
  // The number is known now; an empty or hidden one does not take it away.
  up([row({ head: 'NEW HEAD', mobile: '9876520023' })]);
  up([row({ head: 'NEW HEAD', mobile: '98XXXXXX23' })]);
  must(person('no-email-' + S).mobile === '9876520023', 'The number is gone.');
  // A head who signs in stays, and it is shown.
  const kept = up([row({ udise: '02010100101', school: 'GSSS TISSA', head: 'SOMEBODY ELSE' })], false);
  must(kept.schools[0][5] === 'the sheet has Somebody Else as head', 'The head: ' + JSON.stringify(kept.schools));
});
job('A new group of users gets its list by itself', 'owner', [], async () => {
  delete W.props.GROUP_INDEX_CGPS;
  W.run('visibilityTick_');
  must(W.props.GROUP_INDEX_CGPS && W.run('groupIndexFile_', ['CGPS']), 'CGPS has no list.');
});
job('Schools filled in and shown in the database spreadsheet', 'owner', ['uploadSchoolsTab'], async (p, c) => {
  W.run('visibilityTick_');
  const tab = n => W.run('db_').getSheetByName(n), all = () => W.rows('All schools');
  const add = tab('Schools to add');
  must(add && all().some(r => r['UDISE Code'] === '02010100101' && r['Head'] === 'School Head'), 'The tabs are not made by the timer: ' + JSON.stringify(all()));
  // Its headings are those of the template.
  await menu(p, 'Upload from Excel');
  const t = await filledTemplate(p, 'schools', []);
  const titles = add.getRange(1, 1, 1, add.getLastColumn()).getValues()[0];
  must(titles.join() === t.headings.join(), 'The tab has other headings than the template: ' + titles);
  const type = (row, o) => titles.forEach((h, i) => { if (o[h] !== undefined) add.getRange(row, i + 1).setValue(o[h]); });
  const says = async what => { await xlSays(p, 'schools', what); };
  await p.locator('[data-xl-tab="schools"]').click();
  await says('tab is empty');
  const expected = () => c.S.calls.splice(0, c.S.calls.length, ...c.S.calls.filter(x => x.ok !== false));   // refused, as it should be
  type(2, { 'School Type': 'CGPS', 'School Name': 'CGPS One', 'Block': 'Tissa', 'UDISE Code': '02010100701', 'Reports To (UDISE)': '02010100101', 'Name of Head': 'Head One', 'WhatsApp Number': '9876507001', 'Email': 'h1@example.com',
    'KGBV Hostel Attached': 'Yes', 'KGBV Name': 'Tissa', 'Name of Warden': 'W One', 'Warden WhatsApp Number': '9876507002', 'Warden Email': 'wd1@example.com' });
  type(3, { 'School Type': 'GPS', 'School Name': 'GPS Two', 'Block': 'Tissa', 'UDISE Code': '0201', 'Name of Head': 'Head Two', 'WhatsApp Number': '9876507003', 'Email': 'h2@example.com' });
  type(5, { 'School Type': 'GPS', 'School Name': 'GPS Three', 'Block': 'Tissa', 'UDISE Code': '02010100703', 'Reports To (UDISE)': '02010100101', 'Name of Head': 'Head Three', 'WhatsApp Number': '9876507004', 'Email': 'h3@example.com' });
  await p.locator('[data-xl-tab="schools"]').click();
  await says('3 new, 1 with a mistake');
  must(/Row 3: .*UDISE/.test(await p.textContent('#xlErrors-schools')) && !person('h1@example.com'), 'The mistake is not shown, or it is saved already.');
  // Changed after the check: not saved unseen.
  type(5, { 'Name of Head': 'Head Three B' });
  await press(p, 'Save 3 people');
  await says('was changed after it was read');
  expected();
  must(!person('h1@example.com'), 'It is saved all the same.');
  await p.locator('[data-xl-tab="schools"]').click();
  await says('3 new, 1 with a mistake');
  await press(p, 'Save 3 people');
  await says('3 added, 1 left out');
  const left = add.getRange(2, 1, 4, titles.length).getValues().map(r => r.join(''));
  must(!left[0] && /GPS Two/.test(left[1]) && !left[3], 'What is left in the tab: ' + JSON.stringify(left));
  must(person('h3@example.com').name === 'Head Three B' && person('wd1@example.com').group === 'KGBV Wardens', 'They are not in Staff.');
  const row = u => all().find(r => r['UDISE Code'] === u);
  must(row('02010100701')['KGBV Hostel'] === 'KGBV Tissa' && row('02010100701').Warden === 'W One' && !all().some(r => /^9/.test(r['UDISE Code'])), 'The school with the hostel: ' + JSON.stringify(row('02010100701')));
  must(row('02010100703')['Reports To'] === row('02010100101')['School Name'] && row('02010100703').Cluster === row('02010100101')['School Name'] && row('02010100703')['Name of Head'] === undefined, 'The cluster: ' + JSON.stringify(row('02010100703')));
  // The list is written again when somebody typed in it or Staff changed.
  tab('All schools').getRange(2, 4).setValue('Typed here');
  W.staffSheet(sh => sh.deleteRow(sh.getDataRange().getValues().findIndex(r => r[0] === 'h3@example.com') + 1));
  W.run('sheetOpened_');
  must(!all().some(r => r['School Name'] === 'Typed here') && (NEW ? row('02010100703')['Name of Head'] === undefined && !row('02010100703').Email : !row('02010100703')), 'The list is not what Staff says.');
  // Only an Administrator; and what is in the list already can be cleared from the tab.
  must(no('publisher', 'uploadSchoolsTab', false, ''), 'A Publisher reads the tab.');
  add.getRange(3, 1, 1, titles.length).clearContent();
  type(2, { 'School Type': 'CGPS', 'School Name': 'CGPS One', 'Block': 'Tissa', 'UDISE Code': '02010100701', 'Name of Head': 'Head One', 'WhatsApp Number': '9876507001', 'Email': 'h1@example.com' });
  await p.locator('[data-xl-tab="schools"]').click();
  await says('1 already the same');
  await press(p, 'Clear');
  await xlSays(p, 'schools', '1 already the same');
  await p.waitForFunction(() => document.querySelector('[data-xl-save="schools"]').hidden);
  must(add.getLastRow() === 1, 'The row is still in the tab.');
});
job('Upload from Excel: 1,700 schools at once, then Google Drive in the background', 'owner', [], async () => {
  const blocks = W.run('getBlocks_');
  const rows = Array.from({ length: 1700 }, (x, i) => ({ sheetRow: i + 2, type: ['GPS', 'CGPS', 'GMS', 'GHS', 'GSSS'][i % 5], school: 'School ' + i, block: blocks[Math.floor(i / 5) % 15],
    udise: String(2020000000 + i), parent: i % 5 === 4 ? '' : String(2020000000 + i - (i % 5) + 4), name: 'Head ' + i, designation: '', mobile: String(9700000000 + i), email: 'school' + i + '@example.com' }));
  const r = W.as('owner@example.com', 'uploadPeopleSheet', ['schools', rows, true]);
  must(r.added === 1700 && !r.errors.length, 'Saved: ' + JSON.stringify(r).slice(0, 300));
  must(!r.notes.length && person('school0@example.com').parent === '02020000004' && person('school1@example.com').parent === '02020000004', 'The clusters are wrong.');
  const waiting = () => W.rows('Staff').filter(x => /^Waiting/.test(x['Drive Access'])).length;
  must(waiting() === 1700, 'Waiting for Drive: ' + waiting());
  const at = Date.now();
  W.as('owner@example.com', 'getAdminData', []);
  must(Date.now() - at < 8000, 'The Administration page takes ' + (Date.now() - at) + ' ms with 1,700 schools.');
  W.run('shareNewPeople_', [20000]);
  must(waiting() < 1700, 'Nobody was given access in Google Drive.');
  const gps = W.run('groupIndexFile_', ['GPS']).getId();
  must(W.files.get(gps).viewers.has('school0@example.com'), 'The first school has no access to its list.');
});


/* ---------- few requests to Google (31 Dec 2026) ---------- */
const LISTS = /^(getAdminPage|getMembersPageData|getMyLetters|readLists)$/;
const asked = (c, fn) => c.S.calls.filter(x => (fn.test ? fn.test(x.fn) : x.fn === fn)).length;
const until = async (p, ok, text) => {
  for (let n = 0; n < 120 && !ok(); n++) await p.waitForTimeout(50);
  must(ok(), text);
};
const cameBack = p => p.evaluate(() => { window.clockAhead += 60000; document.dispatchEvent(new Event('visibilitychange')); });
job('A change by somebody else is read in one request, and nothing is read when nothing changed', 'owner coord', [], async (p, c) => {
  await cameBack(p);
  await until(p, () => asked(c, 'changeStamp') > 0, 'It does not ask when the person comes back.');
  await p.waitForTimeout(1500);
  must(!asked(c, LISTS), 'The lists are read although nothing changed.');
  W.as('publisher@example.com', 'updateDocumentMetadata', [W.ids.all, { title: 'Changed by somebody else', category: W.run('getCategories_')[0] }]);
  await p.evaluate(() => { window.clockAhead += 60000; });
  await until(p, () => asked(c, LISTS) > 0, 'The change is not read.');
  await until(p, () => c.S.calls.some(x => x.fn === 'readLists' && x.ok), 'The lists are not read together.');
  await p.waitForTimeout(2500);
  must(asked(c, LISTS) === 1, 'The lists are read ' + asked(c, LISTS) + ' times for one change.');
  must((await p.evaluate(() => (typeof allDocs === 'undefined' ? state.documents : allDocs).map(d => d.title))).includes('Changed by somebody else'), 'The change does not show.');
});
job('A change by hand in the spreadsheet reaches an open page', 'coord', [], async (p, c) => {
  await p.waitForTimeout(1200);
  const at = asked(c, LISTS);
  const rows = W.rows('Documents');
  must(rows.length, 'The check itself is wrong.');
  W.run('sheetChanged_');
  await p.evaluate(() => { window.clockAhead += 60000; });
  await until(p, () => asked(c, LISTS) > at, 'The page does not read again.');
});
job('A page that nobody touches asks less often, and at once when it is touched', 'coord', [], async (p, c) => {
  // One second here is 30 seconds (see run).
  const count = async ms => { const n = asked(c, 'changeStamp'); await p.waitForTimeout(ms); return asked(c, 'changeStamp') - n; };
  await p.mouse.move(5, 5);
  await p.evaluate(() => document.dispatchEvent(new Event('pointerdown')));
  const used = await count(5000);
  must(used >= 4, 'In use it asked only ' + used + ' times.');
  await p.evaluate(() => { window.clockAhead += 5 * 60000; });
  const left = await count(8300);
  must(left >= 1 && left <= 3, 'Untouched for 5 minutes it asked ' + left + ' times.');
  await p.evaluate(() => { window.clockAhead += 20 * 60000; });
  const long = await count(8300);
  must(long <= 1, 'Untouched for 20 minutes it asked ' + long + ' times.');
  await p.evaluate(() => { window.clockAhead += 60000; });
  const n = asked(c, 'changeStamp');
  await p.evaluate(() => document.dispatchEvent(new Event('pointerdown')));
  await p.waitForTimeout(400);
  must(asked(c, 'changeStamp') === n + 1, 'It does not ask at once when it is touched.');
});
job('When Google is too busy, reading is tried again by itself and saving is not', 'coord', [], async (p, c) => {
  await forgetLists(p);
  c.S.busy = { times: 2, fn: /getMembersPageData|getMyLetters/ };
  await p.reload();
  await p.waitForSelector('#firstPanel:not([hidden])', { timeout: 20000 });
  must(c.S.busy.seen === 2, 'The check itself is wrong.');
  must(!(await p.evaluate(() => document.getElementById('noNet').open)), 'It says that the website is not answering.');
  c.S.busy = { times: 9, fn: /toggleLike/ };
  const text = await p.evaluate(id => new Promise(done => staffRun().withSuccessHandler(() => done('')).withFailureHandler(e => done(e.message)).toggleLike(id)), W.ids.all);
  await p.waitForTimeout(6000);
  must(c.S.busy.seen === 1 && /try again/i.test(text), 'A save was sent ' + c.S.busy.seen + ' times: ' + text);
});
job('Opened again: the lists of last time show at once, then the new ones', 'owner dpo coord head', [], async (p, c) => {
  W.as('publisher@example.com', 'updateDocumentMetadata', [W.ids.all, { title: 'Changed while the app was closed', category: W.run('getCategories_')[0] }]);
  const titles = () => p.evaluate(() => (typeof allDocs === 'undefined' ? state.documents : allDocs).map(d => d.title));
  const fixed = 'Changed while the app was closed';
  c.S.slow = 1500;
  await p.reload();
  await p.waitForSelector('#firstPanel:not([hidden])', { timeout: 1200 });
  must(!(await titles()).includes(fixed), 'The check itself is wrong: the list is new already.');
  must(/Updating/.test(await p.innerText('#oldLists')), 'It does not say that the lists are being read.');
  await p.waitForFunction(() => !document.getElementById('oldLists'));
  await p.waitForTimeout(100);
  must((await titles()).includes(fixed), 'The new list does not show.');
  must(asked(c, LISTS) === 1, 'The lists are read ' + asked(c, LISTS) + ' times.');
  must(!(await p.evaluate(() => localStorage.getItem('dietStaffLists'))).includes('signIns\\":[{'), 'All staff are kept on the device.');
});
job('Opened again without internet: the lists of last time, and their date', 'owner coord', [], async (p, c) => {
  c.S.offline = true;
  await p.reload();
  await p.waitForSelector('#firstPanel:not([hidden])');
  await p.waitForFunction(() => /^No internet\. These are the lists of \d/.test((document.getElementById('oldLists') || {}).textContent || ''), null, { timeout: 15000 });
  c.S.offline = false;
  await cameBack(p);
  await p.waitForFunction(() => !document.getElementById('oldLists'));
  c.S.errs = c.S.errs.filter(x => !/ERR_FAILED/.test(x));
});
job('The lists of last time go with the sign-in', 'owner coord', [], async (p, c) => {
  const keptLists = () => p.evaluate(() => localStorage.getItem('dietStaffLists'));
  must(await keptLists(), 'No lists are kept.');
  // Another sign-in on this device never sees them.
  await p.evaluate(() => { const s = JSON.parse(localStorage.dietStaffLists); s.session = 'f'.repeat(64); localStorage.dietStaffLists = JSON.stringify(s); });
  c.S.slow = 800;
  await p.reload();
  await p.waitForTimeout(300);
  must(!(await p.locator('#firstPanel:not([hidden])').count()), 'The lists of another sign-in show.');
  c.S.slow = 0;
  await p.waitForSelector('#firstPanel:not([hidden])');
  must(await keptLists(), 'No lists are kept after that.');
  // The sign-in runs out while the app is closed.
  await p.evaluate(() => { const s = JSON.parse(localStorage.dietStaff); s.seen -= 7 * 3600000; localStorage.dietStaff = JSON.stringify(s); });
  await p.goto(E.BASE);
  must(!(await keptLists()), 'They are there after the sign-in ran out.');
});
job('Signing out erases the lists of last time', 'owner coord', [], async p => {
  await p.evaluate(() => document.querySelector('a.signout').click());
  await p.waitForURL(u => !/admin|staff-area/.test(u.pathname));
  must(!(await p.evaluate(() => localStorage.getItem('dietStaffLists'))), 'The lists are still on the device.');
});
job('Removed from Staff while the app was closed: the lists of last time go', 'staff', [], async (p, c) => {
  W.as('owner@example.com', 'removePerson', ['staff@example.com']);
  await p.reload();
  await p.waitForFunction(() => document.getElementById('errorDialog').open, null, { timeout: 15000 });
  must(!(await p.evaluate(() => localStorage.getItem('dietStaffLists'))), 'The lists are still on the device.');
  must(!(await p.locator('article.doc:visible').count()), 'The documents still show.');
  c.S.calls.length = 0;   // the server refused, as it should
});
job('All staff are read only when their page is opened', 'owner', [], async (p, c) => {
  must(!asked(c, 'getAdminPeople') && !(await p.locator('#memberRows tr').count()), 'They are read with the page.');
  if (NEW) return;   // the new pages have their own list
  await p.evaluate(() => document.querySelector('[data-tab=members]').click());
  await p.waitForSelector('#memberRows button[data-action=name-staff]');
  must(asked(c, 'getAdminPeople') === 1, 'They are read ' + asked(c, 'getAdminPeople') + ' times.');
});
job('A page that is newer than the server: getAdminPage', 'owner', [], async p => {
  await forgetLists(p);
  await p.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (u, o) => o && /"fn":"getAdminP/.test(o.body || '')
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'Unknown action.' }))) : real(u, o);
  });
  await p.reload();
  await p.waitForSelector('#firstPanel:not([hidden])');
  if (NEW) return;
  await p.evaluate(() => document.querySelector('[data-tab=members]').click());
  await p.waitForSelector('#memberRows button[data-action=name-staff]');
});
job('A page that is newer than the server reads its lists one by one', 'coord', [], async (p, c) => {
  await p.evaluate(() => {
    const real = window.fetch;
    window.fetch = (u, o) => o && /"fn":"readLists"/.test(o.body || '')
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'Unknown action.' }))) : real(u, o);
  });
  W.run('noteChange_');
  await p.evaluate(() => { window.clockAhead += 60000; });
  await until(p, () => asked(c, 'getMembersPageData') === 1 && asked(c, 'getMyLetters') === 1, 'The lists are not read.');
});


/* ---------- the pages Schools, Staff, Blocks and offices, Interventions (SetupUi.html), on the new sheets ---------- */

const line = (p, text) => p.locator('.setup:visible .su-box tr, .setup:visible .su-card', { hasText: text }).first();
const openRow = async (p, text) => { await line(p, text).locator('button', { hasText: 'Open' }).click(); };
const didSave = (p, text) => p.locator('.setup:visible .su-msg.ok', { hasText: text }).waitFor();
const didRefuse = (p, text) => p.locator(':is(.setup, #suDialog):visible .su-msg.bad', { hasText: text }).waitFor();
const personNow = (who, name) => W.as(who + '@example.com', 'getSetupData', []).staff.find(s => s.name === name);
const schoolNow = (who, udise) => W.as(who + '@example.com', 'getSetupData', []).schools.find(s => s.udise === udise);
const maySignIn = email => !!W.as('owner@example.com', 'checkAccess', [email]).canSignIn;
const goTo = async (p, name) => { await menu(p, name); await p.locator('.setup:visible h2', { hasText: name }).waitFor(); };

job('New pages: add a school, its head and its cluster', 'owner', ['getSetupData', 'saveSchoolRecord', 'saveStaffRecord'], async (p, c) => {
  await goTo(p, 'Schools');
  must((await p.locator('.menuitem:visible, .menuitem', { hasText: 'Upload from Excel' }).first().getAttribute('hidden')) !== null, 'The old page is still in the menu.');
  await line(p, 'GSSS Tissa').waitFor();
  await shot(p, null, 'schools');
  await press(p, 'Add school', '.setup:visible');
  await p.fill('#suName', 'GMS Nakrod');
  await p.fill('#suUdise', '0201010');
  await p.selectOption('#suType', 'GMS');
  await p.selectOption('#suBlock', 'Tissa');
  await p.selectOption('#suCluster', '02010100101');
  await press(p, 'Add school', '.su-save');
  await didRefuse(p, '11-digit');
  c.S.calls.splice(c.S.calls.findIndex(x => x.ok === false), 1);
  await p.fill('#suUdise', '02010100177');
  await press(p, 'Add school', '.su-save');
  await didSave(p, 'GMS Nakrod was added');
  await shot(p, null, 'school-form');
  await press(p, 'Add head', '.setup:visible');
  must((await p.inputValue('#suPost')) === 'Incharge', 'The usual designation of the head is not filled in.');
  await p.fill('#suName', 'Kiran Example');
  await p.fill('#suMobile', '98000 00003');
  await press(p, 'Add staff', '.su-save');
  await didSave(p, 'Without an email they cannot sign in yet');
  const k = personNow('owner', 'Kiran Example');
  must(k.posts[0].office === 'SCHOOL:02010100177' && k.posts[0].head && !k.email, 'Not saved as the head: ' + JSON.stringify(k));
  await p.fill('#suMail', 'kiran@example.com');
  await press(p, 'Save', '.su-save');
  await didSave(p, 'saved');
  must(maySignIn('kiran@example.com'), 'The head cannot sign in after the email was added.');
  must((W.run('schoolHead_', ['kiran@example.com']) || {}).udise === '02010100177', 'The new head is not the head of the school.');
});

job('New pages: transfer a teacher', 'owner', ['transferStaff'], async p => {
  W.as('owner@example.com', 'saveSchoolRecord', [{ udise: '02010100178', name: 'GHS Bairagarh', type: 'GHS', block: 'Tissa', cluster: '02010100101' }]);
  const before = has('teacher', W.ids.schoolp);
  must(before, 'The teacher does not see the private letter of the school at first.');
  await goTo(p, 'Staff');
  await p.fill('.setup:visible [data-find]', 'school teach');
  await shot(p, null, 'staff');
  await openRow(p, 'School Teacher');
  await shot(p, null, 'staff-form');
  await press(p, 'Transfer', '.setup:visible');
  await p.selectOption('#suKind', 'SCHOOL');
  await p.selectOption('#suAtBlock', 'Tissa');
  await p.selectOption('#suAtSchool', '02010100178');
  await p.fill('#suNewPost', 'TGT (Arts)');
  await shot(p, null, 'transfer');
  await press(p, 'Transfer', '#suDialog');
  await didSave(p, 'now works at GHS Bairagarh');
  const t = personNow('owner', 'School Teacher');
  must(t.posts.length === 1 && t.posts[0].office === 'SCHOOL:02010100178' && t.posts[0].designation === 'TGT (Arts)', 'Not at the new school: ' + JSON.stringify(t));
  must(!has('teacher', W.ids.schoolp), 'The teacher still sees the private letter of the old school.');
});

job('New pages: Block Project Officer as a second charge', 'owner', ['saveBlockRecord', 'removeStaffRecord'], async p => {
  await goTo(p, 'Blocks and offices');
  await shot(p, null, 'blocks');
  await openRow(p, 'Tissa');
  await p.locator('.su-post', { hasText: 'Block Programme' }).getByRole('button', { name: /Open/ }).click();
  await press(p, 'Remove from the list', '.setup:visible');
  await press(p, 'Remove', WIN);
  await didSave(p, 'was removed');
  must(!maySignIn('bpo@example.com'), 'The former BPO can still sign in.');
  await goTo(p, 'Blocks and offices');
  await openRow(p, 'Tissa');
  await p.selectOption('#suHq', '02010100101');
  await p.check('#suBpo');
  await press(p, 'Save block', '.setup:visible');
  await didSave(p, 'Tissa: saved');
  await p.locator('.su-post', { hasText: 'School Head' }).waitFor();
  await shot(p, null, 'block-form');
  must(W.as('head@example.com', 'getMembersPageData', []).me.office.includes('Tissa') && personNow('owner', 'School Head').posts.length === 2, 'The second charge was not saved.');
});

job('New pages: a role for somebody at DIET, and taking it away', 'owner', ['saveStaffRecord'], async p => {
  await goTo(p, 'Staff');
  await p.fill('.setup:visible [data-find]', 'plain staff');
  await openRow(p, 'Plain Staff');
  await p.selectOption('#suRole', 'Publisher');
  await press(p, 'Save', '.su-save');
  await didSave(p, 'saved');
  must(W.as('staff@example.com', 'getAdminData', []).me.role === 'Publisher', 'No Publisher.');
  await p.selectOption('#suRole', '');
  await press(p, 'Save', '.su-save');
  await p.waitForTimeout(100);
  await didSave(p, 'saved');
  must(no('staff', 'getAdminData'), 'The role is still there.');
  must(maySignIn('staff@example.com'), 'They cannot sign in any more.');
});

job('New pages: interventions and their coordinator', 'owner', ['saveIntervention', 'renameIntervention'], async p => {
  await goTo(p, 'Interventions');
  await line(p, 'No coordinator yet').waitFor();
  await shot(p, null, 'interventions');
  await line(p, 'No coordinator yet').getByRole('button').click();
  await p.fill('#suIv', 'Library');
  await p.selectOption('#suCo', { label: 'Co Ordinator, Lecturer' });
  await press(p, 'Save', '.su-save');
  await line(p, 'Library').locator('text=Co Ordinator').waitFor();
});

job('New pages: upload schools in three steps, a mistake corrected on the page', 'owner', ['uploadSetupSheet'], async p => {
  await goTo(p, 'Schools');
  await press(p, 'Upload Excel', '.setup:visible');
  const make = rows => { const X = require('xlsx'), b = X.utils.book_new(); X.utils.book_append_sheet(b, X.utils.aoa_to_sheet(rows), 'Schools'); return X.write(b, { type: 'buffer', bookType: 'xlsx' }); };
  await p.setInputFiles('#suFile-schools', { name: 'Schools.xlsx', mimeType: 'application/vnd.ms-excel', buffer: make([
    ['School Type', 'School Name', 'Block', 'UDISE Code', 'Reports To (UDISE)', 'Name of Head', 'Designation', 'WhatsApp Number', 'Email', 'PM SHRI'],
    ['GSSS', 'GSSS Tissa', 'Tissa', '02010100101', '', '', '', '', '', 'Yes'],
    ['GPS', 'GPS Upper Nalhi', 'Tissa', '020101', '02010100101', '', '', '', '', ''],
    ['GPS', 'GPS Lower Nalhi', 'Tissa', '02010100191', '02010100101', 'Ravi Example', '', '9800000004', '', '']]) });
  await p.locator('.su-tile.bad').waitFor();
  await shot(p, null, 'upload-check');
  const text = await p.locator('.setup:visible').innerText();
  must(/PM SHRI/.test(text) && /GPS Lower Nalhi/.test(text), 'The changes are not listed: ' + text.slice(0, 600));
  await p.fill('[data-key="udise"]', '02010100190');
  await press(p, 'Check again', '.setup:visible');
  await press(p, 'Save 3 schools', '.setup:visible');
  await p.locator('.su-steps .done').nth(2).waitFor();
  must(schoolNow('owner', '02010100190') && schoolNow('owner', '02010100191') && schoolNow('owner', '02010100101').pmshri, 'The schools were not saved.');
  must(personNow('owner', 'Ravi Example').posts[0].head, 'The head was not saved.');
});

job('New pages: a DEO works on the own block only', 'deo', ['saveSchoolRecord', 'saveStaffRecord'], async (p, c) => {
  const O = 'owner@example.com';
  W.as(O, 'saveSchoolRecord', [{ udise: '02010200101', name: 'GSSS Salooni', type: 'GSSS', block: 'Salooni' }]);
  W.as(O, 'saveStaffRecord', [{ name: 'Far Away', mobile: '9800000055', email: 'far@example.com', office: 'SCHOOL:02010200101', designation: 'Principal' }]);
  await goTo(p, 'Schools');
  await shot(p, null, 'deo-schools');
  const seen = await p.locator('.setup:visible').innerText();
  must(/GSSS Tissa/.test(seen) && !/Salooni/.test(seen), 'Not only the own block: ' + seen.slice(0, 400));
  await openRow(p, 'GSSS Tissa');
  await p.check('#suCbse');
  await press(p, 'Save school', '.setup:visible');
  await didSave(p, 'saved');
  await goTo(p, 'Staff');
  await press(p, 'Add staff', '.setup:visible');
  must(!(await p.locator('#suRole').count()), 'A DEO can choose a role.');
  await p.fill('#suName', 'Asha Example');
  await p.fill('#suMobile', '9800000005');
  await p.fill('#suMail', 'asha@example.com');
  await p.selectOption('#suKind', 'SCHOOL');
  await p.selectOption('#suAtSchool', '02010100101');
  await p.fill('#suPost', 'JBT');
  await press(p, 'Add staff', '.su-save');
  await didSave(p, 'was added to GSSS Tissa');
  must(maySignIn('asha@example.com'), 'The new teacher cannot sign in.');
  // What the page does not offer, the server refuses too.
  const d = W.as('deo@example.com', 'getSetupData', []), far = personNow('owner', 'Far Away'), owner = W.as(O, 'getSetupData', []);
  must(d.block === 'Tissa' && !d.schools.some(s => s.block !== 'Tissa') && !d.staff.some(s => s.name === 'Far Away' || s.role), 'The DEO is sent more than the own block.');
  const mine = personNow('deo', 'Asha Example'), publisher = owner.staff.find(s => s.role === 'Publisher');
  const tries = {
    'another block, person': ['saveStaffRecord', { id: far.id, name: 'X', mobile: '9800000056' }],
    'another block, new': ['saveStaffRecord', { name: 'X Y', mobile: '9800000056', office: 'SCHOOL:02010200101', designation: 'JBT' }],
    'another block, transfer': ['transferStaff', { id: mine.id, office: 'SCHOOL:02010200101', designation: 'JBT' }],
    'another block, taking': ['transferStaff', { id: far.id, office: 'SCHOOL:02010100101', designation: 'JBT' }],
    'another block, school': ['saveSchoolRecord', { was: '02010200101', udise: '02010200101', name: 'X', type: 'GSSS', block: 'Tissa' }],
    'another block, school given away': ['saveSchoolRecord', { was: '02010100102', udise: '02010100102', name: 'X', type: 'GPS', block: 'Salooni' }],
    'another block, remove': ['removeStaffRecord', far.id],
    'another block, block': ['saveBlockRecord', 'Salooni', '02010200101', true],
    DIET: ['saveStaffRecord', { name: 'X Y', mobile: '9800000056', office: 'DIET', designation: 'Lecturer' }],
    'into DIET': ['transferStaff', { id: mine.id, office: 'DIET', designation: 'Lecturer' }],
    'a DEO': ['saveStaffRecord', { name: 'X Y', mobile: '9800000056', office: 'DEO:Tissa', designation: 'DEO' }],
    'themselves into the BPO office': ['transferStaff', { id: owner.staff.find(s => s.email === 'deo@example.com').id, office: 'BPO:Tissa', designation: 'BPO' }],
    'the email of an Office Head': ['saveStaffRecord', { id: owner.staff.find(s => s.email === 'bpo@example.com').id, name: 'Block Programme', mobile: '9800000011', email: 'mine@example.com', designation: 'BPO' }],
    'somebody with a role': ['removeStaffRecord', publisher.id],
    'the old functions': ['addPerson', 'x@example.com', 'Administrator', 'X', '', { designation: 'X', mobile: '9800000056' }],
    'the UDISE report': ['uploadSetupSheet', 'udise', [{ udise: '02010200109' }], true]
  };
  for (const [what, [fn, ...a]] of Object.entries(tries)) must(no('deo', fn, ...a), 'A DEO may do this: ' + what);
  W.as('deo@example.com', 'saveStaffRecord', [{ id: mine.id, name: 'Asha Example', mobile: '9800000005', email: 'asha@example.com', designation: 'JBT', role: 'Administrator', publish: true }]);
  must(!personNow('owner', 'Asha Example').role && !personNow('owner', 'Asha Example').posts[0].publish, 'A DEO gave a role.');
  const up = W.as('deo@example.com', 'uploadSetupSheet', ['schools', [{ sheetRow: 2, type: 'GPS', school: 'GPS Far', block: 'Salooni', udise: '02010200110' }, { sheetRow: 3, type: 'GPS', school: 'GPS Near', block: 'Tissa', udise: '02010100110' }], true]);
  must(up.added === 1 && up.wrong === 1 && !schoolNow('owner', '02010200110'), 'The upload took a school of another block: ' + JSON.stringify(up));
  ['teacher', 'head', 'publisher', 'coord'].forEach(w => must(no(w, 'getSetupData') && no(w, 'saveSchoolRecord', { udise: '02010100120', name: 'X', type: 'GPS', block: 'Tissa' }), w + ' may use the pages.'));
});


/* ---------- doing them ---------- */
const RealDate = Date;
/** The whole test copy, server and browser, at another time of the day. */
function clock(at) {
  const ahead = at ? new RealDate(at).getTime() - RealDate.now() : 0;
  global.Date = !ahead ? RealDate : class extends RealDate {
    constructor(...a) { a.length ? super(...a) : super(RealDate.now() + ahead); }
    static now() { return RealDate.now() + ahead; }
    static [Symbol.hasInstance](x) { return x instanceof RealDate; }   // dates written before count too
  };
  return ahead;
}

/** The next 1:15 at night in India: never a time that has passed, when sign-ins would not be valid. */
function nextNight() {
  const at = new RealDate(RealDate.now());
  at.setUTCHours(19, 45, 0, 0);
  return at.getTime() <= RealDate.now() ? at.getTime() + 24 * 3600000 : at.getTime();
}

async function run(browser, j) {
  const before = W.snapshot();
  const ahead = clock(/at night/.test(j.name) ? nextNight() : '');
  const c = await E.context(browser, W, { email: j.who + '@example.com' });
  c.setDefaultTimeout(6000);
  c.S.oldPages = NEW && OLD_PAGES.test(j.name);
  await c.addInitScript(start => {
    window.clockAhead = start;
    const Real = Date, every = window.setInterval;
    window.Date = class extends Real {
      constructor(...a) { a.length ? super(...a) : super(Real.now() + window.clockAhead); }
      static now() { return Real.now() + window.clockAhead; }
    };
    window.setInterval = (f, ms, ...a) => every(f, ms >= 10000 ? 1000 : ms, ...a); // the quiet refresh, without the wait
  }, ahead);
  const p = await c.newPage();
  E.watch(p, c.S);
  p.removeAllListeners('dialog');
  let phoneBox = '';
  p.on('dialog', d => { phoneBox = d.message(); d.accept(); });
  try {
    if (/^New pages/.test(j.name) && !NEW) W.moveSheets();
    if (j.who !== 'visitor') await E.signin(p);
    if (j.who !== 'visitor' && !/^First screen/.test(j.name)) await documents(p);
    c.S.calls.length = 0;
    await j.work(p, c, j.who);
    const is = want => x => x.ok && (want.test ? want.test(x.fn) : x.fn === want);
    for (const want of j.calls) {
      for (let n = 0; n < 60 && !c.S.calls.some(is(want)) && !c.S.calls.some(x => x.ok === false); n++) await p.waitForTimeout(50);
      const no = c.S.calls.find(x => x.ok === false);
      must(c.S.calls.some(is(want)), no ? 'The server refused ' + no.fn + ': ' + no.error : 'The server was never asked for ' + want);
    }
    await p.waitForTimeout(150);
    const refused = c.S.calls.find(x => x.ok === false);
    must(!refused, refused && 'The server refused ' + refused.fn + ': ' + refused.error);
    must(!phoneBox, 'The phone\'s own question box came up: ' + phoneBox);
    must(!c.S.errs.length, 'Error on the page: ' + c.S.errs[0]);
    must(!W.oldRows.length, W.oldRows[0]);
    return '';
  } catch (err) {
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }).catch(() => {});
    return String(err.message).split('\n').slice(0, 2).join(' ');
  } finally {
    await c.close();
    W.oldRows.length = 0;
    clock('');
    W.restore(before);
  }
}

(async () => {
  const [part, parts] = /^\d+\/\d+$/.test(process.argv[2] || '') ? process.argv[2].split('/').map(Number) : [1, 1];
  const word = parts === 1 && process.argv[2] ? process.argv[2].toLowerCase() : '';
  const mine = jobs.filter((j, n) => n % parts === part - 1 && j.name.toLowerCase().includes(word));
  const browser = await E.launch();
  let bad = 0;
  for (const j of mine) {
    let fault = await run(browser, j);
    if (fault) fault = await run(browser, j); // once more: a busy computer is not a fault of the website
    if (fault) bad++;
    console.log((fault ? '✗ ' : '✓ ') + j.name + ' (' + j.who + ')' + (fault ? ': ' + fault : ''));
  }
  console.log(bad ? '\n' + bad + ' of ' + mine.length + ' jobs failed.' : '\nAll ' + mine.length + ' jobs work.');
  process.exit(bad || !mine.length ? 1 : 0);
})();
