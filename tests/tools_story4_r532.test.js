// r532 — Story 4 (tools disputed / forced / overdue) + kit split fixes.
const fs = require('fs'), path = require('path');
const T = fs.readFileSync(path.join(__dirname, '..', 'js', 'tools.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
// helpers run for real
const helpers = T.slice(T.indexOf('function _toolDay(v){'), T.indexOf('function _toolPiecesLine(c){'));
const ctx = { DB: { toolCheckouts: [] }, me: 'Test Tech', others: false, office: false };
const mk = new Function('ctx', 'var DB=ctx.DB; function _toolMyName(){return ctx.me;} function _toolActForOthers(){return ctx.others;} function _isOfficeRole(){return ctx.office;}' + helpers + '; return {_toolDay:_toolDay,_toolCanActOn:_toolCanActOn,_toolHeldParts:_toolHeldParts};');
const h = mk(ctx);
ok(/Dec 16/.test(h._toolDay('2026-12-16')), 'date-only reads as a day (' + h._toolDay('2026-12-16') + ')');
ok(h._toolDay('') === '', 'blank stays blank');
ok(h._toolCanActOn({ toName: 'Test Tech' }), 'the holder can act');
ok(!h._toolCanActOn({ toName: 'TCSS Tech #1' }), 'someone else cannot (no permission, not office)');
ctx.others = true; ok(h._toolCanActOn({ toName: 'TCSS Tech #1' }), 'tool.checkout_other can act for others'); ctx.others = false;
ctx.DB.toolCheckouts = [
  { id: 'a', toolId: 'kit', isGroupSplit: true, splitFromToolId: 'kit', toName: 'TCSS Tech #1', status: 'checked_out', groupsIncluded: [{ groupId: 'g2', label: 'Fiber cleaver', included: true }] },
  { id: 'b', toolId: 'kit', isGroupSplit: true, splitFromToolId: 'kit', toName: 'Test Tech', status: 'pending_verify', groupsIncluded: [{ groupId: 'g3', label: 'Carry case', included: true }] },
  { id: 'c', toolId: 'kit', isGroupSplit: false, toName: 'Test Office', status: 'checked_out', groupsIncluded: [] }];
const held = h._toolHeldParts('kit');
ok(held.length === 1 && held[0].label === 'Fiber cleaver' && held[0].holder === 'TCSS Tech #1', 'only parts still out count as held (' + JSON.stringify(held) + ')');
// wiring
ok(/if \(!co\.isGroupSplit\) allItems\.push\(\{/.test(T), 'a parts-only return inspects only its pieces');
ok(/_toolPiecesLine\(c\)/.test(T), 'Pending Verify names the pieces');
ok(/◐ Partly out:/.test(T), 'All Tools shows Partly out');
ok(/Out with '\+escHtml\(_heldBy\[g\.id\]\)/.test(T) && /included: !_heldNow\[g\.id\] &&/.test(T), 'checkout cannot hand out a held part');
ok(/if \(!_toolCanActOn\(co\)\) \{ showToast\('Only '/.test(T), 'Return / Transfer refuse for someone else\'s tool');
ok(/at: new Date\(\)\.toISOString\(\), reason:/.test(T) && /brokeredAt: new Date\(\)\.toISOString\(\)/.test(T), 'dispute + force store the real moment');
const disp = T.slice(T.indexOf('function disputeTransfer('), T.indexOf('function brokerTransfer('));
ok(!/_notifyToolHandoff\(/.test(disp), 'dispute alerts come from the database (one engine), not the phone');
const brk = T.slice(T.indexOf('function brokerTransfer('), T.indexOf('function confirmTransfer('));
ok(!/_notifyToolHandoff\(/.test(brk), 'force alerts come from the database (one engine), not the phone');
ok(/📷 Add photo/.test(T) && />Change<\/a>/.test(T), 'part photo button is labelled, and a photo can be changed');
ok(/⏰ Overdue/.test(T), 'overdue is marked on the lists');
const sqlP = path.join(__dirname, '..', 'migrations', 'r532-tool-custody-alerts.sql');
if (fs.existsSync(sqlP)) {
  const S = fs.readFileSync(sqlP, 'utf8');
  ok(/trg_notif_tool_custody/.test(S) && /'disputed'/.test(S) && /'forced_from'/.test(S) && /'forced_to'/.test(S), 'SQL: custody trigger + 3 events');
  ok(/c\.status::text in \('checked_out','reissued_assumed_responsibility'\)/.test(S), 'SQL: overdue only for tools still out');
} else console.log('  (SQL file not in this copy — database checks skipped)');
console.log((fail ? '✗' : '✓') + ' tools_story4_r532: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
