// r319 — switching an INVOICE or WORK ORDER between TCSS and DCC re-prices STANDARD labor like a quote does;
// custom rates are never touched. Runs the REAL helpers (core.js) + onInvBrandChange (quotes.js) +
// onWOBrandChange (workorders.js) against shims.
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
const qs = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
console.log('── r319 TCSS↔DCC switch re-prices standard labor on invoices + work orders ──');
var window={};
var DB={ settings:{ laborRate:100, laborRates:{ TCSS:{Standard:95,'Access control':125}, DCC:{Standard:105,'Access control':125} }, laborClasses:['Standard','Access control'] } };
var els={}; function el(id,v){ return els[id]={id:id,value:v||''}; }
var document={ getElementById:function(id){ return els[id]||null; } };
var toasts=[]; function showToast(m){ toasts.push(m); }
var rendered=0, totals=0; function renderInvItemsEditor(){ rendered++; } function refreshInvTotals(){ totals++; }
var DEFAULT_LABOR_RATES={ TCSS:{Standard:95}, DCC:{Standard:105} };
eval(['_numOrNull','ensureLaborModel','companyLaborRate','_stdLaborRates','_isStdLaborRate','_fmtRate','_repriceRateText'].map(function(n){ return slice(core,n); }).join(';\n'));
function _resolveInvoiceBrand(){ return 'TCSS'; }
var _invItems=[];
eval([slice(qs,'_currentInvBrand'), slice(qs,'onInvBrandChange'), slice(wo,'_woBrand'), slice(wo,'onWOBrandChange')].join(';\n'));

ok('95 / 105 / company 100 are standard rates', _isStdLaborRate(95) && _isStdLaborRate('105') && _isStdLaborRate(100));
ok('150 (overtime) and 87.5 (negotiated) are custom', !_isStdLaborRate(150) && !_isStdLaborRate(87.5));
ok('"@ $95/hr" text follows a standard rate', _repriceRateText('Labor (1.00 hrs @ $95/hr)',105)==='Labor (1.00 hrs @ $105/hr)');
ok('"@ $150/hr" custom text is left alone', _repriceRateText('OT (2 hrs @ $150/hr)',105)==='OT (2 hrs @ $150/hr)');

// INVOICE: TCSS → DCC
el('inv-brand','DCC'); el('inv-notes','Labor: 1.00 hrs @ $95/hr\nExpenses: $140.00');
_invItems=[ {desc:'Labor (1.00 hrs @ $95/hr)',cat:'Labor',qty:1,unitPrice:95,mc:95},
            {desc:'Overtime (2 hrs @ $150/hr)',cat:'Labor',qty:2,unitPrice:150,mc:150},
            {desc:'Equipment Purchase',cat:'Expense',qty:1,unitPrice:140,mc:140},
            {desc:'Note',cat:'Labor',isComment:true} ];
onInvBrandChange();
ok('invoice: standard labor line → DCC $105', _invItems[0].unitPrice===105 && _invItems[0].mc===105);
ok('invoice: its description follows', _invItems[0].desc==='Labor (1.00 hrs @ $105/hr)');
ok('invoice: custom overtime line untouched', _invItems[1].unitPrice===150 && _invItems[1].desc==='Overtime (2 hrs @ $150/hr)');
ok('invoice: non-labor line untouched', _invItems[2].unitPrice===140);
ok('invoice: notes follow the new rate', els['inv-notes'].value==='Labor: 1.00 hrs @ $105/hr\nExpenses: $140.00');
ok('invoice: lines re-rendered + totals refreshed', rendered===1 && totals===1);
ok('invoice: toast says what changed', /re-priced to \$105\/hr \(DCC standard\) on 1 line/.test(toasts[toasts.length-1]||''));
// and back DCC → TCSS
els['inv-brand'].value='TCSS'; onInvBrandChange();
ok('invoice: switching back → TCSS $95', _invItems[0].unitPrice===95 && _invItems[0].desc==='Labor (1.00 hrs @ $95/hr)');

// WORK ORDER
el('wo-brand','DCC'); el('wo-labor-rate','95'); toasts=[];
onWOBrandChange();
ok('WO: standard 95 → DCC 105', String(els['wo-labor-rate'].value)==='105');
els['wo-brand'].value='TCSS'; onWOBrandChange();
ok('WO: back → TCSS 95', String(els['wo-labor-rate'].value)==='95');
els['wo-labor-rate'].value='87.5'; els['wo-brand'].value='DCC'; onWOBrandChange();
ok('WO: custom 87.50 kept', els['wo-labor-rate'].value==='87.5');
els['wo-labor-rate'].value=''; onWOBrandChange();
ok('WO: blank rate filled with brand standard', String(els['wo-labor-rate'].value)==='105');

ok('index.html: invoice picker wired to onInvBrandChange', /id="inv-brand" onchange="if\(typeof onInvBrandChange==='function'\)onInvBrandChange\(\)"/.test(html));
ok('index.html: WO picker wired to onWOBrandChange', /id="wo-brand" onchange="if\(typeof onWOBrandChange==='function'\)onWOBrandChange\(\)"/.test(html));
console.log((fail===0?'✅':'❌')+' r319 brand reprice: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
