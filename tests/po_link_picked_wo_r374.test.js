// r374 — picking a WORK ORDER (not a job) in a PO's "Linked Job / Work Order" left the PO with no WO link (3 prod POs,
// 2026-12-05), so its company/letterhead could not follow the WO. Runs the REAL onPOJobChange from js/purchaseorders.js.
const fs = require('fs');
const po = fs.readFileSync(__dirname + '/../js/purchaseorders.js', 'utf8');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) return null; let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r374 PO linked to a picked work order ──');
const els = {}; const el = (id) => (els[id] = els[id] || { value:'' });
global.document = { getElementById: el };
let gateRuns = 0;
global._applyPOBrandGate = () => { gateRuns++; };
global._renderPOSourceChain = () => {};
global.DB = { jobs:[{ id:'job-1', name:'Real job' }], workOrders:[{ id:'wo-A', jobId:'job-X' }, { id:'wo-B', jobId:'job-1' }] };
global._findJobOrWO = (id) => { const w = DB.workOrders.find(x => x.id === id); if (w) return { id:w.id, _isWO:true }; return DB.jobs.find(j => j.id === id) || null; };
eval('global.onPOJobChange = ' + grab(po, 'onPOJobChange').replace(/^function \w+/, 'function'));
onPOJobChange('wo-A');
ok('picking a work order links that work order', el('po-wo-id-hidden').value === 'wo-A');
onPOJobChange('job-1');
ok('picking a job still links the job\'s work order', el('po-wo-id-hidden').value === 'wo-B');
onPOJobChange('');
ok('clearing the link clears the work order', el('po-wo-id-hidden').value === '');
ok('company/letterhead defaults re-run on every link change', gateRuns === 3);
ok('PO made from a work order re-runs the defaults after the WO link is set', /woHid\.value=woId;\n\s*if \(typeof _applyPOBrandGate==='function'\) _applyPOBrandGate\(\);/.test(wo));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
