// r703 — Floor plans in Work Tracking (walkthrough #6). Runs the REAL js/worktracking.js + js/wtplans.js in one sandbox.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const exists = f => fs.existsSync(path.join(__dirname, '..', f));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r703 Floor plans');
const el = () => ({ style:{ setProperty(){} }, classList:{ add(){}, remove(){} }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; } });
let canSetUp = true;
const sb = { DB:{ settings:{}, workOrders:[], quotes:[], wtProjects:[] },
  console, setTimeout:()=>0, clearTimeout(){}, setInterval:()=>0, clearInterval(){}, JSON, Math, Date, Promise,
  localStorage:{ getItem:()=>null, setItem(){}, removeItem(){} },
  document:{ getElementById(){ return null; }, querySelectorAll(){ return []; }, querySelector(){ return null; }, addEventListener(){}, createElement: el, head:el(), body:el() },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(){}, hasPermission(k){ return k === 'wt.create' ? canSetUp : true; }, logTimeEvent(){}, showConfirm:()=>Promise.resolve(false),
  fetch:()=>Promise.resolve({ ok:false }), scrollTo(){}, innerWidth:1200 };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
vm.runInContext(R('js/wtplans.js'), sb, { filename:'wtplans.js' });
const run = c => vm.runInContext(c, sb);

// a small job: 1 building, floors 1 and 2, units 101-103 / 201-203; 101 pinned; 2 items in 101
run(`
  WT.proj = { id:'p1', name:'T' };
  WT.data.p1 = {
    buildings:[{ id:'b1', name:'Main Building', sort_order:0 }],
    floors:[{ id:'f1', building_id:'b1', name:'Floor 1', floor_number:1, sort_order:0 }, { id:'f2', building_id:'b1', name:'Floor 2', floor_number:2, sort_order:1 }],
    rooms:[
      { id:'r101', floor_id:'f1', room_number:'101', pin_x:0.25, pin_y:0.5 }, { id:'r102', floor_id:'f1', room_number:'102', pin_x:0.5, pin_y:0.5 }, { id:'r103', floor_id:'f1', room_number:'103' },
      { id:'r201', floor_id:'f2', room_number:'201' }, { id:'r202', floor_id:'f2', room_number:'202' }, { id:'r299', floor_id:'f2', room_number:'Common' } ],
    items:[{ id:'i1', room_id:'r101', item_type:'cat6' }, { id:'i2', room_id:'r101', item_type:'cat6' }, { id:'i3', room_id:'r102', item_type:'cat6' }],
    checkoffs:[], reworks:[], flags:[], assignments:[], handouts:[{ id:'h1', kind:'room', target_id:'r102', assigned_to_name:'Pat Lee' }],
    plans:[{ id:'pl1', floor_id:'f1', project_id:'p1', image_path:'wt-plans/p1/f1.jpg', width:3000, height:2000 }]
  };
  wtItemPhases = function(){ return ['rough_in']; };
  wtConfirmOn = function(){ return true; };
`);

// ── unit keys and copying dots between floors
ok(run(`wtPlanUnitKey({room_number:'305'}, {floor_number:3})`) === '05', 'unit key: 305 on floor 3 → "05"');
ok(run(`wtPlanUnitKey({room_number:'Common'}, {floor_number:2})`) === 'Common', 'unit key: a name without the floor number is kept whole');
ok(run(`wtPlanUnitKey({room_number:'3'}, {floor_number:3})`) === '3', 'unit key: a unit numbered just "3" is not emptied');
const m = JSON.parse(run(`JSON.stringify((function(){ var d = wtProjData(); var r = wtPlanMatchPins(d, d.floors[0], d.floors[1]); return { moves: r.moves.map(function(x){ return x.room.room_number + '@' + x.x + ',' + x.y; }), missed: r.missed.map(function(x){ return x.room_number; }) }; })())`));
ok(m.moves.join(' ') === '201@0.25,0.5 202@0.5,0.5', 'copy: 101→201 and 102→202 get the same spot (103 had no dot)');
ok(m.missed.join(' ') === 'Common', 'copy: a unit with no match is listed to place by hand, never guessed');

// ── colours come from the room-square rule
run(`WT.data.p1.checkoffs = [{ item_id:'i1', phase:'rough_in', status:'confirmed' }, { item_id:'i2', phase:'rough_in', status:'complete' }]`);
ok(run(`wtPlanPinClass(wtProjData(), wtProjData().rooms[0], 'rough_in').cls`) === 'all waiting', 'dot: all done, one still waiting for a confirm → green dashed (same as its square)');
run(`WT.data.p1.checkoffs[1].status = 'confirmed'`);
ok(run(`wtPlanPinClass(wtProjData(), wtProjData().rooms[0], 'rough_in').cls`) === 'all confirmed', 'dot: all confirmed → solid');
ok(run(`wtPlanPinClass(wtProjData(), wtProjData().rooms[1], 'rough_in').cls`) === 'none', 'dot: nothing done → not started');
ok(/function wtPlanPinClass[\s\S]{0,400}wtRoomStatus\(/.test(R('js/wtplans.js')), 'dot colour calls wtRoomStatus (no second count, rule 232)');

// ── the viewer
const v = run(`wtPlanViewerHTML(wtProjData(), wtProjData().floors[0], 'tab')`);
ok(/data-wtp-room="r101"[^>]*style="left:25%;top:50%"/.test(v), 'dot sits at its fraction of the drawing (25% / 50%)');
ok(!/data-wtp-room="r103"/.test(v), 'a unit without a dot is not drawn');
ok(/aspect-ratio:3000 \/ 2000/.test(v) && /calc\(var\(--wtp-maxh, 75vh\) \* 3000 \/ 2000\)/.test(v), 'stage keeps the drawing\'s shape inside a max height (dots never drift)');
ok(/data-wtp-room="r102"[^>]*class|class="wtp-pin [^"]*handed[^"]*" data-wtp-room="r102"/.test(v) && /<i>PL<\/i>/.test(v), 'a handed-out unit shows the person\'s initials');
ok(run(`wtPlanViewerHTML(wtProjData(), wtProjData().floors[1], 'tab')`) === '', 'no drawing → no viewer');

// ── the tab: setup buttons only for job-setup people
canSetUp = true; run(`WTP.floorId = 'f1'; WTP.place = false`);
let t = run('wtPlanTabHTML()');
ok(/Place unit dots/.test(t) && /Use on other floors/.test(t) && /Replace drawing/.test(t) && /Remove drawing/.test(t), 'job-setup login sees Place / Use on other floors / Replace / Remove');
ok(/2 of 3 units placed/.test(t), 'says how many units are placed');
ok(/1 of 2 floors have a drawing/.test(t), 'says how many floors have a drawing');
canSetUp = false; t = run('wtPlanTabHTML()');
ok(!/Place unit dots|Replace drawing|Remove drawing|Use on other floors/.test(t), 'a login without wt.create sees no setup buttons');
ok(/the person who set up the job places the rest/.test(t), '…and is told who places the rest');
run(`WTP.floorId = 'f2'`); t = run('wtPlanTabHTML()');
ok(/No drawing for Floor 2 yet/.test(t) && !/Add drawing/.test(t), 'empty floor without wt.create: no Add drawing button');
canSetUp = true; t = run('wtPlanTabHTML()');
ok(/＋ Add drawing/.test(t) && /Use another floor\\?'s drawing/.test(t), 'empty floor with wt.create: Add drawing + Use another floor\'s drawing');
run(`WTP.floorId = 'f1'; WTP.place = true; WTP.pick = 'r103'`); t = run('wtPlanTabHTML()');
ok(/Tap where <b>103<\/b> is on the drawing/.test(t) && /class="wtp-unit on"[^>]*>103/.test(t), 'placing: the picked unit is named and highlighted');
ok(/wtp-stage placing/.test(t), 'placing: the drawing shows it is in placing mode');

// ── a tap on a dot belongs to the dot even though the stage captured the pointer (found live 12/30)
let opened = null;
run(`wtNavRoom = function(id){ globalThis.__opened = id; }; WTP.place = false;`);
const pinEl = { closest: s => s === '.wtp-pin' ? { getAttribute: () => 'r101' } : null };
const stageEl = { getAttribute: a => a === 'data-wtp-ctx' ? 'tab' : 'f1', closest: () => null };
sb.__t = { st: stageEl, ev: { target: stageEl, clientX: 0, clientY: 0 }, down: pinEl };
run(`wtPlanTap(__t.st, __t.ev, __t.down)`);
ok(sb.__opened === 'r101', 'tap: the lift is aimed at the stage, the press was on the dot → that unit opens');
ok(/_wtpPtr\.downEl = ev\.target/.test(R('js/wtplans.js')) && /wtPlanTap\(st, ev, _wtpPtr\.downEl\)/.test(R('js/wtplans.js')), 'tap: the press target is remembered and handed to wtPlanTap');

// ── Field View: the drawing from the room squares
ok(/wtPlanFieldButton/.test(run(`wtPlanFieldButton(wtProjData(), 'f1')`)) || /🗺 Plan/.test(run(`wtPlanFieldButton(wtProjData(), 'f1')`)), 'Field View: a floor with a drawing gets a 🗺 Plan button');
ok(run(`wtPlanFieldButton(wtProjData(), 'f2')`) === '', 'Field View: no drawing → no button');
const W = R('js/worktracking.js');
ok(/typeof wtPlanFieldButton === 'function' && !tech \? wtPlanFieldButton\(d, fId\)/.test(W), 'room squares show the Plan button (not while handing out work)');
ok(/_sb\.from\('wt_floor_plans'\)\.select\('\*'\)\.eq\('project_id', projId\)/.test(W) && /plans:\s+_pick\(plRes, 'plans'\)/.test(W), 'the job load reads the drawings (a failed read keeps the old copy)');
ok(/plan:'🗺 Floor plans'/.test(W) && /WT\.dashTab === 'plan'/.test(W), 'project screen has the 🗺 Floor plans tab');

// ── the report pages
const rp = run(`wtPlanReportHTML([{ label:'Floor 1', src:'data:image/jpeg;base64,AA', w:1400, h:933, placed:2, units:3 }, { label:'Floor 2', error:'no picture' }])`);
ok((rp.match(/data-pb-keep data-wtp-rpt-page/g) || []).length === 2, 'report: one page block per floor with a drawing (kept whole by the PDF maker)');
ok(/Not started[\s\S]*In progress[\s\S]*waiting[\s\S]*Confirmed/.test(rp), 'report: the page has the colour key');
ok(/width:720px;height:480px/.test(rp), 'report: the picture is sized to the page keeping its shape');
ok(/could not be loaded for this report \(no picture\)/.test(rp), 'report: a picture that won\'t load says so instead of a blank page');
ok(/2 of 3 units marked/.test(rp), 'report: says how many units are marked');
const RP = R('js/wtreport.js');
ok(/var planPages = \(typeof wtPlanReportPages === 'function'\) \? await wtPlanReportPages\(x\.p, wtProjData\(\)\) : \[\]/.test(RP) && /wtPlanReportHTML\(planPages\)/.test(RP), 'PDF (print + email) waits for the plan pages and adds them');
ok(/_wtRptPlansNow\(x\.p\)/.test(RP), 'report preview shows the plan pages');
ok(/storage\.from\('job-photos'\)\.download\(plan\.image_path\)/.test(R('js/wtplans.js')), 'report pictures are drawn from the stored file (no outside link in the PDF)');

// ── server
if (exists('migrations/r703-floor-plans.sql')) {   // rule 106: *.sql never ships, so CI's copy has none
  const S = R('migrations/r703-floor-plans.sql');
  ok(/create table if not exists public\.wt_floor_plans/.test(S) && /floor_id uuid not null references public\.wt_floors\(id\) on delete cascade/.test(S), 'SQL: wt_floor_plans, removed with its floor');
  ok(/create unique index if not exists wt_floor_plans_floor on public\.wt_floor_plans\(floor_id\)/.test(S), 'SQL: one drawing per floor');
  ok(/using \(public\.app_wt_can_see\(project_id\)\)/.test(S) && /public\.app_wt_can_see\(project_id\) and public\.app_wt_perm\('wt\.create'\)/.test(S) && /as restrictive for all/.test(S), 'SQL: read = can see the job; write = wt.create; active users only');
  ok(/That floor is not part of this job/.test(S), 'SQL: a drawing can\'t be put on another job\'s floor');
  ok(/add column if not exists pin_x numeric/.test(S) && /pin_x between 0 and 1 and pin_y between 0 and 1/.test(S), 'SQL: pin columns, 0–1 only');
} else console.log('  (SQL file not in this copy — database checks skipped)');
const A = R('tests/security/attack_tests.pgsql');
ok(/\('wt_floor_plan',[^\n]*'wt\.create'/.test(A) && /\('wt_pin',[^\n]*'wt\.create'/.test(A), 'attack tests: adding a drawing and moving a dot, per role');
ok(/'wt_handout','wt_floor_plan','wt_pin'[^)]*\)/.test(A), 'attack tests: a write that stored nothing counts as refused');

// ── build
const ix = R('index.html'), sw = R('sw.js');
ok(/js\/wtplans\.js\?v=r7(0[3-9]|[1-9]\d)/.test(ix) && /js\/worktracking\.js\?v=r7(0[3-9]|[1-9]\d)/.test(ix) && /js\/wtreport\.js\?v=r7(0[3-9]|[1-9]\d)/.test(ix), 'script tags: wtplans.js added, worktracking/wtreport bumped');
ok(/APP_BUILD = 'v9 · r7(0[3-9]|[1-9]\d)'/.test(ix) && /SHELL_VERSION = 'r7(0[3-9]|[1-9]\d)'/.test(sw), 'build r703 bumped');
ok(!/^'use strict'/m.test(R('js/wtplans.js')), 'wtplans.js has no "use strict" line (rule 244: can be test-loaded into a tab)');
ok(/body\.dark-mode \.wtp-/.test(R('js/wtplans.js')) && /@media \(max-width:700px\)/.test(R('js/wtplans.js')), 'dark mode + phone rules');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
