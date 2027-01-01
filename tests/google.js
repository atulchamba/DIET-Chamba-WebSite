'use strict';
/**
 * A stand-in for Google (Sheets, Drive, Mail, Cache, Properties ...) in the computer's memory. It runs
 * the real files of apps-script/ without touching anything real: no email leaves it.
 *   const W = new World('owner@example.com')
 *   W.run('functionName', [args])            as the script itself
 *   W.as('someone@example.com', 'fn', [args])  as a signed-in person, through staffCall
 *   W.canOpen(fileId, email)                 would Google Drive let this person open the file?
 *   W.snapshot() / W.restore(s)              everything as it was
 * A Google function that this file does not know is noted in W.missing.
 */
const fs = require('fs'),
  path = require('path'),
  vm = require('vm'),
  crypto = require('crypto');
const REPO = path.join(__dirname, '..');
const files = fs
  .readdirSync(path.join(REPO, 'apps-script'))
  .filter(f => f.endsWith('.gs'))
  .sort();
const src = files.map(f => fs.readFileSync(path.join(REPO, 'apps-script', f), 'utf8')).join('\n;\n');
/**
 * With the new sheets (Tables.gs): what is saved into them must read back as what the website had in memory, and nothing may
 * be left unsaved when a call ends. What does not agree is kept in W.unsaved.
 */
const CHECK_TABLES = `
;const save__ = tablesSave_;
tablesSave_ = function () {
  const rows = STORE_ && STORE_.dirty ? STORE_.people.rows.map(r => r.slice()) : null;
  const ivs = rows ? STORE_.ivs.rows.map(r => r.slice()) : null, waiting = rows ? STORE_.people.refs.map(r => !!r.leaves) : null;
  save__();
  if (!rows) return;
  const say = x => String(x == null ? '' : x).trim(), now = store_(false), at = {};
  now.people.rows.forEach(r => { at[r[0]] = r; });
  rows.forEach((r, i) => {
    const b = at[say(r[0]).toLowerCase()];
    if (!r[0]) return;
    if (!b) { UNSAVED__.push(r[0] + ' is not in the new sheets'); return; }
    PEOPLE_HEADERS.forEach((h, c) => {
      let x = say(r[c]), y = say(b[c]);
      if (h === 'Added At') return;
      if (h === 'UDISE') { x = udiseKey_(x); }
      if (h === 'Office Head Of' && x && x !== officeOfPlace_(r[4], r[6], r[10])) x = '';
      // A transfer in two steps: with the new sheets the group is that of the school, which changes in the second step.
      if (h === 'Group' && DIRECTORY_SCHOOL_GROUPS.includes(x) && DIRECTORY_SCHOOL_GROUPS.includes(y)) return;
      // A contact works in no office; and the school's own cells stand once, with its head.
      if ((!r[4] || r[4] === 'DIET') && ['Block', 'School', 'UDISE'].includes(h)) return;
      if (x !== y && !waiting[i]) UNSAVED__.push(r[0] + ': ' + h + ' "' + x + '" came back as "' + y + '"');
    });
  });
  ivs.filter(r => r[0]).forEach((r, i) => { if (!now.ivs.rows.some(b => b[0] === say(r[0]) && nameKey_(b[1]) === nameKey_(r[1]))) UNSAVED__.push('The intervention ' + r[0] + ' with ' + r[1] + ' came back as ' + JSON.stringify(now.ivs.rows[i])); });
  tablesForget_();
};
/* Rows kept while something is saved (Snapshot.gs) must be what the sheet holds each time they are used. */
const kept__ = keptRows_;
keptRows_ = function (name, width) {
  const rows = kept__(name, width);
  if (rows) {
    const sh = db_().getSheetByName(name), now = sh && sh.getLastRow() > 1 ? rowsOf_(sh.getDataRange().getValues(), width) : [];
    if (JSON.stringify(now) !== JSON.stringify(rows)) OLDROWS__.push('Old rows of ' + name + ' were used');
  }
  return rows;
};
globalThis.__end = function () { if (STORE_ && STORE_.dirty) UNSAVED__.push('A change was left in memory and never saved'); };`;
const script = new vm.Script(src + '\n;globalThis.__call=function(n,a){return eval(n).apply(null,a||[])};' + CHECK_TABLES, { filename: 'apps-script.gs' });

const norm = e =>
  String(e || '')
    .trim()
    .toLowerCase();
function World(owner) {
  const W = this;
  W.owner = norm(owner);
  W.props = {};
  W.cache = new Map();
  W.mails = [];
  W.triggers = [];
  W.missing = new Set();
  W.files = new Map();
  W.sheets = new Map();
  W.logs = [];
  W.errors = [];
  W.googleUser = W.owner;
  W.fetches = [];
  W.unsaved = [];
  W.oldRows = [];
  let n = 0;
  const id = p => p + String(++n).padStart(4, '0') + 'x'.repeat(24);
  W.unknown = (name, base) =>
    new Proxy(base, {
      get(t, k) {
        if (k in t || typeof k !== 'string') return t[k];
        W.missing.add(name + '.' + k);
        return () => W.unknown(name, base);
      },
    });
  const user = e => ({ getEmail: () => e, getName: () => e });

  /* ---- Drive ---- */
  function node(kind, name, parent, extra) {
    const f = Object.assign(
      {
        id: id(kind === 'folder' ? 'FOLD' : 'FILE'),
        kind,
        name,
        parent,
        owner: W.owner,
        viewers: new Set(),
        editors: new Set(),
        access: 'PRIVATE',
        trashed: false,
        desc: '',
        created: new Date(),
        bytes: Buffer.alloc(0),
        mime: '',
      },
      extra,
    );
    W.files.set(f.id, f);
    return f;
  }
  const iter = list => {
    let i = 0;
    return { hasNext: () => i < list.length, next: () => list[i++] };
  };
  const shares = f => ({ v: [...f.viewers], e: [...f.editors] });
  W.canOpen = (fid, email) => {
    email = norm(email);
    let f = W.files.get(fid);
    if (!f || f.trashed) return false;
    while (f) {
      if (f.access === 'ANYONE' || f.access === 'ANYONE_WITH_LINK' || f.owner === email || f.viewers.has(email) || f.editors.has(email))
        return true;
      f = W.files.get(f.parent);
    }
    return false;
  };
  function inherited(f, what) {
    const s = new Set();
    while (f) {
      f[what].forEach(x => s.add(x));
      f = W.files.get(f.parent);
    }
    return [...s];
  }
  function blob(bytes, mime, name) {
    const b = {
      getBytes: () => Array.from(Buffer.from(bytes), x => (x > 127 ? x - 256 : x)),
      getContentType: () => mime,
      getName: () => name,
      setName(x) {
        name = x;
        return b;
      },
      _buf: Buffer.from(bytes),
      setContentType(m) {
        mime = m;
        return b;
      },
      getDataAsString: () => Buffer.from(bytes).toString('utf8'),
      copyBlob: () => blob(bytes, mime, name),
      // A page (HTML) becomes a real PDF, as Google makes it.
      getAs: m => blob(/html/.test(mime) && /pdf/.test(m) ? require('fs').readFileSync(__dirname + '/files/letter.pdf') : bytes, m, name),
    };
    return b;
  }
  function h(f) {
    if (!f) throw new Error('No item with the given ID could be found.');
    const o = {
      getId: () => f.id,
      getName: () => f.name,
      setName(x) {
        f.name = x;
        return o;
      },
      getUrl: () => 'https://drive.google.com/' + (f.kind === 'folder' ? 'drive/folders/' : 'file/d/') + f.id,
      getOwner: () => user(f.owner),
      getViewers: () => inherited(f, 'viewers').map(user),
      getEditors: () => inherited(f, 'editors').map(user),
      addViewer(e) {
        f.viewers.add(norm(e));
        return o;
      },
      addViewers(l) {
        Array.from(l).forEach(e => f.viewers.add(norm(e)));
        return o;
      },
      removeViewer(e) {
        f.viewers.delete(norm(e.getEmail ? e.getEmail() : e));
        return o;
      },
      addEditor(e) {
        f.editors.add(norm(e));
        return o;
      },
      addEditors(l) {
        Array.from(l).forEach(e => f.editors.add(norm(e)));
        return o;
      },
      removeEditor(e) {
        f.editors.delete(norm(e.getEmail ? e.getEmail() : e));
        return o;
      },
      setSharing(a) {
        f.access = a;
        return o;
      },
      getSharingAccess: () => f.access,
      setShareableByEditors() {
        return o;
      },
      setTrashed(t) {
        f.trashed = t;
        return o;
      },
      isTrashed: () => f.trashed,
      setDescription(d) {
        f.desc = d;
        return o;
      },
      getDescription: () => f.desc,
      getParents: () => iter(f.parent ? [h(W.files.get(f.parent))] : []),
      moveTo(d) {
        f.parent = d.getId();
        return o;
      },
      getDateCreated: () => f.created,
      getLastUpdated: () => f.created,
      getSize: () => f.bytes.length,
      getMimeType: () => f.mime,
      getBlob: () => blob(f.bytes, f.mime, f.name),
      getAs: m => blob(W.pdfOut || require('fs').readFileSync(__dirname + '/files/letter.pdf'), m, f.name),
      makeCopy(a, b) {
        const nm = typeof a === 'string' ? a : f.name,
          d = typeof a === 'string' ? b : a;
        if (W.driveFails && W.driveFails(nm)) throw new Error('Service error: Drive');   // a check makes Google fail
        const c = node('file', nm, d ? d.getId() : f.parent, { bytes: f.bytes, mime: f.mime });
        if (W.sheets.has(f.id)) W.sheets.set(c.id, W.sheets.get(f.id));
        return h(c);
      },
      createFolder: nm => h(node('folder', nm, f.id)),
      createFile: (b, t, m) =>
        h(
          b && b.getBytes
            ? node('file', b.getName(), f.id, { bytes: b._buf, mime: b.getContentType() })
            : node('file', b, f.id, { bytes: Buffer.from(t), mime: m }),
        ),
      getFoldersByName: nm =>
        iter([...W.files.values()].filter(x => x.kind === 'folder' && x.parent === f.id && x.name === nm && !x.trashed).map(h)),
      getFolders: () => iter([...W.files.values()].filter(x => x.kind === 'folder' && x.parent === f.id && !x.trashed).map(h)),
      getFiles: () => iter([...W.files.values()].filter(x => x.kind === 'file' && x.parent === f.id && !x.trashed).map(h)),
      getFilesByName: nm =>
        iter([...W.files.values()].filter(x => x.kind === 'file' && x.parent === f.id && x.name === nm && !x.trashed).map(h)),
      addFile() {
        return o;
      },
      removeFile() {
        return o;
      },
    };
    return W.unknown('DriveItem', o);
  }
  const root = node('folder', 'My Drive', null);
  const DriveApp = W.unknown('DriveApp', {
    Access: { PRIVATE: 'PRIVATE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' },
    Permission: { NONE: 'NONE', VIEW: 'VIEW' },
    getFileById: i => h(W.files.get(i)),
    getFolderById: i => h(W.files.get(i)),
    createFolder: nm => h(node('folder', nm, root.id)),
    getRootFolder: () => h(root),
    getFoldersByName: nm => h(root).getFoldersByName(nm),
  });
  const Drive = {
    Permissions: {
      create: (p, i) => {
        if (p.type === 'anyone') {
          W.files.get(i)[p.view === 'published' ? 'openForm' : 'access'] = p.view === 'published' ? true : 'ANYONE_WITH_LINK';
          return {};
        }
        W.files.get(i)[p.role === 'writer' ? 'editors' : 'viewers'].add(norm(p.emailAddress));
        return {};
      },
    },
    Files: {
      update: (p, i) => {
        if (!W.files.has(i)) throw new Error('File not found');
        Object.assign(W.files.get(i), p);
        return {};
      },
      create: (m, b) => {
        if (W.driveFails && W.driveFails(m.name)) throw new Error('Service error: Drive');
        const f = node('file', m.name, m.parents ? m.parents[0] : root.id, { bytes: b ? b._buf : Buffer.alloc(0), mime: m.mimeType });
        return { id: f.id };
      },
      remove: i => {
        if (!W.files.delete(i)) throw new Error('File not found');
        W.removed = (W.removed || 0) + 1;
      },
    },
  };

  /* ---- Sheets ---- */
  function newBook(name) {
    const f = node('file', name, root.id, { mime: 'application/vnd.google-apps.spreadsheet' });
    W.sheets.set(f.id, { id: f.id, name, sheets: [newSheet('Sheet1')] });
    return f.id;
  }
  function newSheet(name) {
    return { name, rows: [], fmt: {}, links: {}, maxR: 1000, maxC: 26, frozen: 0, sid: ++n };
  }
  function put(s, r, c, v) {
    if (v === undefined || v === null) v = '';
    if (c > s.maxC) s.maxC = c;
    if (r > s.maxR) s.maxR = r;
    while (s.rows.length < r) s.rows.push([]);
    const text = s.fmt[r + ',' + c] === '@';
    if (!text && typeof v === 'string') {
      if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
      else if (/^\d{4}-\d\d-\d\d$/.test(v)) v = new Date(v + 'T00:00:00');
    }
    if (text && typeof v === 'number') v = String(v);
    if (v instanceof Date) v = new Date(v);
    s.rows[r - 1][c - 1] = v;
    delete s.links[r + ',' + c]; // a new value has no links
  }
  // What the running script reads: see W.twice.
  const seen = s => (W.stale && [...W.stale.values()].flatMap(b => b.sheets).find(x => x.sid === s.sid)) || s;
  const at = (s, r, c) => {
    const v = (seen(s).rows[r - 1] || [])[c - 1];
    return v === undefined ? '' : v instanceof Date ? new Date(v) : v;
  };
  const lastRow = s => {
    s = seen(s);
    for (let i = s.rows.length; i > 0; i--) if ((s.rows[i - 1] || []).some(x => x !== '' && x !== undefined)) return i;
    return 0;
  };
  const lastCol = s =>
    s.rows.reduce((m, r) => {
      for (let i = r.length; i > m; i--) if (r[i - 1] !== '' && r[i - 1] !== undefined) return i;
      return m;
    }, 0);
  /** A cell's text with its links [[start, end, address]]. */
  function richText(text, links) {
    return {
      links,
      getText: () => text,
      getRuns() {
        const cuts = [...new Set([0, text.length, ...links.flatMap(l => [l[0], l[1]])])].sort((a, b) => a - b);
        return cuts.slice(1).map((end, i) => ({
          getStartIndex: () => cuts[i],
          getEndIndex: () => end,
          getLinkUrl: () => (links.find(l => l[0] <= cuts[i] && l[1] >= end) || [])[2] || null,
        }));
      },
      copy() {
        let now = links.slice();
        const b = {
          setLinkUrl(...a) {
            const [from, to, url] = a.length === 1 ? [0, text.length, a[0]] : a;
            if (!(from >= 0 && to > from && to <= text.length)) throw new Error('Invalid argument: link position');
            now = now.filter(l => l[1] <= from || l[0] >= to);
            if (url) now.push([from, to, url]);
            now.sort((x, y) => x[0] - y[0]);
            return b;
          },
          build: () => richText(text, now),
        };
        return b;
      },
    };
  }
  function range(s, r, c, nr, nc) {
    nr = nr === undefined ? 1 : nr;
    nc = nc === undefined ? 1 : nc;
    if (!(r >= 1 && c >= 1 && nr >= 1 && nc >= 1))
      throw new Error('The number of rows in the range must be at least 1. (' + [s.name, r, c, nr, nc] + ')');
    if (r + nr - 1 > s.maxR || c + nc - 1 > s.maxC)
      throw new Error('The coordinates of the range are outside the dimensions of the sheet. (' + [s.name, r, c, nr, nc] + ')');
    const each = f => {
      for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) f(r + i, c + j, i, j);
      return o;
    };
    const grid = f => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => f(r + i, c + j)));
    const o = {
      getValues: () => grid((a, b) => at(s, a, b)),
      getValue: () => at(s, r, c),
      getDisplayValues: () =>
        grid((a, b) => {
          const v = at(s, a, b);
          return v instanceof Date ? v.toISOString() : String(v);
        }),
      setValues(v) {
        if (v.length !== nr || Array.from(v).some(x => x.length !== nc))
          throw new Error(
            'The number of rows/columns in the data does not match the range. ' +
              s.name +
              ' data ' +
              v.length +
              'x' +
              v[0].length +
              ' range ' +
              nr +
              'x' +
              nc,
          );
        return each((a, b, i, j) => put(s, a, b, v[i][j]));
      },
      setValue(v) {
        return each((a, b) => put(s, a, b, v));
      },
      setNumberFormat(f) {
        return each((a, b) => {
          s.fmt[a + ',' + b] = f;
        });
      },
      setNumberFormats(f) {
        if (f.length !== nr || Array.from(f).some(x => x.length !== nc)) throw new Error('formats size');
        return each((a, b, i, j) => {
          s.fmt[a + ',' + b] = f[i][j];
        });
      },
      clearContent() {
        return each((a, b) => {
          if (s.rows[a - 1]) s.rows[a - 1][b - 1] = '';
          delete s.links[a + ',' + b];
        });
      },
      getRichTextValues: () =>
        grid((a, b) => {
          const v = at(s, a, b);
          return typeof v === 'string' ? richText(v, s.links[a + ',' + b] || []) : richText('', []);
        }),
      setRichTextValues(v) {
        if (v.length !== nr || Array.from(v).some(x => x.length !== nc)) throw new Error('rich text size');
        return each((a, b, i, j) => {
          put(s, a, b, v[i][j].getText());
          s.links[a + ',' + b] = v[i][j].links;
        });
      },
      setFontWeight: () => o,
      setWrap: () => o,
      setFontColor: () => o,
      setBackgrounds: () => o,
      setVerticalAlignment: () => o,
      setNote: () => o,
      setDataValidation(v) {
        s.choices = s.choices || {};
        s.choices[c] = v;
        return o;
      },
      getRow: () => r,
      getColumn: () => c,
      getNumRows: () => nr,
      getNumColumns: () => nc,
      getMergedRanges: () => [],
    };
    return W.unknown('Range', o);
  }
  function sheet(b, s) {
    const o = {
      getName: () => s.name,
      setName(x) {
        s.name = x;
        return o;
      },
      getSheetId: () => s.sid,
      getLastRow: () => lastRow(s),
      getLastColumn: () => lastCol(s),
      getMaxRows: () => s.maxR,
      getMaxColumns: () => s.maxC,
      getRange: (r, c, a, d) => range(s, r, c, a, d),
      getDataRange: () => range(s, 1, 1, Math.max(1, lastRow(s)), Math.max(1, lastCol(s))),
      appendRow(v) {
        const r = lastRow(s) + 1;
        Array.from(v).forEach((x, i) => put(s, r, i + 1, x));
        return o;
      },
      deleteRow(r) {
        s.rows.splice(r - 1, 1);
        const up = map => {
          const f = {};
          Object.keys(map).forEach(k => {
            const [a, b] = k.split(',').map(Number);
            if (a !== r) f[(a > r ? a - 1 : a) + ',' + b] = map[k];
          });
          return f;
        };
        s.fmt = up(s.fmt);
        s.links = up(s.links);
        s.maxR--;
        return o;
      },
      deleteRows(r, k) {
        while (k--) o.deleteRow(r);
        return o;
      },
      insertRowsAfter(r, k) {
        s.maxR += k;
        return o;
      },
      insertColumnsAfter(c, k) {
        s.maxC += k;
        return o;
      },
      getFrozenRows: () => s.frozen,
      setFrozenRows(x) {
        s.frozen = x;
        return o;
      },
      setColumnWidth: () => o,
      getProtections: () => [],
      protect: () =>
        W.unknown('Protection', {
          setDescription() {
            return this;
          },
          removeEditors() {
            return this;
          },
          getEditors: () => [],
          addEditor() {
            return this;
          },
          canDomainEdit: () => false,
          setWarningOnly() {
            return this;
          },
        }),
    };
    return W.unknown('Sheet', o);
  }
  function book(i) {
    const b = W.sheets.get(i);
    if (!b || !W.files.get(i) || W.files.get(i).trashed) throw new Error('You do not have permission to access the requested document.');
    const o = {
      getId: () => i,
      getUrl: () => 'https://docs.google.com/spreadsheets/d/' + i,
      getName: () => b.name,
      getOwner: () => user(W.owner),
      getSheets: () => b.sheets.map(s => sheet(b, s)),
      getSheetByName(nm) {
        const s = b.sheets.find(x => x.name === nm);
        return s ? sheet(b, s) : null;
      },
      insertSheet(nm) {
        if (b.sheets.some(x => x.name === nm)) throw new Error('exists');
        const s = newSheet(nm);
        b.sheets.push(s);
        return sheet(b, s);
      },
      deleteSheet(x) {
        b.sheets = b.sheets.filter(s => s.sid !== x.getSheetId());
      },
      addEditor(e) {
        W.files.get(i).editors.add(norm(e));
        return o;
      },
      removeEditor(e) {
        W.files.get(i).editors.delete(norm(e));
        return o;
      },
      addViewer(e) {
        W.files.get(i).viewers.add(norm(e));
        return o;
      },
      removeViewer(e) {
        W.files.get(i).viewers.delete(norm(e));
        return o;
      },
      getEditors: () => [...W.files.get(i).editors].map(user),
      getViewers: () => [...W.files.get(i).viewers].map(user),
    };
    return W.unknown('Spreadsheet', o);
  }
  /** The list of staff to change by hand, one row per person as the website reads it: the Staff sheet, or the new sheets in its form (Tables.gs). */
  W.staffSheet = work => W.run('(f => withScriptLock_(() => f(peopleSheet_())))', [work]);
  W.rows = nm => {
    if (W.props.NEW_SHEETS === '1' && nm === 'Staff') {
      const list = W.run('(() => [PEOPLE_HEADERS].concat(oldRows_(APP.STAFF, PEOPLE_HEADERS.length)))');
      return list.slice(1).map(x => Object.fromEntries(list[0].map((k, i) => [k, x[i]])));
    }
    const b = W.sheets.get(W.props.DATABASE_ID);
    const s = b && b.sheets.find(x => x.name === nm);
    if (!s) return [];
    const [hd, ...r] = s.rows;
    return r
      .filter(x => x.some(y => y !== '' && y !== undefined))
      .map(x => Object.fromEntries(hd.map((k, i) => [k, x[i] === undefined ? '' : x[i]])));
  };
  W.sheetNames = () => W.sheets.get(W.props.DATABASE_ID).sheets.map(s => s.name);

  /* ---- the rest ---- */
  const IST = 330 * 60000;
  function fmtDate(d, tz, f) {
    if (!(d instanceof Date) || isNaN(d)) throw new Error('Invalid argument: date');
    const x = new Date(d.getTime() + IST),
      p = (v, l) => String(v).padStart(l || 2, '0');
    const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      D = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const ML = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return f.replace(/'([^']*)'|yyyy|MMMM|MMM|MM|dd|d|HH|hh|h|mm|ss|EEEE|EEE|a|yy|M/g, (m, q) =>
      q !== undefined
        ? q
        : {
            yyyy: x.getUTCFullYear(),
            yy: p(x.getUTCFullYear() % 100),
            MMMM: ML[x.getUTCMonth()],
            MMM: M[x.getUTCMonth()],
            MM: p(x.getUTCMonth() + 1),
            M: x.getUTCMonth() + 1,
            dd: p(x.getUTCDate()),
            d: x.getUTCDate(),
            HH: p(x.getUTCHours()),
            hh: p(x.getUTCHours() % 12 || 12),
            h: x.getUTCHours() % 12 || 12,
            mm: p(x.getUTCMinutes()),
            ss: p(x.getUTCSeconds()),
            EEEE: D[x.getUTCDay()],
            EEE: D[x.getUTCDay()].slice(0, 3),
            a: x.getUTCHours() < 12 ? 'AM' : 'PM',
          }[m],
    );
  }
  const buf = b =>
    Array.isArray(b) || (b && typeof b === 'object' && !Buffer.isBuffer(b)) ? Buffer.from(Array.from(b, x => x & 255)) : Buffer.from(b);
  const bytes = b => Array.from(b, x => (x > 127 ? x - 256 : x));
  const Utilities = W.unknown('Utilities', {
    getUuid: () => crypto.randomUUID(),
    sleep() {},
    formatDate: fmtDate,
    formatString: (...a) => require('util').format(...a),
    parseDate: (s, tz, f) => {
      const d = new Date(s + ':00+05:30');
      if (isNaN(d)) throw new Error('Unparseable date');
      return d;
    },
    base64Decode: s => bytes(Buffer.from(String(s), 'base64')),
    base64Encode: b => buf(b).toString('base64'),
    base64EncodeWebSafe: b => buf(b).toString('base64url'),
    base64DecodeWebSafe: s => bytes(Buffer.from(s, 'base64url')),
    newBlob: (b, m, nm) => blob(buf(b), m, nm),
    DigestAlgorithm: { MD5: 'md5', SHA_256: 'sha256', SHA_1: 'sha1' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (a, v) => bytes(crypto.createHash(a).update(buf(v)).digest()),
    computeHmacSha256Signature: (v, k) => bytes(crypto.createHmac('sha256', buf(k)).update(buf(v)).digest()),
    zip: (l, nm) => blob(Buffer.from('PK\x03\x04sim'), 'application/zip', nm),
    unzip: () => {
      throw new Error('unzip not simulated');
    },
  });
  W.gemini = () => ({
    title: 'AI title for the letter',
    category: 'Office Orders',
    referenceNumber: 'EDN-1/2026',
    issueDate: '2026-12-01',
    description: 'AI summary.',
    sender: 'Director',
    addressedTo: 'All heads',
    fileName: 'AI name',
    subject: 'AI subject', kind: 'Request for information / data',
    body: 'AI body of the letter.\n\nSecond paragraph.',
  });
  const response = (code, text, b) => ({
    getResponseCode: () => code,
    getContentText: () => text,
    getBlob: () => blob(b || Buffer.from(text), 'image/png', 'x'),
    getContent: () => bytes(b || Buffer.from(text)),
    getHeaders: () => ({}),
    getAllHeaders: () => ({}),
  });
  const UrlFetchApp = {
    fetch(u, o) {
      W.fetches.push(u);
      if (/tokeninfo/.test(u)) {
        const t = decodeURIComponent(u.split('id_token=')[1]);
        return response(200, Buffer.from(t.split('.')[1], 'base64url').toString());
      }
      if (/generativelanguage/.test(u)) {
        // { http: 503 } fails with that code; a text is sent as it is, e.g. an answer that is cut off.
        const says = W.gemini(JSON.parse(o.payload));
        if (says && says.http) return response(says.http, '{"error":{"message":"simulated"}}');
        const text = typeof says === 'string' ? says : JSON.stringify(says);
        return response(200, JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: text }] } }] }));
      }
      if (/\/s\/AKfymailhelper/.test(u)) {
        // The mail helper of the office Gmail account (apps-script-mailer/): notes the emails, sends none.
        const q = JSON.parse(o.payload);
        const key = W.props.OFFICE_MAIL_KEY;
        if (key && crypto.createHmac('sha256', key).update(q.id + '.' + q.ts + '.' + q.payload).digest('base64url') !== q.sig.replace(/=+$/, ''))
          return response(200, JSON.stringify({ ok: false, sent: false, error: 'wrong key' }));
        const ask = JSON.parse(q.payload);
        if (ask.do === 'send') W.mails.push(Object.assign(ask, { from: 'office@example.com' }));
        return response(200, JSON.stringify({ ok: true, sent: ask.do === 'send', address: 'office@example.com', left: 90 }));
      }
      if (/letterheads\//.test(u)) return response(200, 'png', fs.readFileSync(path.join(REPO, 'letterheads', u.split('letterheads/')[1])));
      return response(404, 'not simulated');
    },
  };
  /* ---- Forms ---- */
  // Kept with the file: { title, items, dest, published }. W.formsRefused: the permission was not given.
  const form = f => {
    const F = f.form;
    const item = type => {
      const it = { type };
      F.items.push(it);
      const o = {};
      ['Title', 'Required', 'ChoiceValues', 'Validation'].forEach(k => (o['set' + k] = v => ((it[k.toLowerCase()] = v), o)));
      o._it = it;
      return W.unknown('FormItem', o);
    };
    const o = {
      getId: () => f.id,
      setTitle: v => ((F.title = v), o),
      setDescription: v => ((F.description = v), o),
      setConfirmationMessage: () => o,
      getItems: () => F.items.map(it => ({ _it: it })),
      deleteItem: x => {
        F.items = F.items.filter(it => it !== x._it);
      },
      getResponses: () => F.responses,
      setDestination: (t, i) => ((F.dest = i), o),
      removeDestination: () => ((F.dest = ''), o),
      supportsAdvancedResponderPermissions: () => true,
      setLimitOneResponsePerUser: v => ((F.signIn = v), o),
      setAllowResponseEdits: v => ((F.edits = v), o),
      setPublished: v => ((F.published = v), o),
      setAcceptingResponses: v => ((F.closed = !v), o),
      getPublishedUrl: () => 'https://docs.google.com/forms/d/e/' + f.id + '/viewform',
      shortenFormUrl: () => 'https://forms.gle/' + crypto.createHash('sha1').update(f.id).digest('hex').slice(0, 17),
    };
    ['Text', 'ParagraphText', 'List', 'MultipleChoice', 'Date'].forEach(t => (o['add' + t + 'Item'] = () => item(t)));
    return W.unknown('Form', o);
  };
  const allowed = () => {
    if (W.formsRefused) throw new Error('You do not have permission to call FormApp.create. Required permissions: https://www.googleapis.com/auth/forms');
  };
  const FormApp = W.unknown('FormApp', {
    DestinationType: { SPREADSHEET: 'SPREADSHEET' },
    create: t => {
      allowed();
      return form(node('file', t, root.id, { mime: 'application/vnd.google-apps.form', form: { title: t, items: [], responses: [], dest: '', published: false } }));
    },
    openById: i => {
      allowed();
      return form(W.files.get(i));
    },
    createTextValidation: () => {
      const v = {}, o = { build: () => v };
      o.setHelpText = () => o;
      o.requireTextIsEmail = () => ((v.is = 'email'), o);
      o.requireNumber = () => ((v.is = 'number'), o);
      o.requireTextMatchesPattern = p => ((v.is = p), o);
      return o;
    },
  });
  const mail = m => {
    W.mails.push(m);
  };
  const globals = {
    DriveApp,
    Drive,
    FormApp,
    Utilities,
    UrlFetchApp,
    Date,
    MimeType: {
      PDF: 'application/pdf',
      PLAIN_TEXT: 'text/plain',
      GOOGLE_DOCS: 'application/vnd.google-apps.document',
      GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet',
      FOLDER: 'f',
    },
    SpreadsheetApp: W.unknown('SpreadsheetApp', {
      newDataValidation() {
        let list = null;
        const v = { requireValueInList: l => ((list = [...l]), v), setAllowInvalid: () => v, build: () => list };
        return v;
      },
      openById: book,
      create: nm => book(newBook(nm)),
      flush() {
        if (W.saved && !W.stale) W.saved = structuredClone(W.sheets);
      },
      ProtectionType: { SHEET: 'SHEET' },
    }),
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (k in W.props ? W.props[k] : null),
        setProperty(k, v) {
          v = String(v);
          if (Buffer.byteLength(v) > 9216) throw new Error('Argument too large: value');
          W.props[k] = v;
        },
        deleteProperty: k => {
          delete W.props[k];
        },
        getProperties: () => Object.assign({}, W.props),
        setProperties(o) {
          Object.keys(o).forEach(k => {
            W.props[k] = String(o[k]);
          });
        },
        getKeys: () => Object.keys(W.props),
      }),
    },
    CacheService: {
      getScriptCache: () => {
        const c = {
          get: k => {
            const e = W.cache.get(k);
            return e && e.until > Date.now() ? e.v : null;
          },
          put(k, v, s) {
            v = String(v);
            if (Buffer.byteLength(v) > 102400) throw new Error('Argument too large: value');
            W.cache.set(k, { v, until: Date.now() + (s || 600) * 1000 });
          },
          remove: k => {
            W.cache.delete(k);
          },
          removeAll: l => Array.from(l).forEach(k => W.cache.delete(k)),
          getAll: l => {
            const o = {};
            Array.from(l).forEach(k => {
              const v = c.get(k);
              if (v !== null) o[k] = v;
            });
            return o;
          },
          putAll(o, s) {
            Object.keys(o).forEach(k => c.put(k, o[k], s));
          },
        };
        return c;
      },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {
      const next = W.next;
      if (!next) return;
      W.next = null;
      W.stale = W.saved;
      try { next(); } finally { W.stale = null; }
    }, hasLock: () => true }) },
    MailApp: {
      getRemainingDailyQuota: () => 90,
      sendEmail(a, b, c, d) {
        mail(typeof a === 'object' ? a : Object.assign({ to: a, subject: b, body: c }, d));
      },
    },
    Session: { getActiveUser: () => user(W.googleUser), getEffectiveUser: () => user(W.owner), getScriptTimeZone: () => 'Asia/Kolkata' },
    ScriptApp: W.unknown('ScriptApp', {
      getProjectTriggers: () => W.triggers.map(t => ({ getHandlerFunction: () => t.fn, getUniqueId: () => t.id, _t: t })),
      deleteTrigger: t => {
        W.triggers = W.triggers.filter(x => x !== t._t);
      },
      getScriptId: () => 'SCRIPT',
      getService: () => ({ getUrl: () => 'https://script.google.com/x/exec' }),
      newTrigger: fn => {
        const c = new Proxy({}, { get: (t, k) => (k === 'create' ? () => W.triggers.push({ fn, id: ++n }) : () => c) });
        return c;
      },
    }),
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: t => {
        const o = {
          text: t,
          setMimeType() {
            return o;
          },
        };
        return o;
      },
    },
    HtmlService: W.unknown('HtmlService', {
      createHtmlOutput: t => {
        const o = { html: t, setTitle: () => o, addMetaTag: () => o, setXFrameOptionsMode: () => o };
        return o;
      },
    }),
    XmlService: W.unknown('XmlService', {}),
    Logger: { log: x => W.logs.push(String(x)), getLog: () => W.logs.slice(-50).join('\n'), clear() {} },
    console: {
      log: (...a) => W.logs.push(a.join(' ')),
      info: (...a) => W.logs.push(a.join(' ')),
      warn: (...a) => W.logs.push('WARN ' + a.join(' ')),
      error: (...a) => W.logs.push('ERROR ' + a.join(' ')),
    },
  };
  W.run = (fn, args) => {
    const ctx = vm.createContext(Object.assign({ Date: global.Date, UNSAVED__: W.unsaved, OLDROWS__: W.oldRows }, globals));
    script.runInContext(ctx);
    try { return ctx.__call(fn, args); } finally { ctx.__end(); }
  };
  W.as = (email, fn, args) => {
    const ctx = vm.createContext(Object.assign({ Date: global.Date, UNSAVED__: W.unsaved, OLDROWS__: W.oldRows }, globals));
    script.runInContext(ctx);
    const s = ctx.__call('startSession_', [norm(email)]);
    try { return JSON.parse(JSON.stringify(ctx.__call('staffCall', [s, fn, args || []]) || null)); } finally { ctx.__end(); }
  };
  /**
   * The same action twice at the same moment: the second one has waited for the lock and starts when the
   * first lets it go. It reads what the first had saved by then (flush), not what the first only wrote.
   * Returns what each answered: { first, second }, an Error when it was refused.
   */
  W.twice = (email, fn, args) => {
    const go = () => { try { return W.as(email, fn, args); } catch (e) { return e; } };
    const out = {};
    W.saved = structuredClone(W.sheets);
    W.next = () => { out.second = go(); };
    try { out.first = go(); } finally { W.next = W.saved = W.stale = null; }
    return out;
  };
  W.post = body => W.run('doPost', [{ postData: { contents: body }, parameter: {} }]).text;
  W.snapshot = () =>
    structuredClone({
      props: W.props,
      cache: W.cache,
      mails: W.mails.length,
      triggers: W.triggers,
      files: [...W.files],
      sheets: [...W.sheets],
    });
  W.restore = s => {
    s = structuredClone(s);
    W.props = s.props;
    W.cache = s.cache;
    W.mails.length = s.mails;
    W.triggers = s.triggers;
    W.files.clear();
    s.files.forEach(([k, v]) => {
      v.bytes = Buffer.from(v.bytes);
      W.files.set(k, v);
    });
    W.sheets.clear();
    s.sheets.forEach(([k, v]) => W.sheets.set(k, v));
  };
}
module.exports = { World, REPO };
