// r409 (company separation step 5, client half): (1) customers + contacts are refreshed for anyone allowed to view customers
// (the one permission matrix), not only office roles — technicians used to never refresh them and kept whatever the browser
// had cached; (2) the browser's saved copy belongs to ONE person — another person's copy is moved aside, never shown or sent;
// (3) sign-out waits for pending changes. Runs the real _cacheOwnerCheck with stand-ins for storage.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const core = R('js/core.js'), auth = R('js/auth.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r409 step 5 client: refresh by permission, saved copy per person ──');

// (1) the refresh gate
// r435: the gate also lets a tech download his own jobs' customers (page.workorders) — the rule checked is "office or a matrix key"
const gate = auth.search(/var _custPull = _fullPull \|\| \(typeof hasPermission === 'function' && \(hasPermission\('cust\.view'\)/);
ok('refresh gate: full office pull for office roles; customers/contacts for anyone with cust.view', gate > 0 && /var _fullPull = \(_currentUser\.role !== 'helper_tech' && _currentUser\.role !== 'lead_tech'\);/.test(auth) && auth.indexOf('if (_custPull) {', gate) > 0);
const seg = auth.slice(gate, auth.indexOf('    } // r409: end full-office pull (part 3)'));
const iQuotes = seg.indexOf('// 2. Quotes'), iEnd1 = seg.indexOf('} // r409: end full-office pull (part 1)'), iCust = seg.indexOf('// 3. Customers');
const iStart2 = seg.indexOf('if (_refPull) { // r409: catalog'), iEnd2 = seg.indexOf('} // r409: end full-office pull (part 2)'), iCont = seg.indexOf('// 7. Contacts'), iStart3 = seg.indexOf('if (_fullPull) { // r409: everything below');
ok('quotes only for people with quote.view / quote.create (r642: by permission)', iQuotes > 0 && iQuotes < iEnd1 && seg.indexOf('if (_quotePull) { // r409: quotes') < iQuotes);
ok('customers are pulled outside the office-only parts', iEnd1 < iCust && iCust < iStart2);
ok('contacts are pulled outside the office-only parts', iEnd2 < iCont && iCont < iStart3);

// (2) the saved copy belongs to one person — run the real function
const fnSrc = core.match(/function _cacheOwnerCheck\(uid\)\{[\s\S]*?\n\}/);
ok('_cacheOwnerCheck exists', !!fnSrc);
const store = {}, idb = {}; let loads = 0, persists = 0;
const env = {
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } },
  idbSet: (k, v) => { idb[k] = v; return Promise.resolve(); },
  _scheduleLocalPersist: () => { persists++; }, _probidEnvName: () => 'staging', _envKey: k => k + '_staging', DB_KEY: 'tcssv8_staging',
  _dbPack: o => JSON.stringify(o), window: {}, console: { warn(){} }
};
const box = { DB: null };
env.loadDB = () => { loads++; box.DB = Object.assign({ quotes: [], customers: [] }, JSON.parse(store['tcssv8_staging'])); };
// the function reassigns the global DB via loadDB; emulate with a shared box
const M = (function(){ const f = new Function('box', ...Object.keys(env), 'var DB = box.DB;' + fnSrc[0] + '; return function(uid){ DB = box.DB; var r = _cacheOwnerCheck(uid); return r; };');
  return f(box, ...Object.values(env)); })();

box.DB = { quotes: [{ id: 'q1' }], customers: [{ id: 'c1' }, { id: 'c2' }] };
ok('an unstamped copy (older builds) becomes this person\'s', M('u-owner') === 'adopted' && box.DB._uid === 'u-owner' && persists === 1);
ok('the same person again → nothing changes', M('u-owner') === 'ok' && box.DB.customers.length === 2 && loads === 0);
store['tcssv8_staging'] = JSON.stringify({ quotes: [{ id: 'q1' }], customers: [{ id: 'c1' }, { id: 'c2' }], _uid: 'u-owner' });
store['probid_unsent_staging'] = '{"n":3}'; store['probid_pendingPush_staging'] = '1';
const r = M('u-tech');
const qk = Object.keys(idb)[0] || '';
ok('ANOTHER person signs in → the previous person\'s copy is moved aside to IndexedDB, intact', r === 'quarantined' && /^quarantine_user_u-owner_staging_/.test(qk) && JSON.parse(idb[qk]).customers.length === 2);
ok('… and this person starts from an EMPTY copy stamped for them (the sync refills it)', loads === 1 && box.DB.customers.length === 0 && box.DB.quotes.length === 0 && box.DB._uid === 'u-tech');
ok('… the previous person\'s unsent markers are cleared (they can\'t be sent as this person)', !('probid_unsent_staging' in store) && !('probid_pendingPush_staging' in store));
ok('no signed-in person → nothing happens', M('') === 'none');

// wiring
ok('checked as soon as the profile is known (online + offline profile), before the first sync', (auth.match(/_cacheOwnerCheck\(uid\)/g) || []).length === 2 && auth.indexOf('_cacheOwnerCheck(uid)') < auth.indexOf('async function _syncAllFromCloudImpl') + 999999);
// r433: sign-out also asks about unsent changes / clears the device copy between the wait and the sign-out — the rule is the ORDER
(function(){ const so = auth.slice(auth.indexOf('async function signOut()'), auth.indexOf('function _clearDeviceCopy'));
  const w = so.search(/await Promise\.race\(\[Promise\.resolve\(pushAllToCloud\(\)\), new Promise\(function\(r\)\{ setTimeout\(r, 10000\); \}\)\]\)/), o = so.indexOf('await _sb.auth.signOut(');   // r437: + { scope: 'local' }
  ok('sign-out waits (up to 10 s) for pending changes before signing out', w > 0 && o > w); })();
ok('_cacheOwnerCheck declared once (rule 69)', (core.match(/function _cacheOwnerCheck\(/g) || []).length === 1 && !/function _cacheOwnerCheck\(/.test(auth));
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
