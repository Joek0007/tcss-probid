// r707 — Joe 12/30: the internal copy ("Internal Pricing Analysis") should show the % off MSRP used per vendor,
// so a reviewer sees it at a glance without opening the quote. No discount typed → shown in red as full MSRP.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r707 internal copy shows discount off MSRP ──');
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
const grab = name => (Q.match(new RegExp('function ' + name + '\\(\\w*\\) \\{[\\s\\S]*?\\n\\}')) || [''])[0];
const ctx = { DB: { catalog: [ { id:'c9', part:'R200-128GB', partNum:'R200-128GB', vendor:'Rhombus', msrp:799, priceMode:'msrp' } ] }, Object, Math, parseFloat };
vm.createContext(ctx); vm.runInContext(grab('_qqLineMsrp') + '\n' + grab('qqVendorDiscountRows'), ctx);
const q = { vendorDiscounts: { Rhombus: 0.3 }, items: [
  { vendor:'Rhombus', msrp:1000, priceMode:'msrp', qty:2, mc:700 },
  { vendor:'Rhombus', msrp:500, priceMode:'msrp', qty:1, mc:350 },
  { vendor:'Verkada', msrp:200, priceMode:'msrp', qty:3, mc:200 },
  { name:'Cat6 cable', qty:10, mc:0.4 } ] };
const rows = ctx.qqVendorDiscountRows(q);
ok('one row per MSRP vendor, sorted, non-MSRP lines left out', rows.length === 2 && rows[0].vendor === 'Rhombus' && rows[1].vendor === 'Verkada');
ok('Rhombus 30% · 2 items · list $2,500 · cost $1,750', rows[0].pct === 30 && rows[0].n === 2 && rows[0].msrpSub === 2500 && rows[0].costSub === 1750);
ok('Verkada with no discount typed → pct 0 (shown as full MSRP)', rows[1].pct === 0 && rows[1].msrpSub === 600);
ok('does not change the quote items', q.items[0].mc === 700 && Object.keys(q.items[3]).length === 3);
ok('quote with no MSRP lines → no rows', ctx.qqVendorDiscountRows({ items:[{ qty:1, mc:5 }] }).length === 0);
ok('missing items / discounts → no crash', ctx.qqVendorDiscountRows({}).length === 0);
const sec = (Q.match(/function internalSectionHTML\(\) \{[\s\S]*?\n  \}/) || [''])[0];
ok('internal box draws the rows right after Material / Equipment Cost', /qqVendorDiscountRows\(q\)/.test(sec) && /Material \/ Equipment Cost<\/td>.*?' \+ vdHtml \+ '/.test(sec));
ok('no-discount wording present, red', /no discount entered \(cost = full MSRP\)/.test(sec) && /color:#c62828;font-weight:600">' \+ escHtml\(r\.vendor\)/.test(sec));
ok('vendor name escaped', /escHtml\(r\.vendor\)/.test(sec));
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('quotes.js token ≥ r707', /js\/quotes\.js\?v=r7(0[7-9]|[1-9]\d)/.test(IX));
console.log((fail ? '❌' : '✅') + ' r707: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
