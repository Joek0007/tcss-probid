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
module.exports = { readAllowlist, compare, print };
