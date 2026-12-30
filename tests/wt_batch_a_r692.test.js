// r692 — Batch A from Joe's 12/27 walkthrough (claude/MAP-r692-batch-a-screens-and-looks-2026-12-27.md):
//  #1 jump between project screens · #5 floor bar under the floor name, in words · #8 pale "Tap to complete" →
//  dark "Done" dashed → solid "Done · Confirmed" · #12 🚩 on each room with the room filled in.
// Runs the REAL worktracking.js functions in a sandbox.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; } });
const main = el(); main.innerHTML = '';
const store = {};
let perms = {};
const sb = { DB:{ settings:{}, workOrders:[] }, console, setTimeout, clearTimeout, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array,
  localStorage:{ getItem:k => store[k] ?? null, setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; } },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(){}, hasPermission(k){ return perms[k] !== false; }, logTimeEvent(){}, showSpinner(){}, hideSpinner(){},
  showConfirm(){ return Promise.resolve(true); },
  document:{ getElementById(id){ return id === 'wt-main' || id === 'wt-field-items' ? main : null; }, querySelectorAll(){ return []; }, addEventListener(){}, createElement: el, head:el(), body:el(), visibilityState:'visible' },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'me' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
const run = c => vm.runInContext(c, sb);

run(`wtMaybeRefresh = function(){}; wtSaveViewState = function(){}; wtCurrentUserId = function(){ return 'me'; };
WT.proj = { id:'p1', name:'Job' }; WT.currentProj = 'p1';
function c(id, st, who){ return { id:'c'+id, item_id:id, project_id:'p1', phase:'rough_in', status:st, photos:[], checked_at:'2026-12-27T15:00:00Z', checked_by: who||[{ user_id:'me', user_name:'Me' }] }; }
WT.data.p1 = { items:[1,2,3,4].map(function(n){ return { id:'i'+n, room_id:'r1', building_id:'b1', name:'Cat6 Outlet — Spot '+n, phases_required:['rough_in','devicing','testing'] }; }),
  rooms:[{ id:'r1', name:'101', room_number:'101', floor_id:'f1', building_id:'b1' }], floors:[{ id:'f1', name:'Floor 1', floor_number:1, building_id:'b1' }], buildings:[{ id:'b1', name:'Building A', sort_order:0 }],
  checkoffs:[ c('i1','confirmed'), c('i2','complete'), c('i3','complete',[{ user_id:'x', user_name:'Alan' }]) ], flags:[], reworks:[], assignments:[] };
wtProjData = function(){ return WT.data.p1; };`);

(async () => {
  // ── #8 buttons
  const btn = id => run(`wtBigPhaseButton(WT.data.p1.items.find(function(i){ return i.id==='${id}'; }), 'rough_in')`);
  perms = { 'wt.reopen':false };   // a plain tech: Undo only on his own
  const todo = btn('i4'), mine = btn('i2'), theirs = btn('i3'), conf = btn('i1');
  perms = {};
  ok(/Tap to complete/.test(todo) && !/Mark .* Complete/.test(todo), 'not done: "Tap to complete" (no more "Mark RI Complete")');
  ok(/background:#e3f2fd/.test(todo) && /wtQuickComplete\('i4','rough_in'\)/.test(todo), 'not done is PALE blue and still one tap');
  ok(/(✔|&#x2714;) Done</.test(mine) && /background:#1565c0/.test(mine) && /outline:2px dashed/.test(mine), 'your Done: dark blue with a DASHED outline (waiting on a lead)');
  ok(/wtUndoComplete\('i2','rough_in'\)/.test(mine) && />Undo</.test(mine), 'your Done keeps its Undo');
  ok(/(✔|&#x2714;) Done · Alan/.test(theirs) && /outline:2px dashed/.test(theirs) && !/Undo/.test(theirs), 'someone else\'s Done: "Done · Alan", dashed, no Undo');
  ok(/Done · Confirmed/.test(conf) && /background:#1565c0/.test(conf) && /outline:2px solid/.test(conf) && !/onclick/.test(conf), 'confirmed: same dark blue, SOLID outline, "Done · Confirmed", no tap');
  ok(!/#2e7d32/.test(conf), 'confirmed is no longer a different colour (green) — same tone as Done');

  // ── #1 screen pills
  run("WT.view = 'field'"); let tabs = run('wtProjTabsHTML()');
  ok(/wtNav\('field'\)/.test(tabs) && /wtNav\('confirm'\)/.test(tabs) && /wtNav\('reworks'\)/.test(tabs) && /wtNav\('flags'\)/.test(tabs) && /wtNav\('reports'\)/.test(tabs), 'on Field View: pills for Field View, Confirm, Reworks, Flags, Reports');
  ok(/aria-pressed="true"[^>]*wtNav\('field'\)/.test(tabs), 'the screen you\'re on is the pressed one');
  run("WT.view = 'confirm'"); tabs = run('wtProjTabsHTML()');
  ok(/aria-pressed="true"[^>]*wtNav\('confirm'\)/.test(tabs) && /wtNav\('field'\)/.test(tabs), 'on Confirm: one tap straight to Field View (Joe: "you can\'t go to Field View from Confirm")');
  run("WT.view = 'dashboard'"); ok(run('wtProjTabsHTML()') === '', 'not on the project screen itself (its toolbar already has these)');
  perms = { 'wt.confirm':false, 'wt.acknowledge':false, 'wt.rework':false };
  run("WT.view = 'field'; wtIsFieldTech = function(){ return true; }"); tabs = run('wtProjTabsHTML()');
  ok(!/confirm'\)/.test(tabs) && !/reworks'\)/.test(tabs) && !/reports'\)/.test(tabs) && /flags'\)/.test(tabs), 'a helper sees only what the toolbar gives him (Field View, Flags) — same gates');
  perms = { 'wt.confirm':false };
  run("wtIsFieldTech = function(){ return false; }"); tabs = run('wtProjTabsHTML()');
  ok(/✅ Acknowledge/.test(tabs), 'office (acknowledge, no confirm) sees "Acknowledge" — same as the toolbar');
  perms = {};
  ok(/\+ wtProjTabsHTML\(\)/.test(R('js/worktracking.js')), 'the pills sit under the Projects / Back bar');

  // ── #5 floor bar + #12 room flag (rendered Field View)
  run("WT.view = 'field'; WT.fieldPhase = 'rough_in'; WT.fieldPhaseProj = 'p1'; WT.fieldFilter=''; WT.fieldFloorFilter=''; WT.fieldMyItems=false; WT.fieldSearch='';");
  let html = '';
  try { run('wtRenderFieldItems()'); html = main.innerHTML; } catch (e) { console.log('    (render error: ' + e.message + ')'); }
  ok(/wt-floor-bar/.test(html) && /Rough-In · 1 of 4 done/.test(html), 'floor bar right under the floor name says "Rough-In · 1 of 4 done" in words');
  ok(/2 waiting/.test(html), 'submitted-but-not-confirmed still shows as "N waiting"');
  ok(!/' ✓<\/span>/.test(R('js/worktracking.js').match(/function wtRenderFieldItems[\s\S]*?Rooms/)[0]), 'the far-right "1/4 ✓" is gone');
  ok(/class="wt-room-flag"[^>]*onclick="wtAddFlag\(null,'r1'\)"/.test(html), 'each room has a 🚩 that opens the issue window with that room filled in');
  ok(/aria-label="Report an issue in 101"/.test(html), 'the 🚩 says what it does (screen readers / long-press)');

  // r693 (found live on r692): the unit line said "0/6 done" under a floor bar reading "6 of 6 done"
  ok(/>1\/4 done</.test(html), 'r693: with a step picked, the unit count matches the floor bar (1/4 done for Rough-In)');
  // r693: the issue window says where it's going
  ok(/class="wt-flag-where"[^>]*>📍 <b>Building A &rsaquo; Floor 1 &rsaquo; 101<\/b>/.test(run("wtFlagWhereHTML(WT.data.p1, null, 'r1')")), 'r693: the 🚩 window shows "📍 Building A › Floor 1 › 101"');
  ok(run("wtFlagWhereHTML(WT.data.p1, null, null)") === '', 'r693: no room → no location line (the pickers show instead)');
  // the issue window with a room skips Location (already true — proving it)
  const flagSrc = R('js/worktracking.js').match(/function wtAddFlag[\s\S]*?\n}/)[0];
  ok(/\(!itemId&&!roomId \? '<div[^]*LOCATION[^]*wtFlagWhereHTML\(d, itemId, roomId\)/.test(flagSrc) && /Add Photo/.test(flagSrc), 'with a room, the window hides Location and keeps 📸 Add Photo');

  // ── dark mode + build
  const idx = R('index.html'), sw = R('sw.js');
  ok(/body\.dark-mode \.wt-proj-tab\[aria-pressed="false"\]/.test(idx) && /body\.dark-mode \.wt-floor-head/.test(idx) && /body\.dark-mode \.wt-btn-todo/.test(idx) && /body\.dark-mode \.wt-room-flag/.test(idx), 'dark mode covers pills, floor header, pale button, 🚩');
  ok(/body\.dark-mode \.wt-confirmed-head\{/.test(idx), 'the "Confirmed today" heading strip has its dark colour (left over from r691)');
  ok(/worktracking\.js\?v=(r69[2-9]|r7\d\d)/.test(idx) && /APP_BUILD = 'v9 · (r69[2-9]|r7\d\d)'/.test(idx) && /SHELL_VERSION = '(r69[2-9]|r7\d\d)'/.test(sw), 'build r692 bumped');

  console.log(`\nwt_batch_a_r692: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
