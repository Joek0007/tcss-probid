// r356 — staging 2026-12-04: a staging cache held 17 PROD quotes re-keyed onto staging ids by quote number; being newer
// they beat staging's rows and re-sent forever (the reverse direction would overwrite real prod quotes). Runs the REAL
// helpers from js/auth.js and js/core.js.
const fs = require('fs');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) throw new Error('missing ' + name); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
function load(src, name){ eval('global.' + name + ' = ' + grab(src, name).replace(/^function \w+/, 'function')); }
console.log('── r356 a quote from the other environment never takes over ──');
global._tsMs = v => v ? Date.parse(v) : 0;
['_isUuidId', '_quoteLocalPlausible', '_lwwMerge'].forEach(n => load(auth, n));
['_cacheEnvVerdict'].forEach(n => load(core, n));

// A — re-key by number only for legacy ids
ok('a legacy timestamp id may be re-keyed to the cloud id', !_isUuidId('1730000000000'));
ok('a UUID id (prod quote aed047b9…) is never re-keyed onto another id', _isUuidId('aed047b9-f344-45e3-b395-9416d50bd13b'));
ok('pull re-key line now requires a non-UUID local id', /lq\.id !== cloudNumToId\[String\(lq\.num\)\] && !_isUuidId\(String\(lq\.id\)\)/.test(auth));

// B — foreign content rejected on merge
const known = new Set(['c0000000-0000-4000-8000-000000000006', 'cust-local-new']);
const cloud = { id:'a0000000-0000-4000-8000-000000000005', num:'Q-1005', customerId:'c0000000-0000-4000-8000-000000000006', cn:'Test Customer 6', updatedAt:'2026-10-27T00:16:44Z' };
const foreign = { id:cloud.id, num:'Q-1005', customerId:'bd78a44a-20e7-4af8-a327-e4ed505acabd', cn:'Oakwood Retail Plaza', total:24925, updatedAt:'2026-10-30T01:25:57Z' };
const accept = (lr, cr) => _quoteLocalPlausible(lr, cr, known);
let m = _lwwMerge([cloud], [foreign], [], accept);
ok('the Q-1005 case: newer prod content with an unknown customer loses → staging\'s own row wins', m.length === 1 && m[0].cn === 'Test Customer 6');
const realEdit = Object.assign({}, cloud, { total: 999, updatedAt:'2026-12-04T10:00:00Z' });
m = _lwwMerge([cloud], [realEdit], [], accept);
ok('a genuine newer local edit (same customer) is kept', m[0].total === 999);
const relinked = Object.assign({}, cloud, { customerId:'cust-local-new', updatedAt:'2026-12-04T10:00:00Z' });
ok('a newer local edit re-linked to a customer this cache knows is kept', _lwwMerge([cloud], [relinked], [], accept)[0].customerId === 'cust-local-new');
const noCust = Object.assign({}, cloud, { customerId:null, total:5, updatedAt:'2026-12-04T10:00:00Z' });
ok('a newer local edit with no customer link is kept', _lwwMerge([cloud], [noCust], [], accept)[0].total === 5);
ok('without a guard, _lwwMerge behaves exactly as before (other tables unchanged)', _lwwMerge([cloud], [foreign], [])[0].cn === 'Oakwood Retail Plaza');
ok('quote pull passes the guard with the known-customer set', /DB\.quotes = _lwwMerge\(cloudQuotes, DB\.quotes, localOnlyQuotes, function\(lr, cr\)\{ return _quoteLocalPlausible\(lr, cr, _knownCustIds\); \}\)/.test(auth));

// C — the cache carries its environment
ok('same-env cache loads', _cacheEnvVerdict({ _env:'staging' }, 'staging') === 'ok');
ok('a prod-stamped cache in a staging tab is foreign', _cacheEnvVerdict({ _env:'prod' }, 'staging') === 'foreign');
ok('a staging-stamped cache in a prod tab is foreign', _cacheEnvVerdict({ _env:'staging' }, 'prod') === 'foreign');
ok('an unstamped (pre-r356) cache is kept as legacy — real unsynced prod edits are never thrown away on a guess', _cacheEnvVerdict({ quotes:[] }, 'prod') === 'legacy');
ok('both pack paths stamp the environment', /function _dbPack\(obj\)\{ _stampEnv\(obj\);/.test(core) && /function _dbPackAsync\(obj(, kind)?\)\{\s*\n\s*_stampEnv\(obj\);/.test(core));
ok('loadDB quarantines a foreign cache to IndexedDB and removes it before loading', /_verdict === 'foreign'/.test(core) && /idbSet\(_qk, raw\)/.test(core) && /localStorage\.removeItem\(DB_KEY\)/.test(core) && /parsed = \{\};/.test(core));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
