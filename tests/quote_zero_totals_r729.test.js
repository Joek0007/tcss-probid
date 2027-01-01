// r729 — Q-2101 (12/23 7:21 AM): a save wrote a $55 / 16 hr line with every total $0. The one quote save path refuses to
// send priced lines with all-zero totals (editor: NOT SAVED; background: prices left alone) and logs which path tried;
// the server keeps the old totals (r729 SQL). A $0 the person saved on screen is marked deliberate.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r729 quote can\'t save priced lines with $0 totals ──');
const A = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
const pick = (name) => (A.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}')) || [''])[0];
const logs = [];
const ctx = { auditLog: (e, t, id, d) => logs.push({ e, id, note: d.note }) };
vm.createContext(ctx);
vm.runInContext([pick('_qItemsHaveValue'), pick('_qTotalsAllZero'), pick('_qZeroTotalsTrap')].join('\n') + '; this.hv=_qItemsHaveValue; this.z=_qTotalsAllZero; this.trap=_qZeroTotalsTrap;', ctx);
const chris = { num:'Q-2101', items:[{ desc:'Pathway Conduit Installation', qty:1, mc:55, lh:16 }], total:0, sellBeforeTax:0, totalMaterialCost:0, laborSell:0, materialSell:0, totalLaborHours:0 };
ok('Chris\'s 12/23 save (a $55 / 16 hr line, every total $0) is caught', ctx.trap(chris, 'q1', { interactive:true }) === true);
ok('…and logs which path tried', logs.length === 1 && logs[0].e === 'quote_zero_totals_blocked' && /editor save/.test(logs[0].note));
ok('a priced quote with real totals is not caught', ctx.trap(Object.assign({}, chris, { total:2280, totalMaterialCost:55 }), 'q1', {}) === false);
ok('an empty quote at $0 is not caught', ctx.trap({ items:[], total:0 }, 'q2', {}) === false);
ok('lines with no amounts at $0 are not caught', ctx.trap({ items:[{ desc:'note', qty:1, mc:0, lh:0 }], total:0 }, 'q3', {}) === false);
ok('a fixed-price line counts as priced', ctx.hv([{ qty:1, fixedSell:110 }]) === true);
ok('a flat-labor line counts as priced', ctx.hv([{ qty:1, labor:{ flat:2020.84 } }]) === true);
ok('a missing qty counts as 1 (the save sends qty || 1)', ctx.hv([{ mc:5 }]) === true);
ok('zero qty is not priced', ctx.hv([{ qty:0, mc:5 }]) === false);
ok('editor save / a new quote: refused with a plain reason', /if \(_zeroTrap && \(opts\.interactive \|\| !cur\.data\)\) \{\s*return \{ ok:false, error:'prices did not calculate/.test(A));
ok('background save on an existing quote: the prices are left out of the send', /if \(_zeroTrap\) \{ mine = Object\.assign\(\{\}, mine\);[\s\S]{0,200}_Q_PRICING_KEYS\.forEach\(function\(k\)\{ delete mine\[k\];/.test(A));
ok('a $0 total saved on screen is sent as deliberate (clear_fields total_sell)', /if \(opts\.interactive && k === 'total_sell' && !\(Number\(row\[k\]\) > 0\)\) clears\.push\('total_sell'\)/.test(A));
const sqlPath = path.join(__dirname, '..', '..', 'sql', 'r729_quote_zero_totals_guard.sql');
if (fs.existsSync(sqlPath)) {
  const S = fs.readFileSync(sqlPath, 'utf8');
  ok('SQL: server keeps the old totals when a save zeroes them with priced lines', /NEW\.total_sell := OLD\.total_sell/.test(S) && /not \('total_sell' = any\(c\)\)/.test(S));
  ok('SQL: runs before the updater stamp empties clear_fields', /trg_quote_zero_totals_guard/.test(S));
} else console.log('  (r729 SQL file not in this checkout — database checks skipped)');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
