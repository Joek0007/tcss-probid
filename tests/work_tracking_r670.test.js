// r670 — leads verify, whole-unit button, issues on the unit, sent-back bell (MAP-r670).
const fs = require('fs'), path = require('path'), vm = require('vm');
const wt = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(name) { const m = new RegExp('(async\\s+)?function ' + name + '\\s*\\(').exec(wt); if (!m) return ''; let d = 0, j = wt.indexOf('{', m.index);
  for (let k = j; k < wt.length; k++) { if (wt[k] === '{') d++; else if (wt[k] === '}') { d--; if (!d) return wt.slice(m.index, k + 1); } } return ''; }
console.log('r670 Work Tracking: leads verify, whole unit, issues, bell');
const perms = {}; const cos = {};
const ctx = { console, Array, Object, String, JSON, hasPermission: k => !!perms[k], escHtml: s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c])),
  wtGetCheckoff: (i, p) => cos[i + '|' + p] || null };
vm.createContext(ctx);
// r694: the full list is WT_PHASES_ALL; WT_PHASES = the work steps (verify retired). Rule helpers come along.
const m = /var WT_PHASES_ALL = \[[\s\S]*?\];/.exec(wt); vm.runInContext(m[0].replace('var WT_PHASES_ALL', 'WT_PHASES_ALL') + '\nWT_PHASES = WT_PHASES_ALL.filter(function(p){ return !p.isVerify; }); WT = {};', ctx);
// r698: the company's words come along (blank settings → standard words)
vm.runInContext(/var WT_WORD_STD[\s\S]*?var WT_WORD_MAX = 24;/.exec(wt)[0], ctx); ctx.DB = { settings:{} };
['wtWordsSaved','wtWordCustom','wtWord','wtWordMid'].forEach(n => vm.runInContext(grab(n), ctx));
['wtItemPhases','_wtRuleOn','wtConfirmOn','wtOrderOn','wtCoCounts','wtOrderBlock','wtOrderBlockMsg'].forEach(n => { const src = grab(n); if (!src) ok(false, n + ' exists'); else vm.runInContext(src, ctx); });
['wtNeedsPhoto','wtCanVerify','wtIsVerifyPhase','wtPriorWorkPhase','wtPriorWorkDone','wtBigPhaseButton','wtUnitIssuesHTML','wtUnitPendingItems','wtUnitDoneButtonHTML'].forEach(n => { const src = grab(n); if (!src) ok(false, n + ' exists'); else vm.runInContext(src, ctx); });
ctx.wtCanUndoCheckoff = () => true; ctx.wtRejectedNoteHTML = () => ''; ctx.WT_ST = { pending:{ bg:'', border:'', color:'' } };

// 1. who verifies
perms['wt.checkoff'] = true;
ok(ctx.wtCanVerify() === false, 'a helper (check off only) is not a verifier');
perms['wt.confirm'] = true; ok(ctx.wtCanVerify() === true, 'a lead (wt.confirm) verifies'); delete perms['wt.confirm'];
perms['wt.reopen'] = true; ok(ctx.wtCanVerify() === true, 'a manager (wt.reopen) verifies'); delete perms['wt.reopen'];
ok(ctx.wtIsVerifyPhase('rough_in_verify') && ctx.wtIsVerifyPhase('final_verify') && !ctx.wtIsVerifyPhase('rough_in') && !ctx.wtIsVerifyPhase('devicing'), 'the verification phases are RI Verify and Final Verify');
const item = { id:'i1', name:'Cat6' };
const helperBtn = ctx.wtBigPhaseButton(item, 'rough_in_verify');
ok(/🔒 Lead verifies/.test(helperBtn) && !/onclick/.test(helperBtn), 'helper sees a locked "Lead verifies" box with nothing to tap');
cos['i1|rough_in_verify'] = { status:'complete' }; ok(/Verified by the lead/.test(ctx.wtBigPhaseButton(item, 'rough_in_verify')), 'and "Verified by the lead" once done'); delete cos['i1|rough_in_verify'];
perms['wt.confirm'] = true; ok(/wtTapVerify\('i1','rough_in_verify'\)/.test(ctx.wtBigPhaseButton(item, 'rough_in_verify')), 'a lead gets the verify button (r671: through wtTapVerify, which opens the window)'); delete perms['wt.confirm'];
ok(/if \(wtIsVerifyPhase\(phase\) && !wtCanVerify\(\)\) \{ showToast\('Verification is done by a lead or manager'/.test(grab('openWTCheckoffModal')), 'the check-off window refuses a non-verifier');
ok(/\|\| \(!!ph\.isVerify && !wtCanVerify\(\)\)/.test(grab('wtSmallPhaseButton')), 'the small phase buttons lock too');

// 2. whole-unit button
const items = [{ id:'a', room_id:'r' }, { id:'b', room_id:'r' }, { id:'c', room_id:'r' }, { id:'d', room_id:'r', phases_required:['rough_in_verify'] }];
cos['b|rough_in'] = { status:'complete' };
ok(ctx.wtUnitPendingItems(items, 'rough_in').map(i => i.id).join() === 'a,c', 'only items still pending in that phase (done ones and items without the phase skipped)');
const btn = ctx.wtUnitDoneButtonHTML('r', items, 'rough_in', { room_number:'104' });
ok(/Mark all 2 RI done in 104/.test(btn) && /wtMarkUnitDone\('r','rough_in'\)/.test(btn), 'button: "Mark all 2 RI done in 104"');
ok(ctx.wtUnitDoneButtonHTML('r', items, '', {}) === '', 'hidden when no single phase is picked (All)');
ok(ctx.wtUnitDoneButtonHTML('r', items, 'rough_in_verify', {}) === '', 'hidden on a verification phase for a helper');
delete cos['b|rough_in']; cos['a|rough_in'] = { status:'complete' }; cos['c|rough_in'] = { status:'complete' };
ok(ctx.wtUnitDoneButtonHTML('r', items, 'rough_in', {}) === '', 'hidden when fewer than 2 are left (one tap does it)');
delete perms['wt.checkoff']; delete cos['a|rough_in']; delete cos['c|rough_in'];
ok(ctx.wtUnitDoneButtonHTML('r', items, 'rough_in', {}) === '', 'hidden without wt.checkoff');
const mud = grab('wtMarkUnitDone');
ok(/showConfirm\('Mark '\+items\.length\+' items in '/.test(mud) && /for \(var k = 0; k < items\.length; k\+\+\)/.test(mud) && /await wtSaveCheckoff\(/.test(mud), 'asks first, then saves each item as its own check-off');
ok(/catch\(e\) \{ failed = \(e && e\.message\) \|\| String\(e\); break; \}/.test(mud) && /Saved '\+done\+' of '\+items\.length\+' — stopped: /.test(mud), 'a refusal stops and says how many saved');
ok(/wtUnitDoneButtonHTML\(rId, rItems, phFilter, room\)/.test(grab('wtRenderFieldItems')), 'shown in each unit header in Field View');

// 3. issues on the unit
const d = { flags:[{ room_id:'r', title:'Drywall closed', status:'open' }, { room_id:'r', title:'old', status:'resolved' }, { room_id:'x', title:'other', status:'open' }] };
const iss = ctx.wtUnitIssuesHTML(d, 'r');
ok(/🚩 1 open issue</.test(iss) && /Drywall closed/.test(iss) && !/old/.test(iss) && !/other/.test(iss), 'a unit shows its own open issues only');
ok(ctx.wtUnitIssuesHTML(d, 'none') === '' && /wtUnitIssuesHTML\(d, rId\)/.test(grab('wtRenderFieldItems')), 'nothing when none; shown in each unit header');

// 4. no hard-coded role list on issues
ok(!/visibility_roles:/.test(grab('wtSubmitFlag')), 'issue reports no longer save a fixed role list');

// 5. server rules shipped
const sp = path.join(__dirname, '..', 'migrations', 'r670-wt-verify-guard-sentback-alert.sql');
if (fs.existsSync(sp)) { const sql = fs.readFileSync(sp, 'utf8');
  ok(/new\.phase in \('rough_in_verify', 'final_verify'\)/.test(sql) && /app_wt_perm\('wt\.confirm'\) or public\.app_wt_perm\('wt\.reopen'\)/.test(sql) && /before insert or update on public\.wt_checkoffs/.test(sql), 'server: verification needs wt.confirm or wt.reopen');
  ok(/new\.status = 'rejected' and old\.status is distinct from 'rejected'/.test(sql) && /insert into public\.wt_notifications/.test(sql) && /'Work sent back'/.test(sql), 'server: sending work back rings each tech who did it');
} else console.log('  (SQL not shipped — skipped)');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
