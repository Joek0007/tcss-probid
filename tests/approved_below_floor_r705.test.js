// r705 — Joe 12/30: he approved Eric's Q-2106 / Q-2107 at 22% (floor 30%). The approval saved, but the right-panel box kept
// saying "🚫 BELOW MARGIN FLOOR", so it looked like it hadn't. Now the box follows the approval, and an approver who prices
// someone else's quote below the floor is asked right away whether to approve it at that price.
'use strict';
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r705 approved below floor + approve on the spot ──');

const els = {};
const mkEl = id => (els[id] = els[id] || { id, textContent: '', style: {}, _cls: new Set(), classList: { add(c){ this._o._cls.add(c); }, remove(c){ this._o._cls.delete(c); }, toggle(){} } });
mkEl('mf-approval').classList._o = els['mf-approval'];
global.document = { getElementById: id => els[id] || null, body: { classList: { toggle(){} } }, addEventListener(){} };
global.window = { _qqLastTotals: { achievedMarginPct: 22 } };
global.DB = { quotes: [], marginFloors: [{ jobType:'Upgrade', floor:30 }], settings: { quoteApproval: { companies: {} } } };
global._currentUser = { id: 'joe', role: 'owner' };
global.getMarginFloor = jt => (jt === 'Upgrade' ? 30 : null);
global.qrLoad = async () => []; global.qrCurrent = () => ({ rev: 1, frozen: false, last: null });
let serverRow = null, decided = [], choiceAns = 'approve', choices = 0, curId = 'q1';
global._qqCurrentId = () => curId;
global.showChoice = async (t, m) => { choices++; global._lastMsg = m; return choiceAns; };
global.showToast = () => {};
global._sb = {
  rpc: async (n, a) => {
    if (n === 'quote_decide_approval') { decided.push(a); serverRow = Object.assign({}, serverRow, { ia_state: 'approved', ia_decided_name: 'Joe Kucinski', ia_decided_at: '2026-12-30T17:04:52Z', ia_total: 487692.83 }); return { data: { ok: true } }; }
    if (n === 'app_perm_for') return { data: false };   // Eric may not go below the floor
    return { data: false };
  },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: serverRow }) }) }) })
};
const api = require(path.join(__dirname, '..', 'js', 'quoteapproval.js'));
const eric = { id: 'q1', num: 'Q-2106', jt: 'Upgrade', salesRepId: 'eric', createdBy: 'eric', total: 487692.83, belowMarginFloor: true, ia: { state: 'pending', approver: 'joe', requestedName: 'Eric Kurasz' } };
const box = els['mf-approval'];

(async () => {
  // ── the box follows the approval ──
  DB.quotes = [Object.assign({}, eric)];
  ok('below floor, waiting → red box (as before), readiness not kept READY', api.qaFloorNote(true, 487692.83) === false && /BELOW MARGIN FLOOR/.test(box.textContent) && box._cls.has('visible'));
  DB.quotes = [Object.assign({}, eric, { ia: { state: 'approved', decidedName: 'Joe Kucinski', decidedAt: '2026-12-30T17:04:52Z', total: 487692.83 } })];
  const r = api.qaFloorNote(true, 487692.83);
  ok('below floor, approved at this price → green "approved by Joe Kucinski · ready to send", stays READY', r === true && /approved by Joe Kucinski/.test(box.textContent) && /ready to send/.test(box.textContent) && box.style.background === '#2e7d32');
  ok('approved, price on screen changed → orange "needs approval again"', api.qaFloorNote(true, 500000) === false && /needs approval again/.test(box.textContent) && box.style.background === '#e65100');
  api.qaFloorNote(false, 487692.83);
  ok('back above the floor → the box text is reset for next time', /BELOW MARGIN FLOOR/.test(box.textContent) && box.style.background === '');
  ok('state helper: none / open / approved / changed', api.qaFloorState(null, false) === 'none' && api.qaFloorState(Object.assign({}, eric, { id:'zz', num:'Z' }), true) === 'open' && api.qaFloorState(Object.assign({}, eric, { id:'zz', num:'Z', ia:{ state:'approved', total: 487692.83 } }), true) === 'approved' && api.qaFloorState(Object.assign({}, eric, { id:'zz', num:'Z', total: 1, ia:{ state:'approved', total: 487692.83 } }), true) === 'changed');

  // ── approve on the spot ──
  DB.quotes = [Object.assign({}, eric)];
  serverRow = { id: 'q1', ia_state: 'pending', ia_approver: 'joe', ia_requested_name: 'Eric Kurasz', ia_total: null };
  const did = await api.qaAfterSave('q1');
  ok('owner saves Eric\'s below-floor quote → asked once, Approve → decision sent to the server', did === true && choices === 1 && decided.length === 1 && decided[0].p_decision === 'approved' && decided[0].p_quote === 'q1');
  ok('the question names the quote, the floor, the margin, the price and the rep', /Q-2106/.test(_lastMsg) && /30% margin floor/.test(_lastMsg) && /22\.0%/.test(_lastMsg) && /Eric Kurasz/.test(_lastMsg));
  choices = 0; await api.qaAfterSave('q1');
  ok('already approved (server says so) → no second question', choices === 0);

  // the server re-approved an approver's re-price (fn_quote_ia_guard) — must not ask
  DB.quotes = [Object.assign({}, eric, { total: 480000, ia: { state: 'approved', total: 487692.83 } })];
  serverRow = { id: 'q1', ia_state: 'approved', ia_total: 480000, ia_decided_name: 'Joe Kucinski' };
  choices = 0; await api.qaAfterSave('q1');
  ok('approver re-prices an approved quote → server re-approved → no question (no stale "changed")', choices === 0);

  // "Not now" → waiting, and not asked again at the same price
  DB.quotes = [Object.assign({}, eric, { id: 'q2', num: 'Q-2107', total: 626222.6 })];
  serverRow = { id: 'q2', ia_state: 'pending', ia_approver: 'joe' };
  choiceAns = 'later'; choices = 0; decided = [];
  ok('Not now → nothing decided', (await api.qaAfterSave('q2')) === false && decided.length === 0 && choices === 1);
  choices = 0; await api.qaAfterSave('q2');
  ok('same quote, same price → not asked again this session', choices === 0);

  // own quote / not an approver → never asked
  DB.quotes = [Object.assign({}, eric, { id: 'q3', salesRepId: 'joe', createdBy: 'joe' })]; serverRow = { id: 'q3', ia_state: '' };
  choices = 0; await api.qaAfterSave('q3');
  ok('my own quote → no question (my bypass covers it)', choices === 0);
  global._currentUser = { id: 'lisa', role: 'office' }; global.hasPermission = () => false;
  DB.quotes = [Object.assign({}, eric, { id: 'q4' })]; serverRow = { id: 'q4', ia_state: 'pending' };
  choices = 0; await api.qaAfterSave('q4');
  ok('someone who can\'t approve → no question', choices === 0);
  // the rep's name comes from the quote's Sales Rep field when no profile lookup is available (an owner's device)
  global._currentUser = { id: 'joe', role: 'owner' };
  DB.quotes = [Object.assign({}, eric, { id: 'q5', num: 'Q-2049', rep: 'Test Eric', ia: { state: '' } })]; serverRow = { id: 'q5', ia_state: '' };
  choiceAns = 'later'; choices = 0; await api.qaAfterSave('q5');
  ok('never requested → still asked, and the question names the rep from the quote (not "the rep")', choices === 1 && /for Test Eric's quote\? Test Eric is told/.test(_lastMsg));

  // wiring
  const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
  const QA = fs.readFileSync(path.join(__dirname, '..', 'js', 'quoteapproval.js'), 'utf8');
  ok('calcTotals asks qaFloorNote with the live total and keeps an approved quote READY', /qaFloorNote\(true, totalSell\)/.test(Q) && /belowFloor && !_qaOk && readiness === 'READY'/.test(Q));
  ok('saveQQ runs qaAfterSave after the cloud save lands', /await _qPushP; \} catch\(_\)\{\} qaAfterSave\(q\.id\)/.test(Q));
  ok('qaFloorNote never calls getQData / _editorQuote (they run calcTotals → loop)', !/getQData|_editorQuote/.test((QA.match(/function qaFloorNote[\s\S]*?\n  \}/) || [''])[0]));
  ok('qaAfterSave reads the server\'s approval before deciding', /async function qaAfterSave[\s\S]{0,120}await _refreshIA\(id\)/.test(QA));
  const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ok('build tokens bumped (quoteapproval + quotes ≥ r705)', /quoteapproval\.js\?v=r7(0[5-9]|[1-9]\d)/.test(IX) && /js\/quotes\.js\?v=r7(0[5-9]|[1-9]\d)/.test(IX));

  console.log((fail ? '❌' : '✅') + ' r705: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
