// Foundation fix (2026-12-26): the server permission CHECKER. Runs tests/security/security_inventory.pgsql against a
// database and fails if it finds anything that does not go through the one permission check and is not in
// tests/security/allowlist.tsv (each allowed line carries a written reason).
// Needs STAGING_DB_URL (GitHub secret). Read-only: it only reads the catalog. Without the URL it says SKIPPED.
'use strict';
const fs = require('fs'), path = require('path');
const lib = require('./inventory_lib.js');

(async () => {
  const url = process.env.STAGING_DB_URL;
  if (!url) { console.log('── server permission checker: SKIPPED (STAGING_DB_URL not set) ──'); return; }
  const { Client } = require('pg');
  const db = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    const sql = fs.readFileSync(path.join(__dirname, 'security_inventory.pgsql'), 'utf8');
    const r = await db.query(sql);
    const res = lib.compare(r.rows, lib.readAllowlist());
    lib.print(res, console.log);
    if (res.unlisted.length) process.exitCode = 1;
    // r681: every key the app checks is checked by the server too (or listed with a reason in ui_only_keys.tsv)
    const keys = lib.appKeys();
    const st = (await db.query(lib.serverKeySql)).rows.map(x => x.t || '').join(' ');
    const kr = lib.compareKeys(keys, st, lib.readUiOnly());
    console.log('── app permission keys vs server (' + kr.total + ' keys the app checks) ──');
    kr.missing.forEach(k => console.log('  ✗ ' + k + ' — the app checks it but no server rule does (add one, or list it with a reason in ui_only_keys.tsv)'));
    if (kr.listedButOnServer.length) console.log('  (ui_only_keys.tsv lines no longer needed: ' + kr.listedButOnServer.join(' · ') + ')');
    if (kr.listedNotInApp.length) console.log('  (ui_only_keys.tsv lines for keys the app no longer checks: ' + kr.listedNotInApp.join(' · ') + ')');
    if (!kr.missing.length) console.log('  ✓ every key is checked by the server or listed with a reason');
    if (kr.missing.length) process.exitCode = 1;
  } finally { await db.end(); }
})().catch(e => { console.log('  ✗ server permission checker crashed — ' + (e && e.message)); process.exit(1); });
