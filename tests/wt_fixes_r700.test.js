// r700 — three fixes found while closing the r697/r698 proofs on staging (Joe 12/29 "yes 1-5"):
// 1) a lead who was handed units could only see (and so hand out) his own squares in hand-out mode;
// 2) "📋 To do · 0" stayed after the last hand-out was taken back;
// 3) a screen drawn before the company's words downloaded (reopening straight into Field View) kept the standard step
//    names on the step buttons while the status buttons used the new words.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r700 Work Tracking: hand-out shows the whole job, To do goes, words on every screen');
const src = R('js/worktracking.js');
const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; }, remove(){} });
const sb = { DB:{ settings:{}, workOrders:[{ id:'wo-1', assigned_techs:['Test Tech','TCSS Tech #1'] }], team:[], wtProjects:[] }, console, setTimeout(){ return 1; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array, String,
  localStorage:{ getItem(){ return null; }, setItem(){}, removeItem(){} }, navigator:{ onLine:true },
  escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(){}, hasPermission(){ return true; }, logTimeEvent(){},
  document:{ getElementById(){ return null; }, querySelectorAll(){ return []; }, querySelector(){ return null; }, addEventListener(){}, createElement(){ const e = el(); e.innerHTML=''; return e; }, head:el(), body:Object.assign(el(), { appendChild(){} }) },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'lead-1', full_name:'Test Tech' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(src, sb, { filename:'worktracking.js' });
const run = c => vm.runInContext(c, sb);

// ── 1) hand-out mode shows the whole job even when the lead has his own hand-outs ──
run(`WT.proj = { id:'p1', name:'Job', work_order_id:'wo-1' };
WT.data = { p1: { buildings:[{ id:'b1', name:'Building A' }], floors:[{ id:'f1', building_id:'b1', name:'Floor 1' },{ id:'f2', building_id:'b1', name:'Floor 2' }],
  rooms:[{ id:'r1', floor_id:'f1', room_number:'101' },{ id:'r2', floor_id:'f2', room_number:'201' }],
  items:[{ id:'i1', room_id:'r1', name:'Outlet' },{ id:'i2', room_id:'r2', name:'Outlet' }], checkoffs:[], flags:[], reworks:[],
  handouts:[{ id:'h1', project_id:'p1', kind:'room', target_id:'r1', assigned_to:'lead-1', assigned_to_name:'Test Tech' }] } };
wtCanHandOut = function(){ return true; }; wtWOTeamNames = function(){ return ['Test Tech','TCSS Tech #1']; };`);
const countSq = h => (h.match(/data-wt-sq=/g) || []).length;
run(`WT.handoutMode = false; WT.boardAll = false;`);
const mineOnly = run('wtRoomBoardHTML(wtProjData())');
ok(countSq(mineOnly) === 1 && /Showing the units handed to you/.test(mineOnly), 'not handing out: the lead sees only his own unit (as before)');
run(`WT.handoutMode = true; WT.handoutTech = 'TCSS Tech #1';`);
const handing = run('wtRoomBoardHTML(wtProjData())');
ok(countSq(handing) === 2, 'handing out: every unit of the job shows (was only his own)');
ok(!/Showing the units handed to you|Showing the whole job/.test(handing), 'no "only mine" line while handing out');
ok(/var onlyMine = !!myIds && !WT\.boardAll && !WT\.handoutMode;/.test(src), 'the rule in the code');

// ── 2) the To do button goes when the last hand-out is taken back ──
ok(/if \(!wtMyHandouts\(d\)\.length\) \{   \/\/ r700[\s\S]{0,200}_tb\.remove\(\);/.test(src), 'the quick refresh removes "To do" when nothing is handed to him');
ok(/if \(WT\.fieldMyItems\) \{ WT\.fieldMyItems = false; setTimeout\(function\(\)\{ if \(typeof wtRenderFieldView === 'function'\) wtRenderFieldView\(\); \}, 0\); \}/.test(src), 'a list filtered to "To do" goes back to the whole job');

// ── 3) words applied on every draw path, cheaply ──
['wtRenderDashContent','wtRenderFieldView','wtRenderFieldItems','wtRenderConfirmView','wtRenderReworksView','wtRenderFlagsView','wtRenderReportsView','wtRenderProjectList','wtRenderDashboard','wtRenderBuildingView','wtRenderFloorView','wtRenderRoomView'].forEach(n => {
  ok(new RegExp('function ' + n + '\\(\\) \\{\\n  wtApplyWords\\(\\);').test(src), n + ' applies the words first');
});
// a screen drawn before settings arrived, then settings arrive → the next step-name read is right
run(`DB.settings = {}; wtApplyWords();`);
ok(run(`WT_PHASE_LABELS.rough_in`) === 'Rough-In', 'before the words arrive: standard name');
run(`DB.settings.wtWords = { rough_in:'Pull' };`);
ok(run(`wtPhaseLabel('rough_in')`) === 'Pull' && run(`WT_PHASE_LABELS.rough_in`) === 'Pull', 'words arrive later → the next read and the step buttons follow (the bug)');
run(`DB.settings.wtWords = {};`);
ok(run(`wtPhaseLabel('rough_in')`) === 'Rough-In', 'words cleared → back to standard');
// cheap: a repeat call with the same setting does no work
run(`var _n = 0; var _orig = wtWordCustom; wtWordCustom = function(k){ _n++; return _orig(k); }; DB.settings.wtWords = { done:'Complete' }; wtApplyWords(); var _first = _n; for (var i=0;i<500;i++) wtPhaseLabel('testing'); wtWordCustom = _orig;`);
ok(run('_first') > 0 && run('_n') === run('_first'), '500 step-name reads after one change do no extra work');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
