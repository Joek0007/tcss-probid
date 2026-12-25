// r661 — fixes found by the r660 end-to-end run on staging (2026-12-25). Runs the REAL functions where they can run.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const wt = R('js/worktracking.js'), wo = R('js/workorders.js');
console.log('r661 Work Tracking fixes from the r660 live run');
function grab(src, name) {
  const re = new RegExp('(async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src); if (!m) return '';
  const i = m.index; let d = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  return '';
}

(async () => {
  // 1. a change the server refuses (0 rows, no error) is reported as refused — live: "Tech removed" while the row stayed
  {
    const must = new Function(grab(wt, '_wtMustChange') + '; return _wtMustChange;')();
    let threw = '';
    try { must({ error: null, data: [] }, 'the removal'); } catch (e) { threw = e.message; }
    ok(/did not save the removal/.test(threw), '0 rows back → error, not success');
    let threw2 = ''; try { must({ error: { message: 'boom' }, data: null }); } catch (e) { threw2 = e.message; }
    ok(threw2 === 'boom', 'a server error still comes through as itself');
    ok(must({ error: null, data: [{ id: 1 }] }).length === 1, 'a real change passes');
  }
  // run the real wtRemoveAssignment against a server that refuses
  {
    const toasts = []; const d = { assignments: [{ id: 'a1', assigned_to_name: 'Test Tech #3' }] };
    const sb = { from: () => ({ delete: () => ({ eq: () => ({ select: () => Promise.resolve({ error: null, data: [] }) }) }) }) };
    const fn = new Function('_sb', 'showToast', 'showConfirm', 'wtProjData', 'wtRenderDashboard', 'hasPermission',
      grab(wt, 'wtCanManage') + grab(wt, '_wtDenyManage') + grab(wt, '_wtMustChange') + grab(wt, 'wtRemoveAssignment') + '; return wtRemoveAssignment;')
      (sb, (m, t) => toasts.push([m, t]), async () => true, () => d, () => {}, () => true);
    await fn('a1');
    ok(d.assignments.length === 1, 'refused removal: the tech stays on screen');
    ok(toasts.some(t => t[1] === 'error' && /did not save/.test(t[0])) && !toasts.some(t => /Tech removed/.test(t[0])), 'refused removal: says it was not saved, never "Tech removed"');
  }
  // 2. setup/team buttons follow the permission matrix (wt.create), not a role list — live: lead tech saw Assign/Remove/Edit/+ Building
  {
    const head = wt.slice(wt.indexOf('wtRenderAssignmentPanel()+'), wt.indexOf('wtRenderAssignmentPanel()+') + 2200);
    ok(/wtCanManage\(\) \? '<button class="btn btn-outline btn-sm" onclick="wtEditProject\(\)">/.test(head), 'Edit shows only with wt.create');
    ok(/wtCanManage\(\) \? '<button class="btn btn-primary btn-sm" onclick="wtAddBuilding\(\)">/.test(head), '+ Building shows only with wt.create');
    ok(/wtCanManage\(\) \? '<button class="btn btn-outline btn-sm" onclick="wtOpenAssignModal\(\)">/.test(head), 'Team shows only with wt.create');
    const panel = grab(wt, 'wtRenderAssignmentPanel');
    ok(/\(wtCanManage\(\)\s*\?'<button onclick="wtRemoveAssignment/.test(panel) && /\(wtCanManage\(\)\s*\?'<button onclick="wtOpenAssignModal/.test(panel), 'Assign / Remove show only with wt.create');
    const fns = ['wtOpenAssignModal', 'wtSaveAssignments', 'wtRemoveAssignment', 'wtEditProject', 'wtEditBuilding', 'wtDeleteBuilding', 'wtEditFloor', 'wtDeleteFloor', 'wtEditRoom', 'wtDeleteRoom', 'wtEditItem', 'wtDeleteItem', 'wtAddBuilding', 'wtAddFloor', 'wtAddRoom'];
    const missing = fns.filter(f => !/if \(_wtDenyManage\(\)\) return;/.test(grab(wt, f).slice(0, 220)));
    ok(missing.length === 0, 'every setup/team action refuses without wt.create' + (missing.length ? ' — missing: ' + missing.join(',') : ''));
    const can = new Function('hasPermission', grab(wt, 'wtCanManage') + '; return wtCanManage;');
    ok(can(k => k === 'wt.create')() === true && can(() => false)() === false, 'wtCanManage reads wt.create from the matrix');
  }
  // 3. every Work Tracking update/delete asks for its rows back
  {
    const lines = wt.split('\n').filter(l => /_sb\.from\('wt_(projects|buildings|floors|rooms|items|assignments|flags|reworks)'\)\.(update|delete)\(/.test(l) && !/wt_notifications/.test(l));
    // cascade deletes of children inside wtDelete* are followed by a checked top-level delete — allowed
    const unchecked = lines.filter(l => !/\.select\(/.test(l) && !/\.delete\(\)\.(eq\('(building_id|floor_id|room_id)'|in\('room_id')/.test(l) && !/\.update\(\{$|\.update\(upd\)/.test(l.trim()));
    ok(unchecked.length === 0, 'no Work Tracking update/delete can silently do nothing' + (unchecked.length ? ' — ' + unchecked.map(s => s.trim().slice(0, 70)).join(' | ') : ''));
    ok(/_wtMustChange\(_rwRes, 'the rework sign-off'\)/.test(wt) && /'the flag resolution'\)/.test(wt) && /'the undo'\)/.test(wt), 'rework sign-off, flag resolve and Undo check the server saved');
  }
  // 4. WO window's Work Tracking button finds the r660 link — live: it matched job_id only and would offer a duplicate
  {
    const f = grab(wo, 'wtOpenFromWorkOrder');
    ok(/wo\.wtProjectId && p\.id === wo\.wtProjectId\) \|\| p\.work_order_id === wo\.id/.test(f) && !/p\.job_id === wo\.id/.test(f), 'finds the project by work_order_id / wtProjectId, not job_id');
  }
  // 5. WO search shows words, not <p> tags — live: "<p>ZZ r569 same-address spot test</p>"
  {
    const l = new Function(grab(wt, '_wtWOLabel') + '; return _wtWOLabel;')();
    ok(l({ woNumber: 'WO-996852', customerName: 'Test Customer 33', description: '<p>ZZ r569 same-address&nbsp;spot test</p>' }) === 'WO-996852 · Test Customer 33 · ZZ r569 same-address spot test', 'description tags stripped');
  }
  // 6. rooms "N/M typed" follows each tap — live: stayed 0/4 after all four were typed
  {
    const st = grab(wt, 'wtWizSetType');
    ok(/getElementById\('wiz-bldg-progress'\)[^;]*;[^]*innerHTML = wtWizBldgProgress\(\)/.test(st) && /id=\\?"wiz-bldg-progress\\?"/.test(wt), 'the summary is redrawn when a room type is tapped');
  }
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
