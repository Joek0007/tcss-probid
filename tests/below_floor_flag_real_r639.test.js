// r639 — getQData's belowMarginFloor must read the field calcTotals really returns (totalSell). r637/r638 read totals.total,
// which calcTotals never returns, so the flag was always false. This test RUNS the real expression on a real-shaped totals.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const RP=fs.readFileSync('js/reports.js','utf8'), Q=fs.readFileSync('js/quotes.js','utf8');
const m = RP.match(/belowMarginFloor: (.+?),\s+\/\/ r638/);
ok('found the belowMarginFloor expression', !!m);
// calcTotals' real return keys
const ret = Q.match(/return \{ totalMaterialCost, totalLaborHours, laborSell[^}]*\}/);
ok('calcTotals returns totalSell (not total)', ret && /\btotalSell\b/.test(ret[0]) && !/\btotal\b(?!Sell|Material|Labor|Cost)/.test(ret[0].replace(/total(Sell|MaterialCost|LaborHours|Cost)/g,'')));
const lcSrc = Q.slice(Q.indexOf('function qqLaborCheck'), Q.indexOf("if (typeof window !== 'undefined') window.qqLaborCheck"));
function run(totals, lines, floor){
  const ctx = { lineItems: lines, totals, _qqBrand: ()=>'TCSS', getMarginFloor: ()=>floor, document:{ getElementById:()=>({value:'Upgrade'}) },
    companyLaborRate:(b,c)=>({Standard:95,'Access control':125})[c] };
  vm.createContext(ctx); vm.runInContext(lcSrc, ctx);
  return vm.runInContext('(' + m[1] + ')', ctx);
}
const T = (o)=>Object.assign({ totalMaterialCost:0, laborSell:0, discountAmt:0, sellBeforeTax:0, totalSell:0, achievedMarginPct:0 }, o);
ok('labor-only at $90 (4 h) → true', run(T({laborSell:360, sellBeforeTax:360, totalSell:385.2}), [{qty:1,lh:4}], 30) === true);
ok('labor-only at $95 → false', run(T({laborSell:380, sellBeforeTax:380, totalSell:406.6}), [{qty:1,lh:4}], 30) === false);
ok('materials at 25% vs a 30% floor → true', run(T({totalMaterialCost:750, achievedMarginPct:25, sellBeforeTax:1000, totalSell:1070}), [{qty:1,lh:0}], 30) === true);
ok('materials at 35% → false', run(T({totalMaterialCost:650, achievedMarginPct:35, sellBeforeTax:1000, totalSell:1070}), [{qty:1,lh:0}], 30) === false);
ok('$0 quote → false', run(T({}), [], 30) === false);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
