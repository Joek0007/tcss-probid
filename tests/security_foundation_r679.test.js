// r679 foundation fix — offline checks that run in every build (no network):
//  1. the allowlist is well formed: every line has a flag, an object and a reason of real length
//  2. every edge function in supabase/functions verifies its caller (one of the known ways), or is retired (410)
//  3. the inventory SQL still checks the things it must (so nobody quietly weakens the checker)
'use strict';
const fs = require('fs'), path = require('path');
const lib = require('./security/inventory_lib.js');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

const FLAGS = ['NO_RLS','NO_POLICY','WRITE_TRUE','READ_ALL','HARDCODED_ROLES','READ_NO_MATRIX','WRITE_NO_MATRIX','ANON_CALLABLE','NO_MATRIX_CHECK','DUPLICATE_MATRIX'];
const allow = lib.readAllowlist();
ok(allow.length > 0, 'allowlist has entries (' + allow.length + ')');
allow.forEach(a => {
  if (FLAGS.indexOf(a.flag) < 0 || !a.obj || !a.reason || a.reason.trim().length < 15)
    ok(false, 'allowlist line ' + a.line + ' needs a known flag, an object and a real reason: ' + JSON.stringify(a));
});
ok(!allow.some(a => a.flag === 'NO_RLS'), 'no table may be accepted with row level security off');
ok(!allow.some(a => a.flag === 'DUPLICATE_MATRIX'), 'no second copy of the permission logic may be accepted');
const dup = {}; allow.forEach(a => { const k = a.flag + ' ' + a.obj; dup[k] = (dup[k] || 0) + 1; });
ok(!Object.keys(dup).some(k => dup[k] > 1), 'no duplicate allowlist lines');

// edge functions: each must show how it checks its caller
const FN_DIR = path.join(__dirname, '..', 'supabase', 'functions');
const WAYS = [
  [/status:\s*410/, 'retired (410 to everyone)'],
  [/auth\.getUser\(/, 'signed-in user (getUser)'],
  [/app_send_allowed/, 'matrix via app_send_allowed'],
  [/_secret_ok/, 'server secret checked in the database'],
  [/x-notif-secret|notif_dispatch_secret/, 'server secret (notify-dispatch)'],
  [/!==\s*BACKUP_SECRET|secret !== BACKUP_SECRET/, 'server secret (x-backup-secret)'],
  [/searchParams\.get\("k"\)[^\n]*!==\s*SECRET/, 'shared secret in the receipt URL'],
  [/hmac|createHmac|signature/i, 'signed webhook'],
  [/INBOUND|inbound_key|x-probid-key/i, 'inbound form key'],
  [/v\.token\s*===\s*token/, 'per-vendor link token'],
];
const fns = fs.existsSync(FN_DIR) ? fs.readdirSync(FN_DIR).filter(d => fs.existsSync(path.join(FN_DIR, d, 'index.ts'))) : [];
ok(fns.length >= 15, 'all edge functions are kept in the repo (' + fns.length + ')');
fns.forEach(fn => {
  const src = fs.readFileSync(path.join(FN_DIR, fn, 'index.ts'), 'utf8');
  const uses = /SERVICE_ROLE_KEY/.test(src);
  const way = WAYS.find(w => w[0].test(src));
  ok(!uses || !!way, fn + ': ' + (uses ? (way ? 'checks caller — ' + way[1] : 'uses the service key but never checks who is calling') : 'does not use the service key'));
});
['photo-bytes','photo-signed-urls'].forEach(fn => {
  const p = path.join(FN_DIR, fn, 'index.ts');
  ok(fs.existsSync(p) && /status:\s*410/.test(fs.readFileSync(p, 'utf8')) && !/SERVICE_ROLE_KEY/.test(fs.readFileSync(p, 'utf8')), fn + ' is retired (410, reads nothing)');
});
const bs = fs.readFileSync(path.join(FN_DIR, 'backup-storage', 'index.ts'), 'utf8');
ok(/x-backup-secret/.test(bs) && /backup_storage_secret_ok/.test(bs) && bs.indexOf('backup_storage_secret_ok') < bs.indexOf('createBucket'), 'backup-storage checks the secret before doing anything');
const nv = fs.readFileSync(path.join(FN_DIR, 'notify-vehicle-issue', 'index.ts'), 'utf8');
ok(/getUser\(/.test(nv) && /vehicles\.issues\.manage/.test(nv) && /reported_by !== uid/.test(nv), 'notify-vehicle-issue: only the reporter or a vehicle-issue manager');

// the checker itself
const sql = fs.readFileSync(path.join(__dirname, 'security', 'security_inventory.pgsql'), 'utf8');
['NO_RLS','WRITE_TRUE','READ_ALL','HARDCODED_ROLES','WRITE_NO_MATRIX','ANON_CALLABLE','NO_MATRIX_CHECK','DUPLICATE_MATRIX','RESTRICTIVE','app_perm_core','storage'].forEach(w =>
  ok(sql.indexOf(w) >= 0, 'checker still looks for ' + w));

// app side: buttons follow the same keys the server checks
const cal = fs.readFileSync(path.join(__dirname, '..', 'js', 'calendar.js'), 'utf8');
ok(!/\['owner','manager','back_office'\]\.indexOf\(_role\)/.test(cal) && /hasPermission\('docs\.field\.delete'\)/.test(cal), 'job photo delete/caption button follows docs.field.delete (no fixed role list)');
const veh = fs.readFileSync(path.join(__dirname, '..', 'js', 'vehicles.js'), 'utf8');
ok(/_hp\('vehicles\.manage'\) \? '' : 'none'/.test(veh) && /_hp\('wo\.create'\) \? '' : 'none'/.test(veh), 'Vehicles page hides New Vehicle / New Work Order from people without the key');
ok(/function newVehicle\(\)\{\s*if \(typeof hasPermission === 'function' && !hasPermission\('vehicles\.manage'\)\)/.test(veh), 'newVehicle() itself refuses without vehicles.manage');

// r681: app keys vs server — the reasoned list is well formed, names only keys the app still checks, and the r681
// attack tests still try each key that used to be checked only in the app (the CI security job runs them on staging).
(function(){
  const keys = lib.appKeys(path.join(__dirname, '..'));
  const ui = lib.readUiOnly();
  ok(keys.length >= 90, 'app permission keys found (' + keys.length + ')');
  ok(ui.every(u => u.key && u.reason && u.reason.trim().length >= 30), 'every ui_only_keys.tsv line has a key and a real reason');
  ok(ui.every(u => keys.indexOf(u.key) >= 0), 'ui_only_keys.tsv names only keys the app still checks');
  ok(ui.length <= 4, 'no more than the 4 reasoned app-only keys (' + ui.map(u => u.key).join(', ') + ')');
  const at = fs.readFileSync(path.join(__dirname, 'security', 'attack_tests.pgsql'), 'utf8');
  ['wo_status','wo_reopen','wo_change_order','wo_from_quote','inv_from_wo','quote_brand','rfq_award','rfq_convert','tool_transfer','time_notes','terms_admin','job_profit']
    .forEach(k => ok(at.indexOf("('" + k + "'") >= 0, 'attack tests try ' + k + ' for every role'));
})();
// r680: the repo is PUBLIC — no password literals anywhere in what ships
(function(){
  const root = path.join(__dirname, '..'); const bad = [];
  (function walk(d){ fs.readdirSync(d, { withFileTypes:true }).forEach(e => {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === '.github') return;
    const f = path.join(d, e.name);
    if (e.isDirectory()) return walk(f);
    if (!/\.(js|html|json|ts|md|yml)$/.test(e.name)) return;
    const t = fs.readFileSync(f, 'utf8');
    if (/(PASS(WORD)?|_PASS)\s*[=:][^\n]*\|\|\s*['"][^'"]{6,}['"]/.test(t) || new RegExp('TCSS' + 'staging').test(t)) bad.push(path.relative(root, f));
  }); })(root);
  ok(bad.length === 0, 'no password literal in the shipped files' + (bad.length ? ' — ' + bad.join(', ') : ''));
})();
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
