// r455 — a "keep on one page" section that is tall may split (Q-2094: the scope stood ~80% of a page tall, was kept
// whole, jumped to page 2 and left page 1 nearly empty). Short sections still stay whole; inner blocks still never split.
const fs = require('fs');
const q = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r455 tall sections may split ──');
const grab = name => { const i = q.indexOf('function ' + name + '('); let d = 0, j = q.indexOf('{', i); for (let k = j; k < q.length; k++){ if (q[k] === '{') d++; else if (q[k] === '}'){ d--; if (!d) return q.slice(i, k + 1); } } };
const fit = new Function('var _PB_SECTION_MAX = 0.4;' + grab('_pbFitSections') + '; return _pbFitSections;')();
// fake print document: three kept sections of 186, 752 and 300 px (Q-2094's measured heights)
const mk = h => { const cl = new Set(['prop-section','pb-section']); return { h, classList:{ remove: c => cl.delete(c), contains: c => cl.has(c) }, getBoundingClientRect: () => ({ height: h }) }; };
const secs = [mk(186), mk(752), mk(300)];
const doc = { body:{ style:{ width:'' } }, querySelectorAll: () => secs };
const n = fit(doc, 950, '7.5in');
ok('print: the 752px scope (79% of a page) is released to split', n === 1 && !secs[1].classList.contains('pb-section'));
ok('print: short sections (186px, 300px) stay whole', secs[0].classList.contains('pb-section') && secs[2].classList.contains('pb-section'));
ok('print: measured at the printed width, width put back after', doc.body.style.width === '');
ok('print: both print windows run it before printing', (q.match(/_pbFitSections\(w\.document, 950, '7\.5in'\); \} catch\(e\)\{\} w\.focus\(\); w\.print\(\);/g) || []).length === 2);
ok('emailed PDF: a tall kept section is not moved whole', /el\.classList\.contains\('pb-section'\) && h > pageH \* _PB_SECTION_MAX\) continue;/.test(q));
ok('one shared limit for both paths (40% of a page)', /var _PB_SECTION_MAX = 0\.4;/.test(q));
ok('inner blocks still never split (pb-keep / list items / table rows stay in the pager list)', /var _PB_BLOCKS = '[^']*\.pb-keep[^']*\.scope-box li[^']*\.scope-box tr/.test(q));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
