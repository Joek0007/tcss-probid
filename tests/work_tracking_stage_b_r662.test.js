// r662 — Work Tracking Stage B part 1 (MAP-r662-r663). Runs the REAL functions where they can run; static checks only
// for markup placement and the SQL file.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const wt = R('js/worktracking.js'), disp = R('js/dispatch.js'), rep = R('js/reports.js');
const sqlPath = path.join(__dirname, '..', 'migrations', 'r662-work-tracking-stage-b.sql');
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : null;
console.log('r662 Work Tracking Stage B (setup, confirm/acknowledge, roll-up)');
function grab(src, name) {
  const re = new RegExp('(async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src); if (!m) return '';
  const i = m.index; let d = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  return '';
}

// 1. wizard step 1: job type, dates, budget
{
  const s1 = grab(wt, 'wtWizStep1'), nx = grab(wt, 'wtWizNext');
  ok(/data-shape="'\+t\[0\]\+'"/.test(s1) && /\['apartments','Apartments'/.test(s1) && /\['commercial','Commercial'/.test(s1), 'step 1 offers Apartments or Commercial');
  ok(/id="wiz-start" type="date"/.test(s1) && /id="wiz-target" type="date"/.test(s1) && /id="wiz-budget" type="number"/.test(s1), 'step 1 has start, target finish and budget hours');
  ok(/_wiz\.proj\.startDate=/.test(nx) && /_wiz\.proj\.targetDate=/.test(nx) && /_wiz\.proj\.budgetHours=/.test(nx) && /Target finish is before the start date/.test(nx), 'Next reads the dates and budget, and refuses a target before the start');
  const DB = { quotes: [{ id: 'q1', totalLaborHours: 42.25 }, { id: 'q2', totalLaborHours: 0 }] };
  const f = new Function('DB', grab(wt, 'wtQuoteHoursForWO') + '; return wtQuoteHoursForWO;')(DB);
  ok(f({ quoteId: 'q1' }) === 42.3 && f({ quoteId: 'q2' }) === null && f({}) === null && f(null) === null, 'budget starts from the WO\'s quote hours only when the quote has some');
}

// 2. commercial items come from typed counts (the real builder)
{
  const cat = { itm_01: { name: 'Cat6 Outlet — Single', category: 'outlet', item_type: 'outlet', cable_count: 1, cable_types: ['Cat6'] }, itm_09: { name: 'Wireless AP — Ceiling', category: 'device', item_type: 'ap', cable_count: 1, cable_types: ['Cat6'] } };
  const f = new Function('wtCatalogItem', 'WT_PHASES', grab(wt, 'wtCatPhotoOn') + grab(wt, 'wtCatPhotoPhases') + grab(wt, 'wtItemsFromCounts') + '; return wtItemsFromCounts;')(id => cat[id], [{ id:'rough_in' }, { id:'devicing' }, { id:'testing' }]);   // r694: verify steps retired · r696: items copy the photo rule
  const items = f([{ number: 'East office wing', counts: { itm_01: 3, itm_09: 1, gone: 5 } }, { number: 'MDF', counts: { itm_01: 0 } }], [{ id: 'r1' }, { id: 'r2' }], 'b1', 'p1');
  ok(items.length === 4, 'counts make one item each (3 outlets + 1 AP; 0 and unknown items make none)');
  ok(items[0].name === 'Cat6 Outlet — Single #1 — East office wing' && items[3].name === 'Wireless AP — Ceiling — East office wing', 'item names say what and where');
  ok(items.every(i => i.room_id === 'r1' && i.building_id === 'b1' && i.project_id === 'p1' && i.phases_required.join() === 'rough_in,devicing,testing'), 'items sit in their area with the three work steps (r694: verify steps retired)');
}
{
  const cp = grab(wt, 'wtCreateProject');
  ok(/job_shape:\(_wiz\.proj\.shape==='commercial'\?'commercial':'apartments'\)/.test(cp) && /start_date:_wiz\.proj\.startDate\|\|null/.test(cp) && /budget_hours:/.test(cp) && /brand:wtBrandForWO\(_wiz\.proj\.jobId\)/.test(cp), 'the project saves job type, dates, budget and the WO\'s company');
  ok(/wtPlanRoomItems\(_pr, _wiz\.proj\.shape==='commercial'\?'commercial':'apartments'/.test(cp), 'a commercial project makes its items from the counts (r684: wtPlanRoomItems, commercial branch = the typed counts)');
  const DB = { workOrders: [{ id: 'w1', brand: 'DCC' }, { id: 'w2', ownerCo: 'TCSS' }, { id: 'w3' }] };
  const b = new Function('DB', grab(wt, 'wtBrandForWO') + '; return wtBrandForWO;')(DB);
  ok(b('w1') === 'DCC' && b('w2') === 'TCSS' && b('w3') === null && b('') === null, 'letterhead company follows the work order');
  ok(/if \(_wiz\.proj\.shape === 'commercial'\) return wtWizStep3Commercial\(b, fl\)/.test(grab(wt, 'wtWizStep3')), 'the rooms step switches to areas for Commercial');
  ok(/totalItems \+= wtWizAreaItemCount\(r\)/.test(grab(wt, 'wtWizStep5')), 'the review counts commercial items from the counts');
}
// 3. area types are a company Settings list
{
  const def = ['Office', 'Production', 'Warehouse', 'IDF / MDF', 'Common area', 'Exterior', 'Other'];
  const mk = (settings) => new Function('DB', 'var WT_DEFAULT_AREA_TYPES = ' + JSON.stringify(def) + ';' + grab(wt, 'wtAreaTypes') + '; return wtAreaTypes;')({ settings });
  ok(mk({})().join() === def.join() && mk({ wtAreaTypes: ['Lab', ' ', 'Clean room'] })().join() === 'Lab,Clean room', 'area types come from Settings, with a default list');
  ok(/DB\.settings\.wtAreaTypes = list/.test(grab(wt, 'wtSaveAreaTypes')) && /_pushSettingsToCloud\(\)/.test(grab(wt, 'wtSaveAreaTypes')) && /_wtDenyManage\(\)/.test(grab(wt, 'wtSaveAreaTypes')), 'saving area types goes to the company settings, only with wt.create');
}

// 4. confirming: never your own; save first; one refusal doesn't stop the rest
{
  const f = new Function('wtCurrentUserId', grab(wt, 'wtIsMyCheckoff') + '; return wtIsMyCheckoff;')(() => 'me');
  ok(f({ checked_by: [{ user_id: 'me' }] }) === true && f({ checked_by: [{ user_id: 'x' }] }) === false && f({}) === false, 'own check-off is recognised by login');
  const cc = grab(wt, 'wtConfirmCheckoff');
  ok(/if \(wtIsMyCheckoff\(co\)\)/.test(cc) && !/Object\.assign\(co, payload\)/.test(cc) && /Not confirmed: /.test(cc), 'confirm refuses your own, and only changes the screen after the server agrees');
  const ca = grab(wt, 'wtConfirmAllVisible');
  ok(/!wtIsMyCheckoff\(c\)/.test(ca) && /catch\(e\) \{ failed\.push/.test(ca) && /not confirmed: /.test(ca), 'Confirm all skips your own and reports any refusal without stopping');
  const cv = grab(wt, 'wtRenderConfirmView');
  ok(/'Your own'/.test(cv.replace(/<[^>]*>/g, '')) || />Your own</.test(cv), 'your own check-offs show "Your own" instead of a Confirm button');
  ok(/canVerify&&!wtIsMyCheckoff\(co\)/.test(wt), 'the check-off window has no Confirm button on your own work');
  ok(/hasPermission\('wt\.confirm'\)/.test(grab(wt, 'wtIsVerifyRole')) && !/back_office/.test(grab(wt, 'wtIsVerifyRole')), 'confirming follows the permission matrix, not a role list');
  ok(/canAck/.test(cv) && /wtConfirmedSinceAck\(d\)/.test(cv) && /Acknowledge '\+since\.length\+' confirmed/.test(cv), 'the office sees confirmed-since-last-look and an Acknowledge button');
  const since = new Function('wtConfirmOn', 'wtCoCounts', 'wtIsVerifyPhase', grab(wt, 'wtConfirmedSinceAck') + '; return wtConfirmedSinceAck;')(() => true, c => !!c && c.status === 'confirmed', () => false);   // r694 helpers (confirm step on)
  const d = { lastAck: { through_at: '2026-12-20T10:00:00Z' }, checkoffs: [{ status: 'confirmed', confirmed_at: '2026-12-21T09:00:00Z' }, { status: 'confirmed', confirmed_at: '2026-12-19T09:00:00Z' }, { status: 'complete' }] };
  ok(since(d).length === 1 && since({ checkoffs: d.checkoffs }).length === 2, 'only confirmations after the last acknowledgement are new');
  ok(/from\('wt_acknowledgements'\)\.insert\(\{ project_id: WT\.proj\.id, confirmed_count: since\.length \}\)/.test(grab(wt, 'wtAcknowledge')), 'Acknowledge writes the stamp (the server fills who and when)');
}
// 5. permission defaults match the server
{
  const conf = /key:'wt\.confirm',[^\n]*defaults:\{([^}]*)\}/.exec(disp)[1];
  const ack = /key:'wt\.acknowledge',[^\n]*defaults:\{([^}]*)\}/.exec(disp);
  ok(/back_office:0/.test(conf) && /lead_tech:1/.test(conf), 'back office no longer confirms by default; the lead does');
  ok(!!ack && /back_office:1/.test(ack[1]) && /lead_tech:0/.test(ack[1]), 'new wt.acknowledge: office yes, lead no');
}
// 6. big projects load whole (rule 216) + last acknowledgement
{
  const ld = grab(wt, 'wtLoadProjectData');
  ok(/_all\(function\(\)\{ return _sb\.from\('wt_items'\)/.test(ld) && /_all\(function\(\)\{ return _sb\.from\('wt_checkoffs'\)/.test(ld), 'items and check-offs are read page by page (no 1,000-row cut)');
  ok(/from\('wt_acknowledgements'\)/.test(ld) && /lastAck:/.test(ld), 'the last acknowledgement loads with the project');
}
// 7. roll-up status (the real function)
{
  const st = new Function(grab(wt, 'wtRollupStatus') + '; return wtRollupStatus;')();
  const now = new Date(2027, 0, 20, 12, 0, 0);
  const r = (conf, last) => ({ phases_total: 100, phases_confirmed: conf, last_activity: last });
  const recent = new Date(2027, 0, 20, 9).toISOString(), old = new Date(2027, 0, 12, 9).toISOString();
  ok(st({ start_date: '2027-01-01', target_date: '2027-01-31' }, r(70, recent), now).key === 'on_track', 'ahead of the straight line → On track');
  ok(st({ start_date: '2027-01-01', target_date: '2027-01-31' }, r(40, recent), now).key === 'behind', 'below the straight line → Behind');
  ok(st({ start_date: '2027-01-01', target_date: '2027-01-15' }, r(95, recent), now).key === 'behind', 'past the target and not done → Behind');
  ok(st({ start_date: '2027-01-01', target_date: '2027-03-31' }, r(30, old), now).key === 'idle' && st({}, r(30, old), now).label === 'Idle 8 days', 'no check-off for 5+ days → Idle N days');
  ok(st({}, r(30, recent), now).key === 'no_target', 'no target date → says so');
  ok(st({ target_date: '2027-01-15' }, r(100, old), now).key === 'done' && st({}, r(100, recent), now).pct === 100, 'everything confirmed → Done');
  ok(st({}, null, now).pct === 0, 'no numbers yet → 0%');
}
{
  const ls = grab(wt, 'wtRenderProjectList');
  ok(/wtRollupRows\(projects\)/.test(ls) && /showHours/.test(ls) && /hasPermission\('wt\.viewall'\)/.test(ls), 'the list is the roll-up, with hours only for wt.viewall');
  ok(/_sb\.rpc\('wt_projects_rollup'\)/.test(grab(wt, 'wtLoadRollup')), 'list numbers come from one server call');
  ok(/wtRollupRows\(vis\)\.slice\(0,5\)/.test(rep) && !/D: 0\/0 &nbsp; T: 0\/0/.test(rep), 'the dashboard card shows the top 5 of the same roll-up (no hard-coded 0/0)');
  ok(/WT\.rollupAt = 0;/.test(grab(wt, 'wtSaveCheckoff')), 'a check-off refreshes the roll-up next time it shows');
  ok(/wtSaveProjectDetails/.test(grab(wt, 'wtEditProject')) && /start_date:start, target_date:target/.test(grab(wt, 'wtSaveProjectDetails')) && /_wtMustChange\(/.test(grab(wt, 'wtSaveProjectDetails')), 'dates and budget can be changed later (checked on the server)');
}
// 8. the SQL
if (sql) {
  ok(/create trigger trg_wt_checkoff_confirm before insert or update on public\.wt_checkoffs/.test(sql) && /e->>'user_id' = auth\.uid\(\)::text/.test(sql) && /NEW\.checked_by := OLD\.checked_by/.test(sql), 'server refuses confirming your own check-off, even if the request rewrites who did it');
  ok(/NEW\.confirmed_by\s*:= auth\.uid\(\)/.test(sql) && /NEW\.confirmed_at\s*:= now\(\)/.test(sql), 'server stamps who confirmed and when');
  ok(/when 'wt\.confirm'\s+then array\['owner','manager','lead_tech','project_manager'\]/.test(sql) && /when 'wt\.acknowledge' then array\['owner','manager','back_office','project_manager'\]/.test(sql), 'server defaults match PERM_DEFS');
  ok(/create table if not exists public\.wt_acknowledgements/.test(sql) && /wt662_ack_ins on public\.wt_acknowledgements for insert/.test(sql) && /app_wt_perm\('wt\.acknowledge'\)/.test(sql), 'acknowledgements table, insert only with wt.acknowledge');
  ok(/security invoker/.test(sql.slice(sql.indexOf('wt_projects_rollup'))) && /t\.wo_id::text = p\.work_order_id/.test(sql) && /case when public\.app_wt_perm\('wt\.viewall'\)/.test(sql), 'roll-up runs as the caller; hours from time entries on the linked WO, only with wt.viewall');
} else { console.log('  (SQL file not shipped — skipped SQL checks)'); }

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
