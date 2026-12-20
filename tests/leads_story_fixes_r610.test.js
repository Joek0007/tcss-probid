// r610 — fixes from the estimator ↔ manager story run (Joe 12/20): window shows the saved assignee + timeline after Save,
// closed leads show no next step, the Leads page refreshes quietly, quote checks + stage card redraw after real changes.
const fs = require('fs');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const L = R('js/leads.js'), Q = R('js/quotes.js'), A = R('js/auth.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r610 story fixes ──');
ok('after Save: assignee chip + timeline redraw', /id="ld-asg-chip"/.test(L) && /if \(document\.getElementById\('ld-acts'\)\) \{ try \{ await ldLoadActivities\(l\.id\);/.test(L));
ok('a closed lead shows no next step on its card', /due = l\.status === 'open' \? l\.next_action_date : null/.test(L));
const qr = L.slice(L.indexOf('async function _ldQuietRefresh'), L.indexOf('async function renderLeadsPage'));
ok('quiet refresh skips an open lead window, a drag and Reports', /getElementById\('modal-ld'\)/.test(qr) && /_ld\.dragId/.test(qr) && /_ld\.view === 'reports'/.test(qr));
ok('quiet refresh keeps company, pipeline and person filter', /_ld\.co = keep\.co; _ld\.pipe = keep\.pipe; _ld\.person = keep\.person;/.test(qr));
ok('refresh on coming back to the tab + every 2 minutes', /visibilitychange[^\n]*_ldQuietRefresh/.test(L) && /setInterval\(_ldQuietRefresh, 120000\)/.test(L));
ok('quote status redraw scheduled only on real changes, guarded against its own loop', /if \(!window\._qqStatusBusy\) \{ clearTimeout\(window\._qqStatusT\); window\._qqStatusT = setTimeout\(_qqRefreshStatusUI, 300\); \}/.test(Q) && /window\._qqStatusBusy = true;[\s\S]*finally \{ window\._qqStatusBusy = false; \}/.test(Q));
const blk = Q.slice(Q.indexOf("if (!(typeof window !== 'undefined' && window._qqReadDepth > 0))"), Q.indexOf("if (!(typeof window !== 'undefined' && window._qqReadDepth > 0))") + 900);
ok('…inside the not-a-read block (r541)', /_qqRefreshStatusUI, 300/.test(blk));
ok('quote filled from a lead redraws its checks', /if \(typeof _qqRefreshStatusUI === 'function'\) _qqRefreshStatusUI\(\);   \/\/ r610/.test(L));
ok('an approval arriving redraws the stage card', /setTimeout\(_qqRefreshStatusUI, 400\)/.test(A));
// behaviour: the busy flag stops a loop
const vm = require('vm'); let calls = 0;
const ctx = { window: {}, document: { getElementById: () => ({}) }, setTimeout: (f) => { calls++; return 1; }, clearTimeout(){} };
vm.createContext(ctx);
const i = Q.indexOf('function _qqRefreshStatusUI'); vm.runInContext(Q.slice(i, Q.indexOf('\n}\n', i) + 2), ctx);
ctx.updateQQStage3UI = () => { if (!ctx.window._qqStatusBusy) ctx.setTimeout(); };   // stands in for calcTotals' schedule check
ctx.qqStage4Init = () => { if (!ctx.window._qqStatusBusy) ctx.setTimeout(); };
vm.runInContext('_qqRefreshStatusUI()', ctx);
ok('a redraw does not schedule another redraw', calls === 0 && ctx.window._qqStatusBusy === false);
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
