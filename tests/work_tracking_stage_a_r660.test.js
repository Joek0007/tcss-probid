// r660 — Work Tracking Stage A (MAP-r660, AUDIT-work-tracking-2026-12-24). Runs the REAL functions from js/ on
// real-shaped input; static checks only for markup/SQL placement.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const wt = R('js/worktracking.js'), auth = R('js/auth.js'), wo = R('js/workorders.js'), html = R('index.html');
console.log('r660 Work Tracking Stage A');
function grab(src, name) {
  const re = new RegExp('(async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src); if (!m) return '';
  const i = m.index; let d = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  return '';
}

// 1. typed work-order search (replaces the 4,725-row list)
{
  const DB = { workOrders: [
    { id: 'wo-1', woNumber: 'WO-917212', customerName: 'Test Customer 1', description: 'CI smoke lifecycle', dateOpened: '2026-12-20' },
    { id: 'wo-2', woNumber: 'WO-104764', customerName: 'Hawthorne Residential / Eagle Landing', description: 'Cat6 drops bldg 3', dateOpened: '2026-12-22' },
    { id: 'wo-3', woNumber: 'WO-104765', customerName: 'Eagle Landing', description: 'APs', dateOpened: '2026-12-23' } ] };
  const f = new Function('DB', grab(wt, '_wtWOLabel') + grab(wt, 'wtWizWOMatches') + '; return { m: wtWizWOMatches, l: _wtWOLabel };')(DB);
  ok(f.m('917212').map(w => w.id).join() === 'wo-1', 'finds a work order by its number');
  ok(f.m('eagle').map(w => w.id).join() === 'wo-3,wo-2', 'finds by customer, newest first');
  ok(f.m('eagle cat6').map(w => w.id).join() === 'wo-2', 'every typed word must match');
  ok(f.m('').length === 0 && f.m('   ').length === 0, 'nothing typed → no list');
  ok(f.l(DB.workOrders[0]) === 'WO-917212 · Test Customer 1 · CI smoke lifecycle', 'each match shows WO number · customer · description');
  ok(!/<select id="wiz-job"/.test(wt) && /id="wiz-wo-search"/.test(wt), 'the 4,725-row dropdown is gone; a search box replaces it');
}

// 2. the project is saved with work_order_id (text) and the WO links back
ok(/work_order_id:_wiz\.proj\.jobId\|\|null/.test(grab(wt, 'wtCreateProject')) && !/job_id:_wiz\.proj\.jobId/.test(wt), 'project create saves work_order_id, not the uuid job_id that refused every WO');
ok(/await wtLinkWorkOrder\(proj\.work_order_id, proj\.id\)/.test(grab(wt, 'wtCreateProject')), 'after create, the work order points back at the project');
ok(/showToast\('Project not created: '[^;]*12000\)/.test(grab(wt, 'wtCreateProject')), 'a failed create says so and stays on screen');
{
  let woUpd = null, projUpd = null;
  // r661: the project update now asks for the changed row back (.select) and checks it via _wtMustChange
  const sb = { from: t => ({ update: v => ({ eq: (c, id) => { if (t === 'work_orders') woUpd = { v, id }; else projUpd = { v, id }; const r = Promise.resolve({ error: null, data: [{ id }] }); r.select = () => Promise.resolve({ error: null, data: [{ id }] }); return r; } }) }) };
  const DB = { workOrders: [{ id: 'wo-9', wtProjectId: null }] };
  const fn = new Function('DB', '_sb', 'saveDB', grab(wt, '_wtMustChange') + grab(wt, 'wtLinkWorkOrder') + '; return wtLinkWorkOrder;')(DB, sb, () => {});
  fn('wo-9', 'p-1').then(() => {
    ok(DB.workOrders[0].wtProjectId === 'p-1' && woUpd && woUpd.v.wt_project_id === 'p-1' && projUpd && projUpd.v.work_order_id === 'wo-9', 'one link, both ways (work_orders.wt_project_id + wt_projects.work_order_id)');
    rest();
  });
}

function rest() {
  ok(/proj = \(DB\.wtProjects\|\|\[\]\)\.find\(function\(p\)\{ return p\.work_order_id === woId; \}\)/.test(wo), 'the WO Phases tab finds a project by its work_order_id');
  ok(/wtLinkWorkOrder\(wo\.id, projId\)/.test(wo) && /update\(\{ work_order_id: null \}\)/.test(wo), 'WO screen link / unlink keep both sides in step');

  // 3. Systems step decides the items
  const sys = new Function(grab(wt, 'wtItemFitsSystems').replace('function wtItemFitsSystems', 'var WT_ITEM_SYSTEMS=' + wt.match(/var WT_ITEM_SYSTEMS = (\{[\s\S]*?\});/)[1] + '; function wtItemFitsSystems') + '; return wtItemFitsSystems;')();
  const picked = ['structured_wiring', 'wireless_ap'];
  ok(sys('outlet', picked) && sys('ap', picked) && sys('panel', picked), 'Structured Wiring + Wireless keeps outlets, panels, APs');
  ok(!sys('camera', picked) && !sys('deadbolt', picked) && !sys('door_controller', picked), '… and drops cameras, deadbolts, door controllers (seen live on r659)');
  ok(sys('camera', []) && sys('my_custom_type', picked), 'nothing picked keeps everything; a company\'s own item type is never dropped');
  ok(/wtPlanRoomItems\(_pr, [^)]*_wiz\.proj\.systems\)/.test(grab(wt, 'wtCreateProject')), 'project create applies the Systems filter (r684: through wtPlanRoomItems, the same plan the builder previews)');

  // 4. assignments: never the assigner; bell only to a real login
  const sa = grab(wt, 'wtSaveAssignments');
  ok(/assigned_to:\s+null,/.test(sa) && !/wtCurrentUserId\(\), \/\/ fallback to assigner/.test(wt), 'assignment sends assigned_to null — the server fills the tech\'s login (no assigner fallback)');
  ok(/if \(newRec && newRec\.assigned_to\) await wtNotifyAssignment/.test(sa) && /No ProBid login, so no alert was sent/.test(sa), 'the alert goes only to the tech\'s login; no login → the office is told');
  ok(/if \(!_sb \|\| !WT\.proj \|\| !assignment \|\| !assignment\.assigned_to\) return;/.test(grab(wt, 'wtNotifyAssignment')), 'no login → no bell (it went to the assigner on r659)');

  // 5. who sees what: the server decides; field devices download their projects
  ok(/return \(DB\.wtProjects\|\|\[\]\)\.some/.test(grab(wt, 'wtIsAssigned')) && /return DB\.wtProjects \|\| \[\];/.test(grab(wt, 'wtGetVisibleProjects')), 'the app shows exactly the projects the server gave (no role-name / name-match gate)');
  const fieldBranch = auth.slice(auth.indexOf('if (!_fullPull) {'), auth.indexOf('if (_fullPull) { // r409'));
  ok(/from\('wt_projects'\)/.test(fieldBranch), 'a field device downloads its Work Tracking projects (was office-only → "No projects assigned to you")');
  ok(/wtRefreshProjects\(\);/.test(grab(wt, 'renderWorkTracking')) && /from\('wt_projects'\)/.test(grab(wt, 'wtRefreshProjects')), 'opening the list asks the server again (a just-assigned tech sees it now)');

  // 6. flags: real nulls (r659 sent the word 'null')
  {
    let saved = null;
    const doc = { getElementById: id => ({ 'flag-desc': { value: 'grid missing' }, 'flag-title': { value: 'Grid' }, 'flag-bldg': { value: '' }, 'wt-flag-modal': { remove() {} } })[id] || null };
    const fn = new Function('document', 'WT', 'wtSaveFlag', 'wtCurrentUserId', 'wtCurrentUserName', 'showToast', 'wtRenderFlagsView', 'window', grab(wt, 'wtSubmitFlag') + '; return wtSubmitFlag;')(
      doc, { proj: { id: 'p-1' }, view: 'flags' }, async f => { saved = f; }, () => 'u-1', () => 'Test Owner', () => {}, () => {}, {});
    fn('null', 'null').then(() => {
      ok(saved && saved.item_id === null && saved.room_id === null && saved.building_id === null && saved.is_freeform === true, 'a flag with no item/room saves nulls, not the text "null"');
      ok(wt.indexOf("onclick=\"wtSubmitFlag('+(itemId?'\\''+itemId+'\\'':'null')+','+(roomId?'\\''+roomId+'\\'':'null')+')\"") >= 0, 'the Submit button passes null (not \'null\') when there is no item');
      tail();
    });
  }
}

function tail() {
  // 7. reworks: the duplicate rw-desc (old Phase-1 window) is gone; severity always saved; assignee by name
  ok((html.match(/id="rw-desc"/g) || []).length === 0, 'index.html no longer holds the old rework window\'s rw-desc (Log Rework read that empty box)');
  ok(!/id="modal-wt-(project|building|room|checkoff|rework)"/.test(html) && /id="modal-section-editor"/.test(html), 'the 5 dead Phase-1 Work Tracking windows are removed; the quote section editor stays');
  const sr = grab(wt, 'wtSaveRework');
  ok(/var upd = \{ severity:sev, category:cat, fault:fault \};/.test(sr) && /upd\.assigned_to = null; upd\.assigned_to_name = assignName;/.test(sr), 'rework severity is always saved; the assignee goes by name (server finds the login)');
  ok(/var _rmNo = \{\};/.test(grab(wt, 'wtOpenReworkModal')), 'the rework item list names the room');

  // 8. small things seen live
  ok(/showToast\('✓ '\+\(item\.name\|\|'Item'\)\+' — '/.test(grab(wt, 'wtQuickComplete')), 'the check-off message names the item and phase ("undefined marked complete" on r659)');
  ok(/aria-label="Building name" style="flex:1 1 220px;min-width:0/.test(wt) && /aria-label="Building type"[^>]*style="flex:none;width:auto/.test(wt), 'the building name box keeps its width next to the type list');
  ok(/wtWizRefreshStep3\(\);   \/\/ r660/.test(grab(wt, 'wtWizGenRooms2')), 'generating rooms redraws the floor tabs (no more "Floor 1 (0)")');

  // 9. the database rules (guarded: the .sql file is not shipped in the app zip)
  const sqlP = path.join(__dirname, '..', 'migrations', 'r660-work-tracking-stage-a.sql');
  if (fs.existsSync(sqlP)) {
    const sql = fs.readFileSync(sqlP, 'utf8');
    ok(/add column if not exists work_order_id text/.test(sql), 'SQL: wt_projects.work_order_id is TEXT (work order ids are text)');
    ok(/function public\.app_wt_can_see/.test(sql) && /app_wt_perm\('wt\.viewall'\)/.test(sql) && /wo_assigned\(w\.assigned_techs, w\.assigned_tech_ids\)/.test(sql), 'SQL: can-see = View All, assigned, or on the work order');
    ok(/policyname like 'auth_all_%'/.test(sql) && !/create policy [^;]*using \(true\)[^;]*wt_projects/.test(sql), 'SQL: every auth_all_* (USING true) rule is dropped');
    ok(/coalesce\(btrim\(a\.assigned_to_name\),''\) <> ''/.test(sql), 'SQL: a blank name never matches (rule 200)');
    ok(/alter column assigned_to drop not null/.test(sql) && /trg_wt_assignment_login/.test(sql) && !/NEW\.assigned_to := auth\.uid\(\)/.test(sql), 'SQL: the assignee login comes from the name, never the assigner');
    ok(/trg_wt_rework_login/.test(sql), 'SQL: rework "Assign to" follows the same rule');
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
