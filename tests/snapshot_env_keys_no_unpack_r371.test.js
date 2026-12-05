// r371 — prod 2026-12-04: two main-thread blocks right after start-up (1,374 + 1,176 ms) = _dbUnpack of the whole daily
// snapshot just to read its date; and the snapshot keys were shared by prod + staging (one origin, one IndexedDB).
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r371 snapshots: per environment, no decompress to read a date ──');
const helpers = core.slice(core.indexOf('function _bkKey(base)'), core.indexOf('\n', core.indexOf('function _bkSetAt(base, iso)')) + 1);
const daily = core.slice(core.indexOf('function _saveDailySnapshot()'), core.indexOf('// Emergency: restore from the most recent local snapshot'));
const info = core.slice(core.indexOf('function updateBackupInfo()'), core.indexOf('// Lazy-load JSZip'));
(async function(){
  for (const env of ['', '_staging']) {
    const store = {}, idb = {}; let unpacked = 0, packed = 0;
    const run = new Function('localStorage','idbGet','idbSet','_dbPackAsync','_dbUnpack','_envKey','DB','console', `var BACKUP_DAILY_KEY='tcss_backup_daily'; ${helpers}; ${daily}; return { daily:_saveDailySnapshot, at:function(){ return _bkGetAt(BACKUP_DAILY_KEY); }, key:function(){ return _bkKey(BACKUP_DAILY_KEY); } };`)(
      { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } },
      k => Promise.resolve(idb[k] || null), (k, v) => { idb[k] = v; return Promise.resolve(); },
      () => { packed++; return Promise.resolve('PACKED'); }, () => { unpacked++; return {}; },
      b => b + env, {}, { warn(){} });
    run.daily(); await new Promise(r => setTimeout(r, 10));
    const label = env ? 'staging' : 'prod';
    ok(label + ': first run takes a snapshot under this environment\'s key', packed === 1 && idb['tcss_backup_daily' + env] === 'PACKED' && run.key() === 'tcss_backup_daily' + env);
    ok(label + ': records the snapshot time beside it', !!run.at());
    run.daily(); await new Promise(r => setTimeout(r, 10));
    ok(label + ': a recent snapshot is detected from the time alone — nothing decompressed, nothing re-packed', unpacked === 0 && packed === 1);
  }
  ok('Settings backup line reads the stored time, never _dbUnpack', !/_dbUnpack/.test(info) && /_bkGetAt\(BACKUP_DAILY_KEY\)/.test(info));
  ok('daily snapshot never calls _dbUnpack', !/_dbUnpack/.test(daily.slice(0, daily.indexOf('function _saveDailySnapshot') + 900)));
  ok('restore reads only this environment\'s snapshots', /Promise\.all\(\[idbGet\(_bkKey\(BACKUP_LASTGOOD_KEY\)\), idbGet\(_bkKey\(BACKUP_DAILY_KEY\)\)\]\)/.test(core));
  ok('no raw shared-key IndexedDB access left', !/idb(Get|Set)\(BACKUP_(LASTGOOD|DAILY)_KEY/.test(core));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
