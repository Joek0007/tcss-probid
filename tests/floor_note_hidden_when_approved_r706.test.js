// r706 — Joe 12/30: after he approved Eric's 22% quote, the orange "This job type (Upgrade) has a 30% floor … Raise to 30%"
// note under Target Margin still showed, next to the green "approved by Joe" box. Approved at the price on screen → the note
// hides. A price change (approval no longer matches) brings it back.
'use strict';
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r706 floor note hidden when approved ──');
global.document = { getElementById: () => null, body: { classList: { toggle(){} } }, addEventListener(){} };
global.window = { _qqLastTotals: { totalSell: 2879.4 } };
global.DB = { quotes: [], marginFloors: [{ jobType:'Upgrade', floor:30 }], settings: {} };
global._currentUser = { id: 'joe', role: 'owner' };
let cur = 'q1'; global._qqCurrentId = () => cur;
const api = require(path.join(__dirname, '..', 'js', 'quoteapproval.js'));
const base = { id:'q1', num:'Q-2049', salesRepId:'eric', total: 2879.4, belowMarginFloor: true };

DB.quotes = [Object.assign({}, base, { ia: { state:'approved', total: 2879.4, decidedName:'Joe Kucinski' } })];
ok('approved at the price on screen → true (note hides)', api.qaApprovedNow() === true);
window._qqLastTotals.totalSell = 5758.79;
ok('price on screen changed after approval → false (note comes back)', api.qaApprovedNow() === false);
window._qqLastTotals.totalSell = 2879.4;
DB.quotes = [Object.assign({}, base, { ia: { state:'pending' } })];
ok('waiting for approval → false (note shows)', api.qaApprovedNow() === false);
DB.quotes = [Object.assign({}, base, { ia: { state:'' } })];
ok('never asked → false', api.qaApprovedNow() === false);
cur = null;
ok('new unsaved quote → false', api.qaApprovedNow() === false);
cur = 'q1'; DB.quotes = [Object.assign({}, base, { ia: { state:'approved', total: 2879.4 } })]; window._qqLastTotals = {};
ok('no live total yet → judged on the saved total (approved → true)', api.qaApprovedNow() === true);

const W = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
const fc = (W.match(/function qqFloorCheck\(\)\{[\s\S]*?\n\}/) || [''])[0];
const iA = fc.indexOf('qaApprovedNow()'), iFirstMsg = fc.indexOf('box.innerHTML = fxMsg');
ok('qqFloorCheck hides the note when qaApprovedNow() — before any message is drawn', iA > 0 && iFirstMsg > iA && /qaApprovedNow\(\)\) \{ box\.style\.display = 'none'/.test(fc));
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
ok('calcTotals publishes the live total (window._qqLastTotals.totalSell)', /window\._qqLastTotals = \{ totalSell: totalSell,/.test(Q));
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('tokens bumped (quoteapproval, quotes, worktracking ≥ r706)', ['quoteapproval','quotes','worktracking'].every(f => new RegExp('js/' + f + '\\.js\\?v=r7(0[6-9]|[1-9]\\d)').test(IX)));
console.log((fail ? '❌' : '✅') + ' r706: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
