// r314 — (1) billable labor rounding (one helper, both invoice paths), (2) WO invoices snap to the cent and
// carry the customer's bill-to address, (3) emailed PDF Bill To never prints the typed send-to address,
// (4) a status pick on an existing WO (already saved instantly) is not an "unsaved change".
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
const wo   = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
const qs   = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r314 labor rounding + bill-to + WO dirty ──');
var window={}, DB={settings:{}};
eval(slice(core,'_laborRoundingCfg')+';'+slice(core,'_billableLaborHours')+';'+slice(core,'_custBillTo'));
var B=function(m,cfg){ return _billableLaborHours(m/60,cfg); };
var joe={on:true,min:60,inc:30,dir:'up'};   // TCSS: 1-hour minimum, then half-hour steps
ok('off → exact time (43 min = 0.72)', B(43,{on:false})===0.72);
ok('TCSS rule: 43 min → 1.00 (1-hour minimum)', B(43,joe)===1);
ok('TCSS rule: 60 min → 1.00 (exactly on a step stays)', B(60,joe)===1);
ok('TCSS rule: 61 min → 1.50', B(61,joe)===1.5);
ok('TCSS rule: 90 min → 1.50', B(90,joe)===1.5);
ok('TCSS rule: 91 min → 2.00', B(91,joe)===2);
ok('float noise does not bump a step (30.0000001 min, up/30, no min → 0.50)', B(30.0000001,{on:true,min:0,inc:30,dir:'up'})===0.5);
ok('up/15, no min: 43 min → 0.75', B(43,{on:true,min:0,inc:15,dir:'up'})===0.75);
ok('nearest/30, no min: 40 min → 0.50 · 46 min → 1.00', B(40,{on:true,min:0,inc:30,dir:'nearest'})===0.5 && B(46,{on:true,min:0,inc:30,dir:'nearest'})===1);
ok('nearest never rounds real work to zero (5 min, nearest/30 → 0.50)', B(5,{on:true,min:0,inc:30,dir:'nearest'})===0.5);
ok('zero time bills zero', B(0,joe)===0);
DB.settings={}; ok('default config is OFF', _laborRoundingCfg().on===false);
var bt=_custBillTo({name:'Ridge Funeral Home', address:'908 Albemarle Rd., Asheboro, NC, 27203', city:'Asheboro', state:'NC', zip:'27203'});
ok('bill-to street strips the duplicated city/state/zip', bt.addr==='908 Albemarle Rd.' && bt.city==='Asheboro' && bt.zip==='27203');
ok('bill-to email blank when the customer has none', bt.email==='');
// wiring
ok('WO invoice bills rounded hours via the helper', /var totalHrs=\(typeof _billableLaborHours==='function'\) \? _billableLaborHours\(actualHrs\)/.test(wo));
ok('WO invoice tax + total snap to the cent', /var taxAmt=_r2w\(subtotal\*\(taxRate\/100\)\);/.test(wo) && /var total=_r2w\(subtotal\+taxAmt\);/.test(wo));
ok('WO invoice carries customer bill-to address + customerId', /billAddr:_bt\.addr\|\|''/.test(wo) && /customerId:wo\.customerId\|\|null/.test(wo));
ok('WO invoice notes show billed hours only (no clocked/manual breakdown)', wo.indexOf("' manual + '")<0);
ok('invoice-editor WO fill uses the same helper when rounding is on', /_billableLaborHours\(_actual, _lrc\)/.test(qs));
ok('emailed PDF Bill To uses the invoice billing email, not the prompt address', /var _billEmailShown = \(document\.getElementById\('inv-bill-email'\)\|\|\{\}\)\.value\|\|'';/.test(qs) && qs.indexOf("'+esc(toEmail)+'</div>")<0);   // r318: built in _invEmailBuild from the billing field; the review's To box never prints
ok('emailed PDF Bill To prints the address', /billAddr: *gv\('inv-bill-addr'\)/.test(qs) && /inv\.billAddr \? '<br>'\+e\(inv\.billAddr\)/.test(qs));   // r517: buildInvoiceData -> invDocHTML
ok('WO dirty guard ignores an instant-saved status pick on an existing WO', /t\.id === 'wo-status' && typeof _woCurrentId !== 'undefined' && _woCurrentId\) return;/.test(wo));
console.log((fail===0?'✅':'❌')+' r314: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
