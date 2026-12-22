// r638 — a quote with no materials skips the margin floor; its labor is checked against the company × class standard rates.
const fs=require('fs'), vm=require('vm'); const R=p=>fs.readFileSync(p,'utf8'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const Q=R('js/quotes.js'), RP=R('js/reports.js'), W=R('js/worktracking.js'), SQL=fs.existsSync('migrations/r638-labor-only-quotes-standard-rate.sql') ? R('migrations/r638-labor-only-quotes-standard-rate.sql') : null;   // rule 106: CI has no .sql files
const src = Q.slice(Q.indexOf('function qqLaborCheck'), Q.indexOf("if (typeof window !== 'undefined') window.qqLaborCheck"));
const rates={DCC:{Standard:105,'Access control':125},TCSS:{Standard:95,'Access control':125}};
const ctx={ companyLaborRate:(b,c)=>(rates[b]||{})[c]!=null?(rates[b]||{})[c]:(rates[b]||{}).Standard };
vm.createContext(ctx); vm.runInContext(src, ctx); const L=ctx.qqLaborCheck;
const lines=[{qty:10,lh:1,laborClass:'Standard'},{qty:4,lh:1,laborClass:'Access control'}];
ok('DCC at standard (1550) → not below', !L(lines,'DCC',1550,0,1550,0).below && L(lines,'DCC',1550,0,1550,0).std===1550);
ok('DCC 1500 → below', L(lines,'DCC',1500,0,1500,0).below);
ok('Access control hours at 105 → below', L(lines,'DCC',1470,0,1470,0).below);
ok('overtime → not below', !L(lines,'DCC',2325,0,2325,0).below);
ok('discount on a labor-only quote → below', L(lines,'DCC',1550,100,1550,0).below);
ok('flat labor only (no hours) → not below', !L([{qty:1,lh:0}],'DCC',200,0,200,0).below);
ok('TCSS 2 h at $90 → below; at $95 → not', L([{qty:2,lh:1}],'TCSS',180,0,180,0).below && !L([{qty:2,lh:1}],'TCSS',190,0,190,0).below);
ok('with materials → noMaterials false; labor at 1000 < 1550 is below (r640: every quote)', L(lines,'DCC',1000,0,2000,650).noMaterials===false && L(lines,'DCC',1000,0,2000,650).below);
ok('calcTotals: no materials → labor badge, not the margin floor', /if \(_lc\.noMaterials\) \{[\s\S]{0,200}belowFloor = _lc\.below/.test(Q) && /Labor below standard rates/.test(Q));
ok('getQData belowMarginFloor uses the labor check when no materials', /lc && lc\.noMaterials\) \? lc\.below/.test(RP));
ok('editor message + Use standard rate button', /qqUseStdLaborRate\(\)/.test(W) && /Labor is below the standard rates/.test(W) && /if \(lc && lc\.noMaterials\) below = false;/.test(W));
if (SQL) ok('database: same rule (lineClass by sort_order, laborRates[brand][class], discount share)', /v_classes->>li\.sort_order/.test(SQL) && /v_rates->v_co->>v_cls/.test(SQL) && /discount_amount,0\) \* \(coalesce\(q\.labor_sell,0\) \/ q\.sell_before_tax\)/.test(SQL));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
