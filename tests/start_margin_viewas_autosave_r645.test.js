// r645 — a new quote opened before the margin floors downloaded started at the 35 fallback; View As claimed "auto-saved".
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const W=fs.readFileSync('js/worktracking.js','utf8'), Q=fs.readFileSync('js/quotes.js','utf8'), A=fs.readFileSync('js/auth.js','utf8');
const src = W.slice(W.indexOf('function qqFloorPct'), W.indexOf('function qqStartMargin')) + W.slice(W.indexOf('function qqStartMargin'), W.indexOf('function qqOnJobTypeChange')) + W.slice(W.indexOf('function qqRefreshStartMargin'), W.indexOf('// r644 (Joe 12/22): without'));
function run(o){
  const mk={value:String(o.mk)}; let calc=0;
  const c={ window:{_qqMkTyped:!!o.typed}, document:{getElementById:(id)=>id==='qq-mk'?mk:(id==='qq-jt'?{value:'New Construction'}:null)},
            getMarginFloor:()=>o.floor, currentPricingMode:()=>'margin', DB:{settings:{targetMargin:30}}, isNoMarginOn:()=>!!o.noMargin,
            _qqCurrentId:()=>o.id||'', lineItems:o.lines||[], calcTotals:()=>calc++, qqFloorCheck:()=>{} };
  vm.createContext(c); vm.runInContext(src, c); const r=c.qqRefreshStartMargin(); return {r, v:mk.value, calc};
}
let x=run({mk:35, floor:30}); ok('fresh new quote at 35 → 30 when the floors arrive', x.r===true && String(x.v)==='30' && x.calc===1);
x=run({mk:35, floor:30, typed:true}); ok('typed margin left alone', x.r===false && x.v==='35');
x=run({mk:35, floor:30, id:'q1'}); ok('saved quote left alone', x.r===false);
x=run({mk:35, floor:30, lines:[{}]}); ok('quote with lines left alone', x.r===false);
x=run({mk:0, floor:30, noMargin:true}); ok('No Margin on → left alone', x.r===false);
x=run({mk:30, floor:30}); ok('already right → nothing to do', x.r===false);
ok('called when the floors download', /if \(typeof qqRefreshStartMargin === 'function'\) qqRefreshStartMargin\(\);/.test(A));
ok('View As never auto-saves or says so', /if \(window\.__PB_VIEW_AS\) return;   \/\/ r645/.test(Q) && Q.indexOf("if (window.__PB_VIEW_AS) return;   // r645") < Q.indexOf("showToast('✅ Quote auto-saved"));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
