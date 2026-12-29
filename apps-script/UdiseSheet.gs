/**
 * DIET Chamba WebSite - the schools of the district from the UDISE+ report (user, 29 Dec 2026)
 *
 * Admin > "Upload from Excel" > "Schools from the UDISE sheet". The page reads these columns of the report and
 * leaves out all the others: UDISE_Code, School_Name, Block_Name_&_Code, CRC_Name_&_Code, Hos/In-Charge_Type,
 * Hos/In-Charge_Name, Mobile_(HOS), HOS_Email, School_Email, School_Managment_Code, Pm_Shri_School and both
 * columns Aff_Board_Name_Sec. Each row becomes a row of the template "Schools and heads" (ExcelUpload.gs):
 *   - the type comes from the name (GCPS and CPS are CGPS), the cluster from the name of the GSSS in the CRC column;
 *   - the emails in the report are often those of an office or of several schools, so nobody signs in with them. One
 *     is kept as the school's own address, to write to (Staff, "School Email");
 *   - a school whose head has an email in the list keeps its name and that person's details; only the block,
 *     cluster and marks follow the report.
 * Private, aided and central schools are left out. Nothing is ever removed because it is not in the report.
 */
const UDISE_SHEET = {
  MAX: 5000,
  // State government: Education, Tribal Welfare, Local Body, other departments, Minority Affairs, Social Welfare, Labour (UDISE+ form 2025-26, 1.12).
  STATE: [1, 2, 3, 6, 89, 90, 91],
  TYPES: [
    ['GSSS', /\bG[GBM]?SSS\b|\bSENIOR SEC|\bSR\.? SEC/], ['GHS', /\bG[GBM]?HS\b|\bHIGH SCHOOL\b/], ['GMS', /\bG[GB]?MS\b|\bMIDDLE SCHOOL\b/],
    ['CGPS', /\b(?:GCPS|CGPS|CPS)\b|\bCENT(?:RE|ER|RAL) PRIMARY\b/], ['GPS', /\bG[GBM]?PS\b|\bPRIMARY SCHOOL\b/]
  ],
  // Words that stay in capitals in a name.
  SHORT: /^(?:G[GBM]?(?:SSS|HS|MS|PS)|GCPS|CGPS|CPS|PM|SHRI|KGBV|CBSE|DAV|DIET|HP|I{1,3}|IV|VI{0,3})$/
};

/** What uploadPeopleSheet does with the report: planExcel_ of the template's rows, with schools: [[name, type, block, cluster, head, new | changed | same, or what is new about the head]]. */
function planUdise_(rows) {
  const read = readUdise_(rows);
  const plan = planExcel_('schools', read.rows, true);
  plan.errors = read.errors.concat(plan.errors).sort(function(a, b) { return a.row - b.row; });
  plan.notes = read.notes.concat(plan.notes);
  // Schools that are in the list and not in the sheet: said, never removed.
  const here = {}, blocks = {};
  rows.forEach(function(r) { here[udiseKey_(String(r && r.udise || '').replace(/\.0+$/, ''))] = true; });
  plan.people.forEach(function(p) { blocks[p.block] = true; });
  const gone = groupSchools_('').filter(function(s) { return s.kind !== 'KGBV' && blocks[s.block] && !here[s.udise]; }).map(function(s) { return s.name; });
  if (gone.length) plan.notes.push(gone.length + (gone.length === 1 ? ' school of these blocks is' : ' schools of these blocks are') + ' in the list, but not in this sheet: ' + gone.slice(0, 10).join(', ') +
    (gone.length > 10 ? ' and ' + (gone.length - 10) + ' more' : '') + '. Nothing is changed for them.');
  const names = {};
  plan.people.forEach(function(p) { names[p.udise] = p.school; });
  plan.schools = plan.people.map(function(p) {
    const above = p.parent || (p.parent === undefined && p.old && p.old.parent) || '';
    return [p.school, p.group, p.block, above ? names[above] || read.names[above] || above : '', p.name, p.headNow || (!p.old ? 'new' : p.changed ? 'changed' : 'same')];
  });
  const other = plan.people.filter(function(p) { return /^new head/.test(p.headNow); }).length;
  if (other) plan.notes.push(other + (other === 1 ? ' school has' : ' schools have') + ' another head than before. They come first in the list below.');
  plan.schools.sort(function(a, b) { return (/ head/.test(a[5]) ? 0 : 1) - (/ head/.test(b[5]) ? 0 : 1); });
  return plan;
}

/** { rows of the template, errors, notes, names: { udise: name of a GSSS } }. Changes nothing. */
function readUdise_(rows) {
  const out = { rows: [], errors: [], notes: [], names: {} };
  const code = function(v) { return udiseKey_(String(v == null ? '' : v).replace(/\.0+$/, '')); };
  const place = function(v) { return String(v || '').replace(/\([^()]*\)\s*$/, '').trim(); };   // "KIANI (020107)"
  const crc = function(v) { return (String(v || '').match(/\((CLU\w+)\)/i) || ['', ''])[1].toUpperCase(); };
  let other = 0, noNumber = 0;
  const good = rows.map(function(r, i) { return Object.assign({}, r, { sheetRow: Number(r && r.sheetRow) || i + 2 }); }).filter(function(r) {
    const by = String(r.management || '').match(/\d+/);
    if (by && UDISE_SHEET.STATE.indexOf(Number(by[0])) === -1) { other++; return false; }
    r.type = udiseType_(r.school);
    if (!r.type) { out.errors.push({ row: r.sheetRow, message: 'The type of school cannot be read from the name "' + clean_(r.school, 120) + '". It should begin with GSSS, GHS, GMS, GCPS or GPS.' }); return false; }
    r.block = place(r.block);
    r.udise = code(r.udise) || r.udise;
    r.name0 = r.school;
    r.school = udiseName_(r.school);
    return true;
  });

  // The cluster schools: those of the sheet, then those in the list.
  const tops = [], there = {};
  good.forEach(function(r) {
    if (r.type !== 'GSSS' || !code(r.udise) || there[r.udise]) return;
    there[r.udise] = true;
    tops.push({ udise: r.udise, name: r.school, block: blockName_(r.block), cluster: crc(r.cluster) });
  });
  groupSchools_('').forEach(function(s) { if (s.kind === 'GSSS' && !there[s.udise]) tops.push({ udise: s.udise, name: s.name, block: s.block, cluster: '' }); });
  tops.forEach(function(t) { out.names[t.udise] = t.name; t.full = plainName_(t.name); t.bare = udiseBare_(t.name); });
  const missing = {};
  good.forEach(function(r) {
    if (r.type === 'GSSS') return;
    const block = blockName_(r.block), name = place(r.cluster), full = plainName_(name), bare = udiseBare_(name), id = crc(r.cluster);
    const near = tops.filter(function(t) { return t.block === block; });
    const one = function(test) { const hits = near.filter(test); return hits.length === 1 ? hits[0] : null; };
    // The name in the CRC column; without its type ("GGSSS", "PM SHRI GSSS"), when that is a GSSS too; then the only GSSS with the same cluster code.
    const top = !full ? null : one(function(t) { return t.full === full; }) || (udiseType_(name) === 'GSSS' && bare && one(function(t) { return t.bare === bare; })) ||
      (id && one(function(t) { return t.cluster === id; }));
    if (top) { r.parent = top.udise; return; }
    if (!block) return;   // the row has a mistake anyway
    const far = full && tops.find(function(t) { return t.full === full; });
    const why = !full ? 'no cluster is written' : '"' + udiseName_(name) + '" ' + (far ? 'is a GSSS of ' + far.block + ' block' : 'is not a GSSS of this block, in the sheet or in the list');
    const k = block + '|' + why;
    (missing[k] = missing[k] || { block: block, why: why, rows: [] }).rows.push(r);
  });

  good.forEach(function(r) {
    const mobile = String(r.mobile == null ? '' : r.mobile).replace(/\.0+$/, '').replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
    const usable = /^[6-9]\d{9}$/.test(mobile), name = udiseName_(r.head);
    if (!usable && blockName_(r.block)) noNumber++;
    const mail = [r.schoolEmail, r.headEmail].map(normaliseEmail_).find(isValidEmail_) || '';
    out.rows.push({ sheetRow: r.sheetRow, fromUdise: true, type: r.type, school: r.school, block: r.block, udise: r.udise, parent: r.parent || '', name: name,
      designation: name ? (/acting|officiat/i.test(String(r.headType || '')) ? 'Officiating ' : '') + EXCEL_UPLOAD.HEADS[r.type] : '', mobile: usable ? mobile : '', email: '', contact: mail,
      pmshri: udiseYes_(r.pmshri), cbse: /\bCBSE\b|central board/i.test(r.board) ? 'Yes' : /board/i.test(r.board) ? 'No' : '' });
  });

  const n = function(count, one, many) { return count + (count === 1 ? ' ' + one : ' ' + many); };
  if (other) out.notes.push(n(other, 'private, aided or central school is', 'private, aided or central schools are') + ' left out.');
  Object.keys(missing).sort().forEach(function(k) {
    const m = missing[k];
    out.notes.push('No cluster for ' + n(m.rows.length, 'school', 'schools') + ' of ' + m.block + ' block, because ' + m.why + ': ' +
      m.rows.slice(0, 5).map(function(r) { return r.school; }).join(', ') + (m.rows.length > 5 ? ' and ' + (m.rows.length - 5) + ' more' : '') + '. They are saved without it.');
  });
  if (noNumber) out.notes.push(n(noNumber, 'school has', 'schools have') + ' no usable mobile number of the head.');
  return out;
}

/** GSSS, GHS, GMS, CGPS or GPS: the type that comes first in the name; '' when there is none. */
function udiseType_(name) {
  const text = String(name || '').toUpperCase().replace(/\./g, '').replace(/\s+/g, ' ');
  let best = '', at = Infinity;
  UDISE_SHEET.TYPES.forEach(function(t) { const n = text.search(t[1]); if (n !== -1 && n < at) { at = n; best = t[0]; } });
  return best;
}

/** The name without its type and scheme, to compare: "PM SHRI GSSS KIANI" is "kiani". */
function udiseBare_(name) { return plainName_(name).replace(/\b(?:pm|shri|g[gbm]?sss|govt|government|senior|sr|secondary|sec|school)\b/g, ' ').replace(/\s+/g, ' ').trim(); }

/** "GSSS KIANI" as it should stand in a letter: "GSSS Kiani". Words that are not all capitals or all small stay. */
function udiseName_(name) {
  return clean_(name, 200).replace(/\s+/g, ' ').trim().split(' ').map(function(w) {
    if (UDISE_SHEET.SHORT.test(w.toUpperCase().replace(/[.,()]/g, ''))) return w.toUpperCase();
    return w !== w.toUpperCase() && w !== w.toLowerCase() ? w : w.toLowerCase().replace(/(^|[^\p{L}\p{M}'’])(\p{L})/gu, function(m, a, b) { return a + b.toUpperCase(); });
  }).join(' ').replace(/\bSHRI\b/g, function(m, at, all) { return /PM $/.test(all.slice(0, at)) ? m : 'Shri'; });
}

/** "1-Yes", "2-No" of the report as Yes, No or empty. */
function udiseYes_(v) { const m = String(v || '').match(/\b(yes|no)\b/i); return m ? (/yes/i.test(m[1]) ? 'Yes' : 'No') : /^\s*1\s*$/.test(v) ? 'Yes' : /^\s*2\s*$/.test(v) ? 'No' : ''; }
