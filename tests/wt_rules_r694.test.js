// r694 — Batch B, the rules (claude/MAP-r694-batch-b-the-rules-2026-12-27.md), from Joe's 12/27 walkthrough:
//  #9 two touches: verify steps retired + confirm switch (company default + per-job) · #7 work-in-order switch ·
//  #10 a fix needs a (new) photo. Runs the REAL worktracking.js + wtreport.js in a sandbox; static checks for the SQL.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r694 Work Tracking rules: two touches, work in order, a fix needs a photo');

const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; }, remove(){} });
const main = el(); main.innerHTML = '';
const nodes = {};
let toasts = [], saved = [], rpc = [], readBack = null, perms = {};
const sb = { DB:{ settings:{}, workOrders:[] }, console, setTimeout, clearTimeout, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array,
  localStorage:{ getItem(){ return null; }, setItem(){}, removeItem(){} },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(m){ toasts.push(String(m)); }, hasPermission(k){ return perms[k] !== false; }, logTimeEvent(){}, showSpinner(){}, hideSpinner(){},
  showConfirm(){ return Promise.resolve(true); },
  document:{ getElementById(id){ return id === 'wt-main' || id === 'wt-field-items' ? main : (nodes[id] || null); }, querySelectorAll(){ return []; }, addEventListener(){}, createElement(){ const e = el(); e.innerHTML=''; return e; }, head:el(), body:el(), visibilityState:'visible' },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'me', full_name:'Me' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
sb._sb = {
  rpc(name, args){ rpc.push({ name, args }); return Promise.resolve({ data:null, error:null }); },
  from(){ return { select(){ return { eq(){ return { maybeSingle(){ return Promise.resolve({ data:{ settings_json: readBack }, error:null }); } }; } }; } }; }
};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
vm.runInContext(R('js/wtreport.js'), sb, { filename:'wtreport.js' });
const run = c => vm.runInContext(c, sb);

run(`wtMaybeRefresh = function(){}; wtSaveViewState = function(){}; wtCurrentUserId = function(){ return 'me'; }; wtRenderCurrentView = function(){};
wtSaveCheckoff = function(row){ __saved.push(row); return Promise.resolve(row); }; closeWTCheckoffModal = function(){};
WT.proj = { id:'p1', name:'Job' }; WT.currentProj = 'p1';
function c(id, ph, st, extra){ return Object.assign({ id:'c'+id+ph, item_id:id, project_id:'p1', phase:ph, status:st, photos:[], checked_at:'2026-12-27T15:00:00Z', checked_by:[{ user_id:'x', user_name:'Alan' }] }, extra||{}); }
var ALL5 = ['rough_in','rough_in_verify','devicing','testing','final_verify'];
WT.data.p1 = { items:[ { id:'a', room_id:'r1', building_id:'b1', name:'Cat6 A', phases_required:ALL5 }, { id:'b', room_id:'r1', building_id:'b1', name:'Cat6 B', phases_required:ALL5 },
                       { id:'n', room_id:'r1', building_id:'b1', name:'Panel', phases_required:['rough_in','testing'] } ],
  rooms:[{ id:'r1', name:'101', room_number:'101', floor_id:'f1', building_id:'b1' }], floors:[{ id:'f1', name:'Floor 1', building_id:'b1' }], buildings:[{ id:'b1', name:'Building A' }],
  checkoffs:[ c('a','rough_in','confirmed'), c('b','rough_in','complete'), c('a','rough_in_verify','confirmed') ], flags:[], reworks:[], assignments:[] };
wtProjData = function(){ return WT.data.p1; };`);
sb.__saved = saved;
const A = "WT.data.p1.items[0]", B = "WT.data.p1.items[1]", N = "WT.data.p1.items[2]";

(async () => {
  // ── #9 steps
  ok(run('WT_PHASES.map(function(p){ return p.id; }).join()') === 'rough_in,devicing,testing', 'the work steps are Rough-In, Device & Terminate, Testing & Labeling (verify steps retired)');
  ok(run("WT_PHASES_ALL.length") === 5 && run("wtPhaseLabel('rough_in_verify')") === 'Rough-In Verification', 'old verify ids still have their labels (old rows stay readable)');
  ok(run(`wtItemPhases(${A}).join()`) === 'rough_in,devicing,testing', 'an item made with all five steps now counts three');
  ok(run(`wtItemPct(${A})`) === 33, 'progress ignores the old verify check-off (1 of 3 = 33%, not 2 of 5)');
  ok(run("WT.fieldPhase = 'rough_in_verify'; wtFieldPhaseFilter()") === '' && run('WT.fieldPhase') === 'all', 'a saved RI Verify filter falls back to All');
  ok(!/'rough_in','rough_in_verify'/.test(R('js/worktracking.js')), 'no code makes new items with the verify steps');

  // ── #9 confirm switch: company default → job override
  ok(run('wtConfirmOn()') === true && run(`wtCoCounts(WT.data.p1.checkoffs[1])`) === false, 'default: confirm step ON — a Done (complete) check-off does not count yet');
  run("DB.settings.wtConfirmRequired = false");
  ok(run('wtConfirmOn()') === false && run(`wtCoCounts(WT.data.p1.checkoffs[1])`) === true, 'company switch OFF: Done counts as finished');
  ok(run(`wtItemPct(${B})`) === 33, 'and the item\'s progress counts it');
  run("WT.proj.confirm_mode = 'on'");
  ok(run('wtConfirmOn()') === true, 'a job can turn it back ON over the company default');
  run("WT.proj.confirm_mode = 'off'; DB.settings.wtConfirmRequired = true");
  ok(run('wtConfirmOn()') === false, 'and OFF over a company ON');
  ok(/outline:2px solid/.test(run(`wtBigPhaseButton(${B}, 'rough_in')`)) && /wt-btn-confirmed/.test(run(`wtBigPhaseButton(${B}, 'rough_in')`)), 'confirm OFF: Done shows the SOLID outline (finished)');
  run("WT.proj.confirm_mode = null");
  ok(/outline:2px dashed/.test(run(`wtBigPhaseButton(${B}, 'rough_in')`)), 'confirm ON: Done keeps the DASHED outline (waiting on a lead)');
  ok(run("wtRollupStatus({ confirm_mode:'off' }, { phases_total:10, phases_confirmed:2, phases_done:5 }).pct") === 50
     && run("wtRollupStatus({ confirm_mode:'on' }, { phases_total:10, phases_confirmed:2, phases_done:5 }).pct") === 20, 'project list %: Done-based with no confirm step, confirmed-based with one');

  // report counts the same way
  const rpt = on => run(`wtReportData(Object.assign({}, WT.proj, { confirm_mode:'${on}', created_at:'2026-12-01T00:00:00Z' }), WT.data.p1, { now:'2026-12-28T12:00:00Z' })`);
  const rOn = rpt('on'), rOff = rpt('off');
  ok(rOn.total === 8 && rOn.done === 1, 'report, confirm ON: 8 steps (3+3+2, verify left out), 1 finished');
  ok(rOff.done === 2, 'report, confirm OFF: the Done Rough-In counts too (2)');

  // Confirm screen with no confirm step
  run("WT.proj.confirm_mode = 'off'; WT.view = 'confirm'; wtRenderConfirmView()");
  ok(/This job has no confirm step/.test(main.innerHTML) && !/Confirm all/.test(main.innerHTML), 'no confirm step: the Confirm screen says so and lists nothing to confirm');
  run("WT.proj.confirm_mode = null; wtRenderConfirmView()");
  ok(/Waiting for confirmation · 1/.test(main.innerHTML), 'confirm ON: the Done Rough-In is waiting (old verify rows never wait)');

  // ── #7 work in order
  ok(run(`wtOrderOn()`) === true, 'default: work in order ON');
  ok(run(`(wtOrderBlock(${A}, 'devicing')||{}).id`) === undefined, 'A: Rough-In confirmed → Device & Terminate open');
  ok(run(`wtOrderBlock(${B}, 'devicing').id`) === 'rough_in', 'B: Rough-In only Done (confirm ON) → Device & Terminate waits');
  ok(/🔒 Rough-In first/.test(run(`wtBigPhaseButton(${B}, 'devicing')`)) && !/onclick/.test(run(`wtBigPhaseButton(${B}, 'devicing')`)) && /background:#eceff1/.test(run(`wtBigPhaseButton(${B}, 'devicing')`)), 'its button is gray "🔒 Rough-In first", nothing to tap');
  ok(/title="Rough-In has to be confirmed first/.test(run(`wtSmallPhaseButton(${B}, 'devicing')`)) && !/onclick/.test(run(`wtSmallPhaseButton(${B}, 'devicing')`)), 'the small step button locks too and says why');
  ok(run(`wtOrderBlock(${A}, 'testing').id`) === 'devicing', 'Testing & Labeling waits for Device & Terminate');
  ok(run(`wtOrderBlock(${N}, 'testing').id`) === 'rough_in', 'an item with no Device & Terminate: Testing waits for Rough-In');
  ok(run(`wtOrderBlock(${A}, 'rough_in')`) === null, 'Rough-In never waits');
  run("WT.proj.confirm_mode = 'off'");
  ok(run(`wtOrderBlock(${B}, 'devicing')`) === null, 'confirm OFF: B\'s Done Rough-In is enough');
  run("WT.proj.confirm_mode = null; WT.proj.order_mode = 'off'");
  ok(run(`wtOrderBlock(${B}, 'devicing')`) === null && run(`wtOrderBlock(${A}, 'testing')`) === null, 'order OFF (finished space): nothing waits');
  run("WT.proj.order_mode = null");
  toasts = []; saved.length = 0;
  await run(`wtQuickComplete('b', 'devicing')`);
  ok(saved.length === 0 && /Rough-In has to be confirmed first on this item — this job works in order\./.test(toasts.join('|')), 'one tap on a blocked item saves nothing and says why');
  ok(run(`wtUnitPendingItems(WT.data.p1.items, 'devicing', true).map(function(i){ return i.id; }).join()`) === 'a', '"Mark all" only takes items whose step before is finished');

  // ── #10 a fix needs a photo (check-off window)
  run(`WT.data.p1.checkoffs.push(c('a','devicing','rejected', { rejection_reason:'Box not at 18in' }))`);
  nodes['wt-co-status'] = { value:'complete' }; nodes['wt-co-note'] = { value:'fixed' };
  run(`_wtCheckoffItem = ${A}; _wtCheckoffPhase = 'devicing'; _wtCheckoffPhotos = [];`);
  toasts = []; saved.length = 0;
  await run('wtSubmitCheckoff()');
  ok(saved.length === 0 && /A fix needs a photo — add one, then resubmit\./.test(toasts.join('|')), 'resubmitting a sent-back item with no photo is refused');
  run(`_wtCheckoffPhotos = [{ dataUrl:'data:image/jpeg;base64,AAAA', name:'fix.jpg' }]`);
  toasts = []; saved.length = 0;
  await run('wtSubmitCheckoff()');
  ok(saved.length === 1 && saved[0].status === 'complete' && saved[0].photos.length === 1, 'with a new photo it saves');

  // ── where the switches live
  ok(/wtCanEditRules\(\) \? '<button class="btn btn-outline btn-sm" onclick="wtOpenRules\(\)">⚙ Rules<\/button>'/.test(R('js/worktracking.js')), 'Work Tracking list has "⚙ Rules" for people allowed to change it');
  perms = { 'wt.create':false, 'settings.company':false };
  ok(run('wtCanEditRules()') === false, 'a login without wt.create or settings.company can\'t open it');
  perms = {};
  nodes['wt-rule-confirm'] = { checked:false }; nodes['wt-rule-order'] = { checked:true }; nodes['wt-rules-save'] = { disabled:false, textContent:'' };
  sb.__settingsBaseline = {}; readBack = { wtConfirmRequired:false, wtPhaseOrder:true }; rpc = []; toasts = [];
  await run('wtSaveRules()');
  const call = rpc.find(r => r.name === 'merge_company_settings_paths');
  ok(call && JSON.stringify(call.args.p_sets) === JSON.stringify([{ path:['wtConfirmRequired'], value:false }, { path:['wtPhaseOrder'], value:true }]), 'Save sends ONLY the two settings (never other unsaved Settings edits)');
  ok(/Rules saved for everyone/.test(toasts.join('|')) && run('DB.settings.wtConfirmRequired') === false, 'it reads the row back before saying saved');
  readBack = { wtConfirmRequired:true, wtPhaseOrder:true }; toasts = [];
  await run('wtSaveRules()');
  ok(/the server kept the old values/.test(toasts.join('|')), 'if the server kept the old values, it says "Not saved"');
  sb.__settingsBaseline = null; toasts = []; rpc = [];
  await run('wtSaveRules()');
  ok(!rpc.length && /still loading/.test(toasts.join('|')), 'no save before this session has the company settings (r676)');
  const ed = R('js/worktracking.js');
  ok(/wtRuleSelectHTML\('wte-confirm', 'CONFIRM STEP'/.test(ed) && /wtRuleSelectHTML\('wte-order', 'WORK IN ORDER'/.test(ed) && /upd\.confirm_mode = \(_cm === 'on' \|\| _cm === 'off'\) \? _cm : null/.test(ed), 'the job\'s ✏ Edit window has Confirm step and Work in order (Company default / On / Off)');
  ok(/Company default \(On\)/.test(run("wtRuleSelectHTML('x','X','',true,'a','b')")) && /value="off" selected/.test(run("wtRuleSelectHTML('x','X','off',true,'a','b')")), 'the choice shows what the company default is and keeps the job\'s choice');

  // ── server file
  const sp = path.join(__dirname, '..', 'migrations', 'r694-batch-b-rules.sql');
  if (fs.existsSync(sp)) {
    const sql = fs.readFileSync(sp, 'utf8');
    ok(/create trigger trg_wt_checkoff_rules before insert or update on public\.wt_checkoffs/.test(sql) && /this job works in order/.test(sql), 'server: the order rule is a trigger on check-offs');
    ok(/A fix needs a photo/.test(sql) && /@> jsonb_build_array\(e\.value\)/.test(sql), 'server: a fix needs a NEW photo (one not already on the sent-back check-off)');
    ok(/not in \('rough_in_verify','final_verify'\)/.test(sql) && /phases_done/.test(sql), 'server: the rollup leaves the verify steps out');
    ok(/'wtStandardsJSON','wtConfirmRequired','wtPhaseOrder'/.test(sql), 'server: the two switches are saved by the same people as the standards');
    ok(!/security definer/i.test(sql.split('create or replace function public.app_wt_rule')[1].split('$$;')[0]), 'server: the rule reader runs as the caller (no SECURITY DEFINER)');
  }

  const idx = R('index.html'), sw = R('sw.js');
  ok(/worktracking\.js\?v=(r69[4-9]|r7\d\d)/.test(idx) && /wtreport\.js\?v=(r69[4-9]|r7\d\d)/.test(idx) && /APP_BUILD = 'v9 · (r69[4-9]|r7\d\d)'/.test(idx) && /SHELL_VERSION = '(r69[4-9]|r7\d\d)'/.test(sw), 'build r694+: both edited files\' tokens, APP_BUILD and SHELL_VERSION bumped');

  console.log(`\nwt_rules_r694: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
