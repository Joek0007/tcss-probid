// r687 — fixes found by clicking every line of the Job Builder reach list (rule 233). Runs the REAL builder code
// where it can (drag fill, next unit number, finger drag, catalog/template rules) and checks the wiring of the rest
// (dialog on top, row ✕ is not a close, WO link list, dark-mode dialog text, the settings guard file).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

const store = {}, listeners = {};
const el = () => ({ style:{ setProperty(){}, removeProperty(){} }, classList:{ add(){}, remove(){} }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; } });
let confirmMsg = '', confirmAnswer = true, toasts = [];
const sb = { DB:{ settings:{}, workOrders:[], quotes:[] }, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){}, JSON, Math, Date, Promise,
  localStorage:{ getItem:k => store[k] ?? null, setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; } },
  document:{ getElementById(){ return null; }, querySelectorAll(){ return []; }, addEventListener(t, f){ (listeners[t] = listeners[t] || []).push(f); }, createElement: el, head:el(), body:el(), elementFromPoint(){ return null; } },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s), saveDB(){}, showToast(m){ toasts.push(String(m)); }, hasPermission(){ return true; }, logTimeEvent(){},
  showConfirm(m){ confirmMsg = String(m); return Promise.resolve(confirmAnswer); }, fetch: () => Promise.resolve({ ok:false }) };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
vm.runInContext(R('js/wtbuilder.js'), sb, { filename:'wtbuilder.js' });
const run = code => vm.runInContext(code, sb);
run("wtJbRefresh = function(){}; wtWizSaveDraft = function(){}; wtSaveStandards = function(){ return Promise.resolve(true); };");

(async () => {
  // ── a quick mouse drag skipped units (202 left blank between 201 and 204)
  run("_wiz = _wtBlankWiz(); _wiz.buildings=[wtNewBuilding(0)]; var B=_wiz.buildings[0]; B.plan={floorFrom:1,floorTo:2,perFloor:6,style:'floor',prefix:''}; wtApplyPlan(B); _jb.paint='2BR';");
  run("wtJbUnitDown(null,0,1,0); wtJbUnitOver(0,1,3); _jb.painting=false;");
  ok(run("B.floors[1].rooms.slice(0,4).map(function(r){return r.unitType}).join(',')") === '2BR,2BR,2BR,2BR', 'drag 201 → 204 fills 202 and 203 too');
  ok(run("B.floors[1].rooms[4].unitType") === '', 'and stops at 204');
  run("_jb.painting=true; _jb.last=[0,0,0]; wtJbUnitOver(0,1,5); _jb.painting=false;");
  ok(run("B.floors[0].rooms[1].unitType") === '', 'no fill across floors (the gap is only filled on the same floor)');

  // ── + unit after a renamed "306A" made "306A-2"
  run("B.plan={floorFrom:3,floorTo:3,perFloor:6,style:'floor',prefix:''}; wtApplyPlan(B); var F3=B.floors[0]; F3.rooms[5].number='306A';");
  run("wtJbAddUnit(0,0);");
  ok(run("F3.rooms[F3.rooms.length-1].number") === '306', '+ unit after 301…305, 306A → 306 (the free number, not "306A-2")');
  run("wtJbAddUnit(0,0);");
  ok(run("F3.rooms[F3.rooms.length-1].number") === '307', 'again → 307');
  run("F3.rooms=[{number:'A-09'}]; wtJbAddUnit(0,0);");
  ok(run("F3.rooms[1].number") === 'A-10', 'keeps the prefix and zero padding (A-09 → A-10)');

  // ── finger drag on a phone
  const fire = (type, x, y) => { let prevented = false; const e = { touches: type === 'touchend' ? [] : [{ clientX:x, clientY:y }], cancelable:true, preventDefault(){ prevented = true; } };
    (listeners[type] || []).forEach(f => f(e)); return prevented; };
  run("B.plan={floorFrom:1,floorTo:1,perFloor:4,style:'floor',prefix:''}; wtApplyPlan(B); B.floors[0].rooms.forEach(function(r){r.unitType='';}); _jb.paint='1BR';");
  // units sit at x = 10, 70, 130, 190
  sb.document.elementFromPoint = (x) => { const i = Math.floor(x / 60); return i >= 0 && i < 4 ? { closest(){ return { id:'jbu_0_0_' + i }; } } : null; };
  run("wtJbTouchStart({touches:[{clientX:10,clientY:50}]},0,0,0);");
  const p1 = fire('touchmove', 40, 51); fire('touchmove', 130, 52); fire('touchmove', 200, 50); fire('touchend', 200, 50);
  ok(run("B.floors[0].rooms.map(function(r){return r.unitType}).join(',')") === '1BR,1BR,1BR,1BR', 'sideways finger drag paints every unit it crosses');
  ok(p1 === true, 'and stops the page from scrolling sideways while painting');
  ok(run("_jb.painting") === false && run("_jb.touch") === null, 'lifting the finger ends the paint');
  run("B.floors[0].rooms.forEach(function(r){r.unitType='';}); wtJbTouchStart({touches:[{clientX:10,clientY:50}]},0,0,0);");
  const pv = fire('touchmove', 12, 70); fire('touchmove', 14, 120); fire('touchend', 14, 120);
  ok(run("B.floors[0].rooms.map(function(r){return r.unitType||'-'}).join(',')") === '-,-,-,-' && pv === false, 'an up/down swipe paints nothing and still scrolls');
  const bsrc = R('js/wtbuilder.js');
  ok(/ontouchstart="wtJbTouchStart\(event,/.test(bsrc) && /\.jb-u\{[^}]*touch-action:pan-y/.test(bsrc), 'unit chips start the touch and allow only vertical panning');
  ok(/update the chip in place/.test(bsrc) && /iEl\.textContent = r\.unitType \|\| '—'/.test(bsrc), 'painting updates the chip in place (replacing it cut off a finger drag)');

  // ── builder warnings, building names, resume wording
  run("_wiz = _wtBlankWiz(); _wiz.proj.startDate='2027-02-01'; _wiz.proj.targetDate='2027-01-15';");
  ok(/Target finish is before the start date/.test(bsrc) && /\['need', 'Target finish is before the start date', 'jb-target'\]/.test(bsrc), 'target before start is a must-fix warning');
  ok(/Main Building/.test(bsrc) && /Building A/.test(bsrc), 'switching to more than one building renames "Main Building" to Building A');
  ok(!/'your unfinished job'/.test(bsrc) && /the job you started/.test(bsrc), 'resume question no longer quotes a fake name');

  // ── catalog: cable types with no count, delete takes the item off templates too
  ok(/if \(!cnt && cables\.length\) cnt = cables\.length;/.test(R('js/worktracking.js')), 'cable types typed with no count → count them ("No cable (Cat6)" can\'t happen)');
  run("DB.wtRoomTemplates = JSON.parse(JSON.stringify(WT_DEFAULT_TEMPLATES)); DB.wtItemCatalog = JSON.parse(JSON.stringify(WT_DEFAULT_CATALOG));");
  const usesBefore = run("wtGetTemplates().filter(function(t){ return t.areas.some(function(a){ return a.items.some(function(i){ return i.catalog_id==='itm_07'; }); }); }).length");
  confirmAnswer = false; await run("wtDeleteCatalogItem('itm_07')");
  ok(usesBefore > 0 && /room template/.test(confirmMsg) && /Studio/.test(confirmMsg), 'removing a catalog item names the templates that use it (' + usesBefore + ')');
  ok(run("!!wtCatalogItem('itm_07')"), 'Cancel keeps it');
  confirmAnswer = true; await run("wtDeleteCatalogItem('itm_07')");
  ok(!run("!!wtCatalogItem('itm_07')") && run("wtGetTemplates().filter(function(t){ return t.areas.some(function(a){ return a.items.some(function(i){ return i.catalog_id==='itm_07'; }); }); }).length") === 0, 'Remove takes it out of the catalog AND those templates');
  run("DB.wtRoomTemplates = JSON.parse(JSON.stringify(WT_DEFAULT_TEMPLATES));");
  confirmAnswer = false; await run("wtDeleteTemplate('tpl_2br')");
  ok(/"2BR — Standard" \(2BR\)/.test(confirmMsg), 'deleting a template names it and its unit code');
  run("_wtTe=null;");
  ok(/unit_type:'', areas:\[\] \};/.test(R('js/worktracking.js')), 'a new template starts with a blank unit code (2BR was always refused as taken)');

  // ── wiring checks for the rest
  const core = R('js/core.js'), q = R('js/quotes.js'), uns = R('js/unsaved.js'), wo = R('js/workorders.js'), idx = R('index.html');
  ok(/function _dialogOnTop\(el\)/.test(core) && (core.match(/_dialogOnTop\(el\);/g) || []).length >= 2, 'confirm and prompt are lifted above any open window');
  ok(/z<100000/.test(q) && /Math\.min\(maxZ, ?99980\)/.test(q), 'a window opened while a dialog is up stays under the dialog');
  const m = uns.match(/function isDismiss\(btn, ov\)\{([\s\S]*?)\n  \}/);
  const isDismiss = new Function('btn','ov', m[1]);
  const mk = (t, oc, head) => ({ textContent:t, getAttribute:() => oc, closest: s => head && s === '.modal-head' ? {} : null, classList:{ contains:() => false } });
  ok(isDismiss(mk('✕', "wtTeRemoveItem(0,1)", false)) === false, 'a row ✕ (remove item) is NOT a close — no "unsaved changes?" prompt');
  ok(isDismiss(mk('✕', "document.getElementById('wt-te-modal').remove()", true)) === true, 'the title-bar ✕ still is');
  ok(isDismiss(mk('✕', "", true)) === true, 'any ✕ in the title bar is a close');
  ok(/p\.work_order_id === woId/.test(wo) && /already linked to another work order/.test(wo), 'WO "Link Selected Project" lists only free projects and refuses one linked elsewhere');
  ok(/customer_name \|\| p\.customerName/.test(wo), 'and shows each project\'s customer');
  ok(/body\.dark-mode \.modal-head h3/.test(idx) && /body\.dark-mode \.app-dlg-msg/.test(idx) && (core.match(/class="app-dlg-msg"/g) || []).length === 3, 'dark mode: window titles and confirm/prompt/choice text are light');
  const att = R('tests/security/attack_tests.pgsql');
  ok(/merge_company_settings_paths\('\[\{"path":\["wtStandardsJSON"\],"value":"zz-attack-std"\}\]'/.test(att), 'attack test saves the standards for real and checks the value stayed');

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
