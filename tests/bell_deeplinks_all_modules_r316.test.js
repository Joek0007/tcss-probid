// r316 — every bell / email deep link lands on the ITEM, not a list. Runs the REAL _notifModuleMap,
// wtOpenNotifTarget, _openPOTarget, _openToolTarget, _openContactTarget (worktracking.js) and
// _handleOpenDeepLink (core.js) against shims.
const fs = require('fs');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
const tools = fs.readFileSync(__dirname + '/../js/tools.js', 'utf8');
const exp = fs.readFileSync(__dirname + '/../js/expenses.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r316 bell + email deep links → the item ──');
var calls=[], page=null;
var window = {}; var location = { hash:'' };
var document = { getElementById: function(){ return null; } };
var setTimeout = function(fn){ fn(); };
var goPage = function(p){ page=p; };
var _canAccessPage = function(){ return true; };
var DB = { toolCheckouts:[{ id:'co-1', toolId:'t-9', pendingTransfer:{to:'X'} }, { id:'co-2', toolId:'t-9' }],
           tools:[{ id:'t-9' }], quotes:[{ id:'q-4' }], contacts:[{ id:'c-1', customerId:'cust-7' }] };
['openPO','openWorkOrder','openRFQ','viewQuote','reprintInvoice','openRCDetail','openContractModal','openCustomerProfile',
 'openPackingSlipInbox','openAcceptTransfer','editTool','editContact','_expFocus'].forEach(function(n){
  window[n] = function(a){ calls.push(n+'('+(a===undefined?'':a)+')'); }; global[n]=window[n]; });
eval(['_openPOTarget','_openToolTarget','_openContactTarget','_openQuoteTarget','_notifModuleMap','wtOpenNotifTarget'].map(function(n){ return slice(wt,n); }).join(';'));
eval(slice(core,'_handleOpenDeepLink'));
function tap(mod,id){ calls=[]; page=null; wtOpenNotifTarget(mod,id); return { page:page, calls:calls.slice() }; }
var map=_notifModuleMap();
// every module the engine dispatches (wo po rfq inv quote ct contract tool) + client modules (expense customer contact)
['wo','po','rfq','inv','quote','ct','contract','tool','expense','customer','contact','job'].forEach(function(m){
  ok('module "'+m+'" has a record opener (not page-only)', map[m] && typeof map[m].opener==='function');
});
ok('wo bell → Work Orders + openWorkOrder(id)', JSON.stringify(tap('wo','wo-1'))==='{"page":"workorders","calls":["openWorkOrder(wo-1)"]}');
ok('po bell with a PO id → openPO(id)', tap('po','po-5').calls.join()==='openPO(po-5)');
ok('po bell slip:<id> → Packing Slip Inbox', tap('po','slip:poatt-1').calls.join()==='openPackingSlipInbox()');
ok('legacy po bell with EMPTY id → Packing Slip Inbox (not a dead list)', tap('po','').calls.join()==='openPackingSlipInbox()');
ok('tool accept:<checkout> (pending) → Accept Transfer screen', tap('tool','accept:co-1').calls.join()==='openAcceptTransfer(co-1)');
ok('tool accept:<checkout> already accepted → the tool', tap('tool','accept:co-2').calls.join()==='editTool(t-9)');
ok('tool overdue (checkout id) → the tool', tap('tool','co-2').calls.join()==='editTool(t-9)');
ok('tool id → the tool', tap('tool','t-9').calls.join()==='editTool(t-9)');
ok('contact → its customer profile', tap('contact','c-1').calls.join()==='openCustomerProfile(cust-7)');
ok('expense → focus that expense row', tap('expense','e-3').calls.join()==='_expFocus(e-3)');
ok('unknown module is a no-op (never throws)', (function(){ try{ return tap('nope','x').page===null; }catch(e){ return false; } })());
// email deep link
location.hash='#/open/wo/wo-1796071516925'; calls=[]; var h=_handleOpenDeepLink();
ok('#/open/wo/<id> → opens that work order', h===true && calls.join()==='openWorkOrder(wo-1796071516925)');
location.hash='#/open/po/slip%3Apoatt-1'; calls=[]; _handleOpenDeepLink();
ok('#/open/po/slip%3A<id> (url-encoded) → Packing Slip Inbox', calls.join()==='openPackingSlipInbox()');
location.hash='#/workorders'; ok('a normal page hash is not treated as a deep link', _handleOpenDeepLink()===false);
// wiring
ok('boot route honors #/open/… after sign-in', /\/\^#\\\/\?open\\\/\/i\.test\(String\(location\.hash\|\|''\)\)\)/.test(core));
ok('tool hand-off bells carry a target (accept:<checkout> / tool id)', /'accept:'\+co\.id\);/.test(tools) && (tools.match(/\.id\)\|\|null\);/g)||[]).length>=1);   // r532: dispute + office-force bells now come from the database (one engine)
ok('expense rows carry data-exp-id for focusing', /data-exp-id="'\+_attr\(e\.id\)\+'"/.test(exp));
console.log((fail===0?'✅':'❌')+' r316 deep links: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
