// r445 — Joe 12/08: a closed work order must look closed (pinned banner with status/close date/Re-open; read-only
// reads as text; a click on a locked field says why), and all of it is undone on re-open / another WO.
const fs = require('fs');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fnSrc(name){ const a = wo.indexOf('function ' + name + '('); let d = 0, i = wo.indexOf('{', a); for (; i < wo.length; i++){ if (wo[i] === '{') d++; else if (wo[i] === '}' && --d === 0) break; } return wo.slice(a, i + 1); }
console.log('── r445 closed work order looks closed ──');
const css = fnSrc('_woClosedCss'), apply = fnSrc('_applyWOLockUI'), clear = fnSrc('_woClearLockUI'), nudge = fnSrc('_woClosedNudge');
ok('banner is pinned (sticky) and dark', /#wo-lock-banner\{position:sticky;top:0;/.test(css) && /background:#263238/.test(css));
ok('banner says CLOSED, the status, the close date, and offers Re-open (or says who can)', /<b>CLOSED<\/b> — '\+escHtml\(wo\.status/.test(apply) && /closed ' \+ _d\.toLocaleDateString/.test(apply) && /reopenWorkOrder\(/.test(apply) && /Re-open needs permission/.test(apply));
ok('locked fields read as plain text (no border / fill / arrows) and empty ones show a dash', /border-color:transparent!important/.test(css) && /appearance:none/.test(css) && /el\.placeholder = '—';/.test(apply) && /modal\.classList\) modal\.classList\.add\('wo-closed'\)/.test(apply));
ok('a click on a locked field explains, at most every 3 s', /classList\.contains\('wo-closed'\)/.test(nudge) && /now - window\._woClosedNudgeAt < 3000/.test(nudge) && /This work order is closed/.test(nudge));
ok('re-open / another WO undoes it all (class + placeholders)', /modal\.classList\) modal\.classList\.remove\('wo-closed'\)/.test(clear) && /el\.placeholder = el\.dataset\.woPh/.test(clear));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
