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

// Read here, but not taken away: a Private document for someone who can only read it.
const priv = files.find(f => /^Private to DIET staff/.test(titles[f.id] || ''));
if (W.as('staff@example.com', 'openDocument', [priv.id]).canSave) faults.push('A Private document offers Print and Download to a reader.');
try {
  W.as('staff@example.com', 'openDocument', [priv.id, true]);
  faults.push('A Private document can be downloaded by a reader.');
} catch (e) {
  /* refused, as it must be */
}

if (faults.length) console.log('\n✗ ' + faults.join('\n✗ '));
process.exit(faults.length ? 1 : 0);
