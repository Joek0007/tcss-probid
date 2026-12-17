// r517 — Joe 12/17 picked invoice design C ("Traditional, compact"): ONE layout for Preview, Print, the email body and
// the emailed PDF. Also fixes the emailed invoice: it always said "Due date: Upon receipt" and never took payments off.
// Runs the REAL invDocHTML / _invDueDisplay from js/quotes.js.
const fs = require('fs'), path = require('path'), vm = require('vm');
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) throw new Error('missing ' + name); let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r517 one invoice layout (design C) ──');

const ctx = { DB: { invoicePayments: [], workOrders: [{ id: 'wo1', woNumber: 'WO-1024' }], customers: [{ name: 'Sample Customer, LLC', accountNumber: '3016' }] }, Math, Number, String, Date, isFinite, parseFloat, parseInt };
vm.createContext(ctx);
vm.runInContext(['_invCustDesc', '_invCustNotes', '_invDateUS', '_invDueDisplay', 'invDocHTML'].map(n => grab(Q, n)).join('\n'), ctx);
const run = (inv, co, opts) => { ctx.__a = [inv, co, opts]; return vm.runInContext('invDocHTML(__a[0], __a[1], __a[2])', ctx); };

const TCSS = { cname: 'Acme Low Voltage, Inc.', caddr: '1 Test Rd, Town, NC 27000', cphone: '555-0100', cemail: 'billing@acme.test', _isDCC: false };
const base = { id: 'inv-1', num: 'INV-13061', date: '2026-12-17', due: '2027-01-16', terms: 'Net 30', po: '4471-B', woId: 'wo1',
  billName: 'Sample Customer, LLC', billAddr: '100 Main St', billCity: 'Greensboro', billState: 'NC', billZip: '27401',
  job: { name: 'Log in remotely and change the phone names', address: '100 Main St, Front Lobby', num: 'J-77' },
  taxRate: 7, items: [ { desc: 'Labor (5.50 hrs @ $125/hr)', cat: 'Labor', qty: 5.5, unitPrice: 125 }, { desc: 'CAT6 jack', cat: 'Material', qty: 12, unitPrice: 5.48 }, { isComment: true, desc: 'Phase 2' } ],
  subtotal: 753.26, taxAmt: 52.73, total: 805.99, notes: 'Labor: 5.50 hrs @ $125/hr\nAll drops tested and labeled.' };

// 1) due date + terms — never hard-coded
let h = run(base, TCSS, {});
ok(/01\/16\/2027/.test(h) && !/receipt/i.test(h), 'Net 30 with a due date: shows 01/16/2027, never "Upon receipt"');
ok(/Net 30/.test(h), 'terms shown');
ok(vm.runInContext("_invDueDisplay({date:'2026-12-17', terms:'Net 30'})", ctx) === '01/16/2027', 'no due date stored: worked out from date + Net 30');
ok(vm.runInContext("_invDueDisplay({date:'2026-12-17', terms:'Due on receipt'})", ctx) === 'Due on receipt', 'receipt terms: "Due on receipt"');
ok(vm.runInContext("_invDueDisplay({date:'2026-12-17', terms:'50% deposit'})", ctx) === '', 'other terms: no due date invented');

// 2) payments taken off
h = run(base, TCSS, { payments: [{ invoiceId: 'inv-1', amount: 500, paymentDate: '2026-12-20' }] });
ok(/Invoice total/.test(h) && /Payment received 12\/20/.test(h) && /−\$500\.00/.test(h), 'payment listed with its date');
ok(/Balance due<\/td><td[^>]*>\$305\.99</.test(h), 'balance due = total − payments ($305.99)');
h = run(base, TCSS, { payments: [] });
ok(!/Invoice total/.test(h) && /Balance due<\/td><td[^>]*>\$805\.99</.test(h), 'no payments: no payment lines, balance = total');

// 3) Dawn's wording + no internal bits
ok(/Labor \(5\.50 hrs\)</.test(h) && !/@ \$125\/hr/.test(h), 'line text: no "@ $…/hr" repeat');
ok(/All drops tested and labeled/.test(h) && !/Labor: 5\.50/.test(h), 'notes: auto "Labor: … @" line left off, real note kept');
ok(!/Log in remotely/.test(h), 'job title (work order task text) left off');
ok(!/Status|Unpaid|Partial/.test(h), 'no Paid/Unpaid status');
ok(!/Category/i.test(h), 'no Category column');

// 4) PO / WO / job site / account
ok(/Customer PO<\/td><td[^>]*>4471-B/.test(h) && /Work order<\/td><td[^>]*>WO-1024/.test(h), 'PO and work order # (looked up from woId) in the details box');
ok(/Job site/.test(h) && /100 Main St, Front Lobby/.test(h) && /Job #J-77/.test(h), 'Job site box: address + job #');
ok(/Account #3016/.test(h), 'account # under Bill to');
const bare = run(Object.assign({}, base, { po: '', woId: '', job: {} }), TCSS, {});
ok(!/Customer PO/.test(bare) && !/Work order/.test(bare) && !/Job site/.test(bare), 'empty PO / WO / job site: rows and box left out');
ok(/Phase 2</.test(h), 'comment rows shown');

// 5) brand — nothing hardwired
const DCC = { cname: 'Coastal Cabling LLC', caddr: '9 Dock St, Port, NC 28400', cphone: '555-0200', cemail: 'office@coastal.test', _isDCC: true };
const hd = run(base, DCC, { remitEmail: 'office@coastal.test' });
ok(/Remit to:<\/span> Coastal Cabling LLC &nbsp;&middot;&nbsp; 9 Dock St/.test(hd) && !/Total Communications|Asheboro|629-7474|tcss/i.test(hd), 'DCC invoice: DCC remit-to, no TCSS text');
ok(!/Total Communications|Asheboro|629-7474/i.test(grab(Q, 'invDocHTML')) && !/Asheboro|629-7474/.test(grab(Q, 'buildInvoiceHTML')), 'no hardwired company values in the builders');
ok((grab(Q, 'invDocHTML').match(/data-pb-keep="1"/g) || []).length >= 3, 'PDF keep-together blocks marked');

// 6) every invoice output uses the one layout
ok(/invDocHTML\(inv, b,/.test(grab(Q, 'buildInvoiceHTML')), 'Preview / Print uses invDocHTML');
ok(/invDocHTML\(inv, co,/.test(grab(Q, '_invEmailBuild')) && /buildInvoiceData\(\)/.test(grab(Q, '_invEmailBuild')), 'email body + emailed PDF use invDocHTML from the same form fields');
ok(!/'Upon receipt'|Payment due upon receipt/.test(Q), '"Upon receipt" no longer hard-coded anywhere');

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
