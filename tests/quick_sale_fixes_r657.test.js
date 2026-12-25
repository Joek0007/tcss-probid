// r657 — Joe's 12/24 evening notes (MAP-r657). Runs the REAL code from js/ on real-shaped input.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const auth = R('js/auth.js'), q = R('js/quotes.js'), html = R('index.html');
console.log('r657 quick sale fixes, contract rows, title bars');

// ---- 1a. download keeps a payment recorded while it ran (the real lines from auth.js §14)
const keepSrc = (auth.match(/        var _pmtRecent = [^\n]*\n        _prevPmt\.forEach\([^\n]*\n/) || [''])[0];
ok(!!keepSrc && /var _pmtFetchStart = Date\.now\(\);/.test(auth), 'download records when it started and keeps recent payments');
if (keepSrc) {
  const start = Date.parse('2026-12-25T00:25:20Z');
  const run = (prev, rows) => { const _mappedPmt = rows.slice(); const _pmtHave = {}; rows.forEach(p => _pmtHave[p.id] = 1);
    new Function('_prevPmt', '_mappedPmt', '_pmtHave', '_pmtDel', '_pmtFetchStart', keepSrc)(prev, _mappedPmt, _pmtHave, [], start); return _mappedPmt; };
  // Joe's sale: payment pmt-1798158325425 saved cloud-first (synced) at 00:25:25, download started 00:25:20 without it
  const joe = { id: 'pmt-1798158325425', invoiceId: 'inv-1798158324963', amount: 81.11, paymentMethod: 'cash', _synced: true, createdAt: '2026-12-25T00:25:25.361Z' };
  ok(run([joe], []).some(p => p.id === joe.id), 'a synced payment taken while the download ran stays on the device (r656 dropped it)');
  const old = { id: 'pmt-old', amount: 5, _synced: true, createdAt: '2026-12-20T10:00:00Z' };
  ok(!run([old], []).some(p => p.id === 'pmt-old'), 'an old synced payment the cloud no longer has is still dropped (deleted elsewhere)');
  ok(run([{ id: 'pmt-off', amount: 3, _synced: false }], []).some(p => p.id === 'pmt-off'), 'an unsynced payment is still kept (r41)');
  ok(run([joe], [{ id: joe.id, amount: 81.11 }]).filter(p => p.id === joe.id).length === 1, 'no duplicate when the rows already have it');
}

// ---- 1b. how it was paid
const howSrc = q.slice(q.indexOf('function invPayHow(p){'), q.indexOf('window.invPayHow = invPayHow;'));
const how = howSrc ? new Function(howSrc + '; return invPayHow;')() : null;
ok(!!how, 'invPayHow exists');
if (how) {
  ok(how({ paymentMethod: 'cash' }) === 'Cash', 'cash → "Cash"');
  ok(how({ paymentMethod: 'check', reference: '1234' }) === 'Check #1234', 'check with a number → "Check #1234"');
  ok(how({ paymentMethod: 'card', reference: '88A1' }) === 'Card · ref 88A1', 'card with a reference → "Card · ref 88A1"');
  ok(how({ paymentMethod: 'cash', reference: 'ZZ r657 repro' }) === 'Cash · ref ZZ r657 repro', 'cash with a note keeps it');
}
ok(/'Payment received'\+\(d \? ' '\+e\(d\.slice\(0,5\)\) : ''\)\+\(how \? ' · '\+e\(how\) : ''\)/.test(q), 'the invoice document line reads "Payment received 12/24 · Cash" (Preview / Print / PDF / email all use it)');
ok(/id="inv-payments-list"/.test(html) && /pmtList\.innerHTML = _pl\.map/.test(q), 'the editor lists each payment with how it was paid');

// ---- 2 + 3. Quick sale: Bills to, and the company
const qsSrc = q.slice(q.indexOf('function _qsDccOn(){'), q.indexOf('function _qsUsedLines(){'));
function brandFor(opts) {
  const els = { 'qs-brand': { value: opts.pick || 'TCSS' } };
  const document = { getElementById: k => els[k] || null };
  const DB = { settings: opts.dcc ? { dccBrand: { cname: 'Davis Coastal Cabling' } } : {} };
  return new Function('document', 'DB', '_qsWalkin', '_qsCust', '_woCompanyFor', '_defaultBrandForUser', qsSrc + '; return _qsBrand();')(
    document, DB, () => !!opts.walk, () => opts.cust || null, ctx => opts.custCo || 'TCSS', () => opts.home || 'TCSS');
}
ok(brandFor({ dcc: true, cust: { id: 'c1' }, custCo: 'DCC', home: 'TCSS' }) === 'DCC', 'account customer of DCC, sold from a TCSS login → issued under DCC (r656: TCSS)');
ok(brandFor({ dcc: true, cust: { id: 'c2' }, custCo: 'TCSS', home: 'DCC' }) === 'TCSS', 'account customer of TCSS, sold from a DCC login → TCSS');
ok(brandFor({ dcc: true, walk: true, pick: 'DCC', home: 'TCSS' }) === 'DCC', 'walk-in: the company picked in the window');
ok(brandFor({ dcc: false, walk: true, pick: 'DCC', home: 'TCSS' }) === 'TCSS', 'walk-in where DCC is not set up: no pick, home company');
ok(/brand: _qsBrand\(\),/.test(q) && !/brand: \(typeof _defaultBrandForUser==='function'\) \? _defaultBrandForUser\(\) : null,\n    job:\{ name:'Counter sale'/.test(q), 'the sale is saved with that company');
ok(/id="qs-billto"/.test(html) && /<b>Bills to:<\/b>/.test(q) && /contact '\+escHtml\(ct\.name\)/.test(q), 'the window shows what it bills to (address, contact, email) before the sale is made');
ok(/id="qs-brand-wrap"/.test(html) && /bw\.style\.display = \(walk && _qsDccOn\(\)\) \? 'flex' : 'none'/.test(q), 'walk-in shows the company pick (only where DCC is set up)');

// ---- 3b. changing a counter sale's company afterwards
const edSrc = q.slice(q.indexOf('function invCounterBrandEditable(inv){'), q.indexOf('window.invCounterBrandEditable'));
const editable = (inv, perm, dcc) => new Function('DB', 'hasPermission', edSrc + '; return invCounterBrandEditable;')({ settings: dcc === false ? {} : { dccBrand: { cname: 'DCC' } } }, () => perm !== false)(inv);
ok(editable({ type: 'counter', counterSale: true }) === true, 'counter sale, not emailed, invoice.edit → company can change');
ok(editable({ type: 'counter', emailedAt: '2026-12-24T20:00:00Z' }) === false, 'once emailed → locked');
ok(editable({ type: 'counter' }, false) === false, 'without invoice.edit → locked');
ok(editable({ woId: 'wo-1', status: 'draft' }) === false && editable({ type: 'counter', quoteId: 'q1' }) === false, 'from a work order or quote → locked (r522)');
ok(editable({ type: 'counter' }, true, false) === false, 'DCC not set up → nothing to change');
ok(/if \(invCounterBrandEditable\(_invPrior\)\) \{\s*try \{ auditLog\('invoice_company_changed'/.test(q) && /\} else \{ invData\.brand = _invPrior\.brand \|\| _priorBrand; \}/.test(q), 'save checks again on the saved copy, logs a real change, otherwise keeps the old company');

// ---- 5 + 6. contract rows, title bars
ok(/#rc-line-items > table > tbody > tr\.rc-li-row:nth-child\(even of \.rc-li-row\),(tr\.rc-view-li:nth-child\(even of \.rc-view-li\),)?\.page table:has/.test(html) && /,#rc-line-items > table > tbody > tr\.rc-li-row(,tr\.rc-view-li)?\{border-bottom:1px solid #c5cfdb!important\}/.test(html), 'contract line rows are in the central zebra rule (stripe + line)');   // r658: the VIEW rows (rc-view-li) join the same rule
ok((html.match(/body\.dark-mode #rc-line-items > table > tbody > tr\.rc-li-row/g) || []).length === 2, 'and in its dark-mode lines');
ok(/\.modal-overlay \.modal-head,\.modal-overlay \.modal-header,\.modal-overlay \[data-win-head\]\{background:#eef3f9!important/.test(html), 'every window title bar has the light tint (beats the inline #fff ones)');
ok(/body\.dark-mode \.modal-overlay \.modal-head,body\.dark-mode \.modal-overlay \.modal-header,body\.dark-mode \.modal-overlay \[data-win-head\]\{background:#1c2633!important/.test(html), 'dark-mode title bars have their own tint');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
