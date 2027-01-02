// r644 — quote: "Create new customer" opens the Customers page window; 🔒 Fixed price lines; margin floor lock.
// Runs the REAL pricing code (rule 205), not a regex of it.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const Q=fs.readFileSync('js/quotes.js','utf8'), W=fs.readFileSync('js/worktracking.js','utf8'), C=fs.readFileSync('js/core.js','utf8'),
      A=fs.readFileSync('js/auth.js','utf8'), RP=fs.readFileSync('js/reports.js','utf8'), H=fs.readFileSync('index.html','utf8');

// ── helpers (real code) ──
const helpSrc = Q.slice(Q.indexOf('function qLineIsFixed'), Q.indexOf("if (typeof window !== 'undefined') { window.qLineMatUnitSell"));
const lcSrc = Q.slice(Q.indexOf('function qqLaborCheck'), Q.indexOf("if (typeof window !== 'undefined') window.qqLaborCheck"));
const ctx = { companyLaborRate:()=>95 }; vm.createContext(ctx); vm.runInContext(helpSrc + '\n' + lcSrc, ctx);
const near=(a,b)=>Math.abs(a-b)<0.005;
ok('normal line at 30% margin: 700 → 1000', near(ctx.qLineMatUnitSell({mc:700},0.30,false), 1000));
ok('normal line markup 25%: 100 → 125', near(ctx.qLineMatUnitSell({mc:100},0.25,true), 125));
ok('fixed line sells as typed (no margin added)', ctx.qLineMatUnitSell({mc:700, fixedSell:900},0.30,false) === 900);
ok('fixed line ignores markup too', ctx.qLineMatUnitSell({mc:700, fixedSell:900},0.25,true) === 900);
ok('fixed "0" is a real fixed price (free line)', ctx.qLineIsFixed({fixedSell:0}) && ctx.qLineMatUnitSell({mc:5, fixedSell:0},0.3,false) === 0);
ok('blank fixedSell = not fixed', !ctx.qLineIsFixed({fixedSell:''}) && !ctx.qLineIsFixed({}));
ok('comment line never fixed', !ctx.qLineIsFixed({isComment:true, fixedSell:5}));
ok('fixed with no cost → flagged', ctx.qLinesFixedNoCost([{qty:1, fixedSell:1000, mc:0}]) === true);
ok('fixed with a cost → not flagged', ctx.qLinesFixedNoCost([{qty:1, fixedSell:1000, mc:700}]) === false);
ok('a fixed line counts as materials (labor-only rule not used)', ctx.qqLaborCheck([{qty:1, fixedSell:1000, mc:0}], 'TCSS', 0, 0, 1000, 0).noMaterials === false);
ok('no fixed, no cost → still labor-only (unchanged)', ctx.qqLaborCheck([{qty:1, lh:2, mc:0}], 'TCSS', 190, 0, 190, 0).noMaterials === true);

// ── calcTotals material sell with fixed lines (real calcTotals arithmetic slice) ──
ok('calcTotals: margin applies to non-fixed cost only, fixed added at typed sell',
   /const _mcPriced = totalMaterialCost - fixedMatCost;/.test(Q) && /materialSell \+= fixedMatSell;/.test(Q));
(function(){   // replay calcTotals' material math on Chris's case: one normal 700 line + one fixed 1000 (cost 700), 30% margin
  const items=[{qty:1,mc:700},{qty:1,mc:700,fixedSell:1000}]; let tmc=0,fmc=0,fms=0;
  items.forEach(i=>{ tmc+=i.mc*i.qty; if(ctx.qLineIsFixed(i)){ fmc+=i.mc*i.qty; fms+=i.fixedSell*i.qty; } });
  const ms=(tmc-fmc)/(1-0.30)+fms, achieved=(ms-tmc)/ms*100;
  ok('two lines → material sell 2000, margin 30%', near(ms,2000) && near(achieved,30));
  const ms2=(tmc-fmc)/(1-0.30)+900, a2=(ms2-tmc)/ms2*100;
  ok('fixed at 900 → margin 26.3% (under a 30% floor)', near(Math.round(a2*10)/10, 26.3));
})();
ok('calcTotals: fixed line with no cost marks the quote below + badge', /if \(!_mBelow && qLinesFixedNoCost\(lineItems\)\)/.test(Q) && /A fixed-price line has no cost/.test(Q));
ok('saved flag (getQData) counts a fixed line with no cost', /qLinesFixedNoCost\(lineItems\)\)\); \}\)\(\)\),/.test(RP));

// ── proposal + invoice use the same rule ──
ok('proposal itemized uses qLineMatUnitSell', /let unitSell = qLineMatUnitSell\(item, margin, _isMarkupMode\);/.test(Q));
ok('proposal split uses qLineMatUnitSell', /var unitSell = qLineMatUnitSell\(item, margin, _isMarkup\);/.test(Q));
ok('no line-sell formula left outside the helper in quotes.js', !/mc \/ \(1 - margin\)/.test(Q) && !/mc\/\(1-margin\)/.test(Q));
(function(){   // invoice lines (real _invItemsFromQuote)
  const src = Q.slice(Q.indexOf('function _invItemsFromQuote'), Q.indexOf('function reprintInvoice'));
  const c2 = { resolveLaborRate:()=>95, qLineEffRate:()=>95, qLineIsFixed:ctx.qLineIsFixed }; vm.createContext(c2); vm.runInContext(src, c2);
  const q = { laborRate:95, materialSell:2000, items:[{desc:'Cam',qty:1,mc:700},{desc:'Lump',qty:1,mc:700,fixedSell:1000}] };
  const out = c2._invItemsFromQuote(q, {name:'J'}, {total:0});
  ok('invoice: normal line at its own margin (1000)', out[0].unitPrice === 1000);
  ok('invoice: fixed line at its typed price (1000)', out[1].unitPrice === 1000);
  const q2 = { laborRate:95, materialSell:1000, items:[{desc:'Lump',qty:1,mc:0,fixedSell:1000}] };
  ok('invoice: fixed line with no cost still billed (1000)', c2._invItemsFromQuote(q2,{name:'J'},{total:0})[0].unitPrice === 1000);
})();

// ── saved with the quote ──
ok('quote_extras.lineFixed saved per line', /lineFixed: \(q\.items \|\| \[\]\)\.map/.test(A));
(function(){
  const src = A.slice(A.indexOf('function _applyQuoteExtras'), A.indexOf('// PERF windows'));
  const c3={}; vm.createContext(c3); vm.runInContext(src, c3);
  const t = c3._applyQuoteExtras({items:[{mc:1},{mc:2,fixedSell:9}]}, {quote_extras:{lineFixed:[1000,null]}});
  ok('loaded back by position (line 1 fixed 1000, line 2 not)', t.items[0].fixedSell === 1000 && !('fixedSell' in t.items[1]));
  const t2 = c3._applyQuoteExtras({items:[{mc:1}]}, {quote_extras:{}});
  ok('an old quote (no lineFixed) is unchanged', !('fixedSell' in t2.items[0]));
})();

// ── line grid ──
ok('grid: 🔒 Fixed tick on each line', /data-field="fixed"/.test(C) && /🔒 Fixed/.test(C));
ok('grid: ticked → typed unit sell box', /data-field="fixedSell"/.test(C));
ok('grid: fixed with no cost → cost box flagged', /Enter the cost/.test(C));
ok('updateLI handles the tick (starts at today\'s sell) and the typed sell', /field==='fixed'/.test(W) && /field==='fixedSell'/.test(W));
ok('a tick passes checked, not "on"', /el\.type === 'checkbox' \? el\.checked : el\.value/.test(W));

// ── floor lock (real qqEnforceFloor) ──
(function(){
  const src = W.slice(W.indexOf('function qqFloorPct'), W.indexOf('function qqStartMargin')) + W.slice(W.indexOf('function qqEnforceFloor'), W.indexOf('function onMarginManualChange'));
  function run(val, bypass, noMargin, floor){
    const el={value:String(val)}; const toasts=[];
    const c={ document:{getElementById:(id)=>id==='qq-mk'?el:{value:'New Construction'}}, hasPermission:(k)=>k==='quote.bypass'?bypass:true,
              isNoMarginOn:()=>noMargin, getMarginFloor:()=>floor, currentPricingMode:()=>'margin', showToast:(m)=>toasts.push(m), renderLI:()=>{}, window:{} };
    vm.createContext(c); vm.runInContext(src.replace(/window\._qqMkTyped/g,'window._qqMkTyped'), c);
    const r = c.qqEnforceFloor('typed'); return { r, v: el.value, toasts };
  }
  let x = run(20, false, false, 30); ok('no bypass: 20 → set back to 30 with a note', x.r === true && String(x.v) === '30' && /30% floor/.test(x.toasts[0]||''));
  x = run(45, false, false, 30);   ok('no bypass: raising to 45 is fine', x.r === false && x.v === '45');
  x = run(20, true, false, 30);    ok('bypass holder may go below', x.r === false && x.v === '20');
  x = run(0, false, true, 30);     ok('No Margin on → left alone', x.r === false);
})();
ok('floor lock runs on commit (change), not each keystroke', /if \(e\.target\.id === 'qq-mk'\) \{ (window\._qqJtChecked = true; )?qqEnforceFloor\('typed'\); onMarginManualChange\(\);/.test(W) && !/qqEnforceFloor\('typed'\)[^\n]*\n[^\n]*'input'/.test(W));
ok('job type change raises a typed margin under the new floor', /else qqEnforceFloor\('jobtype'\);/.test(W));
ok('editor message speaks when fixed lines bring the margin under the floor', /With the fixed-price lines the quote’s margin is/.test(W));

// ── customer window ──
ok('old quick-add panel gone', !/qq-new-customer-panel/.test(H) && !/id="ncust-address"/.test(H));
ok('Create new customer opens the Customers page window', /function createCustomerFromQuote\(name\) \{[\s\S]{0,400}newCustomer\(\);/.test(W));
ok('…with the quote\'s company preselected', /coFromBrand\(\(typeof _qqBrand === 'function'\) \? _qqBrand\(\) : null\)/.test(W));
ok('name passed by data attribute (apostrophe safe)', /data-name="'\+escHtml\(val\)\+'" onmousedown="createCustomerFromQuoteEl\(this\)"/.test(W));
ok('saving the new customer picks it on the quote', /if \(!id && _cOk && window\._newCustReturnToQuote && typeof selectCustomer === 'function'\)/.test(Q));
ok('opening New Customer elsewhere clears the quote link', /window\._newCustReturnToQuote = false;   \/\/ r644: only createCustomerFromQuote/.test(Q));
ok('clearQQ still has cancelNewCustomerFromQuote', /function cancelNewCustomerFromQuote\(\) \{\}/.test(W) && /cancelNewCustomerFromQuote\(\);/.test(RP));

// ── database rule (file guarded, rule 106) ──
if (fs.existsSync('migrations/r644-fixed-price-line-no-cost.sql')) {
  const S = fs.readFileSync('migrations/r644-fixed-price-line-no-cost.sql','utf8');
  ok('DB: fixed line with no cost → below', /lineFixed'->>l2\.sort_order/.test(S) && /coalesce\(l2\.material_cost,0\) <= 0/.test(S));
  ok('DB file header names the database', /^-- RUN ON: PROD only — staging already applied by Claude/.test(S));
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
