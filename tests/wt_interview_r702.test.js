// r702 (first zipped as r701; the live r701 is Eric's fixes) — Job setup interview (Joe 12/27 #13): a few questions that fill in the SAME draft the full builder edits.
// Runs the REAL js/worktracking.js + js/wtbuilder.js in one sandbox.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r702 Job setup interview');
const store = {};
const main = { innerHTML:'', offsetParent:{} };
const el = () => ({ style:{}, classList:{ add(){}, remove(){} }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; } });
let created = 0, confirms = [];
const sb = { DB:{ settings:{}, workOrders:[{ id:'wo-1', woNumber:'WO-1001', customerName:'Hawthorne Residential / Eagle Landing', description:'Phase 2 cabling', scheduledDate:'2027-01-10' }], quotes:[], wtProjects:[] },
  console, setTimeout:(f)=>{ return 0; }, clearTimeout(){}, setInterval: () => 0, clearInterval(){}, JSON, Math, Date, Promise,
  localStorage:{ getItem:k => store[k] ?? null, setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; } },
  document:{ getElementById(id){ return id === 'wt-main' ? main : null; }, querySelectorAll(){ return []; }, querySelector(){ return null; }, addEventListener(){}, createElement: el, head:el(), body:el() },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'), saveDB(){}, showToast(){}, hasPermission(){ return true; }, logTimeEvent(){},
  showConfirm: (m) => { confirms.push(m); return Promise.resolve(false); }, fetch: () => Promise.resolve({ ok:false }), scrollTo(){}, innerWidth: 1200 };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
vm.runInContext(R('js/wtbuilder.js'), sb, { filename:'wtbuilder.js' });
const run = c => vm.runInContext(c, sb);
run(`wtCreateProject = async function(){ globalThis.__created = (globalThis.__created||0) + 1; globalThis.__createdPlan = wtPlanSummary(); };
     wtWizLoadDraft = function(){ return null; }; wtWizClearDraft = function(){}; goPage = function(){};`);

(async () => {
  // ── opens on a fresh job
  await run('wtOpenBuilder()');
  ok(/data-jb-iv="wo"/.test(main.innerHTML) && /1 of 8/.test(main.innerHTML), 'a fresh job opens on question 1 of 8 (work order)');
  ok(/id="jbiv-next"[^>]*disabled/.test(main.innerHTML), 'Next is off until a work order is picked (required)');
  ok(/Skip — I'll fill in the full page/.test(main.innerHTML) && /Always start on the full page/.test(main.innerHTML), 'Skip and "Always start on the full page" are offered');

  // ── 1 work order
  run(`wtIvPickWO('wo-1')`);
  ok(run('_wiz.proj.jobId') === 'wo-1' && run('_wiz.proj.name') === 'Eagle Landing — Phase 2 cabling' && run('_wiz.proj.startDate') === '2027-01-10', 'picking the WO fills name, customer, start (the page\'s own wtJbPickWO)');
  ok(!/id="jbiv-next"[^>]*disabled/.test(main.innerHTML) && /WO-1001/.test(main.innerHTML), 'WO shown; Next turns on');
  run('wtIvNext()');
  // ── 2 kind
  ok(/data-jb-iv="kind"/.test(main.innerHTML), 'question 2: kind of job');
  run(`wtIvSetKind('apartments')`);
  // ── 3 buildings
  ok(/data-jb-iv="bldg"/.test(main.innerHTML), 'picking the kind goes straight on');
  ok(run('_wiz.buildings[0].name') === 'Main Building' && run('_wiz.proj.structureType') === 'single' && /Main Building — you can rename/.test(main.innerHTML), 'one building is "Main Building" from the start (was "Building A")');
  run('wtIvSetBuildings(2)');
  ok(run('_wiz.buildings.length') === 2 && run("_wiz.buildings.map(function(b){return b.name}).join('|')") === 'Building A|Building B' && run('_wiz.proj.structureType') === 'multi', '2 buildings: Building A, Building B (multi)');
  run('wtIvNext()');
  // ── 4 floors & units
  ok(/data-jb-iv="floors"/.test(main.innerHTML) && /id="jbiv-next"[^>]*disabled/.test(main.innerHTML), 'floors: Next off until units per floor is set');
  run(`wtIvPlan('floorFrom','1'); wtIvPlan('floorTo','3'); wtIvPlan('perFloor','6');`);
  ok(run('_wiz.buildings[0].floors.length') === 3 && run('_wiz.buildings[1].floors.length') === 3 && run('_wiz.buildings[1].floors[2].rooms[5].number') === '306', 'every building gets floors 1–3 × 6 units (101…306)');
  ok(run('wtPlanSummary().units') === 36, '36 units in all (the page\'s own summary)');
  ok(/^Each building: 18 units/.test(run('_wtIvRangeLine()')), 'the line says "Each building:" when there are several');
  run('wtIvNext()');
  // ── 5 unit types
  ok(/data-jb-iv="types"/.test(main.innerHTML) && /Mixed/.test(main.innerHTML), 'unit types: each company type + Mixed');
  const firstType = run('wtUnitTypesList()[0].id');
  run(`wtIvSetType(${JSON.stringify(firstType)})`);
  ok(run('wtPlanSummary().untyped') === 0 && run(`wtPlanSummary().byType[${JSON.stringify(firstType)}]`) === 36, 'one type for all → all 36 units typed');
  ok(new RegExp('All 36 units are ' + firstType).test(main.innerHTML), 'says so');
  run('wtIvNext()');
  // ── 6 systems
  ok(/data-jb-iv="sys"/.test(main.innerHTML), 'systems question');
  const sys0 = run('wtGetSystems()[0].id'), had = run(`(_wiz.proj.systems||[]).indexOf(${JSON.stringify(sys0)}) >= 0`);
  run(`wtIvToggleSystem(${JSON.stringify(sys0)})`);
  ok(run(`(_wiz.proj.systems||[]).indexOf(${JSON.stringify(sys0)}) >= 0`) === !had, 'a system toggles in the same list the page uses');
  run(`wtIvToggleSystem(${JSON.stringify(sys0)})`);
  run('wtIvNext()');
  // ── 7 dates
  ok(/data-jb-iv="dates"/.test(main.innerHTML) && /All optional/.test(main.innerHTML), 'dates and hours: optional');
  run(`wtIvSetField('targetDate','2027-03-01'); wtIvSetField('budgetHours','120')`);
  ok(run('_wiz.proj.targetDate') === '2027-03-01' && run('_wiz.proj.budgetHours') === 120, 'target + budget hours land as the page stores them (hours → number)');
  run(`wtIvSetField('budgetHours','')`);
  ok(run('_wiz.proj.budgetHours') === null, 'blank budget hours is fine (null)');
  run('wtIvNext()');
  // ── 8 review = page summary, Create = page Create
  const sum = run('wtPlanSummary()');
  ok(/data-jb-iv="review"/.test(main.innerHTML) && new RegExp('Create project — ' + sum.items + ' items').test(main.innerHTML), 'review shows the page\'s count: Create project — ' + sum.items + ' items');
  ok(/✓ Ready to create/.test(main.innerHTML), 'nothing missing → Ready');
  await run('wtIvCreate()');
  ok(run('globalThis.__created') === 1 && run('globalThis.__createdPlan.items') === sum.items, 'Create runs the page\'s own Create with the same plan (rule 232)');

  // ── skip mid-way keeps answers
  store['wtIvSkip'] = undefined; delete store['wtIvSkip'];
  await run('wtOpenBuilder()');
  run(`wtIvPickWO('wo-1'); wtIvNext(); wtIvSetKind('apartments'); wtIvSetBuildings(1); wtIvNext(); wtIvPlan('perFloor','4');`);
  run('wtIvToPage()');
  ok(/class="jb"/.test(main.innerHTML) && !/data-jb-iv=/.test(main.innerHTML) && /↺ Step-by-step/.test(main.innerHTML), 'Skip → the full page, with "↺ Step-by-step" to come back');
  ok(run('_wiz.proj.jobId') === 'wo-1' && run('_wiz.buildings[0].floors[0].rooms.length') === 4 && run('_wiz.buildings[0].name') === 'Main Building', 'the page has what was answered (WO, 1 building "Main Building", 4 per floor)');
  run('wtIvStart(1)');
  ok(/data-jb-iv="wo"/.test(main.innerHTML) && /WO-1001/.test(main.innerHTML), '↺ Step-by-step reopens with the answers still there');

  // ── review with missing things sends to the full page
  run(`wtIvSetType(''); _iv.step = 8; wtIvRender();`);
  ok(/still need a type|Give the units a type/.test(main.innerHTML) && /Finish on the full page/.test(main.innerHTML) && !/Create project —/.test(main.innerHTML), 'untyped units → no Create on the review, "Finish on the full page"');

  // ── "always full page" choice; from a work order's button
  run('wtIvSetSkipPref(true)');
  await run('wtOpenBuilder()');
  ok(!/data-jb-iv=/.test(main.innerHTML) && /class="jb"/.test(main.innerHTML), '"Always start on the full page" → opens the full page');
  run('wtIvSetSkipPref(false)');
  await run("wtOpenBuilder('wo-1')");
  ok(/data-jb-iv="kind"/.test(main.innerHTML) && run('_wiz.proj.jobId') === 'wo-1', 'from a work order\'s button: starts at question 2 with the WO picked');

  // ── resume a draft → no interview
  run(`wtWizLoadDraft = function(){ return { proj:{ name:'Old job', shape:'apartments', systems:[] }, buildings:[{ id:'b1', name:'Main Building', floors:[{ id:'f1', floorNum:1, name:'Floor 1', rooms:[{ id:'r1', number:'101', unitType:'' }] }], plan:{ floorFrom:1, floorTo:1, perFloor:1, style:'floor', prefix:'' } }] }; };
       showConfirm = function(){ return Promise.resolve(true); };`);
  await run('wtOpenBuilder()');
  ok(!/data-jb-iv=/.test(main.innerHTML) && run('_wiz.proj.name') === 'Old job', 'resuming a draft opens the full page (they\'re mid-way)');
  run(`wtWizLoadDraft = function(){ return null; };`);

  // ── commercial path
  await run('wtOpenBuilder()');
  run(`wtIvPickWO('wo-1'); wtIvNext(); wtIvSetKind('commercial'); wtIvSetBuildings(1); wtIvNext(); wtIvPlan('floorFrom','1'); wtIvPlan('floorTo','2'); wtIvSetAreas(3);`);
  ok(run('_wiz.buildings[0].floors.length') === 2 && run('_wiz.buildings[0].floors[1].rooms.length') === 3 && run('_wiz.buildings[0].floors[1].rooms[2].number') === 'Area 3', 'commercial: floors 1–2 × 3 areas named "Area 1…3"');
  run(`_wiz.buildings[0].floors[0].rooms[0].number='Conference'; wtIvSetAreas(2);`);
  ok(run('_wiz.buildings[0].floors[0].rooms[0].number') === 'Conference' && run('_wiz.buildings[0].floors[0].rooms.length') === 2, 'changing the count keeps names already typed');
  run('wtIvNext()');
  ok(/data-jb-iv="types"/.test(main.innerHTML) && /What will you count in each area/.test(main.innerHTML), 'commercial question 5: which items to count');
  const c0 = run('wtGetCatalog()[0].id'), had0 = run(`wtWizAreaCols().indexOf(${JSON.stringify(c0)}) >= 0`);
  run(`wtIvToggleCol(${JSON.stringify(c0)})`);
  ok(run(`wtWizAreaCols().indexOf(${JSON.stringify(c0)}) >= 0`) === !had0, 'an item toggles in the page\'s own column list');
  run(`_wiz.buildings[0].floors[0].rooms[0].counts = {}; _wiz.buildings[0].floors[0].rooms[0].counts[${JSON.stringify(c0)}] = 2; _iv.step = 8; wtIvRender();`);
  ok(/3 areas have no item counts/.test(main.innerHTML) && /Create project — 2 items/.test(main.innerHTML), 'commercial review with some counts: can create, and says which areas still have none (same as the page)');
  run(`_wiz.buildings[0].floors[0].rooms[0].counts = {};`);
  run('_iv.step = 8; wtIvRender();');
  ok(/Type how many of each item/.test(main.innerHTML) && /Finish on the full page/.test(main.innerHTML), 'commercial review with no counts → finish counts on the full page');

  // ── wiring
  const src = R('js/wtbuilder.js'), idx = R('index.html'), sw = R('sw.js');
  ok(/if \(_fresh && !wtIvSkipPref\(\)\) wtIvStart\(woId \? 2 : 1\); else wtRenderBuilder\(\);/.test(src), 'open: interview on a fresh job only');
  ok(!/TCSS|Total Communications/.test(src.slice(src.indexOf('JOB SETUP INTERVIEW'), src.indexOf('function _wtIvStyles'))), 'no company-specific words in the interview code (rule 7)');
  ok(/\.jbiv-pref input\{width:18px;height:18px;min-height:0/.test(src) && /\.jbiv-nav \.btn:disabled\{opacity:\.4/.test(src), 'the checkbox is checkbox-sized; a disabled Next looks disabled');
  ok(/body\.dark-mode \.jb-pill\.on\{background:#1565c0/.test(src), 'dark mode: the picked pill shows as picked');
  ok(/body\.dark-mode \.jbiv-card/.test(src) && /@media \(max-width:700px\)\{\.jbiv-card/.test(src), 'dark mode + phone rules');
  ok(/wtbuilder\.js\?v=r7\d\d/.test(idx) && /APP_BUILD = 'v9 · r7(0[2-9]|[1-9]\d)'/.test(idx) && /SHELL_VERSION = 'r7(0[2-9]|[1-9]\d)'/.test(sw), 'build r702+ bumped');
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✗ crashed: ' + (e && e.stack || e)); process.exit(1); });
