// r408 (found in the r406/r407 live checks): a save made while a background sync is running never reached the cloud until the
// next save or reload — saveDB() skipped the push during the pull, and the end-of-pull repair relied on timestamps that other
// pushes overwrite (and the pull cancels push timers set in its last moments). Runs the REAL saveDB (core.js) and the REAL
// syncAllFromCloud wrapper (auth.js) with a stand-in pull and stand-in timers.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const core = R('js/core.js'), auth = R('js/auth.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r408 a save during a sync still reaches the cloud ──');

const saveSrc = core.match(/function saveDB\(\) \{[\s\S]*?\n\}/);
const syncSrc = auth.match(/var _syncInFlight = null, _syncAgain = false, _lastSyncDoneAt = 0;\nfunction syncAllFromCloud\(silent, scope\) \{[\s\S]*?\n\}/);
ok('real saveDB and syncAllFromCloud found', !!saveSrc && !!syncSrc);

(async function(){
  // shared global object = window
  const W = { };
  const timers = [];
  const env = {
    window: W, navigator: { onLine: true }, localStorage: { setItem(){} }, _envKey: k => k,
    _scheduleLocalPersist: () => {}, _sb: {}, setTimeout: (fn, ms) => { timers.push({ fn, ms, name: fn.name || 'anon' }); return timers.length; }, clearTimeout: id => { if (id && timers[id-1]) timers[id-1].cancelled = true; },
    pushAllToCloud: function pushAllToCloud(){}, _pushBlobsToCloud: function(){}
  };
  let pullHook = null;
  const code = 'var _currentUser = { role: "owner" };\n' + saveSrc[0] + '\n' + syncSrc[0] +
    '\nasync function _syncAllFromCloudImpl(){ window._syncInProgress = true; if (pullHook) await pullHook("mid"); window._syncInProgress = false; if (pullHook) await pullHook("tail"); clearTimeout(window._syncTimer); }' +
    '\nwindow.saveDB = saveDB; Object.defineProperty(window, "_syncInFlight", { get(){ return _syncInFlight; } });' +
    '\nreturn { saveDB, syncAllFromCloud, setHook: h => { pullHook = h; } };';
  const M = new Function(...Object.keys(env), code)(...Object.values(env));
  const livePush = () => timers.filter(t => !t.cancelled && t.fn === env.pushAllToCloud);

  // 1) save in the MIDDLE of the pull
  timers.length = 0; W._syncTimer = undefined;
  M.setHook(async (when) => { if (when === 'mid') M.saveDB(); });
  await M.syncAllFromCloud(true);
  ok('a save in the middle of a sync: no push while the pull runs, then ONE push scheduled when it ends', livePush().length === 1 && W.__pushAfterSync === false);

  // 2) save in the TAIL of the pull (flag already off) — its timer is cancelled by the pull, the finally re-schedules
  timers.length = 0;
  M.setHook(async (when) => { if (when === 'tail') M.saveDB(); });
  await M.syncAllFromCloud(true);
  ok('a save in the last moments of a sync is not lost to the pull\'s clearTimeout', livePush().length === 1);

  // 3) no save during the sync → no extra push
  timers.length = 0;
  M.setHook(null);
  await M.syncAllFromCloud(true);
  ok('no save during the sync → no extra push', livePush().length === 0);

  // 4) a normal save with no sync running still schedules its push straight away
  timers.length = 0;
  M.saveDB();
  ok('a save with no sync running schedules its push at once (unchanged)', livePush().length === 1 && W.__pushAfterSync !== true);

  ok('static: saveDB remembers the skipped push; finally pushes with the same role guard as saveDB', /if \(window\._syncInProgress \|\| window\._syncInFlight\) window\.__pushAfterSync = true;/.test(core) && /if \(window\.__pushAfterSync\) \{\s*window\.__pushAfterSync = false;\s*if \(typeof _currentUser !== 'undefined' && _currentUser && _currentUser\.role !== 'field'/.test(auth));
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
