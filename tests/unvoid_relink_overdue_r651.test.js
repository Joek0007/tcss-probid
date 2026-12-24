// r651 — Unvoid relinks the work order (never two live invoices on one WO); the overdue alert chases only money owed.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const Q=fs.readFileSync('js/quotes.js','utf8');
const cut=(s,a,b)=>s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const src = cut(Q,'async function unvoidInvoice','// UI now voids instead of hard-deleting');
async function run(o){
  const inv={id:'i1',num:'INV-1',status:'void',woId:'w1',voidedDate:'2026-12-24'};
  const wo=Object.assign({id:'w1',woNumber:'WO-1',invoiceId:null,status:'Open'}, o.wo||{});
  const invoices=[inv].concat(o.others||[]); let toast='', woPush=0, invPush=[];
  const c={ _invCan:()=>true, DB:{invoices, workOrders:[wo]}, _sb:{}, _currentUser:{}, _writesBlocked:()=>!!o.blocked,
    fetchWorkOrderById:async(id)=>wo, fetchInvoiceById:async(id)=>o.fetched||null,
    _pushInvoiceToCloud:async(x)=>{ invPush.push(x.status); return o.err||null; }, _pushWOToCloud:()=>{woPush++;},
    saveDB:()=>{}, renderInvoicesPage:()=>{}, showToast:(m)=>{toast=m;} };
  vm.createContext(c); vm.runInContext(src,c); await c.unvoidInvoice('i1');
  return { inv, wo, toast, woPush, invPush };
}
(async()=>{
  let r=await run({});
  ok('restored as a draft and pushed', r.inv.status==='draft' && r.invPush[0]==='draft' && r.inv.voidedDate===null);
  ok('work order linked back (Void had unlinked it)', r.wo.invoiceId==='i1' && r.wo.invoiceNum==='INV-1' && r.woPush===1);
  ok('work order status left alone (a draft has not gone out)', r.wo.status==='Open');
  ok('says so', /restored as a draft and linked to work order WO-1/.test(r.toast));
  r=await run({ others:[{id:'i2',num:'INV-2',status:'draft',woId:'w1'}] });
  ok('another live invoice on the WO → nothing restored, names it', r.inv.status==='void' && r.wo.invoiceId===null && /already has invoice INV-2/.test(r.toast) && r.invPush.length===0);
  r=await run({ wo:{invoiceId:'i9',invoiceNum:'INV-9'}, fetched:{id:'i9',num:'INV-9',status:'sent'} });
  ok('WO linked to a live invoice not loaded here → refused', r.inv.status==='void' && /INV-9/.test(r.toast));
  r=await run({ wo:{invoiceId:'i9',invoiceNum:'INV-9'}, fetched:{id:'i9',num:'INV-9',status:'void'} });
  ok('WO still pointing at a VOID invoice → restored (no relink over the pointer)', r.inv.status==='draft' && r.wo.invoiceId==='i9');
  r=await run({ others:[{id:'i3',num:'INV-3',status:'void',woId:'w1'}] });
  ok('other VOID invoices on the WO do not block', r.inv.status==='draft' && r.wo.invoiceId==='i1');
  r=await run({ err:{message:'denied'} });
  ok('failed save → stays void, WO not linked', r.inv.status==='void' && r.wo.invoiceId===null && r.woPush===0);
  r=await run({ blocked:true });
  ok('out-of-date app → nothing changes', r.inv.status==='void' && r.invPush.length===0 && r.wo.invoiceId===null);
  if (fs.existsSync('migrations/r651-overdue-alert-owing-only.sql')) {
    const S=fs.readFileSync('migrations/r651-overdue-alert-owing-only.sql','utf8');
    ok('overdue alert: never $0, only while still owing after payments', /coalesce\(i\.total,0\) > 0/.test(S) && /coalesce\(i\.total,0\) - coalesce\(\(select sum\(p\.amount\) from invoice_payments p where p\.invoice_id = i\.id\),0\) > 0\.005/.test(S) && /returns table\(id text, num text, cust text, eff_due date, days_late integer\)/.test(S));
  }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
