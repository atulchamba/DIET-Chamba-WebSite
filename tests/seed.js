// The sample office: made-up people (…@example.com), documents and letters, as the checks need them.
process.env.TZ = 'Asia/Kolkata';
const { World } = require('./google.js');
const O = 'owner@example.com';
module.exports = function (log) {
  const W = new World(O);
  const fails = [];
  const d = n => {
    const x = new Date(Date.now() + n * 864e5);
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  };
  const t = (n, f) => {
    try {
      const r = f();
      log && console.log('ok  ', n, JSON.stringify(r === undefined ? null : r).slice(0, 170));
      return r;
    } catch (e) {
      fails.push(n + ': ' + e.message);
      log && console.log('FAIL', n, e.message);
    }
  };
  const as = (e, fn, ...a) =>
    t(e.split('@')[0] + ' ' + fn + ' ' + (typeof a[0] === 'string' ? a[0] : (a[0] && a[0].title) || ''), () => W.as(e, fn, a));
  ['setupPortal', 'setupMembers', 'setupGroups'].forEach(f => t(f, () => W.run(f)));
  W.props.GEMINI_API_KEY = 'x';
  let m = 9800000000;
  const P = (e, acc, name, blk, des, x) =>
    as(O, 'addPerson', e + '@example.com', acc, name, blk || '', Object.assign({ designation: des, mobile: String(++m) }, x));
  P('admin2', 'Administrator', 'Admin Two', '', 'Lecturer');
  P('publisher', 'Publisher', 'Pub Lisher', '', 'Lecturer');
  P('uploader', 'Uploader', 'Up Loader', '', 'Clerk');
  P('dpo', 'DIET', 'Dee Pee Oh', '', 'District Project Officer');
  P('principal', 'DIET', 'Prin Cipal', '', 'Officiating Principal');
  P('staff', 'DIET', 'Plain Staff', '', 'Lecturer');
  P('coord', 'DIET', 'Co Ordinator', '', 'Lecturer');
  P('diary', 'DIET', 'Diary Clerk', '', 'Junior Office Assistant');
  P('despatch', 'DIET', 'Despatch Clerk', '', 'Senior Assistant');
  P('deo', 'DEOs', 'Dee Ee Oh', 'Tissa', 'Data Entry Operator');
  P('bpo', 'BPOs', 'Block Programme', 'Tissa', 'BPO');
  P('beeo', 'BEEOs', 'Block Elementary', 'Tissa', 'BEEO');
  P('head', 'GSSS', 'School Head', 'Tissa', 'Principal', { school: 'GSSS Tissa', udise: '02010100101' });
  P('teacher', 'GSSS', 'School Teacher', 'Tissa', 'PGT', { school: 'GSSS Tissa', udise: '02010100101' });
  P('nohead', 'GPS', 'Head Teacher', 'Tissa', 'Head Teacher', { school: 'GPS Nakrod', udise: '02010100102' });
  ['dpo', 'head', 'bpo', 'beeo'].forEach(e => as(O, 'setOfficeHead', e + '@example.com', true));
  const iv = (n, e) => {
    const p = W.run('getPeople_').find(x => x.email === e + '@example.com');
    as(O, 'saveIntervention', n, p.name, p.designation, p.mobile, p.email, 'add');
  };
  iv('Foundational Literacy and Numeracy (FLN) – निपुण भारत', 'coord');
  iv('Diary', 'diary');
  iv('Dispatch', 'despatch');
  as(O, 'saveIntervention', 'Vidya Samiksha Kendra', 'Letter Only', 'Contact', '9811111111', 'letteronly@example.com', 'add');
  as(O, 'saveIntervention', 'No coordinator yet', '', '', '', '', 'add');
  const cats = W.run('getCategories_');
  const pdf = require('fs').readFileSync(__dirname + '/files/letter.pdf').toString('base64');
  const doc = (e, o) => {
    const r = as(
      e,
      o.office ? 'saveOfficeDocument' : 'saveDocument',
      Object.assign(
        {
          title: 'Doc',
          category: cats[0],
          data: pdf,
          fileName: 'letter.pdf',
          mimeType: 'application/pdf',
          visibility: 'All users',
          status: 'Published',
          referenceNumber: 'EDN-CBA/2026/' + (++m % 1000),
          issueDate: d(-9),
          description: 'About the subject.',
          sender: 'Director of School Education, Shimla',
          addressedTo: 'All heads',
        },
        o,
      ),
    );
    return r && (r.id || (W.rows('Documents').slice(-1)[0] || {})['ID']);
  };
  const ids = {};
  ids.all = doc(O, { title: 'Date sheet of the annual examination' });
  ids.long = doc(O, {
    title:
      'जिला चम्बा के सभी राजकीय प्राथमिक पाठशालाओं के मुख्य शिक्षकों हेतु अति आवश्यक सूचना regarding submission_of_UTILISATION_CERTIFICATES_FOR_THE_FINANCIAL_YEAR_2025_26_and_compliance',
    intervention: 'Foundational Literacy and Numeracy (FLN) – निपुण भारत',
    referenceNumber: '',
    description: '',
    sender: '',
    addressedTo: '',
    issueDate: '',
  });
  ids.priv = doc(O, {
    title: 'Private to DIET staff',
    visibility: 'Private',
    audience: ['DIET'],
    intervention: 'Foundational Literacy and Numeracy (FLN) – निपुण भारत',
  });
  ids.privS = doc(O, { title: 'Private to GSSS heads', visibility: 'Private', audience: ['GSSS heads'] });
  ids.draft = doc('publisher@example.com', { title: 'Draft of a publisher', status: 'Draft', visibility: 'Private' });
  ids.up = doc('uploader@example.com', { title: 'Uploader sends a draft' });
  ids.exp = doc(O, { title: 'Expired notice', visibleUntil: d(-1) + 'T10:00' });
  ids.sch = doc(O, { title: 'Scheduled notice', visibleFrom: d(2) + 'T10:00' });
  ids.dpo = doc('dpo@example.com', { office: 1, title: 'DPO office letter' });
  ids.dpop = doc('dpo@example.com', { office: 1, title: 'DPO private letter', visibility: 'Private', privacy: { who: 'staff' } });
  ids.school = doc('head@example.com', { office: 1, title: 'School notice for all' });
  ids.schoolp = doc('head@example.com', { office: 1, title: 'School private letter', visibility: 'Private', privacy: { who: 'staff' } });
  for (let i = 1; i <= 19; i++)
    doc(O, { title: 'Circular number ' + i, category: cats[i % cats.length], fileName: i % 3 ? 'c.pdf' : 'c.pdf' });
  as(O, 'addEnclosure', { parentId: ids.all, title: 'Annexure A', data: pdf, fileName: 'a.pdf', mimeType: 'application/pdf' });
  as(O, 'addEnclosure', { parentId: ids.priv, title: 'Annexure P', data: pdf, fileName: 'p.pdf', mimeType: 'application/pdf' });
  const A = (by, docId, c, x) =>
    as(
      by,
      'assignLetter',
      Object.assign({ documentId: docId, coordinator: c, dueDate: d(5), priority: '', note: 'Please act', title: c }, x),
    );
  A(O, ids.priv, 'Co Ordinator');
  A(O, ids.all, 'Letter Only', { diaryNo: '101' });
  A('dpo@example.com', ids.dpo, 'Co Ordinator');
  A('head@example.com', ids.schoolp, 'teacher@example.com');
  A(O, ids.long, 'Diary Clerk');
  const it = e => W.as(e + '@example.com', 'getMyLetters', []).items;
  const f = {
    kind: 'Reply to the sender',
    addressedTo: 'Director, Shimla',
    referenceNumber: 'R/1',
    data: pdf,
    fileName: 'r.pdf',
    mimeType: 'application/pdf',
  };
  const c1 = it('coord')[0];
  if (c1) {
    as('coord@example.com', 'submitLetterAction', { itemId: c1.id, note: 'Reply written', files: [f], title: 'atr' });
  }
  const s1 =
    it('coord').find(x => x.title === 'DPO office letter' || (x.doc && x.doc.title === 'DPO office letter')) || it('coord').slice(-1)[0];
  if (s1) {
    as('coord@example.com', 'submitLetterAction', { itemId: s1.id, note: 'Done', files: [f], title: 'atr' });
    as('dpo@example.com', 'reviewLetterAction', s1.id, 'close', 'Good', '');
  }
  A(O, ids.long, 'Co Ordinator');
  as('coord@example.com', 'createNewLetter', {
    kind: 'Letter to an office',
    subject: 'New letter by coordinator',
    addressedTo: 'BPO Tissa',
    reviewer: O,
    file: { data: pdf, fileName: 'n.pdf', mimeType: 'application/pdf' },
    title: 'new',
  });
  as('deo@example.com', 'saveDirectoryEntry', {
    group: 'GMS',
    name: 'Dir Entry',
    office: 'GMS Test',
    block: 'Tissa',
    udise: '02010100103',
    email: 'gms@example.com',
    mobile: '9822222222',
    title: 'dir',
  });
  W.ids = ids;
  if (fails.length) throw new Error('The sample office could not be made: ' + fails.join(' | '));
  W.d = d;
  // The same office after its data was moved into the new sheets (MoveSheets.gs): for all jobs with NEW_SHEETS=1.
  W.moveSheets = () => {
    W.run('(() => withScriptLock_(syncDirectory_))');
    const moved = as(O, 'runOwnerTask', 'moveToNewSheets', 'MOVE');
    if (!moved || !moved.ok) throw new Error('The data could not be moved: ' + (moved && moved.message + moved.log) + fails.join(' | '));
  };
  if (process.env.NEW_SHEETS) {
    W.moveSheets();
    process.on('exit', code => {
      const faults = [...new Set(W.unsaved)];
      if (!faults.length) return;
      console.log('\n' + faults.length + ' things did not come back from the new sheets as they were saved:\n' + faults.join('\n'));
      process.exitCode = code || 1;
    });
  }
  return W;
};
