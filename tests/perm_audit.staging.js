// r415 — the automatic permission check, run against STAGING.
// Builds the answer key from PERM_DEFS (tests/perm_audit_map.js) + staging's saved Settings → Permissions, sends it to the
// staging-only database function perm_audit() (migrations/r415-perm-audit-STAGING.sql), which tries view / create / edit /
// delete on every module table AS each kind of user through the real row-level security and rolls everything back.
// Prints a per-module pass/fail report; exits 1 if anything doesn't match.
//
// Needs STAGING_DB_URL (the staging database connection string, a GitHub secret). Without it the check is skipped with a
// notice — it must never run against prod (perm_audit does not exist there).
'use strict';
const m = require('./perm_audit_map.js');

const TEST_UID  = process.env.PERMAUDIT_TEST_UID  || '12158df3-a88f-422d-a649-8322154f7c8d';   // staging Test Tech (role changed only inside rolled-back steps)
const OWNER_UID = process.env.PERMAUDIT_OWNER_UID || '55edd319-8bd1-463d-baf7-d5d771c7c684';   // staging Test Owner

(async () => {
  const url = process.env.STAGING_DB_URL;
  if (!url) { console.log('── permission check: SKIPPED (STAGING_DB_URL not set) ──'); return; }
  if (/jzvoksidbelxibzbizvi/.test(url)) { console.log('✗ refusing to run against PROD'); process.exit(1); }
  const { Client } = require('pg');
  const db = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    const s = await db.query("select coalesce(settings_json->'rolePermissions','{}'::jsonb) rp from company_settings limit 1");
    const saved = (s.rows[0] && s.rows[0].rp) || {};
    const cases = m.buildCases(saved);
    const r = await db.query('select public.perm_audit($1::jsonb, $2::uuid, $3::uuid) res', [JSON.stringify(cases), TEST_UID, OWNER_UID]);
    const results = r.rows[0].res;
    const sum = m.summarise(results);
    let fail = 0, total = 0;
    console.log('── permission check (database vs PERM_DEFS) ──');
    Object.keys(sum).sort().forEach(mod => {
      const b = sum[mod]; total += b.pass + b.fail + b.setup; fail += b.fail + b.setup;
      console.log((b.fail + b.setup ? '  ✗ ' : '  ✓ ') + mod + ': ' + b.pass + ' pass, ' + b.fail + ' fail' + (b.setup ? ', ' + b.setup + ' could not run' : ''));
      b.items.slice(0, 40).forEach(it => console.log('      ' + it.t + ' ' + it.a + ' as ' + it.role + (it.ov ? ' ' + JSON.stringify(it.ov) : '') +
        ': expected ' + (it.expect ? 'ALLOWED' : 'REFUSED') + ', database ' + (it.actual === null ? 'ERROR ' + it.err : (it.actual ? 'ALLOWED' : 'REFUSED'))));
    });
    console.log(total - fail + ' of ' + total + ' checks match');
    if (fail) process.exitCode = 1;
  } finally { await db.end(); }
})().catch(e => { console.log('  ✗ permission check crashed — ' + (e && e.message)); process.exit(1); });
