// r434 — r433 follow-ups found live on Test Tech's browser: (1) inventory + contracts (changed-only by _rowDirty) now honour
// the refusal memory; (2) job children of work orders the device no longer holds and (3) other people's time records are
// removed for a person who can't see them — before, each was sent once and refused (8,082 refusals, 17 min).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const auth = R('js/auth.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
function cut(src, a0, b0){ const a = src.indexOf(a0), b = src.indexOf(b0, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + a0); return src.slice(a, b); }
console.log('── r434 job + time leftovers dropped, refusal memory for inventory/contracts ──');

const block = cut(auth, '// r433 — a device keeps only what its person may SEE', '\n// r33 (QUOTES F1)');
const rowBlock = cut(auth, 'function _rowHash(row){', '// The row each loop sends');
const skip = auth.match(/var _ROW_HASH_SKIP = [^;]*;/);
function make(perms, me){
  const env = { persisted: 0 };
  const f = new Function('DB', '_currentUser', 'hasPermission', '_officeSnap', '_officeHashFor', '_scheduleLocalPersist', 'console', '_rowSnap',
    (skip ? skip[0] : 'var _ROW_HASH_SKIP = {};') + rowBlock + block + '; return { _dropUnviewable, _noteRefusal, _rowDirty, _rowHash, _rowSynced };');
  env.DB = {}; env.rowSnap = { inventory: {} };
  env.api = f(env.DB, { role: 'lead_tech', full_name: me || 'Test Tech' }, k => !!perms[k], {}, (t, r) => JSON.stringify(r), () => env.persisted++, { log(){}, warn(){} }, env.rowSnap);
  return env;
}
const today = new Date(), iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const yday = iso(new Date(Date.now() - 86400000)), old = '2026-11-09';

// lead tech: assigned-only WOs, crew clock, no viewall
const lead = { 'page.workorders': true, 'wo.view_assigned_only': true, 'time.clockteam': true };
const e = make(lead);
e.DB.workOrders = [{ id: 'w1' }, { id: 'w2' }];
e.DB.woExpenses = Array.from({ length: 8000 }, (_, i) => ({ id: 'x' + i, woId: 'old' + i, _synced: true }))
  .concat([{ id: 'mine1', woId: 'w1', _synced: true }, { id: 'new1', woId: 'gone' }]);
e.DB.woLabor = [{ id: 'l1', woId: 'old', _synced: true }, { id: 'l2', woId: 'w2', _synced: true }];
e.DB.woParts = [{ id: 'p1', woId: 'old', _synced: true }];
e.DB.woChecklist = [{ id: 'c1', woId: 'w1', _synced: true }];
e.DB.timeEntries = [{ id: 't1', techName: 'Test Tech' }, { id: 't2', techName: 'Marcus Pineda', addedBy: 'Test Tech' }, { id: 't3', techName: 'Marcus Pineda', addedBy: 'Lisa' }, { id: 't4', techName: 'test tech ' }];
e.DB.workDays = [{ id: 'd1', techName: 'Test Tech', date: old }, { id: 'd2', techName: 'Larry Voncannon', date: old }, { id: 'd3', techName: 'Marcus Pineda', date: yday }, { id: 'd4', techName: 'Lisa Lammonds', date: '2026-11-18' }, { id: 'd5', techName: 'Lisa Lammonds', date: '2099-12-22' }];   // d5 = r435: a teammate's future time off
e.DB._refused = { wo_expenses: { x1: 'h' }, app_work_days: { d2: 'h' } };
e.api._dropUnviewable();
ok('job expenses of work orders not on the device are removed (8,000)', e.DB.woExpenses.length === 2 && e.DB.woExpenses[0].id === 'mine1');
ok('a never-sent expense is kept even if its WO is not here', e.DB.woExpenses.some(r => r.id === 'new1'));
ok('labor / parts / checklist follow the same rule', e.DB.woLabor.map(r => r.id).join() === 'l2' && e.DB.woParts.length === 0 && e.DB.woChecklist.length === 1);
ok('time: my own (name, any case) + shifts I added stay; someone else\'s goes', e.DB.timeEntries.map(r => r.id).join() === 't1,t2,t4', e.DB.timeEntries.map(r => r.id).join());
ok('day records: mine + (crew clock) teammates\' from yesterday/today stay; older AND future teammates\' go', e.DB.workDays.map(r => r.id).join() === 'd1,d3', e.DB.workDays.map(r => r.id).join());
ok('refusal memory for those tables is cleared', !e.DB._refused.wo_expenses && !e.DB._refused.app_work_days);

const e2 = make({ 'page.workorders': true, 'wo.view_assigned_only': true });
e2.DB.workDays = [{ id: 'd3', techName: 'Marcus Pineda', date: yday }];
e2.api._dropUnviewable();
ok('without Clock Team In/Out even yesterday\'s teammate day goes', e2.DB.workDays.length === 0);

// office: sees every WO + all time → nothing removed
const off = make({ 'page.workorders': true, 'time.viewall': true, 'time.correct': true, 'cust.view': true, 'quote.view': true, 'page.invoices': true, 'page.recurring': true, 'page.contracts': true });
off.DB.workOrders = [{ id: 'w1' }]; off.DB.woExpenses = [{ id: 'x', woId: 'older', _synced: true }]; off.DB.timeEntries = [{ id: 't', techName: 'Someone' }]; off.DB.workDays = [{ id: 'd', techName: 'Someone', date: old }];
ok('office person: nothing removed', off.api._dropUnviewable() === 0 && off.DB.woExpenses.length === 1 && off.DB.timeEntries.length === 1 && off.DB.workDays.length === 1);

// refusal memory on _rowDirty (inventory / contracts)
const inv = make({});
const row = { id: 'i1', name: 'R422 Test Cable', qty: 8 };
ok('inventory row never synced → changed', inv.api._rowDirty('inventory', 'i1', row) === true);
inv.api._noteRefusal('inventory', { id: 'i1' }, { code: '42501' }, inv.api._rowHash(row));
ok('refused inventory row is not re-sent while unchanged', inv.api._rowDirty('inventory', 'i1', row) === false);
ok('…and is tried again once it changes', inv.api._rowDirty('inventory', 'i1', Object.assign({}, row, { qty: 9 })) === true);
ok('inventory + contracts pass the row hash to the memory', /'inventory', inv, _rowHash\(_invMRow\)\)/.test(auth) && /'contracts', ctr, _rowHash\(_ctrRow\)\)/.test(auth));

ok('build r434 everywhere', /APP_BUILD = 'v9 · r(43[4-9]|4[4-9]\d|[5-9]\d\d)'/.test(html) && /SHELL_VERSION = 'r(43[4-9]|4[4-9]\d|[5-9]\d\d)'/.test(sw) && /js\/auth\.js\?v=r(43[4-9]|4[4-9]\d|[5-9]\d\d)/.test(html));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
