'use strict';
const fs = require('fs'), path = require('path');
function readAllowlist(file) {
  const txt = fs.readFileSync(file || path.join(__dirname, 'allowlist.tsv'), 'utf8');
  const out = [];
  txt.split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const p = line.split('\t');
    out.push({ flag: p[0], obj: p[1], reason: p[2], line: i + 1 });
  });
  return out;
}
function compare(rows, allow) {
  const key = (f, o) => f + '\t' + o;
  const allowed = new Map(allow.map(a => [key(a.flag, a.obj), a]));
  const found = new Set(rows.map(r => key(r.flag, r.obj)));
  return {
    total: rows.length,
    unlisted: rows.filter(r => !allowed.has(key(r.flag, r.obj))),
    accepted: rows.filter(r => allowed.has(key(r.flag, r.obj))).length,
    stale: allow.filter(a => !found.has(key(a.flag, a.obj)))
  };
}
function print(res, log) {
  log('── server permission checker (every table rule, server function, storage rule) ──');
  log('  findings: ' + res.total + ' · accepted with a written reason: ' + res.accepted + ' · NOT accepted: ' + res.unlisted.length);
  res.unlisted.forEach(r => log('  ✗ ' + r.flag + '  ' + r.obj + (r.detail ? '  — ' + String(r.detail).replace(/\s+/g, ' ').slice(0, 160) : '')));
  if (res.stale.length) log('  (allowlist lines no longer needed: ' + res.stale.map(s => s.flag + ' ' + s.obj).join(' · ') + ')');
  if (!res.unlisted.length) log('  ✓ zero unaccepted findings');
}

// r681: every permission key the app checks must also be checked by the server (or be listed, with a reason, in
// ui_only_keys.tsv). appKeys reads js/*.js; serverKeySql returns the server's function bodies + table/storage rules.
function appKeys(root) {
  const dir = path.join(root || path.join(__dirname, '..', '..'), 'js');
  const keys = new Set();
  fs.readdirSync(dir).filter(f => f.endsWith('.js')).forEach(f => {
    const txt = fs.readFileSync(path.join(dir, f), 'utf8');
    const re = /hasPermission\(\s*['"]([a-zA-Z0-9_.]+)['"]/g; let m;
    while ((m = re.exec(txt))) keys.add(m[1]);
  });
  return [...keys].sort();
}
function readUiOnly(file) {
  const txt = fs.readFileSync(file || path.join(__dirname, 'ui_only_keys.tsv'), 'utf8');
  const out = [];
  txt.split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const p = line.split('\t');
    out.push({ key: p[0], reason: p[1], line: i + 1 });
  });
  return out;
}
const serverKeySql = "select string_agg(p.prosrc, ' ') as t from pg_proc p where p.pronamespace = 'public'::regnamespace " +
  "union all select string_agg(coalesce(qual,'') || ' ' || coalesce(with_check,''), ' ') from pg_policies where schemaname in ('public','storage')";
function compareKeys(keys, serverText, uiOnly) {
  const listed = new Set(uiOnly.map(u => u.key));
  const onServer = k => serverText.indexOf("'" + k + "'") >= 0;
  return {
    total: keys.length,
    missing: keys.filter(k => !onServer(k) && !listed.has(k)),          // checked only in the app, no reason written
    listedButOnServer: uiOnly.filter(u => onServer(u.key)).map(u => u.key), // list line no longer needed
    listedNotInApp: uiOnly.filter(u => keys.indexOf(u.key) < 0).map(u => u.key)
  };
}
module.exports = { appKeys, readUiOnly, serverKeySql, compareKeys, readAllowlist, compare, print };
