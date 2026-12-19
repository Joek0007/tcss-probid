// r548 — Story 7 (tech with no signal) fixes: failed day records are retried every 30 s; the Offline pill clears when
// nothing of ours is waiting; a denied "Ask the office" replaces the "Sent to the office" note.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const F = R('js/field.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r548 Story 7 no-signal fixes ──');
(async () => {
  // run _pushWorkDayToCloud + _wdRetryFlush with a fake database: first fails (no signal), then works
  let signal = false, sent = [];
  const c = { window:{}, console:{ warn(){}, log(){} }, DB:{ workDays:[{ id:'wd1', techName:'T', date:'2026-12-18', totalPaidMins:5 }] },
    _sb:{}, _workDayToRow: wd => ({ id: wd.id, total_paid_mins: wd.totalPaidMins }),
    _wdUpsertSafe: async row => signal ? (sent.push(row.id), { error:null }) : { error:{ message:'TypeError: Failed to fetch' } } };
  vm.createContext(c);
  vm.runInContext(grab(F, '_pushWorkDayToCloud', 'async function ') + grab(F, '_wdRetrySet') + grab(F, '_wdRetryFlush', 'async function '), c);
  await vm.runInContext('_pushWorkDayToCloud(DB.workDays[0])', c);
  ok(Object.keys(c.window._wdRetry || {}).join() === 'wd1' && c.window._netDown === true, 'a day record that fails for lack of signal is kept for retry and the connection marked down');
  await vm.runInContext('_wdRetryFlush()', c);
  ok(sent.length === 0 && c.window._wdRetry.wd1 === 1, 'still no signal → kept');
  signal = true; await vm.runInContext('_wdRetryFlush()', c);
  ok(sent.join() === 'wd1' && !Object.keys(c.window._wdRetry).length, 'signal back → sent and forgotten');
  // a database refusal is not retried
  const c2 = Object.assign({}, c, { window:{}, _wdUpsertSafe: async () => ({ error:{ message:'new row violates row-level security policy' } }) });
  vm.createContext(c2); vm.runInContext(grab(F, '_pushWorkDayToCloud', 'async function ') + grab(F, '_wdRetrySet'), c2);
  await vm.runInContext('_pushWorkDayToCloud(DB.workDays[0])', c2);
  ok(!Object.keys(c2.window._wdRetry || {}).length, 'a refusal by the database is not retried');
  ok(/_wdRetryFlush\(\)/.test(F) && /window\._netDown === true && !Object\.keys/.test(F), 'the 30-second loop retries day records and clears a stale Offline when nothing is waiting');
  // denied follow-up
  const h = grab(F, '_geoReqAlertFollow');
  ok(/mine\.status==='denied'/.test(h) && /The office said no/.test(h), 'a denied request replaces the "Sent to the office" note with the reason');
  ok(/_geoReqAlertFollow\(\)/.test(F.slice(F.indexOf('r513: on a weak signal'))), 'checked every 30 seconds');
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
