// r611 — live story run on prod (12/20): a mouse click on a quote line search result never added the line
// (hover re-drew the list under the pointer, 10 re-draws a second measured). Also Page Access first in a person's ⚙ Access list.
const fs = require('fs'), vm = require('vm');
const Q = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r611 typeahead click + access order ──');
const i = Q.indexOf('function qqTaHover'); const hv = Q.slice(i, Q.indexOf('\n}\n', i) + 2);
ok('hover no longer re-draws the list', !/qqTypeaheadRender\(\)/.test(hv));
ok('result rows still add on mousedown', /onmousedown="event\.preventDefault\(\);qqTypeaheadAdd\('\+i\+'\)"/.test(Q));
// behaviour: hovering the same row twice does nothing; a new row only recolours
let renders = 0; const rows = [0,1,2].map(n => ({ n, style:{}, getAttribute: () => String(n) }));
const ctx = { _qqTaIdx: 0, qqTypeaheadRender(){ renders++; }, document: { querySelectorAll: () => rows } };
vm.createContext(ctx); vm.runInContext(hv, ctx);
vm.runInContext('qqTaHover(0); qqTaHover(0); qqTaHover(2);', ctx);
ok('hover: no re-draws, highlight moves', renders === 0 && ctx._qqTaIdx === 2 && rows[2].style.background === '#eef6ff' && rows[0].style.background === '');
const e = Q.slice(Q.indexOf('function openUserPermsEditor'), Q.indexOf('function openUserPermsEditor') + 2500);
ok('Page Access group drawn first', /a==='Page Access'\?0:1/.test(e) && /_gOrder\.forEach/.test(e));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
