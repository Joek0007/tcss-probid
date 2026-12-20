// r547 — Story 8 (GPS) fixes: dashboard counts location flags, labels by point, office-approved punches need no review,
// "same button again" wording, old distance message cleared on moving on, company day for "located on", sealed-day stop,
// clock-request bell subject.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const F = R('js/field.js'), A = R('js/attention.js'), S = R('js/sites.js'), N = R('js/notifrules.js'), H = R('index.html'), SW = R('sw.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r547 GPS Story 8 fixes ──');

// 1) dashboard asks for the location flags itself
const clk = A.slice(A.indexOf("key:'clockexc'"), A.indexOf("key:'notin'"));
ok(/geoFetchFlags\(\)/.test(clk), 'the dashboard list downloads the location flags (was only Timesheets/Payroll)');
ok(/location flags? to check/.test(clk), 'the dashboard line reads "location flag(s) to check"');

// 2) labels by what the punch was measured against
{ const c = {}; vm.createContext(c);
  vm.runInContext("var GEO_FLAG_LABEL = { outside:'Away from the job site', weak:'Weak location reading', no_location:'No location' };" + grab(F, 'geoFlagLabel'), c);
  const L = e => vm.runInContext('geoFlagLabel(' + JSON.stringify(e) + ')', c);
  ok(L({geo_result:'outside', geo_point:'office'}) === 'Away from the office', 'Start Day / office punch → "Away from the office"');
  ok(L({geo_result:'outside', geo_point:'hotel'}) === 'Away from the hotel point', 'hotel punch → "Away from the hotel point"');
  ok(L({geo_result:'outside', geo_point:'wo'}) === 'Away from the job site', 'job punch → "Away from the job site"');
  ok(L({geo_result:'in_range', geo_new_base:true}) === 'New hotel point', 'new hotel point still first');
}

// 3) an office-approved punch is not open
{ const c = { window:{ _geoFlags:[
    { id:'a', user_name:'T', geo_result:'outside', timestamp:'2026-12-18T15:00:00Z', note:'Approved outside geofence by Test Office' },
    { id:'b', user_name:'T', geo_result:'outside', timestamp:'2026-12-18T15:00:00Z', note:'Outside geofence' } ] },
    DB:{ geoReviews:[], workDays:[] } };
  vm.createContext(c);
  vm.runInContext("var GEO_FLAG_LABEL = { outside:'x', weak:'y', no_location:'z' }; function _crNameL(n){return String(n||'').toLowerCase();} function geoEventDate(e){return String(e.timestamp).slice(0,10);}" +
    grab(F, '_geoReviewed') + grab(F, '_geoDayClosed') + grab(F, 'geoOpenFlags'), c);
  const open = vm.runInContext('geoOpenFlags(null).map(function(e){return e.id;}).join(",")', c);
  ok(open === 'b', 'a punch the office approved through "Ask the office" needs no Reviewed (the plain flag still does)');
}

// 4) wording + clearing
ok(/tap the <b>same button again<\/b>/.test(F) && !/tap <b>Record it<\/b> under/.test(F), 'after Ask the office: "tap the same button again" (the Record it card is not on screen while clocked in)');
ok(/when they tap the same button again/.test(F), 'the office approve dialog says the same');
ok(/clearGeoAlert\(\)/.test(grab(F, '_beginTravel', 'async function ')), 'heading off clears the old distance message');

// 5) company day for "located on"
ok(/coDayOf\(v\.geoAt\)/.test(S), '"Located from the address · <date>" uses the company day');

// 6) sealed day stops before a day starts
const st = grab(F, '_clockSealedTodayStop', 'async function ');
ok(/_dayLockState\(/.test(st) && /st\.sealed/.test(st) && /payroll\.unlock/.test(st), 'sealed-day check uses the same lock state and lets "Unlock Processed Payroll" through');
ok(/_clockSealedTodayStop\(\)\) return;/.test(grab(F, 'doStartDay', 'async function ')), 'Start Day checks it');
ok(/_clockSealedTodayStop\(\)\) return;/.test(grab(F, 'doSiteClockIn', 'async function ')), 'site-only Clock in checks it');

// 7) bell subject
ok(/🕘 \{number\} — clock request to approve/.test(N) && !/forgot to clock — approve\?/.test(N), 'clock-request bell subject fits both kinds');

// 8) build bumped
ok(/var SHELL_VERSION = 'r[5-9]\d\d'/.test(SW) && /APP_BUILD = 'v9 · r[5-9]\d\d'/.test(H), 'build number set');
['attention','sites','field','notifrules'].forEach(f => ok(new RegExp('js/' + f + '\\.js\\?v=r[5-9]\\d\\d"').test(H), f + '.js cache token bumped'));

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
