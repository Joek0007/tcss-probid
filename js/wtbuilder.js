// r684 — Work Tracking JOB BUILDER (MAP-r684). One page that builds the job as you type, replacing the 5-step pop-up:
//  1 The job (start from a work order) · 2 Buildings & floors (units made as you type) · 3 Unit types (paint) / areas
//  4 What gets installed (systems + what each unit type holds) — and on the right, "Your job": exact counts from the SAME
//  plan function Create uses, warnings with fixes, and Create. Company standards (unit types, items, systems, building
//  types) are saved on the server for everyone (company setting wtStandardsJSON), never only on one device.
// State stays in the existing _wiz object (same shape as the old wizard's drafts, so a draft resumes here).
'use strict';

// ─── COMPANY STANDARDS (server) ──────────────────────────────────────────────────────────────────────────────────
var WT_DEFAULT_SYSTEMS = [
  { id:'structured_wiring',   label:'Structured Wiring',    icon:'🔌', desc:'Data & coax outlets, panels',  item_types:['outlet','tv_drop','panel','backbone_cat6'] },
  { id:'wireless_ap',         label:'Wireless APs',         icon:'📡', desc:'PoE access points',            item_types:['ap'] },
  { id:'access_control',      label:'Access Control',       icon:'🚪', desc:'Readers, strikes, controllers', item_types:['door_controller'] },
  { id:'deadbolts',           label:'Electronic Deadbolts', icon:'🔐', desc:'Unit door deadbolts',          item_types:['deadbolt'] },
  { id:'fiber_interbuilding', label:'Fiber Backbone',       icon:'🔗', desc:'Building-to-building fiber',   item_types:['fiber_run'] },
  { id:'clubhouse_av',        label:'Audio / Video',        icon:'🔊', desc:'Speakers, control pads, TV',   item_types:['speaker','control_pad','tv_drop'] },
  { id:'perimeter_cameras',   label:'Cameras',              icon:'📷', desc:'IP cameras',                   item_types:['camera'] }
];
var _wtStdApplied = null;   // the wtStandardsJSON string last copied into DB.* (so an edit in progress isn't overwritten)

function wtStdRaw(){ return (typeof DB !== 'undefined' && DB.settings && typeof DB.settings.wtStandardsJSON === 'string' && DB.settings.wtStandardsJSON) ? DB.settings.wtStandardsJSON : ''; }
function wtStd(){ var s = wtStdRaw(); if (!s) return null; try { var o = JSON.parse(s); return (o && typeof o === 'object') ? o : null; } catch(e){ return null; } }
// Copy the server standards into the working lists whenever the server copy changed (a download or another person's save)
function wtStdApply(){
  var raw = wtStdRaw();
  if (!raw || raw === _wtStdApplied) return;
  var o = wtStd(); _wtStdApplied = raw; if (!o) return;
  if (Array.isArray(o.catalog) && o.catalog.length) DB.wtItemCatalog = JSON.parse(JSON.stringify(o.catalog));
  if (Array.isArray(o.templates) && o.templates.length) DB.wtRoomTemplates = JSON.parse(JSON.stringify(o.templates));
  if (Array.isArray(o.buildingTypes) && o.buildingTypes.length) DB.wtBuildingTypes = JSON.parse(JSON.stringify(o.buildingTypes));
  if (Array.isArray(o.systems) && o.systems.length) DB.wtSystems = JSON.parse(JSON.stringify(o.systems));
}
function wtGetSystems(){
  wtStdApply();
  if (!Array.isArray(DB.wtSystems) || !DB.wtSystems.length) DB.wtSystems = JSON.parse(JSON.stringify(WT_DEFAULT_SYSTEMS));
  return DB.wtSystems;
}
function wtCanEditStandards(){ return (typeof hasPermission !== 'function') || hasPermission('wt.create') || hasPermission('settings.company'); }
function _wtStdSnapshot(){
  return JSON.stringify({ v:1, catalog: wtGetCatalog(), templates: wtGetTemplates(), systems: wtGetSystems(), buildingTypes: wtGetBuildingTypes() });
}
// Save the company standards for everyone. Debounced (typing in an editor), says plainly whether the server took it.
var _wtStdSaveT = null;
function wtSaveStandards(opts){
  opts = opts || {};
  if (!wtCanEditStandards()) { if (typeof showToast === 'function') showToast('Only people who can create projects can change the company standards.', 'error'); return Promise.resolve(false); }
  clearTimeout(_wtStdSaveT);
  return new Promise(function(resolve){
    _wtStdSaveT = setTimeout(async function(){
      try {
        var s = _wtStdSnapshot();
        DB.settings = DB.settings || {};
        DB.settings.wtStandardsJSON = s; _wtStdApplied = s;
        if (typeof saveDB === 'function') saveDB();
        // Only this one setting is sent (never other unsaved Settings edits), and only once this session has the
        // company's current settings — otherwise an old copy on this device could overwrite newer standards (r676).
        if (typeof _sb === 'undefined' || !_sb) throw new Error('not connected');
        if (!window.__settingsBaseline) { if (typeof showToast === 'function') showToast('Not saved for everyone yet — company settings are still loading. Try again in a moment.', 'error', 8000); resolve(false); return; }
        var res = await _sb.rpc('merge_company_settings_paths', { p_sets: [{ path:['wtStandardsJSON'], value: s }], p_removes: [] });
        if (!res.error) { try { window.__settingsBaseline.wtStandardsJSON = s; } catch(e){} }
        if (res && res.error) {
          var m = String(res.error.message || res.error);
          if (typeof showToast === 'function') showToast('Not saved for everyone — ' + (/settings_not_allowed/.test(m) ? 'your login can\'t change company standards' : m), 'error', 9000);
          resolve(false); return;
        }
        if (!opts.quiet && typeof showToast === 'function') showToast('✓ Saved for everyone', 'success', 1800);
        resolve(true);
      } catch(e) { if (typeof showToast === 'function') showToast('Not saved for everyone — ' + (e && e.message || e), 'error', 9000); resolve(false); }
    }, opts.now ? 0 : 600);
  });
}
// One-time move: a device that customised the lists before r684 pushes them up when the server has none yet.
function wtStdMigrateOnce(){
  try {
    if (wtStdRaw() || !wtCanEditStandards() || typeof DB === 'undefined') return;
    if (localStorage.getItem('wtStdMigrated_' + (window.APP_ENV || '')) === '1') return;
    var same = function(a, b){ return JSON.stringify(a || null) === JSON.stringify(b || null); };
    var custom = (Array.isArray(DB.wtItemCatalog) && DB.wtItemCatalog.length && !same(DB.wtItemCatalog, WT_DEFAULT_CATALOG)) ||
                 (Array.isArray(DB.wtRoomTemplates) && DB.wtRoomTemplates.length && !same(DB.wtRoomTemplates, WT_DEFAULT_TEMPLATES));
    localStorage.setItem('wtStdMigrated_' + (window.APP_ENV || ''), '1');
    if (custom) wtSaveStandards({ now:true, quiet:true }).then(function(ok){ if (ok && typeof showToast === 'function') showToast('Your unit types and item list are now saved for everyone', 'success', 5000); });
  } catch(e) {}
}

// ─── THE PLAN (one function for preview AND create) ─────────────────────────────────────────────────────────────
function wtUnitTypesList(){   // every unit type = one template (company standard), in template order
  return wtGetTemplates().map(function(t, i){ return { id:t.unit_type, name:t.name, tpl:t, color:WT_TYPE_COLORS[i % WT_TYPE_COLORS.length] }; });
}
var WT_TYPE_COLORS = ['#7b1fa2','#1565c0','#2e7d32','#e65100','#c62828','#546e7a','#00838f','#6d4c41','#ad1457','#283593','#558b2f','#ef6c00'];
function wtTypeColor(typeId){ var u = wtUnitTypesList().find(function(x){ return x.id === typeId; }); return u ? u.color : '#90a4ae'; }
function wtTplFor(typeId){ return wtGetTemplates().find(function(t){ return t.unit_type === typeId; }) || null; }
function wtItemFitsSystemsStd(itemType, systems){
  if (!systems || !systems.length) return true;
  var claimed = false, ok = false;
  wtGetSystems().forEach(function(s){ if ((s.item_types || []).indexOf(itemType) >= 0) { claimed = true; if (systems.indexOf(s.id) >= 0) ok = true; } });
  return claimed ? ok : true;   // an item type no system claims (the company's own item) is never dropped
}
// The item rows ONE unit/area makes — used by the preview and by Create, so the count you see is the count you get
function wtPlanRoomItems(room, shape, systems){
  var out = [];
  if (shape === 'commercial') {
    var area = room.number || 'Area';
    Object.keys(room.counts || {}).forEach(function(cid){
      var n = parseInt(room.counts[cid], 10), ci = wtCatalogItem(cid);
      if (!ci || !(n > 0)) return;
      for (var q = 0; q < n; q++) out.push({ ci:ci, name: ci.name + (n > 1 ? ' #' + (q + 1) : '') + ' — ' + area });
    });
    return out;
  }
  if (!room.unitType) return out;
  var tpl = wtTplFor(room.unitType); if (!tpl) return out;
  (tpl.areas || []).forEach(function(a){
    (a.items || []).forEach(function(ai){
      var ci = wtCatalogItem(ai.catalog_id); if (!ci) return;
      if (!wtItemFitsSystemsStd(ci.item_type, systems)) return;
      var n = ai.qty || 1;
      for (var q = 0; q < n; q++) out.push({ ci:ci, name: ci.name + (n > 1 ? ' #' + (q + 1) : '') + ' — ' + a.name });
    });
  });
  return out;
}
function wtPlanSummary(w){
  w = w || _wiz;
  var shape = (w.proj && w.proj.shape) === 'commercial' ? 'commercial' : 'apartments', systems = (w.proj && w.proj.systems) || [];
  var s = { buildings:(w.buildings||[]).length, floors:0, units:0, untyped:0, emptyAreas:0, items:0, byItem:{}, byType:{} };
  (w.buildings || []).forEach(function(b){
    (b.floors || []).forEach(function(f){
      s.floors++;
      (f.rooms || []).forEach(function(r){
        s.units++;
        if (shape !== 'commercial') { if (!r.unitType) s.untyped++; else s.byType[r.unitType] = (s.byType[r.unitType] || 0) + 1; }
        var its = wtPlanRoomItems(r, shape, systems);
        if (shape === 'commercial' && !its.length) s.emptyAreas++;
        s.items += its.length;
        its.forEach(function(it){ s.byItem[it.ci.name] = (s.byItem[it.ci.name] || 0) + 1; });
      });
    });
  });
  return s;
}

// ─── LAYOUT → UNITS (apartments) ────────────────────────────────────────────────────────────────────────────────
// A building's plan: floors floorFrom..floorTo, perFloor units each, numbered floor×100 + n (101…), or plain 1…N.
function wtUnitNumber(plan, floorNum, n){
  var pre = plan.prefix || '';
  if (plan.style === 'plain') return pre + String(n);
  var digits = (plan.perFloor >= 100) ? 3 : 2;
  return pre + String(floorNum) + String(n).padStart(digits, '0');
}
function wtFloorLabel(n){ return n === 0 ? 'Ground' : (n < 0 ? 'Basement ' + (-n) : 'Floor ' + n); }
function wtApplyPlan(b){
  var p = b.plan; if (!p) return;
  var from = parseInt(p.floorFrom, 10), to = parseInt(p.floorTo, 10), per = parseInt(p.perFloor, 10);
  if (isNaN(from)) from = 1; if (isNaN(to) || to < from) to = from; if (to - from > 80) to = from + 80;
  if (isNaN(per) || per < 0) per = 0; if (per > 300) per = 300;
  var keep = {};   // number → unit type (a unit that keeps its number keeps its type)
  (b.floors || []).forEach(function(f){ (f.rooms || []).forEach(function(r){ if (r.unitType) keep[r.number] = r.unitType; }); });
  var old = {}; (b.floors || []).forEach(function(f){ old[f.floorNum] = f; });
  var floors = [], counter = 0;
  for (var fn = from; fn <= to; fn++) {
    var rooms = [];
    for (var n = 1; n <= per; n++) {
      counter++;
      var num = wtUnitNumber(p, fn, p.style === 'plain' ? counter : n);
      rooms.push({ id:'r_' + fn + '_' + n, number:num, unitType: keep[num] || p.defaultType || '' });
    }
    var of = old[fn];
    floors.push({ id: of ? of.id : 'f_' + fn + '_' + Date.now(), name: (of && of.name && of._named) ? of.name : wtFloorLabel(fn), _named: !!(of && of._named), floorNum: fn, rooms: rooms });
  }
  b.floors = floors;
}
function wtNewBuilding(i){
  var shape = (_wiz.proj && _wiz.proj.shape) || 'apartments';
  var b = { id:'b_' + Date.now() + '_' + i, name: (_wiz.proj.structureType === 'single' ? 'Main Building' : 'Building ' + String.fromCharCode(65 + (i % 26))), type: shape === 'commercial' ? 'office' : 'residential', floors:[],
            plan:{ floorFrom:1, floorTo:1, perFloor:0, style:'floor', prefix:'' } };
  if (shape === 'commercial') b.floors = [{ id:'f_1_' + Date.now(), name:'Floor 1', floorNum:1, rooms:[] }];
  else wtApplyPlan(b);
  return b;
}

// ─── OPEN / RESUME ──────────────────────────────────────────────────────────────────────────────────────────────
var _jb = { paint:'', narrow:false, painting:false, showAllItems:false };
function _wtBlankWiz(){
  return { step:1, totalSteps:5, builder:true,
    proj:{ name:'', jobId:'', customerName:'', structureType:'multi', systems:['structured_wiring','wireless_ap'], shape:'apartments', startDate:'', targetDate:'', budgetHours:null, areaCols:null },
    buildings:[], s3bldg:0, s3floor:0 };
}
// Opens the builder. woId: start from this work order (the WO screen's button).
async function wtOpenBuilder(woId){
  if (typeof hasPermission === 'function' && !hasPermission('wt.create')) { showToast('You do not have permission to create Work Tracking projects', 'error'); return; }
  wtStdApply(); wtStdMigrateOnce();
  var draft = (typeof wtWizLoadDraft === 'function') ? wtWizLoadDraft() : null;
  var hasDraft = draft && draft.proj && Array.isArray(draft.buildings) && ((draft.proj.name || '').trim() || draft.buildings.length);
  if (hasDraft && !woId) {
    var nm = (draft.proj.name || '').trim();   // r687: no fake quoted name when the job has none
    var _ds = (typeof wtPlanSummary === 'function') ? wtPlanSummary(draft) : null;
    var _what = nm ? '"' + nm + '"' : 'the job you started' + (_ds && _ds.units ? ' (' + _ds.units + ((draft.proj.shape === 'commercial') ? ' area' : ' unit') + (_ds.units === 1 ? '' : 's') + ', no name yet)' : '');
    if (await showConfirm('Pick up where you left off on ' + _what + '?', { title:'Resume your job?', okLabel:'Resume', cancelLabel:'Start fresh' })) {
      _wiz = draft; _wiz.builder = true; _wiz._resumed = true;
      (_wiz.buildings || []).forEach(function(b){ (b.floors || []).forEach(function(f){ if (!f.rooms) f.rooms = []; }); if (!b.plan) wtPlanFromFloors(b); });
      if (!Array.isArray(_wiz.proj.systems)) _wiz.proj.systems = [];
    } else { if (typeof wtWizClearDraft === 'function') wtWizClearDraft(); _wiz = _wtBlankWiz(); }
  } else {
    if (typeof wtWizClearDraft === 'function') wtWizClearDraft();
    _wiz = _wtBlankWiz();
  }
  var _fresh = !_wiz._resumed;
  if (!_wiz.buildings.length) _wiz.buildings.push(wtNewBuilding(0));
  if (woId) wtJbPickWO(woId, true);
  WT.view = 'builder';
  if (typeof goPage === 'function' && (!document.getElementById('wt-main') || document.getElementById('wt-main').offsetParent === null)) goPage('worktracking');
  // r701 (Joe #13): a fresh job starts with the step-by-step questions unless this person chose the full page
  if (_fresh && !wtIvSkipPref()) wtIvStart(woId ? 2 : 1); else wtRenderBuilder();
  if (typeof wtScrollTop === 'function') wtScrollTop();
  try { window.scrollTo(0, 0); } catch(e) {}   // the window is what scrolls here; start at the top every time
}
// An old pop-up draft (floors typed one by one) → a plan that reproduces it as closely as possible
function wtPlanFromFloors(b){
  var fl = b.floors || [];
  var nums = fl.map(function(f){ return f.floorNum || 1; });
  b.plan = { floorFrom: nums.length ? Math.min.apply(null, nums) : 1, floorTo: nums.length ? Math.max.apply(null, nums) : 1,
             perFloor: fl.length ? Math.max.apply(null, fl.map(function(f){ return (f.rooms || []).length; })) : 0, style:'floor', prefix:'', manual:true };
}

// ─── STEP 1 helpers ─────────────────────────────────────────────────────────────────────────────────────────────
function wtPlainText(html){ return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim(); }
// A clean project name from a work order: the job/site part of "who pays / site", else the customer, plus a short description
function wtNameFromWO(w){
  if (!w) return '';
  var cust = String(w.customerName || '').trim();
  var site = cust.indexOf('/') >= 0 ? cust.split('/').pop().trim() : cust;
  var desc = wtPlainText(w.description || '');
  if (desc.length > 40) desc = desc.slice(0, 40).replace(/\s+\S*$/, '') + '…';
  return (site && desc) ? site + ' — ' + desc : (site || desc || w.woNumber || '');
}
function wtJbPickWO(woId, silent){
  var w = (DB.workOrders || []).find(function(x){ return x.id === woId; });
  if (w && wtJbTrackedBy(w)) { if (!silent) wtJbOpenTracked(wtJbTrackedBy(w).id); return; }
  _wiz.proj.jobId = w ? w.id : '';
  if (w) {
    if (!(_wiz.proj.name || '').trim() || _wiz.proj._autoName) { _wiz.proj.name = wtNameFromWO(w); _wiz.proj._autoName = true; }
    if (w.customerName) _wiz.proj.customerName = w.customerName;
    var qh = (typeof wtQuoteHoursForWO === 'function') ? wtQuoteHoursForWO(w) : null;
    if (qh && _wiz.proj.budgetHours == null) _wiz.proj.budgetHours = qh;
    if (!_wiz.proj.startDate && w.scheduledDate) _wiz.proj.startDate = String(w.scheduledDate).slice(0, 10);
  }
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  if (!silent) wtRenderBuilder();
}
function wtJbWOSearch(q){
  var box = document.getElementById('jb-wo-results'); if (!box) return;
  if (!String(q || '').trim()) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var list = (typeof wtWizWOMatches === 'function') ? wtWizWOMatches(q) : [];
  box.style.display = 'block';
  box.innerHTML = list.length ? list.map(function(w){
    var has = wtJbTrackedBy(w);
    if (has) return '<button type="button" class="jb-wo-opt jb-wo-has" onclick="wtJbOpenTracked(\'' + escHtml(has.id).replace(/'/g, '') + '\')"><b>' + escHtml(w.woNumber || '') + '</b> · ' + escHtml(w.customerName || '') +
      '<span>Already tracked in “' + escHtml(has.name || '') + '” — click to open it</span></button>';
    return '<button type="button" class="jb-wo-opt" onclick="wtJbPickWO(\'' + escHtml(w.id).replace(/'/g, '') + '\')"><b>' + escHtml(w.woNumber || '') + '</b> · ' + escHtml(w.customerName || '') +
      '<span>' + escHtml(wtPlainText(w.description || '').slice(0, 70)) + '</span></button>';
  }).join('') : '<div class="jb-wo-none">No work order matches “' + escHtml(q) + '”</div>';
}
// A work order already has a project when either side of the one link says so (wo.wtProjectId ↔ work_order_id)
function wtJbTrackedBy(w){
  if (!w) return null;
  return (DB.wtProjects || []).find(function(p){ return p.id === w.wtProjectId || p.work_order_id === w.id; }) || (w.wtProjectId ? { id:w.wtProjectId, name:'another project' } : null);
}
async function wtJbOpenTracked(pid){
  if (!(await showConfirm('That work order already has a project. Open it? (What you typed here stays as a draft.)', { title:'Already tracked', okLabel:'Open it' }))) return;
  if (typeof wtOpenProject === 'function') wtOpenProject(pid);
}
function wtJbSet(field, val, rerender){
  if (field === 'name') _wiz.proj._autoName = false;
  if (field === 'budgetHours') { var n = parseFloat(val); val = (val === '' || isNaN(n)) ? null : n; }
  _wiz.proj[field] = val;
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  if (rerender) wtRenderBuilder(); else wtJbRefresh(['preview']);
}
function wtJbSetShape(shape){
  if (_wiz.proj.shape === shape) return;
  _wiz.proj.shape = shape;
  _wiz.buildings = [wtNewBuilding(0)];
  _jb.paint = '';
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtRenderBuilder();
}
function wtJbSetStructure(st){
  _wiz.proj.structureType = st;
  if (st === 'single' && _wiz.buildings.length > 1) _wiz.buildings = _wiz.buildings.slice(0, 1);
  if (st === 'single' && _wiz.buildings[0] && /^Building [A-Z]$/.test(_wiz.buildings[0].name)) _wiz.buildings[0].name = 'Main Building';
  if (st === 'multi' && _wiz.buildings[0] && _wiz.buildings[0].name === 'Main Building') _wiz.buildings[0].name = 'Building A';   // r687
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtRenderBuilder();
}

// ─── STEP 2: buildings & floors ─────────────────────────────────────────────────────────────────────────────────
function wtJbPlan(bi, field, val){
  var b = _wiz.buildings[bi]; if (!b) return;
  if (!b.plan) b.plan = { floorFrom:1, floorTo:1, perFloor:0, style:'floor', prefix:'' };
  if (field === 'style' || field === 'prefix') b.plan[field] = val;
  else { var n = parseInt(val, 10); b.plan[field] = isNaN(n) ? '' : n; }
  if (field === 'floorFrom' && b.plan.floorTo !== '' && b.plan.floorFrom > b.plan.floorTo) b.plan.floorTo = b.plan.floorFrom;
  b.plan.manual = false;
  if (_wiz.proj.shape === 'commercial') wtApplyCommercialFloors(b); else wtApplyPlan(b);
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['units', 'preview', 'bline' + bi]);
}
function wtApplyCommercialFloors(b){
  var p = b.plan, from = parseInt(p.floorFrom, 10), to = parseInt(p.floorTo, 10);
  if (isNaN(from)) from = 1; if (isNaN(to) || to < from) to = from; if (to - from > 80) to = from + 80;
  var old = {}; (b.floors || []).forEach(function(f){ old[f.floorNum] = f; });
  var floors = [];
  for (var fn = from; fn <= to; fn++) floors.push(old[fn] || { id:'f_' + fn + '_' + Date.now(), name: wtFloorLabel(fn), floorNum: fn, rooms: [] });
  b.floors = floors;
}
function wtJbBldgName(bi, val){ var b = _wiz.buildings[bi]; if (!b) return; b.name = val; if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); wtJbRefresh(['preview', 'unitsHeads']); }
function wtJbAddBuilding(copyFrom){
  var src = (copyFrom != null) ? _wiz.buildings[copyFrom] : null;
  var nb = wtNewBuilding(_wiz.buildings.length);
  if (src) {
    nb.type = src.type; nb.plan = JSON.parse(JSON.stringify(src.plan || {}));
    if (_wiz.proj.shape === 'commercial') nb.floors = JSON.parse(JSON.stringify(src.floors || [])).map(function(f){ f.id = 'f_' + f.floorNum + '_' + Date.now(); (f.rooms||[]).forEach(function(r){ r.id = 'r_' + Math.random().toString(36).slice(2); }); return f; });
    else { nb.plan.defaultType = ''; wtApplyPlan(nb);   // same layout; types copied by position
      var srcRooms = []; (src.floors || []).forEach(function(f){ (f.rooms || []).forEach(function(r){ srcRooms.push(r.unitType || ''); }); });
      var k = 0; nb.floors.forEach(function(f){ f.rooms.forEach(function(r){ r.unitType = srcRooms[k++] || ''; }); }); }
  }
  _wiz.buildings.push(nb);
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtRenderBuilder();
}
async function wtJbDelBuilding(bi){
  var b = _wiz.buildings[bi]; if (!b) return;
  var n = (b.floors || []).reduce(function(s, f){ return s + (f.rooms || []).length; }, 0);
  if (n && !(await showConfirm('Remove "' + (b.name || 'this building') + '" and its ' + n + (_wiz.proj.shape === 'commercial' ? ' areas' : ' units') + '?', { title:'Remove building', okLabel:'Remove', danger:true }))) return;
  _wiz.buildings.splice(bi, 1);
  if (!_wiz.buildings.length) _wiz.buildings.push(wtNewBuilding(0));
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtRenderBuilder();
}
function _wtRangeText(b){
  var fl = b.floors || [], all = [];
  fl.forEach(function(f){ (f.rooms || []).forEach(function(r){ all.push(r.number); }); });
  if (!all.length) return 'No units yet';
  if (fl.length === 1) return all.length + ' units: ' + all[0] + (all.length > 1 ? '–' + all[all.length - 1] : '');
  var a = fl[0].rooms, z = fl[fl.length - 1].rooms;
  return all.length + ' units · ' + fl.length + ' floors · ' + (a.length ? a[0].number + '–' + a[a.length - 1].number : '') + ' … ' + (z.length ? z[0].number + '–' + z[z.length - 1].number : '');
}

// ─── STEP 3: unit types (paint) ─────────────────────────────────────────────────────────────────────────────────
function wtJbPaintPick(typeId){ _jb.paint = (_jb.paint === typeId) ? '' : typeId; wtJbRefresh(['units']); }
function wtJbPaintUnit(bi, fi, ri){
  var r = (((_wiz.buildings[bi] || {}).floors || [])[fi] || {}).rooms; r = r && r[ri]; if (!r) return;
  if (!_jb.paint) { wtJbHint('Pick a unit type above first, then click units.'); return; }
  r.unitType = (_jb.paint === '__clear') ? '' : _jb.paint;
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  var el = document.getElementById('jbu_' + bi + '_' + fi + '_' + ri);
  // r687: update the chip in place — replacing it would cut off a finger drag that started on it (touch events stay on the old element)
  var iEl = el && !_jbEdit && el.querySelector('i');
  if (iEl) {
    var c = r.unitType ? wtTypeColor(r.unitType) : '';
    el.className = 'jb-u' + (r.unitType ? ' typed' : '');
    if (c) el.style.setProperty('--tc', c); else el.style.removeProperty('--tc');
    el.title = r.number + (r.unitType ? ' · ' + r.unitType : ' · no type yet');
    iEl.textContent = r.unitType || '—';
  } else if (el) el.outerHTML = _wtUnitChip(bi, fi, ri, r);
  wtJbRefresh(['preview', 'typeCounts']);
}
function wtJbPaintFloor(bi, fi){
  var f = ((_wiz.buildings[bi] || {}).floors || [])[fi]; if (!f) return;
  if (!_jb.paint) { wtJbHint('Pick a unit type above first, then click a floor to fill it.'); return; }
  f.rooms.forEach(function(r){ r.unitType = (_jb.paint === '__clear') ? '' : _jb.paint; });
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['units', 'preview']);
}
function wtJbPaintAll(){
  if (!_jb.paint || _jb.paint === '__clear') { wtJbHint('Pick a unit type above first.'); return; }
  _wiz.buildings.forEach(function(b){ (b.floors || []).forEach(function(f){ f.rooms.forEach(function(r){ r.unitType = _jb.paint; }); }); });
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['units', 'preview']);
}
function wtJbPaintRest(){
  if (!_jb.paint || _jb.paint === '__clear') { wtJbHint('Pick a unit type above first.'); return; }
  _wiz.buildings.forEach(function(b){ (b.floors || []).forEach(function(f){ f.rooms.forEach(function(r){ if (!r.unitType) r.unitType = _jb.paint; }); }); });
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['units', 'preview']);
}
function wtJbUnitDown(e, bi, fi, ri){ if (e && e.button !== 0) return; _jb.painting = true; _jb.last = [bi, fi, ri]; wtJbPaintUnit(bi, fi, ri); if (e) e.preventDefault(); }
// r687: a quick drag skips units (the browser only reports some of the pointer's positions), so paint every unit
// between the last one painted and this one on the same floor
function wtJbUnitOver(bi, fi, ri){
  if (!_jb.painting || !_jb.paint) return;
  var l = _jb.last;
  if (l && l[0] === bi && l[1] === fi && Math.abs(l[2] - ri) > 1) {
    var step = ri > l[2] ? 1 : -1;
    for (var k = l[2] + step; k !== ri; k += step) wtJbPaintUnit(bi, fi, k);
  }
  wtJbPaintUnit(bi, fi, ri); _jb.last = [bi, fi, ri];
}
if (typeof document !== 'undefined') document.addEventListener('mouseup', function(){ _jb.painting = false; });
// r687: finger drag on a phone. A tap still paints one unit (the browser's own mousedown after a tap); a sideways drag
// that starts on a unit paints every unit it crosses; an up/down swipe still scrolls the page (.jb-u is touch-action:pan-y).
function wtJbTouchStart(e, bi, fi, ri){
  var t = e.touches && e.touches[0]; if (!t || e.touches.length > 1) { _jb.touch = null; return; }
  _jb.touch = { x:t.clientX, y:t.clientY, at:[bi, fi, ri], dragging:false };
}
function _wtJbTouchMove(e){
  var T = _jb.touch; if (!T) return;
  var t = e.touches && e.touches[0]; if (!t) return;
  var dx = t.clientX - T.x, dy = t.clientY - T.y;
  if (!T.dragging) {
    if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { _jb.touch = null; return; }   // a scroll, not a paint
    if (Math.abs(dx) < 8) return;
    if (!_jb.paint) { wtJbHint('Pick a unit type above first, then drag across units.'); _jb.touch = null; return; }
    T.dragging = true; _jb.painting = true; _jb.last = T.at; wtJbPaintUnit(T.at[0], T.at[1], T.at[2]);
  }
  if (e.cancelable) e.preventDefault();
  var el = document.elementFromPoint(t.clientX, t.clientY); el = el && el.closest && el.closest('.jb-u');
  var m = el && el.id && el.id.match(/^jbu_(\d+)_(\d+)_(\d+)$/);
  if (m) wtJbUnitOver(+m[1], +m[2], +m[3]);
}
function _wtJbTouchEnd(e){
  var T = _jb.touch; _jb.touch = null;
  if (T && T.dragging) { _jb.painting = false; if (e && e.cancelable) e.preventDefault(); }   // no extra tap-paint after a drag
}
if (typeof document !== 'undefined') {
  document.addEventListener('touchmove', _wtJbTouchMove, { passive:false });
  document.addEventListener('touchend', _wtJbTouchEnd, { passive:false });
  document.addEventListener('touchcancel', function(){ _jb.touch = null; _jb.painting = false; });
}
function wtJbRenameUnit(bi, fi, ri, val){
  var r = (((_wiz.buildings[bi] || {}).floors || [])[fi] || {}).rooms; r = r && r[ri]; if (!r) return;
  r.number = String(val || '').trim() || r.number;
  _wiz.buildings[bi].plan.manual = true;
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
}
function wtJbAddUnit(bi, fi){
  var f = ((_wiz.buildings[bi] || {}).floors || [])[fi]; if (!f) return;
  // r687: next number = one past the highest number already on this floor (a renamed "306A" no longer makes "306A-2")
  var best = null;
  f.rooms.forEach(function(r){ var m = String(r.number).match(/^(.*?)(\d+)$/); if (m && (!best || parseInt(m[2], 10) > parseInt(best[2], 10))) best = m; });
  var taken = {}; _wiz.buildings[bi].floors.forEach(function(ff){ ff.rooms.forEach(function(r){ taken[r.number] = 1; }); });
  var next, n = best ? parseInt(best[2], 10) + 1 : (f.floorNum || 1) * 100 + 1;
  do { next = best ? best[1] + String(n).padStart(best[2].length, '0') : String(n); n++; } while (taken[next]);
  f.rooms.push({ id:'r_' + Math.random().toString(36).slice(2), number: next, unitType: _jb.paint && _jb.paint !== '__clear' ? _jb.paint : '' });
  _wiz.buildings[bi].plan.manual = true;
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['units', 'preview', 'bline' + bi]);
}
function wtJbDelUnit(bi, fi, ri){
  var f = ((_wiz.buildings[bi] || {}).floors || [])[fi]; if (!f) return;
  f.rooms.splice(ri, 1); _wiz.buildings[bi].plan.manual = true;
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['units', 'preview', 'bline' + bi]);
}
var _jbEdit = false;
function wtJbToggleEditNums(){ _jbEdit = !_jbEdit; wtJbRefresh(['units']); }

// ─── STEP 3 (commercial): areas ─────────────────────────────────────────────────────────────────────────────────
function wtJbAreaAdd(bi, fi){
  var f = ((_wiz.buildings[bi] || {}).floors || [])[fi]; if (!f) return;
  f.rooms.push({ id:'r_' + Math.random().toString(36).slice(2), number:'', unitType:'', counts:{} });
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['units', 'preview']);
  var el = document.getElementById('jba_' + bi + '_' + fi + '_' + (f.rooms.length - 1)); if (el) el.focus();   // type the name right away
}
function wtJbAreaSet(bi, fi, ri, field, val){
  var r = (((_wiz.buildings[bi] || {}).floors || [])[fi] || {}).rooms; r = r && r[ri]; if (!r) return;
  r[field] = val; if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); wtJbRefresh(['preview']);
}
function wtJbAreaCount(bi, fi, ri, cid, val){
  var r = (((_wiz.buildings[bi] || {}).floors || [])[fi] || {}).rooms; r = r && r[ri]; if (!r) return;
  if (!r.counts) r.counts = {};
  var n = parseInt(val, 10); if (val === '' || isNaN(n) || n <= 0) delete r.counts[cid]; else r.counts[cid] = Math.min(n, 999);
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); wtJbRefresh(['preview']);
}
function wtJbAreaDel(bi, fi, ri){
  var f = ((_wiz.buildings[bi] || {}).floors || [])[fi]; if (!f) return;
  f.rooms.splice(ri, 1); if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); wtJbRefresh(['units', 'preview']);
}
function wtJbAreaCopyFloorUp(bi, fi){
  var b = _wiz.buildings[bi]; if (!b) return;
  var src = b.floors[fi], dst = b.floors[fi + 1]; if (!src || !dst) return;
  dst.rooms = JSON.parse(JSON.stringify(src.rooms)).map(function(r){ r.id = 'r_' + Math.random().toString(36).slice(2); return r; });
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); wtJbRefresh(['units', 'preview']);
}
function wtJbAreaAddCol(cid){
  var cols = (typeof wtWizAreaCols === 'function') ? wtWizAreaCols() : (_wiz.proj.areaCols = _wiz.proj.areaCols || []);
  if (cid && cols.indexOf(cid) < 0 && wtCatalogItem(cid)) cols.push(cid);
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); wtJbRefresh(['units']);
}
function wtJbAreaDelCol(cid){
  var used = _wiz.buildings.some(function(b){ return (b.floors||[]).some(function(f){ return (f.rooms||[]).some(function(r){ return r.counts && r.counts[cid] > 0; }); }); });
  var go = function(){
    _wiz.proj.areaCols = wtWizAreaCols().filter(function(x){ return x !== cid; });
    _wiz.buildings.forEach(function(b){ (b.floors||[]).forEach(function(f){ (f.rooms||[]).forEach(function(r){ if (r.counts) delete r.counts[cid]; }); }); });
    if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); wtJbRefresh(['units', 'preview']);
  };
  if (!used) return go();
  showConfirm('Some areas have a count in this column. Remove the column and those counts?', { title:'Remove column', okLabel:'Remove', danger:true }).then(function(ok){ if (ok) go(); });
}

// ─── STEP 4: systems ────────────────────────────────────────────────────────────────────────────────────────────
function wtJbToggleSystem(id){
  var s = _wiz.proj.systems = _wiz.proj.systems || [];
  var i = s.indexOf(id); if (i >= 0) s.splice(i, 1); else s.push(id);
  if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft();
  wtJbRefresh(['systems', 'contents', 'preview', 'typeCounts', 'palette']);
}

// ─── RENDER ─────────────────────────────────────────────────────────────────────────────────────────────────────
function wtJbHint(msg){
  var el = document.getElementById('jb-hint'); if (!el) { if (typeof showToast === 'function') showToast(msg, 'info', 2500); return; }
  el.textContent = msg; el.classList.add('show'); clearTimeout(wtJbHint._t); wtJbHint._t = setTimeout(function(){ el.classList.remove('show'); }, 2600);
}
function _wtSec(n, title, sub, body, id){
  return '<section class="jb-sec" id="' + id + '"><div class="jb-sec-h"><span class="jb-num">' + n + '</span><div><h3>' + title + '</h3>' + (sub ? '<p>' + sub + '</p>' : '') + '</div></div>' + body + '</section>';
}
function _wtUnitChip(bi, fi, ri, r){
  var c = r.unitType ? wtTypeColor(r.unitType) : '';
  if (_jbEdit) return '<span class="jb-u jb-u-edit" id="jbu_' + bi + '_' + fi + '_' + ri + '" style="' + (c ? 'border-color:' + c + ';box-shadow:inset 3px 0 0 ' + c : '') + '" title="' + escHtml(r.unitType || 'no type yet') + '"><input aria-label="Unit number" value="' + escHtml(r.number) + '" onchange="wtJbRenameUnit(' + bi + ',' + fi + ',' + ri + ',this.value)"><button type="button" aria-label="Remove unit ' + escHtml(r.number) + '" onclick="wtJbDelUnit(' + bi + ',' + fi + ',' + ri + ')">✕</button></span>';
  return '<button type="button" class="jb-u' + (r.unitType ? ' typed' : '') + '" id="jbu_' + bi + '_' + fi + '_' + ri + '" style="' + (c ? '--tc:' + c : '') + '" ' +
    'onmousedown="wtJbUnitDown(event,' + bi + ',' + fi + ',' + ri + ')" ontouchstart="wtJbTouchStart(event,' + bi + ',' + fi + ',' + ri + ')" onmouseenter="wtJbUnitOver(' + bi + ',' + fi + ',' + ri + ')" ' +
    'onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();wtJbPaintUnit(' + bi + ',' + fi + ',' + ri + ')}" ' +
    'title="' + escHtml(r.number + (r.unitType ? ' · ' + r.unitType : ' · no type yet')) + '"><b>' + escHtml(r.number) + '</b><i>' + escHtml(r.unitType || '—') + '</i></button>';
}
function _wtJbS1(){
  var p = _wiz.proj, w = p.jobId ? (DB.workOrders || []).find(function(x){ return x.id === p.jobId; }) : null;
  var woBox = w
    ? '<div class="jb-wo-picked"><div><b>' + escHtml(w.woNumber || '') + '</b> · ' + escHtml(w.customerName || '') + '<span>' + escHtml(wtPlainText(w.description || '').slice(0, 90)) + '</span></div>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="wtJbPickWO(\'\')">Change</button></div>'
    : '<div class="jb-wo-search"><input id="jb-wo-q" class="form-control" autocomplete="off" placeholder="🔎  Type a WO number or customer — required, it fills the rest for you" oninput="wtJbWOSearch(this.value)">' +
        '<div id="jb-wo-results" class="jb-wo-results" style="display:none"></div></div>';
  var shapeBtn = function(id, t, d, ic){ var on = (p.shape || 'apartments') === id; return '<button type="button" class="jb-choice' + (on ? ' on' : '') + '" onclick="wtJbSetShape(\'' + id + '\')"><span class="jb-ic">' + ic + '</span><b>' + t + '</b><span>' + d + '</span></button>'; };
  var stBtn = function(id, t){ var on = (p.structureType || 'multi') === id; return '<button type="button" class="jb-pill' + (on ? ' on' : '') + '" onclick="wtJbSetStructure(\'' + id + '\')">' + t + '</button>'; };
  // r695 (Joe #3): required — every project belongs to a work order (its techs are the team; it's what gets billed)
  return '<div class="jb-field"><label>Work order <em>*</em></label>' + woBox + (w ? '' : '<div class="jb-muted" style="margin-top:4px">The techs on the work order are this job\'s team. No work order yet? Make it in Work Orders first.</div>') + '</div>' +
    '<div class="jb-grid2"><div class="jb-field"><label for="jb-name">Project name <em>*</em></label><input id="jb-name" class="form-control" value="' + escHtml(p.name || '') + '" placeholder="e.g. Eagle Landing — Phase 2" oninput="wtJbSet(\'name\',this.value)"></div>' +
      '<div class="jb-field"><label for="jb-cust">Customer</label><input id="jb-cust" class="form-control" value="' + escHtml(p.customerName || '') + '" placeholder="Customer / property" oninput="wtJbSet(\'customerName\',this.value)"></div></div>' +
    '<div class="jb-grid3"><div class="jb-field"><label for="jb-start">Start</label><input id="jb-start" type="date" class="form-control" value="' + escHtml(p.startDate || '') + '" onchange="wtJbSet(\'startDate\',this.value)"></div>' +
      '<div class="jb-field"><label for="jb-target">Target finish</label><input id="jb-target" type="date" class="form-control" value="' + escHtml(p.targetDate || '') + '" onchange="wtJbSet(\'targetDate\',this.value)"></div>' +
      '<div class="jb-field"><label for="jb-budget">Budget hours <small>internal</small></label><input id="jb-budget" type="number" min="0" step="0.5" class="form-control" value="' + escHtml(p.budgetHours != null ? String(p.budgetHours) : '') + '" placeholder="' + (w ? 'Not on the quote' : 'Optional') + '" oninput="wtJbSet(\'budgetHours\',this.value)"></div></div>' +
    '<div class="jb-field"><label>What kind of job?</label><div class="jb-choices">' +
      shapeBtn('apartments', 'Apartments / units', 'Floors of numbered units. Pick each unit\'s type — its outlets and devices are made for you.', '🏢') +
      shapeBtn('commercial', 'Commercial', 'Floors of areas you name (offices, rooms, closets). Type how many of each item.', '🏬') +
    '</div></div>' +
    '<div class="jb-field"><label>Buildings</label><div class="jb-pills">' + stBtn('single', 'One building') + stBtn('multi', 'More than one') + '</div></div>';
}
function _wtJbBLine(bi){
  var b = _wiz.buildings[bi], p = b.plan || {}, com = _wiz.proj.shape === 'commercial', multi = _wiz.proj.structureType !== 'single';
  var types = wtGetBuildingTypes();
  return '<div class="jb-bline" id="jb-bline' + bi + '">' +
    '<div class="jb-bl-top"><input class="jb-bname" aria-label="Building name" value="' + escHtml(b.name) + '" oninput="wtJbBldgName(' + bi + ',this.value)">' +
      '<select aria-label="Building type" onchange="_wiz.buildings[' + bi + '].type=this.value;wtWizSaveDraft()">' + types.map(function(t){ return '<option value="' + escHtml(t.id) + '"' + (b.type === t.id ? ' selected' : '') + '>' + escHtml(t.label) + '</option>'; }).join('') + '</select>' +
      (multi ? '<button type="button" class="jb-link" onclick="wtJbAddBuilding(' + bi + ')" title="Add another building laid out like this one">⧉ Copy</button>' : '') +
      (multi && _wiz.buildings.length > 1 ? '<button type="button" class="jb-x" aria-label="Remove ' + escHtml(b.name) + '" onclick="wtJbDelBuilding(' + bi + ')">✕</button>' : '') + '</div>' +
    '<div class="jb-bl-row">' +
      '<label>Floors <input type="number" min="-5" max="99" value="' + escHtml(String(p.floorFrom != null ? p.floorFrom : 1)) + '" oninput="wtJbPlan(' + bi + ',\'floorFrom\',this.value)" aria-label="First floor"></label>' +
      '<span class="jb-to">to</span><input type="number" min="-5" max="99" value="' + escHtml(String(p.floorTo != null ? p.floorTo : 1)) + '" oninput="wtJbPlan(' + bi + ',\'floorTo\',this.value)" aria-label="Last floor">' +
      (com ? '' :
      '<label>Units per floor <input type="number" min="0" max="300" value="' + escHtml(String(p.perFloor || '')) + '" placeholder="0" oninput="wtJbPlan(' + bi + ',\'perFloor\',this.value)" aria-label="Units per floor"></label>' +
      '<label>Numbers <select onchange="wtJbPlan(' + bi + ',\'style\',this.value)" aria-label="Numbering"><option value="floor"' + (p.style !== 'plain' ? ' selected' : '') + '>101, 102 … 201</option><option value="plain"' + (p.style === 'plain' ? ' selected' : '') + '>1, 2, 3 …</option></select></label>' +
      '<label>Prefix <input class="jb-pre" value="' + escHtml(p.prefix || '') + '" placeholder="none" oninput="wtJbPlan(' + bi + ',\'prefix\',this.value)" aria-label="Unit number prefix"></label>') +
    '</div>' +
    (com ? '' : '<div class="jb-bl-sum">' + escHtml(_wtRangeText(b)) + (p.manual ? ' <span class="jb-tag">edited by hand</span>' : '') + '</div>') +
  '</div>';
}
function _wtJbS2(){
  var multi = _wiz.proj.structureType !== 'single';
  return _wiz.buildings.map(function(b, bi){ return _wtJbBLine(bi); }).join('') +
    (multi ? '<button type="button" class="jb-add" onclick="wtJbAddBuilding()">+ Add a building</button>' : '');
}
function _wtJbPalette(){
  var sum = wtPlanSummary();
  var counts = sum.byType;
  return '<div class="jb-palette" id="jb-palette">' + wtUnitTypesList().map(function(u){
      var n = wtPlanRoomItems({ unitType:u.id }, 'apartments', _wiz.proj.systems).length;
      return '<button type="button" class="jb-type' + (_jb.paint === u.id ? ' on' : '') + '" style="--tc:' + u.color + '" onclick="wtJbPaintPick(\'' + escHtml(u.id).replace(/'/g, '') + '\')" title="' + escHtml(u.name) + '">' +
        '<b>' + escHtml(u.id) + '</b><span>' + n + ' item' + (n === 1 ? '' : 's') + ' each</span><span class="jb-tcount">' + (counts[u.id] ? counts[u.id] + ' unit' + (counts[u.id] === 1 ? '' : 's') : '&nbsp;') + '</span></button>';
    }).join('') +
    '<button type="button" class="jb-type jb-clear' + (_jb.paint === '__clear' ? ' on' : '') + '" onclick="wtJbPaintPick(\'__clear\')"><b>Clear</b><span>no type</span></button>' +
  '</div>';
}
function _wtJbS3Apts(){
  var sum = wtPlanSummary();
  if (!sum.units) return '<div class="jb-empty">Set <b>units per floor</b> above and your units appear here.</div>';
  var paintName = _jb.paint && _jb.paint !== '__clear' ? _jb.paint : '';
  return _wtJbPalette() +
    // r684 pass 1: the bar keeps the SAME size whatever is picked — before, picking a type added a row of buttons and
    // pushed every unit down, so the next click landed on the wrong unit.
    '<div class="jb-paintbar"><span class="jb-pb-txt">' + (_jb.paint ? (paintName ? 'Painting <b style="color:' + wtTypeColor(paintName) + '">' + escHtml(paintName) + '</b> — click or drag across units · click a floor name to fill it' : 'Clearing — click units to remove their type') : 'Pick a type above, then click or drag across units · click a floor name to fill the floor') + '</span>' +
      '<span class="jb-pb-btns">' +
        '<button type="button" class="btn btn-outline btn-sm" ' + (paintName && sum.untyped ? '' : 'disabled ') + 'onclick="wtJbPaintRest()" title="Give every unit that has no type yet the picked type">Fill the rest' + (sum.untyped ? ' (' + sum.untyped + ')' : '') + '</button>' +
        '<button type="button" class="btn btn-outline btn-sm" ' + (paintName ? '' : 'disabled ') + 'onclick="wtJbPaintAll()">Make all ' + escHtml(paintName || '…') + '</button>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="wtJbToggleEditNums()">' + (_jbEdit ? '✓ Done' : '✎ Numbers') + '</button>' +
      '</span></div>' +
    '<div id="jb-hint" class="jb-hint"></div>' +
    _wiz.buildings.map(function(b, bi){
      if (!(b.floors || []).some(function(f){ return f.rooms.length; })) return '';
      return '<div class="jb-bunits"><div class="jb-bunits-h" data-bh="' + bi + '">' + escHtml(b.name) + '</div>' +
        b.floors.map(function(f, fi){
          if (!f.rooms.length && !_jbEdit) return '';
          return '<div class="jb-floor"><button type="button" class="jb-flabel" onclick="wtJbPaintFloor(' + bi + ',' + fi + ')" title="Fill this floor with the picked type">' + escHtml(f.name) + '<small>' + f.rooms.length + '</small></button>' +
            '<div class="jb-units">' + f.rooms.map(function(r, ri){ return _wtUnitChip(bi, fi, ri, r); }).join('') +
            (_jbEdit ? '<button type="button" class="jb-u jb-u-add" onclick="wtJbAddUnit(' + bi + ',' + fi + ')">+ unit</button>' : '') + '</div></div>';
        }).join('') + '</div>';
    }).join('');
}
function _wtJbS3Com(){
  var cols = wtWizAreaCols(), cat = wtGetCatalog(), types = (typeof wtAreaTypes === 'function') ? wtAreaTypes() : [];
  var unused = cat.filter(function(c){ return cols.indexOf(c.id) < 0; });
  var head = '<tr><th class="jb-th-name">Area</th><th>Type</th>' + cols.map(function(cid){ var ci = wtCatalogItem(cid) || {};
      return '<th class="jb-th-n">' + escHtml(ci.name || cid) + ' <button type="button" class="jb-colx" aria-label="Remove ' + escHtml(ci.name || '') + ' column" onclick="wtJbAreaDelCol(\'' + escHtml(cid) + '\')">✕</button></th>'; }).join('') + '<th></th></tr>';
  return '<div class="jb-colbar"><span>Items to count:</span>' + cols.map(function(cid){ var ci = wtCatalogItem(cid) || {}; return '<span class="jb-colchip">' + escHtml(ci.name || cid) + '</span>'; }).join('') + (unused.length ? '<select class="form-control" onchange="if(this.value){wtJbAreaAddCol(this.value)}"><option value="">+ Add an item…</option>' + unused.map(function(c){ return '<option value="' + escHtml(c.id) + '">' + escHtml(c.name) + '</option>'; }).join('') + '</select>' : '') + '</div>' +
    _wiz.buildings.map(function(b, bi){
      return '<div class="jb-bunits"><div class="jb-bunits-h" data-bh="' + bi + '">' + escHtml(b.name) + '</div>' + (b.floors || []).map(function(f, fi){
        var rows = f.rooms.map(function(r, ri){ if (!r.counts) r.counts = {};
          return '<tr><td><input id="jba_' + bi + '_' + fi + '_' + ri + '" class="form-control" value="' + escHtml(r.number || '') + '" placeholder="e.g. Conference room" oninput="wtJbAreaSet(' + bi + ',' + fi + ',' + ri + ',\'number\',this.value)" aria-label="Area name"></td>' +
            '<td><select class="form-control" onchange="wtJbAreaSet(' + bi + ',' + fi + ',' + ri + ',\'unitType\',this.value)" aria-label="Area type"><option value="">—</option>' + types.map(function(t){ return '<option' + (r.unitType === t ? ' selected' : '') + '>' + escHtml(t) + '</option>'; }).join('') + '</select></td>' +
            cols.map(function(cid){ return '<td><input type="number" min="0" class="form-control jb-cnt" value="' + escHtml(r.counts[cid] != null ? String(r.counts[cid]) : '') + '" placeholder="0" oninput="wtJbAreaCount(' + bi + ',' + fi + ',' + ri + ',\'' + escHtml(cid) + '\',this.value)" aria-label="' + escHtml((wtCatalogItem(cid) || {}).name || '') + '"></td>'; }).join('') +
            '<td><button type="button" class="jb-x" aria-label="Remove area" onclick="wtJbAreaDel(' + bi + ',' + fi + ',' + ri + ')">✕</button></td></tr>';
        }).join('');
        return '<div class="jb-cfloor"><div class="jb-cfloor-h"><b>' + escHtml(f.name) + '</b><span>' + f.rooms.length + ' area' + (f.rooms.length === 1 ? '' : 's') + '</span>' +
            (b.floors[fi + 1] && f.rooms.length ? '<button type="button" class="jb-link" onclick="wtJbAreaCopyFloorUp(' + bi + ',' + fi + ')">Copy to ' + escHtml(b.floors[fi + 1].name) + ' →</button>' : '') + '</div>' +
          (f.rooms.length ? '<div class="jb-tablewrap"><table class="jb-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>' : '') +
          '<button type="button" class="jb-add jb-add-sm" onclick="wtJbAreaAdd(' + bi + ',' + fi + ')">+ Add an area on ' + escHtml(f.name) + '</button></div>';
      }).join('') + '</div>';
    }).join('');
}
function _wtJbSystems(){
  var on = _wiz.proj.systems || [];
  return '<div class="jb-sys">' + wtGetSystems().map(function(s){
    var sel = on.indexOf(s.id) >= 0;
    return '<button type="button" class="jb-sysb' + (sel ? ' on' : '') + '" onclick="wtJbToggleSystem(\'' + escHtml(s.id).replace(/'/g, '') + '\')" aria-pressed="' + sel + '"><span>' + (s.icon || '•') + '</span><b>' + escHtml(s.label) + '</b><i>' + escHtml(s.desc || '') + '</i><em>' + (sel ? '✓' : '+') + '</em></button>';
  }).join('') + '</div>' + (wtCanEditStandards() ? '<button type="button" class="jb-link" onclick="wtOpenStandardsEditor(\'systems\')">⚙ Edit the systems list</button>' : '');
}
function _wtJbContents(){
  if (_wiz.proj.shape === 'commercial') return '';
  var sum = wtPlanSummary(), used = Object.keys(sum.byType);
  if (!used.length) return '<div class="jb-muted">Give units a type and what each type holds shows here.</div>';
  var can = wtCanEditStandards(), anyOff = false;
  return '<div class="jb-contents">' + used.map(function(tid){
    var tpl = wtTplFor(tid); if (!tpl) return '';
    var rows = (tpl.areas || []).map(function(a){
      var its = (a.items || []).map(function(ai){ var ci = wtCatalogItem(ai.catalog_id); if (!ci) return '';
        var keep = wtItemFitsSystemsStd(ci.item_type, _wiz.proj.systems); if (!keep) anyOff = true;
        return '<span class="jb-it' + (keep ? '' : ' off') + '" title="' + (keep ? '' : 'Not made — its system is off') + '">' + (ai.qty > 1 ? ai.qty + '× ' : '') + escHtml(ci.name) + '</span>'; }).join('');
      return '<div class="jb-crow"><b>' + escHtml(a.name) + '</b><div>' + its + '</div></div>';
    }).join('');
    var n = wtPlanRoomItems({ unitType:tid }, 'apartments', _wiz.proj.systems).length;
    return '<div class="jb-ccard" style="--tc:' + wtTypeColor(tid) + '"><div class="jb-ccard-h"><b>' + escHtml(tid) + '</b>' +
      (can ? '<button type="button" class="jb-link" onclick="wtOpenTemplateEditor(\'' + escHtml(tpl.id).replace(/'/g, '') + '\')">✎ Edit for everyone</button>' : '') +
      '<span class="jb-ccard-m">' + n + ' items each × ' + sum.byType[tid] + ' unit' + (sum.byType[tid] === 1 ? '' : 's') + ' = <b>' + (n * sum.byType[tid]) + '</b></span></div>' + rows + '</div>';
  }).join('') + '</div>' + (anyOff ? '<div class="jb-muted jb-legend"><span class="jb-it off">Crossed out</span> = not made on this job, because its system is off. Turn the system on above to include it.</div>' : '');
}
function _wtJbPreview(){
  var p = _wiz.proj, s = wtPlanSummary(), com = p.shape === 'commercial';
  var unitWord = com ? 'area' : 'unit';
  var _wo1 = p.jobId ? (DB.workOrders || []).find(function(x){ return x.id === p.jobId; }) : null;
  var warn = [];
  if (!p.jobId) warn.push(['need', 'Pick the work order — every project belongs to one', 'jb-s1']);   // r695 (Joe #3)
  if (!(p.name || '').trim()) warn.push(['need', 'Give the project a name', 'jb-name']);
  if (!s.units) warn.push(['need', com ? 'Add at least one area' : 'Set units per floor', com ? 'jb-s3' : 'jb-s2']);
  if (s.units && !s.items) warn.push(['need', com ? 'Type how many of each item the areas get' : 'Give the units a type — that\'s what makes their items', 'jb-s3']);
  else if (!com && s.untyped) warn.push(['warn', s.untyped + ' unit' + (s.untyped === 1 ? ' has' : 's have') + ' no type yet — ' + (s.untyped === 1 ? 'it' : 'they') + ' get no items', 'jb-s3']);
  if (com && s.emptyAreas && s.items) warn.push(['warn', s.emptyAreas + ' area' + (s.emptyAreas === 1 ? ' has' : 's have') + ' no item counts', 'jb-s3']);
  if (!com && !(p.systems || []).length) warn.push(['warn', 'No systems picked — every item in each unit type is made', 'jb-s4']);
  if (p.startDate && p.targetDate && p.targetDate < p.startDate) warn.push(['need', 'Target finish is before the start date', 'jb-target']);   // r687: said before Create, not after
  var emptyB = (_wiz.buildings || []).filter(function(b){ return !(b.floors || []).some(function(f){ return (f.rooms || []).length; }); });
  if (s.units && emptyB.length) warn.push(['warn', emptyB.map(function(b){ return b.name || 'A building'; }).join(', ') + (emptyB.length === 1 ? ' has' : ' have') + ' no ' + (com ? 'areas' : 'units') + ' yet', 'jb-s2']);
  if (!p.targetDate) warn.push(['tip', 'No target finish — the list can\'t say On track / Behind', 'jb-target']);
  var blocked = warn.some(function(x){ return x[0] === 'need'; });
  var items = Object.keys(s.byItem).sort(function(a, b){ return s.byItem[b] - s.byItem[a]; });
  var shown = _jb.showAllItems ? items : items.slice(0, 6);
  return '<div class="jb-pv-h">Your job</div>' +
    '<div class="jb-pv-name">' + escHtml((p.name || '').trim() || 'Untitled job') + '</div>' +
    '<div class="jb-pv-sub">' + escHtml([p.customerName, com ? 'Commercial' : 'Apartments'].filter(Boolean).join(' · ')) + '</div>' +
    '<div class="jb-kpis"><div><b>' + s.buildings + '</b><span>building' + (s.buildings === 1 ? '' : 's') + '</span></div><div><b>' + s.floors + '</b><span>floor' + (s.floors === 1 ? '' : 's') + '</span></div>' +
      '<div><b>' + s.units + '</b><span>' + unitWord + (s.units === 1 ? '' : 's') + '</span></div><div class="big"><b>' + s.items + '</b><span>items to track</span></div></div>' +
    (items.length ? '<div class="jb-pv-items">' + shown.map(function(n){ return '<div><span>' + escHtml(n) + '</span><b>' + s.byItem[n] + '</b></div>'; }).join('') +
      (items.length > 6 ? '<button type="button" class="jb-link" onclick="_jb.showAllItems=!_jb.showAllItems;wtJbRefresh([\'preview\'])">' + (_jb.showAllItems ? 'Show fewer' : 'Show all ' + items.length) + '</button>' : '') + '</div>' : '') +
    '<div class="jb-pv-note">Each item is tracked through ' + WT_PHASES.length + ' steps: ' + WT_PHASES.map(function(ph){ return ph.label; }).join(', ') + '.' + (_wo1 ? ' Team: the techs on ' + escHtml(_wo1.woNumber || 'the work order') + '.' : '') + '</div>' +
    (warn.length ? '<div class="jb-warns">' + warn.map(function(x){ return '<button type="button" class="jb-w ' + x[0] + '" onclick="wtJbGo(\'' + x[2] + '\')">' + (x[0] === 'need' ? '● ' : x[0] === 'warn' ? '▲ ' : 'ⓘ ') + escHtml(x[1]) + '</button>'; }).join('') + '</div>' : '<div class="jb-ready">✓ Ready to create</div>') +
    '<button type="button" class="btn btn-primary jb-create" id="wiz-create-btn" ' + (blocked ? 'disabled' : '') + ' onclick="wtJbCreate()">' + (blocked ? 'Finish the items marked ●' : 'Create project — ' + s.items + ' items') + '</button>' +
    '<button type="button" class="jb-cancel" onclick="wtJbCancel()">Cancel</button>';
}
function wtJbGo(id){
  if (!id) return; var el = document.getElementById(id); if (!el) return;
  el.scrollIntoView({ behavior:'smooth', block:'center' });
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) setTimeout(function(){ el.focus(); }, 300);
  else { el.classList.add('jb-flash'); setTimeout(function(){ el.classList.remove('jb-flash'); }, 1200); }
}
function _wtJbMobileBar(){
  var s = wtPlanSummary(), blocked = !_wiz.proj.jobId || !(_wiz.proj.name || '').trim() || !s.units || !s.items;   // r695: no work order → no Create
  return '<div class="jb-mbar"><div><b>' + s.items + '</b> items · ' + s.units + (_wiz.proj.shape === 'commercial' ? ' areas' : ' units') + (s.untyped ? ' · <span class="w">' + s.untyped + ' untyped</span>' : '') + '</div>' +
    '<button type="button" class="btn btn-primary btn-sm" ' + (blocked ? 'disabled' : '') + ' onclick="wtJbCreate()">Create</button></div>';
}
function wtRenderBuilder(){
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'builder';
  _wtJbStyles();
  var com = _wiz.proj.shape === 'commercial';
  el.innerHTML =
    '<div class="jb" data-nofit>' +   // the builder lays itself out on phones; the app-wide phone fitter (phonefit.js) keeps out
      '<div class="jb-top"><button type="button" class="jb-back" onclick="wtJbCancel()">← Projects</button><h2>New project</h2><button type="button" class="jb-link jb-iv-open" onclick="wtIvStart(1)" title="Answer a few questions and they fill in this page">↺ Step-by-step</button><span class="jb-saved" id="wiz-save-badge">✓ Draft saved</span></div>' +
      '<div class="jb-cols"><div class="jb-main">' +
        _wtSec(1, 'The job', 'Start from the work order and most of this fills itself in.', '<div id="jb-s1b">' + _wtJbS1() + '</div>', 'jb-s1') +
        _wtSec(2, com ? 'Buildings & floors' : 'Buildings, floors & units', com ? 'Which floors the work is on.' : 'Type the floors and how many units on each — the units appear below as you type.', '<div id="jb-s2b">' + _wtJbS2() + '</div>', 'jb-s2') +
        _wtSec(3, com ? 'Areas & what goes in them' : 'Unit types', com ? 'Name each area from the plans and type how many of each item it gets.' : 'Each type brings its own outlets and devices. Paint them onto the units.', '<div id="jb-units">' + (com ? _wtJbS3Com() : _wtJbS3Apts()) + '</div>', 'jb-s3') +
        _wtSec(4, 'What gets installed', com ? 'Systems on this job (for the report).' : 'Only items from the systems you pick are made.', '<div id="jb-systems">' + _wtJbSystems() + '</div><div id="jb-contents">' + _wtJbContents() + '</div>', 'jb-s4') +
      '</div><aside class="jb-side"><div class="jb-preview" id="jb-preview">' + _wtJbPreview() + '</div></aside></div>' +
      '<div id="jb-mbar-wrap">' + _wtJbMobileBar() + '</div>' +
    '</div>';
  setTimeout(wtJbFollow, 0);
}
// Redraw only the parts that changed, so the box being typed in keeps its focus
function wtJbRefresh(parts){
  var set = function(id, html){ var e = document.getElementById(id); if (e) e.innerHTML = html; };
  var com = _wiz.proj.shape === 'commercial';
  (parts || []).forEach(function(p){
    if (p === 'units') set('jb-units', com ? _wtJbS3Com() : _wtJbS3Apts());
    else if (p === 'preview') { set('jb-preview', _wtJbPreview()); set('jb-mbar-wrap', _wtJbMobileBar()); if (parts.indexOf('contents') < 0) set('jb-contents', _wtJbContents()); setTimeout(wtJbFollow, 0); }   // r684: section 4 follows every paint ("Make all" left it saying "give units a type")
    else if (p === 'systems') set('jb-systems', _wtJbSystems());
    else if (p === 'contents') set('jb-contents', _wtJbContents());
    else if (p === 'palette' || p === 'typeCounts') { var pe = document.getElementById('jb-palette'); if (pe && !com) pe.outerHTML = _wtJbPalette(); if (p === 'typeCounts') set('jb-contents', _wtJbContents()); }
    else if (p === 'unitsHeads') document.querySelectorAll('[data-bh]').forEach(function(h){ var b = _wiz.buildings[+h.getAttribute('data-bh')]; if (b) h.textContent = b.name; });
    else if (/^bline\d+$/.test(p)) { var bi = +p.slice(5), s = document.querySelector('#jb-bline' + bi + ' .jb-bl-sum'); if (s) s.innerHTML = escHtml(_wtRangeText(_wiz.buildings[bi])) + ((_wiz.buildings[bi].plan || {}).manual ? ' <span class="jb-tag">edited by hand</span>' : ''); }
  });
}
async function wtJbCancel(){
  var s = wtPlanSummary();
  if ((s.units || (_wiz.proj.name || '').trim()) && !(await showConfirm('Leave the builder? Your job is kept as a draft on this device — pick it up from "+ New Project".', { title:'Leave the builder', okLabel:'Leave' }))) return;
  WT.view = 'list'; wtRenderProjectList();
}
async function wtJbCreate(){
  var s = wtPlanSummary();
  if (!_wiz.proj.jobId) { wtJbGo('jb-s1'); wtJbHint('Pick the work order first — every project belongs to one.'); return; }   // r695 (Joe #3)
  if (!(_wiz.proj.name || '').trim()) { wtJbGo('jb-name'); wtJbHint('Give the project a name first.'); return; }
  if (!s.units) { wtJbGo('jb-s2'); return; }
  if (!s.items) { wtJbGo('jb-s3'); wtJbHint('Give the units a type first — that is what makes their items.'); return; }
  if (_wiz.proj.startDate && _wiz.proj.targetDate && _wiz.proj.targetDate < _wiz.proj.startDate) { showToast('Target finish is before the start date', 'warning'); wtJbGo('jb-target'); return; }
  if (_wiz.proj.shape !== 'commercial' && s.untyped && !(await showConfirm(s.untyped + ' unit' + (s.untyped === 1 ? ' has' : 's have') + ' no type, so ' + (s.untyped === 1 ? 'it gets' : 'they get') + ' no items. You can add items to them later. Create anyway?', { title:'Units without a type', okLabel:'Create anyway' }))) return;
  var _wo = _wiz.proj.jobId ? (DB.workOrders || []).find(function(x){ return x.id === _wiz.proj.jobId; }) : null, _has = wtJbTrackedBy(_wo);
  if (_has) { showToast('That work order is already tracked in "' + (_has.name || 'another project') + '". Pick a different work order.', 'error', 9000); wtJbGo('jb-s1'); return; }   // one project per work order
  _wiz.proj.name = _wiz.proj.name.trim();
  if (typeof wtCreateProject === 'function') await wtCreateProject();
}

// ─── NEXT STEPS (after create) ──────────────────────────────────────────────────────────────────────────────────
function _wtNsKey(pid){ return 'wtNextSteps_' + pid; }
function wtNextStepsState(pid){ try { return JSON.parse(localStorage.getItem(_wtNsKey(pid)) || 'null'); } catch(e){ return null; } }
function wtNextStepsSet(pid, o){ try { localStorage.setItem(_wtNsKey(pid), JSON.stringify(o)); } catch(e){} }
function wtNextStepsCard(p){
  if (!p || !wtCanManage || !wtCanManage()) return '';
  var st = wtNextStepsState(p.id); if (!st || st.dismissed) return '';
  _wtJbStyles();   // the card's look lives with the builder's styles; a reload can land here first
  var d = (typeof wtProjData === 'function') ? wtProjData() : {};
  var steps = [
    // r695 (Joe #4): the team is the work order's techs — set on the work order, not here
    { done: wtWOTeamNames(p).length > 0, t:'Put techs on ' + ((wtProjWO(p) || {}).woNumber || 'the work order'), s:'The techs on the work order are this job\'s team — they get a bell and see it on their phone.', btn:'Open WO', fn:'wtOpenProjWO()' },
    { done: !!p.target_date, t:'Set a target finish', s:'So the list can tell you On track or Behind.', btn:'Set date', fn:'wtEditProject(\'date\')' },
    { done: !!st.field, t:'Show the crew Field View', s:'Big buttons to check off work, unit by unit.', btn:'Open', fn:'wtNextStepsField()' }
  ];
  var left = steps.filter(function(x){ return !x.done; }).length;
  if (!left) { st.dismissed = true; wtNextStepsSet(p.id, st); return ''; }
  return '<div class="card jb-ns" data-nofit><div class="jb-ns-h"><div><b>🎉 Project created — ' + (steps.length - left) + ' of ' + steps.length + ' set up</b><span>A few quick things and your crew can start.</span></div>' +
      '<button type="button" class="jb-link" onclick="wtNextStepsDismiss(\'' + p.id + '\')">Hide</button></div>' +
    '<div class="jb-ns-list">' + steps.map(function(x){
      return '<div class="jb-ns-i' + (x.done ? ' done' : '') + '"><span class="jb-ns-c">' + (x.done ? '✓' : '') + '</span><div><b>' + x.t + '</b><span>' + x.s + '</span></div>' + (x.done ? '' : '<button type="button" class="btn btn-outline btn-sm" onclick="' + x.fn + '">' + x.btn + '</button>') + '</div>';
    }).join('') + '</div></div>';
}
function wtNextStepsDismiss(pid){ var st = wtNextStepsState(pid) || {}; st.dismissed = true; wtNextStepsSet(pid, st); if (typeof wtRenderDashboard === 'function') wtRenderDashboard(); }
function wtNextStepsField(){ if (WT.proj) { var st = wtNextStepsState(WT.proj.id) || {}; st.field = true; wtNextStepsSet(WT.proj.id, st); } if (typeof wtNav === 'function') wtNav('field'); }

// ─── STANDARDS EDITOR: systems list ─────────────────────────────────────────────────────────────────────────────
function wtOpenStandardsEditor(what){
  if (what !== 'systems') return;
  var sys = JSON.parse(JSON.stringify(wtGetSystems()));
  var types = []; wtGetCatalog().forEach(function(c){ if (c.item_type && types.indexOf(c.item_type) < 0) types.push(c.item_type); });
  window._wtSysEdit = sys;
  var row = function(s, i){
    return '<div class="jb-se-row"><input class="form-control" value="' + escHtml(s.icon || '') + '" style="width:54px" oninput="_wtSysEdit[' + i + '].icon=this.value" aria-label="Icon">' +
      '<input class="form-control" value="' + escHtml(s.label) + '" oninput="_wtSysEdit[' + i + '].label=this.value" aria-label="System name">' +
      '<input class="form-control" value="' + escHtml(s.desc || '') + '" oninput="_wtSysEdit[' + i + '].desc=this.value" placeholder="Short description" aria-label="Description">' +
      '<div class="jb-se-types">' + types.map(function(t){ var on = (s.item_types || []).indexOf(t) >= 0;
        return '<label><input type="checkbox"' + (on ? ' checked' : '') + ' onchange="var a=_wtSysEdit[' + i + '].item_types=_wtSysEdit[' + i + '].item_types||[];var k=a.indexOf(\'' + t + '\');if(this.checked&&k<0)a.push(\'' + t + '\');if(!this.checked&&k>=0)a.splice(k,1)"> ' + escHtml(t.replace(/_/g, ' ')) + '</label>'; }).join('') + '</div>' +
      '<button type="button" class="jb-x" aria-label="Remove system" onclick="_wtSysEdit.splice(' + i + ',1);wtOpenStandardsEditor._redraw()">✕</button></div>';
  };
  wtOpenStandardsEditor._redraw = function(){ var b = document.getElementById('jb-se-body'); if (b) b.innerHTML = _wtSysEdit.map(row).join(''); };
  var html = '<div class="modal-overlay open" id="jb-se-modal" style="z-index:10003"><div class="modal-box" style="max-width:860px;max-height:90vh;display:flex;flex-direction:column">' +
    '<div class="modal-head"><h3>Systems — saved for everyone</h3><button class="btn-icon" onclick="document.getElementById(\'jb-se-modal\').remove()">✕</button></div>' +
    '<div class="modal-body" style="overflow:auto"><p style="margin:0 0 10px;font-size:13px;color:#546e7a">A system decides which kinds of items get made in each unit. Tick the item kinds each system covers. An item kind no system covers is always made.</p>' +
      '<div id="jb-se-body">' + sys.map(row).join('') + '</div>' +
      '<button type="button" class="jb-add" onclick="_wtSysEdit.push({id:\'sys_\'+Date.now(),label:\'New system\',icon:\'•\',desc:\'\',item_types:[]});wtOpenStandardsEditor._redraw()">+ Add a system</button></div>' +
    '<div class="modal-foot"><button class="btn btn-outline" onclick="document.getElementById(\'jb-se-modal\').remove()">Cancel</button>' +
      '<button class="btn btn-primary" data-save-main onclick="wtSaveSystemsEdit()">Save for everyone</button></div></div></div>';
  var e = document.getElementById('jb-se-modal'); if (e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}
async function wtSaveSystemsEdit(){
  DB.wtSystems = (window._wtSysEdit || []).filter(function(s){ return String(s.label || '').trim(); });
  var ok = await wtSaveStandards({ now:true });
  if (ok) { var e = document.getElementById('jb-se-modal'); if (e) e.remove(); if (WT.view === 'builder') wtJbRefresh(['systems', 'contents', 'preview', 'palette']); }
}

// ─── KEEP "YOUR JOB" IN VIEW ────────────────────────────────────────────────────────────────────────────────────
// CSS sticky can't work here (the app's .content box has overflow:auto but the window is what scrolls), so the card
// is moved with the scroll: it stays under the top bar and never runs past the end of the builder.
function wtJbFollow(){
  var side = document.querySelector('.jb-side'), pv = document.getElementById('jb-preview'), cols = document.querySelector('.jb-cols');
  if (!side || !pv || !cols) return;
  if (window.innerWidth <= 860) {
    pv.style.transform = '';
    // phones: sit the Create bar just above the app's bottom menu (and the staging banner), never under them
    var mb = document.querySelector('.jb-mbar');
    if (mb) {
      var lift = 0;
      ['mobile-nav', 'probid-staging-banner'].forEach(function(id){ var e = document.getElementById(id); if (e && e.offsetHeight && getComputedStyle(e).display !== 'none') lift += e.getBoundingClientRect().height; });
      var mz = (mb.offsetHeight ? mb.getBoundingClientRect().height / mb.offsetHeight : 1) || 1;
      mb.style.bottom = Math.round(lift / mz) + 'px';
    }
    return;
  }
  // The app's Text size setting zooms the page: screen pixels ÷ zoom = the card's own pixels
  var z = (pv.offsetHeight ? pv.getBoundingClientRect().height / pv.offsetHeight : 1) || 1;
  var top = 72, r = side.getBoundingClientRect(), c = cols.getBoundingClientRect();
  var shift = Math.max(0, (top - r.top) / z);
  shift = Math.min(shift, Math.max(0, c.height / z - pv.offsetHeight));
  pv.style.transform = shift ? 'translateY(' + Math.round(shift) + 'px)' : '';
}
if (typeof window !== 'undefined' && window.addEventListener) { window.addEventListener('scroll', wtJbFollow, true); window.addEventListener('resize', wtJbFollow); }

// ─── STYLES (once) ──────────────────────────────────────────────────────────────────────────────────────────────
// ─── r701 (Joe 12/27 #13): JOB SETUP INTERVIEW — the front door ──────────────────────────────────────────────
// "A lot of times people say, where should I start?" A few questions, one per screen, that fill in the SAME draft the
// full page edits (_wiz) with the SAME helpers. Skip at any point lands on the full page with what was answered; the
// review's Create is the page's own wtJbCreate (one plan function, rule 232). Nothing new is stored.
var _iv = { step:1, wantAreas:0 };
var WT_IV_SKIP_KEY = 'wtIvSkip';
function wtIvSkipPref(){ try { return localStorage.getItem(WT_IV_SKIP_KEY) === '1'; } catch(e){ return false; } }
function wtIvSetSkipPref(on){ try { if (on) localStorage.setItem(WT_IV_SKIP_KEY, '1'); else localStorage.removeItem(WT_IV_SKIP_KEY); } catch(e){} }
function wtIvSteps(){
  var com = _wiz.proj.shape === 'commercial';
  return [
    { id:'wo',    title:'Which work order is this job for?' },
    { id:'kind',  title:'What kind of job is it?' },
    { id:'bldg',  title:'How many buildings?' },
    { id:'floors',title: com ? 'Which floors, and how many areas?' : 'Floors and units' },
    { id:'types', title: com ? 'What will you count in each area?' : 'What type are the units?' },
    { id:'sys',   title:'What gets installed?' },
    { id:'dates', title:'Dates and hours' },
    { id:'review',title:'Here\'s your job' }
  ];
}
function wtIvStart(step){
  _iv.step = step || 1;
  var b0 = _wiz.buildings[0];
  _iv.wantAreas = (_wiz.proj.shape === 'commercial' && b0 && b0.floors && b0.floors[0]) ? (b0.floors[0].rooms || []).length : 0;
  WT.view = 'builder';
  wtIvRender();
  try { window.scrollTo(0, 0); } catch(e) {}
}
function wtIvSave(){ if (typeof wtWizSaveDraft === 'function') wtWizSaveDraft(); }
function wtIvCanNext(){
  var st = wtIvSteps()[_iv.step - 1]; if (!st) return false;
  if (st.id === 'wo') return !!_wiz.proj.jobId;
  if (st.id === 'floors') { var p = (_wiz.buildings[0] || {}).plan || {}; return _wiz.proj.shape === 'commercial' ? true : (parseInt(p.perFloor, 10) > 0); }
  return true;
}
function wtIvNext(){ if (!wtIvCanNext()) return; if (_iv.step < wtIvSteps().length) { _iv.step++; wtIvRender(); } }
function wtIvBack(){ if (_iv.step > 1) { _iv.step--; wtIvRender(); } }
function wtIvToPage(){ wtIvSave(); wtRenderBuilder(); if (typeof wtScrollTop === 'function') wtScrollTop(); try { window.scrollTo(0, 0); } catch(e) {} }
async function wtIvCreate(){ wtIvSave(); wtRenderBuilder(); await wtJbCreate(); }   // the page's own Create: same checks, same plan

// answers → the draft (each one the way the page would set it)
function wtIvPickWO(woId){
  var w = (DB.workOrders || []).find(function(x){ return x.id === woId; });
  if (w && wtJbTrackedBy(w)) { wtJbOpenTracked(wtJbTrackedBy(w).id); return; }
  wtJbPickWO(woId, true); wtIvRender();
}
function wtIvWOSearch(q){
  var box = document.getElementById('jbiv-wo-results'); if (!box) return;
  if (!String(q || '').trim()) { box.innerHTML = ''; return; }
  var list = (typeof wtWizWOMatches === 'function') ? wtWizWOMatches(q) : [];
  box.innerHTML = list.length ? list.map(function(w){
    var has = wtJbTrackedBy(w);
    return '<button type="button" class="jb-wo-opt' + (has ? ' jb-wo-has' : '') + '" onclick="wtIvPickWO(\'' + escHtml(w.id).replace(/'/g, '') + '\')"><b>' + escHtml(w.woNumber || '') + '</b> · ' + escHtml(w.customerName || '') +
      '<span>' + (has ? 'Already tracked in “' + escHtml(has.name || '') + '” — click to open it' : escHtml(wtPlainText(w.description || '').slice(0, 70))) + '</span></button>';
  }).join('') : '<div class="jb-wo-none">No work order matches “' + escHtml(q) + '”</div>';
}
function _wtIvNameBuildings(){
  var n = _wiz.buildings.length, first = _wiz.buildings[0]; if (!first) return;
  _wiz.proj.structureType = n > 1 ? 'multi' : 'single';
  if (n === 1 && /^Building [A-Z]$/.test(first.name)) first.name = 'Main Building';
  if (n > 1 && first.name === 'Main Building') first.name = 'Building A';
}
function wtIvSetKind(shape){
  if (_wiz.proj.shape !== shape) {
    var n = Math.max(1, (_wiz.buildings || []).length);
    _wiz.proj.shape = shape; _jb.paint = ''; _iv.wantAreas = 0;
    _wiz.buildings = []; for (var i = 0; i < n; i++) _wiz.buildings.push(wtNewBuilding(i));
    wtIvSave();
  }
  _wtIvNameBuildings(); wtIvSave();   // one building = "Main Building", as the full page names it
  wtIvNext();
}
// N buildings laid out like the first one (the page's ⧉ Copy does the same)
function wtIvSetBuildings(n){
  n = Math.max(1, Math.min(26, parseInt(n, 10) || 1));
  _wiz.proj.structureType = n > 1 ? 'multi' : 'single';   // before making buildings: wtNewBuilding names them from it
  var first = _wiz.buildings[0] || wtNewBuilding(0);
  var list = [first];
  for (var i = 1; i < n; i++) {
    var b = _wiz.buildings[i] || wtNewBuilding(i);
    b.plan = JSON.parse(JSON.stringify(first.plan || {})); b.type = first.type;
    if (_wiz.proj.shape === 'commercial') wtApplyCommercialFloors(b); else wtApplyPlan(b);
    list.push(b);
  }
  _wiz.buildings = list;
  _wtIvNameBuildings();
  wtIvApplyAreas();
  wtIvSave(); wtIvRender();
}
// floors / units: the same plan on every building (each can differ on the full page)
function wtIvPlan(field, val){
  _wiz.buildings.forEach(function(b){
    if (!b.plan) b.plan = { floorFrom:1, floorTo:1, perFloor:0, style:'floor', prefix:'' };
    if (field === 'style') b.plan.style = val;
    else { var n = parseInt(val, 10); b.plan[field] = isNaN(n) ? '' : n; }
    if (field === 'floorFrom' && b.plan.floorTo !== '' && b.plan.floorFrom > b.plan.floorTo) b.plan.floorTo = b.plan.floorFrom;
    b.plan.manual = false;
    if (_wiz.proj.shape === 'commercial') wtApplyCommercialFloors(b); else wtApplyPlan(b);
  });
  wtIvApplyAreas();
  wtIvSave(); wtIvRefreshLine();
}
// commercial: N areas on every floor, named "Area 1…" to rename from the plans (names already typed are kept)
function wtIvSetAreas(n){ _iv.wantAreas = Math.max(0, Math.min(60, parseInt(n, 10) || 0)); wtIvApplyAreas(); wtIvSave(); wtIvRefreshLine(); }
function wtIvApplyAreas(){
  if (_wiz.proj.shape !== 'commercial') return;
  var want = _iv.wantAreas;
  _wiz.buildings.forEach(function(b){ (b.floors || []).forEach(function(f){
    f.rooms = f.rooms || [];
    while (f.rooms.length < want) f.rooms.push({ id:'r_' + Math.random().toString(36).slice(2), number:'Area ' + (f.rooms.length + 1), unitType:'', counts:{} });
    if (f.rooms.length > want) f.rooms = f.rooms.slice(0, want);
  }); });
}
function wtIvSetType(typeId){
  _wiz.buildings.forEach(function(b){ (b.floors || []).forEach(function(f){ (f.rooms || []).forEach(function(r){ r.unitType = typeId; }); }); if (b.plan) b.plan.defaultType = typeId; });
  _jb.paint = typeId || '';
  wtIvSave(); wtIvRender();
}
function wtIvToggleCol(cid){
  var cols = wtWizAreaCols().slice(), i = cols.indexOf(cid);
  if (i >= 0) cols.splice(i, 1); else cols.push(cid);
  _wiz.proj.areaCols = cols;
  wtIvSave(); wtIvRender();
}
function wtIvToggleSystem(id){
  var s = _wiz.proj.systems = _wiz.proj.systems || [];
  var i = s.indexOf(id); if (i >= 0) s.splice(i, 1); else s.push(id);
  wtIvSave(); wtIvRender();
}
function wtIvSetField(field, val){ wtJbSet(field, val, false); }   // same rules as the page (budget hours → number or blank)

// screens
function _wtIvRangeLine(){
  var b = _wiz.buildings[0]; if (!b) return '';
  var s = wtPlanSummary(), nb = _wiz.buildings.length;
  if (_wiz.proj.shape === 'commercial') {
    var fl = (b.floors || []).length;
    return fl + ' floor' + (fl === 1 ? '' : 's') + (nb > 1 ? ' in each building' : '') + ' · ' + s.units + ' area' + (s.units === 1 ? '' : 's') + ' in all';
  }
  return (nb > 1 ? 'Each building: ' : '') + _wtRangeText(b) + (nb > 1 ? ' · ' + nb + ' buildings · ' + s.units + ' units in all' : '');
}
function wtIvRefreshLine(){
  var el = document.getElementById('jbiv-line'); if (el) el.textContent = _wtIvRangeLine();
  var nx = document.getElementById('jbiv-next'); if (nx) nx.disabled = !wtIvCanNext();
}
function _wtIvNum(label, val, onch, min, max, id){
  return '<label class="jbiv-num"><span>' + label + '</span><input id="' + id + '" type="number" inputmode="numeric" min="' + min + '" max="' + max + '" value="' + escHtml(val === '' || val == null ? '' : String(val)) + '" oninput="' + onch + '"></label>';
}
function _wtIvBody(st){
  var p = _wiz.proj, com = p.shape === 'commercial', b0 = _wiz.buildings[0] || {}, pl = b0.plan || {};
  if (st.id === 'wo') {
    var w = p.jobId ? (DB.workOrders || []).find(function(x){ return x.id === p.jobId; }) : null;
    if (w) return '<div class="jb-wo-picked"><div><b>' + escHtml(w.woNumber || '') + '</b> · ' + escHtml(w.customerName || '') + '<span>' + escHtml(wtPlainText(w.description || '').slice(0, 90)) + '</span></div>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="wtJbPickWO(\'\',true);wtIvRender()">Change</button></div>' +
      '<p class="jbiv-help">It filled in the name' + (p.budgetHours != null ? ', budget hours' : '') + ' and customer. The techs on it are the team.</p>' +
      '<div class="jb-field" style="margin-top:12px"><label for="jbiv-name">Project name</label><input id="jbiv-name" class="form-control" value="' + escHtml(p.name || '') + '" oninput="wtIvSetField(\'name\',this.value)"></div>';
    return '<input id="jbiv-wo-q" class="form-control jbiv-big" autocomplete="off" placeholder="🔎  Type a WO number or customer" oninput="wtIvWOSearch(this.value)">' +
      '<div id="jbiv-wo-results" class="jbiv-results"></div>' +
      '<p class="jbiv-help">Every project belongs to a work order — its techs are the team, and it\'s what gets billed. No work order yet? Make it in Work Orders first.</p>';
  }
  if (st.id === 'kind') {
    var c = function(id, t, d, ic){ return '<button type="button" class="jb-choice jbiv-choice' + ((p.shape || 'apartments') === id ? ' on' : '') + '" onclick="wtIvSetKind(\'' + id + '\')"><span class="jb-ic">' + ic + '</span><b>' + t + '</b><span>' + d + '</span></button>'; };
    return '<div class="jbiv-choices">' + c('apartments', 'Apartments / units', 'Floors of numbered units. Each unit type brings its own outlets and devices.', '🏢') +
      c('commercial', 'Commercial', 'Floors of areas you name (offices, rooms, closets) with a count of each item.', '🏬') + '</div>';
  }
  if (st.id === 'bldg') {
    var n = _wiz.buildings.length;
    return '<div class="jbiv-count"><button type="button" class="jbiv-pm" aria-label="One less building" onclick="wtIvSetBuildings(' + (n - 1) + ')"' + (n <= 1 ? ' disabled' : '') + '>−</button>' +
        '<input id="jbiv-bcount" type="number" inputmode="numeric" min="1" max="26" value="' + n + '" aria-label="Number of buildings" onchange="wtIvSetBuildings(this.value)">' +
        '<button type="button" class="jbiv-pm" aria-label="One more building" onclick="wtIvSetBuildings(' + (n + 1) + ')"' + (n >= 26 ? ' disabled' : '') + '>+</button></div>' +
      '<div class="jbiv-quick">' + [1, 2, 3, 4].map(function(k){ return '<button type="button" class="jb-pill' + (k === n ? ' on' : '') + '" onclick="wtIvSetBuildings(' + k + ')">' + k + '</button>'; }).join('') + '</div>' +
      '<p class="jbiv-help">' + escHtml(_wiz.buildings.map(function(b){ return b.name; }).join(', ')) + ' — you can rename them on the next page. Each one starts laid out the same; change any on the full page.</p>';
  }
  if (st.id === 'floors') {
    var nums = '<div class="jbiv-row">' + _wtIvNum('First floor', pl.floorFrom != null ? pl.floorFrom : 1, 'wtIvPlan(\'floorFrom\',this.value)', -5, 99, 'jbiv-ff') +
      _wtIvNum('Last floor', pl.floorTo != null ? pl.floorTo : 1, 'wtIvPlan(\'floorTo\',this.value)', -5, 99, 'jbiv-ft') +
      (com ? _wtIvNum('Areas on each floor', _iv.wantAreas || '', 'wtIvSetAreas(this.value)', 0, 60, 'jbiv-areas')
           : _wtIvNum('Units on each floor', pl.perFloor || '', 'wtIvPlan(\'perFloor\',this.value)', 0, 300, 'jbiv-per')) + '</div>';
    var style = com ? '' : '<div class="jbiv-row"><span class="jbiv-lbl">Unit numbers</span><div class="jb-pills">' +
      '<button type="button" class="jb-pill' + (pl.style !== 'plain' ? ' on' : '') + '" onclick="wtIvPlan(\'style\',\'floor\');wtIvRender()">101, 102 … 201</button>' +
      '<button type="button" class="jb-pill' + (pl.style === 'plain' ? ' on' : '') + '" onclick="wtIvPlan(\'style\',\'plain\');wtIvRender()">1, 2, 3 …</button></div></div>';
    return nums + style + '<div class="jbiv-line" id="jbiv-line">' + escHtml(_wtIvRangeLine()) + '</div>' +
      '<p class="jbiv-help">' + (com ? 'Areas get names like "Area 1" — rename them from the plans on the next page. Leave it at 0 to add them there instead.' : 'A floor with a different count? Fix it on the full page with ✎ Numbers.') + '</p>';
  }
  if (st.id === 'types') {
    if (com) {
      var cols = wtWizAreaCols(), cat = wtGetCatalog();
      return '<div class="jbiv-cols">' + cat.map(function(ci){ var on = cols.indexOf(ci.id) >= 0;
        return '<button type="button" class="jb-sysb' + (on ? ' on' : '') + '" aria-pressed="' + on + '" onclick="wtIvToggleCol(\'' + escHtml(ci.id).replace(/'/g, '') + '\')"><span>' + (on ? '✓' : '+') + '</span><b>' + escHtml(ci.name) + '</b></button>'; }).join('') + '</div>' +
        '<p class="jbiv-help">These become the columns you type counts into on the next page (e.g. 4 outlets in a conference room).</p>';
    }
    var types = wtUnitTypesList(), sum = wtPlanSummary(), allType = '';
    var typed = Object.keys(sum.byType); if (typed.length === 1 && !sum.untyped) allType = typed[0];
    return '<div class="jbiv-types">' + types.map(function(u){
        var n = wtPlanRoomItems({ unitType:u.id }, 'apartments', _wiz.proj.systems).length;
        return '<button type="button" class="jb-type' + (allType === u.id ? ' on' : '') + '" style="--tc:' + u.color + '" onclick="wtIvSetType(\'' + escHtml(u.id).replace(/'/g, '') + '\')"><b>' + escHtml(u.id) + '</b><span>' + n + ' item' + (n === 1 ? '' : 's') + ' each</span></button>';
      }).join('') + '</div>' +
      '<button type="button" class="jb-choice jbiv-mixed' + (!allType ? ' on' : '') + '" onclick="wtIvSetType(\'\')"><b>Mixed</b><span>Different types — I\'ll paint them onto the units on the next page.</span></button>' +
      '<p class="jbiv-help">' + (allType ? 'All ' + sum.units + ' units are ' + escHtml(allType) + '. Change single units on the next page.' : 'Pick one type for all the units, or Mixed.') + '</p>';
  }
  if (st.id === 'sys') {
    var on = _wiz.proj.systems || [];
    return '<div class="jb-sys">' + wtGetSystems().map(function(sy){ var sel = on.indexOf(sy.id) >= 0;
      return '<button type="button" class="jb-sysb' + (sel ? ' on' : '') + '" aria-pressed="' + sel + '" onclick="wtIvToggleSystem(\'' + escHtml(sy.id).replace(/'/g, '') + '\')"><span>' + (sy.icon || '•') + '</span><b>' + escHtml(sy.label) + '</b><i>' + escHtml(sy.desc || '') + '</i><em>' + (sel ? '✓' : '+') + '</em></button>'; }).join('') + '</div>' +
      '<p class="jbiv-help">' + (com ? 'For the report.' : 'Only items from the systems you pick are made.') + '</p>';
  }
  if (st.id === 'dates') {
    var w2 = p.jobId ? (DB.workOrders || []).find(function(x){ return x.id === p.jobId; }) : null;
    var qh = (w2 && typeof wtQuoteHoursForWO === 'function') ? wtQuoteHoursForWO(w2) : null;
    return '<div class="jbiv-row"><label class="jbiv-num"><span>Start</span><input id="jbiv-start" type="date" value="' + escHtml(p.startDate || '') + '" onchange="wtIvSetField(\'startDate\',this.value)"></label>' +
      '<label class="jbiv-num"><span>Target finish</span><input id="jbiv-target" type="date" value="' + escHtml(p.targetDate || '') + '" onchange="wtIvSetField(\'targetDate\',this.value)"></label>' +
      '<label class="jbiv-num"><span>Budget hours</span><input id="jbiv-budget" type="number" min="0" step="0.5" value="' + escHtml(p.budgetHours != null ? String(p.budgetHours) : '') + '" placeholder="Optional" oninput="wtIvSetField(\'budgetHours\',this.value)"></label></div>' +
      '<p class="jbiv-help">All optional. ' + (qh != null && p.budgetHours === qh ? 'Budget hours came from the quote. ' : '') + 'With a target finish the list can say On track / Behind.</p>';
  }
  // review
  var s = wtPlanSummary(), unitWord = com ? 'area' : 'unit';
  var miss = [];
  if (!p.jobId) miss.push(['need', 'Pick the work order', 1]);
  if (!(p.name || '').trim()) miss.push(['need', 'Give the project a name', 1]);
  if (!s.units) miss.push(['need', com ? 'Add areas (or add them on the full page)' : 'Set units per floor', 4]);
  if (s.units && !s.items) miss.push([com ? 'warn' : 'need', com ? 'Type how many of each item the areas get — on the full page' : 'Give the units a type', 5]);
  else if (!com && s.untyped) miss.push(['warn', s.untyped + ' unit' + (s.untyped === 1 ? '' : 's') + ' still need a type — paint them on the full page', 5]);
  if (com && s.items && s.emptyAreas) miss.push(['warn', s.emptyAreas + ' area' + (s.emptyAreas === 1 ? ' has' : 's have') + ' no item counts — add them on the full page', 4]);   // same warning as the page
  if (p.startDate && p.targetDate && p.targetDate < p.startDate) miss.push(['need', 'Target finish is before the start date', 7]);
  var blocked = miss.some(function(x){ return x[0] === 'need'; }) || !s.items;
  return '<div class="jb-kpis"><div><b>' + s.buildings + '</b><span>building' + (s.buildings === 1 ? '' : 's') + '</span></div><div><b>' + s.floors + '</b><span>floor' + (s.floors === 1 ? '' : 's') + '</span></div>' +
      '<div><b>' + s.units + '</b><span>' + unitWord + (s.units === 1 ? '' : 's') + '</span></div><div class="big"><b>' + s.items + '</b><span>items to track</span></div></div>' +
    '<div class="jbiv-sumname">' + escHtml((p.name || '').trim() || 'Untitled job') + '</div>' +
    (miss.length ? '<div class="jb-warns">' + miss.map(function(x){ return '<button type="button" class="jb-w ' + x[0] + '" onclick="_iv.step=' + x[2] + ';wtIvRender()">' + (x[0] === 'need' ? '● ' : '▲ ') + escHtml(x[1]) + '</button>'; }).join('') + '</div>' : '<div class="jb-ready">✓ Ready to create</div>') +
    '<div class="jbiv-final">' +
      (blocked ? '' : '<button type="button" class="btn btn-primary jbiv-create" onclick="wtIvCreate()">Create project — ' + s.items + ' items</button>') +
      '<button type="button" class="btn ' + (blocked ? 'btn-primary' : 'btn-outline') + '" onclick="wtIvToPage()">' + (blocked ? 'Finish on the full page →' : 'Fine-tune on the full page first') + '</button></div>';
}
function wtIvRender(){
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'builder';
  _wtJbStyles();
  var steps = wtIvSteps(); if (_iv.step > steps.length) _iv.step = steps.length; if (_iv.step < 1) _iv.step = 1;
  var st = steps[_iv.step - 1], last = _iv.step === steps.length;
  el.innerHTML =
    '<div class="jb jbiv" data-nofit data-jb-iv="' + st.id + '">' +
      '<div class="jb-top"><button type="button" class="jb-back" onclick="wtJbCancel()">← Projects</button><h2>New project</h2><span class="jb-saved" id="wiz-save-badge">✓ Draft saved</span></div>' +
      '<div class="jbiv-card">' +
        '<div class="jbiv-dots" aria-label="Question ' + _iv.step + ' of ' + steps.length + '">' + steps.map(function(x, i){ return '<span class="' + (i + 1 < _iv.step ? 'done' : i + 1 === _iv.step ? 'now' : '') + '"></span>'; }).join('') + '<em>' + _iv.step + ' of ' + steps.length + '</em></div>' +
        '<h3 class="jbiv-q">' + escHtml(st.title) + '</h3>' +
        '<div class="jbiv-body">' + _wtIvBody(st) + '</div>' +
        (last ? '' : '<div class="jbiv-nav">' +
          (_iv.step > 1 ? '<button type="button" class="btn btn-outline" onclick="wtIvBack()">← Back</button>' : '<span></span>') +
          (st.id === 'kind' ? '<span></span>' : '<button type="button" id="jbiv-next" class="btn btn-primary" onclick="wtIvNext()"' + (wtIvCanNext() ? '' : ' disabled') + '>Next →</button>') + '</div>') +
        (last && _iv.step > 1 ? '<div class="jbiv-nav"><button type="button" class="btn btn-outline" onclick="wtIvBack()">← Back</button><span></span></div>' : '') +
      '</div>' +
      '<div class="jbiv-skip"><button type="button" class="jb-link" onclick="wtIvToPage()">Skip — I\'ll fill in the full page</button>' +
        (_iv.step === 1 ? '<label class="jbiv-pref"><input type="checkbox" ' + (wtIvSkipPref() ? 'checked ' : '') + 'onchange="wtIvSetSkipPref(this.checked)"> Always start on the full page</label>' : '') + '</div>' +
    '</div>';
  setTimeout(function(){ var f = document.querySelector('.jbiv-body input:not([type=checkbox])'); if (f && window.innerWidth > 700 && st.id !== 'dates') { try { f.focus(); } catch(e){} } }, 0);
}
function _wtIvStyles(){
  return '' +
'.jbiv{max-width:720px;margin:0 auto}' +
'.jbiv-card{background:#fff;border:1px solid var(--jb-line);border-radius:16px;padding:22px 24px;box-shadow:0 1px 3px rgba(16,42,80,.06)}' +
'.jbiv-dots{display:flex;align-items:center;gap:6px;margin-bottom:14px}.jbiv-dots span{width:22px;height:6px;border-radius:3px;background:#dde5ef}.jbiv-dots span.done{background:#90caf9}.jbiv-dots span.now{background:var(--jb-b)}.jbiv-dots em{margin-left:auto;font-style:normal;font-size:12px;color:var(--jb-mut);font-weight:700}' +
'.jbiv-q{margin:0 0 16px;font-size:22px;font-weight:800;color:var(--jb-ink);line-height:1.25}' +
'.jbiv-body{min-height:150px}.jbiv-help{font-size:13px;color:var(--jb-mut);margin:12px 0 0}' +
'.jbiv-big{font-size:16px;padding:12px 14px;min-height:48px}.jbiv-results{margin-top:6px;display:flex;flex-direction:column;gap:6px;max-height:320px;overflow:auto}' +
'.jbiv-results .jb-wo-opt{border:1px solid var(--jb-line);border-radius:10px}' +
'.jbiv-choices{display:grid;grid-template-columns:1fr 1fr;gap:12px}.jbiv-choice{min-height:120px}' +
'.jbiv-count{display:flex;align-items:center;gap:12px}.jbiv-count input{width:90px;text-align:center;font-size:28px;font-weight:800;padding:8px;border:1px solid #c9d1dc;border-radius:12px}' +
'.jbiv-pm{width:52px;height:52px;border-radius:50%;border:1px solid #c9d1dc;background:#fff;font-size:26px;font-weight:800;color:var(--jb-b);cursor:pointer}.jbiv-pm:disabled{opacity:.35;cursor:default}' +
'.jbiv-quick{display:flex;gap:8px;margin-top:12px}.jbiv-quick .jb-pill{min-width:48px}' +
'.jbiv-row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:12px}.jbiv-lbl{font-size:12px;font-weight:700;color:var(--jb-mut);text-transform:uppercase;letter-spacing:.04em;width:100%}' +
'.jbiv-num{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:700;color:var(--jb-mut);text-transform:uppercase;letter-spacing:.04em}' +
'.jbiv-num input{width:150px;font-size:18px;font-weight:700;padding:10px 12px;border:1px solid #c9d1dc;border-radius:10px;min-height:48px;text-transform:none;letter-spacing:0}' +
'.jbiv-line{background:var(--jb-soft);border-radius:10px;padding:10px 12px;font-weight:700;color:var(--jb-ink);font-size:14px}' +
'.jbiv-types{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}.jbiv-mixed{width:100%;min-height:0}' +
'.jbiv-cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}' +
'.jbiv-nav{display:flex;justify-content:space-between;align-items:center;margin-top:20px;gap:10px}.jbiv-nav .btn{min-height:46px;padding:10px 22px;font-size:15px}' +
'.jbiv-skip{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin:14px 4px}.jbiv-pref{font-size:13px;color:var(--jb-mut);display:flex;gap:6px;align-items:center;cursor:pointer}' +
'.jbiv-sumname{font-size:18px;font-weight:800;color:var(--jb-ink);margin:14px 0 8px}.jbiv-final{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}.jbiv-final .btn{min-height:48px;font-size:15px;padding:10px 20px}' +
'.jb-iv-open{margin-left:8px}' +
'.jbiv-pref input{width:18px;height:18px;min-height:0;margin:0;flex:none}.jbiv-nav .btn:disabled{opacity:.4;cursor:not-allowed}' +
'body.dark-mode .jb-pill.on{background:#1565c0;border-color:#1565c0;color:#fff}.jbiv-num input[type=date]{width:180px}.jbiv-types .jb-type{min-width:112px;padding:10px 14px}' +
'@media (max-width:700px){.jbiv-card{padding:16px}.jbiv-q{font-size:19px}.jbiv-choices{grid-template-columns:1fr}.jbiv-num input{width:120px}.jbiv-nav .btn{flex:1}.jbiv-final .btn{width:100%}}' +
'body.dark-mode .jbiv-card,body.dark-mode .jbiv-pm,body.dark-mode .jbiv-results .jb-wo-opt{background:#1e1e1e;border-color:#3a3f45;color:#e6e6e6}' +
'body.dark-mode .jbiv-count input,body.dark-mode .jbiv-num input{background:#15181b;color:#e9eef3;border-color:#3a3f45}body.dark-mode .jbiv-dots span{background:#3a3f45}body.dark-mode .jbiv-dots span.done{background:#2f5d8a}body.dark-mode .jbiv-dots span.now{background:#64b5f6}';
}

function _wtJbStyles(){
  if (document.getElementById('jb-css')) return;
  var css = _wtIvStyles() +
'.jb{--jb-b:#1565c0;--jb-ink:#0d1b2a;--jb-mut:#5b6b7b;--jb-line:#e3e9f0;--jb-soft:#f5f8fc;padding-bottom:70px}' +
'.jb-top{display:flex;align-items:center;gap:14px;margin:0 0 14px}.jb-top h2{margin:0;font-size:22px;font-weight:800;color:var(--jb-ink)}' +
'.jb-back{border:none;background:none;color:var(--jb-b);font-weight:700;cursor:pointer;font-size:14px;padding:6px 0}' +
'.jb-saved{font-size:11px;color:#2e7d32;font-weight:700;opacity:0;transition:opacity .4s;margin-left:auto}' +
'.jb-cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:18px;align-items:start}' +
'.jb-side{position:relative}.jb-preview{will-change:transform}' +
'.jb-sec{background:#fff;border:1px solid var(--jb-line);border-radius:14px;padding:18px 20px;margin-bottom:14px;box-shadow:0 1px 2px rgba(16,42,80,.04)}' +
'.jb-sec-h{display:flex;gap:12px;align-items:flex-start;margin-bottom:14px}.jb-sec-h h3{margin:0;font-size:16px;font-weight:800;color:var(--jb-ink)}.jb-sec-h p{margin:2px 0 0;font-size:12.5px;color:var(--jb-mut)}' +
'.jb-num{flex:none;width:26px;height:26px;border-radius:50%;background:var(--jb-b);color:#fff;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center}' +
'.jb-field{margin-bottom:12px}.jb-field>label{display:block;font-size:11.5px;font-weight:700;color:var(--jb-mut);text-transform:uppercase;letter-spacing:.04em;margin-bottom:5px}.jb-field>label em{color:#c62828;font-style:normal}.jb-field>label small{text-transform:none;font-weight:500;letter-spacing:0}' +
'.jb-grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.jb-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}' +
'.jb-wo-search{position:relative}.jb-wo-results{position:absolute;left:0;right:0;top:100%;z-index:20;background:#fff;border:1px solid #c9d1dc;border-radius:10px;box-shadow:0 10px 28px rgba(16,42,80,.16);max-height:300px;overflow:auto;margin-top:4px}' +
'.jb-wo-opt{display:block;width:100%;text-align:left;border:none;background:#fff;padding:9px 12px;border-bottom:1px solid #eef2f6;cursor:pointer;font-size:13px;color:var(--jb-ink)}.jb-wo-opt:hover{background:#eef5ff}.jb-wo-opt span{display:block;font-size:12px;color:var(--jb-mut);margin-top:1px}.jb-wo-has{background:#fafafa}.jb-wo-has span{color:#e65100!important;font-weight:600}.jb-wo-none{padding:10px 12px;font-size:13px;color:var(--jb-mut)}' +
'.jb-wo-picked{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1.5px solid #9cc3f0;background:#f0f7ff;border-radius:10px;font-size:13.5px;color:var(--jb-ink)}.jb-wo-picked span{display:block;font-size:12px;color:var(--jb-mut)}' +
'.jb-choices{display:grid;grid-template-columns:1fr 1fr;gap:10px}.jb-choice{text-align:left;border:2px solid var(--jb-line);background:#fff;border-radius:12px;padding:12px 14px;cursor:pointer;display:grid;grid-template-columns:auto 1fr;column-gap:10px;row-gap:2px}.jb-choice .jb-ic{grid-row:span 2;font-size:22px}.jb-choice b{font-size:14.5px;color:var(--jb-ink)}.jb-choice span{font-size:12px;color:var(--jb-mut);line-height:1.35}.jb-choice.on{border-color:var(--jb-b);background:#eef5ff}.jb-choice.on b{color:var(--jb-b)}' +
'.jb-pills{display:inline-flex;border:1.5px solid var(--jb-line);border-radius:10px;overflow:hidden}.jb-pill{border:none;background:#fff;padding:8px 16px;font-weight:700;font-size:13px;color:var(--jb-mut);cursor:pointer}.jb-pill.on{background:var(--jb-b);color:#fff}' +
'.jb-bline{border:1px solid var(--jb-line);border-radius:12px;padding:12px 14px;margin-bottom:10px;background:var(--jb-soft)}.jb-bl-top{display:flex;align-items:center;gap:8px;margin-bottom:10px}' +
'.jb-bname{flex:1;min-width:0;font-size:15px;font-weight:800;border:none;border-bottom:2px solid var(--jb-b);background:transparent;padding:3px 0;color:var(--jb-ink)}.jb-bl-top select{width:auto;flex:none;font-size:12px;padding:5px 8px;border:1px solid var(--jb-line);border-radius:8px;min-height:0;height:32px}' +
'.jb-bl-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;font-size:13px;color:var(--jb-mut);font-weight:600}.jb-bl-row label{display:flex;align-items:center;gap:6px;margin:0}.jb-bl-row input,.jb-bl-row select{min-height:0;height:34px;width:64px;padding:4px 8px;border:1.5px solid #c9d4e0;border-radius:8px;font-size:14px;font-weight:700;color:var(--jb-ink);background:#fff}.jb-bl-row select{width:auto}.jb-bl-row .jb-pre{width:70px}.jb-to{margin:0 -6px}' +
'.jb-bl-sum{margin-top:8px;font-size:12.5px;color:var(--jb-ink)}.jb-tag{font-size:10.5px;background:#fff3e0;color:#e65100;border-radius:8px;padding:1px 7px;margin-left:6px}' +
'.jb-add{width:100%;border:2px dashed #9cc3f0;background:#f0f7ff;color:var(--jb-b);font-weight:700;border-radius:12px;padding:11px;cursor:pointer;font-size:13.5px;margin-top:4px}.jb-add-sm{padding:7px;font-size:12.5px;border-width:1.5px}' +
'.jb-link{border:none;background:none;color:var(--jb-b);font-weight:700;cursor:pointer;font-size:12.5px;padding:4px 6px}.jb-x{border:1px solid #ffcdd2;background:#fff;color:#c62828;border-radius:8px;width:30px;height:30px;cursor:pointer;flex:none}' +
'.jb-palette{display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:8px;margin-bottom:10px}.jb-type{border:2px solid color-mix(in srgb,var(--tc,#90a4ae) 35%,#fff);background:#fff;border-radius:10px;padding:7px 10px;cursor:pointer;text-align:left;min-width:0}.jb-type span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}.jb-type b{display:block;font-size:14px;color:var(--tc,#546e7a)}.jb-type span{font-size:11px;color:var(--jb-mut)}.jb-type.on{background:var(--tc);border-color:var(--tc);box-shadow:0 3px 10px color-mix(in srgb,var(--tc) 35%,transparent)}.jb-type.on b,.jb-type.on span{color:#fff}.jb-tcount{font-weight:700}.jb-clear{--tc:#78909c}' +
'.jb-paintbar{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;font-size:12.5px;color:var(--jb-mut);background:var(--jb-soft);border-radius:10px;padding:8px 10px;margin-bottom:10px}.jb-pb-btns{display:flex;gap:6px;flex:none}.jb-pb-btns .btn:disabled{opacity:.45}.jb-pb-txt{min-width:0;line-height:1.3}' +
'.jb-hint{height:0;overflow:hidden;font-size:12.5px;color:#e65100;font-weight:700;transition:height .2s}.jb-hint.show{height:20px}' +
'.jb-bunits{margin-bottom:12px}.jb-bunits-h{font-size:12px;font-weight:800;color:var(--jb-ink);text-transform:uppercase;letter-spacing:.05em;margin:6px 0}' +
'.jb-floor{display:flex;gap:10px;align-items:flex-start;padding:6px 0;border-top:1px solid #eef2f6}.jb-flabel{flex:none;width:72px;text-align:left;border:none;background:none;font-weight:800;font-size:12.5px;color:var(--jb-ink);cursor:pointer;padding:8px 0}.jb-flabel small{display:block;font-weight:600;color:var(--jb-mut);font-size:11px}.jb-flabel:hover{color:var(--jb-b)}' +
'.jb-units{display:flex;flex-wrap:wrap;gap:4px;flex:1}.jb-u{user-select:none;-webkit-user-select:none;touch-action:pan-y;-webkit-touch-callout:none;width:52px;height:44px;border:1.5px dashed #c3ccd6;border-radius:9px;background:#fff;cursor:pointer;padding:3px 2px;line-height:1.15;color:#90a4ae}.jb-u b{display:block;font-size:13px;color:var(--jb-ink)}.jb-u i{font-style:normal;font-size:10.5px;font-weight:700}' +
'.jb-u.typed{border:1.5px solid var(--tc);background:color-mix(in srgb,var(--tc) 12%,#fff);color:var(--tc)}.jb-u:hover{transform:translateY(-1px);box-shadow:0 2px 6px rgba(16,42,80,.12)}' +
'.jb-u-edit{display:inline-flex;align-items:center;width:auto;border-style:solid;cursor:default;padding:2px}.jb-u-edit input{width:56px;border:none;font-weight:700;font-size:13px;text-align:center;min-height:0;height:30px}.jb-u-edit button{border:none;background:none;color:#c62828;cursor:pointer}.jb-u-add{color:var(--jb-b);font-weight:700;border-color:#9cc3f0;font-size:12px}' +
'.jb-empty,.jb-muted{font-size:13px;color:var(--jb-mut);padding:14px;background:var(--jb-soft);border-radius:10px;text-align:center}' +
'.jb-sys{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin-bottom:6px}.jb-sysb{display:grid;grid-template-columns:auto 1fr auto;column-gap:8px;text-align:left;border:1.5px solid var(--jb-line);background:#fff;border-radius:10px;padding:9px 10px;cursor:pointer}.jb-sysb>span{grid-row:span 2;font-size:19px}.jb-sysb b{font-size:13px;color:var(--jb-ink)}.jb-sysb i{font-style:normal;font-size:11px;color:var(--jb-mut);grid-column:2}.jb-sysb em{grid-row:1/3;grid-column:3;align-self:center;font-style:normal;font-weight:800;color:#b0bec5}.jb-sysb.on{border-color:var(--jb-b);background:#eef5ff}.jb-sysb.on em{color:var(--jb-b)}' +
'.jb-contents{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;margin-top:12px}.jb-ccard{border:1px solid var(--jb-line);border-top:4px solid var(--tc);border-radius:10px;padding:10px 12px;font-size:12.5px}.jb-ccard-h{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 8px;margin-bottom:6px}.jb-ccard-h>b{font-size:16px;color:var(--tc)}.jb-ccard-m{flex-basis:100%;color:var(--jb-mut);font-size:11.5px}.jb-ccard-m b{color:var(--jb-ink)}.jb-legend{margin-top:10px;text-align:left;padding:8px 12px;font-size:12px}' +
'.jb-crow{display:flex;gap:8px;padding:4px 0;border-top:1px solid #f0f3f7}.jb-crow>b{flex:none;width:86px;color:var(--jb-ink);font-size:12px}.jb-it{display:inline-block;background:var(--jb-soft);border-radius:6px;padding:1px 6px;margin:1px 3px 1px 0;font-size:11.5px;color:var(--jb-ink)}.jb-it.off{text-decoration:line-through;color:#b0bec5}' +
'.jb-colbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:12.5px;color:var(--jb-mut);margin-bottom:8px}.jb-colchip{background:var(--jb-soft);border:1px solid var(--jb-line);border-radius:12px;padding:2px 9px;color:var(--jb-ink);font-size:12px}.jb-colbar select{width:auto;min-height:0;height:34px}' +
'.jb-cfloor{border:1px solid var(--jb-line);border-radius:10px;padding:10px;margin-bottom:10px}.jb-cfloor-h{display:flex;align-items:baseline;gap:8px;margin-bottom:6px}.jb-cfloor-h span{font-size:12px;color:var(--jb-mut);flex:1}' +
'.jb-tablewrap{overflow-x:auto;margin-bottom:6px}.jb-table{border-collapse:separate;border-spacing:0 4px;width:100%;font-size:13px}.jb-table th{font-size:10.5px;color:var(--jb-mut);text-align:left;font-weight:700;padding:0 4px;white-space:normal;line-height:1.2;vertical-align:bottom;max-width:92px}.jb-table select.form-control{min-width:128px}.jb-table th.jb-th-n{text-align:right}.jb-table td{padding:0 4px}.jb-table .form-control{min-height:0;height:34px;padding:4px 8px}.jb-cnt{width:64px;text-align:right}.jb-th-name{min-width:170px}.jb-colx{border:none;background:none;color:#b0bec5;cursor:pointer}' +
'.jb-preview{background:#fff;border:1px solid var(--jb-line);border-radius:14px;padding:16px 18px;box-shadow:0 6px 20px rgba(16,42,80,.07)}.jb-pv-h{font-size:11px;font-weight:800;color:var(--jb-mut);letter-spacing:.08em;text-transform:uppercase}.jb-pv-name{font-size:17px;font-weight:800;color:var(--jb-ink);margin-top:2px;word-break:break-word}.jb-pv-sub{font-size:12.5px;color:var(--jb-mut);margin-bottom:10px}' +
'.jb-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px}.jb-kpis>div{background:var(--jb-soft);border-radius:10px;padding:8px;text-align:center}.jb-kpis b{display:block;font-size:20px;color:var(--jb-ink);font-weight:900}.jb-kpis span{font-size:11px;color:var(--jb-mut)}.jb-kpis .big{grid-column:span 3;background:#eef5ff}.jb-kpis .big b{font-size:28px;color:var(--jb-b)}' +
'.jb-pv-items{font-size:12.5px;margin-bottom:8px}.jb-pv-items>div{display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px dashed #eef2f6}.jb-pv-items b{color:var(--jb-ink)}.jb-pv-note{font-size:11px;color:var(--jb-mut);margin-bottom:10px}' +
'.jb-warns{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}.jb-w{text-align:left;border:none;border-radius:8px;padding:7px 9px;font-size:12px;cursor:pointer;line-height:1.3}.jb-w.need{background:#ffebee;color:#c62828;font-weight:700}.jb-w.warn{background:#fff3e0;color:#e65100}.jb-w.tip{background:var(--jb-soft);color:var(--jb-mut)}' +
'.jb-ready{background:#e8f5e9;color:#2e7d32;font-weight:800;border-radius:8px;padding:8px 10px;font-size:13px;margin-bottom:10px}' +
'.jb-create{width:100%;padding:12px;font-size:15px;font-weight:800;border-radius:10px}.jb-create:disabled{opacity:.55;cursor:not-allowed}.jb-cancel{width:100%;border:none;background:none;color:var(--jb-mut);margin-top:6px;cursor:pointer;font-size:12.5px;padding:6px}' +
'.jb-flash{animation:jbflash 1.2s}@keyframes jbflash{0%,100%{box-shadow:none}30%{box-shadow:0 0 0 4px #ffcc80}}' +
'.jb-mbar{display:none}' +
'.jb-ns{border:1.5px solid #9cc3f0;background:linear-gradient(180deg,#f3f8ff,#fff)}.jb-ns-h{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px}.jb-ns-h b{font-size:15px;color:#0d1b2a}.jb-ns-h span{display:block;font-size:12.5px;color:#5b6b7b}' +
'.jb-ns-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px}.jb-ns-i{display:flex;gap:10px;align-items:center;background:#fff;border:1px solid #e3e9f0;border-radius:10px;padding:10px}.jb-ns-i>div{flex:1}.jb-ns-i b{font-size:13px;color:#0d1b2a;display:block}.jb-ns-i span{font-size:11.5px;color:#5b6b7b}.jb-ns-c{flex:none;width:22px;height:22px;border-radius:50%;border:2px solid #b0bec5;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:900;color:#fff}.jb-ns-i.done{opacity:.7}.jb-ns-i.done .jb-ns-c{background:#2e7d32;border-color:#2e7d32}' +
'.jb-se-row{display:grid;grid-template-columns:54px 160px 1fr 30px;gap:6px;align-items:start;padding:8px 0;border-bottom:1px solid #eef2f6}.jb-se-types{grid-column:2/4;display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:#37474f}.jb-se-types label{display:inline-flex;align-items:center;gap:5px;margin:0;cursor:pointer;font-weight:500}.jb-se-types input[type=checkbox]{width:16px;height:16px;min-height:0;min-width:0;margin:0;flex:none}.jb-se-row .form-control{min-height:0;height:34px}' +
'@media (max-width:1100px){.jb-cols{grid-template-columns:minmax(0,1fr) 300px}}' +
'@media (max-width:860px){.jb{padding-bottom:150px}.jb-paintbar{flex-wrap:wrap}.jb-pb-btns{flex-wrap:wrap}.jb-bl-top{flex-wrap:wrap}.jb-bname{flex-basis:100%}.jb-floor{flex-direction:column;gap:4px}.jb-flabel{width:auto;padding:2px 0;white-space:nowrap}.jb-pb-btns{flex:1 1 100%}.jb-flabel small{display:inline;margin-left:6px}.jb-u{width:50px;height:42px}.jb-cols{grid-template-columns:1fr}.jb-side{position:static}.jb-grid2,.jb-grid3,.jb-choices{grid-template-columns:1fr}.jb-sec{padding:14px}.jb-mbar{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:210;align-items:center;justify-content:space-between;gap:10px;background:#fff;border-top:1px solid #e3e9f0;padding:10px 14px calc(10px + env(safe-area-inset-bottom));box-shadow:0 -6px 18px rgba(16,42,80,.1);font-size:13px}.jb-mbar .w{color:#e65100;font-weight:700}.jb-flabel{width:64px}.jb-u{width:54px}.jb-se-row{grid-template-columns:1fr}.jb-se-types{grid-column:auto}}' +
'body.dark-mode .jb-sec,body.dark-mode .jb-preview,body.dark-mode .jb-choice,body.dark-mode .jb-sysb,body.dark-mode .jb-type,body.dark-mode .jb-u,body.dark-mode .jb-wo-results,body.dark-mode .jb-wo-opt,body.dark-mode .jb-ns-i,body.dark-mode .jb-mbar,body.dark-mode .jb-pill{background:#1e1e1e;border-color:#3a3f45;color:#e6e6e6}' +
'body.dark-mode .jb{--jb-ink:#e9eef3;--jb-mut:#a7b3bf;--jb-line:#3a3f45;--jb-soft:#262a2f}body.dark-mode .jb-bline,body.dark-mode .jb-kpis>div,body.dark-mode .jb-paintbar{background:#262a2f}body.dark-mode .jb-choice.on,body.dark-mode .jb-sysb.on,body.dark-mode .jb-kpis .big,body.dark-mode .jb-wo-picked,body.dark-mode .jb-add{background:#1b2c44}' +
'body.dark-mode .jb-bl-row input,body.dark-mode .jb-bl-row select,body.dark-mode .jb-u-edit input{background:#15181b;color:#e9eef3;border-color:#3a3f45}body.dark-mode .jb-u.typed{background:color-mix(in srgb,var(--tc) 22%,#1e1e1e)}body.dark-mode .jb-ns{background:#1b2230}body.dark-mode .jb-bname{color:#e9eef3}body.dark-mode .jb-type.on{background:var(--tc)}body.dark-mode .jb-flabel{color:#e9eef3}body.dark-mode .jb-u b{color:#e9eef3}body.dark-mode .jb-w.need{background:#3b1d20;color:#ff8a80}body.dark-mode .jb-w.warn{background:#3a2a12;color:#ffb74d}body.dark-mode .jb-ready{background:#1b3320;color:#81c784}body.dark-mode .jb-it{background:#262a2f;color:#e9eef3}body.dark-mode .jb-colchip{background:#262a2f;color:#e9eef3}body.dark-mode .jb-ccard,body.dark-mode .jb-cfloor{border-color:#3a3f45}body.dark-mode .jb-wo-has{background:#262a2f}body.dark-mode .jb-ns-h b,body.dark-mode .jb-ns-i b{color:#e9eef3}';
  var st = document.createElement('style'); st.id = 'jb-css'; st.textContent = css; document.head.appendChild(st);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { wtPlanRoomItems: wtPlanRoomItems, wtPlanSummary: wtPlanSummary, wtApplyPlan: wtApplyPlan, wtUnitNumber: wtUnitNumber,
  wtNameFromWO: wtNameFromWO, wtItemFitsSystemsStd: wtItemFitsSystemsStd, wtStdApply: wtStdApply, WT_DEFAULT_SYSTEMS: WT_DEFAULT_SYSTEMS, wtPlainText: wtPlainText };
