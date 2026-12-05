// r363 — prod 2026-12-04: long tasks of 20,662 ms and 19,321 ms = a 17.5 MB DB compressed on the MAIN thread after the
// worker's 60 s timer ran out (jobs queued behind each other). Runs the REAL _dbPackAsync/_packPump from core.js.
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r363 never compress a big DB on the page ──');
const block = core.slice(core.indexOf('var _PACK_SYNC_MAX'), core.indexOf('// Debounced, coalesced local persist.'));
(async function(){
  let syncPacks = 0, posted = [], workerAlive = true;
  const env = new Function('ctx', `
    var _packSeq = 0, _packCbs = {};
    function _stampEnv(o){ }
    function _dbPack(o){ ctx.syncPacks++; return 'SYNC'; }
    function _getPackWorker(){ return ctx.alive ? { postMessage: function(m){ ctx.posted.push(m.id); } } : null; }
    ${block}
    return { pack: _dbPackAsync, reply: function(id, v){ var cb=_packCbs[id]; delete _packCbs[id]; cb(v); }, busy: function(){ return _packBusy; }, cbs: _packCbs };`);
  const ctx = { syncPacks: 0, posted: [], alive: true };
  const api = env(ctx);
  const big = { blob: 'x'.repeat(2 * 1024 * 1024) };
  const p1 = api.pack(big, 'cache');
  ok('first job goes to the worker', ctx.posted.length === 1 && api.busy());
  const p2 = api.pack(big, 'cache'), p3 = api.pack(big, 'cache');
  let r2; p2.then(v => r2 = v); await null; await null;
  ok('an older WAITING job of the same kind is skipped (null) when a newer one arrives', r2 === null);
  ok('only one worker job at a time', ctx.posted.length === 1);
  api.reply(ctx.posted[0], { compressed: 'C1' });
  ok('worker result is used (no main-thread pack)', (await p1) === '\u0001ZC1' && ctx.syncPacks === 0);
  ok('the newest waiting job starts next', ctx.posted.length === 2);
  api.reply(ctx.posted[1], { error: 'boom' });
  ok('a worker error on a BIG object is skipped, never packed on the page', (await p3) === null && ctx.syncPacks === 0);
  ok('pump is free afterwards', api.busy() === false);
  const small = { a: 1 };
  const ps = api.pack(small, 'restore'); api.reply(ctx.posted[2], { error: 'boom' });
  ok('a SMALL object may still fall back to the page pack', (await ps) === 'SYNC' && ctx.syncPacks === 1);
  ctx.alive = false;
  ok('no worker + big object → skipped, not packed on the page', (await api.pack(big, 'cache')) === null && ctx.syncPacks === 1);
  ok('no timeout fallback to the main thread left in the pack code', !/setTimeout\(function\(\)\{ if\(!settled/.test(core) && !/resolve\(_dbPack\(obj\)\)/.test(core));
  ok('a hung worker releases the queue after 3 min with a skip (no page pack)', /setTimeout\(function\(\)\{ delete _packCbs\[id\]; done\(null\); \}, 180000\)/.test(core));
  ok('worker death releases a waiting job', /_packWorker\.onerror[\s\S]{0,300}cb\(\{ error:'worker died' \}\)/.test(core));
  ok('every pack caller skips a null result', (core.match(/if \(packed == null\) return;/g) || []).length >= 3 && /if \(p2 == null\) return;/.test(core));
  ok('auth.js no longer packs the whole DB directly (uses the coalesced persist)', !/_dbPackAsync\(DB\)\.then/.test(auth) && (auth.match(/_scheduleLocalPersist\(\); \} catch\(e\) \{\}   \/\/ r363/g) || []).length === 2);
  const fss = auth.slice(auth.indexOf('async function flushStockSync'), auth.indexOf('// Write a stock item through'));
  ok('flushStockSync saves only when the queue changed (no endless push loop)', /if \(done\) \{ try \{ saveDB\(\); \} catch\(e\) \{\} \}/.test(fss) && !/\n  try \{ saveDB\(\); \} catch\(e\) \{\}\n/.test(fss));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
