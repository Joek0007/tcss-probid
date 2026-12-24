// r650 — Invoices page: tiles from the server (all invoices, no drafts/voids, payments off), one "late" rule, drafts read Draft.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const Q=fs.readFileSync('js/quotes.js','utf8'), W=fs.readFileSync('js/workorders.js','utf8'), H=fs.readFileSync('index.html','utf8');
const cut=(s,a,b)=>s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const src = cut(Q,'function _invIsoAddDays','function renderInvoicesPage');
function mk(settings, payments){ const shown={}; const c={ DB:{settings:settings||{}, invoicePayments:payments||[]}, setTimeout, clearTimeout,
  document:{getElementById:(id)=>({set textContent(v){shown[id]=v;}})} }; vm.createContext(c); vm.runInContext(src,c); c.shown=shown; return c; }
const T='2026-12-24';
let c=mk({});
ok('Due on Receipt dated yesterday is NOT late (30-day grace; before: red the next day)', c.invIsLate({status:'sent',total:100,terms:'Due on Receipt',date:'2026-12-23',due:'2026-12-23'},T,100)===false);
ok('Due on Receipt 31 days old is late', c.invIsLate({status:'sent',total:100,terms:'Due on Receipt',date:'2026-11-23',due:'2026-11-23'},T,100)===true);
ok('exactly 30 days is not yet late', c.invIsLate({status:'sent',total:100,terms:'Due on Receipt',date:'2026-11-24'},T,100)===false);
ok('Net 30 past its due date is late', c.invIsLate({status:'unpaid',total:100,terms:'Net 30',due:'2026-12-20'},T,100)===true);
ok('draft never late', c.invIsLate({status:'draft',total:100,terms:'Net 30',due:'2026-01-01'},T,100)===false);
ok('no status = draft, never late', c.invIsLate({total:100,terms:'Net 30',due:'2026-01-01'},T,100)===false);
ok('void / paid never late', c.invIsLate({status:'void',total:100,due:'2026-01-01'},T,100)===false && c.invIsLate({status:'paid',total:100,due:'2026-01-01'},T,0)===false);
ok('$0 invoice never late', c.invIsLate({status:'sent',total:0,terms:'Net 30',due:'2026-01-01'},T,0)===false);
ok('fully paid by payments never late', c.invIsLate({status:'partial',total:100,terms:'Net 30',due:'2026-01-01'},T,0)===false);
c=mk({invoiceDueOnReceiptDays:'10'});
ok('grace days come from Settings', c.invIsLate({status:'sent',total:100,terms:'Due on Receipt',date:'2026-12-10'},T,100)===true && c.invIsLate({status:'sent',total:100,terms:'Due on Receipt',date:'2026-12-15'},T,100)===false);
ok('date math crosses months', mk({})._invIsoAddDays('2026-11-30',30)==='2026-12-30' && mk({})._invIsoAddDays('2026-12-31',1)==='2027-01-01');

// local tiles (fallback) follow the same rules as the server
c=mk({}, [{invoiceId:'p1',amount:40}]);
const t=c._invTilesLocal([
  {id:'d',status:'draft',total:500,due:'2026-01-01'}, {id:'v',status:'void',total:300},
  {id:'p',status:'paid',total:200}, {id:'p1',status:'partial',total:100,terms:'Net 30',due:'2026-12-01'},
  {id:'s',status:'sent',total:50,terms:'Due on Receipt',date:'2026-12-23'}, {id:'z',status:'sent',total:0,terms:'Net 30',due:'2026-01-01'} ], T);
ok('tiles leave out drafts and voids', t.n===4);
ok('Outstanding takes payments off (60 + 50)', Math.round(t.out*100)/100===110);
ok('Paid = paid totals + payments made (200 + 40)', Math.round(t.paid*100)/100===240);
ok('Overdue counts only the late, owing one', t.over===1);
c._invTilesShow({n:12158,out:1020351.4,paid:5,over:110});
ok('tiles show full counts', c.shown['invp-total']==='12,158' && c.shown['invp-unpaid']==='$1,020,351' && c.shown['invp-overdue']==='110');

// wiring
ok('page asks the server for the totals (company + today)', /_invTilesFetch\(_co\|\|'', today\);/.test(Q) && /_sb\.rpc\('invoice_page_totals', \{ p_co: co \|\| null, p_today: today \}\)/.test(Q));
ok('an older server answer never overwrites a newer one', /if \(seq !== _invTilesSeq/.test(Q));
ok('rows use the one late rule', /isOverdue: invIsLate\(inv, today, _invBalance\(inv\)\)/.test(Q));
ok('drafts read "✎ Draft", never Unpaid / Overdue', /isDraft\?'✎ Draft'/.test(Q) && /var isOverdue = inv\.isOverdue && !isVoid && !isDraft;/.test(Q));
ok('Unpaid filter = sent and owing; Drafts filter added', /filter==='sent'\)    invs = invs\.filter\(function\(i\)\{ return i\.status!=='paid' && i\.status!=='void' && i\.status!=='draft'; \}\)/.test(Q) && /<option value="draft">Drafts<\/option>/.test(H));
if (fs.existsSync('migrations/r650-invoice-page-totals.sql')) {
  const S=fs.readFileSync('migrations/r650-invoice-page-totals.sql','utf8');
  ok('server function: invoker rights, no drafts/voids, payments off, same late rule', /security invoker/.test(S) && /not in \('draft','void'\)/.test(S) && /greatest\(total - paid_amt, 0\)/.test(S) && /invoiceDueOnReceiptDays/.test(S) && /total > 0 and total - paid_amt > 0\.005/.test(S));
}
// r649 findings
ok('completed date ignores 0-hour entries', /\(parseFloat\(e\.hours\)\|\|0\) > 0\) days\.push/.test(W) && /\(parseFloat\(l\.hours\)\|\|0\) > 0\) days\.push/.test(W));
ok('editor buttons relabel after an email', /_invMarkWOSent\(inv2, null, 'email'\)[\s\S]{0,400}_invEditorButtons\(\)/.test(Q));
ok('create message uses the buttons\' words', /then "Save draft" to keep working or "Print & mark sent" when it goes out/.test(W) && !/then Save & Print'/.test(W));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
