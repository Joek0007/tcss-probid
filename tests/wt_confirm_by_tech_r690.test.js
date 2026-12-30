// r690 — Joe 12/27: "we need to be able to drill down by a tech versus by the floor only — see what one guy's doing
// versus another guy." The Confirm screen gets "Checked off by" buttons (Everyone · each tech with a count); picking a
// tech shows only their check-offs, and "Confirm all" then confirms ONLY that tech's (never another's, never your own).
// Runs the REAL worktracking.js functions in a sandbox with a fake server and a fake #wt-main.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; } });
const main = el(); main.innerHTML = ''; main.querySelector = sel => (sel === '[data-wt-confirm-view]' && /data-wt-confirm-view/.test(main.innerHTML)) ? {} : null;
const store = {};
const sb = { DB:{ settings:{}, workOrders:[] }, console, setTimeout, clearTimeout, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array,
  localStorage:{ getItem:k => store[k] ?? null, setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; } },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(){}, hasPermission(){ return true; }, logTimeEvent(){}, showSpinner(){}, hideSpinner(){},
  showConfirm(msg){ sb.__asked = msg; return Promise.resolve(true); },
  document:{ getElementById(id){ return id === 'wt-main' ? main : null; }, querySelectorAll(){ return []; }, addEventListener(){}, createElement: el, head:el(), body:el(), visibilityState:'visible' },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'lead' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
const run = c => vm.runInContext(c, sb);

run(`var __confirmed = [];
wtMaybeRefresh = function(){}; wtSaveViewState = function(){}; wtNavBar = function(){ return ''; }; wtPhotoRowHTML = function(){ return ''; };
wtCurrentUserId = function(){ return 'lead'; };
wtSaveCheckoff = function(row){ __confirmed.push(row.item_id); return Promise.resolve(Object.assign({}, row, { confirmed_by:'lead' })); };
WT.online = true; WT.proj = { id:'p1' }; WT.currentProj = 'p1';
function c(id, who){ return { id:'c'+id, item_id:id, project_id:'p1', phase:'rough_in', status:'complete', photos:[], checked_at:'2026-12-27T15:00:00Z', checked_by: who }; }
var A = { user_id:'a', user_name:'Alan' }, B = { user_id:'b', user_name:'Bev' }, ME = { user_id:'lead', user_name:'Lead' };
WT.data.p1 = { items:[1,2,3,4,5,6].map(function(n){ return { id:'i'+n, room_id:'r1', building_id:'b1', name:'Item '+n }; }),
  rooms:[{ id:'r1', name:'101', room_number:'101', floor_id:'f1' }], floors:[{ id:'f1', name:'Floor 1', floor_number:1 }], buildings:[{ id:'b1', name:'Bldg A', sort_order:0 }],
  checkoffs:[ c('i1',[A]), c('i2',[A]), c('i3',[B]), c('i4',[A,B]), c('i5',[ME]), c('i6',[{ user_name:'Old Row' }]),
              Object.assign(c('i6',[A]), { id:'cx', phase:'testing', status:'confirmed' }) ],
  flags:[], reworks:[], assignments:[] };
wtProjData = function(){ return WT.data.p1; };`);

(async () => {
  // ── the list of techs
  const techs = run("JSON.stringify(wtConfirmTechList(WT.data.p1.checkoffs.filter(function(x){ return x.status==='complete'; })))");
  const T = JSON.parse(techs);
  ok(T.map(t => t.name).join(',') === 'Alan,Bev,Lead,Old Row', 'one button per tech who has work waiting, A→Z (an old row with no id still shows by name)');
  ok(T.find(t => t.name==='Alan').n === 3 && T.find(t => t.name==='Bev').n === 2, 'counts: a check-off two techs did counts for both (Alan 3, Bev 2)');
  ok(T.find(t => t.name==='Lead').mine === true, 'your own work is marked as yours');
  ok(!T.some(t => t.n === 0), 'confirmed work doesn\'t make a button (Alan\'s confirmed testing item isn\'t counted)');

  // ── the screen, everyone
  run("WT.confirmTech = null; wtRenderConfirmView()");
  let h = main.innerHTML;
  ok(/Checked off by/.test(h) && /Everyone · 6/.test(h) && /Alan · 3/.test(h) && /Bev · 2/.test(h) && /Lead \(you\) · 1/.test(h), 'Confirm screen shows Everyone · 6, Alan · 3, Bev · 2, Lead (you) · 1');
  ok(/aria-pressed="true"[^>]*wtSetConfirmTech\(null\)/.test(h), '"Everyone" is the one pressed at first');
  ok(/Confirm all 5 from others/.test(h), 'everyone: Confirm all counts every tech but you (5)');

  // ── pick Bev
  run("wtSetConfirmTech('b')");
  h = main.innerHTML;
  ok(/Waiting for confirmation · 6/.test(h) && /Showing 2 from Bev/.test(h), 'picking Bev: the total stays 6 and it says "Showing 2 from Bev"');
  ok(/Item 3/.test(h) && /Item 4/.test(h) && !/Item 1</.test(h) && !/Item 2</.test(h) && !/Item 5</.test(h), 'only Bev\'s items are listed (3 and the shared 4) — not Alan\'s or yours');
  ok(/Confirm all 2 from Bev/.test(h), 'the button says "Confirm all 2 from Bev"');
  ok(/aria-pressed="true"[^>]*wtSetConfirmTech\('b'\)/.test(h), 'Bev\'s button is the one pressed');

  await run("wtConfirmAllVisible()");
  ok(/from Bev\?/.test(sb.__asked), 'the are-you-sure names Bev');
  ok(run("__confirmed.slice().sort().join(',')") === 'i3,i4', 'Confirm all with Bev picked confirms ONLY Bev\'s two — Alan\'s and yours untouched');

  // ── your own work is never confirmed, even if you pick yourself
  run("__confirmed = []; WT.data.p1.checkoffs.forEach(function(x){ if (x.item_id==='i3'||x.item_id==='i4') x.status='confirmed'; }); wtSetConfirmTech('lead')");
  h = main.innerHTML;
  ok(/Your own/.test(h) && !/Confirm all/.test(h), 'picking yourself: shows "Your own", no Confirm all button');

  // ── the pick doesn't leak
  run("WT.confirmTech = 'b'; WT.confirmTechProj = 'p1'; wtRenderConfirmView()");
  ok(/Everyone · 4/.test(main.innerHTML) && !/Showing/.test(main.innerHTML), 'once Bev has nothing left waiting, the screen falls back to everyone');
  run("WT.confirmTech = 'a'; WT.confirmTechProj = 'other-job'; wtRenderConfirmView()");
  ok(!/Showing/.test(main.innerHTML), 'a tech picked on another job doesn\'t filter this one');

  // ── a name with a quote can't break the button
  const k = run(`JSON.stringify(wtConfirmTechList([c('i1',[{ user_name:"O'Neil" }])]))`);
  run(`WT.data.p1.checkoffs.push(c('i2',[{ user_name:"O'Neil" }])); WT.confirmTech=null; wtRenderConfirmView()`);
  ok(/wtSetConfirmTech\('name:O&#39;Neil'\)/.test(main.innerHTML) && JSON.parse(k)[0].key === "name:O'Neil", 'a name with an apostrophe is escaped in the button');

  // ── confirmed items stay on screen (Joe: "it just disappears… that's not good design")
  run(`WT.view = 'list'; WT.confirmTech = null;
       WT.data.p1.checkoffs = [ c('i1',[A]), c('i2',[B]), Object.assign(c('i3',[A]), { id:'old', status:'confirmed', confirmed_by:'mgr', confirmed_by_name:'Mia', confirmed_at:new Date().toISOString() }) ];
       wtSaveCheckoff = function(row){ return Promise.resolve(Object.assign({}, row, { confirmed_by:'lead', confirmed_by_name:'Lead', confirmed_at:new Date().toISOString() })); };
       wtGetCheckoff = function(item, phase){ return WT.data.p1.checkoffs.find(function(x){ return x.item_id===item && x.phase===phase; }); };
       wtRenderCurrentView = wtRenderConfirmView; closeWTCheckoffModal = function(){};
       wtRenderConfirmView();`);
  await run("wtConfirmCheckoff('i1','rough_in')");
  h = main.innerHTML;
  ok(/✓ 101 · Item 1/.test(h) && /Confirmed by <b>you<\/b>/.test(h), 'after Confirm the item is still there, green with a check: "Confirmed by you"');
  ok(/Waiting for confirmation · 1/.test(h), 'the waiting count drops to 1');
  ok(/Confirmed today · 1/.test(h) && /✓ 101 · Item 3/.test(h) && /Confirmed by Mia/.test(h), 'earlier confirms today show in a "Confirmed today" list at the bottom');
  ok((h.match(/Item 1</g) || []).length === 1, 'the one you just confirmed isn\'t listed twice');
  ok(/Undo/.test(h), 'a manager (wt.reopen) gets Undo');
  run("hasPermission = function(k){ return k !== 'wt.reopen'; }; wtRenderConfirmView()");
  ok(!/>Undo</.test(main.innerHTML) && /🔒 Locked/.test(main.innerHTML), 'a lead without reopen sees "Locked" — same rule as the server');
  ok(/✓ 101 · Item 1/.test(main.innerHTML), 'it stays put while you stay on the Confirm screen');
  // the real way back in: Back draws the project screen, then the Confirm button calls wtNav('confirm'), which sets
  // WT.view = 'confirm' BEFORE drawing (r690's first try checked WT.view, so this never reset — caught live)
  main.innerHTML = '<div>project screen</div>';
  run("hasPermission = function(){ return true; }; WT.view = 'confirm'; wtRenderConfirmView()");
  ok(!/Item 1/.test(main.innerHTML.split('Confirmed today')[0]) && /Confirmed today · 2/.test(main.innerHTML), 'leave and come back (WT.view already "confirm"): it has moved into "Confirmed today"');

  // ── the office card's numbers say what they are (Joe: "39 what?")
  run("WT.data.p1.lastAck = null; wtRenderConfirmView()");
  ok(/items confirmed/.test(main.innerHTML), 'the office card says "items confirmed" under each count');

  // ── shipped wiring
  const idx = R('index.html'), sw = R('sw.js');
  ok(/body\.dark-mode \.wt-tech-chip\[aria-pressed="false"\]/.test(idx), 'dark mode styles the unpressed buttons');
  ok(/body\.dark-mode \.wt-confirmed-row\{/.test(idx), 'dark mode colours the green confirmed lines');
  ok(/worktracking\.js\?v=(r69\d|r7\d\d)/.test(idx) && /APP_BUILD = 'v9 · (r69\d|r7\d\d)'/.test(idx) && /SHELL_VERSION = '(r69\d|r7\d\d)'/.test(sw), 'build r690: worktracking.js token, APP_BUILD and SHELL_VERSION bumped');

  console.log(`\nwt_confirm_by_tech_r690: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
