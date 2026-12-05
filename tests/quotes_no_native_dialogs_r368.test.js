// r368 — Quotes (the module used live every day) had 21 native confirm()/prompt() boxes (delete quote/customer/contact,
// void invoice, team actions…). Native dialogs freeze the page and can't be answered by tests (Addendum 2 rules 16/32).
const fs = require('fs');
const q = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const crm = fs.readFileSync(__dirname + '/../js/crm.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r368 no native dialogs in Quotes ──');
const code = q.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"\\])\/\/.*$/gm,'$1');
ok('quotes.js has no native confirm/prompt/alert', !(/(^|[^.\w$])(confirm|prompt|alert)\(/.test(code)));
['deleteQuote','voidInvoice','delCustomer','delContact','delTemplate','delCatalogItem','delInventoryItem','cleanupEmptyDraftQuotes','qtResetTemplate','resetSummary','delTeamMember','checkinItem','_deleteInlineContact','delJob']
  .forEach(fn => { const i = q.search(new RegExp('\\nasync function ' + fn.replace('$','\\$') + '\\(')); const body = i >= 0 ? q.slice(i, q.indexOf('\n}', i + 5)) : ''; ok(fn + ' asks with await showConfirm', i >= 0 && /await showConfirm\(/.test(body)); });
ok('the multi-line empty-drafts message is intact', /'Found ' \+ victims\.length \+ ' empty draft quote' \+ \(victims\.length===1\?'':'s'\) \+\n\s+' \(no line items, \$0 total\)\. Delete permanently\? This cannot be undone\.', \{ title:'Remove empty drafts'/.test(q));
ok('customer profile waits for the contact delete before redrawing', /async function _cpDeleteContact\(id\)\{\n  if \(typeof delContact === 'function'\) await delContact\(id\);/.test(crm));
ok('approval-link copy fallback uses the in-app box', /await showPrompt\('Approval link', 'Copy this link for your customer:', \{ value: portalUrl/.test(q));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
