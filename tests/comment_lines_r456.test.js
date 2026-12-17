// r456 — comment lines: kept through save + reload (quote_extras.lineComment), shown bold across the row with no number /
// quantity / unit / price in every proposal layout; one line-item save per quote at a time in the database.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const q = R('js/quotes.js'), au = R('js/auth.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r456 comment lines ──');
const grab = (src, name) => { const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } } };
// round trip: what is saved in quote_extras comes back onto the reloaded lines
const extras = new Function(grab(au, '_quoteExtras') + '; return _quoteExtras;')();
const apply  = new Function(grab(au, '_applyQuoteExtras') + '; return _applyQuoteExtras;')();
const local = { items:[ { isComment:true, desc:'Upper School Vape Sensors (IRN 210) (Change Order#2)', qty:0 }, { desc:'Cabling', qty:1, mc:11297.5 }, { desc:'Sensors', qty:1, mc:6500 } ] };
const x = extras(local);
ok('the comment mark is saved with the quote', JSON.stringify(x.lineComment) === '[true,false,false]');
// what the cloud gives back: the line-items table has no comment column (qty 1, unit ea)
const reloaded = { items:[ { desc:'Upper School Vape Sensors (IRN 210) (Change Order#2)', qty:1, unit:'ea' }, { desc:'Cabling', qty:1 }, { desc:'Sensors', qty:1 } ] };
apply(reloaded, { quote_extras: x });
ok('after a reload the comment line is a comment again', reloaded.items[0].isComment === true && !reloaded.items[1].isComment && !reloaded.items[2].isComment);
const legacy = { items:[ { desc:'a' }, { desc:'b' } ] }; apply(legacy, { quote_extras: {} });
ok('older quotes (no mark saved) are unchanged', !legacy.items[0].isComment && !legacy.items[1].isComment);
// look
const row = new Function('escHtml', grab(q, '_qCommentRow') + '; return _qCommentRow;')(s => String(s));
const html = row('Upper School Vape Sensors', 6);
ok('comment row is bold, across the whole row, nothing else on it', /colspan="6"/.test(html) && /font-weight:700/.test(html) && !/font-style:italic/.test(html) && (html.match(/<td/g) || []).length === 1);
ok('every proposal layout uses it (itemized, lump-sum list, phases)', (q.match(/if \(item\.isComment\) \{ if \(item\.desc\) rows \+= _qCommentRow\(item\.desc, 6\); return; \}/g) || []).length === 3);
ok('no italic comment rows left in proposals', !/isComment[^\n]{0,160}font-style:italic/.test(q));
ok('lump-sum item list numbers skip comment lines', /var _inc = 0;[\s\S]{0,900}\(\+\+_inc\)/.test(q));
ok('invoice comment lines bold too', /li\.isComment\) return '<tr><td colspan="4"[^']*font-weight:700/.test(q));   // r517: one invoice layout (invDocHTML)
if (fs.existsSync(__dirname + '/../migrations/r456a-one-line-save-at-a-time-PROD.sql')) {
  ok('database: one line-item save per quote at a time', /perform pg_advisory_xact_lock\(hashtext\('quote_line_items:' \|\| p_quote_id::text\)\);/.test(R('migrations/r456a-one-line-save-at-a-time-PROD.sql')));
} else console.log('  (SQL file not in this copy — database check skipped)');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
