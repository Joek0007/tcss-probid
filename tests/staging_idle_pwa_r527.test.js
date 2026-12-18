// r527 — no idle sign-out on staging (prod unchanged); install banner "Not now" remembered 30 days.
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const A = R('js/auth.js'), P = R('js/permissions.js');
const st = A.match(/function startSessionTimeout\(\) \{[\s\S]*?\n\}/)[0];
ok(/if \(typeof PROBID_ENV !== 'undefined' && PROBID_ENV === 'staging'\) return;/.test(st), 'staging: idle timer never starts');
ok(/SESSION_WARN/.test(st) && /signOut\(\)/.test(st), 'prod: idle sign-out still there');
ok(/_pwaInstallPrompt && !_pwaDismissedRecently\(\)/.test(P), 'install banner: skipped while snoozed');
ok(/onclick="dismissPWABanner\(true\)"/.test(P) && /localStorage\.setItem\('probid_pwaDismissedAt'/.test(P), 'install banner: Not now remembered');
ok(/var PWA_SNOOZE_DAYS = 30;/.test(P), 'install banner: 30-day snooze');
console.log((fail ? '✗' : '✓') + ' staging_idle_pwa_r527: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
