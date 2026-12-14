// r359 — prod 2026-12-04: 20 contacts had deleted_at set but is_active=true; the pull filtered is_active only, so deleted
// contacts kept showing in Contacts and in the r358 CC lookup. The main pulls now also require deleted_at IS NULL.
const fs = require('fs');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r359 deleted customers / contacts / team never load ──');
ok('contacts pull skips deleted rows', auth.includes("_sb.from('contacts').select('*').eq('is_active', true).is('deleted_at', null)"));
ok('customers pull skips deleted rows', auth.includes("_sb.from('customers').select('*').eq('is_active', true).is('deleted_at', null)"));
ok('team pull skips deleted rows', /_sb\.from\('team'\)\.select\((?:'\*'|TEAM_COLS)\)\.eq\('is_active', true\)\.is\('deleted_at', null\)/.test(auth));   // r494: named columns
ok('no main pull of these three filters on is_active alone any more', !/_sb\.from\('(contacts|customers|team)'\)\.select\('\*'\)\.eq\('is_active', true\)\.order/.test(auth));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
