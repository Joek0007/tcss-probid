// r684 Job Builder — runs the REAL plan code (js/worktracking.js + js/wtbuilder.js in one sandbox): the count the
// builder shows is the count Create makes, unit numbering, keep-types-on-resize, systems filter, clean WO names,
// company standards read from the server setting, and wiring (entry points, script tag, allowlist line).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

const store = {};
const el = () => ({ style:{}, classList:{ add(){}, remove(){} }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; } });
const sb = { DB:{ settings:{}, workOrders:[], quotes:[] }, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){}, JSON, Math, Date, Promise,
  localStorage:{ getItem:k => store[k] ?? null, setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; } },
  document:{ getElementById(){ return null; }, querySelectorAll(){ return []; }, addEventListener(){}, createElement: el, head:el(), body:el() },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s), saveDB(){}, showToast(){}, hasPermission(){ return true; }, logTimeEvent(){}, fetch: () => Promise.resolve({ ok:false }) };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
vm.runInContext(R('js/wtbuilder.js'), sb, { filename:'wtbuilder.js' });
const run = code => vm.runInContext(code, sb);

// ── numbering
ok(run("wtUnitNumber({style:'floor',perFloor:12,prefix:''},3,7)") === '307', 'floor 3, unit 7 → 307');
ok(run("wtUnitNumber({style:'floor',perFloor:120,prefix:''},2,5)") === '2005', '100+ units per floor → 3-digit unit part (2005)');
ok(run("wtUnitNumber({style:'plain',perFloor:12,prefix:'B-'},2,15)") === 'B-15', 'plain numbers with a prefix');

// ── a 3-floor, 8-per-floor building
run("_wiz = _wtBlankWiz(); _wiz.buildings=[wtNewBuilding(0)]; var B=_wiz.buildings[0]; B.plan={floorFrom:1,floorTo:3,perFloor:8,style:'floor',prefix:''}; wtApplyPlan(B);");
ok(run("B.floors.length") === 3 && run("B.floors[0].rooms.length") === 8, 'plan makes 3 floors × 8 units');
ok(run("B.floors[2].rooms[0].number+','+B.floors[2].rooms[7].number") === '301,308', 'top floor numbered 301–308');
ok(run("wtPlanSummary().untyped") === 24, 'all 24 start with no type (nothing made by accident)');
run("B.floors[0].rooms.forEach(function(r){ r.unitType='1BR'; }); B.floors[1].rooms[3].unitType='2BR';");
run("B.plan.perFloor=10; wtApplyPlan(B);");
ok(run("B.floors[0].rooms[0].unitType") === '1BR' && run("B.floors[1].rooms[3].unitType") === '2BR', 'changing units per floor keeps each number\'s type');
ok(run("B.floors[0].rooms.length") === 10 && run("B.floors[0].rooms[9].unitType") === '', 'new units 109/110 come in with no type');

// ── preview count === create count (systems filter included — the old review ignored it)
const tplCount = (t, sys) => run("wtPlanRoomItems({unitType:'" + t + "'},'apartments'," + JSON.stringify(sys) + ").length");
const all = tplCount('1BR', []);
const sw = tplCount('1BR', ['structured_wiring']);
ok(all > 0 && sw > 0 && sw < all, '1BR: picking only Structured Wiring makes fewer items (' + sw + ' of ' + all + ')');
const s = run("JSON.stringify(wtPlanSummary())"), sum = JSON.parse(s);
run("var _cnt=0; _wiz.buildings.forEach(function(b){ b.floors.forEach(function(f){ f.rooms.forEach(function(r){ _cnt+=wtPlanRoomItems(r,'apartments',_wiz.proj.systems).length; }); }); });");
ok(sum.items === run("_cnt"), 'summary item total equals what Create\'s loop makes (' + sum.items + ')');
ok(sum.byType['1BR'] === 8 && sum.byType['2BR'] === 1, 'unit types counted per type');
ok(run("wtItemFitsSystemsStd('my_custom_type',['wireless_ap'])") === true, 'an item kind no system claims is always made (company\'s own items)');

// ── commercial
run("_wiz.proj.shape='commercial'; _wiz.buildings=[wtNewBuilding(0)]; var F=_wiz.buildings[0].floors[0]; F.rooms=[{number:'Conf',counts:{itm_01:3}},{number:'',counts:{}}];");
const csum = run("JSON.stringify(wtPlanSummary())"), cs = JSON.parse(csum);
ok(cs.items === 3 && cs.emptyAreas === 1, 'commercial: counts make items; an area with no counts is flagged');
ok(run("wtPlanRoomItems(F.rooms[0],'commercial',[])[2].name").indexOf('#3 — Conf') > 0, 'commercial item names: “… #3 — Conf”');

// ── clean names from a work order (r683 walk: <p> tags went into the name)
ok(run("wtNameFromWO({customerName:'Hawthorne Residential / Eagle Landing', description:'<p>Phase 2 &amp; clubhouse</p>'})") === 'Eagle Landing — Phase 2 & clubhouse', 'WO name: site part + description, HTML stripped');
ok(run("wtNameFromWO({customerName:'Acme', description:''})") === 'Acme', 'WO with no description → customer');

// ── company standards come from the server setting
run("DB.settings.wtStandardsJSON = JSON.stringify({v:1, catalog:[{id:'c1',name:'Drop',item_type:'outlet',category:'data'}], templates:[{id:'t1',name:'Loft',unit_type:'LOFT',areas:[{name:'Main',items:[{catalog_id:'c1',qty:2}]}]}], systems:[{id:'s1',label:'Data',item_types:['outlet']}], buildingTypes:[{id:'bt1',label:'Tower'}]});");
ok(run("wtGetTemplates()[0].unit_type") === 'LOFT' && run("wtGetCatalog()[0].id") === 'c1', 'unit types and items come from the server copy');
ok(run("wtGetSystems()[0].id") === 's1' && run("wtGetBuildingTypes()[0].label") === 'Tower', 'systems and building types too');
ok(run("wtPlanRoomItems({unitType:'LOFT'},'apartments',['s1']).length") === 2, 'a server-defined type makes its items');
ok(run("wtItemFitsSystems('outlet',['s1'])") === true && run("wtItemFitsSystems('outlet',['zz'])") === false, 'old filter now uses the company systems list');

// ── wiring
const wt = R('js/worktracking.js'), wo = R('js/workorders.js'), ix = R('index.html'), sw2 = R('sw.js');
ok(/openNewProjectWizard\(\) \{\n  if \(typeof wtOpenBuilder/.test(wt), '+ New Project opens the builder');
ok(/wtOpenBuilder\(wo\.id\)/.test(wo), 'the work order button opens the builder started from that WO');
ok(/case 'builder':/.test(wt) && /WT\.view === 'builder' \|\| !_wtPageShowing/.test(wt), 'builder view wired; background refresh leaves it alone');
ok(/wtNextStepsCard\(p\)/.test(wt), 'Next steps card on the new project dashboard');
ok(/wtPlanRoomItems\(_pr,/.test(wt), 'Create makes items with the same plan function as the preview');
ok(/_wtCreating/.test(wt) && /from\('wt_projects'\)\.delete\(\)\.eq\('id', _half\)/.test(wt), 'a failed create removes the half-made project');
ok(/js\/wtbuilder\.js\?v=(r6(8[4-9]|9\d)|r7\d\d)/.test(ix) && /APP_BUILD = 'v9 · (r6(8[4-9]|9\d)|r7\d\d)'/.test(ix) && /SHELL_VERSION = '(r6(8[4-9]|9\d)|r7\d\d)'/.test(sw2), 'script tag + build numbers');
ok(!/document\.getElementById\('wt-wizard-modal'\)\.remove\(\)/.test(wt), 'no crash removing a pop-up that isn\'t there');

// ── found on the real r684 build (12/27 2 AM)
ok(!/onclick="wtTeAddItem\('\+ai\+',\\''\+catOptions/.test(wt) && !/wtTeAddArea\(\\''\+escHtml\(catOptions\)/.test(wt), 'template editor: no HTML list inside an onclick (it showed a raw list and a broken + Add Item)');
ok(/if \(parts\.indexOf\('contents'\) < 0\) set\('jb-contents'/.test(R('js/wtbuilder.js')), 'section 4 redraws with the preview ("Make all" left it empty)');
ok(/two templates may not share it/.test(wt) && /function wtUnitTypeNames/.test(wt), 'unit type codes come from the company templates and must be unique');

console.log(`\nwtbuilder r684: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
