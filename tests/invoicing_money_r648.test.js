// r648 — invoicing money/records: void that sticks, ✓ Paid records a payment, quote equipment/per diem, one tax rule.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const Q=fs.readFileSync('js/quotes.js','utf8'), C=fs.readFileSync('js/core.js','utf8'), WO=fs.readFileSync('js/workorders.js','utf8'), CAL=fs.readFileSync('js/calendar.js','utf8');
const cut=(s,a,b)=>s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));

// ---- one tax rule ----
const taxSrc = cut(C,'function _numOrNull','// Labor rate: explicit on the doc');
function tax(cust, rates, co){ const c={DB:{settings:{taxRate:co}}}; vm.createContext(c); vm.runInContext(taxSrc,c); return c.docTaxRate(cust, rates); }
ok('blank WO, plain customer → company 7 (Dawn WO-904511)', tax({}, [null], 7)===7);
ok('WO box 0 counts as blank → company', tax({}, [0], 7)===7);
ok('WO rate wins over customer default', tax({defaultTaxRate:6.75}, [7.25], 7)===7.25);
ok('customer default wins over company', tax({defaultTaxRate:6.75}, [null], 7)===6.75);
ok('exempt customer → 0 even with a WO rate', tax({taxExempt:true}, [7.25], 7)===0);
ok('WO then quote order', tax({}, [null, 6.5], 7)===6.5);
ok('no company rate → 0', tax(null, [null], null)===0);
ok('Create Invoice uses the shared rule', /var taxRate=_woInvTaxRate\(wo\);/.test(WO) && !/var taxRate=parseFloat\(wo\.taxRate\)\|\|0;/.test(WO));
ok('Create Invoice confirm summary uses it too', /_sumTax = _r2w\(subtotal\*\(_woInvTaxRate\(wo\)\/100\)\)/.test(WO));
ok('WO print uses it (no more "None" for a taxed job)', /docTaxRate\(_cust, \[wo\.taxRate\]\)/.test(WO) && !/resolveTaxRate\(\{ customer:_cust, explicit: wo\.taxRate \}\)/.test(WO));
ok('invoice editor uses it (both spots)', (Q.match(/docTaxRate\(cust, \[ \(wo&&wo\.taxRate\), \(quote&&quote\.taxRate\) \]\)/g)||[]).length===2);

// ---- quote equipment + per diem ----
const itemsSrc = cut(Q,'function _invItemsFromQuote','function reprintInvoice');
function items(q){ const c={ resolveLaborRate:(o)=>o.explicit||100, qLineIsFixed:()=>false, qLineEffRate:(li,r)=>r }; vm.createContext(c); vm.runInContext(itemsSrc,c); return c._invItemsFromQuote(q,{name:'J'},{total:0}); }
const sum=a=>Math.round(a.reduce((s,l)=>s+l.qty*l.unitPrice,0)*100)/100;
let q={ laborRate:100, materialSell:150, laborSell:200, equipmentCost:1675, perDiemCost:320, sellBeforeTax:2345, items:[{desc:'Cam',qty:1,mc:100,lh:2}] };
let it=items(q);
ok('equipment rental line added', it.some(l=>l.desc==='Equipment Rental & Delivery' && l.unitPrice===1675 && l.cat==='Equipment'));
ok('per diem line added', it.some(l=>l.desc==='Per Diem / Travel' && l.unitPrice===320));
ok('lines add up to the quote (2,345.00)', sum(it)===2345);
q={ laborRate:100, laborSell:200, equipmentCost:1675, perDiemCost:0, sellBeforeTax:2025, items:[{desc:'Cam',qty:1,mc:100,lh:2}] };
it=items(q); ok('no materialSell saved → equipment not counted twice', sum(it)===2025);
q={ laborRate:100, materialSell:150, laborSell:200, items:[{desc:'Cam',qty:1,mc:100,lh:2}] };
it=items(q); ok('quote without equipment/per diem unchanged', it.length===2 && sum(it)===350);

// ---- ✓ Paid records a payment ----
const paidSrc = cut(Q,'function markInvoicePaid','async function voidInvoice');
function paid(total){ let opened=null, toast=''; const inv={id:'i1',num:'INV-1',total,status:'sent'};
  const c={ _invCan:()=>true, DB:{invoices:[inv]}, openRecordPayment:(id)=>{opened=id;}, showToast:(m)=>{toast=m;} };
  vm.createContext(c); vm.runInContext(paidSrc,c); c.markInvoicePaid('i1'); return {opened, status:inv.status, toast}; }
let p=paid(500); ok('✓ Paid opens Record Payment (a real payment row, WO → BILLED there)', p.opened==='i1' && p.status==='sent');
p=paid(0); ok('$0 invoice: nothing to record, says so', p.opened===null && /Nothing is owed/.test(p.toast));
ok('Record Payment prefills the balance', /amtEl\.value = balance > 0 \? balance\.toFixed\(2\) : ''/.test(CAL));
ok('payment save updates the current copy after the insert', /inv = \(DB\.invoices\|\|\[\]\)\.find\(function\(i\)\{ return i\.id===invId; \}\) \|\| inv;   \/\/ r648/.test(CAL));

// ---- void sticks ----
const voidSrc = cut(Q,'async function voidInvoice','// r523: one fixed-width spot');
async function doVoid(o){
  const stale={id:'i1',num:'INV-9',status:'draft',woId:'w1'}, wo={id:'w1',invoiceId:'i1',invoiceNum:'INV-9',status:'Invoice Sent'};
  const pushed=[]; let woPushed=0;
  const c={ _invCan:()=>true, DB:{invoices:[stale], workOrders:[wo]}, _sb:{}, _currentUser:{email:'t@x'}, getTodayISO:()=>'2026-12-24',
    _writesBlocked:()=>!!o.blocked, saveDB:()=>{}, renderInvoicesPage:()=>{}, showToast:()=>{},
    setWOStatus:(w,s)=>{w.status=s;}, _pushWOToCloud:()=>{woPushed++;},
    showConfirm:async()=>{ c.DB.invoices=[Object.assign({},stale)]; return true; },   // a download replaces the list while the dialog is open
    _pushInvoiceToCloud:async(inv)=>{ pushed.push(inv.status); return o.err||null; } };
  vm.createContext(c); vm.runInContext(voidSrc,c); await c.voidInvoice('i1');
  return { cur:c.DB.invoices[0].status, pushed, wo, woPushed };
}
(async()=>{
  let v=await doVoid({});
  ok('void lands on the copy the page holds after the confirm', v.cur==='void' && v.pushed[0]==='void');
  ok('WO reopened and unlinked after a saved void', v.wo.invoiceId===null && v.wo.status==='Open' && v.woPushed===1);
  v=await doVoid({err:{message:'denied'}});
  ok('failed void push → invoice stays draft, WO left linked', v.cur==='draft' && v.wo.invoiceId==='i1' && v.woPushed===0);
  v=await doVoid({blocked:true});
  ok('out-of-date app → nothing voided, WO left linked', v.cur==='draft' && v.wo.invoiceId==='i1' && v.pushed.length===0);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
