// r695 — Batch C, the work order is the anchor (claude/MAP-r695-batch-c-work-order-anchor-2026-12-27.md), Joe's 12/27
// walkthrough #3 (a project needs a work order, every time) + #4 (the team = the work order's techs, read-only in WT).
// Runs the REAL worktracking.js + wtbuilder.js in a sandbox; static checks for the WO window and the SQL.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r695 Work Tracking: the work order is the anchor');

const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; }, remove(){}, scrollIntoView(){}, focus(){} });
const main = el(); main.innerHTML = '';
const nodes = {};
let toasts = [], perms = {}, opened = [], hints = [], went = [];
const sb = { DB:{ settings:{}, workOrders:[], team:[], wtProjects:[] }, console, setTimeout(f){ return 1; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array,
  localStorage:{ getItem(){ return null; }, setItem(){}, removeItem(){} },
  navigator:{ onLine:true }, escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(m){ toasts.push(String(m)); }, hasPermission(k){ return perms[k] !== false; }, logTimeEvent(){}, showSpinner(){}, hideSpinner(){},
  showConfirm(){ return Promise.resolve(true); }, openWorkOrder(id){ opened.push(id); },
  document:{ getElementById(id){ return id === 'wt-main' ? main : (nodes[id] || null); }, querySelectorAll(){ return []; }, querySelector(){ return null; }, addEventListener(){}, createElement(){ const e = el(); e.innerHTML=''; return e; }, head:el(), body:el() },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'me', full_name:'Me' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
sb._sb = { from(){ throw new Error('no server call expected'); }, rpc(){ throw new Error('no server call expected'); } };
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
vm.runInContext(R('js/wtbuilder.js'), sb, { filename:'wtbuilder.js' });
const run = c => vm.runInContext(c, sb);

// ── #4 the team comes from the work order ──
run(`DB.workOrders = [{ id:'wo-1', woNumber:'WO-111', assignedTechs:['Alan', { name:'Bea' }], wtProjectId:'p1' }, { id:'wo-2', woNumber:'WO-222', assignedTechs:[], wtProjectId:'p3' }];
     DB.team = [{ name:'Alan', role:'lead_tech' }, { name:'Bea', role:'helper_tech' }];
     WT.proj = { id:'p1', name:'Job', work_order_id:'wo-1' };`);
ok(JSON.stringify(run('wtWOTeamNames()')) === '["Alan","Bea"]', 'team = the work order\'s techs (names, either shape)');
ok(run(`wtProjWO({ id:'p3', work_order_id:null }).id`) === 'wo-2', 'the work order is found from either side of the link');
let panel = run('wtRenderAssignmentPanel()');
ok(/from WO-111 · 2 techs/.test(panel) && /Alan/.test(panel) && /lead tech/.test(panel) && /helper tech/.test(panel), 'panel: "from WO-111 · 2 techs", names with their roles');
ok(!/Remove|wtOpenAssignModal|Assign/.test(panel) && /data-wt-team-panel/.test(panel), 'panel is read-only: no Assign, no Remove');
ok(/onclick="wtOpenProjWO\(\)"[^>]*>Change on WO-111</.test(panel), 'people who can edit work orders get "Change on WO-111"');
perms['wo.edit'] = false; panel = run('wtRenderAssignmentPanel()'); perms = {};
ok(!/wtOpenProjWO/.test(panel), 'without wo.edit there is no change button');
run('wtOpenProjWO()'); ok(opened[0] === 'wo-1', '"Change on WO" opens that work order');
run(`WT.proj = { id:'p3', name:'Empty', work_order_id:'wo-2' }`);
ok(/No techs on WO-222 yet/.test(run('wtRenderAssignmentPanel()')), 'a work order with no techs says so');
run(`WT.proj = { id:'p9', name:'Old', work_order_id:null }`);
const noWo = run('wtRenderAssignmentPanel()');
ok(/No work order — techs can't see this job/.test(noWo) && /Link one in ✏ Edit/.test(noWo), 'an old project with no work order: warning that techs can\'t see it');
ok(!/function wtOpenAssignModal|function wtSaveAssignments|function wtRemoveAssignment|function wtNotifyAssignment/.test(R('js/worktracking.js')), 'the Work Tracking assign window and its bell/text are gone');
ok(!/from\('wt_assignments'\)\.(insert|delete|update)/.test(R('js/worktracking.js')), 'nothing writes wt_assignments any more');
ok(/wtWOTeamNames\(\)\.forEach\(function\(n\)\{ _onJob\[n\] = 1; \}\)/.test(R('js/worktracking.js')), 'rework "On this job" = the work order\'s techs');
ok(!/onclick="wtOpenAssignModal\(\)">&#x1F465; Team/.test(R('js/worktracking.js')), 'toolbar Team button removed (the panel has the change button)');

// ── #3 a project needs a work order ──
run(`_wiz = _wtBlankWiz(); _wiz.proj.name = 'X';`);
ok(/●[^<]*Pick the work order/.test(run('_wtJbPreview()')) && /disabled/.test(run('_wtJbPreview()').split('id="wiz-create-btn"')[1].slice(0, 30)), 'builder: no work order → "● Pick the work order" and Create is gray');
ok(/disabled/.test(run('_wtJbMobileBar()')), 'phone bar Create is gray too');
ok(/Work order <em>\*<\/em>/.test(run('_wtJbS1()')) && /required/.test(run('_wtJbS1()')), 'the work order box is marked required');
sb.wtJbGo = id => went.push(id); sb.wtJbHint = m => hints.push(m);
run('wtJbCreate()');
ok(went[0] === 'jb-s1' && /Pick the work order first/.test(hints[0] || ''), 'Create with no work order jumps to it and says why');
toasts = [];
run('wtCreateProject()');
ok(toasts.some(t => /Pick the work order first/.test(t)), 'wtCreateProject refuses with no work order (before any server call)');
run(`_wiz.proj.jobId = 'wo-1'`);
const pv = run('_wtJbPreview()');
ok(!/Pick the work order/.test(pv) && /Team: the techs on WO-111/.test(pv), 'with a work order: the warning goes and the preview names the team');
ok(/tracked through 3 steps: /.test(pv) && !/verify/i.test(pv), 'preview says 3 steps (no retired verify steps)');
// Edit window: change, never unlink
ok(!/Unlink/.test(run(`wtWOCurrentLabel('wo-1')`)), 'Edit window: no Unlink button');
sb.window._wteWO = undefined; run(`wtEditWOPick('')`);
ok(sb.window._wteWO === undefined, 'picking "nothing" changes nothing');
ok(!/upd\.work_order_id = null/.test(R('js/worktracking.js')), 'save never sends a blank work order');
// Next steps card
run(`WT.proj = { id:'p3', work_order_id:'wo-2', target_date:'' }; wtNextStepsState = function(){ return { created:1 }; }`);
const ns = run('wtNextStepsCard(WT.proj)');
ok(/Put techs on WO-222/.test(ns) && /wtOpenProjWO\(\)/.test(ns) && !/Link the work order|Assign your techs/.test(ns) && /of 3 set up/.test(ns), 'next steps: "Put techs on WO-222" (Open WO); no Assign / Link lines');

// ── WO window ──
const wo = R('js/workorders.js');
ok(!/onclick="woUnlinkWTProject\(\)"/.test(wo), 'WO window: no ✕ Unlink button');
ok(/function woUnlinkWTProject\(\) \{\n  showToast\(/.test(wo) && !/update\(\{ work_order_id: null \}\)/.test(wo), 'woUnlinkWTProject only explains (it used to clear half a link the server now refuses)');
ok(/\.update\(\{assigned_techs:wo\.assignedTechs, assigned_tech_ids:_woTechIds\(wo\.assignedTechs\)\}\)\.eq\('id',wo\.id\)\.select\('id'\)/.test(wo) && /Team NOT saved/.test(wo) && /wo\.assignedTechs = prev/.test(wo), 'WO team save reads the row back; refused → old team back + "Team NOT saved" (rule 222)');
ok(/wtAfterWOTeamChange\(_teamWoId\)/.test(wo) && typeof run('wtAfterWOTeamChange') === 'function', 'a saved team change redraws the open Work Tracking project');

// ── taken off the work order → the open job closes itself ──
nodes['wt-main'] = main; main.offsetParent = {}; sb.wtRenderProjectList = () => { sb.__listDrawn = true; };
run(`DB.wtProjects = [{ id:'p1', name:'Job', status:'active' }]; WT.proj = DB.wtProjects[0]; WT.view = 'field';`);
ok(run('wtLeaveIfNotMine()') === false && run('WT.view') === 'field', 'still on the work order → stays on the job');
toasts = []; run(`DB.wtProjects = [];`);
ok(run('wtLeaveIfNotMine()') === true && run('WT.view') === 'list' && run('WT.proj') === null && toasts.some(t => /no longer on your list/.test(t)), 'download without the open job → back to the list with "no longer on your list"');
run(`WT.proj = { id:'p7', status:'completed' }; WT.view = 'dashboard';`);
ok(run('wtLeaveIfNotMine()') === false, 'a closed job opened from "Show closed" is left alone');
ok(/if \(wtLeaveIfNotMine\(\)\) return;/.test(R('js/worktracking.js')) && /if \(WT\.proj && _wtPageShowing\(\)\) wtRefreshProjects\(\);/.test(R('js/worktracking.js')), 'checked on every project refresh and on the 45 s tick');
ok((R('js/auth.js').match(/wtLeaveIfNotMine\(\); \}   \/\/ r695/g) || []).length === 2 && /js\/auth\.js\?v=r(69[5-9]|[7-9]\d\d)/.test(R('index.html')), 'checked after both sign-in downloads (auth.js, token bumped)');
(async () => {
  // the list on screen is compared with the download, not the previous download (live: SAMPLE came back but the screen said "No projects")
  sb.__listDrawn = false;
  sb._sb = { from(){ return { select(){ return { in(){ return { order(){ return Promise.resolve({ data:[{ id:'p1', updated_at:'t1' }], error:null }); } }; } }; } }; } };
  run(`DB.wtProjects = [{ id:'p1', updated_at:'t1' }]; WT.proj = null; WT.view = 'list'; WT._listSig = '';`);
  await run('wtRefreshProjects()');
  ok(sb.__listDrawn === true, 'refresh redraws a list screen that is out of date even when the download didn\'t change');
  sb.__listDrawn = false; run(`WT._listSig = wtProjSig(DB.wtProjects)`); await run('wtRefreshProjects()');
  ok(sb.__listDrawn === false, '… and leaves an up-to-date list alone');
  ok(/WT\._listSig = wtProjSig\(projects\);/.test(R('js/worktracking.js')), 'the list remembers what it drew');
  finish();
})();
function finish() {
const dsp = R('js/dispatch.js');
ok(/\.eq\('id', wo\.id\)\.select\('id'\)\.then\(function\(r\)\{\n        if \(r && \(r\.error \|\| !\(r\.data\|\|\[\]\)\.length\)\)/.test(dsp) && /was NOT added/.test(dsp) && /js\/dispatch\.js\?v=r69[5-9]/.test(R('index.html')), 'Dispatch board assign: refused → tech taken back off + "NOT added" (rule 222)');

// ── server (both DBs) ──
  if (require('fs').existsSync(require('path').join(__dirname, '..', 'migrations', 'r695-batch-c-wo-anchor.sql'))) {   // rule 106: *.sql never ships, so CI's copy has none
const sql = R('migrations/r695-batch-c-wo-anchor.sql');
ok(/create trigger trg_wt_project_needs_wo before insert or update of work_order_id on public\.wt_projects/.test(sql), 'server: needs-work-order trigger on insert and on link changes');
ok(/if auth\.uid\(\) is null then return new; end if;/.test(sql) && /old\.work_order_id is null then return new/.test(sql), 'server: hand-run SQL and old unlinked projects are left alone');
ok(/already has a Work Tracking project/.test(sql) && /wasn''t found/.test(sql), 'server: one project per work order; the work order must exist');
const cs = sql.slice(sql.indexOf('function public.app_wt_can_see'), sql.indexOf('$$;', sql.indexOf('function public.app_wt_can_see')));
ok(!/wt_assignments/.test(cs) && /wo_assigned\(w\.assigned_techs, w\.assigned_tech_ids\)/.test(cs) && /app_wt_perm\('wt\.viewall'\)/.test(cs), 'server: who sees a project = View All or its work order\'s techs (wt_assignments no longer counts)');
ok(/drop policy if exists wt660_wr on public\.wt_assignments/.test(sql), 'server: wt_assignments can no longer be written');
  } else console.log('  (SQL file not in this copy — database checks skipped)');
const atk = R('tests/security/attack_tests.pgsql');
ok(/'wt_team_write'/.test(atk) && /'audit_forge','wt_team_write'[^)]*\) then v_expect := false/.test(atk), 'attack test: every role is refused writing the old team list');
ok(/js\/worktracking\.js\?v=(r69[5-9]|r7\d\d)/.test(R('index.html')) && /js\/wtbuilder\.js\?v=(r69[5-9]|r7\d\d)/.test(R('index.html')) && /js\/workorders\.js\?v=(r69[5-9]|r7\d\d)/.test(R('index.html')) && /APP_BUILD = 'v9 · (r69[5-9]|r7\d\d)'/.test(R('index.html')) && /SHELL_VERSION = '(r69[5-9]|r7\d\d)'/.test(R('sw.js')), 'build r695: 3 file tokens, APP_BUILD, SHELL_VERSION');

console.log(`\nwt_wo_anchor_r695: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
}
