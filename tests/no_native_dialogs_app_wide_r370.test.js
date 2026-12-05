// r370 — finish the native-dialog sweep (59 more in 16 files) + stop the endless 400 on a non-uuid inventory tombstone.
const fs = require('fs'), path = require('path');
const dir = __dirname + '/../js/';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r370 no native dialogs anywhere + non-uuid tombstones dropped ──');
function codeOf(l){ let q = null; for (let j = 0; j < l.length; j++){ const c = l[j]; if (q){ if (c === '\\'){ j++; continue; } if (c === q) q = null; } else if (c === "'" || c === '"' || c === '`') q = c; else if (l.startsWith('//', j)) return l.slice(0, j); } return l; }
const found = [];
fs.readdirSync(dir).filter(f => f.endsWith('.js')).forEach(f => fs.readFileSync(dir + f, 'utf8').split('\n').forEach((l, i) => { const t = codeOf(l); if (/(^|[^.\w$])(confirm|prompt|alert)\(/.test(t)) found.push(f + ':' + (i + 1) + ' ' + t.trim().slice(0, 50)); }));
const allowed = found.every(x => /showConfirm|_pyAskText|: confirm\('No labor hours/.test(x));
ok('only the 5 guarded fallbacks remain app-wide (found ' + found.length + ')', found.length <= 5 && allowed);
if (!allowed) found.forEach(x => console.log('     ' + x));
const core = fs.readFileSync(dir + 'core.js', 'utf8'), auth = fs.readFileSync(dir + 'auth.js', 'utf8'), rec = fs.readFileSync(dir + 'recurring.js', 'utf8'), crm = fs.readFileSync(dir + 'crm.js', 'utf8'), inv = fs.readFileSync(dir + 'inventory.js', 'utf8');
ok('goPage stays synchronous: asks in-app, re-enters only on Yes', /function goPage\(id, _wtLeaveOk\) \{/.test(core) && /showConfirm\(_wtMsg, \{ title:'Leave Work Tracking', okLabel:'Leave' \}\)\.then\(function\(ok\)\{ if \(ok\) goPage\(id, true\); \}\);\n      return;/.test(core));
ok('start-up draft recovery asks in-app without blocking start-up', /showConfirm\('Recover the last unsaved Quick Quote draft from this browser\?'[^)]*\)\.then\(function\(ok\)/.test(auth));
ok('managed-service save waits for the price-change reason', /async function saveRC\(\) \{/.test(rec) && /await _rcCheckPriceChange\(_oldC, data\);/.test(rec));
ok('no hard-coded person as the price-change author', !/\|\|'Joe'/.test(rec));
ok('"new quote for this customer" never asks on its second clear (would wipe the customer)', /clearQQ\(true\);   \/\/ r370: already cleared/.test(crm) && !/clearQQ\(false\)/.test(crm));
ok('fleet sync messages are toasts, not alerts', !/alert\(/.test(codeOf(inv)) && /Fleet sync complete[^;]*showToast|showToast\('Fleet sync complete/.test(inv));
// non-uuid tombstones: run the real loop rule
const loopSrc = auth.slice(auth.indexOf("var _uuidId = function(v)"), auth.indexOf("// Work orders and purchase orders are HARD-delete tables"));
(async function(){
  const calls = [];
  const sb = { from: t => ({ update: () => ({ eq: (c, id) => ({ select: async () => { calls.push(t + ':' + id); return { error: /^[0-9a-f-]{36}$/.test(id) ? null : { message: 'invalid input syntax for type uuid' } }; } }) }) }) };
  const res = await new Function('_sb','isUUID','dcat','dtmpl','dinv','keepCat','keepTmpl','keepInv', 'return (async function(){ ' + loopSrc + '; return { keepCat, keepTmpl, keepInv }; })();')(
    sb, s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s),
    ['3f2a9a1e-1111-4222-8333-944455556666'], [], ['inv-1788642022481', 'a1b2c3d4-0000-4000-8000-000000000001'], [], [], []);
  ok('a non-uuid inventory tombstone is never sent and is dropped', !calls.some(c => /inv-1788642022481/.test(c)) && res.keepInv.length === 0);
  ok('uuid tombstones are still sent', calls.includes('inventory:a1b2c3d4-0000-4000-8000-000000000001') && calls.includes('catalog:3f2a9a1e-1111-4222-8333-944455556666'));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
