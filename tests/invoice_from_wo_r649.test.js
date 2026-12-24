// r649 — what a work order carries onto its invoice (PO, job site, Requested by, completed date) and how "sent" is set.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const W=fs.readFileSync('js/workorders.js','utf8'), Q=fs.readFileSync('js/quotes.js','utf8'), A=fs.readFileSync('js/auth.js','utf8'), H=fs.readFileSync('index.html','utf8');
const cut=(s,a,b)=>s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));

// helpers run for real
const helpers = cut(W,'function _woCompletedDate','// r648: the tax rate');
function ctx(extra){ const c=Object.assign({ DB:{woLabor:[]}, _woTimeEntries:()=>[] }, extra||{}); vm.createContext(c); vm.runInContext(helpers,c); return c; }
let c=ctx({ _woTimeEntries:()=>[{date:'2026-12-20',hours:2},{date:'2026-12-23',hours:1},{date:'',hours:1}], DB:{woLabor:[{woId:'w1',date:'2026-12-21',hours:1}]} });
ok('completed = last labor day (Dawn WO-904511: 12/23)', c._woCompletedDate({id:'w1',dateClosed:'2026-12-24'})==='2026-12-23');
c=ctx({ DB:{woLabor:[{woId:'w1',date:'2026-12-26',hours:3}]}, _woTimeEntries:()=>[{date:'2026-12-23',hours:1}] });
ok('manual labor counts too', c._woCompletedDate({id:'w1'})==='2026-12-26');
c=ctx();
ok('no labor → the WO closed date', c._woCompletedDate({id:'w1',dateClosed:'2026-12-23T10:00:00Z'})==='2026-12-23');
ok('nothing → blank', c._woCompletedDate({id:'w1'})==='');
ok('job site one line', c._woSiteLine({siteAddr:'1000 Fazio Dr',siteCity:'Pinehurst',siteState:'NC',siteZip:'28374'})==='1000 Fazio Dr, Pinehurst, NC 28374');
ok('job site with gaps', c._woSiteLine({siteAddr:'',siteCity:'Cary',siteState:'NC',siteZip:''})==='Cary, NC' && c._woSiteLine({})==='');

// Create Invoice carries the fields
ok('Create Invoice: PO from the WO Reference #', /po:wo\.refNum\|\|'',/.test(W));
ok('Create Invoice: job site address', /address:_woSiteLine\(wo\) \}/.test(W));
ok('Create Invoice: Requested by + completed date', /requestedBy:wo\.requestedBy\|\|'',/.test(W) && /completedDate:_woCompletedDate\(wo\)/.test(W));
// WO field end to end
ok('WO screen field + contacts list', /id="wo-requested-by"[^>]*list="wo-requested-by-list"/.test(H) && /onfocus="woReqByFill\(\)"/.test(H) && /<datalist id="wo-requested-by-list">/.test(H));
ok('WO load / save / reset / unsaved watch', /sv\('wo-requested-by',   wo\.requestedBy\|\|''\)/.test(W) && /requestedBy:    gv\('wo-requested-by'\)/.test(W) && /'wo-closed-date','wo-requested-by'\]/.test(W) && /'wo-date-requested','wo-requested-by','wo-date-followup'/.test(W));
ok('push omit-on-absent + read only when the column came back', /\('requestedBy' in wo\) \? \{ requested_by: wo\.requestedBy \|\| null \}/.test(W) && /\('requested_by' in w\) \? \{ requestedBy:w\.requested_by\|\|'' \}/.test(A));
ok('techs cannot change it (kept from the saved WO)', /data\.requestedBy = _existingWO\.requestedBy \|\| '';/.test(W));
ok('prints on the work order', /field\('Requested by', wo\.requestedBy\)/.test(W));
// invoice editor + document
ok('editor fields + saved', /id="inv-req-by"/.test(H) && /id="inv-completed" type="date"/.test(H) && /requestedBy:   gv\('inv-req-by'\)/.test(Q) && /completedDate: gv\('inv-completed'\)/.test(Q));
ok('older WO invoices fill blanks from the WO', /sv\('inv-po',         inv\.po \|\| \(_invWO && _invWO\.refNum\)/.test(Q) && /invJob\.address \|\| \(\(_invWO && typeof _woSiteLine/.test(Q));
ok('invoice prints Requested by + Work completed', /\['Requested by', e\(inv\.requestedBy\|\|''\), false\], \['Work completed'/.test(Q));

// sent statuses
const mark = cut(Q,'function _invMarkWOSent','function _invStatusAfter');
function markRun(how, statuses){ const wo={id:'w1',status:'Open- "In Progress"'}; let set=null;
  const c={ DB:{workOrders:[wo]}, _getWOStatusDef:()=>({open:true}), setWOStatus:(w,s)=>{set=s;}, _getWOStatuses:()=>statuses.map(id=>({id})),
            _normalizeWOStatusId:(r)=>({'invoiced (mailed)':'Invoice Sent (MAILED)'}[r]||r) };
  vm.createContext(c); vm.runInContext(mark,c); c._invMarkWOSent({id:'i1',woId:'w1'},null,how); return set; }
ok('printed → Invoice Sent (MAILED)', markRun('print',['Invoice Sent (MAILED)','Invoice Sent (By E-MAIL)'])==='Invoice Sent (MAILED)');
ok('emailed → Invoiced (By E-MAIL)', markRun('email',['Invoice Sent (MAILED)'])==='Invoiced');
ok('no mailed status configured → never minted', markRun('print',['Invoice Sent (By E-MAIL)'])==='Invoiced');
ok('alias added', /'invoiced \(mailed\)':'Invoice Sent \(MAILED\)'/.test(W));
ok('editor print passes print', /_invMarkWOSent\(invData, job, 'print'\)/.test(Q));
ok('email sets a draft to sent and pushes it', /if \(!inv2\.status \|\| inv2\.status === 'draft'\) inv2\.status = 'sent';/.test(Q) && /_invMarkWOSent\(inv2, null, 'email'\)/.test(Q) && /_pushInvoiceToCloud\(inv2\)/.test(Q));

// buttons
const btnSrc = cut(Q,'function _invEditorButtons','async function emailInvoiceDirect');
function btns(status){ const save={textContent:'',title:''}, pr={textContent:'',title:''};
  const m={ querySelectorAll:(s)=> s==='.inv-btn-save'?[save]:[pr] };
  const c={ document:{getElementById:(id)=> id==='modal-invoice'?m:(id==='inv-existing-id'?{value:status===null?'':'i1'}:null)}, DB:{invoices:status===null?[]:[{id:'i1',status}]} };
  vm.createContext(c); vm.runInContext(btnSrc,c); c._invEditorButtons(); return [save.textContent, pr.textContent]; }
let b=btns(null); ok('new invoice: Save draft / Print & mark sent', b[0]==='💾 Save draft' && b[1]==='🖨 Print & mark sent');
b=btns('draft'); ok('draft: same', b[0]==='💾 Save draft');
b=btns('sent'); ok('sent: plain Save / Print', b[0]==='💾 Save' && b[1]==='🖨 Print');
ok('buttons relabelled after every open', /_invEditorButtons\(\);\n\}/.test(Q) && (H.match(/inv-btn-save/g)||[]).length===2 && (H.match(/inv-btn-print/g)||[]).length===2);

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
