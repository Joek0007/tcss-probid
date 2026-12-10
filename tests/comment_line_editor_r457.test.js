// r457 — the quote editor shows a comment line the way it prints (bold separator bar, no qty / price), item numbers
// skip comment lines, and any line can be turned into a comment line (and back) without retyping.
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8'), wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r457 comment lines in the editor ──');
const grab = name => { const i = core.indexOf('async function ' + name + '(') >= 0 ? core.indexOf('async function ' + name + '(') : core.indexOf('function ' + name + '('); let d = 0, j = core.indexOf('{', i); for (let k = j; k < core.length; k++){ if (core[k] === '{') d++; else if (core[k] === '}'){ d--; if (!d) return core.slice(i, k + 1); } } };
(async () => {
  let asked = 0, answer = true, renders = 0, dirty = '';
  const items = [ { _id:1, desc:'Upper School Vape Sensors', qty:1, unit:'ea', mc:0, lh:0 }, { _id:2, desc:'Cabling', qty:1, unit:'ea', mc:11297.5, lh:0 } ];
  const fn = new Function('lineItems','showConfirm','renderLI','calcTotals','setQQDirty', grab('toggleCommentRow') + '; return toggleCommentRow;')
    (items, async () => { asked++; return answer; }, () => renders++, () => {}, (d, m) => dirty = m);
  await fn(1);
  ok('an unpriced line becomes a comment line with no question', items[0].isComment === true && asked === 0 && items[0].qty === 0 && items[0].unit === '' && renders === 1 && /comment line/.test(dirty));
  answer = false; await fn(2);
  ok('a priced line asks first; "Keep as item" changes nothing', asked === 1 && !items[1].isComment && items[1].mc === 11297.5);
  answer = true; await fn(2);
  ok('confirmed: the priced line becomes a comment line and its price comes off', items[1].isComment === true && items[1].mc === 0);
  await fn(1);
  ok('"↩ Item" turns a comment line back into a 1 ea line', !items[0].isComment && items[0].qty === 1 && items[0].unit === 'ea');
  ok('editor comment row: bold shaded bar across the row, no qty / price inputs', /class="li-comment-row" style="background:#eef3f8"/.test(core) && /colspan="11"><input data-li="'\+item\._id\+'" data-field="desc"[^>]*font-weight:700/.test(core) && !/isComment[\s\S]{0,600}font-style:italic;color:#6d5a1f/.test(core));
  ok('every line has a 💬 button; comment lines have ↩ Item', /data-action="toggleCommentRow" data-id="'\+item\._id\+'" title="Make this a comment line/.test(core) && />↩ Item<\/button>/.test(core));
  ok('editor item numbers skip comment lines', /_liNum\+\+;/.test(core) && /'<\/span><\/td>';/.test(core) && /\+ _liNum \+/.test(core));
  ok('the button is wired', /case 'toggleCommentRow': if\(typeof toggleCommentRow==='function'\) toggleCommentRow\(id\); break;/.test(wt));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
