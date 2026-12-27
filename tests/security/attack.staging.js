// r679 ATTACK TESTS runner. Runs tests/security/attack_tests.pgsql on STAGING (never prod): a real test login, switched
// through all 8 roles inside one rolled-back block, tries each action through the real server rules. Fails the build if
// the server allows anything the Roles & Permissions matrix forbids (or refuses something it allows).
// Needs STAGING_DB_URL (GitHub secret); without it: SKIPPED.
'use strict';
const fs = require('fs'), path = require('path');
(async () => {
  const url = process.env.STAGING_DB_URL;
  if (!url) { console.log('── attack tests: SKIPPED (STAGING_DB_URL not set) ──'); return; }
  if (/jzvoksidbelxibzbizvi/.test(url)) { console.log('✗ refusing to run attack tests against PROD'); process.exit(1); }
  const { Client } = require('pg');
  const db = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await db.connect();
  let res = null;
  try {
    await db.query(fs.readFileSync(path.join(__dirname, 'attack_tests.pgsql'), 'utf8'));
    console.log('  ✗ attack tests did not report a result'); process.exitCode = 1; return;
  } catch (e) {
    const m = /ATTACK_RESULT (\{[\s\S]*\})/.exec(String(e && e.message));
    if (!m) { console.log('  ✗ attack tests crashed — ' + (e && e.message)); process.exitCode = 1; return; }
    res = JSON.parse(m[1]);
  } finally { await db.end(); }
  console.log('── attack tests (8 roles × every guarded action, real server rules) ──');
  console.log('  ' + res.pass + ' passed · ' + res.fail + ' failed');
  (res.failures || []).forEach(f => console.log(f.note ? '  · ' + f.role + ': ' + f.try + ' — ' + f.note
    : '  ✗ ' + f.role + ': ' + f.try + ' (' + f.key + ') — matrix says ' + f.expected + ', server ' + f.server + (f.err ? ' [' + f.err + ']' : '')));
  if (res.fail) process.exitCode = 1;
})().catch(e => { console.log('  ✗ attack tests crashed — ' + (e && e.message)); process.exit(1); });
