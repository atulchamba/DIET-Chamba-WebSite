'use strict';
/**
 * Who may open which document (Viewer.gs): each kind of user opens exactly the documents that their own
 * lists show, and someone who is not registered opens none. Needs no browser.
 */
const W = require('./seed.js')();
const LINK = /drive\.google\.com\/(?:file\/d\/|uc\?export=download&id=)([\w-]+)/;
const faults = [];
const titles = {};
W.run('getAllDocuments_').forEach(d => (titles[d.fileId] = d.title + ' (' + d.visibility + ', ' + d.status + ')'));
const files = [...W.files.values()].filter(f => f.kind === 'file');

function shownTo(email) {
  const ids = new Set();
  const walk = x => {
    if (!x || typeof x !== 'object') return;
    Object.values(x).forEach(v => {
      const link = typeof v === 'string' && LINK.exec(v);
      if (link) ids.add(link[1]);
      else walk(v);
    });
  };
  ['getMembersPageData', 'getMyLetters', 'getAdminData'].forEach(fn => {
    try {
      walk(W.as(email, fn, []));
    } catch (e) {
      /* not a page of this person */
    }
  });
  return ids;
}

const people = W.run('getPeople_').map(p => p.email).concat('letteronly@example.com', 'stranger@example.com', 'owner@example.com');
new Set(people).forEach(email => {
  const shown = shownTo(email);
  let opened = 0;
  files.forEach(f => {
    let ok = true;
    try {
      W.as(email, 'openDocument', [f.id]);
      opened++;
    } catch (e) {
      ok = false;
    }
    if (ok !== shown.has(f.id)) faults.push(email + (ok ? ' can open a document not in their lists: ' : ' cannot open a document in their lists: ') + (titles[f.id] || f.name));
  });
  if (email === 'stranger@example.com' && opened) faults.push('Someone not registered can open documents.');
  console.log('✓ ' + email + ': ' + opened + ' documents');
});

// Replace file: who may, and who can still open the old file.
const again = { data: Buffer.from('%PDF-1.4 the right scan').toString('base64'), fileName: 'right.pdf', mimeType: 'application/pdf' };
const doc = id => W.run('documentsById_')[id];
const change = (email, id, more) => {
  const d = doc(id);
  return W.as(email, 'updateDocumentMetadata', [id, Object.assign({ title: d.title, category: d.category }, more)]);
};
const refused = (what, go) => {
  try {
    go();
    faults.push('Allowed, but must not be: ' + what);
  } catch (e) {
    /* refused, as it must be */
  }
};
const I = W.ids;
W.as('owner@example.com', 'updateDocumentStatus', [I.up, 'All users', 'Published']);
refused('an Uploader replaces the file of a published document', () => change('uploader@example.com', I.up, { file: again }));
refused('an Uploader publishes with Edit', () => change('uploader@example.com', I.up, { publishing: { visibility: 'All users', status: 'Published' } }));
refused('a head replaces a file of another office', () => change('head@example.com', I.dpo, { file: again }));
refused('the DPO edits a document of a school', () => change('dpo@example.com', I.school, { file: again }));
refused('a program as the new file', () => change('owner@example.com', I.all, { file: Object.assign({}, again, { fileName: 'x.exe' }) }));
refused('the AI reads a document for someone who may not edit it', () => W.as('head@example.com', 'suggestDocumentMetadata', [{ documentId: I.dpop }]));
const waits = Object.values(W.run('documentsById_')).find(d => d.title === 'New letter by coordinator');
refused('the file of a letter that waits for approval is replaced', () => change('owner@example.com', waits.id, { file: again }));
refused('a letter that waits for approval is published with Edit', () => change('owner@example.com', waits.id, { publishing: { visibility: 'All users', status: 'Published' } }));
// A letter with a reply keeps its file, for everyone, and so do its enclosures.
const annex = Object.values(W.run('documentsById_')).find(d => d.enclosureOf === I.priv);
refused('an Administrator replaces the file of a letter that has a reply', () => change('owner@example.com', I.priv, { file: again }));
refused('an Administrator replaces an enclosure of a letter that has a reply', () => change('owner@example.com', annex.id, { file: again }));
refused('the DPO replaces the file of a letter whose reply is closed', () => change('dpo@example.com', I.dpo, { file: again }));
change('dpo@example.com', I.dpo, { description: 'Other details can still be changed' });
if (doc(I.dpo).description !== 'Other details can still be changed') faults.push('The details of a letter with a reply cannot be changed.');
W.as('owner@example.com', 'updateDocumentStatus', [I.long, 'Private', 'Published']);
const wrong = doc(I.long).fileId;
change('owner@example.com', I.long, { file: again });
if (doc(I.long).fileId === wrong) faults.push('The file was not replaced.');
const got = W.as('staff@example.com', 'openDocument', [wrong]);
if (!/right scan/.test(Buffer.from(got.data, 'base64').toString())) faults.push('A reader still gets the replaced file.');
if (/right scan/.test(Buffer.from(W.as('owner@example.com', 'openDocument', [wrong]).data, 'base64').toString())) faults.push('The owner cannot open the old file.');
const left = W.files.get(wrong);
if (left.access !== 'PRIVATE' || [...left.viewers].length) faults.push('The old file is still shared with ' + [...left.viewers].join(', '));
if (![...W.files.get(doc(I.long).fileId).viewers].includes('coord@example.com')) faults.push('Who has the letter for action did not get the new file.');

// Read here, but not taken away: a Private document for someone who can only read it.
const priv = { id: doc(I.priv).fileId };
if (W.as('staff@example.com', 'openDocument', [priv.id]).canSave) faults.push('A Private document offers Print and Download to a reader.');
try {
  W.as('staff@example.com', 'openDocument', [priv.id, true]);
  faults.push('A Private document can be downloaded by a reader.');
} catch (e) {
  /* refused, as it must be */
}

if (faults.length) console.log('\n✗ ' + faults.join('\n✗ '));
process.exit(faults.length ? 1 : 0);
