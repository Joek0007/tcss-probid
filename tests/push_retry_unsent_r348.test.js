// r348 — prod 2026-12-04: Dawn's new customer Frank Thomas was refused (403) 34 times 2:18–2:39 PM, then never sent
// again: the start-up retry only ran for OFFLINE edits, ran before the first pull (customers/contacts skipped) and cleared
// its flag anyway; auto-sync only pulls; the warning vanished on reload. Runs the REAL helpers from js/auth.js.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(name){ const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r348 failed writes are remembered and retried ──');
const store = {}; global.localStorage = { getItem:k=>store[k]===undefined?null:store[k], setItem:(k,v)=>{store[k]=String(v)}, removeItem:k=>{delete store[k]} };
global._envKey = k => k; global.document = { getElementById: () => null }; global.showToast = () => {};
const timers = []; global.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; }; global.clearTimeout = () => {};
let flushes = []; global._flushLocalChanges = r => flushes.push(r);
global._PUSH_RETRY_STEPS = [2,5,10,15]; global._pushRetryN = 0; global._pushRetryTimer = null; global._firstPullPushDone = false;
['_pushOutcome','_unsentNotice','_afterFirstPull'].forEach(n => eval('global.' + n + '=' + grab(n).replace(/^function \w+/, 'function')));

_pushOutcome(['customer Frank Thomas: new row violates row-level security policy'], true);
ok('a refused write leaves the pending flag on the device', store.probid_pendingPush === '1');
ok('…and the record of what is unsent (count + item)', JSON.parse(store.probid_unsent).n === 1 && /Frank Thomas/.test(JSON.parse(store.probid_unsent).items[0]));
ok('…and schedules a retry in 2 minutes', timers.length === 1 && timers[0].ms === 120000);
timers[0].fn(); ok('the retry actually pushes', flushes[0] === 'retry');
_pushOutcome(['x'], true); _pushOutcome(['x'], true); _pushOutcome(['x'], true); _pushOutcome(['x'], true);
ok('back-off 2 → 5 → 10 → 15 → 15 minutes', timers.map(t => t.ms / 60000).join(',') === '2,5,10,15,15');
ok('"since" keeps the first failure time', JSON.parse(store.probid_unsent).since <= JSON.parse(store.probid_unsent).last);
_pushOutcome([], false);
ok('a pass BEFORE the first pull (office records skipped) never clears the flag', store.probid_pendingPush === '1');
_pushOutcome([], true);
ok('a clean pass after the pull clears flag + record', store.probid_pendingPush === undefined && store.probid_unsent === undefined);

// after first pull: office user → notice + one pass; second pull → nothing; field user → nothing
_pushOutcome(['contact Frank Thomas: 403'], true); flushes = []; timers.length = 0;
let toasts = []; global.showToast = m => toasts.push(m);
global._currentUser = { role: 'manager' }; _firstPullPushDone = false;
_afterFirstPull(); timers.forEach(t => t.fn());
ok('after the first pull of a page load: warning shown again (survives reload)', toasts.length === 1 && /not saved to the cloud yet/.test(toasts[0]));
ok('…and one save pass runs (sends what never reached the cloud)', flushes.indexOf('after-first-pull') >= 0);
flushes = []; timers.length = 0; _afterFirstPull(); timers.forEach(t => t.fn());
ok('only once per page load', flushes.length === 0);
global._currentUser = { role: 'field' }; _firstPullPushDone = false; flushes = []; timers.length = 0; _afterFirstPull(); timers.forEach(t => t.fn());
ok('never for field / helper roles (saveDB never pushes for them)', flushes.length === 0);

// wiring
ok('pushAllToCloud records the outcome with whether the snapshot was ready', /var _snapWasReady = !!_officeSnapReady;/.test(src) && /_pushOutcome\(_pushErrors, _snapWasReady\);/.test(src));
ok('the pull calls _afterFirstPull right after the snapshot is ready', /_officeSnapReady = true;[^\n]*\n\s*try \{ if \(typeof _afterFirstPull === 'function'\) _afterFirstPull\(\); \}/.test(src));
ok('_flushLocalChanges no longer clears the flag itself', !/pushAllToCloud\(\);\s*\n\s*try \{ localStorage\.removeItem\(_envKey\('probid_pendingPush'\)\)/.test(grab('_flushLocalChanges')));
ok('customer push still marks synced only on success', /if \(!_cRetried && !\(_cUp && _cUp\.error\)\) _markConfirmed\('customers', c, _cSentH2\);/.test(src));   // r372: _markConfirmed = _officeMarkSynced + persisted baseline
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
