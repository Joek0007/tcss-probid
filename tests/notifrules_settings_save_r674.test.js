// r674 — Notification Rules page settings (master kill switch, overnight text hold, alert email budget) never saved:
// sVal/sSet checked window.DB, but the app's DB is a lexical global (window.DB is undefined). Runs the real helpers.
const fs = require('fs'), path = require('path'), vm = require('vm');
const S = fs.readFileSync(path.join(__dirname, '..', 'js/notifrules.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(name){ const i = S.indexOf('function ' + name + '('); const a = S.lastIndexOf('\n', i) + 1; let d = 0, j = S.indexOf('{', i);
  for (; j < S.length; j++){ if (S[j] === '{') d++; else if (S[j] === '}'){ d--; if (!d) break; } } return S.slice(a, j + 1); }
const ctx = { window: {}, pushed: 0, saved: 0 };
vm.createContext(ctx);
// lexical global exactly like the app (const at top level is NOT a window property)
vm.runInContext("const DB = { settings: { notifMasterOn: false, notifHoldAfter: '10:00 PM' } }; function saveDB(){ saved++; } function _pushSettingsToSupabase(){ pushed++; }" + grab('_db') + grab('sVal') + grab('sSet'), ctx);
ok(vm.runInContext('typeof window.DB', ctx) === 'undefined', 'test setup matches the app: window.DB is undefined');
ok(vm.runInContext("sVal('notifMasterOn', true)", ctx) === false, 'page reads the real master switch (OFF shows as OFF — was always ON)');
ok(vm.runInContext("sVal('notifHoldAfter','9:00 PM')", ctx) === '10:00 PM', 'page reads the saved overnight hold time');
vm.runInContext("sSet('notifMasterOn', true); sSet('notifEmailDailyCap', 60)", ctx);
ok(vm.runInContext('DB.settings.notifMasterOn === true && DB.settings.notifEmailDailyCap === 60', ctx), 'kill switch and budget write into the app\'s settings');
ok(ctx.pushed === 2 && ctx.saved === 2, 'each change is saved on the device and pushed to the server');
ok(!/window\.DB && DB\.settings/.test(S) && !/if\(!window\.DB\) return/.test(S), 'no window.DB guard left in the settings helpers');
console.log('\n' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
