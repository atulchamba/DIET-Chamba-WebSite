/**
 * DIET Chamba WebSite - documents open from the database spreadsheet (user, 28 Dec 2026: "all the
 * documents should open when clicked from within the database").
 *
 * The titles, document numbers and file IDs in the sheets become links to the file in Google Drive.
 * Only the link of a cell changes, never its text, so the website reads the sheets as before.
 * Saving a row again takes its links away, and a new row has none. So the links are checked when the
 * spreadsheet is opened (sheetOpened_) and by the 15-minute timer, and a save on the website never waits.
 */

const SHEET_LINKS = {
  TRIGGER_PROP: 'SHEET_LINKS_TRIGGER',   // the spreadsheet whose opening is watched
  CHANGE_PROP: 'SHEET_CHANGE_TRIGGER',   // the spreadsheet whose changes by hand are watched
  STAMP_PROP: 'SHEET_LINKS_STAMP',       // the last saved change (Fresh.gs) that the timer has linked
  LAST_ROWS: 1000                        // only the newest rows of a long sheet are looked at; older ones keep their links
};

/**
 * What opens from which column. Each rule gets the text of the cell, its row and the files of the
 * documents { document ID or item ID: file ID }, and returns the parts of the text that are links: [[text, address]].
 */
function sheetLinkRules_() {
  const drive = function(id) { return id ? 'https://drive.google.com/file/d/' + id + '/view' : ''; };
  const isId = function(id) { return /^[\w-]{20,100}$/.test(String(id)); };
  const file = function(text) { return isId(text) ? [[text, drive(text)]] : []; };
  // One or more IDs of documents, as in "Reply Document ID", or of items of Letter Actions.
  const ids = function(text, r, files) { return splitIds_(text).filter(function(id) { return files[id]; }).map(function(id) { return [id, drive(files[id])]; }); };
  // The title of a document whose ID, or file, stands in another column.
  const of = function(col) { return function(text, r, files) { const id = files[String(r[col])]; return id ? [[text, drive(id)]] : []; }; };
  const ofFile = function(col) { return function(text, r) { return isId(r[col]) ? [[text, drive(r[col])]] : []; }; };
  // The attachments of a saved letter: a list with their file and document IDs.
  const kept = function(text, r, files) {
    let list = [];
    try { list = JSON.parse(text) || []; } catch (e) { /* not a list */ }
    return (Array.isArray(list) ? list : []).filter(Boolean).map(function(f) { return [String(f.id || f.doc || ''), drive(f.id || files[f.doc])]; })
      .filter(function(x) { return x[0] && x[1]; });
  };
  const sheet = function(name, headers, columns) {
    const out = [];
    Object.keys(columns).forEach(function(h) { const c = headers.indexOf(h); if (c !== -1) out.push({ col: c, links: columns[h](function(x) { return headers.indexOf(x); }) }); });
    return { name: name, width: headers.length, columns: out };
  };
  const by = function(rule) { return function() { return rule; }; };
  const from = function(make, heading) { return function(at) { return make(at(heading)); }; };

  const LOG = ['Timestamp', 'Actor', 'Action', 'Target ID', 'Details'];
  return [
    sheet(APP.SHEET, DOC_HEADERS, { 'ID': by(ids), 'Title': from(ofFile, 'Drive File ID'), 'File Name': from(ofFile, 'Drive File ID'), 'Drive File ID': by(file), 'Enclosure Of': by(ids) }),
    sheet(LETTER_FORMS.SHEET, LETTER_FORMS.HEADERS, {
      'Title': function(at) { return function(text, r) { return /^https:\/\/\S+$/.test(String(r[at('Link')])) ? [[text, String(r[at('Link')])]] : []; }; },
      'Link': by(function(text) { return /^https:\/\/\S+$/.test(text) ? [[text, text]] : []; }),
      'Answers ID': by(function(text) { return isId(text) ? [[text, answersUrl_(text)]] : []; }),
      'Document ID': by(ids)
    }),
    sheet(RECEIVED.SHEET, RECEIVED.HEADERS, { 'Document ID': by(ids) }),
    sheet(SAVED_LETTERS.SHEET, SAVED_LETTERS.HEADERS, { 'Title': from(of, 'Document ID'), 'Item ID': by(ids), 'Document ID': by(ids), 'Files': by(kept) }),
    sheet(TO_SIGN.SHEET, TO_SIGN.HEADERS, { 'Document ID': by(ids), 'Item ID': by(ids) }),
    sheet(DIARY.SHEET, DIARY.HEADERS, { 'Document ID': by(ids), 'Subject': from(of, 'Document ID'), 'Item ID': by(ids) }),
    sheet(DESPATCH.SHEET, DESPATCH.HEADERS, { 'Document ID': by(ids), 'Subject': from(of, 'Document ID'), 'Item ID': by(ids),
      'Signed File ID': by(file), 'Draft File ID': by(file), 'Soft Copy File ID': by(file) }),
    sheet(LETTERS.SHEET, LETTERS.HEADERS, { 'ID': by(ids), 'Parent ID': by(ids), 'Root ID': by(ids), 'Document ID': by(ids), 'Reply Document ID': by(ids) }),
    sheet(LETTER_SOURCES.SHEET, LETTER_SOURCES.HEADERS, { 'Document ID': by(ids) }),
    sheet(FILE_HISTORY.SHEET, FILE_HISTORY.HEADERS, { 'Document ID': by(ids), 'Old File ID': by(file), 'Old File Name': from(ofFile, 'Old File ID') }),
    sheet(CATEGORY_REQUESTS_SHEET, CATEGORY_REQUEST_HEADERS, { 'Document ID': by(ids), 'Document': from(of, 'Document ID') }),
    sheet(APP.LIKES, ['Document ID', 'Liked By', 'Liked At'], { 'Document ID': by(ids) }),
    sheet(APP.INBOX_LOG, INBOX.LOG_HEADERS, { 'Source File ID': by(file), 'File Name': from(of, 'Document ID'), 'Document ID': by(ids) }),
    sheet(APP.AUDIT, LOG, { 'Target ID': by(ids) })
  ];
}

/** Runs when somebody opens the database spreadsheet on a computer. */
function sheetOpened_() {
  try { schoolTabsTick_(); } catch (e) { console.warn('Tabs of schools: ' + e.message); }   // SchoolTabs.gs
  linkSheets_();
}

/** The 15-minute timer: links what was saved since its last run, and watches the opening of the spreadsheet. */
function sheetLinksTick_() {
  const props = PropertiesService.getScriptProperties();
  const book = prop_('DATABASE_ID');
  if (props.getProperty(SHEET_LINKS.TRIGGER_PROP) !== book) {
    ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'sheetOpened_') ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger('sheetOpened_').forSpreadsheet(book).onOpen().create();
    props.setProperty(SHEET_LINKS.TRIGGER_PROP, book);
  }
  // A change made by hand in the spreadsheet reaches the open staff pages too (Fresh.gs).
  if (props.getProperty(SHEET_LINKS.CHANGE_PROP) !== book) {
    ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'sheetChanged_') ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger('sheetChanged_').forSpreadsheet(book).onChange().create();
    props.setProperty(SHEET_LINKS.CHANGE_PROP, book);
  }
  const stamp = 'at ' + changeStamp_();
  if (props.getProperty(SHEET_LINKS.STAMP_PROP) === stamp) return;
  if (linkSheets_() !== null) props.setProperty(SHEET_LINKS.STAMP_PROP, stamp);
}

/**
 * Gives every sheet its links. Looks first without the lock; only when a link is missing or wrong are those
 * sheets read again and written under the lock, so that a row cannot move in between.
 * Returns how many cells changed, or null when the website was busy (the next run does it).
 */
function linkSheets_() {
  const now = documentFiles_();
  const rules = sheetLinkRules_().filter(function(rule) { return linkSheet_(rule, now, false); });
  if (!rules.length) return 0;
  return withScriptLock_(function() {
    const files = documentFiles_();
    const n = rules.reduce(function(sum, rule) { return sum + linkSheet_(rule, files, true); }, 0);
    SpreadsheetApp.flush();   // before another run may move the rows
    return n;
  }, 10000, null);
}

/**
 * { ID: file ID }, as the sheets say now: every document, and every item of Letter Actions, which
 * opens the letter that it is about (user, 29 Dec 2026: an "Item ID" did not open).
 */
function documentFiles_() {
  const sh = db_().getSheetByName(APP.SHEET), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues().forEach(function(r) { if (r[0] && r[8]) out[String(r[0])] = String(r[8]); });
  const items = db_().getSheetByName(LETTERS.SHEET);
  if (items && items.getLastRow() >= 2) {
    items.getRange(2, 1, items.getLastRow() - 1, LC['Document ID'] + 1).getValues().forEach(function(r) {
      const file = out[String(r[LC['Document ID']])];
      if (r[LC['ID']] && file) out[String(r[LC['ID']])] = file;
    });
  }
  return out;
}

/** The cells of one sheet whose links are not as they should be; write: puts them right. */
function linkSheet_(rule, files, write) {
  const sh = db_().getSheetByName(rule.name);
  const last = sh ? sh.getLastRow() : 0;
  if (last < 2) return 0;
  const top = Math.max(2, last - SHEET_LINKS.LAST_ROWS + 1);
  const rows = sh.getRange(top, 1, last - top + 1, Math.min(rule.width, sh.getMaxColumns())).getValues();
  let changed = 0;
  rule.columns.forEach(function(c) {
    if (c.col >= rows[0].length || !rows.some(function(r) { return r[c.col]; })) return;
    const cells = sh.getRange(top, c.col + 1, rows.length, 1).getRichTextValues();
    let group = [], start = 0;   // cells below each other are written together
    const save = function() {
      if (group.length) sh.getRange(start, c.col + 1, group.length, 1).setRichTextValues(group);
      group = [];
    };
    rows.forEach(function(r, i) {
      const cell = cells[i][0];
      // Only cells with text: writing a number or a date back as text would change it.
      const fixed = typeof r[c.col] === 'string' && cell && cell.getText() ? linkedCell_(cell, c.links(cell.getText(), r, files)) : null;
      if (!fixed) { save(); return; }
      changed++;
      if (!write) return;
      if (!group.length) start = top + i;
      group.push([fixed]);
    });
    save();
  });
  return changed;
}

/** The cell with exactly these links, or null when it has them already. */
function linkedCell_(cell, links) {
  const text = cell.getText();
  const want = [];
  let at = 0;
  links.forEach(function(x) {
    const start = text.indexOf(x[0], at);
    if (start === -1) return;
    at = start + x[0].length;
    want.push([start, at, x[1]]);
  });
  const have = cell.getRuns().filter(function(run) { return run.getLinkUrl(); })
    .map(function(run) { return [run.getStartIndex(), run.getEndIndex(), run.getLinkUrl()]; });
  if (JSON.stringify(want) === JSON.stringify(have)) return null;
  const out = cell.copy().setLinkUrl(null);
  want.forEach(function(x) { out.setLinkUrl(x[0], x[1], x[2]); });
  return out.build();
}
