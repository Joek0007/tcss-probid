// r530 — saves of one work order run one at a time and end on the latest copy (Story 3 re-run: 3 quick status
// changes landed in reverse; the database ended on the wrong status).
const fs = require('fs'), path = require('path');
const WO = fs.readFileSync(path.join(__dirname, '..', 'js', 'workorders.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const a = WO.indexOf('var _woPushQ = {};'), b = WO.indexOf('async function _pushWOToCloudNow(wo) {');
ok(a > 0 && b > a, 'queue wrapper sits in front of the real push');
const src = WO.slice(a, b);
ok(/var labor    = woId \? /.test(WO) && /var teEntries= woId \? /.test(WO), 'a new unsaved WO shows no hours');
(async () => {
  const sent = [];
  // fake database round trip: slower for earlier calls, so without the queue they would land out of order
  let delay = 30;
  const _pushWOToCloudNow = (wo) => new Promise(r => { const st = wo.status; const d = delay; delay = Math.max(1, delay - 10); setTimeout(() => { sent.push(st); r(null); }, d); });
  const push = new Function('_pushWOToCloudNow', src + '; return _pushWOToCloud;')(_pushWOToCloudNow);
  const wo = { id: 'w1', status: 'Scheduled' };
  wo.status = 'Open -- Waiting on Customer'; const p1 = push(wo);
  wo.status = 'Open -- Action Needed';       const p2 = push(wo);
  wo.status = 'Open -- Part(s) Needed';      const p3 = push(wo);
  await Promise.all([p1, p2, p3]);
  ok(sent[sent.length - 1] === 'Open -- Part(s) Needed', 'database ends on the last choice (got ' + sent.join(' → ') + ')');
  ok(sent.length <= 2, 'piled-up saves collapse into one (' + sent.length + ' saves)');
  const sent2 = []; const push2 = new Function('_pushWOToCloudNow', src + '; return _pushWOToCloud;')((w) => new Promise(r => setTimeout(() => { sent2.push(w.id + ':' + w.status); r(null); }, 5)));
  await Promise.all([push2({ id: 'x', status: 'A' }), push2({ id: 'y', status: 'B' })]);
  ok(sent2.length === 2, 'different work orders are not held up by each other');
  console.log((fail ? '✗' : '✓') + ' wo_push_order_r530: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
