// r364 — prod 2026-12-04: DB.jobs held 10,549 junk rows (6.9 MB of a 17.5 MB cache) from the pre-10/27 duplicate-jobs bug;
// the jobs table is empty and its pull/push are retired. Runs the REAL _retireJunkJobs from core.js.
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r364 retired junk jobs leave the local cache ──');
const src = core.slice(core.indexOf("var JOBS_JUNK_UNTIL"), core.indexOf("function loadDB() {"));
const ctx = { idb: {}, persisted: 0 };
const run = new Function('ctx', `
  var DB, window = {}, console = { warn: function(){} };
  function idbSet(k, v){ ctx.idb[k] = v; return Promise.resolve(); }
  function _probidEnvName(){ return 'prod'; }
  function _scheduleLocalPersist(){ ctx.persisted++; }
  function setTimeout(f){ f(); }
  ${src}
  return { set: function(d){ DB = d; }, get: function(){ return DB; }, retire: _retireJunkJobs, info: function(){ return window._probidJobsRetired; } };`)(ctx);
const junk = []; for (let i = 0; i < 500; i++) junk.push({ id: 'j' + i, name: 'WO desc ' + i, createdAt: '2026-0' + (5 + (i % 5)) + '-1' + (i % 9) + 'T10:00:00Z' });
const newer = { id: 'new1', name: 'Real job made after the fix', createdAt: '2026-11-15T12:00:00Z' };
const undated = { id: 'nodate', name: 'no date' };
run.set({ jobs: junk.concat([newer, undated]), quotes: [{ id: 'q1' }], customers: [{ id: 'c1' }] });
const moved = run.retire();
const D = run.get(), key = Object.keys(ctx.idb)[0];
ok('all 500 junk-era jobs moved', moved === 500);
ok('a job created after 10/27 is kept', D.jobs.some(j => j.id === 'new1'));
ok('a job with no date is kept (never thrown away on a guess)', D.jobs.some(j => j.id === 'nodate'));
ok('moved rows saved to IndexedDB under retired_jobs_prod_*', /^retired_jobs_prod_\d+$/.test(key) && JSON.parse(ctx.idb[key]).length === 500);
ok('other collections untouched', D.quotes.length === 1 && D.customers.length === 1);
ok('the slimmer cache is persisted', ctx.persisted === 1);
ok('second load moves nothing (runs once per device)', run.retire() === 0 && Object.keys(ctx.idb).length === 1);
run.set({ jobs: [] }); ok('empty jobs list → no-op', run.retire() === 0);
ok('loadDB calls it after the cache is parsed', /if \(!DB\.deletedIds\.jobs\)\s+DB\.deletedIds\.jobs\s+= \[\];\n\s+_retireJunkJobs\(\);/.test(core));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
