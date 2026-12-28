/**
 * DIET Chamba WebSite - a table in a letter, e.g. for offices to fill in (user, 27 Dec 2026)
 *
 * In the text of the letter a table is written as lines that start with "|", the first one with the names of the
 * columns: "| Sr. No. | Name |". So it is kept, changed and printed again with the other words of the letter.
 * The page shows it as a table below the text (LettersUi.html), letterDocxParts_ prints it as one.
 */
const LETTER_TABLE = { TABLES: 5, COLUMNS: 10, ROWS: 60, EMPTY_ROWS: 10 };

/** Gemini's answer to draftLetterWithAi must have this shape, so that a table cannot break it. */
const LETTER_ANSWER = {
  type: 'OBJECT',
  properties: {
    subject: { type: 'STRING' }, body: { type: 'STRING' }, to: { type: 'STRING' }, kind: { type: 'STRING' },
    tables: { type: 'ARRAY', items: { type: 'OBJECT', required: ['columns'], properties: {
      columns: { type: 'ARRAY', items: { type: 'STRING' } },
      rows: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'STRING' } } },
      emptyRows: { type: 'INTEGER' }
    } } },
    // LetterForm.gs. Written here, because the files are not always loaded in the same order.
    form: { type: 'OBJECT', required: ['title', 'questions'], properties: {
      title: { type: 'STRING' }, description: { type: 'STRING' },
      questions: { type: 'ARRAY', items: { type: 'OBJECT', required: ['title', 'type'], properties: {
        title: { type: 'STRING' }, type: { type: 'STRING' }, options: { type: 'ARRAY', items: { type: 'STRING' } }, optional: { type: 'BOOLEAN' }
      } } }
    } }
  },
  required: ['subject', 'body', 'to']
};

/** The shape for one letter. What the AI may leave out, it does leave out: a form that is wanted is compulsory in it. */
function letterShape_(form, table) {
  const props = Object.assign({}, LETTER_ANSWER.properties);
  if (!table) delete props.tables;
  if (!form) delete props.form;
  return { type: 'OBJECT', properties: props, required: LETTER_ANSWER.required.concat(form ? ['form'] : []) };
}

/** What the AI is told about tables. */
const TABLE_RULES = [
  '- tables: only when the points ask for a table, a proforma or details to be filled in, or give a list of details that belongs in a table; else leave it out. One entry for each table: { columns, rows, emptyRows }.',
  '  columns: the names of its columns, short, in the language of the letter, first "Sr. No.". Use exactly the columns that the points ask for; when the recipients fill in details of schools or of their heads, add "Name of School" after "Sr. No.".',
  '  rows: only the details that the points or the original letter give, one list of texts for each row, in the order of the columns. Never invent details. Leave it empty when the recipients fill in the table.',
  '  emptyRows: how many empty rows the recipients need, if the points say so.',
  'Write [TABLE 1] alone on a line in body where the first table belongs, after the paragraph that speaks of it, [TABLE 2] for the second, and so on. Never draw a table in body, and do not list its columns there again.'
];

/** The text of the letter with its tables in the places of their marks. out: Gemini's answer. */
function bodyWithTables_(body, out) {
  const list = function(v) { return Array.isArray(v) ? v : []; };
  const given = list(out.tables).slice(0, LETTER_TABLE.TABLES).map(function(t) { t = t || {}; return tableText_(list(t.columns), list(t.rows), t.emptyRows); });
  const used = [];
  // The AI may draw a table in the text all the same, often with a single empty row: that one is completed.
  const drawn = [];
  const names = function(t) { return t.split('\n')[0].toLowerCase().replace(/^\| sr\. no\. /, ''); };
  body = body.replace(/(?:^[ \t]*\|.*(?:\n|$))+/gm, function(t) {
    const cells = tableCells_(t.trim().split('\n'));
    const text = cells.length ? tableText_(cells[0], cells.slice(1)) : '';
    if (!text) return t;
    if (given.some(function(g) { return g && names(g) === names(text); })) return '\n';   // the same table twice
    drawn.push(text);
    return '[DRAWN ' + drawn.length + ']\n';
  });
  body = body.replace(/\[(TABLE|DRAWN)\s*(\d*)\]/gi, function(m, what, no) {
    const n = (Number(no) || 1) - 1;
    if (/drawn/i.test(what)) return '\n\n' + (drawn[n] || '') + '\n\n';
    if (used.indexOf(n) !== -1) return '';
    used.push(n);
    return '\n\n' + (given[n] || '') + '\n\n';
  });
  // A table without its mark comes after the last paragraph.
  given.forEach(function(t, n) { if (t && used.indexOf(n) === -1) body += '\n\n' + t; });
  return body.replace(/[ \t]*\n[ \t]*\n\s*/g, '\n\n').trim();
}

/** One table as lines of text, or ''. A table with nothing in it gets empty rows, numbered, to be filled in. */
function tableText_(columns, given, emptyRows) {
  const cell = function(v) { return String(v == null ? '' : v).replace(/[|\s]+/g, ' ').trim().slice(0, 200); };
  columns = columns.map(cell).slice(0, LETTER_TABLE.COLUMNS);
  if (columns.filter(Boolean).length < 2) return '';
  let serial = isSerialColumn_(columns[0]);
  const rows = given.filter(Array.isArray).map(function(r) { return columns.map(function(c, n) { return cell(r[n]); }); })
    .filter(function(r) { return r.some(function(c, k) { return c && (k || !serial); }); }).slice(0, LETTER_TABLE.ROWS);
  const left = given.length - rows.length;   // empty rows that the AI gave itself
  const asked = Math.floor(Number(emptyRows)) || (left > 1 ? left : 0);
  const empty = asked > 0 ? Math.min(asked, LETTER_TABLE.ROWS) : rows.length ? 0 : LETTER_TABLE.EMPTY_ROWS;
  if (!serial && !rows.length && columns.length < LETTER_TABLE.COLUMNS) { columns.unshift('Sr. No.'); serial = true; }
  for (let n = 0; n < empty; n++) rows.push(columns.map(function(c, k) { return k === 0 && serial ? String(rows.length + 1) : ''; }));
  return [columns].concat(rows).map(function(r) { return '| ' + r.join(' | ') + ' |'; }).join('\n');
}

function isSerialColumn_(name) { return /^(s(r|l)?\.?\s*no|serial|क्र|क्रम)/i.test(String(name)); }

/** The cells of the lines of a table: [[column names], [row], ...]. The line of dashes of a typed table is left out. */
function tableCells_(lines) {
  const rows = lines.map(function(l) { return l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function(c) { return c.trim(); }); })
    .filter(function(r) { return !r.every(function(c) { return /^:?-{2,}:?$/.test(c); }); });
  const n = rows.reduce(function(m, r) { return Math.max(m, r.length); }, 0);
  return rows.map(function(r) { while (r.length < n) r.push(''); return r; });
}

/** The widths of the columns (twips) for a table of this width: by their words, wider for a school or an email address. */
function tableWidths_(rows, width) {
  const weight = rows[0].map(function(name, k) {
    if (isSerialColumn_(name)) return 0.55;
    const longest = rows.slice(1).reduce(function(m, r) { return Math.max(m, r[k].length); }, 0);
    const word = name.split(/\s+/).reduce(function(m, w) { return Math.max(m, w.length); }, 0);
    return Math.max(/school|e-?mail|address|विद्यालय|स्कूल|ई-?मेल|पता/i.test(name) ? 1.5 : 1.05, word / 9, Math.min(2.5, longest / 12));
  });
  const sum = weight.reduce(function(a, b) { return a + b; }, 0);
  return weight.map(function(w) { return Math.floor(width * w / sum); });
}

/**
 * The table as Word XML. para and run: those of letterDocxParts_. An empty row is high enough to write in by hand;
 * a row is never cut by the end of the page, and the names of the columns are repeated on the next page.
 */
function tableXml_(lines, width, para, run, keepNext) {
  const rows = tableCells_(lines);
  if (!rows.length) return '';
  const widths = tableWidths_(rows, width);
  const edges = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function(e) { return '<w:' + e + ' w:val="single" w:sz="6" w:space="0" w:color="000000"/>'; }).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="' + widths.reduce(function(a, b) { return a + b; }, 0) + '" w:type="dxa"/><w:tblBorders>' + edges + '</w:tblBorders><w:tblLayout w:type="fixed"/>' +
    '<w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    '<w:tblGrid>' + widths.map(function(w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') + '</w:tblGrid>' +
    rows.map(function(r, n) {
      return '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="' + (n ? 380 : 300) + '" w:hRule="atLeast"/>' + (n ? '' : '<w:tblHeader/>') + '</w:trPr>' +
        r.map(function(c, k) {
          return '<w:tc><w:tcPr><w:tcW w:w="' + widths[k] + '" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>' +
            para(run(c, { b: !n, small: 1 }), { line: 240, jc: !n || isSerialColumn_(rows[0][k]) ? 'center' : '', keepNext: !n || (keepNext && n === rows.length - 1) }) + '</w:tc>';
        }).join('') + '</w:tr>';
    }).join('') + '</w:tbl>';
}
