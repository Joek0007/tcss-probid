// r697 — Batch D: hand out work + room squares + "You're done — what's next?" (claude/MAP-r697-batch-d-hand-out-work-room-squares-2026-12-28.md)
// Joe 12/27 walkthrough #2 + #11. Runs the REAL worktracking.js in a sandbox; static checks for the SQL + matrix.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r697 Work Tracking: hand out work, To do, room squares, done → what\'s next');

const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; }, remove(){} });
const nodes = {}, store = {};
let toasts = [], perms = {}, inserts = [], deletes = [], rpcs = [], appended = [];
const main = el(); main.innerHTML = '';
const sb = { DB:{ settings:{}, workOrders:[], team:[], wtProjects:[] }, console, setTimeout(f){ return 1; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array, String,
  localStorage:{ getItem(k){ return store[k] || null; }, setItem(k, v){ store[k] = v; }, removeItem(k){ delete store[k]; } }, navigator:{ onLine:true },
  escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(m){ toasts.push(String(m)); }, hasPermission(k){ return perms[k] !== false; }, logTimeEvent(){},
  showConfirm(){ return Promise.resolve(true); },
  document:{ getElementById(id){ return id === 'wt-field-items' ? main : (nodes[id] || null); }, querySelectorAll(){ return []; }, querySelector(){ return null; }, addEventListener(){}, createElement(){ const e = el(); e.innerHTML=''; return e; }, head:el(), body:Object.assign(el(), { appendChild(e){ appended.push(e); } }) },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'u-tech', full_name:'TCSS Tech #1' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
const run = c => vm.runInContext(c, sb);
run(`wtCurrentUserId = function(){ return 'u-tech'; }; wtCurrentUserName = function(){ return 'TCSS Tech #1'; };
     wtConfirmOn = function(){ return true; }; wtRenderFieldView = function(){}; wtScrollTop = function(){};`);

// a job: Building A, floors 1 and 3; floor 3 has units 301, 302; floor 1 has 101
run(`DB.workOrders = [{ id:'wo-1', woNumber:'WO-1', assignedTechs:['TCSS Tech #1','Test Tech'] }];
WT.proj = { id:'p1', name:'Job', work_order_id:'wo-1' };
var P = ['rough_in','devicing','testing'];
WT.data = { p1: {
  buildings:[{ id:'b1', name:'Building A', sort_order:0 }],
  floors:[{ id:'f1', building_id:'b1', name:'Floor 1', floor_number:1 }, { id:'f3', building_id:'b1', name:'Floor 3', floor_number:3 }],
  rooms:[{ id:'r101', floor_id:'f1', room_number:'101', name:'101' }, { id:'r301', floor_id:'f3', room_number:'301', name:'301' }, { id:'r302', floor_id:'f3', room_number:'302', name:'302' }],
  items:[ { id:'a', room_id:'r301', building_id:'b1', name:'Outlet — Living', phases_required:P },
          { id:'b', room_id:'r301', building_id:'b1', name:'AP — Living', phases_required:P },
          { id:'c', room_id:'r302', building_id:'b1', name:'Outlet — Bed', phases_required:P },
          { id:'z', room_id:'r101', building_id:'b1', name:'Panel — Lobby', phases_required:P } ],
  checkoffs:[], flags:[], reworks:[],
  handouts:[ { id:'h1', project_id:'p1', kind:'floor', target_id:'f3', assigned_to:'u-tech', assigned_to_name:'TCSS Tech #1' },
             { id:'h2', project_id:'p1', kind:'item', target_id:'z', assigned_to:'u-other', assigned_to_name:'Test Tech' } ] } };`);
const co = (item, ph, st) => run(`WT.data.p1.checkoffs.push({ item_id:'${item}', phase:'${ph}', status:'${st}' })`);

// ── who has what ──
ok(run('wtMyHandouts().map(function(h){ return h.id; }).join()') === 'h1', 'my hand-outs (by login, or by name)');
ok(Object.keys(run('wtHandoutItemIds(WT.data.p1, wtMyHandouts())')).sort().join() === 'a,b,c', 'a floor covers every unit on it (301 + 302), not floor 1');
ok(run(`wtMyTodo(WT.data.p1, 'rough_in').length`) === 3, 'To do in Rough-In: 3 items');
co('a', 'rough_in', 'complete');
ok(run(`wtMyTodo(WT.data.p1, 'rough_in').length`) === 2, 'a Done item leaves To do (Done counts — the tech\'s own progress)');
run(`wtCurrentUserName = function(){ return 'Somebody Else'; }; wtCurrentUserId = function(){ return 'u-x'; };`);
ok(run('wtMyHandouts().length') === 0, 'someone with nothing handed out has no To do');
run(`wtCurrentUserId = function(){ return 'u-tech'; }; wtCurrentUserName = function(){ return 'TCSS Tech #1'; };`);

// ── squares ──
let st = run(`wtRoomStatus(WT.data.p1.items.filter(function(i){ return i.room_id==='r301'; }), 'rough_in')`);
ok(st.state === 'some' && st.done === 1 && st.steps === 2, '301 in Rough-In: 1 of 2 → yellow (in progress)');
co('b', 'rough_in', 'complete');
st = run(`wtRoomStatus(WT.data.p1.items.filter(function(i){ return i.room_id==='r301'; }), 'rough_in')`);
ok(st.state === 'all' && st.conf === 0, 'both Done → green, waiting (dashed) while not confirmed');
run(`WT.data.p1.checkoffs.forEach(function(c){ c.status = 'confirmed'; })`);
st = run(`wtRoomStatus(WT.data.p1.items.filter(function(i){ return i.room_id==='r301'; }), 'rough_in')`);
ok(st.state === 'all' && st.conf === 2, 'confirmed → green, solid');
ok(run(`wtRoomStatus(WT.data.p1.items.filter(function(i){ return i.room_id==='r302'; }), 'rough_in').state`) === 'none', '302 nothing done → white');
run(`wtConfirmOn = function(){ return false; }`);
ok(run(`wtRoomStatus([{ id:'q', phases_required:['rough_in'] }], 'rough_in').state`) === 'none', 'no check-off → white');

// board: only my squares, then whole job
run(`wtFieldPhaseFilter = function(){ return 'rough_in'; }; WT.boardAll = false; WT.handoutMode = false;`);
perms['wt.handout'] = false;
let board = run('wtRoomBoardHTML(WT.data.p1)');
ok(/data-wt-sq="r301"/.test(board) && /data-wt-sq="r302"/.test(board) && !/data-wt-sq="r101"/.test(board), 'with work handed to me, the board shows only my units (301, 302 — not 101)');
ok(/Show whole job/.test(board) && /Not started/.test(board) && /In progress/.test(board) && /Done/.test(board), 'legend + "Show whole job"');
ok(/class="wt-sq all confirmed"/.test(board) && /class="wt-sq none"/.test(board), 'square classes: 301 green solid, 302 white');
ok(/onclick="wtOpenRoomFromBoard\('r301'\)"/.test(board), 'tapping a square opens that room');
ok(!/Hand out work/.test(board) && !/Handed out/.test(board), 'no hand-out controls without the Hand Out Work permission');
run('WT.boardAll = true'); board = run('wtRoomBoardHTML(WT.data.p1)');
ok(/data-wt-sq="r101"/.test(board) && /Show only mine/.test(board), '"Show whole job" shows every unit');
run(`wtCurrentUserName = function(){ return 'Somebody Else'; }; wtCurrentUserId = function(){ return 'u-x'; }; WT.boardAll = false;`);
board = run('wtRoomBoardHTML(WT.data.p1)');
ok(/data-wt-sq="r101"/.test(board) && /data-wt-sq="r301"/.test(board) && !/Show whole job/.test(board), 'nothing handed to me → every square (Joe 8:43 PM)');
ok(/TCSS Tech #1 has the floor/.test(board) && /<i>TT#<\/i>/.test(board), 'everyone can see who has a floor and each unit (initials TT# under 301/302) — Joe is fine with that');

// ── hand-out mode ──
perms['wt.handout'] = true;
run(`WT.handoutMode = true; WT.handoutTech = 'Test Tech';`);
board = run('wtRoomBoardHTML(WT.data.p1)');
ok(/data-wt-handout-bar/.test(board) && /<option selected>Test Tech<\/option>/.test(board) && /<option>TCSS Tech #1<\/option>/.test(board), 'hand-out bar: pick a tech from the work order team');
ok(/onclick="wtToggleRoomHandout\('r302'\)"/.test(board) && /onclick="wtToggleFloorHandout\('f3'\)"/.test(board), 'in hand-out mode a square / floor name hands it out');
ok(/Handed out/.test(board) && /Take back Building A|Take back Floor 3/.test(board) && /onclick="wtTakeBack\('h1'\)"/.test(board), 'a "Handed out" list with ✕ to take back');

(async () => {
  sb._sb = { from(t){ return {
    insert(row){ inserts.push({ t, row }); return { select(){ return { single(){ return Promise.resolve({ data: Object.assign({ id:'h9', assigned_to:'u-other' }, row), error:null }); } }; } }; },
    delete(){ return { eq(k, v){ deletes.push(v); return { select(){ return Promise.resolve({ data:[{ id:v }], error:null }); } }; } }; } }; },
    rpc(name, args){ rpcs.push({ name, args }); return Promise.resolve({ data:2, error:null }); } };
  run(`wtRenderFieldItems = function(){}`);
  await run(`wtToggleRoomHandout('r302')`);
  ok(inserts[0] && inserts[0].t === 'wt_handouts' && inserts[0].row.kind === 'room' && inserts[0].row.target_id === 'r302' && inserts[0].row.assigned_to_name === 'Test Tech' && !('assigned_to' in inserts[0].row), 'hand out a unit: sends the NAME only (the server finds the login)');
  ok(run(`WT.data.p1.handouts.length`) === 3 && toasts.some(t => /Unit 302 handed to Test Tech/.test(t)), '… kept on screen and said out loud');
  await run(`wtToggleRoomHandout('r302')`);
  ok(deletes[0] === 'h9' && run(`WT.data.p1.handouts.length`) === 2, 'tap again → taken back (row read back)');
  run(`WT.handoutTech = ''`); toasts = [];
  await run(`wtToggleFloorHandout('f1')`);
  ok(toasts.some(t => /Pick who gets the work first/.test(t)) && inserts.length === 1, 'no tech picked → asks, sends nothing');
  perms['wt.handout'] = false; toasts = [];
  await run(`wtHandOut('floor','f1','Test Tech')`);
  ok(toasts.some(t => /can't hand out work/.test(t)) && inserts.length === 1, 'without the permission the function refuses too');
  perms['wt.handout'] = true;

  // ── done → what's next ──
  run(`wtCurrentUserId = function(){ return 'u-tech'; }; wtCurrentUserName = function(){ return 'TCSS Tech #1'; }; wtConfirmOn = function(){ return true; };`);
  run(`WT.data.p1.checkoffs = []; ['a','b'].forEach(function(i){ P.forEach(function(p){ WT.data.p1.checkoffs.push({ item_id:i, phase:p, status:'confirmed' }); }); });`);
  appended.length = 0; run('wtCheckHandoutDone()');
  ok(appended.length === 0, 'not done yet (302 left) → no pop-up');
  run(`P.forEach(function(p){ WT.data.p1.checkoffs.push({ item_id:'c', phase:p, status:'complete' }); })`);
  run('wtCheckHandoutDone()');
  ok(appended.length === 1 && /You're done — what's next\?/.test(appended[0].innerHTML) && /Ask the lead for more work/.test(appended[0].innerHTML), 'last handed-out item done → "You\'re done — what\'s next?" with "Ask the lead for more work"');
  ok(/What's left on the job/.test(appended[0].innerHTML) && /wtOpenRoomFromBoard\('r101'\)/.test(appended[0].innerHTML), '… and what\'s left elsewhere (unit 101), tap → that room');
  run('wtCheckHandoutDone()');
  ok(appended.length === 1, 'shown once per set of hand-outs');
  nodes['wt-ask-work'] = { disabled:false, textContent:'' }; toasts = [];
  await run('wtAskForWork()');
  ok(rpcs[0] && rpcs[0].name === 'wt_ask_for_work' && rpcs[0].args.p_project === 'p1' && toasts.some(t => /Asked — 2 leads told/.test(t)), 'Ask the lead → server wt_ask_for_work, says how many leads were told');
  sb._sb.rpc = () => Promise.resolve({ data:null, error:{ message:'You already asked 1 min ago — the lead has it.' } }); toasts = [];
  await run('wtAskForWork()');
  ok(toasts.some(t => /Not sent — You already asked/.test(t)), 'a repeat within 10 minutes is refused by the server and said');
  sb._sb.rpc = () => Promise.resolve({ data:null, error:null }); toasts = [];
  await run('wtAskForWork()');
  ok(toasts.some(t => /Not sent — nothing came back/.test(t)), 'no answer is "not sent" (rule 235)');

  // ── wiring ──
  const wt = R('js/worktracking.js');
  ok(/📋 To do · '\+_todoN/.test(wt) && /\(_myHo\.length\s*\? '<button onclick="wtToggleMyItems\(\)"/.test(wt) && !/👤 My Items/.test(wt), '"👤 My Items" is gone; "📋 To do · N" shows only when work is handed to me');
  ok(/if \(myOnly && !_todoIds\[i\.id\]\) return false;/.test(wt) && !/c\.checked_by\.some\(function\(t\)\{ return t\.user_id===myUid; \}\)/.test(wt.slice(wt.indexOf('function wtRenderFieldItems'), wt.indexOf('function wtRenderFieldItems') + 6000)), 'To do filters to my handed-out items (not "items I checked off")');
  ok(/if \(WT\.fieldBoard\) \{ el\.innerHTML = wtRoomBoardHTML\(d\); return; \}/.test(wt) && /▦ Rooms/.test(wt), '▦ Rooms button swaps the list for the squares');
  ok(/if \(roomOnly && i\.room_id !== roomOnly\) return false;/.test(wt) && /← All rooms/.test(wt), 'a tapped square shows just that room, with "← All rooms"');
  ok((wt.match(/setTimeout\(wtCheckHandoutDone, 400\)/g) || []).length === 3, 'the done check runs after a one-tap, a window Submit and a whole-unit Mark all');
  ok(/data-wt-handto/.test(wt) && /wtHandItemFromWindow\(/.test(wt), 'check-off window: "✋ Hand this item to…" (with the permission)');
  ok(/_sb\.from\('wt_handouts'\)\.select\('\*'\)\.eq\('project_id', projId\)/.test(wt) && /sig\(d\.handouts,'assigned_to_name'\)/.test(wt), 'hand-outs download with the job and a change redraws the screen');
  const dsp = R('js/dispatch.js');
  ok(/\{key:'wt\.handout',\s+label:'Hand Out Work',[^}]*defaults:\{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0\}\}/.test(dsp), 'matrix: "Hand Out Work" — owner, manager, back office, lead tech, PM by default');
  if (require('fs').existsSync(require('path').join(__dirname, '..', 'migrations', 'r697-batch-d-hand-out-work.sql'))) {   // rule 106: *.sql never ships, so CI's copy has none
  const sql = R('migrations/r697-batch-d-hand-out-work.sql');
  ok(/when 'wt\.handout'\s+then array\['owner','manager','back_office','lead_tech','project_manager'\]/.test(sql), 'server: same defaults in app_wt_perm');
  ok(/create policy wt_handouts_ins[\s\S]*app_wt_can_see\(project_id\) and public\.app_wt_perm\('wt\.handout'\)/.test(sql) && /create policy wt_handouts_del/.test(sql), 'server: hand out / take back need the permission and a job you can see');
  ok(/isn''t on this job''s work order/.test(sql) && /That area isn''t part of this job/.test(sql) && /new\.assigned_by := auth\.uid\(\)/.test(sql) && /lower\(btrim\(p\.full_name\)\) = lower\(new\.assigned_to_name\)/.test(sql), 'server: the tech must be on the work order; login from the NAME; area must be in the job; who handed it out is stamped');
  ok(/'handout', 'Work handed to you'/.test(sql) && /'more_work', 'Asking for more work'/.test(sql) && /interval '10 minutes'/.test(sql), 'server: bells (handed to you / asking for more work), once per 10 minutes');
  ok(/app_perm_for\(p\.id, 'wt\.handout', v_defs\)/.test(sql) && /not exists \(select 1 from team\)/.test(sql), 'server: "the lead" = team members who may hand out work, else office people who may — no hard-coded person');
  } else console.log('  (SQL file not in this copy — database checks skipped)');
  const atk = R('tests/security/attack_tests.pgsql');
  ok(/\('wt_handout',/.test(atk) && /when 'wt_handout' then/.test(atk), 'attack test: hand out work per role');
  ok(/js\/worktracking\.js\?v=r(69[7-9]|7\d\d)/.test(R('index.html')) && /js\/dispatch\.js\?v=r697/.test(R('index.html')) && /APP_BUILD = 'v9 · r(69[7-9]|7\d\d)'/.test(R('index.html')) && /SHELL_VERSION = 'r(69[7-9]|7\d\d)'/.test(R('sw.js')), 'build r697: tokens, APP_BUILD, SHELL_VERSION');
  ok(/\.wt-sq\.all\.waiting\{border-style:dashed\}/.test(R('index.html')) && /body\.dark-mode \.wt-sq\{/.test(R('index.html')), 'square styles (dashed waiting) + dark mode');

  console.log(`\nwt_handout_r697: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
