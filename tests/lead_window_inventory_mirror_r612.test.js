// r612 — from Joe's live demo-data run (12/20): (1) logging an activity and pressing "Not now" made closing the lead ask
// "You have unsaved changes" (the hidden activity-type value counted as an edit); (2) a long lead name wrapped the window
// header to two rows, moving Save / ✕; (3) an estimator's device pushed the inventory mirror the database only lets stock
// handlers write → "14 changes you're not allowed to save" that never cleared.
const fs = require('fs'), vm = require('vm');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const L = R('js/leads.js'), A = R('js/auth.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r612 lead window + inventory mirror ──');
ok('activity type is not counted as an unsaved edit', /id="ld-a-type" value="call" data-unsaved-ignore="1"/.test(L));
ok('header stays on one row', /class="ld-head" style="[^"]*flex-wrap:nowrap/.test(L) && /class="ld-head-r" style="[^"]*flex-shrink:0/.test(L));
ok('long name shortens with … and shows in full on hover', /<h3 title="' \+ _ldcEsc\(/.test(L) && /text-overflow:ellipsis;white-space:nowrap">' \+ \(l \?/.test(L));
ok('phones may still wrap the header', /@media \(max-width:760px\)\{[^}]*\}#modal-ld \.ld-head,#modal-ld \.ld-head-l,#modal-ld \.ld-head-r\{flex-wrap:wrap!important\}/.test(L));
ok('renamed lead keeps the hover title in step', /h\.textContent = saved\.title \|\| saved\.company_name \|\| 'Lead'; h\.title = h\.textContent;/.test(A + L));
ok('inventory keys match the database app_can_move_stock()', /_INV_MIRROR_KEYS = \['page\.inventory','page\.scanner','po\.receive','wo\.parts_manage','inventory\.edit','inv\.adjust'\]/.test(A));
ok('inventory mirror push skipped without stock rights', /for \(var inv of \(_invMirrorOk \? \(DB\.inventory \|\| \[\]\) : \[\]\)\)/.test(A));
// behaviour: _rowSynced clears a stale refusal; the permission helper follows hasPermission
const i = A.indexOf('function _rowSynced'); const j = A.indexOf('function _rowDirty');
const ctx = { DB: { _refused: { inventory: { a: 'x', b: 'y' } } } };
vm.createContext(ctx);
vm.runInContext("var _rowSnap={inventory:{}}; var _ROW_HASH_SKIP={}; function _rowHash(r){return JSON.stringify(r);} " + A.slice(i, j), ctx);
vm.runInContext("_rowSynced('inventory','a',{q:1})", ctx);
ok('a cloud-confirmed row leaves the refused list', !('a' in ctx.DB._refused.inventory) && ('b' in ctx.DB._refused.inventory));
ctx.hasPermission = (k) => k === 'po.receive';
ok('a person with one stock key may write the mirror', vm.runInContext('_canWriteInventoryMirror()', ctx) === true);
ctx.hasPermission = () => false;
ok('an estimator may not', vm.runInContext('_canWriteInventoryMirror()', ctx) === false);
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
