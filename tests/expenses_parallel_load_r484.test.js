// r484: Expenses page loads its pages at the same time and gets every row exactly once.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r484 expenses parallel load ──');
const src=fs.readFileSync(path.join(__dirname,'../js/expenses.js'),'utf8');
const N=2500; const rows=[...Array(N)].map((_,i)=>({id:'e'+i, expense_date:'2026-12-'+String(1+(i%28)).padStart(2,'0'), amount:1}));
rows.sort((a,b)=> a.expense_date<b.expense_date?1:a.expense_date>b.expense_date?-1:(a.id<b.id?-1:1));
let inFlight=0, maxFlight=0, orders=[];
function q(){ const o={ _range:null, _head:false, _ord:[],
  select(c,opts){ if(opts&&opts.head) o._head=true; return o; },
  order(col){ o._ord.push(col); return o; },
  range(a,b){ o._range=[a,b]; return o; },
  then(res,rej){ inFlight++; maxFlight=Math.max(maxFlight,inFlight); orders.push(o._ord.join(',')); return new Promise(r=>setTimeout(r,5)).then(()=>{ inFlight--; if(o._head) return {count:N,error:null}; return {data:rows.slice(o._range[0],o._range[1]+1),error:null}; }).then(res,rej); } };
  return o; }
global.window = { _sb:{ from:()=>q() } }; global.DB={ deletedIds:{}, workOrders:[], team:[], settings:{} }; global.document={ getElementById:()=>null, addEventListener(){}, querySelector:()=>null };
eval(src);
(async()=>{
  await window.loadAllExpenses();
  ok('every row loaded exactly once ('+N+')', window._expRowCount()===N);
  ok('pages fetched at the same time (more than 1 in flight)', maxFlight > 1);
  ok('every page ordered by date then id (no rows shifting between pages)', orders.filter(x=>x).every(x=>x==='expense_date,id'));
  console.log((fail?'❌':'✅')+' expenses parallel load: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
