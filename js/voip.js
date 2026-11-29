// ── VOIP Invoices (import + month-over-month compare) ────────────────────────
// VOIP-Billable is a provider (DataGate) pass-through — ProBid does NOT calculate it.
// The office brings the monthly DataGate invoice PDFs IN (no retyping) and compares this
// month vs last to catch $0 invoices, missing dates, and unexpected changes (a real change =
// an equipment change). pdf.js parses the PDFs entirely in the browser (no server).
// `DB` is a LEXICAL global — read via (typeof DB!=='undefined').

var _voipPdfLib = null;              // cached pdf.js module
var _voipStaged = [];                // parsed invoices awaiting confirm
var _voipPeriods = [];               // sorted list of periods present

function _voipAll(){ return (typeof DB!=='undefined' && DB.voipInvoices) ? DB.voipInvoices : []; }
function _voipEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function _voipMoney(n){ n=parseFloat(n||0); return '$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function _voipNorm(s){ return String(s||'').toLowerCase().replace(/--+\s*voip\s*--+/g,'').replace(/[^a-z0-9]/g,'').trim(); }

var _VOIP_MONTHS = {jan:'01',feb:'02',mar:'03',apr:'04',may:'05',jun:'06',jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12'};
function _voipPeriodFromDate(dateStr){
  // "Nov 2 2026" -> "2026-11"
  var m = String(dateStr||'').match(/([A-Za-z]{3})\w*\s+\d{1,2}\s+(\d{4})/);
  if(!m) return '';
  var mo = _VOIP_MONTHS[m[1].toLowerCase()]; if(!mo) return '';
  return m[2]+'-'+mo;
}
function _voipISODate(dateStr){
  var m = String(dateStr||'').match(/([A-Za-z]{3})\w*\s+(\d{1,2})\s+(\d{4})/);
  if(!m) return null;
  var mo=_VOIP_MONTHS[m[1].toLowerCase()]; if(!mo) return null;
  return m[3]+'-'+mo+'-'+('0'+m[2]).slice(-2);
}

// ── Load pdf.js on demand ─────────────────────────────────────────────────────
async function _voipEnsurePdfLib(){
  if(_voipPdfLib) return _voipPdfLib;
  var base='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/';
  var mod = await import(base+'pdf.min.mjs');
  mod.GlobalWorkerOptions.workerSrc = base+'pdf.worker.min.mjs';
  _voipPdfLib = mod;
  return mod;
}

// Extract text PER PAGE from one PDF file (pages kept separate so we can group by invoice)
async function _voipPdfPages(file){
  var lib = await _voipEnsurePdfLib();
  var buf = await file.arrayBuffer();
  var pdf = await lib.getDocument({data:new Uint8Array(buf)}).promise;
  var pages=[];
  for(var i=1;i<=pdf.numPages;i++){
    var pg=await pdf.getPage(i);
    var c=await pg.getTextContent();
    pages.push(c.items.map(function(x){return x.str;}).join(' '));
  }
  return pages;
}

// Parse pages into invoice records. Each DataGate invoice spans 2 pages and repeats its
// "Invoice Number" header on BOTH, so we GROUP pages by invoice number (handles a combined
// multi-invoice PDF too) and parse each group's joined text.
function _voipParsePages(pages, fileName){
  var groups={}, order=[];
  pages.forEach(function(t){
    var m=t.match(/Invoice Number:\s*(DG-\S+)/i);
    if(!m) return;
    var no=m[1];
    if(!groups[no]){ groups[no]=[]; order.push(no); }
    groups[no].push(t);
  });
  return order.map(function(no){
    var block=groups[no].join('  ');
    function F(re){ var m=block.match(re); return m?m[1].trim():null; }
    function N(re){ var v=F(re); return v!=null?parseFloat(v.replace(/,/g,'')):null; }
    var dateStr=F(/Invoice Date:\s*([A-Za-z]{3}\s+\d{1,2}\s+\d{4})/i);
    var cust=F(/Attn:\s*(.+?)\s+(?:Invoice Summary|Product and Services|Amount Due|\$)/i);
    return {
      invoiceNo: no,
      invoiceDate: dateStr||'',
      isoDate: _voipISODate(dateStr),
      period: _voipPeriodFromDate(dateStr),
      customer: (cust||'').replace(/\s+/g,' ').trim(),
      service: N(/Product and Services\s*\$?([\d,]+\.\d{2})/i) || 0,
      taxes: N(/Taxes & Surcharges\s*\$?([\d,]+\.\d{2})/i) || 0,
      amountDue: N(/Amount Due\s*\$?([\d,]+\.\d{2})/i) || 0,
      sourceFile: fileName||''
    };
  });
}

// match an invoice customer to a ProBid VOIP contract
function _voipMatchContract(customer){
  var n=_voipNorm(customer); if(!n) return null;
  var list=(typeof DB!=='undefined'&&DB.recurringContracts)||[];
  var hit=list.find(function(c){ return c.type==='VOIP. - Billable' && _voipNorm(c.client)===n; });
  return hit||null;
}

// ── Import flow ───────────────────────────────────────────────────────────────
async function voipHandleFiles(files){
  var status=document.getElementById('voip-import-status');
  if(!files||!files.length){ return; }
  if(status) status.textContent='Reading '+files.length+' file(s)…';
  _voipStaged=[];
  var seen={};
  try{
    for(var i=0;i<files.length;i++){
      var pages = await _voipPdfPages(files[i]);
      var recs = _voipParsePages(pages, files[i].name);
      recs.forEach(function(r){ if(r.invoiceNo && !seen[r.invoiceNo]){ seen[r.invoiceNo]=1; _voipStaged.push(r); } });
    }
  }catch(e){ if(status) status.textContent='Could not read a PDF: '+(e&&e.message||e); return; }
  if(!_voipStaged.length){ if(status) status.textContent='No DataGate invoices found in those files.'; return; }
  if(status) status.textContent=_voipStaged.length+' invoice(s) parsed — review below, then Confirm.';
  _voipRenderStaged();
}

function _voipRenderStaged(){
  var host=document.getElementById('voip-staged'); if(!host) return;
  if(!_voipStaged.length){ host.innerHTML=''; return; }
  var rows=_voipStaged.map(function(r){
    var c=_voipMatchContract(r.customer);
    var flag = (!r.amountDue?'<span style="color:#c0392b;font-weight:700">⚠ $0</span>':'')+(!r.isoDate?' <span style="color:#c0392b;font-weight:700">⚠ no date</span>':'');
    return '<tr>'+
      '<td>'+_voipEsc(r.invoiceNo)+'</td>'+
      '<td>'+_voipEsc(r.invoiceDate||'—')+'</td>'+
      '<td>'+_voipEsc(r.customer||'?')+(c?'':' <span style="color:#d97706;font-size:11px">no match</span>')+'</td>'+
      '<td style="text-align:right">'+_voipMoney(r.service)+'</td>'+
      '<td style="text-align:right">'+_voipMoney(r.taxes)+'</td>'+
      '<td style="text-align:right;font-weight:700">'+_voipMoney(r.amountDue)+'</td>'+
      '<td>'+flag+'</td>'+
    '</tr>';
  }).join('');
  host.innerHTML='<div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;margin-top:12px">'
    +'<div style="padding:11px 14px;border-bottom:1px solid #e5e7eb;display:flex;justify-content:space-between;align-items:center">'
      +'<b style="font-size:14px">Parsed — '+_voipStaged.length+' invoice(s)</b>'
      +'<button class="btn btn-primary" onclick="voipConfirmImport()">✓ Confirm import</button></div>'
    +'<table style="width:100%;border-collapse:collapse"><thead><tr style="background:#fafbfc">'
      +['Invoice #','Date','Customer','Service','Taxes','Amount Due',''].map(function(h){return '<th style="text-align:left;padding:8px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">'+h+'</th>';}).join('')
    +'</tr></thead><tbody>'+rows+'</tbody></table></div>';
}

async function voipConfirmImport(){
  if(!_voipStaged.length) return;
  if(typeof _sb==='undefined'||!_sb){ showToast&&showToast('Not connected','error'); return; }
  var who=(window._currentUser&&(_currentUser.full_name||_currentUser.name))||'Office';
  var payload=_voipStaged.map(function(r){
    var c=_voipMatchContract(r.customer);
    return { id:'voip-'+r.invoiceNo, period:r.period||'', invoice_no:r.invoiceNo, invoice_date:r.isoDate,
      customer:r.customer||'', contract_id:c?c.id:null, service:r.service||0, taxes:r.taxes||0,
      amount_due:r.amountDue||0, source_file:r.sourceFile||'', imported_by:who };
  });
  var status=document.getElementById('voip-import-status');
  try{
    var res=await _sb.from('voip_invoices').upsert(payload,{onConflict:'invoice_no'});
    if(res.error){ if(status) status.textContent='Save failed: '+res.error.message; return; }
    // merge into local DB
    if(typeof DB!=='undefined'){ if(!DB.voipInvoices) DB.voipInvoices=[];
      payload.forEach(function(p){
        var i=DB.voipInvoices.findIndex(function(x){return x.invoiceNo===p.invoice_no;});
        var mapped={id:p.id,period:p.period,invoiceNo:p.invoice_no,invoiceDate:p.invoice_date,customer:p.customer,contractId:p.contract_id,service:p.service,taxes:p.taxes,amountDue:p.amount_due,sourceFile:p.source_file};
        if(i>=0) DB.voipInvoices[i]=mapped; else DB.voipInvoices.push(mapped);
      });
      if(typeof saveDB==='function') saveDB();
    }
    _voipStaged=[];
    var sh=document.getElementById('voip-staged'); if(sh) sh.innerHTML='';
    if(status) status.textContent='Imported ✓';
    showToast&&showToast(payload.length+' VOIP invoice(s) imported ✓','success',2500);
    renderVoip();
  }catch(e){ if(status) status.textContent='Save failed: '+(e&&e.message||e); }
}

// ── Month-over-month compare ──────────────────────────────────────────────────
function _voipPeriodList(){
  var set={}; _voipAll().forEach(function(r){ if(r.period) set[r.period]=1; });
  return Object.keys(set).sort().reverse();
}
function voipSelectPeriod(){ renderVoip(); }

function renderVoip(){
  var periods=_voipPeriodList();
  var sel=document.getElementById('voip-period');
  if(sel){
    var cur=sel.value;
    sel.innerHTML=periods.map(function(p){return '<option value="'+p+'">'+p+'</option>';}).join('');
    if(cur && periods.indexOf(cur)>=0) sel.value=cur; else if(periods.length) sel.value=periods[0];
  }
  var thisP = sel? sel.value : (periods[0]||'');
  var idx=periods.indexOf(thisP);
  var prevP = (idx>=0 && idx+1<periods.length) ? periods[idx+1] : null;

  var cur={}, prev={};
  _voipAll().forEach(function(r){
    if(r.period===thisP) cur[_voipNorm(r.customer)]={name:r.customer,r:r};
    if(prevP && r.period===prevP) prev[_voipNorm(r.customer)]={name:r.customer,r:r};
  });
  // union of BOTH months so a customer who is MISSING this month (in prev, not cur) still shows,
  // flagged — that's one of the main things the office is watching for.
  var keys=Object.keys(Object.assign({}, prev, cur));
  keys.sort(function(a,b){ return (cur[a]||prev[a]).name.localeCompare((cur[b]||prev[b]).name); });

  var sumCur=0,sumPrev=0,flags=0;
  var rows=keys.map(function(k){
    var c=cur[k]&&cur[k].r, p=prev[k]&&prev[k].r;
    var name=(cur[k]||prev[k]).name;
    if(c) sumCur+=parseFloat(c.amountDue||0); if(p) sumPrev+=parseFloat(p.amountDue||0);
    var dAmt = (c&&p)? (parseFloat(c.amountDue)-parseFloat(p.amountDue)) : null;
    var dTax = (c&&p)? (parseFloat(c.taxes)-parseFloat(p.taxes)) : null;
    var flag='';
    if(c && !parseFloat(c.amountDue)){ flag='<span style="color:#c0392b;font-weight:700">🚩 $0 invoice</span>'; flags++; }
    else if(c && !c.invoiceDate){ flag='<span style="color:#c0392b;font-weight:700">🚩 no date</span>'; flags++; }
    else if(!c && p){ flag='<span style="color:#c0392b;font-weight:700">🚩 missing this month</span>'; flags++; }
    else if(!p && c){ flag='<span style="color:#1565c0">new</span>'; }
    else if(dAmt!==null && Math.abs(dAmt)>=0.01){ flag='<span style="color:#d97706">⚠ changed</span>'; }
    function cell(v){ return v!=null?_voipMoney(v):'<span style="color:#b0b8c1">—</span>'; }
    function dcell(d){ if(d==null) return ''; if(Math.abs(d)<0.01) return '<span style="color:#16a34a">=</span>'; return '<span style="color:'+(d>0?'#c0392b':'#16a34a')+'">'+(d>0?'+':'')+d.toFixed(2)+'</span>'; }
    var changedTax = dTax!=null && Math.abs(dTax)>=0.01;
    return '<tr'+(flag.indexOf('🚩')>=0?' style="background:#fff6f6"':'')+'>'+
      '<td>'+_voipEsc(name)+'</td>'+
      '<td style="text-align:right">'+cell(p&&p.amountDue)+'</td>'+
      '<td style="text-align:right;font-weight:700">'+cell(c&&c.amountDue)+'</td>'+
      '<td style="text-align:right">'+dcell(dAmt)+'</td>'+
      '<td style="text-align:right'+(changedTax?';color:#d97706;font-weight:700':'')+'">'+cell(c&&c.taxes)+'</td>'+
      '<td style="text-align:right">'+cell(c&&c.service)+'</td>'+
      '<td>'+flag+'</td>'+
    '</tr>';
  }).join('');

  var body=document.getElementById('voip-compare');
  if(body){
    body.innerHTML = keys.length ?
      ('<table style="width:100%;border-collapse:collapse"><thead><tr style="background:#fafbfc">'
        +'<th style="text-align:left;padding:9px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">Customer</th>'
        +'<th style="text-align:right;padding:9px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">'+(prevP||'prev')+' due</th>'
        +'<th style="text-align:right;padding:9px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">'+(thisP||'this')+' due</th>'
        +'<th style="text-align:right;padding:9px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">Δ</th>'
        +'<th style="text-align:right;padding:9px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">Taxes</th>'
        +'<th style="text-align:right;padding:9px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">Service</th>'
        +'<th style="text-align:left;padding:9px 14px;font-size:11px;color:#6b7280;text-transform:uppercase">Flag</th>'
        +'</tr></thead><tbody>'+rows
        +'<tr style="font-weight:700;background:#fafbfc;border-top:2px solid #e5e7eb"><td>Totals ('+keys.length+')</td>'
          +'<td style="text-align:right">'+_voipMoney(sumPrev)+'</td><td style="text-align:right">'+_voipMoney(sumCur)+'</td>'
          +'<td style="text-align:right">'+(sumCur-sumPrev>=0?'+':'')+(sumCur-sumPrev).toFixed(2)+'</td><td colspan="3"></td></tr>'
        +'</tbody></table>')
      : '<div style="padding:22px;text-align:center;color:#90a4ae">No invoices imported yet. Drop this month’s DataGate PDFs above.</div>';
  }
  var fl=document.getElementById('voip-flagcount');
  if(fl) fl.textContent = flags? (flags+' to review') : (keys.length?'all clear':'');
}

window.renderVoip=renderVoip; window.voipHandleFiles=voipHandleFiles; window.voipConfirmImport=voipConfirmImport; window.voipSelectPeriod=voipSelectPeriod;
