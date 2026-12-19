// r366 — staging 2026-12-04: a $1.23 expense was added to CLOSED WO-970360 through the Expenses tab and reached the DB.
// Runs the REAL _woChildWriteBlocked and checks every WO child writer calls it first.
const fs = require('fs');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r366 a closed work order takes no child changes ──');
const src = wo.slice(wo.indexOf('function _woChildWriteBlocked'), wo.indexOf('// Grey out the action controls'));
const toasts = [];
const blocked = new Function('DB', 'showToast', '_isWOLocked', src + '; return _woChildWriteBlocked;')(
  { workOrders: [{ id:'closed1', status:'Invoice Sent (By E-MAIL)' }, { id:'open1', status:'Open- "In Progress"' }] },
  function(m){ toasts.push(m); },
  function(w){ return /Invoice Sent|Closed|Void/.test(w.status); });
ok('closed WO → blocked with a reopen message', blocked('closed1', 'expenses') === true && /closed — reopen it to change expenses/.test(toasts[0]));
ok('open WO → allowed', blocked('open1', 'expenses') === false);
ok('no WO (office time) → allowed', blocked('', 'labor') === false && blocked('office', 'labor') === false);
const R561G="if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never \"saved\" on an out-of-date build */ ";
function guarded(sig){ const i = wo.indexOf(sig); let rest = wo.slice(i + sig.length, i + sig.length + 200); if (rest.startsWith(R561G)) rest = rest.slice(R561G.length); return i >= 0 && /^\n  if \(_woChildWriteBlocked\(/.test(rest); }
['function addWOExpense() {','function editWOExpense(id){','function deleteWOExpense(id) {','function addWOPart() {','function deleteWOPart(id) {',
 'function useReservedPart(id) {','function releaseReservedPart(id) {','function addWOChecklistItem() {','function deleteWOChecklistItem(id) {',
 'function toggleWOChecklistItem(id,checked) {','function addWOLaborEntry() {','function deleteWOLabor(id) {','function woRemoveTech(techName) {',
 'async function woStartTimer(type) {','async function saveFieldLogEntry(woId) {'].forEach(sig => ok(sig.replace(/function |\(.*$/g,'') + ' checks the lock first', guarded(sig)));
ok('manual time entry save checks the target WO and the entry\'s current WO', /function saveManualTimeEntry\(\) \{(?:if \(typeof _staleSaveStop[^\n]*)?\n  \/\/ r366[\s\S]{0,600}_woChildWriteBlocked\(_r366wo, 'labor'\)[\s\S]{0,200}_woChildWriteBlocked\(_r366old\.woId \|\| _r366old\.jobId, 'labor'\)/.test(field));
ok('time entry delete checks the entry\'s WO', /_delEntry && typeof _woChildWriteBlocked==='function' && _woChildWriteBlocked\(_delEntry\.woId \|\| _delEntry\.jobId, 'labor'\)\) return;/.test(field));
ok('every tab render re-applies the closed-WO lock to its controls', /function switchWOTab\(tab\) \{\n  _switchWOTabInner\(tab\);\n  setTimeout\(_woLockTabActions, 0\);/.test(wo));
ok('comments + documents stay open on a closed WO', /if \(_woTab==='comments' \|\| _woTab==='photos'\) return;/.test(wo));
ok('Work/Travel Timer hidden on a closed WO (r440: the clock box renders nothing on a closed WO)', /_woClockRender\(\);   \/\/ r440/.test(wo) && /_isWOLocked==='function' && _isWOLocked\(wo\)\) \|\| !canClock/.test(wo));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
