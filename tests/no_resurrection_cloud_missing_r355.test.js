// r355 — prod 2026-12-04: a reloaded browser re-created 159 deleted invoices and overwrote 18 merged ones; the same
// "no baseline after reload = unsaved edit" rule kept + re-sent deleted payroll work days, time-off requests (un-delete),
// serials and count sessions. Runs the REAL _keepCloudMissing from js/auth.js.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(name){ const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r355 a record the cloud no longer has is not re-sent ──');
global._officeSnap = { invoices:{}, app_work_days:{}, time_off_requests:{} };
global._officeHashFor = (t, r) => JSON.stringify(Object.keys(r).filter(k => k[0] !== '_').sort().map(k => [k, r[k]]));
eval('global._keepCloudMissing = ' + grab('_keepCloudMissing').replace(/^function \w+/, 'function'));

ok('a brand-new local invoice (never confirmed) is kept → it gets sent', _keepCloudMissing('invoices', { id:'inv-new', total: 5 }));
ok('a confirmed invoice with no baseline this session (after reload) is DROPPED — the 6:13 PM case', !_keepCloudMissing('invoices', { id:'inv-hist-71258', _synced:true, total:1441.83 }));
const edited = { id:'inv-1', _synced:true, status:'paid' }; _officeSnap.invoices['inv-1'] = _officeHashFor('invoices', { id:'inv-1', _synced:true, status:'unpaid' });
ok('a confirmed invoice edited this session (differs from its baseline) is kept → the edit is not lost', _keepCloudMissing('invoices', edited));
const same = { id:'inv-2', _synced:true, status:'paid' }; _officeSnap.invoices['inv-2'] = _officeHashFor('invoices', same);
ok('a confirmed, untouched invoice outside the window is dropped (fetched on demand)', !_keepCloudMissing('invoices', same));
ok('a payroll day deleted in the cloud is not re-created after a reload', !_keepCloudMissing('app_work_days', { id:'wd-s-1', _synced:true, totalPaidMins:480 }));
ok('a tech\'s unsent payroll day (never confirmed) is still kept and sent', _keepCloudMissing('app_work_days', { id:'wd-s-2', totalPaidMins:480 }));
ok('a time-off request deleted elsewhere is not kept (no stale un-delete)', !_keepCloudMissing('time_off_requests', { id:'tor-1', _synced:true, deleted:false }));
ok('a table with no snapshot (serials) still drops confirmed rows and keeps new ones', !_keepCloudMissing('item_serials', { id:'s1', _synced:true }) && _keepCloudMissing('item_serials', { id:'s2' }));

ok('invoice pull uses the rule (old "|| _officeDirty" re-push gone)', /delInvoices\.indexOf\(i\.id\) === -1\s*\n\s*&& _keepCloudMissing\('invoices', i\)/.test(src) && !/i\._synced !== true \|\| _officeDirty\('invoices', i\)/.test(src));
ok('work days: pulled rows marked confirmed + local-only filtered by the rule', /_synced: true   \/\/ r355: confirmed by the cloud/.test(src) && /!cloudWdIds\.has\(String\(w\.id\)\) && _keepCloudMissing\('app_work_days', w\)/.test(src));
ok('time off: confirmed + filtered', /cloudTor\.forEach\(function\(t\)\{ if \(t\) t\._synced = true; \}\)/.test(src) && /_keepCloudMissing\('time_off_requests', t\)/.test(src));
ok('serials + count sessions: confirmed + filtered', /cloudSer\.forEach/.test(src) && /_keepCloudMissing\('item_serials', s\)/.test(src) && /cloudCs\.forEach/.test(src) && /_keepCloudMissing\('count_sessions', c\)/.test(src));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
