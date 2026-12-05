// r365 — prod 2026-12-04: DB.woExpenses held all 8,292 rows since 2015 (~3.6 MB) because the bounded pull kept every
// older row it had ever seen. Runs the REAL merge rule from auth.js's wo_expenses pull.
const fs = require('fs');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const quotes = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r365 older expenses are not kept forever ──');
const a = auth.indexOf('        _prevExp.forEach(function(e){'), b = auth.indexOf('        DB.woExpenses = _mappedExp;', a);
const loop = auth.slice(a, b);
function merge(prev, cloud, ondemand, cut){
  return new Function('_prevExp','_mappedExp','_expHave','delWE','_expCut','_ondemandExpWOIds', loop + '; return _mappedExp;')
    (prev, cloud.slice(), Object.fromEntries(cloud.map(e => [e.id, 1])), [], cut, ondemand);
}
const cut = '2025-12-05T00:00:00Z';
const prev = [
  { id:'old-synced',  woId:'woA', createdAt:'2019-01-01', _synced:true },
  { id:'old-opened',  woId:'woB', createdAt:'2018-01-01', _synced:true },
  { id:'new-unsent',  woId:'woC', createdAt:'2026-12-04' },
  { id:'old-unsent',  woId:'woD', createdAt:'2017-01-01' },
  { id:'recent-gone', woId:'woE', createdAt:'2026-11-01', _synced:true }
];
const out = merge(prev, [{ id:'cloud1', woId:'woF', createdAt:'2026-11-20', _synced:true }], { woB: 1 }, cut).map(e => e.id);
ok('an older confirmed row NOT opened this session is dropped (reloads on demand)', !out.includes('old-synced'));
ok('an older row whose WO was opened this session is kept', out.includes('old-opened'));
ok('an unsent local row is always kept (recent)', out.includes('new-unsent'));
ok('an unsent local row is always kept (old)', out.includes('old-unsent'));
ok('a recent confirmed row the cloud no longer has is dropped (deleted elsewhere)', !out.includes('recent-gone'));
ok('cloud rows kept', out.includes('cloud1'));
ok('invoice editor loads the WO\'s full expense set before building', /function openInvoiceModal\(job\) \{\n  \/\/ r365[^\n]*\n  if \(job && job\.woId && typeof ensureWOExpensesLoaded === 'function'[^\n]*!job\._expLoaded\) \{\n[^\n]*\n    ensureWOExpensesLoaded\(job\.woId\)\.then\(function\(\)\{ openInvoiceModal\(_j2\); \}, function\(\)\{ openInvoiceModal\(_j2\); \}\);\n    return;/.test(quotes));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
