// r735: Build 1 of the link-integrity plan — a customer must be in the cloud before anything points at it
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond){ if (cond) { pass++; console.log('  \u2713 ' + name); } else { fail++; console.log('  \u2717 ' + name); } }
const A = fs.readFileSync(path.join(root,'js','auth.js'),'utf8');
const Q = fs.readFileSync(path.join(root,'js','quotes.js'),'utf8');
const W = fs.readFileSync(path.join(root,'js','workorders.js'),'utf8');
const T = fs.readFileSync(path.join(root,'js','worktracking.js'),'utf8');
function grab(src, fn){ const i = src.indexOf('function ' + fn + '('); return i < 0 ? '' : src.slice(i, i + 7000); }
const P = grab(A, '_pushCustomerToCloud');
ok('a taken account # is recognised by the unique index name', /customers_account_number_uidx/.test(grab(A,'_custAcctTaken')));
ok('re-number takes the next number from the server counter', /allocNumber\('customer', mx\)/.test(grab(A,'_custRenumber')));
ok('re-number tells the person the old and new number', /was already used by another customer/.test(grab(A,'_custRenumber')));
ok('customer push retries ONCE after a re-number', /if \(error && !_r735retried && _custAcctTaken\(error\) && await _custRenumber\(c\)\) return _pushCustomerToCloud\(c, true\);/.test(P));
ok('customer push returns ok / error', /return \{ ok:true \};/.test(P) && /return \{ ok:false, error:error \};/.test(P));
ok('sync loop re-numbers and retries too', /_custAcctTaken\(_cUp\.error\) && await _custRenumber\(c\)/.test(A));
const S = grab(Q, 'saveCustomer');
ok('saveCustomer waits for the cloud before saying saved', /var _cRes = \(typeof _pushCustomerToCloud === 'function'\) \? await _pushCustomerToCloud\(data\)/.test(S) && /if \(_cOk\) showToast\('"'\+name\+'" saved','success'\);/.test(S));
ok('the primary contact is made AFTER the customer push, and not sent if the customer failed', S.indexOf('await _pushCustomerToCloud(data)') < S.indexOf("_savePrimaryContact(data.id, data.name, !_cOk)"));
ok('an unsaved new customer is never picked on the quote', /if \(!id && _cOk && window\._newCustReturnToQuote/.test(S));
ok('the contact push can be held back', /function _savePrimaryContact\(customerId, customerName, noPush\)/.test(Q) && /if \(!noPush && typeof _pushContactToCloud === 'function'\) _pushContactToCloud\(contact\);/.test(Q));
ok('Save + Add Another waits too', /await _pushCustomerToCloud\(data\) : \{ ok:true \};   \/\/ r735/.test(grab(Q,'saveCustomerAndAnother')));
ok('a quote waits for a customer it created', /if \(cust\._synced !== true && typeof cust\._sh !== 'string'\) await _pushCustomerToCloud\(cust\);/.test(Q));
ok('a work order refuses a customer the cloud does not have', /_r735c\._synced !== true && typeof _r735c\._sh !== 'string'/.test(grab(W,'selectWOCustomer')));
ok('a quote refuses a customer the cloud does not have', /cust\._synced !== true && typeof cust\._sh !== 'string'/.test(grab(T,'selectCustomer')));
ok('r736: a refused pick puts the WO customer box back to the real customer', /r736: put the box back to the customer the work order is really on/.test(grab(W,'selectWOCustomer')));
ok('r736: a refused pick puts the quote customer box back', /r736: put the box back to the customer the quote is really on/.test(grab(T,'selectCustomer')));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
