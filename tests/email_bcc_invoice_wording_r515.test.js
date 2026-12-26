// r515 — Dawn 12/17: invoice "Send Invoice" did nothing (bccList used but never defined since r461); BCC on every
// one-at-a-time email; invoice wording the customer doesn't need. Also: no send hangs forever.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const Q = R('js/quotes.js'), C = R('js/core.js'), P = R('js/purchaseorders.js'), L = R('js/leads.js'), W = R('js/workorders.js'), H = R('index.html');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name){ const i = src.indexOf('function ' + name); const a = src.lastIndexOf('\n', i) + 1; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(a, j + 1); }

// 1) every send function that uses bccList / bcc defines it first (the r461 slip)
const inv = grab(Q, 'sendInvoiceConfirmed');
ok(/var bccList = _parseEmails\(\(document\.getElementById\('ei-bcc'\)/.test(inv) && inv.indexOf('var bccList') < inv.indexOf('concat(ccList, bccList)'), 'invoice send defines bccList before using it (Send Invoice works again)');
for (const [name, src] of [['sendInvoiceConfirmed', Q], ['_sendPOEmailNow', P], ['ldSheetEmailSend', L]]){
  const f = grab(src, name);
  const usesB = /bccList|\bbcc\b/.test(f), defines = /var bccList|bccList\s*=\s*split|,\s*bccList\s*=|bcc = split/.test(f);
  ok(usesB && defines && /fd\.append\('bcc'/.test(f) && /confirmRecipients\([^)]*bcc/.test(f), name + ': BCC read, typo-checked and sent');
}
// 2) BCC box filled with your own email on every one-at-a-time email window
const ctx = { _currentUser: { email: 'dawnb@tcss.com' }, String };
vm.createContext(ctx); vm.runInContext(grab(C, 'bccIsStaging') + grab(C, 'bccMyEmail') + grab(C, 'bccHintText') + grab(C, 'bccRowHTML'), ctx);   // r673: staging rule helpers
const row = vm.runInContext("bccRowHTML('x-bcc')", ctx);
ok(/id="x-bcc"/.test(row) && /value="dawnb@tcss\.com"/.test(row) && /×/.test(row), 'BCC box comes filled with the sender\'s own email, × to remove');
ok(/id="ei-bcc-row"/.test(H) && /bccRowHTML\('ei-bcc'\)/.test(Q), 'invoice window has the BCC box');
ok(/bccRowHTML\('pe-bcc'/.test(P), 'purchase order window has the BCC box');
ok(/bccRowHTML\('ldm-bcc'/.test(L), 'lead sheet window has the BCC box');
ok(/id="eq-bcc"/.test(H), 'proposal window keeps its BCC box (r461)');

// 3) no send hangs forever
const mg = grab(C, 'mgSend');
ok(/AbortController/.test(mg) && /90000/.test(mg) && /NOT sent/.test(mg), 'a send gives up after 90 s and says it was NOT sent');

// 4) Dawn's wording — run the real cleaners
const c2 = { String }; vm.createContext(c2); vm.runInContext(grab(Q, '_invCustDesc') + grab(Q, '_invCustNotes'), c2);
ok(vm.runInContext("_invCustDesc('Labor (2.50 hrs @ $95/hr)')", c2) === 'Labor (2.50 hrs)', 'line description: "@ $95/hr" left off (rate is in its own column)');
ok(vm.runInContext("_invCustDesc('Cat6 drop — 3 @ 10 ft')", c2) === 'Cat6 drop — 3 @ 10 ft', 'other "@" text untouched');
ok(vm.runInContext("_invCustNotes('Labor: 2.50 hrs @ $95/hr\\nAll good. Nothing to change.')", c2) === 'All good. Nothing to change.', 'notes: the auto "Labor: … @ $…/hr" line left off, real notes kept');
ok(!/'Paid':totalPaid>0\?'Partial':'Unpaid'/.test(Q) && !/Status/.test(Q.slice(Q.indexOf('function invDocHTML('), Q.indexOf('function buildInvoiceHTML('))), 'no Paid/Unpaid status on the customer\'s invoice (r517: one layout)');
const _doc = Q.slice(Q.indexOf('function invDocHTML('), Q.indexOf('function buildInvoiceHTML('));   // r517: one layout
ok(!/job\.name/.test(_doc), 'Job site: the work order task text (job name) is left off');
ok(/\['Work order', e\(woNum\)/.test(_doc), 'the Work Order number still shows');
ok(/desc:'Labor \('\+totalHrs\.toFixed\(2\)\+' hrs\)'/.test(W) && !/notes:'Labor: '\+totalHrs/.test(W), 'new work-order invoices are written without the rate repeats');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
