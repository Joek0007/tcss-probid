// r653 — Quick sale (counter sale): no work order/quote, walk-in pays in full, account can bill on terms, one payment path.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const Q=fs.readFileSync('js/quotes.js','utf8'), W=fs.readFileSync('js/workorders.js','utf8'), C=fs.readFileSync('js/calendar.js','utf8'), H=fs.readFileSync('index.html','utf8');
const cut=(s,a,b)=>s.slice(s.indexOf(a), b?s.indexOf(b, s.indexOf(a)):undefined);

// ---- catalog price rule ----
const priceSrc = cut(W,'function _sellUnit','// ---- CREATE INVOICE FROM WO ----');
function price(item, cust, settings, customers){ const c={DB:{settings:settings||{}, customers:customers||[]}}; vm.createContext(c); vm.runInContext(priceSrc,c); return c.catalogSellUnit(item, cust); }
ok('catalog item sells at cost + company parts markup (not at cost)', price({cost:10,mc:10},null,{partsMarkupPct:45})===14.5);
ok('customer markup wins', price({cost:10},'c1',{partsMarkupPct:45},[{id:'c1',partsMarkupPct:20}])===12);
ok('MSRP-priced item sells at MSRP', price({cost:10,priceMode:'msrp',msrp:24.99},null,{partsMarkupPct:45})===24.99);
ok('invoice editor catalog pick uses the same rule (was cost)', /var _sell = \(typeof catalogSellUnit==='function'\) \? catalogSellUnit\(item, _exInv && _exInv\.customerId\)/.test(Q) && !/_invItems\[idx\]\.unitPrice = parseFloat\(item\.mc\|\|0\);/.test(Q));

// ---- quick sale flow (real code, sandboxed) ----
const qsSrc = cut(Q,'var _qs = { lines:[]');
const zeroSrc = cut(Q,'function _invLineAmount','function renderInvItemsEditor');
function mk(o){
  o=o||{};
  const els={}; const el=(id,v)=>els[id]||(els[id]={id, value:v||'', checked:false, style:{}, textContent:'', innerHTML:'', disabled:false, readOnly:false});
  ['qs-customer','qs-walkin-name','qs-pay-ref','qs-pay-amount','qs-cust-note','qs-totals','qs-pay-note','qs-zero-warn','qs-bill-btn','qs-lines','qs-customer-dl'].forEach(id=>el(id));
  el('qs-pay-method','cash'); el('qs-walkin');
  const pushed=[], payments=[], toasts=[], opened=[]; let closed=0;
  const c={ document:{ getElementById:(id)=>els[id]||null, querySelectorAll:()=>[] },
    DB:{ invoices:[], invoicePayments:[], customers:[{id:'c1',name:'Acme Co',defaultTerms:'Net 15'}], catalog:[{id:'k1',name:'RJ45 jack',cost:2,mc:2}], settings:{taxRate:7, partsMarkupPct:50} },
    escHtml:s=>String(s), fmt:n=>'$'+(+n).toFixed(2), showToast:(m)=>toasts.push(m), openModal:()=>{}, closeModal:()=>{closed++;},
    renderInvoicesPage:()=>{}, saveDB:()=>{}, goPage:()=>{}, reprintInvoice:(id)=>opened.push(id), getTodayISO:()=>'2026-12-24',
    _invCan:()=>true, _staleSaveStop:()=>false, _populateCatalogDatalist:()=>{}, _maxNum:()=>13071, allocNumber:async()=>13072,
    invDueFromTerms:(d,t)=>/15/.test(t)?'2027-01-08':d, _defaultBrandForUser:()=>'TCSS', _custBillTo:()=>({name:'Acme Co'}),
    docTaxRate:(cust)=>cust&&cust.taxExempt?0:7, catalogSellUnit:(it)=>_sellUnit_(it), showConfirm:async()=>false, invOpenPdf:()=>{},
    _pushInvoiceToCloud:async(inv)=>{ pushed.push(inv.status); return o.pushErr||null; },
    _recordInvoicePayment:async(inv,p)=>{ payments.push(p); if (o.payFail) return false; c.DB.invoicePayments.push({invoiceId:inv.id,amount:p.amount}); inv.status = p.amount>=inv.total?'paid':'partial'; return true; } };
  function _sellUnit_(it){ return Math.round(it.cost*1.5*100)/100; }
  vm.createContext(c); vm.runInContext(zeroSrc,c); vm.runInContext(qsSrc,c);
  c.els=els; c.pushed=pushed; c.payments=payments; c.toasts=toasts; c.opened=opened; c.closedN=()=>closed;
  return c;
}
(async()=>{
  // walk-in, catalog line + typed line
  let c=mk(); c.qsOpen();
  c.els['qs-walkin'].checked=true; c.qsWalkinChanged();
  c.qsPick(0,'RJ45 jack'); c.qsLine(0,'qty','2');
  c.qsAddLine(); c.qsLine(1,'desc','Cat6 cable 50 ft'); c.qsLine(1,'unitPrice','25');
  let t=c._qsTotals();
  ok('catalog line priced by the rule (2 × $3.00) + typed line $25 → subtotal $31', t.sub===31);
  ok('tax by the one tax rule (walk-in = company 7%)', t.rate===7 && t.tax===2.17 && t.total===33.17);
  ok('walk-in: amount locked to the total, Bill on account hidden', c.els['qs-pay-amount'].value==='33.17' && c.els['qs-pay-amount'].readOnly===true && c.els['qs-bill-btn'].style.display==='none');
  c.els['qs-pay-amount'].value='10';   // tampered
  await c.qsTakePayment();
  const inv=c.DB.invoices[0];
  ok('saved as a counter sale, no work order or quote', inv && inv.type==='counter' && inv.counterSale===true && !inv.woId && !inv.quoteId && inv.walkIn===true);
  ok('walk-in: no terms, due today, named "Walk-in customer"', inv.terms==='Due on Receipt' && inv.due==='2026-12-24' && inv.job.customer==='Walk-in customer');
  ok('saved first as a draft, then paid through the one payment path for the WHOLE total', c.pushed[0]==='draft' && c.payments[0].amount===33.17 && inv.status==='paid' && c.payments[0].notes==='Counter sale');
  ok('lines carry price and cost', inv.items.length===2 && inv.items[0].unitPrice===3 && inv.items[0].cost===2 && inv.items[1].desc==='Cat6 cable 50 ft');
  ok('window closes after', c.closedN()===1);

  // no customer and not walk-in → refused, nothing saved
  c=mk(); c.qsOpen(); c.qsLine(0,'desc','x'); c.qsLine(0,'unitPrice','5'); await c.qsTakePayment();
  ok('must pick a customer or Walk-in', c.DB.invoices.length===0 && /Pick a customer/.test(c.toasts[0]));
  // no priced line → refused
  c=mk(); c.qsOpen(); c.els['qs-walkin'].checked=true; c.qsWalkinChanged(); c.qsLine(0,'desc','jack'); await c.qsTakePayment();
  ok('must have a priced item', c.DB.invoices.length===0 && /at least one item with a price/.test(c.toasts.pop()));

  // payment fails → draft kept, retry uses the SAME invoice
  c=mk({payFail:true}); c.qsOpen(); c.els['qs-walkin'].checked=true; c.qsWalkinChanged(); c.qsLine(0,'desc','jack'); c.qsLine(0,'unitPrice','5');
  await c.qsTakePayment(); await c.qsTakePayment();
  ok('failed payment: sale kept as a draft, retry never makes a second invoice', c.DB.invoices.length===1 && c.DB.invoices[0].status==='draft' && c.payments.length===2 && c.closedN()===0 && /saved as draft INV-13072/.test(c.toasts.join('|')));
  // invoice save fails → nothing kept
  c=mk({pushErr:{message:'denied'}}); c.qsOpen(); c.els['qs-walkin'].checked=true; c.qsWalkinChanged(); c.qsLine(0,'desc','jack'); c.qsLine(0,'unitPrice','5');
  await c.qsTakePayment();
  ok('invoice save refused → nothing left on the device, no payment', c.DB.invoices.length===0 && c.payments.length===0);

  // account customer: partial payment, and Bill on account
  c=mk(); c.qsOpen(); c.els['qs-customer'].value='Acme Co'; c.qsCustomerChanged(); c.qsLine(0,'desc','jack'); c.qsLine(0,'unitPrice','100');
  ok('account: amount editable, Bill on account shown, terms named', c.els['qs-pay-amount'].readOnly===false && c.els['qs-bill-btn'].style.display==='' && /Net 15/.test(c.els['qs-cust-note'].textContent));
  c.els['qs-pay-amount'].value='50'; c.qsPayTouched(); await c.qsTakePayment();
  ok('account: part payment → partial, customer linked', c.DB.invoices[0].status==='partial' && c.DB.invoices[0].customerId==='c1' && c.payments[0].amount===50);
  c=mk(); c.qsOpen(); c.els['qs-customer'].value='Acme Co'; c.qsCustomerChanged(); c.qsLine(0,'desc','jack'); c.qsLine(0,'unitPrice','100');
  c.els['qs-pay-amount'].value='500'; c.qsPayTouched(); await c.qsTakePayment();
  ok('payment over the total refused before saving', c.DB.invoices.length===0 && /more than the total/.test(c.toasts.pop()));
  await c.qsBillOnAccount();
  ok('Bill on account: draft on the customer\'s terms, opened in the invoice editor, no payment', c.DB.invoices[0].status==='draft' && c.DB.invoices[0].terms==='Net 15' && c.DB.invoices[0].due==='2027-01-08' && c.opened[0]===c.DB.invoices[0].id && c.payments.length===0);

  // wiring
  ok('one payment path: Record Payment uses _recordInvoicePayment', /async function _recordInvoicePayment\(inv, p\)/.test(C) && /var ok = await _recordInvoicePayment\(inv, \{/.test(C));
  ok('button, window and filter on the page', /id="invp-quick-sale" onclick="qsOpen\(\)"/.test(H) && /id="modal-quick-sale"/.test(H) && /<option value="counter">Counter sales<\/option>/.test(H) && /filter==='counter'\) invs = invs\.filter/.test(Q) && /🧾 COUNTER SALE/.test(Q));
  ok('r652 wording fixed: "1 line … bills"', /' line on this invoice bills'/.test(Q) && /' lines on this invoice bill'/.test(Q));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
