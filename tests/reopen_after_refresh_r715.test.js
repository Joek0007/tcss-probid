// r715 — Joe 12/30: "anytime you're in a module, it always kicks you out of it when you do a hard refresh."
// A refresh reopens the record that was open on that page in this tab, through the Backtrack openers.
'use strict';
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r715 reopen after refresh ──');
global.window = {}; global.document = undefined;
const B = require(path.join(__dirname, '..', 'js', 'backtrack.js'));
const now = Date.now();
const pick = B.btReopenPick;
ok('quote open on the quote page → reopened', !!pick({ t:'quote', id:'q1', page:'qq', at: now - 1000 }, 'qq', now));
ok('refresh landed on another page → nothing reopens', pick({ t:'quote', id:'q1', page:'qq', at: now }, 'quotes', now) === null);
ok('older than 12 hours → nothing', pick({ t:'wo', id:'w1', page:'workorders', at: now - 13 * 3600e3 }, 'workorders', now) === null);
ok('Work Tracking left to its own restore', pick({ t:'wt', id:'p1', page:'worktracking', at: now }, 'worktracking', now) === null);
ok('unknown type / nothing stored → nothing', pick({ t:'zzz', id:'1', page:'qq', at: now }, 'qq', now) === null && pick(null, 'qq', now) === null);
const S = fs.readFileSync(path.join(__dirname, '..', 'js', 'backtrack.js'), 'utf8');
ok('remembered per tab (sessionStorage), per environment, page + window slots', /sessionStorage\.setItem\(_reKey\(slot\)/.test(S) && /'pb_reopen_' \+/.test(S) && /return BT_REOPEN_MODAL\[t\] \? 'win' : 'page'/.test(S));
ok('a window over a page reopens after the page record', /if \(p\) _reOpenWhenReady\(p, w \? function\(\)\{ _reOpenWhenReady\(w\); \} : null\);/.test(S));
ok('every opener that records Backtrack also remembers', /function btRecord\(t, id, label, sub\)\{\s*try \{\s*btRememberOpen\(t, id\);/.test(S));
ok('reopens through the Backtrack opener (permission / not-found checks apply)', /BT_TYPES\[o\.t\]\.open\(o\.id\)/.test(S));
ok('waits for the list a WO / customer / contact opener needs (≤15 s)', /wo:'workOrders', customer:'customers', contact:'contacts'/.test(S) && /15000/.test(S));
const C = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
ok('start-up route calls it after landing on the page', /try \{ goPage\(id\); \} catch \(e\) \{\}\s*\/\/ r715[^\n]*\n\s*try \{ if \(typeof btReopenAfterBoot === 'function'\) btReopenAfterBoot\(id\); \}/.test(C));
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
ok('closing a WO / PO / invoice / contact window forgets it', /function closeModal\(id\) \{ if \(typeof btForgetModal === 'function'\) btForgetModal\(id\);/.test(Q) && /wo:'modal-work-order', po:'modal-po', invoice:'modal-invoice', contact:'modal-contact', lead:'modal-ld'/.test(S));
ok('closing a lead, leaving a customer profile, or a new quote forgets it',
  /function ldClose\(\)\{ if \(typeof btForgetOpen === 'function'\) btForgetOpen\('lead'\);/.test(fs.readFileSync(path.join(__dirname, '..', 'js', 'leads.js'), 'utf8')) &&
  /function closeCustomerProfile\(\) \{\s*if \(typeof btForgetOpen === 'function'\) btForgetOpen\('customer'\);/.test(fs.readFileSync(path.join(__dirname, '..', 'js', 'crm.js'), 'utf8')) &&
  /async function clearQQ\(skipConfirm\) \{[\s\S]{0,400}if \(typeof btForgetOpen === 'function' && typeof _bootRouteApplied !== 'undefined' && _bootRouteApplied\) btForgetOpen\('quote'\);/.test(fs.readFileSync(path.join(__dirname, '..', 'js', 'reports.js'), 'utf8')));
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('r716: start-up clearing of the editor does not forget the quote to reopen', /_bootRouteApplied\) btForgetOpen\('quote'\)/.test(fs.readFileSync(path.join(__dirname, '..', 'js', 'reports.js'), 'utf8')));
ok('tokens r715 on the 6 edited files + build', ['core','quotes','backtrack','leads','crm','reports'].every(f => new RegExp('js/' + f + '\\.js\\?v=r7(1[5-9]|[2-9]\\d)').test(IX)) && /APP_BUILD = 'v9 · r7(1[5-9]|[2-9]\d)'/.test(IX));
console.log((fail ? '❌' : '✅') + ' r715: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
