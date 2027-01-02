// r372 — staging 2026-12-05: a customer deleted in the app, then a reload ~12 s later — the reloaded page's cached copy
// had no _synced mark, the customer pull kept it (it only dropped "_synced && complete" rows) and re-sent it active →
// deleted_at set but is_active=true (a zombie). Runs the REAL _markConfirmed + _keepCloudMissing from js/auth.js.
// Set AUTH_SRC to point at another copy (used to prove this test fails on r371).
const fs = require('fs');
const src = fs.readFileSync(process.env.AUTH_SRC || (__dirname + '/../js/auth.js'), 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(name){ const i = src.indexOf('function ' + name + '('); if (i < 0) return null; let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r372 customers/contacts: a deleted record is not re-sent from a stale cache ──');
global._officeSnap = { customers:{}, contacts:{} };
global._officeHashFor = (t, r) => JSON.stringify(Object.keys(r).filter(k => k[0] !== '_').sort().map(k => [k, r[k]]));
const mc = grab('_markConfirmed');
ok('_markConfirmed exists', !!mc);
if (mc) eval('global._markConfirmed = ' + mc.replace(/^function \w+/, 'function'));
eval('global._keepCloudMissing = ' + grab('_keepCloudMissing').replace(/^function \w+/, 'function'));

if (mc) {
  // Simulate: saved + confirmed, then the page reloads (in-memory snapshot is gone, the record keeps _sh).
  const saved = { id:'c1', name:'ZZ TEST', phone:'555' };
  _markConfirmed('customers', saved);
  global._officeSnap = { customers:{}, contacts:{} };          // reload
  const cached = JSON.parse(JSON.stringify(saved));             // what localStorage held
  ok('after a reload, a confirmed customer the cloud no longer returns (deleted) is DROPPED — the 14:06 case', !_keepCloudMissing('customers', cached));
  const editedAfter = Object.assign(JSON.parse(JSON.stringify(saved)), { phone:'999' });
  ok('after a reload, a confirmed customer EDITED before its save went out is KEPT (the edit is not lost)', _keepCloudMissing('customers', editedAfter));
  ok('a brand-new customer never confirmed by the cloud is kept and sent', _keepCloudMissing('customers', { id:'c2', name:'New' }));
  const ct = { id:'k1', name:'Pat' }; _markConfirmed('contacts', ct); global._officeSnap = { customers:{}, contacts:{} };
  ok('contacts: confirmed + deleted elsewhere is dropped after a reload', !_keepCloudMissing('contacts', JSON.parse(JSON.stringify(ct))));
  // _sh is the version SENT, not the version when the answer came back
  const racing = { id:'c3', name:'A' }; const sentH = _officeHashFor('customers', racing); racing.name = 'B';
  _markConfirmed('customers', racing, sentH);
  ok('an edit made while the save was in flight stays "unsaved" (kept / re-pushed)', _keepCloudMissing('customers', racing));
  ok('_markConfirmed marks _synced and fills the in-memory snapshot', racing._synced === true && _officeSnap.customers.c3 === sentH);
  ok('_sh never changes the content hash (underscore keys ignored)', _officeHashFor('customers', { id:'x', a:1 }) === _officeHashFor('customers', { id:'x', a:1, _sh:'zz', _synced:true }));
}
// Tables that never set _sh keep the r355 behaviour
global._officeSnap = { invoices:{} };
ok('r355 tables unchanged: confirmed invoice with no baseline is dropped', !_keepCloudMissing('invoices', { id:'i1', _synced:true }));
ok('r355 tables unchanged: unconfirmed invoice kept', _keepCloudMissing('invoices', { id:'i2' }));

ok('customer pull uses the keep-rule (old "!(c._synced && cCloudComplete)" gone)', /\(!cCloudComplete \|\| _keepCloudMissing\('customers', c\)\)/.test(src) && !/!\(c\._synced && cCloudComplete\)/.test(src));
ok('contact pull uses the keep-rule', /\(!ctCloudComplete \|\| _keepCloudMissing\('contacts', c\)\)/.test(src) && !/!\(c\._synced && ctCloudComplete\)/.test(src));
ok('pulled customers + contacts get the persisted baseline', /cloudCusts\.forEach\(function\(cc\)\{ _markConfirmed\('customers', cc\); \}\)/.test(src) && /cloudConts\.forEach\(function\(cc\)\{ _markConfirmed\('contacts', cc\); \}\)/.test(src));
ok('single customer save marks confirmed only on success, with the hash taken before sending', /var _cSentH = _officeHashFor\('customers', c\);/.test(src) && /if \(error\) \{ console\.warn\('\[Customer Push\]', error\.message\); return \{ ok:false, error:error \}; \}\s*_markConfirmed\('customers', c, _cSentH\);/.test(src));
ok('single contact save marks confirmed on success (both upsert shapes)', (src.match(/_markConfirmed\('contacts', ct, _ctSentH\)/g) || []).length === 2);
ok('bulk customer + contact saves mark confirmed on success', /_markConfirmed\('customers', c, _cSentH2\)/.test(src) && (src.match(/_markConfirmed\('contacts', ct, _ctSentH2\)/g) || []).length === 2);
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
