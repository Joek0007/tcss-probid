// r522 — Joe 12/17: the company a job is issued under follows it from quote/customer → work order → invoice and never
// changes ("womb to tomb"). Runs the REAL helpers from js/workorders.js, js/quotes.js, js/crm.js.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const W = R('js/workorders.js'), Q = R('js/quotes.js'), C = R('js/crm.js'), D = R('js/dispatch.js'), H = R('index.html');
// The .sql ships outside the app zip (CI deletes it), so the database checks run only where the file is present.
const SQLP = path.join(__dirname, '..', 'migrations/r522-company-follows-quote-customer-wo-invoice.sql');
const SQL = fs.existsSync(SQLP) ? fs.readFileSync(SQLP, 'utf8') : null;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) throw new Error('missing ' + name); let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r522 company follows quote/customer → work order → invoice ──');

// --- elements stub
function mkDoc(){ const els = {}; return { els, getElementById(id){ if (id === 'inv-co-chip') return null; return els[id] || (els[id] = { id, value:'', style:{}, textContent:'', innerHTML:'' }); } }; }
const doc = mkDoc();
const ctx = { DB:{}, document:doc, window:{}, Math, String, Number, Array, Object, parseFloat, isFinite };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext([grab(W,'_woCompanyFor'), grab(Q,'_resolveInvoiceBrand'), grab(Q,'_brandLockFor')].join('\n'), ctx);
ctx.DB = {
  settings:{ dccBrand:{ cname:'Davis Coastal Cabling LLC.' } },
  customers:[ { id:'c-t', ownerCo:'TCSS' }, { id:'c-d', ownerCo:'DCC' } ],
  quotes:[ { id:'q-d', brand:'DCC', num:'Q-1' }, { id:'q-old', num:'Q-2' } ],
  workOrders:[ { id:'w-d', brand:'DCC', customerId:'c-t' }, { id:'w-t', brand:'TCSS' } ],
  invoices:[ { id:'i-old', woId:'w-d' }, { id:'i-d', brand:'DCC', woId:'w-t' } ],
};
const run = s => vm.runInContext(s, ctx);
ok(run("_woCompanyFor({customerId:'c-d'})") === 'DCC' && run("_woCompanyFor({customerId:'c-t'})") === 'TCSS', 'no quote: the work order takes the customer\'s company');
ok(run("_woCompanyFor({customerId:'c-t', quoteId:'q-d'})") === 'DCC', 'from a quote: the quote\'s company wins over the customer\'s');
ok(run("_woCompanyFor({customerId:'c-d', quoteId:'q-old'})") === 'TCSS', 'a quote with no company was a TCSS quote');
ok(run("_woCompanyFor({customerId:'c-t', quoteId:'q-d', parentWoId:'w-t'})") === 'TCSS', 'a change order takes its parent\'s company');
ok(run("_woCompanyFor({})") === null, 'nothing picked yet → not decided');
ok(run("_resolveInvoiceBrand({invId:'i-old', woId:'w-d'})") === 'TCSS', 'a saved invoice with no company stays TCSS even if its work order is DCC (INV-13006 / WO-1018)');
ok(run("_resolveInvoiceBrand({invId:'i-d', woId:'w-t'})") === 'DCC', 'a saved invoice keeps the company it was made under');
ok(run("_resolveInvoiceBrand({woId:'w-d', quoteId:'q-old', customerId:'c-t'})") === 'DCC', 'a new invoice from a work order takes the work order\'s company');
ok(run("_resolveInvoiceBrand({customerId:'c-d'})") === 'DCC', 'a new invoice with no work order or quote starts from the customer\'s company');
run("_brandLockFor('wo','DCC','Follows the customer.')");
ok(doc.els['wo-brand'].style.display === 'none' && doc.els['wo-brand'].value === 'DCC' && doc.els['wo-co-chip'].textContent === 'Issued under Davis Coastal Cabling LLC.' && doc.els['wo-co-chip'].title === 'Follows the customer.' && doc.els['wo-brand-row'].style.display === 'none',
  'r523: work order shows the company as a chip up by its number (reason on hover), no picker; the hidden value holds it for the save');
run("_brandLockFor('wo',null,'x')");
ok(doc.els['wo-co-chip'].textContent === 'Issued under: set by the customer', 'before a customer is picked it says the customer decides');
run("_brandLockFor('inv','TCSS','Fixed.')");
ok(doc.els['inv-brand-locked'].textContent === 'Issued under: TCSS' && doc.els['inv-brand-note'].textContent === 'Fixed.', 'invoice keeps its labelled block (no chip there)');
// --- wiring (no picker, no person choice)
const save = grab(W, 'saveWorkOrder', 'async function ').length ? grab(W, 'saveWorkOrder', 'async function ') : '';
ok(!/hasPermission\('quote\.switch_brand'\)/.test(save) && /_woCompanyFor\(\{ parentWoId:data\.parentWoId, quoteId:data\.quoteId, customerId:data\.customerId \}\)/.test(save) && /if \(_ex && !\(_custChanged && !data\.quoteId && !data\.parentWoId\)\) \{ data\.brand = _ex; return; \}/.test(save),
  'work order save: nobody picks it; kept once set; only a customer change (no quote, not a change order) re-sets it');
ok(!/_brandPickerGateFor\('wo'/.test(W) && (W.match(/_woShowCompany\(/g) || []).length >= 5, 'work order screen: picker gone everywhere — new, existing, customer pick, from customer/lead');
ok(/_woShowCompany\(_b, _w \? 'Follows the customer \(changed with the customer\)\.' : 'Follows the customer\. Fixed once saved\.', true\)/.test(grab(W,'selectWOCustomer')) && /if \(_w && \(_w\.quoteId \|\| _w\.parentWoId\)\) return;/.test(grab(W,'selectWOCustomer')),
  'picking a customer sets the company (and labor rate) unless the work order came from a quote or is a change order');
ok(/_brandLockFor\('inv', _resolveInvoiceBrand\(\{ invId:inv\.id/.test(Q) && /if \(wo && typeof _brandLockFor==='function'\) _brandLockFor\('inv', _b, 'Follows work order '/.test(Q),
  'invoice screen: fixed for a saved invoice and for one from a work order or quote');
// conversion
ok(/id="invp-co"/.test(H) && /if \(_co\) invs = invs\.filter\(function\(i\)\{ return \(\(i\.brand==='DCC'\) \? 'DCC' : 'TCSS'\) === _co; \}\);/.test(Q) && /_coSel\.value = \(_home === 'TCSS' \|\| _home === 'DCC'\) \? _home : '';/.test(Q),
  'r523: invoices company filter — by the company that issued the bill, starting on your own company');
ok(/laborRate: +\(woCo !== _ctjQuoteCo\(q\) && typeof companyLaborRate==='function'\) \? companyLaborRate\(woCo, q\.laborClass\)/.test(grab(C,'confirmConvertJob','async function ')),
  'r523: switched company at conversion → that company\'s standard labor rate');
ok(/goPage\('workorders'\);[\s\S]*?openWorkOrder\(wo\.id\)/.test(grab(C,'confirmConvertJob','async function ')), 'r523: after converting, the new work order opens');
ok(/try \{ if \(typeof renderQuotes === 'function'\) renderQuotes\(\); \} catch\(_\)\{\}/.test(grab(C,'confirmConvertJob','async function ')) && /renderWorkOrders\(\)/.test(grab(C,'confirmConvertJob','async function ')),
  'r523: after converting, the Quotes and Work Orders lists redraw (Joe: it didn\'t refresh)');
const conv = grab(C, 'confirmConvertJob', 'async function ');
ok(/brand: +woCo,/.test(conv) && /const woCo = _ctjCompanyPicked\(q\);/.test(conv) && /if \(woCo !== _ctjQuoteCo\(q\)\) \{[\s\S]*?showConfirm\('This was a ' \+ _ctjCoName\(_ctjQuoteCo\(q\)\) \+ ' quote\. You are making it a '[\s\S]*?if \(!okCo\) return;/.test(conv),
  'quote → work order: the quote\'s company; a different one only after the "This was a DCC quote…" confirm');
ok(/var can = typeof hasPermission==='function' && hasPermission\('wo\.company_on_convert'\);/.test(grab(C,'_ctjCompanyPicked')) && /return \(can && \(v==='DCC'\|\|v==='TCSS'\)\) \? v : _ctjQuoteCo\(q\);/.test(grab(C,'_ctjCompanyPicked')),
  'only wo.company_on_convert can choose the other company at conversion');
ok(/id="ctj-co-row"/.test(H) && /id="ctj-co"/.test(H), 'convert dialog has the company row');
// customer move
ok(/if \(typeof hasPermission === 'function' && hasPermission\('cust\.move_company'\)\) \{\s*if \(typeof coMountPicker === 'function'\) coMountPicker\('m-cco-wrap'/.test(Q), 'customer form: only cust.move_company sees the Company choice on an existing customer');
// matrix
const m = D.match(/var PERM_DEFS = (\[[\s\S]*?\n\]);/); const defs = new Function('return ' + m[1])();
const mv = defs.find(p => p.key === 'cust.move_company'), cv = defs.find(p => p.key === 'wo.company_on_convert');
ok(mv && mv.defaults.owner === 1 && Object.keys(mv.defaults).filter(k => mv.defaults[k]).length === 1, 'matrix: cust.move_company — owner only by default');
ok(cv && cv.defaults.owner === 1 && cv.defaults.manager === 1 && Object.keys(cv.defaults).filter(k => cv.defaults[k]).length === 2, 'matrix: wo.company_on_convert — owner + manager by default');
// database
if (SQL) {
ok(/app_perm_or_default\('wo\.company_on_convert', array\['owner','manager'\]\)/.test(SQL) && /app_perm_or_default\('cust\.move_company', array\['owner'\]\)/.test(SQL), 'database uses the same keys and defaults as the matrix');
ok(/NEW\.brand := OLD\.brand;/.test(SQL) && /jsonb_set\(coalesce\(NEW\.data,'\{\}'::jsonb\), '\{brand\}', OLD\.data->'brand'\)/.test(SQL) && /^-- RUN ON: PROD only — staging already applied by Claude/.test(SQL),
  'database keeps a work order\'s and an invoice\'s company once made (staging applied; prod to run)');
} else console.log('  · database file not in this copy — its checks run where the .sql is');

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
