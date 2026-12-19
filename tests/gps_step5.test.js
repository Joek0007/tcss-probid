// GPS step 5 — cleanup: one distance setting everywhere, one save behaviour, dead auto clock-in removed, leftover columns dropped.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const F = R('js/field.js'), W = R('js/worktracking.js'), C = R('js/core.js'), H = R('index.html');
const SQLP = path.join(__dirname, '..', 'migrations/gps5-drop-leftover-location-columns.sql');
const SQL = fs.existsSync(SQLP) ? fs.readFileSync(SQLP, 'utf8') : null;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── GPS step 5 cleanup ──');

// 1) dead code gone, nothing left calling it
ok(!/function triggerGeofenceArrival\(/.test(W) && !/function cancelAutoClockIn\(/.test(W), 'the never-called 30-second auto clock-in is removed');
const all = fs.readdirSync(path.join(__dirname, '..', 'js')).map(f => R('js/' + f)).join('\n') + H;
ok(!/triggerGeofenceArrival\s*\(|cancelAutoClockIn\s*\(|_autoClockInTimer/.test(all.replace(/\/\/[^\n]*/g, '')), 'no code or button still refers to it');

// 2) one distance setting: no fixed 800 ft for "back at base"; geoCfg falls back to the one default
ok(!/LOC_BASE_RADIUS_FT/.test(F) && /function _locBaseRadiusFt\(\)\{ return Math\.round\(geoCfg\(\)\.radiusFt \* LOC_BASE_FACTOR\); \}/.test(F), '"back at base" follows the company distance (no fixed 800 ft)');
ok(/if \(dist <= _locBaseRadiusFt\(\)\)/.test(grab(F, '_checkBaseReturn')), 'the base check uses it');
ok(/r = GEO_RADIUS_FT;/.test(grab(F, 'geoCfg')) && !/r = 500;/.test(grab(F, 'geoCfg')), 'geoCfg falls back to the one default (no second 500)');
{ // run it: company distance 500 → base 800 (same as before); 300 → 480
  const c = { DB:{ settings:{} }, Math, parseInt };
  vm.createContext(c);
  vm.runInContext('var GEO_RADIUS_FT = 500; var LOC_BASE_FACTOR = 1.6;' + grab(F, 'geoCfg') + grab(F, '_locBaseRadiusFt'), c);
  const a = vm.runInContext('_locBaseRadiusFt()', c); c.DB.settings.geoRadiusFt = 300; const b = vm.runInContext('_locBaseRadiusFt()', c);
  c.DB.settings.geoRadiusFt = 'junk'; const d = vm.runInContext('geoCfg().radiusFt', c);
  ok(a === 800 && b === 480 && d === 500, 'base radius = 1.6 × the company distance (500 → 800 as before, 300 → 480); bad value → the one default');
}

// 3) the settings drawer and Settings → Field Operations save the same keys and do the same follow-up
const sd = grab(C, '_saveDrawerField'), sf = grab(R('js/permissions.js'), 'saveFieldSettings');
ok(/geoMode:/.test(sd) && /geoMode:/.test(sf) && /autoDetectArrivals:/.test(sd), 'drawer and Field Operations write the same keys');
ok(/startClockInReminder\(\)/.test(sd) && /startMorningDetection\(\)/.test(sd) && /startClockInReminder\(\)/.test(sf), 'drawer save restarts the reminder + morning check like Field Operations');
ok(!/sd-fi-geofence/.test(C), 'the old drawer "Enforce geofence" switch is gone (one Location check setting)');

// 4) leftover database columns (the .sql ships outside the app zip — checked only where present)
if (SQL) {
  ok(/^-- RUN ON: BOTH — DESTRUCTIVE: needs Joe's OK; run AFTER gps1\/gps3\/gps4/.test(SQL), 'SQL header: both databases, destructive, needs Joe, after gps1/3/4');
  const pre = SQL.indexOf('do $$'), drop = SQL.indexOf('drop column');
  ok(pre > 0 && pre < drop && /raise exception 'gps5 stopped: functions/.test(SQL) && /raise exception 'gps5 stopped: views/.test(SQL) && /raise exception 'gps5 stopped: policies/.test(SQL), 'a pre-check runs first and stops on any function, view or policy using the columns');
  ok(/gps5 stopped: % jobs rows hold real location data/.test(SQL), 'stops if any jobs row has real data in them');
  ok(!/drop table/i.test(SQL) && /alter table public\.jobs/.test(SQL), 'drops columns only — the jobs table stays');
  ok((SQL.match(/drop column if exists/g) || []).length === 10, 'exactly the 10 leftover columns');
} else console.log('  · SQL file not shipped here — database checks skipped');
console.log(`  ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
