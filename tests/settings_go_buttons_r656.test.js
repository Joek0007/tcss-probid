// r656 — live check of r655 found back office seeing Settings' Audit Log / Recycle Bin buttons: _applyMsTabPerms
// (dispatch.js) treated a button with no data-tab as "no rule = allowed". Runs the REAL function on stub buttons.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const disp = R('js/dispatch.js'), html = R('index.html'), core = R('js/core.js');
console.log('r656 Settings go-buttons + Scanner lights Inventory');
const permSrc = disp.slice(disp.indexOf('var _MS_TAB_PERM'), disp.indexOf('function switchMsTab('));
function run(canPages, perms) {
  const mk = (attrs) => ({ style: {}, getAttribute: k => (k in attrs ? attrs[k] : null) });
  const btns = [mk({'data-tab':'company'}), mk({'data-tab':'leads'}), mk({id:'ms-tab-go-auditlog','data-go-page':'auditlog'}), mk({id:'ms-tab-go-recyclebin','data-go-page':'recyclebin'})];
  const document = { querySelectorAll: s => s === '.ms-tab' ? btns : [], getElementById: () => null };
  const first = new Function('document', 'hasPermission', '_canAccessPage', permSrc + '; return _applyMsTabPerms();')(document, k => perms.indexOf(k) >= 0, p => canPages.indexOf(p) >= 0);
  return { first, audit: btns[2].style.display, bin: btns[3].style.display };
}
let r = run([], ['settings.company']);
ok(r.audit === 'none' && r.bin === 'none', 'back office: Audit Log and Recycle Bin buttons hidden (r655 showed them)');
r = run(['auditlog'], ['settings.company']);
ok(r.audit === '' && r.bin === 'none', 'manager: Audit Log shows, Recycle Bin hidden');
r = run(['auditlog', 'recyclebin'], ['settings.company', 'leads.config']);
ok(r.audit === '' && r.bin === '', 'owner: both show');
ok(r.first === 'company', 'a go-button is never picked as the first Settings tab to open');
ok(/id="ms-tab-go-auditlog"\s+data-go-page="auditlog"/.test(html) && /id="ms-tab-go-recyclebin" data-go-page="recyclebin"/.test(html), 'both buttons carry data-go-page');
ok(/var litParent = \(fam && fam !== id\) \? fam : \(id === 'scanner' \? 'inventory' : null\);/.test(core), 'Scanner page keeps Inventory lit in the menu');
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
