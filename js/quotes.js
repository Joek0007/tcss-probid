// (r214) Default brand for the CURRENT user: email on the DCC default list → DCC, else TCSS.
// Mirrors the quote default (reports.js) so a new Work Order picks the creator's natural brand.
// r640 (Joe 12/22): the person's HOME COMPANY decides first (User Login Access → home company — the same record the database
// uses for company scope). The old email list stays as an extra, but emails drift (Jordan signs in as jordand@tcss.com while the
// list held jordand@dccabling.com) and View As carries no email. The second letterhead (Settings → DCC brand) is the only
// other letterhead the quote picker offers, so a home company equal to that letterhead's code picks it.
function _defaultBrandForUser(){
  try{
    var d=DB.settings && DB.settings.dccBrand;
    if(!(d && d.cname)) return 'TCSS';                     // no second letterhead configured → TCSS
    var home = (typeof coMine === 'function') ? coMine().home : null;
    if (home === 'DCC') return 'DCC';
    var em=((typeof _currentUser!=='undefined' && _currentUser && _currentUser.email)||'').trim().toLowerCase();
    return (em && (d.defaultForEmails||[]).indexOf(em)>=0) ? 'DCC' : 'TCSS';
  }catch(e){ return 'TCSS'; }
}
window._defaultBrandForUser=_defaultBrandForUser;

// (r214) Generalized brand-picker gate (same logic as the quote's _applyBrandPickerGate) for any
// prefix: operates on #<p>-brand-row / #<p>-brand (select) / #<p>-brand-locked / #<p>-brand-note.
// Shows the DCC/TCSS dropdown only when a DCC profile exists AND the user has quote.switch_brand;
// otherwise shows a read-only "Issued under: X" locked to the passed-in brand.
function _brandPickerGateFor(prefix, brandVal){
  var row=document.getElementById(prefix+'-brand-row');
  var sel=document.getElementById(prefix+'-brand');
  var locked=document.getElementById(prefix+'-brand-locked');
  var note=document.getElementById(prefix+'-brand-note');
  var val=(brandVal==='DCC')?'DCC':'TCSS';
  if(sel) sel.value=val;
  var dccOn=!!(DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname);
  if(!dccOn){ if(row) row.style.display='none'; return; }
  if(row) row.style.display='';
  var canSwitch=(typeof hasPermission!=='function') || hasPermission('quote.switch_brand');
  if(canSwitch){
    if(sel) sel.style.display='';
    if(locked) locked.style.display='none';
    if(note) note.style.display='';
  } else {
    if(sel) sel.style.display='none';
    if(note) note.style.display='none';
    if(locked){
      var dccName=(DB.settings.dccBrand && DB.settings.dccBrand.cname) || 'DCC';
      locked.textContent='Issued under: ' + (val==='DCC' ? dccName : 'TCSS');
      locked.style.display='';
    }
  }
}
window._brandPickerGateFor=_brandPickerGateFor;

// r522 (Joe 12/17): the company a work order or invoice is issued under is decided by where it came from and never
// changes afterward — quote/customer → work order → invoice ("womb to tomb"). This shows it as a read-only label with
// the reason, for everyone; the hidden select still holds the value the save reads. brandVal null = not decided yet.
function _brandLockFor(prefix, brandVal, why){
  var row=document.getElementById(prefix+'-brand-row');
  var sel=document.getElementById(prefix+'-brand');
  var locked=document.getElementById(prefix+'-brand-locked');
  var note=document.getElementById(prefix+'-brand-note');
  if(sel){ sel.value=(brandVal==='DCC')?'DCC':'TCSS'; sel.style.display='none'; }
  var dccOn=!!(DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname);
  var chip=document.getElementById(prefix+'-co-chip');   // r523 (Joe 12/17): work order shows it up by its number
  if(!dccOn){ if(row) row.style.display='none'; if(chip) chip.style.display='none'; return; }
  if(chip){
    if(row) row.style.display='none';
    var _dn=(DB.settings.dccBrand && DB.settings.dccBrand.cname) || 'DCC';
    chip.textContent = brandVal ? ('Issued under ' + (brandVal==='DCC' ? _dn : 'TCSS')) : 'Issued under: set by the customer';
    chip.title = why || '';
    chip.style.display = '';
    return;
  }
  if(row) row.style.display='';
  if(locked){
    var dccName=(DB.settings.dccBrand && DB.settings.dccBrand.cname) || 'DCC';
    locked.textContent = brandVal ? ('Issued under: ' + (brandVal==='DCC' ? dccName : 'TCSS')) : 'Issued under: set by the customer';
    locked.style.display='';
  }
  if(note){ note.textContent = why || ''; note.style.display = why ? '' : 'none'; }
}
window._brandLockFor=_brandLockFor;

// (r214) Resolve the brand an invoice should INHERIT when opened, in priority order:
// saved invoice's own brand → source WORK ORDER brand → source QUOTE brand → TCSS (r411: WO before quote).
// TCSS is the final fallback (not the user default) so legacy brandless invoices never silently flip.
function _resolveInvoiceBrand(ctx){
  ctx=ctx||{};
  var inv=ctx.invId?(DB.invoices||[]).find(function(i){return i.id===ctx.invId;}):null;
  // r522: an invoice that already exists keeps the company it was made under — never re-derived from its work order
  // (INV-13006 went out as TCSS; its work order WO-1018 is marked DCC). Older invoices with no company = TCSS.
  if(inv) return inv.brand==='DCC'?'DCC':'TCSS';
  // r411: the WORK ORDER's own letterhead comes before the quote's — it is the closer source (Joe: a DCC work order's
  // invoice starts on DCC). A WO made from a quote already carries the quote's letterhead (r410); a brandless (older) WO
  // falls through to its quote.
  var wo=ctx.woId?(DB.workOrders||[]).find(function(x){return x.id===ctx.woId;}):null;
  if(wo && wo.brand) return wo.brand==='DCC'?'DCC':'TCSS';
  var q=ctx.quoteId?(DB.quotes||[]).find(function(x){return x.id===ctx.quoteId;}):null;
  if(q && q.brand) return q.brand==='DCC'?'DCC':'TCSS';
  var cu=ctx.customerId?(DB.customers||[]).find(function(c){return String(c.id)===String(ctx.customerId);}):null;   // r522
  if(cu && (cu.ownerCo==='DCC'||cu.ownerCo==='TCSS')) return cu.ownerCo;
  return 'TCSS';
}
window._resolveInvoiceBrand=_resolveInvoiceBrand;

// (r216) Resolve the brand a Purchase Order should inherit: saved PO's own brand → linked WORK ORDER
// brand → TCSS. (POs link to a WO via woId; the WO is the brand carrier.)
function _resolvePOBrand(ctx){
  ctx=ctx||{};
  var po=ctx.poId?(DB.purchaseOrders||[]).find(function(p){return p.id===ctx.poId;}):null;
  if(po && po.brand) return po.brand==='DCC'?'DCC':'TCSS';
  var wo=ctx.woId?(DB.workOrders||[]).find(function(w){return w.id===ctx.woId;}):null;
  if(wo && wo.brand) return wo.brand==='DCC'?'DCC':'TCSS';
  return 'TCSS';
}
window._resolvePOBrand=_resolvePOBrand;

// (r214) Brand of the invoice currently open in the modal. The override picker (#inv-brand) is the
// source of truth: openInvoiceModal/editInvoice pre-set it to _resolveInvoiceBrand (quote→WO→TCSS),
// and a permitted user may flip it. When the picker is absent, fall back to the inheritance chain.
// r657 (Joe 12/24): a counter sale has no work order or quote to decide its company, so a wrong pick can be fixed — only by
// someone with invoice.edit, only until the invoice has been emailed, and every change goes in the audit log. Invoices
// from a work order or quote stay locked (r522).
function invCounterBrandEditable(inv){
  if (!inv || !(inv.type==='counter' || inv.counterSale)) return false;
  if (inv.woId || inv.quoteId) return false;
  if (inv.emailedAt) return false;
  if (!(DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname)) return false;
  return (typeof hasPermission !== 'function') || hasPermission('invoice.edit');
}
window.invCounterBrandEditable = invCounterBrandEditable;
function _invCounterBrandOpen(inv){
  window._invBrandAtOpen = inv ? ((inv.brand==='DCC') ? 'DCC' : 'TCSS') : null;
  if (!invCounterBrandEditable(inv)) return;
  var row=document.getElementById('inv-brand-row'), sel=document.getElementById('inv-brand'), locked=document.getElementById('inv-brand-locked'), note=document.getElementById('inv-brand-note');
  if (row) row.style.display='';
  if (sel) { sel.value = window._invBrandAtOpen; sel.style.display=''; }
  if (locked) locked.style.display='none';
  if (note) { note.textContent='Counter sale: you can change the company until it is emailed. The change is logged.'; note.style.display=''; }
}
window._invCounterBrandOpen = _invCounterBrandOpen;
function _currentInvBrand(){
  function gv(id){ var el=document.getElementById(id); return el?(el.value||'').trim():''; }
  var sel=document.getElementById('inv-brand');
  if(sel && (sel.value==='DCC'||sel.value==='TCSS')) return sel.value;
  return _resolveInvoiceBrand({ invId:gv('inv-existing-id'), quoteId:gv('inv-quote-id'), woId:gv('inv-wo-id') });
}
window._currentInvBrand=_currentInvBrand;

// r319: switching an invoice TCSS↔DCC re-prices its labor lines the same way a quote does — a Labor line at a
// STANDARD rate moves to the new brand's Standard rate (description "@ $x/hr" and the notes follow); a custom
// rate (overtime, negotiated, hand-typed) is left alone. Totals refresh immediately; nothing saves until Save.
function onInvBrandChange(){
  if (typeof companyLaborRate!=='function') return;
  var brand = _currentInvBrand();
  var nr = companyLaborRate(brand,'Standard');
  var n = 0;
  (_invItems||[]).forEach(function(li){
    if (!li || li.isComment || String(li.cat||'').toLowerCase()!=='labor') return;
    var cur = parseFloat(li.unitPrice!=null && li.unitPrice!=='' ? li.unitPrice : li.mc);
    if (!_isStdLaborRate(cur) || Math.abs(cur-nr)<0.005) return;
    li.unitPrice = nr; li.mc = nr;
    li.desc = _repriceRateText(li.desc, nr);
    n++;
  });
  if (n) {
    var notes = document.getElementById('inv-notes');
    if (notes) notes.value = _repriceRateText(notes.value, nr);
  }
  if (typeof renderInvItemsEditor==='function') renderInvItemsEditor();
  if (typeof refreshInvTotals==='function') refreshInvTotals();
  if (n && typeof showToast==='function') showToast('Labor re-priced to $'+_fmtRate(nr)+'/hr ('+brand+' standard) on '+n+' line'+(n!==1?'s':''),'info',3500);
}
window.onInvBrandChange=onInvBrandChange;

// ── Email Invoice via Mailgun ─────────────────────────────────────────────────
// r318 — NO BLIND INVOICE EMAIL. "📧 Email Invoice" now opens a Review & Send screen (same pattern as the
// proposal's modal-email-quote): From, To, CC, Subject, the attached PDF's name, and a live preview of the
// exact invoice that goes out. Nothing is sent until the user presses Send Invoice.
//   _invEmailBuild()        builds the invoice HTML/brand/number from the editor form (layout unchanged)
//   emailInvoiceDirect()    opens the review (builds ONCE and stores it in _invEmailParts)
//   sendInvoiceConfirmed()  renders the PDF from THAT stored HTML and sends to To + CC with the edited subject
var _invEmailParts = null;
// r515 (Dawn 12/17): what the CUSTOMER sees on an invoice — the hourly rate is already in the Rate / Unit Price
// column, so " @ $95/hr" is not repeated in a line's description, and the auto "Labor: 2.50 hrs @ $95/hr" note line
// (internal) is left off. Stored invoices are not changed — this only cleans what is shown, printed and emailed.
function _invCustDesc(d){ return String(d == null ? '' : d).replace(/\s*@\s*\$\s*[\d,]+(?:\.\d+)?\s*\/\s*hr\b/gi, ''); }
function _invCustNotes(n){
  // r541: stored notes often break lines with <br> (INV-13023) — split on those too, or the labor line slips through
  var _s = String(n == null ? '' : n).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p)>/gi, '\n').replace(/<(div|p)(\s[^>]*)?>/gi, '');
  return _s.split(/\r?\n/).filter(function(line){
    return !/^\s*Labor:\s*[\d.]+\s*hrs?\s*(@|×|x)\s*\$\s*[\d,.]+\s*\/\s*hr\b/i.test(line.replace(/<[^>]*>/g, ''));
  }).join('\n').replace(/^\s+/, '');
}
// r541 (Joe 12/18: "the same whether print preview, email, or PDF"): ONE invoice file. Preview, Print, the list's print
// icon, the email review and the emailed attachment all show THIS PDF, drawn at true size (816 px Letter page, 48 px side
// margins = the design-C template). The PDF draws Page x of y on every page and the Remit line + "Thank you for your
// business." at the bottom of the last page. Plan: claude/MAP-r541-one-invoice-file-everywhere-2026-12-18.md
function _invCoRemit(inv){
  var co = _brandFor({ brand: (inv && inv.brand) || (typeof _currentInvBrand==='function' ? _currentInvBrand() : '') });
  var remit = co._isDCC ? (co.cemail || mailCfg().billing) : ((DB.settings&&DB.settings.billingEmail) || co.cemail || mailCfg().billing);   // r360
  return { co: co, remitEmail: remit };
}
function _invRemitText(inv, co){
  var parts = [String(co.cname||'').trim(), String(co.caddr||'').trim()].filter(Boolean);
  return (parts.length ? 'Remit to: ' + parts.join(' \u00b7 ') + ' \u00b7 ' : '') + 'Please include ' + (inv.num || 'the invoice number') + ' with your payment.';
}
async function _invEnsurePdfLibs(){
  if (typeof html2canvas === 'undefined') await new Promise(function(res,rej){ var s=document.createElement('script'); s.src='https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'; s.onload=res; s.onerror=rej; document.head.appendChild(s); });
  if (typeof window.jspdf === 'undefined') await new Promise(function(res,rej){ var s=document.createElement('script'); s.src='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'; s.onload=res; s.onerror=rej; document.head.appendChild(s); });
}
async function invRenderPdf(inv, opts){
  opts = opts || {};
  var cr = opts.co ? { co: opts.co, remitEmail: opts.remitEmail } : _invCoRemit(inv);
  await _invEnsurePdfLibs();
  var div = document.createElement('div');
  div.style.cssText = 'position:fixed;left:-9999px;top:0;width:816px;box-sizing:border-box;padding:0 48px 28px;background:#fff';   // r542: 28 px under the content — the last Work Performed line was clipped (INV-13023)
  div.innerHTML = invDocHTML(inv, cr.co, { remitEmail: cr.remitEmail, payments: opts.payments, pdf: true });
  document.body.appendChild(div);
  // r545 (measured live 12/18 2:20 AM through Email Invoice on prod): the logo <img> was still loading when the invoice was
  // drawn (complete:false, naturalWidth 0 → no logo in the emailed PDF; Joe's INV-13023 test). Wait for every image (max 4 s).
  try {
    await Promise.race([
      Promise.all(Array.prototype.map.call(div.querySelectorAll('img'), function(im){
        if (im.decode) return im.decode().catch(function(){});
        return im.complete ? null : new Promise(function(r){ im.onload = im.onerror = r; });
      })),
      new Promise(function(r){ setTimeout(r, 4000); })
    ]);
  } catch(_img){}
  try {
    return await _pdfFromDiv(div, { blocks:_PB_INV_BLOCKS, heads:'', skipInside:'', repeatHeads:true, invoiceFooter:true, browserDraw:true, format:'letter',
      mt:34, mb:72, sideMargin:48, remit:_invRemitText(inv, cr.co),
      footer: String((inv.num||'') + ((inv.billName || (inv.job && inv.job.customer)) ? ' \u00b7 ' + (inv.billName || inv.job.customer) : '')) });
  } finally { if (div.parentNode) div.parentNode.removeChild(div); }
}
// Opens the invoice PDF in a new tab (opened right away so the browser doesn't block it; the file fills in a moment later).
async function invOpenPdf(inv, opts){
  var win = window.open('', '_blank');
  try { if (win) win.document.write('<p style="font-family:Arial,sans-serif;color:#555;padding:24px">Preparing invoice ' + escHtml(inv.num||'') + '\u2026</p>'); } catch(_w){}
  try {
    var pdf = await invRenderPdf(inv, opts);
    var url = URL.createObjectURL(pdf.output('blob'));
    if (win) win.location.href = url; else window.open(url, '_blank');
  } catch(e) {
    try { if (win) win.close(); } catch(_c){}
    showToast('Could not build the invoice PDF: ' + (e && e.message || e), 'error', 6000);
  }
}
function _invEmailNoteHTML(inv, co, remitEmail, pays){
  // r545 (Joe 12/18 2:19 AM: the r544 box "doesn't look like the quality we're after"): a clean invoice email in the
  // common pattern — logo + "Invoice" header, the amount due large, a short line that the PDF is attached, a tidy details
  // block, then remit + contact in a quiet footer. Table-based + inline styles only (email clients). No hardwired company values.
  inv = inv || {}; co = co || {};
  function e(x){ return String(x==null?'':x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function m(n){ n = Number(n)||0; return (n<0?'\u2212':'')+'$'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
  var paid = (pays||[]).reduce(function(a,p){ return a + (parseFloat(p.amount)||0); }, 0);
  var due = Math.round(((Number(inv.total)||0) - paid) * 100) / 100;
  var INK = '#1b3a63', MUTED = '#5b6575', SOFT = '#f4f6f9', LINE = '#e3e7ee', TXT = '#1a202c', FONT = 'Arial,Helvetica,sans-serif';
  var dueTxt = (typeof _invDueDisplay === 'function') ? _invDueDisplay(inv) : '';
  var dateTxt = inv.date ? (typeof _invDateUS==='function' ? _invDateUS(inv.date) : inv.date) : '';
  var logo = co.logoDataUrl ? '<img src="'+co.logoDataUrl+'" alt="'+e(co.cname||'')+'" style="display:block;max-height:40px;max-width:210px;width:auto;height:auto;border:0">'
                            : '<span style="font-size:18px;font-weight:800;color:'+TXT+'">'+e(co.cname||'')+'</span>';
  var det = function(l, v){ return '<tr><td style="padding:9px 0;font-size:13px;color:'+MUTED+';border-top:1px solid '+LINE+'">'+l+'</td><td style="padding:9px 0;font-size:13px;color:'+TXT+';text-align:right;border-top:1px solid '+LINE+'">'+v+'</td></tr>'; };
  var remit = [String(co.cname||'').trim(), String(co.caddr||'').trim()].filter(Boolean).map(e).join('<br>');
  var contact = [co.cphone ? e(co.cphone) : '', remitEmail ? '<a href="mailto:'+e(remitEmail)+'" style="color:'+INK+';text-decoration:none">'+e(remitEmail)+'</a>' : ''].filter(Boolean).join(' &nbsp;&middot;&nbsp; ');
  return '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:'+SOFT+';font-family:'+FONT+'"><tr><td align="center" style="padding:28px 12px">'
    + '<table width="560" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:560px;background:#ffffff;border:1px solid '+LINE+';border-radius:8px">'
      // header: logo | INVOICE + number
      + '<tr><td style="padding:24px 28px 18px;border-bottom:3px solid '+INK+'"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>'
        + '<td style="vertical-align:middle">'+logo+'</td>'
        + '<td style="vertical-align:middle;text-align:right"><div style="font-size:12px;font-weight:700;letter-spacing:2px;color:'+INK+'">INVOICE</div><div style="font-size:14px;font-weight:700;color:'+TXT+';margin-top:2px">'+e(inv.num||'')+'</div></td>'
      + '</tr></table></td></tr>'
      // amount due, large
      + '<tr><td style="padding:26px 28px 6px;text-align:center">'
        + '<div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:'+MUTED+'">Amount due</div>'
        + '<div style="font-size:32px;font-weight:800;color:'+INK+';margin:6px 0 4px">'+m(due)+'</div>'
        + (dueTxt ? '<div style="font-size:13px;color:'+MUTED+'">'+(/receipt/i.test(dueTxt) ? e(dueTxt) : 'Due '+e(dueTxt))+'</div>' : '')
      + '</td></tr>'
      // message
      + '<tr><td style="padding:18px 28px 6px;font-size:14px;line-height:1.6;color:'+TXT+'">Hello,<br>Thank you for your business. Your invoice is attached as a PDF.</td></tr>'
      // details
      + '<tr><td style="padding:10px 28px 4px"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">'
        + det('Invoice #', '<b>'+e(inv.num||'')+'</b>') + (dateTxt ? det('Invoice date', e(dateTxt)) : '') + (inv.billName ? det('Billed to', e(inv.billName)) : '')
        + '<tr><td colspan="2" style="border-top:1px solid '+LINE+';font-size:0;line-height:0">&nbsp;</td></tr>'
      + '</table></td></tr>'
      // remit
      + (remit ? '<tr><td style="padding:14px 28px 4px"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:'+SOFT+';border-radius:6px"><tr><td style="padding:12px 14px;font-size:13px;line-height:1.5;color:'+TXT+'">'
          + '<div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:'+MUTED+';margin-bottom:4px">Remit payment to</div>'+remit
          + '<div style="color:'+MUTED+';margin-top:6px">Please include '+e(inv.num||'the invoice number')+' with your payment.</div></td></tr></table></td></tr>' : '')
      // footer
      + '<tr><td style="padding:18px 28px 24px;font-size:12px;line-height:1.6;color:'+MUTED+';text-align:center">Questions? Just reply to this email'+(contact ? '<br>'+contact : '')+'</td></tr>'
    + '</table></td></tr></table>';
}
function _invEmailBuild() {
  // r314: the Bill To block shows the CUSTOMER's billing email (the invoice field) — never the address typed
  // into the review's To box, which is only where to SEND it (e.g. an office copy).
  var _billEmailShown = (document.getElementById('inv-bill-email')||{}).value||'';
  // (r187) DCC brand: a DCC-flagged invoice emails as DCC (name/address/phone/remit email/sender).
  var co = _brandFor({ brand: _currentInvBrand() });
  // Emailed invoice remit/contact uses the Billing/Invoicing email (Settings) for TCSS; DCC keeps its own.
  var _remitEmail = co._isDCC ? (co.cemail || mailCfg().billing) : ((DB.settings&&DB.settings.billingEmail) || co.cemail || mailCfg().billing);   // r360
  // r517: the SAME layout as Preview / Print (invDocHTML) from the same form fields (buildInvoiceData) — the real
  // terms + due date (was always "Upon receipt") and payments taken off (was the full total).
  var inv = buildInvoiceData();
  inv.billEmail = _billEmailShown;
  if (!inv.woNum) { var _ex = (DB.invoices||[]).find(function(i){ return i.id === inv.id; }); if (_ex && _ex.woNum) inv.woNum = _ex.woNum; }
  var _pays = (DB.invoicePayments||[]).filter(function(p){ return p && p.invoiceId === inv.id; });
  var _paid = _pays.reduce(function(a,p){ return a + (parseFloat(p.amount)||0); }, 0);
  // r544 (Joe 12/18 2 AM, "whatever you think"): the email MESSAGE is a short note — the attached PDF is the one copy of
  // the invoice. (The message used to redraw the whole invoice with no page bottom, so Remit sat right under the notes and
  // it never matched the PDF.) Company details come only from the invoice's letterhead (no hardwired values).
  var invoiceHTML = _invEmailNoteHTML(inv, co, _remitEmail, _pays);
  var pdfHTML = '<div style="background:#ffffff;padding:20px 45px 32px">' + invDocHTML(inv, co, { remitEmail: _remitEmail, payments: _pays, pdf: true }) + '</div>';   // r521: template margins on Letter
  var _coInvS0 = (typeof coLabel==='function' ? coLabel() : '');
  var _brandShort = co._isDCC ? (co.cabbr || co.cname || 'DCC') : (_coInvS0 || 'Invoice');
  return { invoiceHTML: invoiceHTML, pdfHTML: pdfHTML, co: co, invNum: inv.num, billName: inv.billName, billEmail: _billEmailShown, inv: inv, pays: _pays,
           remitEmail: _remitEmail, grandTotal: Math.round((inv.total - _paid)*100)/100, pdfName: (_brandShort||'Invoice')+'-'+inv.num+'.pdf' };
}

// Who the invoice goes to by default: the invoice's billing email → the customer's invoicing email → the
// customer's main email. Blank when none is on file (the user types it in the review — no more prompt()).
function _invEmailDefaultTo(billName, billEmail){
  if (billEmail && String(billEmail).trim()) return String(billEmail).trim();
  var _exId = ((document.getElementById('inv-existing-id')||{}).value||'').trim();
  var _exInv = _exId && (DB.invoices||[]).find(function(i){ return i.id===_exId; });
  var cid = _exInv && _exInv.customerId;
  var c = (cid && (DB.customers||[]).find(function(x){ return x.id===cid; }))
       || (DB.customers||[]).find(function(x){ return (x.name||'').toLowerCase()===(billName||'').toLowerCase(); });
  return c ? String(c.invoicingEmail || c.email || '').trim() : '';
}

// r418 (Addendum 4 rule 92): invoice buttons follow the central matrix; the database enforces the same keys.
function _invCan(k) { return typeof hasPermission !== 'function' || hasPermission(k); }
function _invApplyEditorPerms() {
  var m = document.getElementById('modal-invoice'); if (!m) return;
  var can = _invCan('invoice.edit');
  m.querySelectorAll('[onclick*="saveInvoiceOnly"],[onclick*="saveAndPrintInvoice"],[onclick*="emailInvoiceDirect"]').forEach(function(b){ b.style.display = can ? '' : 'none'; });
  var note = document.getElementById('inv-viewonly-note');
  if (!can && !note) {
    var src = document.getElementById('inv-source-chain');
    if (src) { note = document.createElement('div'); note.id = 'inv-viewonly-note'; note.style.cssText = 'font-size:12px;color:#8d6e63;margin-top:4px'; note.textContent = 'ℹ View only — you can preview this invoice; changes are made by the office.'; src.parentNode.appendChild(note); }
  } else if (can && note) note.remove();
  _invEditorButtons();
}
// r649 (Dawn 12/23: "no option for draft — goes straight to an invoice"): the buttons say what they do. While the invoice
// is a draft (or new), Save keeps it a draft; Print and Email send it (Print marks the WO mailed, Email by e-mail).
function _invEditorButtons() {
  var m = document.getElementById('modal-invoice'); if (!m) return;
  var exId = (document.getElementById('inv-existing-id')||{}).value || '';
  var inv = exId ? (DB.invoices||[]).find(function(i){ return i.id===exId; }) : null;
  var isDraft = !inv || !inv.status || inv.status === 'draft';
  m.querySelectorAll('.inv-btn-save').forEach(function(b){
    b.textContent = isDraft ? '💾 Save draft' : '💾 Save';
    b.title = isDraft ? 'Saves your changes and keeps it a draft — nothing is sent' : 'Saves your changes';
  });
  m.querySelectorAll('.inv-btn-print').forEach(function(b){
    b.textContent = isDraft ? '🖨 Print & mark sent' : '🖨 Print';
    b.title = isDraft ? 'Saves the invoice, opens it to print, and marks it sent' : 'Opens the invoice to print';
  });
}

async function emailInvoiceDirect() {
  if (typeof _invCan==='function' && !_invCan('invoice.edit')) { showToast('You do not have permission to send invoices','error',4000); return; }
  if (typeof _invZeroOk==='function' && !(await _invZeroOk('Email'))) return;   // r652
  var s = DB.settings||{};
  if (typeof mailKeySet==='function' && !mailKeySet()) { showToast('Email sending key not set — go to Settings → Email sending','error',4000); return; }   // r497
  var modal = document.getElementById('modal-email-invoice');
  if (!modal) { showToast('Email dialog missing','error'); return; }
  var parts;
  try { parts = _invEmailBuild(); } catch(e) { showToast('Could not build the invoice: '+e.message,'error',5000); return; }
  _invEmailParts = parts;
  var co = parts.co;
  var _mgFromRaw = mailCfg().from;   // r360: from Settings only
  var _mgAddr = mailCfg().fromAddr;
  var fromShown = co._isDCC ? ((co.cname||'DCC')+' <'+_mgAddr+'>' + (parts.remitEmail ? '  ·  Reply-To: '+parts.remitEmail : '')) : _mgFromRaw;
  function sv(id,v){ var el=document.getElementById(id); if(el) el.value=v; }
  var fromEl=document.getElementById('ei-from'); if(fromEl) fromEl.textContent = fromShown;
  sv('ei-to', _invEmailDefaultTo(parts.billName, parts.billEmail));
  sv('ei-cc', '');
  var _bccRow = document.getElementById('ei-bcc-row');   // r515: BCC with your own copy filled in
  if (_bccRow && typeof bccRowHTML === 'function') { _bccRow.innerHTML = bccRowHTML('ei-bcc'); try { if (typeof attachEmailLookup === 'function') attachEmailLookup(document.getElementById('ei-bcc')); } catch(e){} }
  sv('ei-subject', 'Invoice '+parts.invNum+' from '+(co.cname||(typeof coFullName==='function'?coFullName():'')||'us'));
  var an=document.getElementById('ei-attach-name'); if(an) an.textContent = parts.pdfName;
  var frame=document.getElementById('ei-preview');
  // r541: the review shows the ATTACHED invoice file itself (the same PDF as Preview / Print) — Send attaches this exact file
  var btn=document.getElementById('ei-send-btn'); if(btn){ btn.disabled=true; btn.textContent='Preparing the PDF…'; }
  if (frame) { try { frame.removeAttribute('src'); frame.srcdoc = '<p style="font-family:Arial,sans-serif;color:#555;padding:20px">Preparing the invoice PDF…</p>'; } catch(e){} }
  parts.pdfBlob = null;
  if (typeof invRenderPdf !== 'function' || !parts.inv) {   // no PDF builder here → show the invoice as before
    if (frame) { try { frame.srcdoc = '<html><body style="margin:0;padding:14px;background:#eef1f5">'+parts.invoiceHTML+'</body></html>'; } catch(e){} }
    if (btn) { btn.disabled = false; btn.textContent = 'Send Invoice'; }
  } else invRenderPdf(parts.inv, { co: parts.co, remitEmail: parts.remitEmail, payments: parts.pays }).then(function(pdf){
    if (_invEmailParts !== parts) return;
    parts.pdfBlob = pdf.output('blob');
    if (frame) { try { frame.removeAttribute('srcdoc'); frame.src = URL.createObjectURL(parts.pdfBlob); } catch(e){} }
    if (btn) { btn.disabled = false; btn.textContent = 'Send Invoice'; }
  }).catch(function(e){
    if (btn) { btn.disabled = false; btn.textContent = 'Send Invoice'; }
    if (frame) { try { frame.srcdoc = '<html><body style="margin:0;padding:14px;background:#eef1f5">'+parts.invoiceHTML+'</body></html>'; } catch(_f){} }
    showToast('Could not build the PDF preview: ' + (e && e.message || e), 'error', 6000);
  });
  modal.style.display = 'flex';
  setTimeout(function(){ var t=document.getElementById('ei-to'); if(t && !t.value) t.focus(); }, 50);
}
function closeEmailInvoiceModal(){ var m=document.getElementById('modal-email-invoice'); if(m) m.style.display='none'; }

async function sendInvoiceConfirmed() {
  var parts = _invEmailParts;
  if (!parts) { showToast('Open the invoice email again','error'); return; }
  var s = DB.settings||{};
  if (typeof mailKeySet==='function' && !mailKeySet()) { showToast('Email sending key not set — go to Settings → Email sending','error',4000); return; }   // r497
  var toList = _parseEmails((document.getElementById('ei-to')||{}).value);
  var ccList = _parseEmails((document.getElementById('ei-cc')||{}).value);
  var bccList = _parseEmails((document.getElementById('ei-bcc')||{}).value);   // r515: was used below but never defined — Send did nothing since r461
  var subject = ((document.getElementById('ei-subject')||{}).value||'').trim();
  if (!toList.length) { showToast('Add at least one recipient','error'); return; }
  var bad = toList.concat(ccList, bccList).filter(function(e){ return !_validEmail(e); });
  if (bad.length) { showToast('Invalid email: '+bad[0],'error',4000); return; }
  if (!subject) { showToast('Add a subject','error'); return; }
  if (typeof confirmRecipients === 'function') {   // r358: typo check before sending
    var _rcI = await confirmRecipients(toList, ccList, bccList); if (!_rcI) return;
    toList = _rcI.to; ccList = _rcI.cc; bccList = _rcI.bcc || bccList;
    var _eiT = document.getElementById('ei-to'), _eiC = document.getElementById('ei-cc'), _eiB = document.getElementById('ei-bcc');
    if (_eiT) _eiT.value = toList.join(', '); if (_eiC) _eiC.value = ccList.join(', '); if (_eiB) _eiB.value = bccList.join(', ');
  }
  var invoiceHTML = parts.invoiceHTML, co = parts.co, invNum = parts.invNum, _remitEmail = parts.remitEmail;
  var toEmail = toList.join(',');
  var sendBtn = document.getElementById('ei-send-btn');
  if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Sending...'; }
  showToast('Generating PDF and sending...','info',4000);

  try {
    // r541: attach the exact file the review showed (built again only if it wasn't ready)
    var pdfBlob = parts.pdfBlob || (await invRenderPdf(parts.inv, { co: parts.co, remitEmail: parts.remitEmail, payments: parts.pays })).output('blob');

    var pdfName = parts.pdfName;   // r318: the same name the review screen showed

    // Send via Mailgun with PDF attachment.
    // r360: the sending domain + FROM address come from Settings → Integrations → Email sending (mailCfg()).
    var fd = new FormData();
    // (r187) DCC invoice: show DCC as the sender NAME + Reply-To DCC, but keep the verified Mailgun
    // sending ADDRESS (DCC has no verified sending domain yet — swapping the address would fail delivery).
    var _mcI = mailCfg(); if (_mcI.missing) { showToast(_mcI.missing,'error',6000); if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Send Invoice'; } return; }   // r360
    var _mgFromRaw = _mcI.from;
    if (co._isDCC) {
      var _mgAddr = _mcI.fromAddr;
      fd.append('from', (co.cname||'DCC')+' <'+_mgAddr+'>');
      if (_remitEmail) fd.append('h:Reply-To', _remitEmail);
    } else {
      fd.append('from', _mgFromRaw);
    }
    fd.append('to', toEmail);
    if (bccList.length) fd.append('bcc', bccList.join(','));   // r515
    if (ccList.length) fd.append('cc', ccList.join(','));
    fd.append('subject', subject);   // r318: the subject as reviewed/edited
    // (r190/r191) Brand logo in the EMAIL body: a raw data: URL is blocked by Gmail/Outlook, so swap it
    // to a CID attachment (the PDF above keeps the data-URL version, which html2canvas renders fine).
    // Applies to ANY brand whose logo is a data URL (TCSS or DCC). Content-type is sniffed from the bytes
    // (an OS can mislabel a PNG as jpeg — see r189).
    var _emailInvoiceHTML = invoiceHTML;
    if (typeof _emailSizeImgs==='function') _emailInvoiceHTML = await _emailSizeImgs(_emailInvoiceHTML);   // r344: Outlook ignores CSS max-size on images
    if (co.logoDataUrl && /^data:/.test(co.logoDataUrl) && _emailInvoiceHTML.indexOf(co.logoDataUrl) >= 0) {
      try {
        var _ilBlob = await (await fetch(co.logoDataUrl)).blob();
        var _ilMime = (typeof _imgMimeFromDataUrl==='function') ? _imgMimeFromDataUrl(co.logoDataUrl) : (_ilBlob.type || 'image/png');
        _emailInvoiceHTML = _emailInvoiceHTML.split(co.logoDataUrl).join('cid:invlogo');
        fd.append('inline', new File([_ilBlob], 'invlogo', { type: _ilMime }));
      } catch(_ilErr){ console.warn('[Email Invoice] brand logo CID embed failed; leaving data URL', _ilErr); }
    }
    fd.append('html', _emailInvoiceHTML);
    fd.append('attachment', new File([pdfBlob], pdfName, {type:'application/pdf'}));
    // Email tracking: turn on open tracking and tag this message with the ProBid record so
    // Mailgun's delivered/opened/failed webhook (mailgun-events) reports status back to this invoice.
    fd.append('o:tracking','yes');
    fd.append('o:tracking-opens','yes');
    fd.append('v:probid_type','invoice');
    var _invRecT = (DB.invoices||[]).find(function(i){ return i.num===invNum; });
    fd.append('v:probid_id', String((_invRecT&&_invRecT.id)||invNum));

    var res = await mgSend(fd, 'invoice');   // r497: through the server (the key never reaches a device)
    var data = await res.json();
    if (res.ok) {
      var _allTo = toList.concat(ccList).join(', ');
      showToast('✅ Invoice emailed to '+_allTo+' with PDF attachment','success',5000);
      var inv2 = (DB.invoices||[]).find(function(i){ return i.num===invNum; });
      if (inv2) {
        inv2.emailedTo=_allTo; inv2.emailedAt=new Date().toISOString();
        // r649: an emailed draft is a sent invoice (prod INV-13024 / INV-13017 were emailed and stayed draft)
        if (!inv2.status || inv2.status === 'draft') inv2.status = 'sent';
        if (typeof _invMarkWOSent==='function') _invMarkWOSent(inv2, null, 'email');
        if (typeof _pushInvoiceToCloud==='function') { try { _pushInvoiceToCloud(inv2); } catch(_pe){} }
        saveDB();
        if (typeof _invEditorButtons==='function') _invEditorButtons();   // r650: the open editor stops saying "Save draft"
      }   // r539
      closeEmailInvoiceModal();
      setTimeout(function(){ if(typeof loadEmailEvents==='function') loadEmailEvents(true); }, 4000);
    } else {
      showToast('Mailgun error: '+(data.message||'Unknown'),'error',6000);
      console.error('[Mailgun]',data);
    }
  } catch(e) {
    showToast('Failed: '+e.message,'error',5000);
    console.error('[Email Invoice]',e);
  } finally {
    if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Send Invoice'; }
  }
}

// ── Email delivery / open status (populated by Mailgun events → email_events table) ──
// Office-facing read of how a sent quote/invoice fared: Sent → Delivered → Opened.
// "Opened" is a soft signal — email privacy features can over- or under-count it.
var _emailEventsCache = null;
var _emailEventsLoadedAt = 0;
var _emailEventsLoading = false;
function _emailKey(type,id){ return String(type)+'|'+String(id); }
async function loadEmailEvents(force){
  if (_emailEventsLoading) return;
  // Re-fetch when forced, or when the cache is older than 20s, so events that arrive
  // after the page loaded (e.g. a quote emailed just now) show without a full reload.
  if (!force && _emailEventsCache && (Date.now()-_emailEventsLoadedAt < 20000)) return;
  if (typeof _sb==='undefined' || !_sb) return;
  _emailEventsLoading = true;
  try {
    var r = await _sb.from('email_events').select('probid_type,probid_id,event,event_at').order('event_at',{ascending:true});
    var map = {};
    ((r && r.data) || []).forEach(function(e){
      var k=_emailKey(e.probid_type,e.probid_id);
      if(!map[k]) map[k]={opens:0,lastOpen:null,delivered:null,failed:null,sent:null};
      if(e.event==='opened'){ map[k].opens++; map[k].lastOpen=e.event_at; }
      else if(e.event==='delivered') map[k].delivered=e.event_at;
      else if(e.event==='accepted') map[k].sent=e.event_at;
      else if(e.event==='failed'||e.event==='rejected'||e.event==='complained') map[k].failed=e.event_at;
    });
    _emailEventsCache = map;
    _emailEventsLoadedAt = Date.now();
  } catch(e){ _emailEventsCache = _emailEventsCache || {}; }
  _emailEventsLoading = false;
  try { if(typeof renderQuotes==='function' && document.getElementById('quotes-tbl')) renderQuotes(); } catch(e){}
}
function _emailFmtTs(t){ try{ var d=new Date(t); return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}); }catch(e){ return ''; } }
function emailStatusBadge(type,id,altId){
  if(id==null && altId==null) return '';
  if(!_emailEventsCache){ loadEmailEvents(); return ''; }
  // A send is tagged with the record's uuid when it has one, else its number — so match either.
  var st=(id!=null?_emailEventsCache[_emailKey(type,id)]:null) || (altId!=null?_emailEventsCache[_emailKey(type,altId)]:null);
  if(!st) return '';
  var base='border-radius:9px;padding:1px 7px;font-size:10px;font-weight:700;white-space:nowrap';
  if(st.failed)   return '<span title="Delivery failed '+_emailFmtTs(st.failed)+'" style="'+base+';background:#fdecea;color:#c62828">✖ Delivery failed</span>';
  if(st.opens>0)  return '<span title="Opened '+st.opens+'×, last '+_emailFmtTs(st.lastOpen)+' — open tracking is approximate" style="'+base+';background:#e8f5e9;color:#2e7d32">👁 Opened'+(st.opens>1?' '+st.opens+'×':'')+'</span>';
  if(st.delivered)return '<span title="Delivered '+_emailFmtTs(st.delivered)+'" style="'+base+';background:#e3f2fd;color:#1565c0">✓ Delivered</span>';
  if(st.sent)     return '<span title="Accepted for delivery '+_emailFmtTs(st.sent)+'" style="'+base+';background:#eceff1;color:#607d8b">✉ Sent</span>';
  return '';
}


// =============================================
// r168: PER-LINE LABOR — single source of truth
// Used by calcTotals (summary), buildPrintHTML (proposal), the editor grid, and quote→WO conversion,
// so every site computes labor the SAME way and the totals can't diverge.
//   Labor $ for a line = qty × ( labor_hours × effectiveRate + flatLabor )
//   effectiveRate = a per-line custom $/hr if set, else the quote standard rate × the line multiplier
//                   (Std 1× / OT 1.5× / OT 2×).
// Material and margin are untouched; labor still passes through (not re-margined), as before.
// =============================================
// r233: a line's BASE rate comes from its labor class. Standard class → the quote's standard rate
// (stdRate passed in, which is brand-aware). A non-Standard class (e.g. Access control) → the brand×class
// table via companyLaborRate. Legacy lines have no class → treated Standard → identical to before.
function qLineBaseRate(item, stdRate){
  var std = parseFloat(stdRate) || 0;
  var cls = (item && item.laborClass) ? item.laborClass : 'Standard';
  if (cls && cls !== 'Standard' && typeof companyLaborRate === 'function'){
    var brand = (typeof _qqBrand === 'function') ? _qqBrand() : 'TCSS';
    var cr = companyLaborRate(brand, cls);
    if (cr != null) return cr;
  }
  return std;
}
function qLineEffRate(item, stdRate){
  var base = qLineBaseRate(item, stdRate);               // r233: class-based base rate
  var m = parseFloat(item && item.laborMult);
  if (isNaN(m)) m = 1;
  if (m === 0){                                           // 0 = "Custom $/hr" mode (dropdown)
    var r = parseFloat(item && item.laborRate);
    return (!isNaN(r) && r > 0) ? r : base;               // custom rate, or fall back to the class base if blank
  }
  if (m <= 0) m = 1;
  return base * m;                                        // base × multiplier (Std 1 / OT 1.5 / 2)
}
function qLinePerUnitLabor(item, stdRate){
  var lh = parseFloat(item && item.lh) || 0;
  var flat = parseFloat(item && item.flatLabor) || 0;    // flat labor $ is PER UNIT (Joe: ×qty)
  return lh * qLineEffRate(item, stdRate) + flat;
}
// r463 (Joe 12/12): show HOW labor sell was reached — "2.00 hrs × $105/hr". When lines use other rates
// (overtime, custom, flat $), say so instead of implying one rate.
function laborRateNote(laborSell, hrs, stdRate){
  hrs = parseFloat(hrs) || 0; laborSell = parseFloat(laborSell) || 0; stdRate = parseFloat(stdRate) || 0;
  if (hrs <= 0 || stdRate <= 0) return '';
  var m = function(n){ return '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: (n % 1 ? 2 : 0), maximumFractionDigits: 2 }); };
  var avg = laborSell / hrs;
  if (Math.abs(avg - stdRate) < 0.01) return hrs.toFixed(2) + ' hrs × ' + m(stdRate) + '/hr';
  return hrs.toFixed(2) + ' hrs · base ' + m(stdRate) + '/hr, mixed rates (avg ' + m(avg) + '/hr)';
}
if (typeof window !== 'undefined') window.laborRateNote = laborRateNote;
// r640: the labor check now runs on EVERY quote (Joe: "whatever I set the standard at, I don't want them to drop below it").
// r638 (Joe 12/22): a quote with NO materials has no margin to measure, so the margin floor doesn't apply. Its labor is checked
// against the company's standard rates instead: standard value = Σ qty × hours × the standard rate for that line's class
// (companyLaborRate — Settings → labor rates per company × class). Flat labor $ has no hourly standard and only adds.
// Actual = labor sell less labor's share of any discount. Below → needs approval (same gate as the floor). The database's
// app_quote_below_floor uses the SAME rule (Addendum 5 rule 204).
function qqLaborCheck(lines, brand, laborSell, discountAmt, sellBeforeTax, materialCost){
  var std = 0;
  (lines || []).forEach(function(it){
    var qty = parseFloat(it && it.qty); if (isNaN(qty)) qty = 0;
    var lh = parseFloat(it && it.lh) || 0;
    if (!qty || !lh) return;
    var r = (typeof companyLaborRate === 'function') ? (parseFloat(companyLaborRate(brand, (it && it.laborClass) || 'Standard')) || 0) : 0;
    std += qty * lh * r;
  });
  std = Math.round(std * 100) / 100;
  laborSell = parseFloat(laborSell) || 0; discountAmt = parseFloat(discountAmt) || 0; sellBeforeTax = parseFloat(sellBeforeTax) || 0;
  var net = laborSell - (sellBeforeTax > 0 ? discountAmt * (laborSell / sellBeforeTax) : 0);
  net = Math.round(net * 100) / 100;
  var noMaterials = !((parseFloat(materialCost) || 0) > 0) && !(lines || []).some(function(it){ return typeof qLineIsFixed === 'function' && qLineIsFixed(it) && (parseFloat(it.fixedSell) || 0) > 0; });   // r644: a fixed-price line is a material sale even with no cost
  return { noMaterials: noMaterials, std: std, net: net, below: std > 0 && net < std - 0.005 };   // r640: every quote, materials or not
}
if (typeof window !== 'undefined') window.qqLaborCheck = qqLaborCheck;
function qLineLabor(item, stdRate){
  var qty = parseFloat(item && item.qty); if (isNaN(qty)) qty = 0;
  return qty * qLinePerUnitLabor(item, stdRate);
}
// r644 (Joe 12/22): a FIXED-PRICE line sells at the unit price typed on it — no margin/markup is added. Its cost is still
// entered, so the quote's real margin shows (and below the floor it needs approval like any quote). ONE rule for every
// place a line's material sell is worked out (line grid, totals, proposal, invoice lines).
function qLineIsFixed(item){ return !!(item && !item.isComment && item.fixedSell != null && item.fixedSell !== '' && !isNaN(parseFloat(item.fixedSell))); }
function qLineMatUnitSell(item, rate, isMarkup){
  if (qLineIsFixed(item)) return Math.max(0, parseFloat(item.fixedSell) || 0);
  var mc = parseFloat(item && item.mc) || 0;
  if (!(mc > 0)) return 0;
  rate = parseFloat(rate) || 0;
  if (isMarkup) return mc * (1 + Math.max(rate, 0));
  return (rate > 0 && rate < 1) ? mc / (1 - rate) : mc;
}
// a fixed line with no cost would read as 100% margin — the real margin is unknown, so it counts as below the floor
function qLinesFixedNoCost(lines){
  return (lines || []).some(function(it){ return qLineIsFixed(it) && (parseFloat(it.fixedSell) || 0) > 0 && (parseFloat(it.qty) || 0) > 0 && !((parseFloat(it.mc) || 0) > 0); });
}
if (typeof window !== 'undefined') { window.qLineMatUnitSell = qLineMatUnitSell; window.qLineIsFixed = qLineIsFixed; window.qLinesFixedNoCost = qLinesFixedNoCost; }

// =============================================
// STAGE 1: calcTotals() — MARGIN-BASED ENGINE
// =============================================
// r610 (story run 12/20): the readiness checks and the Stage card only redrew on typing in some boxes and on save — a quote
// filled from a lead said "Customer Required / Job Name Required" with both filled, and an open quote kept "Draft · not
// ready" (no Send button) after a line was added or the approval arrived. Every real change (calcTotals, not a read) now
// redraws both 300 ms later. The busy flag stops the redraw's own calcTotals from scheduling another one (r541's loop).
function _qqRefreshStatusUI(){
  if (!document.getElementById('qq-stage4-status') && !document.getElementById('qq-check-customer')) return;
  window._qqStatusBusy = true;
  try { if (typeof updateQQStage3UI === 'function') updateQQStage3UI(); if (typeof qqStage4Init === 'function') qqStage4Init(); }
  catch(e){} finally { window._qqStatusBusy = false; }
}
function calcTotals() {
  // STEP 1: Aggregate raw costs from line items
  let totalMaterialCost = 0;
  let totalLaborHours = 0;
  let laborSellAccum = 0;                          // r168: per-line labor (OT / custom rate / flat $), summed
  const _stdRate = getLaborRate();
  let fixedMatCost = 0, fixedMatSell = 0;            // r644: fixed-price lines (sell as typed)
  lineItems.forEach(function(item) {
    const qty = parseFloat(item.qty) || 0;
    totalMaterialCost += (parseFloat(item.mc) || 0) * qty;
    if (qLineIsFixed(item)) { fixedMatCost += (parseFloat(item.mc) || 0) * qty; fixedMatSell += (parseFloat(item.fixedSell) || 0) * qty; }
    totalLaborHours += (parseFloat(item.lh) || 0) * qty;
    laborSellAccum += qLineLabor(item, _stdRate);  // r168: each line's real labor $
  });

  // STEP 2: Labor sell — r168: SUM of each line's labor (hours×effective rate + flat), not
  // totalHours×one rate — otherwise OT/custom/flat lines wouldn't price and the summary would
  // disagree with the line grid.
  const laborRate = _stdRate;
  const laborSell = laborSellAccum;

  // STEP 3: True total cost (V5: equipment rental, V6: per diem/travel)
  const equipCost  = getEquipmentCost();
  const pdCost     = getPerDiemCost();
  const totalCost  = totalMaterialCost + laborSell + equipCost + pdCost;

  // STEP 4: Price the MATERIALS to the target; labor, equipment and per-diem PASS THROUGH at their
  // rate/cost in BOTH modes. Your labor already bills at your hourly rate (it is revenue, not a cost to
  // be re-margined), so the margin/markup applies to materials only — the SAME per-line math the
  // itemized proposal uses, so the summary band, the line items and the subtotal all reconcile.
  //   - Markup mode:  material sell = material cost × (1 + markup%)   [labor/equip/per-diem pass through]
  //   - Margin mode:  material sell = material cost ÷ (1 − margin%)   [labor/equip/per-diem pass through]
  // No-Margin override (quote.bypass) prices everything at cost and suppresses the floor warning.
  // NOTE: this replaced the old margin-mode behavior that grossed the WHOLE bundle (labor included)
  // up by the margin and then buried that labor uplift inside the materials line — which overstated
  // the customer's total. "Margin" here means the margin on materials; labor bills at your rate.
  const isNoMargin = (typeof isNoMarginOn === 'function' && isNoMarginOn());
  const targetRate = isNoMargin ? 0 : getMarginDecimal();
  const isMarkup = !isNoMargin && currentPricingMode() === 'markup';
  let materialSell;
  const _mcPriced = totalMaterialCost - fixedMatCost;   // r644: the margin/markup applies to the non-fixed lines only
  if (isMarkup) {
    materialSell = _mcPriced * (1 + Math.max(targetRate, 0));
  } else if (targetRate >= 0.99) {
    materialSell = _mcPriced * 100;          // cap at 99% margin
  } else if (targetRate <= 0) {
    materialSell = _mcPriced;                // price at cost
  } else {
    materialSell = _mcPriced / (1 - targetRate);
  }
  materialSell += fixedMatSell;              // r644: fixed-price lines at the price typed
  // STEP 5: Sell before tax = marked-up materials + labor (at rate) + equipment + per-diem (pass-through)
  const sellBeforeTax = materialSell + laborSell + equipCost + pdCost;

  // STEP 6: Discount (PRE-TAX), tax, total — discount reduces the taxable base, and everything
  // is snapped to the cent. Discount is either a flat $ or a % of the pre-tax sell.
  const _r2 = function(n){ return Math.round((Number(n)||0)*100)/100; };
  const taxRate = (parseFloat((document.getElementById('qq-tx')||{}).value)||0) / 100;
  const discType = (document.getElementById('qq-disc-type')||{}).value || 'amt';
  const discVal  = parseFloat((document.getElementById('qq-disc')||{}).value)||0;
  let discountAmt = (discType==='pct') ? (sellBeforeTax * (discVal/100)) : discVal;
  if (discountAmt < 0) discountAmt = 0;
  if (discountAmt > sellBeforeTax) discountAmt = sellBeforeTax;   // never drive the total negative
  discountAmt = _r2(discountAmt);
  const taxableBase = _r2(sellBeforeTax - discountAmt);
  const taxAmt = _r2(taxableBase * taxRate);
  const totalSell = _r2(taxableBase + taxAmt);

  // STEP 7: Achieved margin — measured on the MATERIALS, the portion the target actually applies to.
  // Labor / equipment / per-diem pass through at cost/rate and carry no margin, so including them would
  // understate it. A discount is charged proportionally against the materials' share of the sale. With
  // no discount this equals the target (25% target ⇒ 25% achieved), so target and achieved reconcile.
  const _discOnMat = sellBeforeTax > 0 ? discountAmt * (materialSell / sellBeforeTax) : 0;
  const _netMatSell = Math.max(0, materialSell - _discOnMat);
  const achievedMargin = _netMatSell > 0 ? (_netMatSell - totalMaterialCost) / _netMatSell : 0;
  const achievedMarginPct = achievedMargin * 100;

  // STEP 8: Update display
  function setEl(id, val) { const el = document.getElementById(id); if(el) el.textContent = val; }
  setEl('ps-mc', fmt(totalMaterialCost));
  setEl('ps-eq', equipCost > 0 ? fmt(equipCost) : '$0.00');
  setEl('ps-pd', pdCost > 0 ? fmt(pdCost) : '$0.00');
  setEl('ps-lh', (totalLaborHours.toFixed(2)) + ' hrs');
  setEl('ps-ls', fmt(laborSell));
  // r541 (measured live on r540): the approval bar READS the quote (getQData → calcTotals), and calcTotals scheduled the
  // bar again 250 ms later → it looped every ~260 ms for as long as the quote was open, and the revision chip's 1.2 s
  // wait was restarted forever (chip + job line never drew). A read (getQData) no longer schedules the bar or the chip.
  if (!(typeof window !== 'undefined' && window._qqReadDepth > 0)) {
    try { if (typeof qaRenderBar === 'function') { clearTimeout(window._qaBarT); window._qaBarT = setTimeout(qaRenderBar, 250); } } catch(_){}   // r464
    try { if (typeof qrRenderChipSoon === 'function') qrRenderChipSoon(); } catch(_){}   // r466
    try { if (!window._qqStatusBusy) { clearTimeout(window._qqStatusT); window._qqStatusT = setTimeout(_qqRefreshStatusUI, 300); } } catch(_){}   // r610
  }
  try { var _lrn = document.getElementById('ps-ls-rate'); if (_lrn) _lrn.textContent = laborRateNote(laborSell, totalLaborHours, getLaborRate()); } catch(_){}   // r463
  setEl('ps-tc', fmt(totalCost));
  setEl('ps-sbt', fmt(sellBeforeTax));
  setEl('ps-ms', fmt(materialSell));
  setEl('ps-tax', fmt(taxAmt));
  setEl('ps-disc', '-' + fmt(discountAmt));
  setEl('ps-total', fmt(totalSell));
  setEl('qq-stage4-total', fmt(totalSell)); // keep the header "Current quote total" in sync on every recalc
  setEl('ps-margin', pct(achievedMarginPct));

  // V5: equipment warning
  checkEquipWarn(equipCost, totalSell);
  updateEquipTotal();

  // STEP 9: Pricing health
  const env = (document.getElementById('qq-env')||{}).value || 'office';
  const healthEl = document.getElementById('ps-health');
  const readinessEl = document.getElementById('ps-readiness');

  // Environment-adjusted thresholds
  const envThresholds = { office:{healthy:35,watch:25}, mixed:{healthy:38,watch:28}, warehouse:{healthy:30,watch:20}, exterior:{healthy:42,watch:32}, highcplx:{healthy:45,watch:35} };
  const thr = envThresholds[env] || envThresholds.office;

  let health = 'Low', healthClass = 'health-low';
  if (achievedMarginPct >= thr.healthy) { health = 'Healthy'; healthClass = 'health-healthy'; }
  else if (achievedMarginPct >= thr.watch) { health = 'Watch'; healthClass = 'health-watch'; }

  if (healthEl) { healthEl.textContent = 'Pricing Health: ' + health + ' (' + pct(achievedMarginPct) + ')'; healthEl.className = 'health-badge ' + healthClass; }

  // Readiness
  let readiness = 'NOT READY', readClass = 'readiness-notready';
  let hasWarnings = false;

  // Warnings
  const materialBurden = totalMaterialCost > 0 ? materialSell / totalMaterialCost : 0;
  const laborRatio = totalSell > 0 ? laborSell / totalSell : 0;

  // Size-aware "High material markup ratio" warning.
  // For small jobs, high markup is just the math — warn only when the markup is high
  // AND the job is substantial enough that a customer might price-check materials.
  // - Substantial job (>$1k materials, >8 labor hours, markup >3.0x): WARN
  // - Large job (>$5k materials, markup >2.5x): WARN regardless of labor hours
  // - Otherwise: no warning (small jobs naturally have high material markup)
  const burdenWarnSubstantial = totalMaterialCost > 1000 && totalLaborHours > 8 && materialBurden > 3.0;
  const burdenWarnLarge = totalMaterialCost > 5000 && materialBurden > 2.5;
  const showBurdenWarn = burdenWarnSubstantial || burdenWarnLarge;

  function toggleWarn(id, show, critical) {
    const el = document.getElementById(id);
    if (!el) return;
    if (show) { el.classList.add('visible'); if(critical) el.classList.add('critical'); else el.classList.remove('critical'); hasWarnings = true; }
    else { el.classList.remove('visible'); }
  }

  toggleWarn('warn-burden', showBurdenWarn, false);
  toggleWarn('warn-belowcost', materialSell < totalMaterialCost && totalMaterialCost > 0, true);
  toggleWarn('warn-laborlow', laborRatio < 0.25 && totalSell > 0, false);
  toggleWarn('warn-laborhigh', laborRatio > 0.5 && totalSell > 0, false);

  if (health === 'Healthy' && !hasWarnings && lineItems.length > 0) {
    readiness = 'READY'; readClass = 'readiness-ready';
  } else if (health !== 'Low' && lineItems.length > 0) {
    readiness = 'REVIEW'; readClass = 'readiness-review';
  }

  // V5: Margin floor check
  const jobType = (document.getElementById('qq-jt')||{}).value || 'New Construction';
  let belowFloor = false;
  if (isNoMargin) {
    // Intentional at-cost quote — neutralize the margin-health nag and suppress the
    // below-floor warning + approval entirely (it's a recorded, permissioned decision).
    if (healthEl) { healthEl.textContent = 'No Margin — priced at cost'; healthEl.className = 'health-badge health-watch'; }
    var _mfb = document.getElementById('mf-floor-badge');
    if (_mfb) { _mfb.style.display='inline-block'; _mfb.className='margin-floor-badge mf-ok'; _mfb.textContent = 'No Margin — priced at cost' + ((typeof _currentUserName==='function') ? (' (set by '+_currentUserName()+')') : ''); }
    var _mfa = document.getElementById('mf-approval'); if (_mfa) _mfa.classList.remove('visible');
    if (lineItems.length > 0) { readiness = 'READY'; readClass = 'readiness-ready'; }
  } else {
    var _lc = qqLaborCheck(lineItems, (typeof _qqBrand === 'function') ? _qqBrand() : 'TCSS', laborSell, discountAmt, sellBeforeTax, totalMaterialCost);
    window._qqLaborCheck = _lc;
    if (_lc.noMaterials) {   // r638: no materials → the labor rate check, not the margin floor
      belowFloor = _lc.below;
      var _lb = document.getElementById('mf-floor-badge'), _la = document.getElementById('mf-approval');
      var _m2 = function(n){ return '$' + (Math.round(n*100)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); };
      if (_lb) {
        _lb.style.display = 'inline-block';
        if (_lc.std <= 0) { _lb.className = 'margin-floor-badge mf-ok'; _lb.textContent = 'No materials — margin floor doesn\'t apply'; }
        else if (_lc.below) { _lb.className = 'margin-floor-badge mf-warn'; _lb.textContent = '⚠️ Labor below standard rates: ' + _m2(_lc.net) + ' < ' + _m2(_lc.std); }
        else { _lb.className = 'margin-floor-badge mf-ok'; _lb.textContent = '✓ Labor at standard rates (' + _m2(_lc.std) + ' or more)'; }
      }
      if (_la) _la.classList.toggle('visible', !!_lc.below);
    } else {
      var _mBelow = checkMarginFloor(achievedMarginPct, jobType);
      if (!_mBelow && qLinesFixedNoCost(lineItems)) {   // r644: a fixed line with no cost — the real margin is unknown
        _mBelow = true;
        var _fb = document.getElementById('mf-floor-badge');
        if (_fb) { _fb.style.display='inline-block'; _fb.className='margin-floor-badge mf-warn'; _fb.textContent='⚠️ A fixed-price line has no cost — enter its cost'; }
        var _fa = document.getElementById('mf-approval'); if (_fa) _fa.classList.add('visible');
      }
      belowFloor = _mBelow || _lc.below;   // r640: labor below standard needs approval on a quote with materials too
      if (_lc.below) {
        var _lb2 = document.getElementById('mf-floor-badge'), _la2 = document.getElementById('mf-approval');
        var _m3 = function(n){ return '$' + (Math.round(n*100)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); };
        if (_lb2) { _lb2.style.display = 'inline-block'; _lb2.className = 'margin-floor-badge mf-warn'; _lb2.textContent = (_mBelow ? _lb2.textContent + ' · ' : '') + '⚠️ Labor below standard rates: ' + _m3(_lc.net) + ' < ' + _m3(_lc.std); }
        if (_la2) _la2.classList.add('visible');
      }
    }
    // r705: an approved below-floor quote says so (green) and stays READY; a price change after approval says that
    var _qaOk = (belowFloor && typeof qaFloorNote === 'function') ? qaFloorNote(true, totalSell) : false;
    if (!belowFloor && typeof qaFloorNote === 'function') qaFloorNote(false, totalSell);
    if (belowFloor && !_qaOk && readiness === 'READY') { readiness = 'REVIEW'; readClass = 'readiness-review'; }
  }
  window._qqLastTotals = { totalSell: totalSell, discountAmt: discountAmt, achievedMarginPct: achievedMarginPct, hasFixed: fixedMatSell > 0 || lineItems.some(qLineIsFixed), fixedNoCost: qLinesFixedNoCost(lineItems) };   // r644   // r641: the discount note reads it
  if (typeof qqFloorCheck === 'function') { try { qqFloorCheck(); } catch(e){} }   // r638: keep the editor message in step with every change
  if (readinessEl) { readinessEl.textContent = readiness; readinessEl.className = 'readiness-badge ' + readClass; }

  // V6: update lump sum preview
  updateLumpSumPreview();
  // Refresh service contract pricing when total changes
  if (typeof renderSvcTiers === 'function') {
    var svcEn = document.getElementById('svc-enabled');
    if (svcEn && svcEn.checked) renderSvcTiers();
  }

  return { totalMaterialCost, totalLaborHours, laborSell, totalCost, equipCost, pdCost, sellBeforeTax, materialSell, taxAmt, discountAmt, discountType: discType, discountValue: discVal, taxableBase, totalSell, achievedMargin, achievedMarginPct, health, readiness };
}

// ---- QUOTE NUMBER GENERATOR ----
// Server-authoritative (migration _17): the number is allocated atomically by
// next_number() so two devices can never mint the same Q-. The local max is
// passed as the floor so the sequence never dips below a number already present.
async function nextQNum() {
  var floor = _maxNum(DB.quotes, function(q){ return q.num; }, /Q-(\d+)/);
  var n = await allocNumber('quote', floor);
  return 'Q-' + n;
}



// =============================================
// STAGE 3: QUICK QUOTE GUARDRAILS + DRAFT SAFETY
// =============================================
const QQ_DRAFT_KEY = 'tcss_probid_stage3_qq_draft_v1';
try { localStorage.removeItem(QQ_DRAFT_KEY); } catch(e) {}   // r595: throw away any copy an older build left — on EVERY start, not just a fresh sign-in
let _qqDirty = false;
let _qqRestoreLock = false;
let _qqDraftTimer = null;
let _qqWrapped = false;
function qqGetVal(id){ var el=document.getElementById(id); return el ? el.value : ''; }
function qqSetVal(id,val){ var el=document.getElementById(id); if(el) el.value = val==null ? '' : val; }

// Return the full list of QQ form field IDs — used by draft save/restore and clearQQ
// qqFieldIds is defined canonically in reports.js (loaded after this file, so it wins).
// The former copy here had drifted to stale field names (qq-labor-rate/qq-tax-rate/
// qq-discount/qq-margin/qq-notes-hidden) that no longer exist in the DOM. Removed to keep
// a single source of truth — see reports.js:qqFieldIds().

// Reset the Quick Quote form to a completely blank state.
// This was called in multiple places (auth.js, worktracking.js, quotes.js) but
// was never defined, meaning every programmatic "new quote" attempt left the
// previous quote's data in the form — causing customer/contact cross-contamination
// when navigating from a customer profile to a new quote.
// ── Draft resume banner after login ──────────────────────────────────────────
// r594 (Joe 12/19): the "unfinished quote — Resume?" reminders are GONE (banner after sign-in, the "Recover draft" question
// at start-up, and the browser copy behind them). It nagged over and over and never worked well. Leaving a quote now asks
// Stay / Save and Close (r592). This start-up call only throws away a copy left by an older build, so nothing comes back.
function _checkQQDraftOnLogin() {
  try { localStorage.removeItem(QQ_DRAFT_KEY); } catch(e) {}
  return;
  try {
    var raw = localStorage.getItem(QQ_DRAFT_KEY);
    if (!raw) return;
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.savedAt) return;
    // Only show if draft has meaningful content
    var cn = (parsed.fields && parsed.fields['qq-cn']) || '';
    var jn = (parsed.fields && parsed.fields['qq-jn']) || '';
    if (!cn.trim() && !jn.trim() && !(parsed.lineItems||[]).length) return;
    // Format the time
    var savedAt = new Date(parsed.savedAt);
    var timeStr = savedAt.toLocaleString('en-US', { month:'short', day:'numeric', hour:'numeric', minute:'2-digit', hour12:true });
    // Show banner on dashboard
    _showQQResumeBanner(cn || jn || 'Untitled Quote', timeStr);
  } catch(e) {}
}

function _showQQResumeBanner(quoteName, timeStr) {
  var existing = document.getElementById('qq-resume-banner');
  if (existing) existing.remove();
  var banner = document.createElement('div');
  banner.id = 'qq-resume-banner';
  banner.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);background:#1565c0;color:#fff;border-radius:10px;padding:14px 20px;box-shadow:0 4px 20px rgba(0,0,0,.2);z-index:8000;display:flex;align-items:center;gap:14px;max-width:500px;width:90%';
  banner.innerHTML =
    '<div style="font-size:20px">📋</div>'+
    '<div style="flex:1">'+
      '<div style="font-weight:700;font-size:14px">Unfinished quote from '+timeStr+'</div>'+
      '<div style="font-size:12px;opacity:.85;margin-top:2px">"'+escHtml(quoteName)+'" — click Resume to continue where you left off</div>'+
    '</div>'+
    '<button onclick="_resumeQQDraft()" style="background:#fff;color:#1565c0;border:none;border-radius:6px;padding:7px 14px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap">Resume</button>'+
    '<button onclick="document.getElementById(\'qq-resume-banner\').remove();clearQQDraft();" style="background:none;border:none;color:#fff;opacity:.7;font-size:18px;cursor:pointer;padding:0 4px">×</button>';
  document.body.appendChild(banner);
  // Auto-dismiss after 15 seconds — banner disappears but draft is preserved
  setTimeout(function(){ if (banner.parentNode) banner.remove(); }, 15000);
}

function _resumeQQDraft() {
  var banner = document.getElementById('qq-resume-banner');
  if (banner) banner.remove();
  goPage('qq');
  setTimeout(function(){
    if (typeof restoreQQDraft === 'function') restoreQQDraft();
  }, 300);
}

function clearQQ(clearDraft) {
  _autoSaveStubDone = false; // reset so next new quote can auto-save
  clearTimeout(_autoSaveStubTimer);
  try {
    // Clear all standard fields
    // Clear rich text notes editor
    var notesEl = document.getElementById('qq-notes');
    if (notesEl && notesEl.contentEditable === 'true') { notesEl.innerHTML = ''; if(typeof qqNotesUpdatePlaceholder==='function') qqNotesUpdatePlaceholder(); }
    qqFieldIds().forEach(function(id) { qqSetVal(id, ''); });
    // Clear line items, equipment, per diem
    if (typeof lineItems !== 'undefined') { lineItems = []; }
    if (typeof equipmentRows !== 'undefined') { equipmentRows = []; }
    if (typeof perDiemData !== 'undefined') { loadPerDiemData(null); }
    if (typeof renderLineItems === 'function') renderLineItems();
    if (typeof renderEquipRows === 'function') renderEquipRows();
    // Clear contact name display
    var ctEl = document.getElementById('qq-contact-name');
    if (ctEl) { ctEl.value = ''; ctEl.placeholder = 'Contact name'; }
    // Reset dirty state
    if (typeof setQQDirty === 'function') setQQDirty(false, 'New quote');
    // Clear draft if requested
    if (clearDraft && typeof clearQQDraft === 'function') clearQQDraft();
  } catch(e) { console.warn('[clearQQ] error:', e); }
}

function setQQDirty(flag, note){
  if (_qqRestoreLock) return;
  _qqDirty = !!flag;
  var dirtyEl = document.getElementById('qq-sticky-dirty');
  if (dirtyEl) dirtyEl.textContent = _qqDirty ? 'Unsaved Changes' : 'Saved';
  var pill = document.getElementById('qq-stage3-pill');
  var sub = document.getElementById('qq-stage3-sub');
  if (pill) pill.textContent = _qqDirty ? 'Draft In Progress' : 'Quote Stable';
  if (sub && note) sub.textContent = note;
  // Trigger auto-save check whenever form becomes dirty
  if (flag) _scheduleAutoSaveStub();
}

// ── Auto-save stub ────────────────────────────────────────────────────────────
// Persists the quote to the DB as soon as it has REAL scope (a line item or an
// equipment row) together with a customer + job name. Customer + job name ALONE is
// no longer enough: that intermediate state is protected by the leave prompt (Stay / Save and Close, r592 — the local
// draft + resume banner were removed in r594), so we no longer write an
// empty $0 row that would be orphaned in the DB if the entry is later abandoned.
var _autoSaveStubTimer = null;
var _autoSaveStubDone = false; // reset by _resetAutoSaveStub() when the form is cleared

// r103: single, durable source of truth for WHICH quote the editor is currently on.
// The hidden #qq-id / #qq-num inputs get WIPED whenever the Quick Quote view re-renders
// (e.g. a post-sync redraw rebuilds that section's HTML), which made the editor "forget"
// its quote — so the next save INSERTED a brand-new record (duplicate) and the header
// reset to "Quote #---". These module vars survive re-renders; _qqCurrentId()/_qqCurrentNum()
// read "the input OR the remembered value", and _qqSetCurrent() keeps inputs + vars in lockstep.
var _qqActiveQuoteId  = '';
var _qqActiveQuoteNum = '';
function _qqCurrentId(){
  var el = document.getElementById('qq-id');
  return ((el && el.value) || _qqActiveQuoteId || '');
}
function _qqCurrentNum(){
  var el = document.getElementById('qq-num');
  return ((el && el.value) || _qqActiveQuoteNum || '');
}
function _qqSetCurrent(id, num){
  if (id  != null) { _qqActiveQuoteId  = id;  var e = document.getElementById('qq-id');  if (e) e.value = id;  }
  if (num != null) { _qqActiveQuoteNum = num; var n = document.getElementById('qq-num'); if (n) n.value = num; }
}
function _qqClearCurrent(){
  _qqActiveQuoteId = ''; _qqActiveQuoteNum = '';
  var e = document.getElementById('qq-id');  if (e) e.value = '';
  var n = document.getElementById('qq-num'); if (n) n.value = '';
}

// Reset auto-save protection so the NEXT quote can auto-save again. Called from the
// authoritative clearQQ (reports.js) whenever the form is cleared/abandoned. Lives
// here so all auto-save state stays in one module.
function _resetAutoSaveStub() {
  _autoSaveStubDone = false;
  clearTimeout(_autoSaveStubTimer);
  _qqClearCurrent(); // r103: a fresh/abandoned form has no active quote — never adopt the last one's id
}

function _scheduleAutoSaveStub() {
  if (_autoSaveStubDone) return; // already auto-saved this quote
  if (_qqRestoreLock) return;
  clearTimeout(_autoSaveStubTimer);
  _autoSaveStubTimer = setTimeout(function() {
    var cn = (document.getElementById('qq-cn')||{}).value || '';
    var jn = (document.getElementById('qq-jn')||{}).value || '';
    if (!cn.trim() || !jn.trim()) return; // not ready yet
    if (_qqCurrentId()) return; // r103: already has an ID (input OR remembered) — already saved, never re-stub
    // Require real scope before creating a DB row — a line item or an equipment row.
    // Until then the leave prompt protects the work (r594: no local draft) and we avoid orphan $0 quotes.
    var hasItems = (typeof lineItems !== 'undefined' && lineItems && lineItems.length > 0);
    var hasEquip = (typeof equipmentRows !== 'undefined' && equipmentRows && equipmentRows.length > 0);
    if (!hasItems && !hasEquip) return; // nothing real yet — stay a local draft
    if (window.__PB_VIEW_AS) return;   // r645: a View As tab saves nothing — never claim "auto-saved" there
    // Auto-save the quote
    saveQQ();
    _autoSaveStubDone = true;
    showToast('✅ Quote auto-saved — your work is protected', 'success', 3000);
  }, 2000);
}
function qqCollectDraft(){
  var notesEl = document.getElementById('qq-notes');
  var notesHtml = notesEl && notesEl.contentEditable === 'true' ? (notesEl.innerHTML || '') : '';
  return {
    fields: qqFieldIds().reduce(function(acc,id){ acc[id]=qqGetVal(id); return acc; },{}),
    notesHtml: notesHtml,
    lineItems: JSON.parse(JSON.stringify(lineItems||[])),
    equipmentRows: JSON.parse(JSON.stringify(equipmentRows||[])),
    perDiemData: JSON.parse(JSON.stringify(perDiemData||{})),
    toggles: {
      equipmentEnabled: !!((document.getElementById('equipment-enabled')||{}).checked),
      perdiemEnabled: !!((document.getElementById('perdiem-enabled')||{}).checked),
      lumpsumEnabled: !!((document.getElementById('lumpsum-toggle')||{}).checked),
      lumpsumShowItems: !!((document.getElementById('lumpsum-show-items')||{}).checked),
      cqqEnabled: !!((document.getElementById('cqq-enabled')||{}).checked)
    },
    sectionCollapse: (typeof qqSecGetState==='function') ? qqSecGetState() : {}, // r110: remember the fold layout in the local draft too
    savedAt: new Date().toISOString()
  };
}
function saveQQDraft(){
  // r412: only an UNSAVED quote has a draft. A save clears the draft, but a draft save scheduled just before it (350 ms
  // after the last keystroke) used to land afterwards → the next app start asked to "recover" an already-saved quote.
  if (typeof _qqDirty !== 'undefined' && !_qqDirty) return;
  return;   // r594: no browser copy of an unsaved quote any more (it only fed the "Resume?" reminders Joe removed)
}
function scheduleQQDraftSave(){
  if (_qqRestoreLock) return;
  clearTimeout(_qqDraftTimer);
  _qqDraftTimer = setTimeout(function(){ saveQQDraft(); }, 350);
}
function clearQQDraft(){
  clearTimeout(_qqDraftTimer);   // r412: cancel a draft save still waiting to run
  try{ localStorage.removeItem(QQ_DRAFT_KEY); }catch(e){}
}
function qqHasRecoverableDraft(){
  return false;   // r594: never offer to "recover" a quote draft at start-up
  try{
    var raw = localStorage.getItem(QQ_DRAFT_KEY);
    if (!raw) return false;
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.fields) return false;
    return !!((parsed.fields['qq-cn']||'').trim() || (parsed.fields['qq-jn']||'').trim() || (parsed.lineItems||[]).length);
  }catch(e){ return false; }
}
function restoreQQDraft(){
  try{
    var raw = localStorage.getItem(QQ_DRAFT_KEY);
    if (!raw) return false;
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.fields) return false;
    _qqRestoreLock = true;
    qqFieldIds().forEach(function(id){ if (Object.prototype.hasOwnProperty.call(parsed.fields,id)) qqSetVal(id, parsed.fields[id]); });
    // Restore rich text notes
    var notesEl = document.getElementById('qq-notes');
    if (notesEl && notesEl.contentEditable === 'true') {
      notesEl.innerHTML = parsed.notesHtml || '';
      if (typeof qqNotesUpdatePlaceholder === 'function') qqNotesUpdatePlaceholder();
    }
    lineItems = JSON.parse(JSON.stringify(parsed.lineItems||[]));
    lineItems.forEach(function(item){ if(!item._id) item._id = nextLiId(); });
    equipmentRows = JSON.parse(JSON.stringify(parsed.equipmentRows||[]));
    equipmentRows.forEach(function(r){ if(!r._id) r._id = eqSeq++; });
    if (parsed.perDiemData) perDiemData = JSON.parse(JSON.stringify(parsed.perDiemData));
    renderEquipRows();
    loadPerDiemData(parsed.perDiemData || null);
    var t = parsed.toggles || {};
    var eqCb=document.getElementById('equipment-enabled'), eqBody=document.getElementById('equipment-body'), eqLbl=document.getElementById('equipment-toggle-label');
    if(eqCb) eqCb.checked=!!t.equipmentEnabled; if(eqBody) eqBody.classList.toggle('expanded',!!t.equipmentEnabled); if(eqLbl){eqLbl.textContent=t.equipmentEnabled?'YES':'NO'; eqLbl.className='toggle-value-label'+(t.equipmentEnabled?' on':'');}
    var pdCb=document.getElementById('perdiem-enabled'), pdBody=document.getElementById('perdiem-body'), pdLbl=document.getElementById('perdiem-toggle-label');
    if(pdCb) pdCb.checked=!!t.perdiemEnabled; if(pdBody) pdBody.classList.toggle('expanded',!!t.perdiemEnabled); if(pdLbl){pdLbl.textContent=t.perdiemEnabled?'YES':'NO'; pdLbl.className='toggle-value-label'+(t.perdiemEnabled?' on':'');}
    var lsCb=document.getElementById('lumpsum-toggle'), lsBody=document.getElementById('lumpsum-body'), lsLbl=document.getElementById('lumpsum-toggle-label');
    if(lsCb) lsCb.checked=!!t.lumpsumEnabled; if(lsBody) lsBody.classList.toggle('expanded',!!t.lumpsumEnabled); if(lsLbl){lsLbl.textContent=t.lumpsumEnabled?'YES':'NO'; lsLbl.className='toggle-value-label'+(t.lumpsumEnabled?' on':'');}
    var lsItems=document.getElementById('lumpsum-show-items'), lsItemsLbl=document.getElementById('lumpsum-show-items-label');
    if(lsItems) lsItems.checked = t.lumpsumShowItems !== false; if(lsItemsLbl){ lsItemsLbl.textContent=(t.lumpsumShowItems!==false)?'YES':'NO'; lsItemsLbl.className='toggle-value-label'+((t.lumpsumShowItems!==false)?' on':''); }
    var cqqCb=document.getElementById('cqq-enabled'), cqqBody=document.getElementById('cqq-body'), cqqLbl=document.getElementById('cqq-toggle-label');
    if(cqqCb) cqqCb.checked=!!t.cqqEnabled; if(cqqBody) cqqBody.classList.toggle('expanded',!!t.cqqEnabled); if(cqqLbl){cqqLbl.textContent=t.cqqEnabled?'YES':'NO'; cqqLbl.className='toggle-value-label'+(t.cqqEnabled?' on':'');}
    renderLI();
    calcTotals();
    updateLumpSumPreview();
    if (typeof qqSecSetState === 'function') qqSecSetState(parsed.sectionCollapse || {}); // r110: restore the fold layout from the draft
    _qqRestoreLock = false;
    // r103: a resumed draft of an EXISTING quote carries its id/num in the restored fields —
    // seed the durable module vars so a later re-render can't drop the id and duplicate it.
    _qqSetCurrent((document.getElementById('qq-id')||{}).value || '', (document.getElementById('qq-num')||{}).value || '');
    setQQDirty(true, 'Recovered local draft from this browser');
    updateQQStage3UI();
    return true;
  }catch(e){ _qqRestoreLock = false; console.warn('QQ draft restore failed', e); return false; }
}
function qqSetCheck(id, state, label){
  var el=document.getElementById(id); if(!el) return;
  el.className='qq-stage3-check ' + state;
  el.innerHTML='<span class="qq-stage3-dot"></span><span>' + label + '</span>';
}
function validateQQStage3(){
  var cn=(qqGetVal('qq-cn')||'').trim();
  var jn=(qqGetVal('qq-jn')||'').trim();
  var email=(qqGetVal('qq-em')||'').trim();
  var dt=qqGetVal('qq-dt');
  var vu=qqGetVal('qq-vu');
  var totals=calcTotals();
  var dateOk = true;
  if (dt && vu) dateOk = vu >= dt;
  var emailOk = !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  var itemsOk = (lineItems||[]).length > 0;
  var pricingOk = itemsOk && (totals.totalSell||0) > 0 && totals.readiness !== 'NOT READY';
  var score = 0;
  if (cn) score += 20;
  if (jn) score += 20;
  if (itemsOk) score += 20;
  if (dateOk) score += 20;
  if (pricingOk && emailOk) score += 20;
  return {cn:cn, jn:jn, emailOk:emailOk, dateOk:dateOk, itemsOk:itemsOk, pricingOk:pricingOk, totals:totals, score:score};
}
function updateQQStage3UI(){
  var v = validateQQStage3();
  // Expiry banner — show if Valid Until date is in the past
  var expiryBanner = document.getElementById('quote-expiry-banner');
  var expiryText   = document.getElementById('quote-expiry-text');
  if (expiryBanner && expiryText) {
    var vuVal = (document.getElementById('qq-vu')||{}).value || '';
    if (vuVal) {
      var today = new Date(); today.setHours(0,0,0,0);
      var vu    = calDate(vuVal); vu.setHours(0,0,0,0);   // r342: local calendar day (UTC parse made quotes 'expire' a day early)
      var daysAgo = Math.round((today - vu) / 86400000);
      if (daysAgo > 0) {
        var _canRenew = qqRenewAllowed();
        expiryText.textContent = '⚠️ This quote expired ' + daysAgo + ' day' + (daysAgo===1?'':'s') + ' ago (' + calDate(vuVal).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) + ').' + (_canRenew ? ' Click here to renew it.' : ' Update the Valid Until date before sending.');
        expiryBanner.style.display = 'flex';
        // r717 (Joe 12/31): click the expired bar → pick a new expiration (3 / 7 / 14 / 30 days, 7 picked)
        expiryBanner.style.cursor = _canRenew ? 'pointer' : '';
        expiryBanner.title = _canRenew ? 'Renew this quote — pick a new Valid Until date' : '';
        expiryBanner.onclick = _canRenew ? function(){ qqRenewPick(); } : null;
        var _rb = document.getElementById('quote-expiry-renew'); if (_rb) _rb.style.display = _canRenew ? '' : 'none';
      } else {
        expiryBanner.style.display = 'none';
      }
    } else {
      expiryBanner.style.display = 'none';
    }
  }
  qqSetCheck('qq-check-customer', v.cn ? 'ok' : 'bad', v.cn ? 'Customer Ready' : 'Customer Required');
  qqSetCheck('qq-check-job', v.jn ? 'ok' : 'bad', v.jn ? 'Job Name Ready' : 'Job Name Required');
  qqSetCheck('qq-check-items', v.itemsOk ? 'ok' : 'bad', v.itemsOk ? ((lineItems||[]).length + ' Line Items') : 'Add Line Items');
  qqSetCheck('qq-check-dates', v.dateOk ? 'ok' : 'bad', v.dateOk ? 'Dates OK' : 'Valid Until < Quote Date');
  qqSetCheck('qq-check-pricing', v.pricingOk ? 'ok' : 'warn', v.pricingOk ? ('Pricing ' + (v.totals.readiness||'READY')) : 'Review Pricing');
  var bar=document.getElementById('qq-stage3-progress-bar'); if(bar) bar.style.width = Math.max(8, v.score) + '%';
  var help=document.getElementById('qq-stage3-help');
  if (help) {
    if (!v.cn) help.textContent = 'Enter the customer or company name first.';
    else if (!v.jn) help.textContent = 'Add a clear job name so the quote can be found and trusted later.';
    else if (qqJtNeedsLook()) help.textContent = 'Check the Job Type — it sets the starting margin' + (function(){ var m = (document.getElementById('qq-mk')||{}).value; return m !== undefined && m !== '' ? ' (now ' + m + '%)' : ''; })() + '.';
    else if (!v.itemsOk) help.textContent = 'Add at least one line item or load a template before saving.';
    else if (!v.dateOk) help.textContent = 'Fix the date range so Valid Until is not earlier than the Quote Date.';
    else if (!v.emailOk) help.textContent = 'Contact email looks incomplete. Fix it or leave it blank.';
    else help.textContent = 'Quick Quote is in good shape. Review pricing and save when ready.';
  }
  var totalEl=document.getElementById('qq-sticky-total'); if(totalEl) totalEl.textContent='Total ' + fmt(v.totals.totalSell||0);
  var readyEl=document.getElementById('qq-sticky-ready'); if(readyEl) readyEl.textContent=v.totals.readiness || 'Not Ready';
  // Keep the "Quote #---" header in sync with the actual assigned number
  var stageNumEl = document.getElementById('qq-stage4-num');
  if (stageNumEl) {
    var assignedNum = (document.getElementById('qq-num')||{}).value || '';
    stageNumEl.textContent = assignedNum ? 'Quote #' + assignedNum : 'Quote #---';
  }
  var pill=document.getElementById('qq-stage3-pill');
  if (pill) pill.textContent = _qqDirty ? 'Draft In Progress' : ((v.cn||v.jn||v.itemsOk) ? 'Quote Stable' : 'New Draft');
  var sub=document.getElementById('qq-stage3-sub');
  if (sub && !_qqDirty) sub.textContent = (v.score >= 100 ? 'Ready for save or preview' : 'Guardrails active for safer quoting');
  var cnEl=document.getElementById('qq-cn'), jnEl=document.getElementById('qq-jn'), emEl=document.getElementById('qq-em'), dtEl=document.getElementById('qq-dt'), vuEl=document.getElementById('qq-vu');
  [cnEl,jnEl,emEl,dtEl,vuEl].forEach(function(el){ if(el) el.classList.remove('qq-invalid'); });
  if (cnEl && !v.cn) cnEl.classList.add('qq-invalid');
  if (jnEl && !v.jn) jnEl.classList.add('qq-invalid');
  if (emEl && !v.emailOk) emEl.classList.add('qq-invalid');
  if (dtEl && vuEl && !v.dateOk) { dtEl.classList.add('qq-invalid'); vuEl.classList.add('qq-invalid'); }
  var jtEl = document.getElementById('qq-jt');   // r704: Job Type sets the margin — outlined like a required field until picked
  if (jtEl) { if (qqJtNeedsLook()) { jtEl.classList.add('qq-invalid'); jtEl.title = 'Pick the job type — it sets the starting margin'; } else { jtEl.classList.remove('qq-invalid'); jtEl.removeAttribute('title'); } }
}
// r704: a NEW quote whose job type nobody has picked yet (an opened quote, or one where the job type or margin was set, is done)
function qqJtNeedsLook() { return window._qqJtChecked === false && !((typeof _qqCurrentId === 'function') && _qqCurrentId()); }
function initQQStage3Watchers(){
  if (window._qqStage3Watchers) return;
  window._qqStage3Watchers = true;
  document.addEventListener('input', function(e){
    var t=e.target;
    if (!t) return;
    if ((t.id && (qqFieldIds().indexOf(t.id) >= 0 || /^qq-/.test(t.id) || /^cqq-/.test(t.id) || /^pd-/.test(t.id) || /^permit-/.test(t.id))) || t.hasAttribute('data-li') || t.hasAttribute('data-eq')) {
      setQQDirty(true, 'Unsaved changes in Quick Quote');
      scheduleQQDraftSave();
      setTimeout(updateQQStage3UI, 0);
    }
  }, true);
  document.addEventListener('change', function(e){
    var t=e.target;
    if (!t) return;
    if ((t.id && (qqFieldIds().indexOf(t.id) >= 0 || /^qq-/.test(t.id) || /^cqq-/.test(t.id) || /^pd-/.test(t.id) || /^permit-/.test(t.id) || /^prop-show-/.test(t.id) || /^lumpsum-/.test(t.id))) || t.hasAttribute('data-li') || t.hasAttribute('data-eq')) {
      setQQDirty(true, 'Unsaved changes in Quick Quote');
      scheduleQQDraftSave();
      setTimeout(updateQQStage3UI, 0);
    }
    // When the quote's email field is edited, check it against the linked contact's email.
    if (t.id === 'qq-em') setTimeout(_qqCheckEmailVsContact, 0);
  }, true);
  window.addEventListener('beforeunload', function(e){
    if (!_qqDirty) return;
    e.preventDefault();
    e.returnValue = '';
  });
  document.addEventListener('keydown', function(e){
    if (!e.ctrlKey && !e.metaKey) return;
    var key = e.key.toLowerCase();
    var qqPage = document.getElementById('page-qq');
    var qqActive = qqPage && qqPage.classList.contains('active');
    if (key === 's') {
      e.preventDefault();
      if (qqActive) saveQQ(); else saveDB();
      return;
    }
    if (key === 'n') {
      e.preventDefault();
      if (typeof clearQQ === 'function') { clearQQ(true); goPage('qq'); }
      return;
    }
    if (key === 'p') {
      if (qqActive) { e.preventDefault(); if (typeof previewQQ === 'function') previewQQ(); }
      return;
    }
    if (key === 'e') {
      if (qqActive) { e.preventDefault(); if (typeof emailQuoteQQ === 'function') emailQuoteQQ(); }
      return;
    }
  });
}
function wrapQQStage3Mutations(){
  if (_qqWrapped) return;
  _qqWrapped = true;
  function wrap(name, opts){
    if (typeof window[name] !== 'function') return;
    var original = window[name];
    window[name] = function(){
      var result = original.apply(this, arguments);
      if (opts && opts.clearDraft) clearQQDraft();
      if (opts && opts.cleanState) setQQDirty(false, opts.cleanState);
      else if (!(opts && opts.skipDirty) && !(_qqRestoreLock)) { setQQDirty(true, 'Unsaved changes in Quick Quote'); scheduleQQDraftSave(); }
      setTimeout(updateQQStage3UI, 0);
      return result;
    };
  }
  wrap('addRow');
  wrap('delRow');
  wrap('addCatToQQ');
  wrap('loadTemplate');
  wrap('addEquipRow');
  wrap('delEquipRow');
  wrap('cqqAppend');
  wrap('toggleEquipment');
  wrap('togglePerDiem');
  wrap('toggleLumpSum');
  wrap('toggleLumpSumItems');
  wrap('toggleCQQ');
}

// ============================================================
// saveQQ — Save the current Quick Quote form to DB.quotes
// This was missing and is why Save Quote was silently broken.
// ============================================================
// r719: a save the server refused stays on screen as a red bar until the next good save (the toast alone was missed).
function qqShowSaveRefused(num, why){
  var id = 'qq-save-refused';
  var el = document.getElementById(id);
  if (!num) { if (el) el.remove(); return; }
  var host = document.getElementById('qq-stage4-num');
  host = host ? (host.closest('.card') || host.parentNode) : null;
  if (!el) {
    el = document.createElement('div'); el.id = id;
    el.style.cssText = 'background:#fdecea;border:1px solid #e53935;color:#b71c1c;border-radius:8px;padding:10px 14px;margin:8px 0;font-weight:600;font-size:13px';
    if (host && host.parentNode) host.parentNode.insertBefore(el, host); else document.body.appendChild(el);
  }
  el.textContent = '⚠ ' + (num || 'This quote') + ' was NOT saved — ' + (why || 'the server refused it') + '. Your changes are still on screen.';
}
async function saveQQ() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('quote.create')) { showToast('You do not have permission to create or edit quotes','error'); return; }
  var cn = (document.getElementById('qq-cn')||{}).value || '';
  var jn = (document.getElementById('qq-jn')||{}).value || '';
  if (!cn.trim()) { showToast('Customer name is required before saving.','error'); return; }
  if (!jn.trim()) { showToast('Job name is required before saving.','error'); return; }

  var q = getQData();

  // r467: moving a quote into Sent / Follow-Up / Won BY HAND (status dropdown or the Send Quote button) is a way out of
  // ProBid: it passes the approval gate first, and once saved it freezes a revision (how 'marked').
  var _mkPrev = (function(){ var _id = _qqCurrentId(); var _s = _id ? (DB.quotes||[]).find(function(x){ return x.id === _id; }) : null; return String((_s && _s.status) || 'draft').toLowerCase(); })();
  var _mkOut = ['sent','followup','approved','won'];
  var _marking = _mkOut.indexOf(String(q.status||'').toLowerCase()) >= 0 && _mkOut.indexOf(_mkPrev) < 0 && _mkPrev !== 'declined';
  if (_marking && typeof qaGateOut === 'function' && !(await qaGateOut(q, 'status'))) {
    var _stEl = document.getElementById('qq-status'); if (_stEl) _stEl.value = (_mkOut.indexOf(_mkPrev) >= 0 || _mkPrev === 'declined') ? _mkPrev : 'draft';
    if (typeof updateQQStage3UI === 'function') updateQQStage3UI();
    return;
  }

  // Stamp the day a quote first goes to 'sent'/'followup' so aging counts from the send date.
  // getQData preserves an existing sentDate, so this only fires the first time and never resets it.
  if ((q.status==='sent' || q.status==='followup') && !q.sentDate) {
    q.sentDate = getTodayISO();
  }
  // Stamp the win date ONLY when a quote transitions INTO won in THIS save — never back-date a quote
  // that was already won (legacy wins keep their original/absent date; Convert-to-Job stamps its own).
  if (q.status==='approved' || q.status==='won') {
    var _qidW = (document.getElementById('qq-id')||{}).value || '';
    var _prevQ = _qidW ? (DB.quotes||[]).find(function(x){ return x.id===_qidW; }) : null;
    var _wasWon = _prevQ && (_prevQ.status==='approved' || _prevQ.status==='won');
    if (!_wasWon && !q.wonDate) q.wonDate = getTodayISO();
  }

  // Assign or reuse quote number & id. r103: resolve identity through _qqCurrentId/_qqCurrentNum
  // (input OR durable module var) so a QQ re-render that wiped the hidden inputs can never make
  // this save forget its quote and INSERT a duplicate.
  var existingId  = _qqCurrentId();
  var existingNum = _qqCurrentNum();

  if (!existingNum || existingNum === 'PREVIEW' || existingNum === 'DRAFT') {
    existingNum = await nextQNum();
    // Also update the visible Quote #--- header immediately
    var displayEl = document.getElementById('qq-stage4-num');
    if (displayEl) displayEl.textContent = 'Quote #' + existingNum;
  }

  // Assign or reuse ID
  if (!existingId) {
    existingId = typeof makeUUID === 'function' ? makeUUID() : 'q-' + Date.now();
  }
  // Persist identity to BOTH the hidden inputs and the durable module vars, so every
  // later save/send in this editing session updates THIS record instead of making a new one.
  _qqSetCurrent(existingId, existingNum);
  q.num = existingNum;
  q.id  = existingId;
  q.createdAt = q.createdAt || new Date().toISOString();
  q.updatedAt = new Date().toISOString();

  // Upsert customer
  if (typeof upsertCustomer === 'function') {
    var cust = upsertCustomer(q);
    if (cust && !q.customerId) {
      q.customerId = cust.id;
      var custIdEl = document.getElementById('qq-customer-id');
      if (custIdEl) custIdEl.value = cust.id;
    }
    // r373 (rule 67): a customer CREATED from this quote belongs to the quote's company (never re-stamps an existing one).
    if (cust && !cust.ownerCo && cust._synced !== true) {
      var _qCo = q.ownerCo || ((typeof coFromBrand === 'function') ? coFromBrand(q.brand) : null);
      if (_qCo) cust.ownerCo = _qCo;
    }
    if (cust && typeof _pushCustomerToCloud === 'function') {
      // r735: a customer made from this quote must be in the cloud before the quote (quotes.customer_id is a real link);
      // waiting here means the quote save reports "its customer is not saved yet" instead of racing ahead.
      if (cust._synced !== true && typeof cust._sh !== 'string') await _pushCustomerToCloud(cust);
      else _pushCustomerToCloud(cust);
    }
  }

  // r339: the customer approval page shows a copy of the client proposal's items + pricing summary (built here so
  // it always matches what was saved; refreshed again when a link is generated).
  q.portalView = quotePortalView(q);

  // Upsert into DB.quotes — update if exists, insert if new
  if (!DB.quotes) DB.quotes = [];
  var idx = DB.quotes.findIndex(function(x){ return x.id === q.id; });
  // r410: the editor rebuilds the quote from the form — carry the stored creator so a save never re-assigns who created it
  if (idx >= 0 && DB.quotes[idx] && DB.quotes[idx].createdBy && !q.createdBy) q.createdBy = DB.quotes[idx].createdBy;
  // r467: the approval state belongs to the database — take the stored copy (an "Approve now" during this save refreshed
  // it after the form was read; the form's older copy put a stale "Needs approval" bar back — found in the r467 live check)
  if (idx >= 0 && DB.quotes[idx] && DB.quotes[idx].ia) q.ia = DB.quotes[idx].ia;
  if (idx >= 0) {
    DB.quotes[idx] = q;
  } else {
    DB.quotes.unshift(q);
  }

  // r719: the server decides "saved". The push sends only the boxes this person changed, may ask Keep mine / Use theirs
  // when someone else changed the same box, and reports a refusal — which is shown in red, never as "Saved".
  var _qPushP = (typeof _pushQuoteToCloud === 'function') ? _pushQuoteToCloud(q, { interactive: true }) : null;
  saveDB();
  clearQQDraft();
  var _stk = document.getElementById('qq-sticky-dirty'); if (_stk) _stk.textContent = 'Saving…';
  var _pr = null;
  try { _pr = await _qPushP; } catch(_pe){ _pr = { ok:false, error: (_pe && _pe.message) || String(_pe) }; }
  var _offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || (_pr && _pr.error && /failed to fetch|networkerror|network request failed|load failed/i.test(String(_pr.error)));
  if (_pr && _pr.ok === false && !_offline) {
    if (_pr.conflict === 'cancelled') {
      setQQDirty(true, 'Not saved — you cancelled. Your changes are still on screen.');
      showToast('Not saved. Your changes are still on screen.', 'warning');
    } else {
      var _why = _pr.conflict === 'skipped' ? 'someone else changed the same box' : (typeof _pushErrPlain === 'function' ? _pushErrPlain('x: ' + (_pr.error || 'not saved')).replace(/^x \(|\)$/g, '') : (_pr.error || 'not saved'));
      setQQDirty(true, 'NOT SAVED — ' + _why);
      if (_stk) _stk.textContent = 'NOT SAVED';
      qqShowSaveRefused(q.num, _why);
      showToast('Quote ' + q.num + ' was NOT saved: ' + _why, 'error');
    }
    if (typeof updateQQStage3UI === 'function') updateQQStage3UI();
    return;
  }
  qqShowSaveRefused(null);
  setQQDirty(false, 'Saved');
  if (_marking && typeof qrFreeze === 'function') {   // r467: hand-marked Sent → this revision is on record (after the save lands)
    (async function(){ try { await _qPushP; } catch(_){} qrFreeze(q, 'marked', ''); })();
  }
  renderQuotes && renderQuotes();
  renderDash && renderDash();
  if (_offline) showToast('Quote ' + q.num + ' saved on this device — it will be sent when you are back online', 'warning');
  else showToast('Quote ' + q.num + ' saved ✓', 'success');
  // r719: someone else's changes to other boxes were kept — say so, and show them (reload the editor from the server copy)
  if (_pr && _pr.ok && _pr.theirs && _pr.theirs.length) {
    var _whoT = _pr.who || 'Someone else';
    showToast('Also kept ' + _whoT + '\'s change' + (_pr.theirs.length > 1 ? 's' : '') + ' to: ' + _pr.theirs.join(', '), 'info');
    if (!_qqDirty && _qqCurrentId() === q.id && typeof editQuote === 'function') { try { editQuote(q.id); } catch(_re){} }
  }
  if (typeof updateQQStage3UI === 'function') updateQQStage3UI();
  // r705: an approver who just priced someone else's quote below the floor is asked to approve it right here
  if (typeof qaAfterSave === 'function') { (async function(){ try { await _qPushP; } catch(_){} qaAfterSave(q.id); })(); }
}

// ============================================================
// editQuote — Load a saved quote back into the QQ form
// ============================================================
function upsertCustomer(q) {
  if (!q.cn) return null;
  // Look for existing customer by ID first, then name
  var existing = q.customerId
    ? DB.customers.find(function(c){ return c.id === q.customerId; })
    : DB.customers.find(function(c){ return (c.name||'').toLowerCase() === (q.cn||'').toLowerCase(); });
  if (existing) {
    // Update phone/email/address if the customer record is missing them
    if (!existing.phone && q.ph) existing.phone = q.ph;
    if (!existing.email && q.em) existing.email = q.em;
    // r339: the quote's address is the JOB SITE, not the customer's — never copied onto the customer.
    return existing;
  }
  // Create new customer record
  var newCust = {
    id: typeof makeUUID==='function' ? makeUUID() : 'cust-'+Date.now(),
    name: q.cn,
    phone: q.ph || '',
    email: q.em || '',
    address: '',   // r339: the quote's address is the job site, not the customer's
    notes: '',
    createdAt: new Date().toISOString()
  };
  DB.customers.push(newCust);
  showToast('New customer "'+q.cn+'" added to your customer list','info', 3000);
  return newCust;
}


// Shared scope/notes HTML normalizer. Turns messy pasted Word / Google-Docs / ChatGPT
// markup into clean, consistently-styled HTML so the Scope of Work (and Terms) look the
// same in the on-screen quote, the emailed PDF, and the customer approval portal.
// Plain-text input is escaped + line-broken. Needs a browser DOM (document).
// r64 Proposal Terms: render one assembled card (array of {text,...}) as a plain bullet list.
// Clause text is plain text (edited via textarea), so escape it. Empty/absent → ''.
function termClausesHtml(arr){
  if (!arr || !arr.length) return '';
  var e = (typeof escHtml === 'function') ? escHtml
          : function(t){ return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); };
  return '<ul>' + arr.map(function(it){ return '<li>' + e(it && it.text ? it.text : '') + '</li>'; }).join('') + '</ul>';
}
window.termClausesHtml = termClausesHtml;

// =============================================================================
// r64 Proposal Terms — per-quote builder controller (powers the #qt-builder card
// in the quote editor). State lives in QT; qtInit() seeds it on editor open,
// qtGetClauses()/qtGetSystems() hand the result to getQData() at save time.
// All qt* functions are global (called from inline onclick in the rendered rows).
// =============================================================================
var QT = { active:false, jobType:'New Construction', systemsOn:{}, items:{assumptions:[],exclusions:[],terms:[]}, editing:null };

function qtMarkDirty(){ try { if (typeof _qqDirty !== 'undefined') _qqDirty = true; } catch(e){} }

// Safely quote a JS string for an inline onclick attribute (double-quoted attr, single-quoted arg).
function qtQ(s){ return "'" + String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'") + "'"; }
function qtShort(t){ t = String(t||''); return t.length > 64 ? t.slice(0,61) + '…' : t; }

function qtInit(jobType, selectedSystems, existing){
  QT.active = true;
  QT.jobType = jobType || 'New Construction';
  QT.systemsOn = {};
  (selectedSystems||[]).forEach(function(s){ QT.systemsOn[s] = true; });
  QT.editing = null;
  var hasSaved = existing && window.TERM_CARDS && TERM_CARDS.some(function(c){ return (existing[c]||[]).length; });
  QT.items = hasSaved ? JSON.parse(JSON.stringify(existing))
                      : assembleQuoteClauses(QT.jobType, Object.keys(QT.systemsOn), null);
  qtRender();
  qtApplyCollapseState();   // restore collapsed/expanded preference + summary
}
function qtGetClauses(){
  if (!QT.active) return null;   // builder never opened → let render fall back to legacy blobs
  try { return JSON.parse(JSON.stringify(QT.items)); } catch(e){ return QT.items; }
}
function qtGetSystems(){ return QT.active ? Object.keys(QT.systemsOn) : []; }

function qtRender(){
  var host = document.getElementById('qt-builder'); if (!host) return;
  var lib = getClauseLibrary();
  var sysHtml = '<div class="qt-systems">' + TERM_SYSTEMS.map(function(s){
    var on = !!QT.systemsOn[s];
    return '<button type="button" class="qt-systog" aria-pressed="'+on+'" onclick="qtToggleSystem('+qtQ(s)+')">'+
      '<span class="qt-chk">'+(on?'✓':'')+'</span>'+escHtml(s)+
      '<span class="qt-sc">'+termSystemClauses(s).length+'</span></button>';
  }).join('') + '</div>';
  var cards = TERM_CARDS.map(function(card){ return qtCardHtml(card, lib); }).join('');
  host.innerHTML = sysHtml + cards;
  if (QT.editing){
    var ta = document.getElementById('qt-edit-ta');
    if (ta){ ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch(e){} }
  }
  qtUpdateSummary();   // keep the collapsed-header recap counts current after any change
  qtWireDrag();        // r96: wire click-drag reorder (idempotent — guards itself on the host)
}
function qtCardHtml(card, lib){
  var titles = { assumptions:'Assumptions', exclusions:'Exclusions', terms:'Terms & Conditions' };
  var arr = QT.items[card] || [];
  var rows = arr.length ? arr.map(function(it,i){ return qtRowHtml(card,it,i); }).join('')
                        : '<div class="qt-empty">None yet — tick a system above or add one below.</div>';
  var opts = lib.filter(function(l){ return l.card===card; }).map(function(l){
    return '<option value="'+escHtml(l.id)+'">'+escHtml(l.sys+' — '+qtShort(l.text))+'</option>';
  }).join('');
  var hdr = '<div class="qt-cardhdr"><span class="qt-cardttl">'+titles[card]+'</span>'+
    (card==='terms' ? '<button type="button" class="qt-reset" onclick="qtResetTemplate()">↻ Reset to '+escHtml(QT.jobType)+' template</button>' : '')+
    '</div>';
  var add = '<div class="qt-add"><select onchange="qtAddPick('+qtQ(card)+',this)">'+
    '<option value="">+ Add clause…</option>'+
    '<option value="__custom">✎ Write a custom clause</option>'+
    (opts ? '<optgroup label="From library">'+opts+'</optgroup>' : '')+
    '</select></div>';
  return hdr + rows + add;
}
function qtRowHtml(card, it, i){
  var src = it.source || 'custom';
  var editing = QT.editing && QT.editing.card===card && QT.editing.i===i;
  if (editing){
    return '<div class="qt-row"><div style="flex:1">'+
      '<textarea id="qt-edit-ta" class="qt-edit-ta" rows="3">'+escHtml(it.text||'')+'</textarea>'+
      '<div class="qt-edit-actions">'+
        '<button data-save-main type="button" class="qt-mini pri" onclick="qtSaveEdit('+qtQ(card)+','+i+')">Save</button>'+
        '<button type="button" class="qt-mini" onclick="qtCancelEdit()">Cancel</button>'+
      '</div></div></div>';
  }
  var tagLabel = src==='core' ? 'Core' : src.charAt(0).toUpperCase()+src.slice(1);
  var tag = '<span class="qt-tag '+src+'">'+tagLabel+'</span>';
  var edited = it.edited ? '<span class="qt-edited">✎ edited</span>' : '';
  var ctrls;
  if (it.locked){
    ctrls = '<span class="qt-lock" title="Locked core term — owner-governed">🔒</span>';
  } else {
    // r96: ▲▼ buttons replaced by a drag handle (qtRowHtml adds the grip). Keep edit + remove.
    ctrls = '<div class="qt-ctrls">'+
      '<button type="button" class="qt-ib" title="Edit" onclick="qtStartEdit('+qtQ(card)+','+i+')">✎</button>'+
      '<button type="button" class="qt-ib qt-del" title="Remove" onclick="qtRemove('+qtQ(card)+','+i+')">✕</button>'+
      '</div>';
  }
  var txtClick = it.locked ? '' : ' onclick="qtStartEdit('+qtQ(card)+','+i+')"';
  // r96: non-locked rows get a drag handle + data-attrs so they can be click-dragged to reorder (mouse + touch).
  var grip = it.locked ? '' : '<span class="qt-grip" title="Drag to reorder">⠿</span>';
  return '<div class="qt-row'+(it.locked?' qt-locked':'')+'" data-qt-card="'+escHtml(card)+'" data-qt-idx="'+i+'">'+grip+tag+
    '<div class="qt-txt"'+txtClick+'>'+escHtml(it.text||'')+edited+'</div>'+ctrls+'</div>';
}
// r710: clicking a system no longer drops every clause in blind. It opens a pick list of that
// system's clauses (full text, one box each); only the ticked ones are added on Accept. Opening a
// system that is already on shows its clauses ticked, so un-ticking takes them off. Cancel changes nothing.
function qtApplySystemPick(items, sys, chosenIds){
  var chosen = {}; (chosenIds||[]).forEach(function(id){ chosen[id] = true; });
  termSystemClauses(sys).forEach(function(l){
    var arr = items[l.card]; if (!arr) return;
    var idx = -1;
    for (var k=0;k<arr.length;k++){ if (arr[k].libId === l.id){ idx = k; break; } }
    if (chosen[l.id]){
      if (idx < 0) arr.push({ text:l.text, source:'system', libId:l.id, sys:l.sys });
    } else if (idx >= 0 && arr[idx].source === 'system' && arr[idx].sys === sys){
      arr.splice(idx,1);
    }
  });
  return TERM_CARDS.some(function(c){ return (items[c]||[]).some(function(it){ return it.source==='system' && it.sys===sys; }); });
}
function qtToggleSystem(sys){ qtPickSystem(sys); }
// r717 (Joe 12/31: reopening an expired quote is "kind of cumbersome" — the calendar opens on the old date, Today makes it
// expire today). Click the orange expired bar → one small window: 3 / 7 / 14 / 30 days, 7 picked, each showing its real
// date. Renew puts the date in Valid Until and marks the quote unsaved — nothing is kept until Save. A quote the customer
// signed, or one marked Won, is not renewed here (a signed price is its own decision).
var QQ_RENEW_DAYS = [3, 7, 14, 30], QQ_RENEW_DEFAULT = 7;
function qqRenewAllowed(){
  var st = (document.getElementById('qq-status')||{}).value || '';
  if (st === 'approved' || st === 'won') return false;
  var id = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : '';
  var q = id && (typeof DB !== 'undefined') ? (DB.quotes||[]).find(function(x){ return x.id == id; }) : null;
  if (q && q.approval && q.approval.status === 'approved') return false;
  return true;
}
function qqRenewDate(days, todayISO){
  var t = calDate(todayISO || ((typeof coDayOf === 'function') ? coDayOf(new Date().toISOString()) : getTodayISO()));
  t.setDate(t.getDate() + days);
  return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');
}
function qqRenewPick(){
  if (!qqRenewAllowed()) return;
  var id = 'qq-renew-modal';
  var prev = document.getElementById(id); if (prev) prev.remove();
  var num = (document.getElementById('qq-num')||{}).value || 'this quote';
  var pick = QQ_RENEW_DEFAULT;
  var opts = QQ_RENEW_DAYS.map(function(d){
    var iso = qqRenewDate(d);
    var lbl = calDate(iso).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
    return '<button type="button" class="qq-renew-opt'+(d===pick?' on':'')+'" data-rn-days="'+d+'">'+d+' days <span>until '+escHtml(lbl)+'</span></button>';
  }).join('');
  var html =
    '<div class="modal-overlay open" id="'+id+'" style="z-index:100000" data-no-backdrop-close="1">'+
      '<div class="modal-box" style="max-width:420px">'+
        '<div class="modal-head"><h3>Renew '+escHtml(num)+'</h3>'+
          '<button class="btn-icon" data-rn="cancel" aria-label="Close">&#x2715;</button></div>'+
        '<div class="modal-body">'+
          '<div style="font-size:13px;color:#546e7a;margin-bottom:12px">How long should the new price be good for? Pick one, then press Renew. Nothing is kept until you save the quote.</div>'+
          opts+
          '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px">'+
            '<button class="btn btn-outline" data-rn="cancel">Cancel</button>'+
            '<button class="btn btn-primary" data-rn="ok">Renew</button></div>'+
        '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
  var el = document.getElementById(id);
  if (typeof _dialogOnTop === 'function') _dialogOnTop(el);
  function close(){ document.removeEventListener('keydown', onKey, true); el.remove(); }
  function onKey(e){ if (e.key === 'Escape'){ e.stopPropagation(); close(); } }
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', function(e){
    var o = e.target.closest ? e.target.closest('[data-rn-days]') : null;
    if (o){ pick = Number(o.getAttribute('data-rn-days'));
      [].forEach.call(el.querySelectorAll('[data-rn-days]'), function(b){ b.classList.toggle('on', b === o); }); return; }
    var b = e.target.closest ? e.target.closest('[data-rn]') : null; if (!b) return;
    var a = b.getAttribute('data-rn');
    if (a === 'cancel'){ close(); return; }
    if (a === 'ok'){
      var vu = document.getElementById('qq-vu');
      if (vu){ vu.value = qqRenewDate(pick);
        try { vu.dispatchEvent(new Event('input', {bubbles:true})); vu.dispatchEvent(new Event('change', {bubbles:true})); } catch(_e){} }
      close();
      if (typeof setQQDirty === 'function') setQQDirty(true);
      if (typeof updateQQStage3UI === 'function') updateQQStage3UI();
      if (typeof showToast === 'function') showToast('Renewed for '+pick+' days — save to keep it', 'success');
    }
  });
}
window.qqRenewPick = qqRenewPick; window.qqRenewDate = qqRenewDate; window.qqRenewAllowed = qqRenewAllowed;

function qtPickSystem(sys){
  var id = 'qt-pick-modal';
  var prev = document.getElementById(id); if (prev) prev.remove();
  // r715 (Joe 12/30): grouped under one heading per section — Assumptions, then Exclusions, then Terms —
  // instead of a small label on every clause.
  var cardTitle = { assumptions:'Assumptions', exclusions:'Exclusions', terms:'Terms & Conditions' };
  var list = termSystemClauses(sys);
  var rows = TERM_CARDS.map(function(card){
    var inCard = list.filter(function(l){ return l.card === card; });
    if (!inCard.length) return '';
    return '<div class="qt-pick-group">'+cardTitle[card]+'</div>' + inCard.map(function(l){
      var cur = (QT.items[l.card]||[]).find(function(it){ return it.libId === l.id; });
      var fixed = !!(cur && !(cur.source==='system' && cur.sys===sys));   // already on the quote some other way
      var on = !!cur;
      return '<label class="qt-pick-row'+(fixed?' qt-pick-fixed':'')+'">'+
        '<input type="checkbox" data-qt-pick="'+escHtml(l.id)+'"'+(on?' checked':'')+(fixed?' disabled':'')+'>'+
        '<span class="qt-pick-body">'+(fixed?'<span class="qt-pick-kind">Already on this quote</span>':'')+
        '<span class="qt-pick-text">'+escHtml(l.text)+'</span></span></label>';
    }).join('');
  }).join('') || '<div class="qt-empty">No clauses in this system yet.</div>';
  var html =
    '<div class="modal-overlay open" id="'+id+'" style="z-index:100000" data-no-backdrop-close="1">'+
      '<div class="modal-box" style="max-width:620px">'+
        '<div class="modal-head"><h3>'+escHtml(sys)+' clauses</h3>'+
          '<button class="btn-icon" data-qp="cancel" aria-label="Close">&#x2715;</button></div>'+
        '<div class="modal-body">'+
          '<div style="font-size:13px;color:#546e7a;margin-bottom:10px">Tick the ones you want on this quote, then press Accept. Nothing is added until you do.</div>'+
          '<div style="display:flex;gap:14px;margin-bottom:8px;font-size:12.5px">'+
            '<button type="button" class="qt-pick-link" data-qp="all">Select all</button>'+
            '<button type="button" class="qt-pick-link" data-qp="none">Clear all</button></div>'+
          '<div class="qt-pick-list">'+rows+'</div>'+
          '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px">'+
            '<button class="btn btn-outline" data-qp="cancel">Cancel</button>'+
            '<button class="btn btn-primary" data-qp="ok">Accept</button></div>'+
        '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
  var el = document.getElementById(id);
  if (typeof _dialogOnTop === 'function') _dialogOnTop(el);
  function boxes(){ return [].slice.call(el.querySelectorAll('input[data-qt-pick]')); }
  function close(){ document.removeEventListener('keydown', onKey, true); el.remove(); }
  function onKey(e){ if (e.key === 'Escape'){ e.stopPropagation(); close(); } }
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', function(e){
    var b = e.target.closest ? e.target.closest('[data-qp]') : null; if (!b) return;
    var a = b.getAttribute('data-qp');
    if (a === 'cancel'){ close(); return; }
    if (a === 'all' || a === 'none'){ boxes().forEach(function(c){ if (!c.disabled) c.checked = (a==='all'); }); return; }
    if (a === 'ok'){
      var ids = boxes().filter(function(c){ return c.checked && !c.disabled; }).map(function(c){ return c.getAttribute('data-qt-pick'); });
      var keep = qtApplySystemPick(QT.items, sys, ids);
      if (keep) QT.systemsOn[sys] = true; else delete QT.systemsOn[sys];
      close(); QT.editing=null; qtMarkDirty(); qtRender();
    }
  });
}
window.qtPickSystem = qtPickSystem; window.qtApplySystemPick = qtApplySystemPick;
function qtMove(card, i, dir){
  var arr = QT.items[card]; var j = i + dir;
  if (!arr || j<0 || j>=arr.length) return;
  var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  QT.editing=null; qtMarkDirty(); qtRender();
}
// r96: click-drag reorder for the builder clause lists. Pointer events unify mouse + touch (tablets),
// so a field user can drag a clause by its ⠿ handle. Reorder is constrained to within the same card
// (you can't drag an assumption into exclusions), and locked core terms have no handle so they can't be
// dragged. Wired once on the (stable) #qt-builder host via delegation; survives qtRender re-renders.
var _qtDrag = null;
function qtWireDrag(){
  var host = document.getElementById('qt-builder');
  if (!host || host._qtDragWired) return;
  host._qtDragWired = true;
  function clearInd(){
    var r = host.querySelectorAll('.qt-drop-before,.qt-drop-after');
    for (var k=0;k<r.length;k++) r[k].classList.remove('qt-drop-before','qt-drop-after');
  }
  host.addEventListener('pointerdown', function(e){
    var grip = e.target.closest && e.target.closest('.qt-grip'); if (!grip) return;
    var row = grip.closest('.qt-row'); if (!row) return;
    var card = row.getAttribute('data-qt-card');
    var from = parseInt(row.getAttribute('data-qt-idx'),10);
    if (card==null || isNaN(from)) return;
    e.preventDefault();
    _qtDrag = { card:card, from:from, row:row, target:null, after:false };
    row.classList.add('qt-dragging');
    try { grip.setPointerCapture(e.pointerId); } catch(_e){}
  });
  host.addEventListener('pointermove', function(e){
    if (!_qtDrag) return;
    e.preventDefault();
    clearInd();
    var el = document.elementFromPoint(e.clientX, e.clientY);
    var over = el && el.closest ? el.closest('.qt-row') : null;
    if (!over || over===_qtDrag.row) { _qtDrag.target=null; return; }
    if (over.getAttribute('data-qt-card') !== _qtDrag.card) { _qtDrag.target=null; return; }  // same card only
    var rect = over.getBoundingClientRect();
    var after = (e.clientY - rect.top) > rect.height/2;
    over.classList.add(after ? 'qt-drop-after' : 'qt-drop-before');
    _qtDrag.target = parseInt(over.getAttribute('data-qt-idx'),10);
    _qtDrag.after = after;
  });
  function finish(){
    if (!_qtDrag) return;
    var d = _qtDrag; _qtDrag = null;
    clearInd();
    if (d.row) d.row.classList.remove('qt-dragging');
    if (d.target!=null && !isNaN(d.target)) qtReorder(d.card, d.from, d.target + (d.after?1:0));
  }
  host.addEventListener('pointerup', finish);
  host.addEventListener('pointercancel', finish);
}
function qtReorder(card, from, to){
  var arr = QT.items[card]; if (!arr || from<0 || from>=arr.length) return;
  var it = arr.splice(from,1)[0];
  if (to > from) to--;                         // the removed item shifted everything after it down one
  if (to < 0) to = 0; if (to > arr.length) to = arr.length;
  if (to === from) { arr.splice(from,0,it); return; }   // no-op drop (dropped on itself)
  arr.splice(to,0,it);
  QT.editing=null; qtMarkDirty(); qtRender();
}
function qtStartEdit(card, i){ QT.editing = { card:card, i:i }; qtRender(); }
function qtCancelEdit(){
  if (QT.editing){
    var e = QT.editing, it = (QT.items[e.card]||[])[e.i];
    if (it && it.source==='custom' && !(it.text||'').trim()) QT.items[e.card].splice(e.i,1);
  }
  QT.editing=null; qtRender();
}
function qtSaveEdit(card, i){
  var ta = document.getElementById('qt-edit-ta'); if (!ta) return;
  var val = ta.value.trim();
  var it = QT.items[card][i]; if (!it) return;
  if (!val){ if (!it.locked) QT.items[card].splice(i,1); QT.editing=null; qtMarkDirty(); qtRender(); return; }
  if (val !== it.text && it.source!=='custom' && it.source!=='core') it.edited = true;
  it.text = val; QT.editing=null; qtMarkDirty(); qtRender();
}
function qtRemove(card, i){
  var it = QT.items[card][i]; if (!it || it.locked) return;
  QT.items[card].splice(i,1); QT.editing=null; qtMarkDirty(); qtRender();
}
function qtAddPick(card, sel){
  var v = sel.value; sel.value = '';
  if (!v) return;
  if (v === '__custom'){
    QT.items[card].push({ text:'', source:'custom' });
    QT.editing = { card:card, i:QT.items[card].length-1 };
    qtMarkDirty(); qtRender(); return;
  }
  var l = getClauseLibrary().find(function(x){ return x.id === v; });
  if (!l) return;
  if (QT.items[card].some(function(it){ return it.libId === l.id; })) return; // de-dupe within card
  QT.items[card].push({ text:l.text, source:'library', libId:l.id, sys:l.sys });
  QT.editing=null; qtMarkDirty(); qtRender();
}
async function qtResetTemplate(){
  if (!(await showConfirm('Reset all three sections to the '+QT.jobType+' template and re-apply the ticked systems? Manual edits and custom clauses on this quote will be lost.', { title:'Reset to template', okLabel:'Reset', danger:true }))) return;   // r368: in-app dialog
  QT.items = assembleQuoteClauses(QT.jobType, Object.keys(QT.systemsOn), null);
  QT.editing=null; qtMarkDirty(); qtRender();
}
window.qtInit = qtInit; window.qtGetClauses = qtGetClauses; window.qtGetSystems = qtGetSystems;

// ---- Collapsible card — r110: the Proposal Terms card now folds through the unified per-quote
// section-collapse engine (qqSec* in core.js), like every other editor section, instead of its
// old r65 per-device localStorage toggle. These shims keep old call sites working.
function qtSetCollapsed(collapsed){
  // legacy shim — the generic engine owns the card now; no live callers. Kept for safety.
  qtUpdateSummary();
}
function toggleProposalTerms(){
  if (typeof qqSecToggle === 'function') qqSecToggle('terms');   // delegate to the unified engine
}
function qtApplyCollapseState(){
  // r110: collapse state is restored per-quote by the generic engine (editQuote/clearQQ/draft),
  // not from localStorage. Nothing to do here beyond refreshing the recap text.
  qtUpdateSummary();
}
function qtUpdateSummary(){
  var el = document.getElementById('qt-summary'); if (!el) return;
  var card = document.querySelector('.card[data-qqsec="terms"]');
  var collapsed = !!(card && card.classList.contains('qq-collapsed'));
  if (!QT.active || !collapsed){ el.textContent = ''; return; }  // only show the recap when collapsed
  var a = (QT.items.assumptions||[]).length, e = (QT.items.exclusions||[]).length, t = (QT.items.terms||[]).length;
  el.textContent = a + ' assump · ' + e + ' excl · ' + t + ' terms';
}
window.toggleProposalTerms = toggleProposalTerms;

// r246: convert Microsoft Word bullet/number PARAGRAPHS into real <ul>/<ol><li>. Word pastes each bullet as
// <p class="MsoListBullet…" style="…mso-list:…"><span style="font-family:Symbol">·</span>text</p> — not a real
// list item — so they render inconsistently next to hand-made <ul>s. This groups consecutive Word list
// paragraphs into one list and strips the leftover marker glyph. Conservative: ordinary prose <p> never match.
var _WL_GLYPH = '•·▪●◦‣⁃○■°';   // • · ▪ ● ◦ ‣ ⁃ ○ ■ °
function _wlIsItem(el){
  if (!el || el.nodeType !== 1 || el.tagName !== 'P') return false;
  var sty = (el.getAttribute('style') || '');
  if (/mso-list\s*:/i.test(sty)) return true;
  var cls = (el.getAttribute('class') || '');
  if (/MsoListBullet|MsoListNumber|MsoListParagraph/i.test(cls)) return true;
  var t = (el.textContent || '').replace(/ /g, ' ').replace(/^\s+/, '');
  return new RegExp('^[' + _WL_GLYPH + '*\\-]\\s+\\S').test(t);   // leading bullet glyph + space + content
}
function _wlIsNumbered(el){
  if (/MsoListNumber/i.test(el.getAttribute('class') || '')) return true;
  var t = (el.textContent || '').replace(/ /g, ' ').replace(/^\s+/, '');
  return /^(\d{1,3}|[a-z]|[ivxlcm]{1,6})[.)]\s+\S/i.test(t);
}
function _wlStripMarker(li){
  // r427: also drop comment nodes — Word's <![if !supportLists]> markers parse as comments and sat in front of the bullet glyph
  function dropLeadWs(){ while (li.firstChild && ((li.firstChild.nodeType === 3 && !li.firstChild.nodeValue.replace(/ /g,'').trim()) || li.firstChild.nodeType === 8)) li.removeChild(li.firstChild); }
  dropLeadWs();
  // remove a leading element that is only the marker (Symbol / mso-list:Ignore span, or a lone glyph/number)
  var f = li.firstChild;
  if (f && f.nodeType === 1){
    var ft = (f.textContent || '').replace(/ /g,' ').trim();
    var st = (f.getAttribute && (f.getAttribute('style') || '')) || '';
    if (/mso-list\s*:\s*ignore/i.test(st) || /font-family:\s*Symbol/i.test(st) ||
        new RegExp('^(?:[' + _WL_GLYPH + '*\\-]|(?:\\d{1,3}|[a-z]|[ivxlcm]{1,6})[.)])$','i').test(ft)){
      li.removeChild(f);
    }
  }
  dropLeadWs();
  // strip a leading glyph / "1." / "a)" from the first remaining text node
  (function(){
    function firstText(n){ for (var i=0;i<n.childNodes.length;i++){ var c=n.childNodes[i]; if (c.nodeType===3 && c.nodeValue.replace(/ /g,' ').trim()) return c; if (c.nodeType===1){ var r=firstText(c); if (r) return r; } } return null; }
    var tn = firstText(li);
    if (tn) tn.nodeValue = tn.nodeValue.replace(/ /g,' ').replace(new RegExp('^\\s*(?:[' + _WL_GLYPH + '*\\-]|(?:\\d{1,3}|[a-z]|[ivxlcm]{1,6})[.)])\\s+','i'), '');
  })();
}
function _normalizeWordLists(container){
  if (!container) return;
  var child = container.firstChild;
  while (child){
    if (child.nodeType === 1 && _wlIsItem(child)){
      var ordered = _wlIsNumbered(child);
      var list = document.createElement(ordered ? 'ol' : 'ul');
      // r427: keep Word's numbering — a list that continues across headings (1–2 under one heading, 3–4 under the
      // next) must not restart at 1. Read the first item's number before its marker is stripped.
      if (ordered){ var _m=((child.textContent||'').replace(/\u00a0/g,' ').replace(/^\s+/,'')).match(/^(\d{1,3})[.)]/); if (_m && +_m[1] > 1) list.setAttribute('start', String(+_m[1])); }
      var next;
      while (child && child.nodeType === 1 && _wlIsItem(child)){
        next = child.nextSibling;
        var li = document.createElement('li');
        while (child.firstChild) li.appendChild(child.firstChild);
        _wlStripMarker(li);
        list.appendChild(li);
        container.removeChild(child);
        // swallow whitespace-only text nodes between consecutive Word list paragraphs
        while (next && next.nodeType === 3 && !next.nodeValue.trim()){ var n2 = next.nextSibling; container.removeChild(next); next = n2; }
        child = next;
      }
      container.insertBefore(list, child);   // child is the first non-item sibling (or null → append)
    } else {
      if (child.nodeType === 1 && child.tagName !== 'UL' && child.tagName !== 'OL') _normalizeWordLists(child);
      child = child.nextSibling;
    }
  }
}

function cleanScopeHtml(raw){
  if (raw == null) return '';
  var s = String(raw);
  if (!/<[a-z!/][\s\S]*>/i.test(s)) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
            .replace(/\t/g,' ').replace(/\r\n?|\n/g,'<br>');
  }
  s = s.replace(/<!--[\s\S]*?-->/g,'')
       .replace(/<!\[(?:if[^\]]*|endif)\]>/gi,'')                     // r427: Word's <![if !supportLists]> / <![endif]> tokens (not comments)
       .replace(/<(script|style|xml|title)\b[\s\S]*?<\/\1>/gi,'')
       .replace(/<\/?[a-z]+:[^>]*>/gi,'');
  var root = document.createElement('div');
  root.innerHTML = s;
  // r246: Word-paste list normalizer — turn Microsoft Word "MsoListBullet/Number" PARAGRAPHS (fake list
  // items: a <p> carrying a Symbol-font bullet glyph + mso-list style) into REAL <ul>/<ol><li>, so bullets
  // render consistently with hand-made lists. Runs before serialization (comments/<o:p> already stripped).
  _normalizeWordLists(root);
  var MAP = { B:'strong', STRONG:'strong', I:'em', EM:'em', U:'u',
    P:'p', DIV:'p', BLOCKQUOTE:'blockquote',
    UL:'ul', OL:'ol', LI:'li', BR:'br', HR:'hr', A:'a',
    H1:'h3', H2:'h3', H3:'h3', H4:'h4', H5:'h4', H6:'h4' };
  var BLOCKISH = {P:1,DIV:1,UL:1,OL:1,H1:1,H2:1,H3:1,H4:1,H5:1,H6:1,BLOCKQUOTE:1,TABLE:1};
  function esc(t){ return t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  // Keep ONLY a safe whitelist of inline styles so formatting from the editor (text color,
  // highlight, size, weight set via the toolbar's brush / highlighter / size dropdown) survives
  // into the printed proposal, PDF, and approval portal — without letting arbitrary pasted CSS through.
  function safeStyle(el){
    if (!el || !el.style) return '';
    var o=[];
    var fw=el.style.fontWeight; if (fw && (fw==='bold'||fw==='bolder'||parseInt(fw,10)>=600)) o.push('font-weight:bold');
    if (el.style.fontStyle==='italic') o.push('font-style:italic');
    var td=el.style.textDecorationLine||el.style.textDecoration||''; if (td.indexOf('underline')>=0) o.push('text-decoration:underline');
    var sz=el.style.fontSize; if (sz && /^\d+(\.\d+)?(px|pt|em|rem|%)$/i.test(sz)) o.push('font-size:'+sz);
    var col=el.style.color; if (col && /^(#[0-9a-f]{3,8}|rgb\([^)]*\)|rgba\([^)]*\))$/i.test(col)) o.push('color:'+col);
    var bg=el.style.backgroundColor;
    if (bg && bg!=='transparent' && !/rgba\([^)]*,\s*0\s*\)$/i.test(bg) && /^(#[0-9a-f]{3,8}|rgb\([^)]*\)|rgba\([^)]*\))$/i.test(bg)) o.push('background-color:'+bg);
    return o.join(';');
  }
  function containsBlock(el){
    for (var i=0;i<el.childNodes.length;i++){
      var c=el.childNodes[i];
      if (c.nodeType===1){ if (BLOCKISH[c.tagName.toUpperCase()]) return true; if (containsBlock(c)) return true; }
    }
    return false;
  }
  function kids(el){ var out=''; for (var i=0;i<el.childNodes.length;i++) out += node(el.childNodes[i]); return out; }
  function node(n){
    if (n.nodeType===3){ return esc(n.nodeValue.replace(/\s+/g,' ')); }
    if (n.nodeType!==1) return '';
    var tag = n.tagName.toUpperCase();
    if (tag==='BR') return '<br>';
    if (tag==='HR') return '<hr>';
    if (tag==='TABLE') return tableHtml(n);                                  // r427: keep pasted tables (Word / Excel / Google Docs)
    var map = MAP[tag];
    if (!map){
      // Unmapped wrappers: keep their inline styling (color/highlight/size/weight) via a
      // sanitized span, otherwise just unwrap to the inner content.
      if (tag==='SPAN'){ var ss=safeStyle(n); var innerS=kids(n); return ss ? ('<span style="'+ss+'">'+innerS+'</span>') : innerS; }
      if (tag==='FONT'){
        var fst=[]; var fc=(n.getAttribute('color')||'').trim();
        if (fc && /^(#[0-9a-f]{3,8}|[a-z]+|rgb\([^)]*\))$/i.test(fc)) fst.push('color:'+fc);
        var innerF=kids(n); var fss=fst.join(';');
        return fss ? ('<span style="'+fss+'">'+innerF+'</span>') : innerF;
      }
      if (tag==='MARK'){ return '<span style="background-color:#fff59d">'+kids(n)+'</span>'; }
      return kids(n);
    }
    if ((map==='h3'||map==='h4') && containsBlock(n)) return kids(n);
    if (map==='p' && n.parentNode && n.parentNode.tagName==='LI') return kids(n);
    var inner = kids(n);
    if (map==='a'){
      var href=(n.getAttribute('href')||'').trim();
      if(!/^(https?:|mailto:|tel:)/i.test(href)) return inner;
      return '<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+inner+'</a>';
    }
    var visible = inner.replace(/<[^>]+>/g,'').replace(/&nbsp;|&#160;/gi,'').replace(/\s+/g,'');
    if (!visible && map!=='ul' && map!=='ol' && map!=='li') return '';
    if ((map==='ul'||map==='ol') && !/<li\b/i.test(inner)) return inner;
    var sty = safeStyle(n);
    var st0 = (map==='ol') ? parseInt(n.getAttribute('start'),10) : 0;           // r427: numbered list keeps its starting number
    var extra = (st0 > 1 && st0 < 1000) ? ' start="'+st0+'"' : '';
    return (sty ? '<'+map+extra+' style="'+sty+'">' : '<'+map+extra+'>') + inner + '</'+map+'>';
  }
  // r427 — a pasted TABLE keeps its rows and columns (it was unwrapped into one line per cell, so a 2-column price
  // table came out stacked). Output is a clean table at full width: column widths follow the source's cell widths as
  // percentages, colspan / rowspan kept, cell text alignment + bold kept, everything else (Word borders, mso styles,
  // fixed widths) dropped and re-drawn. Paragraphs inside a cell become line breaks.
  function cellAlign(td){
    var a=(td.getAttribute('align')||'').toLowerCase();
    var st=(td.style && td.style.textAlign)||'';
    if (!a && !st){ var p=td.querySelector && td.querySelector('p,div'); if (p){ a=(p.getAttribute('align')||'').toLowerCase(); st=(p.style&&p.style.textAlign)||''; } }
    var v=(st||a).toLowerCase();
    return (v==='right'||v==='center') ? v : '';
  }
  function cellHtml(td){
    var parts=[];
    for (var i=0;i<td.childNodes.length;i++){
      var c=td.childNodes[i];
      if (c.nodeType===1 && /^(P|DIV)$/.test(c.tagName.toUpperCase())){ var t=kids(c).trim(); if (t) parts.push(t); }
      else { var o=node(c).trim(); if (o) parts.push(o); }
    }
    return parts.join('<br>');
  }
  function tableHtml(t){
    var rows=[]; (function walk(el){ for (var i=0;i<el.children.length;i++){ var c=el.children[i], tg=c.tagName.toUpperCase();
      if (tg==='TR') rows.push(c); else if (tg==='THEAD'||tg==='TBODY'||tg==='TFOOT') walk(c); } })(t);
    if (!rows.length) return kids(t);
    // column widths: the row with the most cells (no colspan) whose cells all carry a width (Word: width="457") → percentages
    var widths=null, best=0;
    rows.forEach(function(r){ var cs=[], ok=true;
      for (var i=0;i<r.children.length;i++){ var c=r.children[i]; if(!/^T[DH]$/.test(c.tagName.toUpperCase())) continue;
        if ((parseInt(c.getAttribute('colspan'),10)||1)>1) ok=false;
        cs.push(parseFloat(c.getAttribute('width')) || parseFloat((c.style&&c.style.width)||'') || 0); }
      if (ok && cs.length>best && cs.every(function(x){return x>0;})){ best=cs.length; widths=cs; } });
    var total = widths ? widths.reduce(function(a,b){return a+b;},0) : 0;
    var out='<table class="scope-tbl" style="width:100%;border-collapse:collapse">';
    if (widths && total>0) out += '<colgroup>' + widths.map(function(w){ return '<col style="width:'+(Math.round(w/total*1000)/10)+'%">'; }).join('') + '</colgroup>';
    rows.forEach(function(r){
      var cells='';
      for (var i=0;i<r.children.length;i++){
        var c=r.children[i], tg=c.tagName.toUpperCase(); if (!/^T[DH]$/.test(tg)) continue;
        var att='', cspan=parseInt(c.getAttribute('colspan'),10)||1, rspan=parseInt(c.getAttribute('rowspan'),10)||1;
        if (cspan>1) att+=' colspan="'+cspan+'"'; if (rspan>1) att+=' rowspan="'+rspan+'"';
        var al=cellAlign(c);
        var sty='border:1px solid #9aa7b4;padding:4px 8px;vertical-align:top'+(al?';text-align:'+al:'');
        var bg=c.style && c.style.backgroundColor;
        if (bg && /^(#[0-9a-f]{3,8}|rgb\([^)]*\))$/i.test(bg) && !/^(#fff(fff)?|rgb\(255,\s*255,\s*255\))$/i.test(bg)) sty+=';background-color:'+bg;
        var tagOut = tg==='TH' ? 'th' : 'td';
        cells += '<'+tagOut+att+' style="'+sty+'">'+cellHtml(c)+'</'+tagOut+'>';
      }
      if (cells) out += '<tr>'+cells+'</tr>';
    });
    return out+'</table>';
  }
  var html = kids(root);
  html = html.replace(/(\s*<br>\s*){3,}/gi,'<br><br>')
             .replace(/<li>\s*<\/li>/gi,'')
             .replace(/<\/(ul|ol)>\s*<\1>/gi,'')
             .replace(/[ \t]{2,}/g,' ')
             .trim();
  return html;
}

// Like cleanScopeHtml, but PRESERVES the pasted formatting (Word / Google-Docs headings, bold,
// indented bullet lists, spacing) instead of normalizing it — so the printed proposal, PDF and
// approval portal render the Scope of Work looking like the document it was pasted from. It only
// strips dangerous or junk markup (scripts, styles, Office namespace tags, comments, event handlers,
// javascript: URLs) for safety; everything visual is kept.
function sanitizeScopePreserve(raw){
  if (raw == null) return '';
  var s = String(raw);
  if (!/<[a-z!/][\s\S]*>/i.test(s)) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
            .replace(/\t/g,' ').replace(/\r\n?|\n/g,'<br>');
  }
  s = s.replace(/<!--[\s\S]*?-->/g,'')                                                            // comments incl. <!--[if ...]-->
       .replace(/<\/?(?:script|style|xml|title|meta|link|iframe|object|embed|form|input|button|textarea|base)\b[^>]*>/gi,'')
       .replace(/<\/?[a-z]+:[^>]*>/gi,'')                                                          // <o:p>, <w:...>, <st1:...>
       .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi,'')                                                   // inline event handlers (")
       .replace(/\son[a-z]+\s*=\s*'[^']*'/gi,'')                                                   // inline event handlers (')
       .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi,'$1="#"');                       // neutralize javascript: urls
  return s;
}

// (r186) DCC brand resolver (Option A). Returns the company identity to print on THIS quote:
// the DCC profile when the quote is flagged 'DCC' and a DCC profile exists, else TCSS (DB.settings).
// DCC logo never falls back to the TCSS logo (that would mislabel) — no DCC logo → header shows the
// DCC name instead. Legacy/absent brand → TCSS, so every existing quote renders exactly as before.
// r456 (Joe 12/10): a comment line is a heading inside the item list — bold, across the whole row, no number, quantity,
// unit or price, so it never reads as something being sold. One look for every proposal layout.
function _qCommentRow(text, cols){
  return '<tr class="q-comment-row"><td colspan="' + (cols || 6) + '" style="padding:9px 14px 7px;font-weight:700;color:#0d1b2a;font-size:13px;background:#f8fafc;border-bottom:1px solid #e3e8ee">' + escHtml(text) + '</td></tr>';
}
function _brandFor(q){
  var s = DB.settings || {};
  var d = s.dccBrand || {};
  if (q && q.brand === 'DCC' && (d.cname || d.logoDataUrl)) {
    return {
      cname: d.cname || s.cname || 'TCSS',
      cphone:(d.cphone!=null&&d.cphone!=='')?d.cphone:(s.cphone||''),
      cemail:(d.cemail!=null&&d.cemail!=='')?d.cemail:(s.cemail||''),
      caddr: (d.caddr!=null&&d.caddr!=='')?d.caddr:(s.caddr||''),
      clic:  (d.clic!=null&&d.clic!=='')?d.clic:'',
      cweb:  (d.cweb!=null&&d.cweb!=='')?d.cweb:'',
      ctag:  (d.ctag!=null&&d.ctag!=='')?d.ctag:(s.ctag||''),
      logoDataUrl: d.logoDataUrl || null,
      cabbr: (d.cabbr!=null&&d.cabbr!=='')?d.cabbr:'',   // r312: short name for file names (Settings → DCC Brand)
      qfrom: String(d.qfrom||'').trim(),   // r462: DCC proposals' own sending address (Settings → DCC Brand)
      _isDCC: true
    };
  }
  return { cname:s.cname||'TCSS', cphone:s.cphone||'', cemail:s.cemail||'', caddr:s.caddr||'',
    clic:s.clic||'', cweb:s.cweb||'', ctag:s.ctag||'', logoDataUrl:s.logoDataUrl||null, cabbr:s.cabbr||'', _isDCC:false };
}
window._brandFor=_brandFor;

// (r312) ONE place that names a proposal PDF, for BOTH Print/Save-as-PDF and the emailed attachment:
//   "<brand short name> Proposal-<quote #>-<customer>"   e.g. "TCSS Proposal-Q-2088-Test-Company"
// The prefix follows the quote's "Issue under" brand via _brandFor — the company's Short Name /
// Abbreviation (Settings → Company `cabbr`, or Settings → DCC Brand `cabbr`), falling back to the full
// company name, then to no prefix. Config-driven (multi-tenant): nothing here names TCSS or DCC.
// r479 (Joe 12/13): proposal PDF name = a pattern from Settings → Email templates → "Proposal file name"; blank = Joe's
// r481: {company_name} = the letterhead's full name ("Davis Coastal Cabling LLC.") for a name that says who we are.
// format "DCC Proposal Q-2096   [R1-2026.12.13 -- TEST Eric lead — A warehouse cameras]" (r482: job name). Fill-ins: {company} (the letterhead's short name),
// {quote}, {rev}, {date} (YYYY.MM.DD), {revdate} ("R1-2026.12.13" — or just the date while the revision isn't known),
// {customer}, {job}. Characters a file name can't hold are dropped from each value; the pattern's own spacing is kept.
var PROPOSAL_FILENAME_DEFAULT = '{company} Proposal {quote}   [{revdate} -- {job}]';   // r482: job name, not customer (Joe 12/13)
function proposalFileNameTpl(saved){ var t = String(saved == null ? '' : saved).trim(); return t || PROPOSAL_FILENAME_DEFAULT; }
function _proposalFileBase(q){
  q = q || {};
  var b = _brandFor(q);
  var clean = function(v){ return String(v == null ? '' : v).replace(/[\\\/:*?"<>|]+/g,' ').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim(); };
  var parts = (typeof qrFileParts === 'function') ? qrFileParts(q) : null;
  var today = (function(){ var d = new Date(), m = d.getMonth()+1, dd = d.getDate(); return d.getFullYear() + '.' + (m<10?'0':'') + m + '.' + (dd<10?'0':'') + dd; })();
  var date = parts ? parts.date : today;
  var vals = {
    company: clean(b.cabbr || b.cname || ''), company_name: clean(b.cname || b.cabbr || ''), quote: clean(q.num), rev: parts ? String(parts.rev) : '', date: date,
    revdate: parts ? ('R' + parts.rev + '-' + parts.date) : date, customer: clean(q.cn), job: clean(q.jn)
  };
  var tpl = proposalFileNameTpl(typeof DB !== 'undefined' && DB.settings ? DB.settings.proposalFileName : '');
  var name = tpl.replace(/\{(company_name|company|quote|rev|date|revdate|customer|job)\}/g, function(_, k){ return vals[k] || ''; });
  name = name.replace(/[\\\/:*?"<>|]+/g,' ').replace(/\[\s*(--\s*)?\]/g,'').replace(/\[\s*--\s*/g,'[').replace(/\s*--\s*\]/g,']').replace(/^\s+|\s+$/g,'');
  return name || ('Proposal ' + vals.quote).trim();
}
window._proposalFileBase=_proposalFileBase;

// (r189) Return the correct image MIME for a data: URL by sniffing its magic bytes. The stored label
// can be wrong — e.g. a PNG that the user's OS tagged .jpg becomes "data:image/jpeg;base64,<PNG bytes>".
// Browsers sniff and render it anyway, but an email CID attachment ships whatever Content-Type we set,
// and a mislabeled one can fail to render in strict mail clients. Falls back to the declared type, then PNG.
function _imgMimeFromDataUrl(dataUrl){
  try {
    if (!dataUrl || !/^data:/.test(dataUrl)) return 'image/png';
    var comma = dataUrl.indexOf(','); if (comma < 0) return 'image/png';
    var header = dataUrl.slice(0, comma);
    var bin = atob(dataUrl.slice(comma+1, comma+1+24));
    var h = []; for (var i=0;i<Math.min(bin.length,12);i++) h.push(bin.charCodeAt(i));
    if (h[0]===0x89&&h[1]===0x50&&h[2]===0x4E&&h[3]===0x47) return 'image/png';
    if (h[0]===0xFF&&h[1]===0xD8&&h[2]===0xFF) return 'image/jpeg';
    if (h[0]===0x47&&h[1]===0x49&&h[2]===0x46) return 'image/gif';
    if (h[0]===0x52&&h[1]===0x49&&h[2]===0x46&&h[8]===0x57&&h[9]===0x45&&h[10]===0x42&&h[11]===0x50) return 'image/webp';
    var m = header.match(/data:([^;,]+)/); if (m && /^image\//.test(m[1])) return m[1];
  } catch(_e){}
  return 'image/png';
}
window._imgMimeFromDataUrl=_imgMimeFromDataUrl;

// =============================================
// STAGE 3: buildPrintHTML() — PROFESSIONAL PROPOSAL
// =============================================
// r448: mark the blocks of a pasted scope for page breaks. A short paragraph whose text is all bold (a heading
// pasted from Word: <p><b>…</b></p>) gets "pb-head" (stays with what follows); any other paragraph of up to
// ~6 lines (incl. Word's numbered "1. …" paragraphs) gets "pb-keep" (never split). Works on the HTML string.
function _pbText(h){ return String(h||'').replace(/<[^>]+>/g,'').replace(/&nbsp;|&#160;/gi,' ').replace(/&[a-z#0-9]+;/gi,'x').replace(/\s+/g,' ').trim(); }
function _pbAddClass(attrs, cls){
  attrs = attrs || '';
  if (/\bclass\s*=\s*"/i.test(attrs)) return attrs.replace(/\bclass\s*=\s*"([^"]*)"/i, function(m,c){ return 'class="'+c+' '+cls+'"'; });
  if (/\bclass\s*=\s*'/i.test(attrs)) return attrs.replace(/\bclass\s*=\s*'([^']*)'/i, function(m,c){ return "class='"+c+' '+cls+"'"; });
  return attrs + ' class="' + cls + '"';
}
function _pbMarkScope(html){
  function isHeadText(inner){ var t = _pbText(inner); return t && t.length <= 120 && !_pbText(inner.replace(/<(b|strong)\b[^>]*>[\s\S]*?<\/\1>/gi, '')); }
  // 1) paragraphs (they never nest)
  var out = String(html||'').replace(/<p(\s[^>]*)?>([\s\S]*?)<\/p>/gi, function(m, attrs, inner){
    var text = _pbText(inner); if (!text) return m;
    var cls = isHeadText(inner) ? 'pb-head' : (text.length <= 600 ? 'pb-keep' : '');
    return cls ? '<p' + _pbAddClass(attrs, cls) + '>' + inner + '</p>' : m;
  });
  // 1b) a small pasted table (up to 12 rows — e.g. a price table) stays on one page
  out = out.replace(/<table(\s[^>]*)?>((?:(?!<table\b)[\s\S])*?)<\/table>/gi, function(m, attrs, inner){
    return ((inner.match(/<tr\b/gi) || []).length <= 12) ? '<table' + _pbAddClass(attrs, 'pb-keep') + '>' + inner + '</table>' : m;
  });
  // 2) innermost divs: a plain one is a paragraph; a wrapper holding only a heading (Word's bordered heading box) is a heading
  return out.replace(/<div(\s[^>]*)?>((?:(?!<div\b)[\s\S])*?)<\/div>/gi, function(m, attrs, inner){
    if (/<(table|ul|ol|li|h[1-6])\b/i.test(inner)) return m;
    var text = _pbText(inner); if (!text) return m;
    if (isHeadText(inner)) return '<div' + _pbAddClass(attrs, 'pb-head') + '>' + inner + '</div>';
    if (/<p\b/i.test(inner) || text.length > 600) return m;
    return '<div' + _pbAddClass(attrs, 'pb-keep') + '>' + inner + '</div>';
  });
}
// r448: a standard terms clause that names a payment term ("Payment terms: Net 30 from invoice date.") follows
// the quote's own Payment Terms, so the proposal never says two different things; {company} = the letterhead.
function _termAlign(text, q, cname){
  var t = String(text||'');
  if (q && q.pt) t = t.replace(/^(\s*payment terms:\s*)(net\s*\d{1,3}|due\s*(?:up)?on\s*receipt)\b[^.]*\./i, function(m, lead){ return lead + q.pt + '.'; });
  // r450: a quote saved (or copied) before r449 names a company in this clause — it always follows this letterhead
  if (cname) t = t.replace(/(dispute resolution per\s+)(?!\{company\})([^.]+?)(?:’|')s?\s+standard agreement/i, function(m, lead){ return lead + '{company}’s standard agreement'; });
  // "LLC.’s" reads badly — a possessive drops the name's last period
  return t.replace(/\{company\}(?=’|')/g, String(cname||'').replace(/\.+$/,'')).replace(/\{company\}/g, cname || '');
}
// r448: a short section (title + box, up to 10 list items and ~1,500 characters) is kept on one page — no
// "Assumptions heading + one bullet" at the foot of a page. Long sections still flow across pages.
function _pbKeepSmallSections(html){
  var OPEN = '<div class="prop-section"><div class="prop-section-title">';
  var s = String(html||''), out = '', i = 0;
  while (true) {
    var k = s.indexOf(OPEN, i); if (k < 0) { out += s.slice(i); break; }
    var depth = 0, re = /<\/?div\b[^>]*>/gi, m, end = -1; re.lastIndex = k;
    while ((m = re.exec(s))) { if (m[0][1] === '/') { depth--; if (depth === 0) { end = re.lastIndex; break; } } else depth++; }
    if (end < 0) { out += s.slice(i); break; }
    var sec = s.slice(k, end), lis = (sec.match(/<li\b/gi) || []).length, len = _pbText(sec).length;
    out += s.slice(i, k) + ((lis <= 10 && len <= 1500) ? sec.replace(OPEN, '<div class="prop-section pb-section"><div class="prop-section-title">') : sec);
    i = end;
  }
  return out;
}
// r455: "keep this section on one page" only for sections that are SHORT ON THE PAGE. _pbKeepSmallSections guesses by
// letter count; a scope with a pricing table counted as small (1,131 letters) but stood ~2/3 of a page tall, so it jumped
// to page 2 and left page 1 nearly empty (Q-2094, 12/10). A section taller than this share of a page is allowed to
// split; its own paragraphs, list items, table rows and headings still never split (pb-keep / pb-head / the pager).
var _PB_SECTION_MAX = 0.4;
// Print path: measure each kept section at the printed width in the print window and release the tall ones.
function _pbFitSections(doc, pageH, widthCss){
  if (!doc || !doc.body) return 0;
  var body = doc.body, prevW = body.style.width, n = 0;
  if (widthCss) body.style.width = widthCss;
  Array.prototype.forEach.call(doc.querySelectorAll('.pb-section'), function(s){
    if (s.getBoundingClientRect().height > pageH * _PB_SECTION_MAX) { s.classList.remove('pb-section'); n++; }
  });
  body.style.width = prevW;
  return n;
}
if (typeof window !== 'undefined') window._pbFitSections = _pbFitSections;
// r448: the emailed PDF is a picture of the page, so the browser's break rules never apply. Before the picture,
// push any block that would cross a page line (and a heading whose next block would) to the next page.
var _PB_BLOCKS = '.prop-header,.prop-two-col,.prop-section-title,.pb-head,.pb-keep,.pb-section,.prop-wrap h1,.prop-wrap h2,.prop-wrap h3,.prop-wrap h4,.prop-wrap h5,.prop-wrap h6,.scope-box li,.scope-box tr,table.items-table tr,.pricing-summary-table,.exec-box p,.prop-wrap img';
var _PB_HEADS  = '.prop-section-title,.pb-head,h1,h2,h3,h4,h5,h6';
function _pdfPaginate(root, pageH, opts){
  if (!root || !(pageH > 50)) return 0;
  opts = opts || {};   // r450: invoices pass their own blocks (no proposal classes there)
  var BLOCKS = opts.blocks || _PB_BLOCKS, HEADS = opts.heads !== undefined ? opts.heads : _PB_HEADS, SKIP = opts.skipInside === undefined ? '.prop-header,.prop-two-col' : opts.skipInside;
  var pushes = 0;
  for (var guard = 0; guard < 600; guard++) {
    var rootTop = root.getBoundingClientRect().top;
    var els = root.querySelectorAll(BLOCKS), moved = false;
    for (var i = 0; i < els.length && !moved; i++) {
      var el = els[i], r = el.getBoundingClientRect();
      if (el.hasAttribute && el.hasAttribute('data-pb-spacer')) continue;   // r450: a spacer row is never itself pushed (it chained page after page)
      // r449: the letterhead and the two-column "Prepared for / Project details" block move as one piece —
      // never push something inside them (it pushed "Project details" down its own column)
      if (SKIP && el.parentElement && el.parentElement.closest && el.parentElement.closest(SKIP)) continue;
      // r559: a title copy (data-pb-rephead) moves with the row after it — measure and push from the copy
      var _cp = (el.tagName === 'TR' && el.previousElementSibling && el.previousElementSibling.hasAttribute && el.previousElementSibling.hasAttribute('data-pb-rephead')) ? el.previousElementSibling : null;
      if (_cp) r = { top: _cp.getBoundingClientRect().top, bottom: r.bottom };
      var top = r.top - rootTop, bot = r.bottom - rootTop, h = bot - top;
      if (h <= 0 || h > pageH * 0.8) continue;
      // r455: a whole kept section is only moved when it is short — a tall one is left to split between its own blocks
      if (el.classList && el.classList.contains('pb-section') && h > pageH * _PB_SECTION_MAX) continue;
      var pageEnd = (Math.floor(top / pageH) + 1) * pageH;
      // r589 (measured on a 60-line invoice): the browser's own drawing of the PDF copy runs ~1% taller than the copy measured
      // here (r588 drawing: the last row of page 1 ended 2.5 px PAST the page line though it measured 6 px before it), so its
      // bottom border and side lines showed above the repeated column titles. A row must end before the page line by that much.
      var push = bot > pageEnd - (pageEnd * 0.015 + 3);   // 1.5% of the way down + 3 px
      if (!push && HEADS && el.matches && el.matches(HEADS)) {
        // r626 (Joe's WO-904545 PDF: "Labor" left alone at the bottom of page 1): a heading followed by ANOTHER head (a table's
        // own title row) looks through it to the block after — heading, titles and first row stay together.
        var prevBot = r.bottom;
        for (var j = i + 1; j < els.length; j++) {                         // the next block that isn't inside the heading
          if (el.contains(els[j])) continue;
          var nr = els[j].getBoundingClientRect(), nb = nr.bottom - rootTop, nh = nr.bottom - nr.top;
          if (!(nr.top - prevBot < 60)) break;                               // r449: only the block right after the heading counts
          if (nh > 0 && nh <= pageH * 0.8 && nb > pageEnd + 0.5) { push = true; break; }
          if (els[j].matches && els[j].matches(HEADS)) { prevBot = nr.bottom; continue; }
          break;
        }
      }
      if (!push || top >= pageEnd - 0.5) continue;
      var gap = Math.ceil(pageEnd - top) + 1, sp;
      if (el.tagName === 'TR') { sp = document.createElement('tr'); sp.innerHTML = '<td colspan="99" style="height:'+gap+'px;padding:0;border:0;border-left:hidden;border-right:hidden;background:transparent"></td>'; }   // r587: "hidden" stops the table's own side borders running through the gap (the thin strip above repeated titles on pages 2+)
      else { sp = document.createElement('div'); sp.style.cssText = 'height:'+gap+'px;margin:0;padding:0;border:0'; }
      sp.setAttribute('data-pb-spacer','1');
      el.parentNode.insertBefore(sp, _cp || el);
      pushes++; moved = true;
    }
    if (!moved) break;
  }
  return pushes;
}
// r557/r559: a table that runs onto a new page repeats its column titles at the top of that page (the PDF is a picture, so
// the browser's own thead repeat never happens). r559 (seen live on a 3-page invoice): adding a title copy pushed every
// later row down, but the spacers made earlier kept their old heights — a blank strip and a gap appeared on the next page.
// Now each round starts clean: every spacer and title copy is removed, the copies go back before the rows chosen so far,
// the pages are worked out again, and the first row of any new page without titles is added to the list. A copy always
// moves with the row after it (_pdfPaginate). Stops when nothing changes (max 30 rounds).
function _pdfRepeatHeads(root, pageH, opts){
  if (!root || !(pageH > 50)) return 0;
  var want = [];                                                   // rows that start a page and get a title copy
  var clean = function(){ Array.prototype.slice.call(root.querySelectorAll('[data-pb-spacer]')).forEach(function(n){ if (n.parentNode) n.parentNode.removeChild(n); }); };
  for (var round = 0; round < 30; round++) {
    clean();
    want.forEach(function(row){
      var tb = row.closest && row.closest('table'), head = tb && tb.tHead && tb.tHead.rows[0];
      if (!head || !row.parentNode) return;
      var cp = head.cloneNode(true); cp.setAttribute('data-pb-spacer', '1'); cp.setAttribute('data-pb-rephead', '1');
      row.parentNode.insertBefore(cp, row);
    });
    _pdfPaginate(root, pageH, opts);
    var rootTop = root.getBoundingClientRect().top, next = [], tables = root.querySelectorAll('table');
    for (var t = 0; t < tables.length; t++) {
      var tb2 = tables[t], hd = tb2.tHead && tb2.tHead.rows[0];
      if (!hd || !tb2.tBodies.length) continue;
      var hr = hd.getBoundingClientRect(); if (!(hr.bottom - hr.top > 0)) continue;
      var lastPage = Math.floor((hr.top - rootTop) / pageH), rows = tb2.tBodies[0].rows;
      for (var i = 0; i < rows.length; i++) {
        var row2 = rows[i];
        if (row2.hasAttribute('data-pb-spacer')) continue;         // spacers and title copies
        var r = row2.getBoundingClientRect(); if (!(r.bottom - r.top > 0)) continue;
        var pg = Math.floor((r.top - rootTop + 0.5) / pageH);
        if (pg > lastPage) next.push(row2);
        lastPage = Math.max(lastPage, pg);
      }
    }
    var same = next.length === want.length && next.every(function(x, k){ return x === want[k]; });
    want = next;
    if (same) return want.length;
  }
  return want.length;
}
// r450: ONE way to turn a rendered page into a PDF picture — proposals, invoices and managed-services invoices.
// Blocks never cut by a page line (_pdfPaginate), top/bottom margins, a footer "<label> · Page X of Y".
// Measures in the browser's own units (Text Size zoom — rule 121). The caller removes the element afterwards.
// r520: true when a canvas has something drawn on it (a blank white capture means the drawing failed)
function _pdfCanvasHasInk(c){
  try {
    if (!c || !c.width || !c.height) return false;
    var ctx = c.getContext('2d'), step = Math.max(1, Math.floor(c.height / 60));
    for (var y = 0; y < c.height; y += step){ var d = ctx.getImageData(0, y, c.width, 1).data; for (var k = 0; k < d.length; k += 16){ if (d[k] < 200 || d[k+1] < 200 || d[k+2] < 200) return true; } }
    return false;
  } catch(e){ return true; }   // can't read it (tainted) — trust it
}
// r521 (measured 12/17): html2canvas's browser drawing places the page scale×scale pixels right and down
// (it puts the foreignObject at x=scale,y=scale on a canvas already scaled) — 4 px at scale 2, so the PDF sat
// ~2 pt right of center. Copy it back by exactly that amount; the old drawing has no such offset.
function _pdfFoShift(canvas, scale){
  try {
    var d = scale * scale, c = document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height;
    var x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(canvas, -d, -d);
    return c;
  } catch(_s){ return canvas; }
}
// r629: put a block at the bottom of the last page (spacer before it). pageDom = page height in the element's own units.
function _pdfPinBottom(el, pageDom, sel){
  var pin = el.querySelector(sel); if (!pin || !(pageDom > 50)) return 0;
  var top = el.getBoundingClientRect().top, bottom = 0;
  Array.prototype.forEach.call(el.children, function(c){ var r = c.getBoundingClientRect(); if (r.height > 0) bottom = Math.max(bottom, r.bottom - top); });
  if (!(bottom > 0)) return 0;
  var pageEnd = Math.ceil((bottom + 0.5) / pageDom) * pageDom;
  var spare = Math.floor(pageEnd - (pageEnd * 0.015 + 3) - bottom - 2);   // same margin as the pager's push test (r589)
  if (spare < 4) return 0;
  var sp = document.createElement('div'); sp.setAttribute('data-pb-spacer','1'); sp.style.cssText = 'height:'+spare+'px;margin:0;padding:0;border:0';
  pin.parentNode.insertBefore(sp, pin);
  return spare;
}
async function _pdfFromDiv(el, opts){
  opts = opts || {};
  var jspdf = window.jspdf || window.jsPDF;
  var pdf = new (jspdf.jsPDF||jspdf)({ orientation:'p', unit:'px', format: opts.format || 'a4' });   // r521: invoices pass 'letter'
  var pageW = pdf.internal.pageSize.getWidth(), pageH = pdf.internal.pageSize.getHeight();
  var mt = opts.mt != null ? opts.mt : 22, mb = opts.mb != null ? opts.mb : 30;
  // r521 (measured on Joe's laptop): ProBid's Text Size is body{zoom} (110% → the 661 px PDF copy measured 727 px and the
  // drawing came out off-center). Cancel it on the PDF copy while measuring; the drawn copy has no body zoom (onclone).
  var _bz = parseFloat((document.body && document.body.style.zoom) || '') || 1, _prevZoom = el.style.zoom;
  if (_bz !== 1) el.style.zoom = String(1 / _bz);
  try {
  var rw = el.getBoundingClientRect().width || 609;
  var pageDom = (pageH - mt - mb) * rw / pageW;
  try {
    _pdfPaginate(el, pageDom, opts);
    // r557: column titles repeated on each new page (opt-in: invoices). Each copy can push rows down → page again.
    if (opts.repeatHeads) _pdfRepeatHeads(el, pageDom, opts);   // r559: re-pages from clean each round
  } catch(_pe){ console.warn('[pdf] paging skipped', _pe); }
  // r629 (Joe, WO-904545): opts.pinBottom = a block (signature lines) that sits at the BOTTOM of the last page, not bunched
  // under the totals. Measured from the last content's bottom (not the element's padding), with the r589 drift margin.
  try { if (opts.pinBottom) _pdfPinBottom(el, pageDom, opts.pinBottom); } catch(_pb){ console.warn('[pdf] pin skipped', _pb); }
  var rh = el.getBoundingClientRect().height;
  // r518: html2canvas copies the WHOLE page before drawing (live 12/17: ~16,000 app elements, 8.2 s vs 0.5 s) - skip the
  // app's own top-level blocks; only the PDF element (and the page's styles) are needed.
  var _skipApp = function(n){ return !!(n && n.parentElement === document.body && n !== el && !n.contains(el) && !/^(STYLE|LINK|SCRIPT)$/.test(n.tagName)); };
  var _cw = Math.round(rw), _ch = Math.round(rh);
  var _unzoom = function(doc, cl){ try { if (doc && doc.body) doc.body.style.zoom = ''; if (cl) cl.style.zoom = '1'; } catch(_z){} };
  var canvas = null;
  // r520 (measured on Joe's laptop, Windows at 150%): html2canvas re-draws text word piece by word piece with its own
  // letter widths → gaps like "Inc ." / "@tcss .com" and light seams between navy header cells. Letting the BROWSER draw
  // the element (foreignObject) gives exact text and no seams (0.6 s, a 45-line invoice drawn in full). It only draws an
  // element that sits on the screen, so it is moved to the top-left BEHIND the app for the moment of the capture.
  // Any failure or a blank result falls back to the old drawing.
  if (opts.browserDraw) {
    var _prev = el.style.cssText;
    try {
      el.style.left = '0px'; el.style.top = '0px'; el.style.zIndex = '-1';
      canvas = await html2canvas(el, { scale:2, useCORS:true, backgroundColor:'#ffffff', foreignObjectRendering:true, x:0, y:0, scrollX:0, scrollY:0, width:_cw, height:_ch, onclone:_unzoom, ignoreElements:_skipApp });
      if (!_pdfCanvasHasInk(canvas)) canvas = null;
      else canvas = _pdfFoShift(canvas, 2);
    } catch(_fo){ console.warn('[pdf] browser drawing failed — old drawing used', _fo && _fo.message); canvas = null; }
    finally { el.style.cssText = _prev; if (_bz !== 1) el.style.zoom = String(1 / _bz); }
  }
  if (!canvas) canvas = await html2canvas(el, { scale:2, useCORS:true, backgroundColor:'#ffffff', width:_cw, height:_ch, onclone:_unzoom, ignoreElements:_skipApp });
  var slice = Math.floor(pageDom * (rh > 0 ? canvas.height / rh : canvas.width / rw));
  var pages = Math.max(1, Math.ceil((canvas.height - 2) / slice)), foot = String(opts.footer || '');
  // r629 (Joe's WO-904545 PDF had a blank page 2): the document's own bottom padding can run a few pixels past the page line
  // and make a page of nothing. A last page with no ink is dropped (the page count in every footer follows).
  while (pages > 1) {
    var _ly = (pages - 1) * slice, _lh = canvas.height - _ly;
    var _lc = document.createElement('canvas'); _lc.width = canvas.width; _lc.height = Math.max(1, _lh);
    _lc.getContext('2d').drawImage(canvas, 0, _ly, canvas.width, _lh, 0, 0, canvas.width, _lh);
    if (typeof _pdfCanvasHasInk === 'function' && !_pdfCanvasHasInk(_lc)) pages--; else break;
  }
  for (var pi = 0; pi < pages; pi++) {
    if (pi > 0) pdf.addPage();
    var h = Math.min(slice, canvas.height - pi * slice);
    var pc = document.createElement('canvas'); pc.width = canvas.width; pc.height = h;
    var ctx = pc.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pc.width, h);
    ctx.drawImage(canvas, 0, pi * slice, canvas.width, h, 0, 0, canvas.width, h);
    pdf.addImage(pc.toDataURL('image/jpeg', 0.95), 'JPEG', 0, mt, pageW, h * pageW / canvas.width);
    pdf.setFontSize(8); pdf.setTextColor(120, 144, 156);
    if (opts.invoiceFooter) {
      // r541 (Joe 12/18, design-C template): bottom of EVERY page — Page x of y at the right. LAST page — the Remit line
      // (wrapped, left) with "Thank you for your business." on its own line under it. Page 2+ — a small header up top.
      // (r518 drew the left footer and the thank-you on the same line → they overlapped.)
      var _fx = (opts.sideMargin != null ? opts.sideMargin : 48) * pageW / (rw || pageW), _fy = pageH - 34;
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9.5); pdf.setTextColor(74, 83, 99);
      if (pi < pages - 1) pdf.text('Page ' + (pi + 1) + ' of ' + pages, pageW - _fx, pageH - 26, { align:'right' });   // last page: drawn on the footer's bottom line
      if (pi === pages - 1) {
        // r543 (Joe 12/18 2 AM): line 1 "Remit to: name · address" (wraps flush left if long); line 2 "Please include … with
        // your payment. · Thank you for your business." with Page x of y at the right; the whole footer sits low on the page.
        var _rs = String(opts.remit || ''), _lab = /^Remit to:\s*/.test(_rs) ? 'Remit to: ' : '';
        var _body = _rs.slice(_lab.length), _pi = _body.indexOf('Please include'), _l1 = _pi > 0 ? _body.slice(0, _pi).replace(/[\s\u00b7]+$/, '') : _body, _l2 = _pi > 0 ? _body.slice(_pi) : '';
        _l2 = (_l2 ? _l2 + '  \u00b7  ' : '') + 'Thank you for your business.';
        pdf.setFont('helvetica', 'bold'); var _lw = _lab ? pdf.getTextWidth(_lab) : 0; pdf.setFont('helvetica', 'normal');
        var _rl = pdf.splitTextToSize(_l1, pageW - _fx * 2 - _lw);
        var _last = pageH - 26, _ry = _last - 12 * _rl.length;   // baseline of the bottom line, then lines above it
        pdf.setDrawColor(201, 209, 220); pdf.setLineWidth(0.8); pdf.line(_fx, _ry - 14, pageW - _fx, _ry - 14);
        if (_lab) { pdf.setFont('helvetica', 'bold'); pdf.setTextColor(26, 32, 44); pdf.text('Remit to:', _fx, _ry); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(74, 83, 99); }   // bold like the template
        _rl.forEach(function(t, k){ pdf.text(t, k ? _fx : _fx + _lw, _ry + 12 * k); });
        pdf.text(_l2, _fx, _last);
        pdf.text('Page ' + (pi + 1) + ' of ' + pages, pageW - _fx, _last, { align:'right' });
      }
      if (pi > 0 && foot) { pdf.setFontSize(9); pdf.setTextColor(120, 130, 145); pdf.text(foot + ' — continued', _fx, 20); }
    } else {
      pdf.text((foot ? foot + ' · ' : '') + 'Page ' + (pi + 1) + ' of ' + pages, pageW / 2, pageH - 12, { align:'center' });
    }
  }
  } finally { el.style.zoom = _prevZoom || ''; }
  return pdf;
}
var _PB_INV_BLOCKS = 'tbody tr,[data-pb-keep]';   // r450: invoice rows + the blocks the invoice marks
// r448: "check before sending" — reads the proposal as the customer will see it and lists what looks wrong.
// Never changes anything. q = the quote, html = buildPrintHTML(q,'client').
function _pscText(h){
  return String(h||'').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<br\s*\/?>/gi,'\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|table|ul|ol)>/gi,'\n').replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/&rsquo;|&#39;|&#8217;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>')
    .replace(/&[a-z#0-9]+;/gi,' ').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{2,}/g,'\n').trim();
}
function _pscSections(html){
  var out = {}, parts = String(html||'').split('<div class="prop-section-title">');
  for (var i = 1; i < parts.length; i++) {
    var e = parts[i].indexOf('</div>'); if (e < 0) continue;
    var title = _pscText(parts[i].slice(0, e)).toLowerCase();
    out[title] = (out[title] ? out[title] + '\n' : '') + _pscText(parts[i].slice(e + 6));
  }
  return out;
}
function _pscTerm(t){
  t = String(t||'').toLowerCase();
  var m = t.match(/\bnet\s*(\d{1,3})\b/); if (m) return 'net ' + parseInt(m[1],10);
  if (/due\s*(up)?on\s*receipt/.test(t)) return 'due on receipt';
  return '';
}
function quotePreSendCheck(q, html){
  q = q || {}; var out = [];
  var secs = _pscSections(html);
  var scope = secs['scope of work'] || '', exec = secs['executive summary'] || '', terms = secs['terms & conditions'] || '';
  var lines = scope.split('\n').map(function(l){ return l.trim(); }).filter(Boolean);
  var isHead = function(re){ return lines.some(function(l){ return l.length <= 60 && re.test(l); }); };
  if (lines.length && /^scope of work\b/i.test(lines[0]) && lines[0].length <= 40)
    out.push('The Scope of Work starts with its own "Scope of Work" heading, so the title shows twice.');
  if (secs['assumptions'] != null && isHead(/^(clarifications|assumptions|clarifications\s*(and|&)\s*assumptions)\b/i))
    out.push('Your scope has its own Clarifications / Assumptions, and the standard Assumptions section is also on. Turn one off in Proposal sections so they don\'t disagree.');
  if (secs['exclusions'] != null && isHead(/^exclusions\b/i))
    out.push('Your scope has its own Exclusions, and the standard Exclusions section is also on. Turn one off in Proposal sections.');
  if (terms && isHead(/^(terms(\s*(and|&)\s*conditions)?|payment terms)\b/i))
    out.push('Your scope has its own Terms, and the standard Terms & Conditions section is also on. Turn one off in Proposal sections.');
  var qpt = _pscTerm(q.pt), seen = {};
  if (qpt) {
    var re = /\bnet\s*\d{1,3}\b|due\s*(?:up)?on\s*receipt/gi, m, all = scope + '\n' + terms;
    while ((m = re.exec(all))) { var t = _pscTerm(m[0]); if (t && t !== qpt && !seen[t]) { seen[t] = 1; out.push('Payment terms are "' + q.pt + '", but the proposal also says "' + m[0].replace(/\s+/g,' ') + '".'); } }
  }
  var nouns = { camera:'camera', door:'door', drop:'drop', reader:'reader' };
  Object.keys(nouns).forEach(function(n){
    var em = exec.match(new RegExp('\\b(\\d+)[- ](?:data\\s+)?' + n + 's?\\b', 'i')) || exec.match(new RegExp('\\((\\d+)\\s+(?:data\\s+)?' + n + 's?\\)', 'i'));
    if (!em) return;
    // counts written "(12) … cameras" (up to 4 words between) or "12 cameras" — not "125 ft for camera runs"
    var said = parseInt(em[1], 10), max = 0, mm;
    var r2 = new RegExp('\\((\\d+)\\)\\s+(?:[^\\s()]+\\s+){0,4}?' + n + 's?\\b|\\b(\\d+)\\s+' + n + 's?\\b', 'gi');
    while ((mm = r2.exec(scope))) max = Math.max(max, parseInt(mm[1] || mm[2], 10));
    if (max && said !== max && said < max) out.push('The Executive Summary says ' + said + ' ' + n + (said === 1 ? '' : 's') + ', but the scope mentions ' + max + '.');
  });
  var st = String(q.adStreet||'').trim(), ci = String(q.adCity||'').trim(), sa = String(q.adState||'').trim();
  if (st && ci && st.toLowerCase() === ci.toLowerCase()) out.push('The job site street and city are both "' + ci + '".');
  var loc = scope.match(/location:\s*([^\n]+)/i), lc = loc && loc[1].match(/([A-Za-z][A-Za-z .'-]*),\s*([A-Z]{2})\s+\d{5}/);
  if (lc && ci) {
    var city = lc[1].trim(), state = lc[2];
    var cityOff = city.toLowerCase().indexOf(ci.toLowerCase()) < 0 && ci.toLowerCase().indexOf(city.toLowerCase()) < 0;
    if (cityOff || (sa && sa.toUpperCase() !== state)) out.push('The job site says ' + ci + (sa ? ', ' + sa : '') + ', but the scope\'s Location says ' + city + ', ' + state + '.');
  }
  return out;
}
async function _quoteCheckBeforeOut(q, action){
  if (typeof qaGateOut === 'function' && !(await qaGateOut(q, action))) return false;   // r464: internal approval first
  if (typeof qrLoad === 'function') { try { await qrLoad(q); } catch(_){} }   // r466: know the revision before the proposal is built
  try {
    var issues = quotePreSendCheck(q, buildPrintHTML(q, 'client'));
    if (!issues.length) return true;
    return await showConfirm('Before this goes to the customer:\n\n• ' + issues.join('\n• ') + '\n\nNothing has been changed.',
      { title:'Check before ' + (action === 'print' ? 'printing' : 'sending'), okLabel: action === 'print' ? 'Print anyway' : 'Continue', cancelLabel:'Go back and fix' });
  } catch(e) { return true; }   // the check must never stop a send
}

function buildPrintHTML(q, mode) {
  mode = mode || 'client';
  const s = DB.settings || {};
  const b = _brandFor(q);                 // r186: DCC brand resolver (company identity for THIS quote)
  const cname = b.cname || 'TCSS';
  const cphone = b.cphone || '';
  const cemail = b.cemail || '';
  const caddr = b.caddr || '';
  const clic = b.clic || '';
  const cweb = b.cweb || '';
  const ctag = b.ctag || '';
  const _rc = _quoteRepContact(q);   // r411: the quote's rep, not the company-wide Settings person
  const uname = _rc.name;
  const utitle = _rc.title;
  const uphone = _rc.phone;
  const uemail = _rc.email;
  const envLabel = q.envLabel || (ENV_PRESETS[q.env] ? ENV_PRESETS[q.env].label : 'Office');
  const logoDataUrl = b.logoDataUrl || null;

  // Proposal header logo/name block. r271: the DCC logo read ~17% small on quotes vs TCSS (different
  // artwork proportions), so bump DCC's cap ~17% (60→70px / 200→235px); TCSS unchanged.
  var _logoMaxH = b._isDCC ? 70 : 60;
  var _logoMaxW = b._isDCC ? 235 : 200;
  const companyLogoBlock = logoDataUrl
    ? '<img src="' + logoDataUrl + '" style="max-height:'+_logoMaxH+'px;max-width:'+_logoMaxW+'px;object-fit:contain" alt="' + escHtml(cname) + '">'
    : '<div class="prop-company-name">' + escHtml(cname) + '</div>';

  // Executive Summary — reads actual line items to write specific, professional prose
  function getExecSummary() {
    var items    = q.items || [];
    var env      = q.env   || 'office';
    var jt       = q.jt    || 'New Construction';
    var cn       = q.cn    || 'the client';
    var jn       = q.jn    || 'this project';
    var total    = q.total || 0;

    // --- Detect what systems are actually in this quote ---
    var hasCameras     = items.some(function(i){ return /camera|nvr|surveillance|cctv|verkada/i.test(i.desc); });
    var hasVerkada     = items.some(function(i){ return /verkada/i.test(i.desc); });
    var hasAccess      = items.some(function(i){ return /access control|card reader|mag lock|electric strike|door sensor|rex|ac41/i.test(i.desc); });
    var hasStructured  = items.some(function(i){ return /cat6|keystones?|patch panel|structured wiring|low voltage bracket|data outlet|voice.*data/i.test(i.desc); });
    var hasFiber       = items.some(function(i){ return /fiber|os2|om3|splice|media converter/i.test(i.desc); });
    var hasNetworking  = items.some(function(i){ return /switch|wireless|wap|access point|router/i.test(i.desc); });
    var hasIDF         = items.some(function(i){ return /rack|pdu|ups|idf|server rack/i.test(i.desc); });
    var isServiceCall  = jt === 'Service Call' || items.every(function(i){ return /labor|service call|troubleshoot/i.test(i.desc); });

    // Camera count
    var camCount = 0;
    items.forEach(function(i){
      if (/camera|cam\b/i.test(i.desc) && !/nvr|bridge|license|bracket|cable/i.test(i.desc)) {
        camCount += parseFloat(i.qty)||0;
      }
    });

    // Door count for access control
    var doorCount = 0;
    items.forEach(function(i){
      if (/mag lock|electric strike/i.test(i.desc)) doorCount += parseFloat(i.qty)||0;
    });

    // Drop count for structured wiring
    var dropCount = 0;
    items.forEach(function(i){
      if (/keystone|jack\b|data outlet|voice.*data/i.test(i.desc)) dropCount += parseFloat(i.qty)||0;
    });

    // --- Environment-specific tone modifiers ---
    var envContext = {
      office:    { tone: 'with minimal disruption to daily operations', reliability: 'reliable, professional-grade', coverage: 'thorough coverage of all critical areas' },
      warehouse: { tone: 'engineered for the demands of an industrial environment', reliability: 'heavy-duty, industrial-grade', coverage: 'comprehensive coverage across the full facility footprint' },
      exterior:  { tone: 'built to withstand outdoor and harsh-weather conditions', reliability: 'weather-rated, vandal-resistant', coverage: 'complete perimeter and exterior coverage' },
      mixed:     { tone: 'with work coordinated across multiple functional areas',   /* r448: read 'will be completed coordinated…' */ reliability: 'versatile, commercial-grade', coverage: 'consistent coverage throughout all zones' },
      highcplx:  { tone: 'executed by our most experienced installation team', reliability: 'enterprise-grade, high-performance', coverage: 'fully integrated coverage across all systems' }
    };
    var ec = envContext[env] || envContext.office;

    // --- Build system description ---
    var systems = [];
    if (hasCameras) {
      var camDesc = hasVerkada ? 'cloud-managed Verkada' : '';
      var camStr  = camCount > 0
        ? (camCount + '-camera ' + camDesc + ' video surveillance system')
        : (camDesc + ' video surveillance system');
      systems.push(camStr.trim());
    }
    if (hasAccess) {
      var doorStr = doorCount > 0
        ? (doorCount + '-door access control system')
        : 'electronic access control system';
      systems.push(doorStr);
    }
    if (hasStructured) {
      var dropStr = dropCount > 0
        ? ('structured wiring infrastructure (' + dropCount + ' data drops)')
        : 'structured wiring infrastructure';
      systems.push(dropStr);
    }
    if (hasFiber)      systems.push('fiber optic backbone');
    if (hasNetworking && !hasStructured) systems.push('network switching and wireless infrastructure');
    if (hasIDF)        systems.push('IDF rack and distribution equipment');

    // --- Build the summary paragraph ---
    var para1 = '';
    var para2 = '';
    var para3 = '';

    if (isServiceCall) {
      para1 = escHtml(cname) + ' is pleased to provide on-site technical services for ' + escHtml(jn) +
        '. Our certified technicians will diagnose, troubleshoot, and resolve the identified issues efficiently, ' + ec.tone + '.';
      para2 = 'All work will be performed to manufacturer specifications and industry standards, with full documentation provided upon completion. Our goal is to restore full system functionality with minimal downtime.';
    } else if (systems.length === 0) {
      para1 = escHtml(cname) + ' is pleased to present this proposal to ' + escHtml(cn) +
        ' for the ' + escHtml(jn) + ' project. Our team will deliver a complete low voltage installation, ' + ec.tone + ', using ' + ec.reliability + ' components backed by our comprehensive installation warranty.';
    } else if (systems.length === 1) {
      para1 = escHtml(cname) + ' is pleased to present this proposal to ' + escHtml(cn) +
        ' for the installation of a ' + systems[0] + ' at ' + escHtml(jn) + '.';
      para2 = 'This ' + jt.toLowerCase() + ' installation will be completed ' + ec.tone + ', using ' + ec.reliability + ' components selected specifically for this environment. ' +
        'All work will be performed by our certified technicians and backed by our full labor warranty.';
    } else {
      var lastSystem = systems.pop();
      para1 = escHtml(cname) + ' is pleased to present this comprehensive proposal to ' + escHtml(cn) +
        ' for the ' + escHtml(jn) + ' project. This scope includes installation of a ' +
        systems.join(', ') + (systems.length > 1 ? ',' : '') + ' and ' + lastSystem + '.';
      para2 = 'All systems will be installed ' + ec.tone + ' and configured to operate as an integrated solution. ' +
        'We will use ' + ec.reliability + ' components with ' + ec.coverage + ', ensuring long-term performance and reliability.';
    }

    // --- Job-type specific closing sentence ---
    var closings = {
      'New Construction': 'We will coordinate closely with the general contractor and other trades to ensure seamless integration and on-schedule completion.',
      'Remodel': 'Our team has extensive experience working in occupied facilities and will take every precaution to minimize disruption while meeting your project timeline.',
      'Service Call':     'Response time and first-call resolution are our priorities. We stand behind all work performed with our service guarantee.',
      'Upgrade':          'Existing infrastructure will be evaluated and incorporated where appropriate, protecting your prior investment while delivering a modern, capable system.',
      'Addition':         'New systems will be fully integrated with existing infrastructure, providing a unified solution with consistent performance across the entire facility.'
    };
    para3 = closings[jt] || '';

    return [para1, para2, para3].filter(Boolean).join(' ');
  }

  // Items table (client version — no cost shown)
  function itemsTableHTML() {
    const lumpSum = q.lumpSum && q.lumpSum.enabled;
    // Rate var = margin % in margin mode (capped 0-99%), markup % in markup mode (capped 0-500%)
    // No Margin (price at cost): force the per-line sell to COST so the client proposal
    // matches the Pricing Summary / Total (which already honor the bypass). Without this,
    // a bypassed quote printed each line at the stored markup (e.g. $966) while the total
    // showed $700 — a customer-visible mismatch. (Q-2069, 2026-11-02.)
    const _noMargin = !!(q.marginBypass && q.marginBypass.enabled);
    const _isMarkupMode = (q.pricingMode === 'markup');
    const _tm = q.targetMargin !== undefined && q.targetMargin !== null ? q.targetMargin : 35;
    const margin = _noMargin ? 0 : (_isMarkupMode
      ? Math.min(Math.max(_tm/100, 0), 5.0)
      : Math.min(Math.max(_tm/100, 0), 0.99));

    // LUMP SUM MODE — total price as one line, optionally list items below without prices
    if (lumpSum) {
      const label     = q.lumpSum.label || 'Complete Low Voltage Installation';
      // FIX: Use sellBeforeTax (pre-tax subtotal), not q.total (after-tax).
      // Otherwise the tax line below adds onto an already-after-tax number, confusing the customer.
      const lineAmount = fmt(q.sellBeforeTax || q.subtotal || q.total || 0);
      const showItems = q.lumpSum.showItems !== false; // default true
      var rows = '<tr style="border-bottom:1px solid #e8e8e8">' +
        '<td style="padding:8px 12px;width:40px;color:#888">1</td>' +
        '<td style="padding:8px 12px;font-weight:600">' + escHtml(label) + '</td>' +
        '<td style="padding:8px 12px;text-align:center">1</td>' +
        '<td style="padding:8px 12px">LOT</td>' +
        '<td style="padding:8px 12px;text-align:right;white-space:nowrap">' + lineAmount + '</td>' +
        '<td style="padding:8px 12px;text-align:right;font-weight:700;white-space:nowrap">' + lineAmount + '</td>' +
        '</tr>';
      // Optionally list items with qty/description only — no pricing
      if (showItems && q.items && q.items.length > 0) {
        rows += '<tr><td colspan="6" style="padding:6px 12px;background:#f8fafc;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.5px">Included Materials &amp; Scope</td></tr>';
        var _inc = 0;   // r456: comment lines don't take an item number
        q.items.forEach(function(item) {
          if (item.isComment) { if (item.desc) rows += _qCommentRow(item.desc, 6); return; }
          if (!item.desc) return;
          var qty = parseFloat(item.qty)||0;
          rows += '<tr style="border-bottom:1px solid #f5f5f5">' +
            '<td style="padding:5px 12px;color:#aaa;font-size:11px">' + (++_inc) + '</td>' +
            '<td style="padding:5px 12px;font-size:12px;color:#546e7a">' + escHtml(item.desc) + '</td>' +
            '<td style="padding:5px 12px;text-align:center;font-size:12px;color:#546e7a">' + qty + '</td>' +
            '<td style="padding:5px 12px;font-size:12px;color:#546e7a">' + escHtml(item.unit||'ea') + '</td>' +
            '<td></td><td></td>' +
            '</tr>';
        });
      }
      return rows;
    }

    // ITEMIZED MODE
    if (!q.items || q.items.length === 0) return '<p style="color:#666">No line items recorded.</p>';
    var rows = '';
    let rowNum = 0;
    q.items.forEach(function(item) {
      if (item.isComment) { if (item.desc) rows += _qCommentRow(item.desc, 6); return; }
      const qty = parseFloat(item.qty)||0;
      const mc  = parseFloat(item.mc)||0;
      const lh  = parseFloat(item.lh)||0;
      // Items with $0 cost and 0 hours but have labor — show labor-only rows
      // Markup mode: unitSell = mc × (1 + markup)
      // Margin mode: unit sell = cost ÷ (1 − margin) — see qLineMatUnitSell
      let unitSell = qLineMatUnitSell(item, margin, _isMarkupMode);   // r644: fixed-price lines sell as typed
      // Include THIS line's labor (install hours × labor rate) so labor-bearing lines
      // show a real price instead of "—". Line total = material sell + labor; the lines
      // therefore sum to the pre-tax subtotal (matches the Pricing Summary).
      const _laborRate = parseFloat(q.laborRate) || 100;
      const lineTotal  = (unitSell * qty) + qLineLabor(item, _laborRate);   // r168: per-line labor
      const lineUnit   = qty > 0 ? lineTotal / qty : lineTotal;
      rowNum++;
      rows += '<tr style="border-bottom:1px solid #e8e8e8">';
      rows += '<td style="padding:8px 12px;width:40px;color:#888">' + rowNum + '</td>';
      rows += '<td style="padding:8px 12px">' + escHtml(item.desc || 'Item') + '</td>';
      rows += '<td style="padding:8px 12px;text-align:center">' + qty + '</td>';
      rows += '<td style="padding:8px 12px">' + escHtml(item.unit||'ea') + '</td>';
      rows += '<td style="padding:8px 12px;text-align:right;white-space:nowrap">' + (lineTotal > 0 ? fmt(lineUnit) : '—') + '</td>';
      rows += '<td style="padding:8px 12px;text-align:right;font-weight:600;white-space:nowrap">' + (lineTotal > 0 ? fmt(lineTotal) : '—') + '</td>';
      rows += '</tr>';
    });

    // Per diem / travel rows (if any)
    const pd = q.perDiem;
    if (pd) {
      const pdAfter = pd.afterMarkup || 0;
      if (pdAfter > 0) {
        const pdParts = [];
        if (pd.men > 0 && pd.days > 0) pdParts.push(pd.men + ' men × ' + pd.days + ' days per diem');
        if (pd.rooms > 0 && pd.nights > 0) pdParts.push(pd.rooms + ' room(s) × ' + pd.nights + ' night(s) lodging');
        if (pd.trips > 0) pdParts.push((pd.travelDesc||'Travel') + ' × ' + pd.trips + ' trip(s)');
        rowNum++;
        rows += '<tr style="border-bottom:1px solid #e8e8e8;background:#f9f6ff">';
        rows += '<td style="padding:8px 12px;color:#888">' + rowNum + '</td>';
        rows += '<td style="padding:8px 12px;color:#4527a0"><strong>Per Diem / Travel</strong><br><span style="font-size:11px;color:#7e57c2">' + escHtml(pdParts.join(' · ')) + '</span></td>';
        rows += '<td style="padding:8px 12px;text-align:center">1</td>';
        rows += '<td style="padding:8px 12px">LOT</td>';
        rows += '<td style="padding:8px 12px;text-align:right;white-space:nowrap">' + fmt(pdAfter) + '</td>';
        rows += '<td style="padding:8px 12px;text-align:right;font-weight:700;color:#4527a0;white-space:nowrap">' + fmt(pdAfter) + '</td>';
        rows += '</tr>';
      }
    }
    return rows;
  }

  // r104 — Material + Labor itemization. Same per-line math as the itemized branch above, but the
  // material sell and the installation labor are shown in their OWN columns instead of one combined
  // line total. style 'split' = columns only; 'summary' = a materials-vs-labor band + the columns.
  // q.showLaborHours adds the install hours beside each labor price. Totals still live in the
  // Pricing Summary section below, so this changes presentation only — never the math.
  function splitItemsSectionHTML(style) {
    if (!q.items || q.items.length === 0) return '<p style="color:#666">No line items recorded.</p>';
    var _noMargin = !!(q.marginBypass && q.marginBypass.enabled);
    var _isMarkup = (q.pricingMode === 'markup');
    var _tm = (q.targetMargin !== undefined && q.targetMargin !== null) ? q.targetMargin : 35;
    var margin = _noMargin ? 0 : (_isMarkup ? Math.min(Math.max(_tm/100,0),5.0) : Math.min(Math.max(_tm/100,0),0.99));
    var _laborRate = parseFloat(q.laborRate) || 100;
    var showHrs = !!q.showLaborHours;
    var matTot = 0, labTot = 0, rows = '', n = 0;
    q.items.forEach(function(item){
      if (item.isComment) { if (item.desc) rows += _qCommentRow(item.desc, 6); return; }
      var qty = parseFloat(item.qty)||0, mc = parseFloat(item.mc)||0, lh = parseFloat(item.lh)||0;
      var unitSell = qLineMatUnitSell(item, margin, _isMarkup);   // r644
      var matSell = unitSell * qty;
      var labor = qLineLabor(item, _laborRate);   // r168: hours×effective rate + flat (per-line OT/custom)
      if (matSell <= 0 && labor <= 0) return;
      matTot += matSell; labTot += labor; n++;
      var hrsTxt = (showHrs && labor > 0) ? ' <span style="color:#90a4ae;font-weight:400;font-size:11px">&middot; ' + (Math.round(qty*lh*10)/10) + ' hrs</span>' : '';
      rows += '<tr>' +
        '<td style="padding:8px 12px;color:#888;width:34px">' + n + '</td>' +
        '<td style="padding:8px 12px"><strong style="color:#0d1b2a">' + escHtml(item.desc||'Item') + '</strong>' +
          '<span style="display:block;font-size:11px;color:#90a4ae">' + qty + ' ' + escHtml(item.unit||'ea') + '</span></td>' +
        '<td style="padding:8px 12px;text-align:right;color:#1565c0;font-weight:600;white-space:nowrap">' + (matSell > 0 ? fmt(matSell) : '&mdash;') + '</td>' +
        '<td style="padding:8px 12px;text-align:right;color:#b45309;font-weight:600;white-space:nowrap">' + (labor > 0 ? (fmt(labor) + hrsTxt) : '&mdash;') + '</td>' +
        '<td style="padding:8px 12px;text-align:right;font-weight:700;color:#0d1b2a;white-space:nowrap">' + fmt(matSell + labor) + '</td>' +
      '</tr>';
    });
    // Per diem / travel keeps its own row (amount in the total column) to match the Pricing Summary.
    var pd = q.perDiem, pdAfter = pd ? (pd.afterMarkup || q.perDiemCost || 0) : (q.perDiemCost || 0);
    if (pdAfter > 0) {
      n++;
      rows += '<tr style="background:#f9f6ff">' +
        '<td style="padding:8px 12px;color:#888">' + n + '</td>' +
        '<td style="padding:8px 12px;color:#4527a0"><strong>Per Diem / Travel</strong></td>' +
        '<td style="padding:8px 12px;text-align:right;color:#b0bec5">&mdash;</td>' +
        '<td style="padding:8px 12px;text-align:right;color:#b0bec5">&mdash;</td>' +
        '<td style="padding:8px 12px;text-align:right;font-weight:700;color:#4527a0;white-space:nowrap">' + fmt(pdAfter) + '</td>' +
      '</tr>';
    }
    var table = '<table class="items-table"><thead><tr>' +
      '<th>#</th><th>Description</th>' +
      '<th style="text-align:right">Materials</th>' +
      '<th style="text-align:right">Install Labor</th>' +
      '<th style="text-align:right">Item Total</th></tr></thead><tbody>' + rows + '</tbody></table>';
    var legend = '<div style="display:flex;gap:18px;flex-wrap:wrap;font-size:11.5px;color:#607d8b;margin:2px 0 8px">' +
      '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#1565c0;margin-right:5px;vertical-align:middle"></span>Equipment &amp; materials</span>' +
      '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#b45309;margin-right:5px;vertical-align:middle"></span>Professional installation labor</span></div>';
    if (style === 'summary') {
      var sysTot = matTot + labTot;
      var labPct = sysTot > 0 ? Math.round(labTot / sysTot * 100) : 0;
      var matPct = 100 - labPct;
      var band = '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">' +
        '<div style="flex:1;min-width:190px;border:1px solid #e6edf2;border-top:4px solid #1565c0;border-radius:8px;padding:12px 15px">' +
          '<div style="font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#1565c0">Equipment &amp; Materials</div>' +
          '<div style="font-size:24px;font-weight:800;color:#0d1b2a;line-height:1.1;margin-top:3px">' + fmt(matTot) + '</div>' +
          '<div style="font-size:11px;color:#90a4ae;margin-top:2px">Cameras, controllers, cabling &amp; hardware</div></div>' +
        '<div style="flex:1;min-width:190px;border:1px solid #e6edf2;border-top:4px solid #b45309;border-radius:8px;padding:12px 15px">' +
          '<div style="font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#b45309">Professional Installation</div>' +
          '<div style="font-size:24px;font-weight:800;color:#0d1b2a;line-height:1.1;margin-top:3px">' + fmt(labTot) + '</div>' +
          '<div style="font-size:11px;color:#90a4ae;margin-top:2px">Mounting, terminations, programming &amp; commissioning</div></div></div>' +
        '<div style="height:12px;border-radius:999px;overflow:hidden;display:flex;border:1px solid #e6edf2;margin-bottom:3px">' +
          '<div style="width:' + matPct + '%;background:#1565c0"></div><div style="width:' + labPct + '%;background:#b45309"></div></div>' +
        '<div style="display:flex;justify-content:space-between;font-size:11px;color:#90a4ae;margin-bottom:10px"><span>Materials ' + matPct + '%</span><span>Labor ' + labPct + '%</span></div>';
      return band + table;
    }
    return legend + table;
  }

  // r104 — the Equipment/Materials/Installation section, rendered per the quote's itemization style.
  // Lump sum and the default 'combined' style keep the EXACT original table (backward compatible).
  function itemsSectionHTML() {
    var isLump = !!(q.lumpSum && q.lumpSum.enabled);
    var style = isLump ? 'combined' : (q.itemStyle || 'combined');
    var inner;
    if (style === 'split' || style === 'summary') {
      inner = splitItemsSectionHTML(style);
    } else {
      inner = '<table class="items-table"><thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Unit</th><th style="text-align:right">Unit Price</th><th style="text-align:right">Total</th></tr></thead><tbody>' + itemsTableHTML() + '</tbody></table>';
    }
    return '<div class="prop-section"><div class="prop-section-title">Equipment, Materials &amp; Installation</div>' +
      inner +
      (getLaborBannerOn() ? '<div style="background:#e8f5e9;padding:10px 16px;margin-top:8px;border-radius:6px;font-size:13px;color:#1b5e20"><strong>Installation Labor included</strong> &mdash; All labor necessary for professional installation of the above scope is included in this proposal.</div>' : '') +
    '</div>';
  }

  // r108 — CLIENT proposal: show equipment rental + delivery/pickup as a visible section so the
  // customer sees what the equipment portion is (it's already inside the Total Investment via
  // calcTotals). Rentals and the one-time Delivery & Pickup each get their own line. Hidden for
  // lump-sum (single-price) presentations, and skipped in internal mode (that copy has its own).
  function equipmentClientSectionHTML() {
    var rows = q.equipmentRows || [];
    var deliv = parseFloat(q.equipDelivery) || 0;
    var anyRental = rows.some(function(r){ return (parseFloat(r.days)||0)*(parseFloat(r.dailyRate)||0) > 0; });
    if (!anyRental && deliv <= 0) return '';
    var body = '', sub = 0;
    rows.forEach(function(r){
      var days = parseFloat(r.days)||0, rate = parseFloat(r.dailyRate)||0, cost = days*rate;
      if (cost <= 0) return;
      sub += cost;
      var typeInfo = EQUIPMENT_TYPES.find(function(t){ return t.id === r.type; });
      var name = typeInfo ? typeInfo.name : (r.type || 'Equipment');
      body += '<tr style="border-bottom:1px solid #e8e8e8">' +
        '<td style="padding:8px 12px">' + escHtml(name) + '</td>' +
        '<td style="padding:8px 12px;text-align:center">' + days + ' day' + (days===1?'':'s') + '</td>' +
        '<td style="padding:8px 12px;text-align:right">' + fmt(rate) + '/day</td>' +
        '<td style="padding:8px 12px;text-align:right;font-weight:600">' + fmt(cost) + '</td></tr>';
    });
    if (deliv > 0) {
      sub += deliv;
      body += '<tr style="border-bottom:1px solid #e8e8e8;background:#f0f7ff">' +
        '<td style="padding:8px 12px" colspan="3">🚚 Delivery &amp; Pickup</td>' +
        '<td style="padding:8px 12px;text-align:right;font-weight:600">' + fmt(deliv) + '</td></tr>';
    }
    return '<div class="prop-section"><div class="prop-section-title">Equipment Rental &amp; Delivery</div>' +
      '<table class="items-table"><thead><tr><th>Item</th><th style="text-align:center">Duration</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th></tr></thead><tbody>' + body + '</tbody>' +
      '<tfoot><tr><td colspan="3" style="padding:8px 12px;text-align:right;font-weight:700">Equipment Subtotal</td><td style="padding:8px 12px;text-align:right;font-weight:800;color:#1565c0">' + fmt(sub) + '</td></tr></tfoot></table>' +
      '<div style="font-size:11px;color:#607d8b;margin-top:6px;font-style:italic">Equipment rental and delivery/pickup are included in the Total Investment below.</div></div>';
  }

  // Internal section (only shown in internal mode)
  function internalSectionHTML() {
    if (mode !== 'internal') return '';
    // V5: equipment summary
    let eqHtml = '';
    if (q.equipmentRows && q.equipmentRows.length > 0) {
      eqHtml = '<tr><td colspan="2" style="padding-top:8px;font-weight:700;color:#856404">Equipment Rentals</td></tr>';
      q.equipmentRows.forEach(function(r) {
        const typeInfo = EQUIPMENT_TYPES.find(function(t){ return t.id === r.type; });
        const name = typeInfo ? typeInfo.name : r.type;
        const cost = (parseFloat(r.days)||0) * (parseFloat(r.dailyRate)||0);
        eqHtml += '<tr><td style="padding-left:12px">' + escHtml(name) + ' × ' + r.days + ' day(s) @ $' + r.dailyRate + '/day</td><td style="text-align:right">' + fmt(cost) + '</td></tr>';
      });
      eqHtml += '<tr><td style="font-weight:700">Total Equipment Cost</td><td style="text-align:right;font-weight:700">' + fmt(q.equipmentCost||0) + '</td></tr>';
    }
    // V5: permit summary
    let permitHtml = '';
    if (q.permits) {
      const p = q.permits;
      const listed = [];
      if (p.lv) listed.push('Low Voltage');
      if (p.elec) listed.push('Electrical');
      if (p.other) listed.push('Other' + (p.otherText ? ': ' + p.otherText : ''));
      permitHtml = '<tr><td colspan="2" style="padding-top:8px;font-weight:700;color:#856404">Permit Status</td></tr>' +
        '<tr><td>Permits Required</td><td style="text-align:right">' + (listed.length ? listed.join(', ') : 'None identified') + '</td></tr>' +
        '<tr><td>Permit Coordinator</td><td style="text-align:right">' + escHtml(p.coord||'—') + '</td></tr>';
    }
    // V5: margin floor
    const floorHtml = q.marginFloor ? '<tr><td colspan="2" style="padding-top:8px;font-weight:700;color:#856404">Margin Floor</td></tr><tr><td>Floor for ' + escHtml(q.jt||'Job') + '</td><td style="text-align:right">' + pct(q.marginFloor) + '</td></tr><tr><td>Status</td><td style="text-align:right;font-weight:700;color:' + (q.belowMarginFloor?'#c62828':'#2e7d32') + '">' + (q.belowMarginFloor ? '⚠️ BELOW FLOOR — Approval Required' : '✓ Above Floor') + '</td></tr>' : '';

    // V6: per diem summary for internal copy
    let pdHtml = '';
    if (q.perDiem && q.perDiemCost > 0) {
      const pd = q.perDiem;
      pdHtml = '<tr><td colspan="2" style="padding-top:8px;font-weight:700;color:#856404">Per Diem / Travel</td></tr>';
      if (pd.men > 0 && pd.days > 0) pdHtml += '<tr><td style="padding-left:12px">Per Diem: ' + pd.men + ' men × ' + pd.days + ' days @ $' + pd.rate + '/day</td><td style="text-align:right">' + fmt((pd.men*pd.days*(pd.rate||0))) + '</td></tr>';
      if (pd.rooms > 0 && pd.nights > 0) pdHtml += '<tr><td style="padding-left:12px">Lodging: ' + pd.rooms + ' room(s) × ' + pd.nights + ' nights @ $' + pd.lodgingRate + '/night</td><td style="text-align:right">' + fmt((pd.rooms*pd.nights*(pd.lodgingRate||0))) + '</td></tr>';
      if (pd.trips > 0) pdHtml += '<tr><td style="padding-left:12px">' + escHtml(pd.travelDesc||'Travel') + ' × ' + pd.trips + ' trip(s) @ $' + pd.travelRate + '</td><td style="text-align:right">' + fmt((pd.trips*(pd.travelRate||0))) + '</td></tr>';
      pdHtml += '<tr><td style="padding-left:12px;color:#7e57c2">After ' + ((DB.settings.perDiemMarkup||0)) + '% markup</td><td style="text-align:right;font-weight:700;color:#4527a0">' + fmt(q.perDiemCost||0) + '</td></tr>';
    }

    // r707: % off MSRP used per vendor on this quote (the editor's deal-reg box), so a reviewer sees it at a glance.
    let vdHtml = '';
    const _vd = (typeof qqVendorDiscountRows === 'function') ? qqVendorDiscountRows(q) : [];
    if (_vd.length) {
      vdHtml = '<tr><td colspan="2" style="padding-top:8px;font-weight:700;color:#856404">Discount off MSRP</td></tr>';
      _vd.forEach(function(r){
        const _n = r.n + ' item' + (r.n !== 1 ? 's' : '');
        vdHtml += r.pct > 0
          ? '<tr><td style="padding-left:12px">' + escHtml(r.vendor) + ' — ' + pct(r.pct) + ' off MSRP · ' + _n + ' · list ' + fmt(r.msrpSub) + '</td><td style="text-align:right">cost ' + fmt(r.costSub) + '</td></tr>'
          : '<tr><td style="padding-left:12px;color:#c62828;font-weight:600">' + escHtml(r.vendor) + ' — no discount entered (cost = full MSRP) · ' + _n + '</td><td style="text-align:right">list ' + fmt(r.msrpSub) + '</td></tr>';
      });
    }
    return '<div style="background:#fff3cd;border:1px solid #ffc107;padding:14px;border-radius:6px;margin:18px 0"><h4 style="color:#856404;margin-bottom:10px;font-size:13px;text-transform:uppercase">INTERNAL PRICING ANALYSIS — NOT FOR CLIENT DISTRIBUTION</h4><table style="width:100%;font-size:12px"><tbody><tr><td>Material / Equipment Cost</td><td style="text-align:right;font-weight:600">' + fmt(q.totalMaterialCost||0) + '</td></tr>' + vdHtml + '<tr><td>Labor Hours (Estimated)</td><td style="text-align:right">' + ((q.totalLaborHours||0).toFixed(2)) + ' hrs</td></tr><tr><td>Labor Sell (' + escHtml(laborRateNote(q.laborSell, q.totalLaborHours, q.laborRate) || (fmt(q.laborRate||0) + '/hr')) + ')</td><td style="text-align:right">' + fmt(q.laborSell||0) + '</td></tr>' + eqHtml + pdHtml + '<tr><td>Total True Cost</td><td style="text-align:right;font-weight:700;border-top:1px solid #ccc;padding-top:4px">' + fmt(q.totalCost||0) + '</td></tr><tr><td>Target Margin</td><td style="text-align:right">' + pct(q.targetMargin||35) + '</td></tr><tr><td>Achieved Margin</td><td style="text-align:right;font-weight:700;color:' + (q.achievedMargin>=35?'#2e7d32':q.achievedMargin>=25?'#e65100':'#c62828') + '">' + pct(q.achievedMargin||0) + '</td></tr><tr><td>Pricing Health</td><td style="text-align:right;font-weight:700">' + (q.pricingHealth||'N/A') + '</td></tr>' + floorHtml + permitHtml + '</tbody></table></div>';
  }

  const validUntil = q.vu ? calDate(q.vu).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'}) : 'Upon request';
  const quoteDate = q.dt ? calDate(q.dt).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'}) : new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});

  const propCSS = 'body{font-family:"Segoe UI",Arial,sans-serif;color:#1a1a2e;background:#fff;margin:0;padding:0}' +
  '.prop-wrap{max-width:900px;margin:0 auto;padding:30px 40px}' +
  '@media print{.prop-wrap{padding:0 12px}.no-print{display:none!important}}' +   // r448: the page margins come from @page (printQuote)
  // r448: page breaks that look planned — a heading stays with what follows, short blocks / list items / rows /
  // the price summary / the signature block never split, a split box keeps its edges on every page.
  '.prop-section-title,.pb-head,.prop-wrap h1,.prop-wrap h2,.prop-wrap h3,.prop-wrap h4,.prop-wrap h5,.prop-wrap h6{break-after:avoid;page-break-after:avoid}' +
  '.pb-keep,.scope-box li,.scope-box tr,table.items-table tr,.pricing-summary-table,.sig-block,.pb-section{break-inside:avoid;page-break-inside:avoid}' +
  '.prop-wrap p{orphans:3;widows:3}' +
  'table.items-table thead{display:table-header-group}' +
  '.scope-box,.exec-box{-webkit-box-decoration-break:clone;box-decoration-break:clone}' +
  '.prop-header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1565c0;padding-bottom:18px;margin-bottom:22px}' +
  '.prop-company-name{font-size:26px;font-weight:900;color:#0d1b2a;letter-spacing:-0.5px}' +
  '.prop-company-sub{font-size:13px;color:#607d8b;margin-top:4px;line-height:1.6}' +
  '.prop-doc-info{text-align:right;font-size:12px;color:#455a64;line-height:2}' +
  '.prop-doc-num{font-size:18px;font-weight:800;color:#1565c0}' +
  '.prop-section{margin-bottom:22px}' +
  '.prop-section-title{font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:1px;color:#1565c0;border-bottom:2px solid #e3f2fd;padding-bottom:6px;margin-bottom:12px}' +
  '.prop-two-col{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:18px}' +
  '.info-block{font-size:13px;line-height:1.9;color:#37474f}' +
  '.info-block strong{color:#0d1b2a;font-weight:700}' +
  '.exec-box{background:#f0f7ff;border-left:4px solid #1565c0;padding:16px 20px;border-radius:0 8px 8px 0;font-size:13px;line-height:1.8;color:#37474f;margin-bottom:18px}' +
  '.exec-box p{margin:0 0 10px 0}' +
  '.exec-box p:last-child{margin-bottom:0}' +
  '.scope-box{background:#f8f9fa;border-radius:8px;padding:14px 18px;font-size:13px;line-height:1.7;color:#37474f;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
  '.scope-box hr{border:none;height:1px;background:#cbd5de;margin:12px 0}' +
  '.scope-box h3{font-size:13.5px;font-weight:700;color:#1f3b57;margin:12px 0 4px}' +
  '.scope-box h3:first-child,.scope-box h4:first-child,.scope-box p:first-child{margin-top:0}' +
  '.scope-box h4{font-size:12.5px;font-weight:700;color:#37474f;margin:10px 0 3px}' +
  '.scope-box p{margin:6px 0}' +
  '.scope-box ul,.scope-box ol{padding-left:22px;margin:4px 0}' +
  '.scope-box li{margin:3px 0}' +
  '.scope-box table.scope-tbl{margin:8px 0;background:#fff}.scope-box .scope-tbl tr{page-break-inside:avoid;break-inside:avoid}' +   // r427: pasted tables (a price row never splits across pages)
  '.scope-box strong{font-weight:700}' +
  '.scope-box em{font-style:italic}' +
  '.scope-box blockquote{margin:6px 0 6px 14px;padding-left:12px;border-left:3px solid #cfd8dc;color:#546e7a}' +
  'table.items-table{width:100%;border-collapse:collapse;font-size:13px;margin:10px 0}' +
  'table.items-table th{background:#1565c0;color:#fff;padding:10px 12px;text-align:left;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px}' +
  'table.items-table th:last-child,table.items-table th:nth-last-child(2){text-align:right}' +
  '.pricing-summary-table{width:100%;font-size:13px;border-collapse:collapse}' +
  '.pricing-summary-table td{padding:7px 12px}' +
  '.pricing-summary-table tr.total-row td{font-size:16px;font-weight:900;color:#0d1b2a;border-top:2px solid #1565c0;padding-top:12px}' +
  '.pricing-summary-table tr.sub-row td:last-child{text-align:right}' +
  '.pricing-summary-table tr.sub-row td:first-child{color:#546e7a}' +
  '.assumption-list li{font-size:12px;color:#546e7a;line-height:1.9}' +
  '.sig-block{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:24px}' +
  '.sig-line{border-top:1px solid #999;padding-top:6px;margin-top:30px;font-size:12px;color:#607d8b}' +
  '.service-offer-box{background:#e8f5e9;border:1px solid #a5d6a7;border-radius:8px;padding:14px;font-size:12px;color:#1b5e20;margin:14px 0}';

  // Body content only — no DOCTYPE/html wrapper (modal injects this as innerHTML)
  let bodyContent = '<style>' + propCSS + `


/* ===== STAGE 4: LIFECYCLE + CONTROL LAYER ===== */
.qq-stage4-shell{background:linear-gradient(135deg,#ffffff,#f7fbff);border:1.5px solid #d7e9ff;border-radius:14px;padding:14px 16px;margin:0 0 14px;box-shadow:0 3px 12px rgba(21,101,192,.07)}
.qq-stage4-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.qq-stage4-num{font-size:24px;font-weight:900;color:#0d1b2a;letter-spacing:-.4px}
.qq-stage4-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px}
.qq-stage4-total{font-size:28px;font-weight:900;color:#1565c0;letter-spacing:-.5px}
.qq-stage4-sub{font-size:12px;color:#607d8b;font-weight:600}
.qq-stage4-flow{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.qq-stage4-step{position:relative;padding:10px 12px;border-radius:12px;background:#edf2f7;border:1px solid #dbe5ee;min-height:54px;display:flex;flex-direction:column;justify-content:center;transition:all .18s ease}
.qq-stage4-step.active{background:linear-gradient(135deg,#1565c0,#1e88e5);border-color:#1565c0;box-shadow:0 6px 16px rgba(21,101,192,.24)}
.qq-stage4-step.done{background:#e8f5e9;border-color:#a5d6a7}
.qq-stage4-step-label{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:#607d8b}
.qq-stage4-step-value{font-size:13px;font-weight:800;color:#0d1b2a;margin-top:2px}
.qq-stage4-step.active .qq-stage4-step-label,.qq-stage4-step.active .qq-stage4-step-value{color:#fff}
.qq-stage4-step.done .qq-stage4-step-label{color:#2e7d32}
.qq-stage4-step.done .qq-stage4-step-value{color:#1b5e20}
.qq-stage4-status{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;border:1px solid transparent}
.qq-stage4-status.draft{background:#eceff1;color:#546e7a;border-color:#cfd8dc}
.qq-stage4-status.ready{background:#e3f2fd;color:#1565c0;border-color:#90caf9}
.qq-stage4-status.sent{background:#fff3e0;color:#e65100;border-color:#ffcc80}
.qq-stage4-status.followup{background:#f3e5f5;color:#6a1b9a;border-color:#ce93d8}
.qq-stage4-status.approved{background:#e8f5e9;color:#2e7d32;border-color:#a5d6a7}
.qq-stage4-status.declined{background:#ffebee;color:#c62828;border-color:#ef9a9a}
.qq-stage4-hint{font-size:12px;color:#546e7a;margin-top:10px;line-height:1.45}
#qq-smart-action{min-width:150px;justify-content:center}
@media(max-width:768px){.qq-stage4-flow{grid-template-columns:1fr 1fr}.qq-stage4-total{font-size:24px}.qq-stage4-num{font-size:22px}}

/* ===== STEP 2 SAFE UI TIGHTENING ===== */
.card:hover,.stat-card:hover,.job-card:hover{box-shadow:0 6px 16px rgba(0,0,0,.08)}
.btn:hover{transform:translateY(-1px)}
.nav-item,.tab-btn,.inv-tab,.rpt-tab,.mob-nav-item,.cat-item,.tpl-card,.job-card,.stat-card,.card,.btn{transition:all .18s ease}
input,select,textarea{min-height:38px}
textarea{min-height:90px}
table{font-size:12.5px}
.empty-state{padding:44px 20px}
.page-header h2{letter-spacing:-.2px}

</style><div class="prop-wrap">`;

  // HEADER
  bodyContent +=
  '<div class="prop-header">' +
  '<div>' + companyLogoBlock +
  '<div class="prop-company-sub">' +
  (caddr ? escHtml(caddr) + '<br>' : '') +
  (cphone ? 'Tel: ' + escHtml(cphone) + ' ' : '') +
  (cemail ? '| ' + escHtml(cemail) + ' ' : '') +
  (cweb ? '| ' + escHtml(cweb) : '') +
  (clic ? '<br>License: ' + escHtml(clic) : '') +
  (ctag ? '<br><em>' + escHtml(ctag) + '</em>' : '') +
  '</div></div>' +
  '<div class="prop-doc-info">' +
  '<div class="prop-doc-num">PROPOSAL ' + escHtml(q.num||'') + '</div>' +
  '<div>Date: ' + quoteDate + '</div>' +
  '<div>Valid Until: ' + escHtml(validUntil) + '</div>' +
  ((typeof qrLabel === 'function') ? qrLabel(q) : '') +   // r466: "Revision: Rev N — date"
  (uname ? '<div>Prepared by: ' + escHtml(uname) + (utitle ? ' — ' + escHtml(utitle) : '') + '</div>' : '') +
  (uphone ? '<div>' + escHtml(uphone) + '</div>' : '') +
  (uemail ? '<div>' + escHtml(uemail) + '</div>' : '') +
  '</div></div>' +

  // CUSTOMER + PROJECT
  '<div class="prop-two-col">' +
  '<div class="prop-section"><div class="prop-section-title">Prepared For</div>' +
  '<div class="info-block">' +
  '<strong style="font-size:15px">' + escHtml(q.cn||'') + '</strong><br>' +
  (function(){ var _c=(DB.customers||[]).find(function(x){return x.id===q.customerId || (x.name||'').toLowerCase()===(q.cn||'').toLowerCase();}); return (_c&&_c.accountNumber)?('<span style="color:#90a4ae;font-size:11px">Account #'+escHtml(_c.accountNumber)+'</span><br>'):''; })() +
  (q.contactName ? '<span style="color:#1565c0;font-weight:600">' + escHtml(q.contactName) + '</span>' + (q.contactTitle ? ' &nbsp;·&nbsp; <span style="color:#607d8b;font-size:12px">' + escHtml(q.contactTitle) + '</span>' : '') + '<br>' : '') +
  (q.ph ? '<span style="color:#546e7a">&#128222; ' + escHtml(q.ph) + '</span><br>' : '') +
  (q.em ? '<span style="color:#546e7a">&#9993; ' + escHtml(q.em) + '</span><br>' : '') +
  // r339: "Prepared For" shows the CUSTOMER's address (from the customer record); the job site goes under Project Details.
  (function(){ var _c=(DB.customers||[]).find(function(x){return x.id===q.customerId || (q.cn && (x.name||'').toLowerCase()===(q.cn||'').toLowerCase());}); var _a=_c?quoteSiteAddress({adStreet:_c.street||_c.address||'', adCity:_c.city||'', adState:_c.state||'', adZip:_c.zip||''}):''; return _a?'<span style="color:#546e7a">' + escHtml(_a) + '</span>':''; })() +
  '</div></div>' +
  '<div class="prop-section"><div class="prop-section-title">Project Details</div>' +
  '<div class="info-block">' +
  (q.jn ? '<strong>Job Name:</strong> ' + escHtml(q.jn) + '<br>' : '') +
  (quoteSiteAddress(q) ? '<strong>Job Site:</strong> ' + escHtml(quoteSiteAddress(q)) + '<br>' : '') +
  '<strong>Type:</strong> ' + escHtml(q.jt||'') + '<br>' +
  '<strong>Environment:</strong> ' + escHtml(envLabel) + '<br>' +
  (q.rep ? '<strong>Sales Rep:</strong> ' + escHtml(q.rep) + '<br>' : '') +
  '</div></div></div>' +

  // EXECUTIVE SUMMARY — respects per-quote toggle
  (function(){
    var ps = q.proposalSections || {};
    if (ps.showExecSummary === false) return '';
    var text = (q.execSummary && q.execSummary.trim()) ? q.execSummary : getExecSummary();
    // r30: a custom Executive override may now be rich HTML; the auto summary is still plain text.
    var _isHtml = /<[a-z!\/][^>]*>/i.test(text);
    var inner = _isHtml
      ? cleanScopeHtml(text)
      : text.split(/\n+/).filter(Boolean).map(function(p){ return '<p>' + p + '</p>'; }).join('');
    return '<div class="prop-section">' +
      '<div class="prop-section-title">Executive Summary</div>' +
      '<div class="exec-box" id="prop-exec-box">' + inner + '</div></div>';
  })() +

  // SCOPE — preserve the pasted (Word/Docs) formatting so the proposal looks like the source doc.
  (q.notes ? '<div class="prop-section"><div class="prop-section-title">Scope of Work</div><div class="scope-box">' + _pbMarkScope(sanitizeScopePreserve(q.notes)) + '</div></div>' : '') +

  // EQUIPMENT & MATERIALS + LABOR — r104: rendered per the quote's itemization style
  // (combined [default] / split columns / summary band). Lump sum still wins when enabled.
  itemsSectionHTML() +

  // r108: equipment rental + delivery/pickup breakdown on the client proposal (not lump sum, not internal)
  ((mode !== 'internal' && !(q.lumpSum && q.lumpSum.enabled)) ? equipmentClientSectionHTML() : '') +

  // PRICING SUMMARY (CLIENT)
  '<div class="prop-section"><div class="prop-section-title">Pricing Summary</div>' +
  '<table class="pricing-summary-table">' +
  (q.lumpSum && q.lumpSum.enabled
    ? '<tr class="sub-row"><td>' + escHtml(q.lumpSum.label||'Complete Low Voltage Installation') + '</td><td style="text-align:right">' + fmt(q.sellBeforeTax||q.subtotal||q.total||0) + '</td></tr>'
    : (function(){
        var _mat = (q.materialSell != null) ? (parseFloat(q.materialSell)||0) : Math.max(0, (parseFloat(q.sellBeforeTax||q.total)||0) - (parseFloat(q.laborSell)||0));
        // r109: optionally carve equipment (rental + delivery) out of the Equipment & Materials line
        // onto its own "Equipment Rental & Delivery" line. The two rows sum to the same _mat, so the
        // Subtotal and Total are unchanged — presentation only.
        var _eq = parseFloat(q.equipmentCost)||0;
        if (q.equipSeparateLine && _eq > 0) {
          var _matOnly = _mat - _eq;
          return (_matOnly > 0 ? '<tr class="sub-row"><td>Materials</td><td style="text-align:right">' + fmt(_matOnly) + '</td></tr>' : '') +
                 '<tr class="sub-row"><td>Equipment Rental &amp; Delivery</td><td style="text-align:right">' + fmt(_eq) + '</td></tr>';
        }
        return _mat > 0 ? '<tr class="sub-row"><td>Equipment &amp; Materials</td><td style="text-align:right">' + fmt(_mat) + '</td></tr>' : '';
      })() +
      ((q.laborSell||0) > 0 ? '<tr class="sub-row"><td>Installation Labor</td><td style="text-align:right">' + fmt(q.laborSell||0) + '</td></tr>' : '') +
      (q.perDiemCost > 0 ? '<tr class="sub-row"><td>Per Diem / Travel</td><td style="text-align:right">' + fmt(q.perDiemCost||0) + '</td></tr>' : '') +
      '<tr class="sub-row"><td>Subtotal</td><td style="text-align:right">' + fmt(q.sellBeforeTax||q.subtotal||0) + '</td></tr>'
  ) +
  (q.discount > 0 ? '<tr class="sub-row"><td>Discount</td><td style="text-align:right;color:#c62828">-' + fmt(q.discount) + '</td></tr>' : '') +
  (q.taxAmt > 0 ? '<tr class="sub-row"><td>Tax (' + pctTax(q.taxRate||0) + ')</td><td style="text-align:right">' + fmt(q.taxAmt) + '</td></tr>' : '') +
  '<tr class="total-row"><td>TOTAL INVESTMENT</td><td style="text-align:right">' + fmt(q.total||0) + '</td></tr>' +
  ((!q.taxRate || q.taxRate === 0) ? '<tr><td colspan="2" style="padding:6px 0 0;font-size:11px;color:#90a4ae;font-style:italic;text-align:right">(Applicable taxes not included)</td></tr>' : '') +
  '</table></div>' +

  // INTERNAL ANALYSIS (if internal mode)
  internalSectionHTML() +


  // SERVICE CONTRACT OFFER — only show if explicitly selected
  (function() {
    var svc = q.svcContract;
    if (!svc || !svc.tier) return ''; // don't show if not selected
    return '<div class="service-offer-box">' +
      '<strong>Optional Service Agreement — ' + escHtml(svc.label) + ' Plan</strong><br>' +
      '<span style="font-size:13px;font-weight:700;color:#1b5e20">$' + svc.annual + '/year</span>' +
      (svc.term > 1 ? ' &nbsp;·&nbsp; ' + svc.term + '-year term available' : '') + '<br>' +
      '<span style="color:#2e7d32">' + (svc.includes||[]).map(function(i){ return '· '+i; }).join(' &nbsp;') + '</span>' +
    '</div>';
  })() +

  // ASSUMPTIONS — respects settings toggle AND per-quote toggle
  (function() {
    var ps = q.proposalSections || {};
    if (ps.showAssumptions === false) return '';
    // r64: new model — render the per-quote assembled clauses when present.
    if (q.proposalClauses) {
      var aNew = termClausesHtml(q.proposalClauses.assumptions);
      if (!aNew) return '';
      return '<div class="prop-section"><div class="prop-section-title">Assumptions</div>' +
        '<div class="scope-box assumption-list">' + aNew + '</div></div>';
    }
    var pd = DB.settings.proposalDefaults || {};
    if (pd.showAssumptions === false) return '';
    // r30: assumptions are free-form rich HTML (legacy arrays convert to a bullet list via clauseToHtml).
    var aHtml = (typeof clauseToHtml==='function') ? clauseToHtml(pd.assumptions, DEFAULT_ASSUMPTIONS)
                 : ((pd.assumptions && pd.assumptions.length ? pd.assumptions : DEFAULT_ASSUMPTIONS).map(function(a){return '<li>'+escHtml(a)+'</li>';}).join(''));
    if (!aHtml) return '';
    return '<div class="prop-section"><div class="prop-section-title">Assumptions</div>' +
      '<div class="scope-box assumption-list">' + cleanScopeHtml(aHtml) + '</div></div>';
  })() +

  // EXCLUSIONS — respects settings toggle AND per-quote toggle
  (function() {
    var ps = q.proposalSections || {};
    if (ps.showExclusions === false) return '';
    // r64: new model — render the per-quote assembled clauses when present.
    if (q.proposalClauses) {
      var eNew = termClausesHtml(q.proposalClauses.exclusions);
      if (!eNew) return '';
      return '<div class="prop-section"><div class="prop-section-title">Exclusions</div>' +
        '<div class="scope-box assumption-list">' + eNew + '</div></div>';
    }
    var pd = DB.settings.proposalDefaults || {};
    if (pd.showExclusions === false) return '';
    // r30: exclusions are free-form rich HTML (legacy arrays convert to a bullet list via clauseToHtml).
    var eHtml = (typeof clauseToHtml==='function') ? clauseToHtml(pd.exclusions, DEFAULT_EXCLUSIONS)
                 : ((pd.exclusions && pd.exclusions.length ? pd.exclusions : DEFAULT_EXCLUSIONS).map(function(e){return '<li>'+escHtml(e)+'</li>';}).join(''));
    if (!eHtml) return '';
    return '<div class="prop-section"><div class="prop-section-title">Exclusions</div>' +
      '<div class="scope-box assumption-list">' + cleanScopeHtml(eHtml) + '</div></div>';
  })() +

  // TERMS — respects per-quote toggle
  (function() {
    var ps = q.proposalSections || {};
    if (ps.showTerms === false) return '';
    // r64: new model — render the per-quote assembled terms (locked core + template + system/custom)
    // when present. These fully own the Terms section; the legacy global T&C blob below is used only
    // by pre-feature quotes that have no proposalClauses.
    if (q.proposalClauses) {
      // r448: the payment line follows the quote's own Payment Terms, and {company} = this letterhead's company
      var tNew = termClausesHtml((q.proposalClauses.terms || []).map(function(c){ return c && c.text ? Object.assign({}, c, { text: _termAlign(c.text, q, cname) }) : c; }));
      if (!tNew) return '';
      return '<div class="prop-section"><div class="prop-section-title">Terms &amp; Conditions</div>' +
        '<div class="scope-box" style="font-size:12px">' + tNew + '</div></div>';
    }
    // Use quote-level T&C if set, otherwise fall back to global settings T&C
    var baseTC    = (q.tc && q.tc.trim()) ? q.tc : (DB.settings.tc || '');
    var addendums = DB.settings.jtAddendums || {};
    var jtExtra   = q.jt ? (addendums[q.jt] || '') : '';
    var fullTC    = baseTC + (jtExtra ? '\n\n' + jtExtra : '');
    if (!fullTC.trim()) return '';
    return '<div class="prop-section"><div class="prop-section-title">Terms &amp; Conditions</div>' +
      '<div class="scope-box" style="font-size:12px">' +
        cleanScopeHtml(baseTC) +
        (jtExtra ? '<br><br><strong style="color:#1565c0">' + escHtml(q.jt) + ' — Additional Terms:</strong><br>' + cleanScopeHtml(jtExtra) : '') +
      '</div></div>';
  })() +
  (function(){
    var pt = (q.pt && q.pt.trim()) ? q.pt : (DB.settings.payTerms || '');
    return pt ? '<div style="font-size:13px;color:#546e7a;margin-bottom:18px"><strong>Payment Terms:</strong> ' + escHtml(pt) + '</div>' : '';
  })() +

  // SIGNATURE BLOCK
  '<div class="prop-section pb-section"><div class="prop-section-title">Acceptance</div>' +
  '<p style="font-size:12px;color:#546e7a;margin-bottom:8px">By signing below, customer acknowledges and accepts this proposal in its entirety.</p>' +
  '<div class="sig-block">' +
  '<div><div class="sig-line">Customer Signature &amp; Date</div><div style="margin-top:16px;font-size:12px;color:#546e7a">Printed Name: _________________________</div></div>' +
  '<div><div class="sig-line">Authorized Signature &amp; Date<br>' + escHtml(cname) + '</div><div style="margin-top:16px;font-size:12px;color:#546e7a">Title: _________________________________</div></div>' +
  '</div></div>' +   // close sig-block + prop-section

  '</div>';          // close prop-wrap

  bodyContent = _pbKeepSmallSections(bodyContent);   // r448
  // r464: a quote waiting for internal approval is stamped on every page (preview, and a browser Ctrl+P copy)
  // r523 (measured 12/17): q._noRev = the fingerprint copy (qrHash). The watermark is stripped from it anyway, and asking
  // qaBlocks here made qaBlocks → qrCurrent → qrHash → buildPrintHTML → qaBlocks … loop ~870 deep until the browser's
  // stack ran out (about 4 s each time; the Job button paid it 3 times, ~12 s). The fingerprint never asks.
  try { if (!q._noRev && typeof qaBlocks === 'function' && qaBlocks(q)) bodyContent = '<div class="qa-wm" style="position:fixed;top:38%;left:-10%;right:-10%;text-align:center;transform:rotate(-28deg);font:900 64px/1.1 Arial,sans-serif;color:rgba(198,40,40,.16);letter-spacing:4px;pointer-events:none;z-index:9999;white-space:nowrap">DRAFT — NOT APPROVED</div>' + bodyContent; } catch(_){}
  // Return full document for print, or body content for modal preview
  if (mode === '_bodyonly') return bodyContent;
  return '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Proposal ' + escHtml(q.num||'') + ' - ' + escHtml(q.jn||'') + '</title></head><body>' + bodyContent + '</body></html>';
}


// ---- PREVIEW / PRINT ----
let _printMode = 'client';
let _previewQuoteData = null; // tracks the quote currently being previewed

function previewQQ() {
  const cn = (document.getElementById('qq-cn')||{}).value || '';
  const jn = (document.getElementById('qq-jn')||{}).value || '';
  if (!cn.trim() || !jn.trim()) { showToast('Please enter customer name and job name first.','error'); return; }
  const q = getQData();
  q.num = (document.getElementById('qq-num')||{}).value || 'PREVIEW';
  // Carry over any saved custom exec summary from the saved quote
  const qid = (document.getElementById('qq-id')||{}).value || '';
  if (qid) {
    const saved = DB.quotes.find(function(x){ return x.id===qid; });
    if (saved && saved.execSummary) q.execSummary = saved.execSummary;
  }
  _printMode = 'client';
  _previewQuoteData = q;
  _refreshPreview(q);
  _updateSummaryBadge(q);
  openModal('modal-preview');
}

function _refreshPreview(q) {
  const html = buildPrintHTML(q, '_bodyonly');
  const pc = document.getElementById('preview-content');
  if (pc) { pc.innerHTML = html; _previewFit(); setTimeout(_previewFit, 60); }   // r474: again once the window is open (it fills before openModal shows it)
}

// r474: on a phone the preview showed the proposal squeezed into a ~320px column — wrapped header, cut-off
// "Prepared For / Project Details", sideways scrolling (Joe 12/12, Q-2096). The proposal is a printed page, so a
// narrow screen shows the PAGE: laid out at page width (8.5in = 816px) and shrunk to fit, like a PDF viewer.
// Tap the page to switch between "fit to screen" and actual size. Wide screens are unchanged.
var _PREVIEW_PAGE_W = 816, _previewActual = false;
function _previewFit(){
  var pc = document.getElementById('preview-content'); if (!pc) return;
  var pw = pc.querySelector('.prop-wrap'); if (!pw) return;
  var avail = pc.clientWidth;
  if (!avail) return;                                   // window not open yet — the follow-up call fits it
  if (avail >= _PREVIEW_PAGE_W) {                       // desktop / tablet: as before
    pw.style.width = ''; pw.style.maxWidth = ''; pw.style.zoom = ''; pc.style.overflowX = ''; pc.onclick = null; pc.title = '';
    var h0 = document.getElementById('preview-fit-hint'); if (h0) h0.style.display = 'none';
    return;
  }
  pw.style.width = _PREVIEW_PAGE_W + 'px'; pw.style.maxWidth = _PREVIEW_PAGE_W + 'px';
  pw.style.zoom = _previewActual ? '' : String(Math.floor(avail / _PREVIEW_PAGE_W * 1000) / 1000);
  pc.style.overflowX = _previewActual ? 'auto' : 'hidden';
  pc.title = _previewActual ? 'Tap to fit the page to the screen' : 'Tap to see actual size';
  pc.onclick = function(e){ if (e.target && e.target.closest && e.target.closest('a,button,input,textarea,select')) return; _previewActual = !_previewActual; _previewFit(); };
  var hint = document.getElementById('preview-fit-hint');
  if (!hint) { hint = document.createElement('div'); hint.id = 'preview-fit-hint'; hint.className = 'no-print';
    hint.style.cssText = 'font-size:11px;color:#607d8b;margin:0 0 8px;text-align:center'; pc.parentNode.insertBefore(hint, pc); }
  hint.style.display = ''; hint.textContent = _previewActual ? '🔍 Actual size — tap the page to fit it to the screen' : '📄 Whole page shown — tap the page to zoom in';
}
if (typeof window !== 'undefined') window.addEventListener('resize', function(){ var m = document.getElementById('modal-preview'); if (m && m.classList.contains('open')) _previewFit(); });

function _updateSummaryBadge(q) {
  const badge  = document.getElementById('summary-edited-badge');
  const resetBtn = document.getElementById('reset-summary-btn');
  const hasCustom = !!(q && q.execSummary && q.execSummary.trim());
  if (badge)    badge.style.display    = hasCustom ? 'inline' : 'none';
  if (resetBtn) resetBtn.style.display = hasCustom ? 'inline-flex' : 'none';
}

// Returns the AUTO-generated executive summary for a quote (what prints when there is
// no custom override), by rendering the proposal with the override blanked and reading
// the exec box — so the editors can show exactly what the print preview shows.
function _autoExecSummaryFor(q) {
  try {
    var qq = Object.assign({}, q || {}, { execSummary: '' });
    var html = buildPrintHTML(qq, '_bodyonly');
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    var box = tmp.querySelector('#prop-exec-box');
    if (box) {
      var ps = box.querySelectorAll('p');
      return ps.length
        ? Array.from(ps).map(function(p){ return p.textContent; }).join('\n\n')
        : box.textContent;
    }
  } catch (e) {}
  return '';
}

// ---- EXECUTIVE SUMMARY EDITOR ----
function startEditSummary() {
  var editor   = document.getElementById('summary-editor-wrap');
  var textarea = document.getElementById('summary-editor-textarea');
  if (!editor || !textarea) return;

  // Try to get current text from rendered exec box
  var execBox = document.getElementById('prop-exec-box');
  var currentText = '';

  if (execBox) {
    var paragraphs = execBox.querySelectorAll('p');
    currentText = paragraphs.length > 0
      ? Array.from(paragraphs).map(function(p){ return p.textContent; }).join('\n\n')
      : execBox.textContent;
  } else if (_previewQuoteData) {
    // Fall back to saved custom summary or auto-generate
    currentText = _previewQuoteData.execSummary || '';
    if (!currentText) {
      // Show a placeholder based on job name
      currentText = 'Enter your custom executive summary for ' + (_previewQuoteData.jn || 'this project') + ' here.';
    }
  }

  textarea.value = currentText;
  editor.style.display = 'block';
  textarea.focus();
  // Scroll to editor
  editor.scrollIntoView({ behavior:'smooth', block:'start' });
}

function applySummary() {
  const textarea = document.getElementById('summary-editor-textarea');
  const editor   = document.getElementById('summary-editor-wrap');
  if (!textarea || !editor) return;

  const newText = textarea.value.trim();
  if (!newText) { showToast('Summary cannot be empty.','error'); return; }

  // If the text is unchanged from the auto-generated summary, store nothing so it keeps
  // auto-generating (matches the builder editor); only persist a real override when it differs.
  const _autoText = _autoExecSummaryFor(_previewQuoteData || {}).trim();
  const _override = (newText === _autoText) ? '' : newText;

  // Save to current preview quote data
  if (_previewQuoteData) {
    _previewQuoteData.execSummary = _override;

    // If this is a saved quote, persist it
    if (_previewQuoteData.id) {
      const saved = DB.quotes.find(function(q){ return q.id === _previewQuoteData.id; });
      if (saved) { saved.execSummary = _override; saveDB(); }
    }

    // Re-render the preview with the new summary
    _refreshPreview(_previewQuoteData);
    _updateSummaryBadge(_previewQuoteData);
  } else {
    // Directly update the exec box without full re-render
    const execBox = document.getElementById('prop-exec-box');
    if (execBox) {
      execBox.innerHTML = newText.split(/\n+/).filter(Boolean)
        .map(function(p){ return '<p>' + p + '</p>'; }).join('');
    }
    const badge = document.getElementById('summary-edited-badge');
    if (badge) badge.style.display = 'inline';
  }

  editor.style.display = 'none';
}

function cancelEditSummary() {
  const editor = document.getElementById('summary-editor-wrap');
  if (editor) editor.style.display = 'none';
}

async function resetSummary() {
  if (!(await showConfirm('Reset to the auto-generated summary? Your custom edits will be lost.', { title:'Reset summary', okLabel:'Reset', danger:true }))) return;   // r368: in-app dialog
  if (_previewQuoteData) {
    _previewQuoteData.execSummary = '';
    if (_previewQuoteData.id) {
      const saved = DB.quotes.find(function(q){ return q.id === _previewQuoteData.id; });
      if (saved) { saved.execSummary = ''; saveDB(); }
    }
    _refreshPreview(_previewQuoteData);
    _updateSummaryBadge(_previewQuoteData);
  }
  const editor = document.getElementById('summary-editor-wrap');
  if (editor) editor.style.display = 'none';
}

// ---- END EXECUTIVE SUMMARY EDITOR ----

async function printQuote() {
  var q = _previewQuoteData;
  if (!q) {
    var cn = (document.getElementById('qq-cn')||{}).value || '';
    var jn = (document.getElementById('qq-jn')||{}).value || '';
    if (!cn || !jn) { showToast('Please enter customer name and job name first.','error'); return; }
    q = getQData();
  }
  // Auto-generate quote number if missing
  if (!q.num || q.num === 'PREVIEW') {
    q.num = await nextQNum();
    if (_previewQuoteData) _previewQuoteData.num = q.num;
    var numEl = document.getElementById('qq-num');
    if (numEl) numEl.value = q.num;
  }
  if (!(await _quoteCheckBeforeOut(q, 'print'))) return;   // r448
  var html = buildPrintHTML(q, 'client');
  // Set document title so browser uses it as the suggested PDF filename
  var filename = _proposalFileBase(q);   // r312: brand-prefixed ("TCSS Proposal-…" / "DCC Proposal-…")
  var _foot = String((q.num||'') + (q.cn ? ' · ' + q.cn : '')).replace(/[\\"]/g,'').replace(/[\r\n]+/g,' ');   // r448: page footer
  var fullHtml = '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
    '<title>' + escHtml(filename) + '</title>' +
    '<style>@page{size:letter;margin:0.5in 0.5in 0.6in;@bottom-center{content:"' + _foot + (_foot ? ' · ' : '') + 'Page " counter(page) " of " counter(pages);font:10px Arial,sans-serif;color:#78909c}}</style>' +   // r448
    `<style>@media print{body{margin:0}}


/* ===== STAGE 4: LIFECYCLE + CONTROL LAYER ===== */
.qq-stage4-shell{background:linear-gradient(135deg,#ffffff,#f7fbff);border:1.5px solid #d7e9ff;border-radius:14px;padding:14px 16px;margin:0 0 14px;box-shadow:0 3px 12px rgba(21,101,192,.07)}
.qq-stage4-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.qq-stage4-num{font-size:24px;font-weight:900;color:#0d1b2a;letter-spacing:-.4px}
.qq-stage4-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px}
.qq-stage4-total{font-size:28px;font-weight:900;color:#1565c0;letter-spacing:-.5px}
.qq-stage4-sub{font-size:12px;color:#607d8b;font-weight:600}
.qq-stage4-flow{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.qq-stage4-step{position:relative;padding:10px 12px;border-radius:12px;background:#edf2f7;border:1px solid #dbe5ee;min-height:54px;display:flex;flex-direction:column;justify-content:center;transition:all .18s ease}
.qq-stage4-step.active{background:linear-gradient(135deg,#1565c0,#1e88e5);border-color:#1565c0;box-shadow:0 6px 16px rgba(21,101,192,.24)}
.qq-stage4-step.done{background:#e8f5e9;border-color:#a5d6a7}
.qq-stage4-step-label{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:#607d8b}
.qq-stage4-step-value{font-size:13px;font-weight:800;color:#0d1b2a;margin-top:2px}
.qq-stage4-step.active .qq-stage4-step-label,.qq-stage4-step.active .qq-stage4-step-value{color:#fff}
.qq-stage4-step.done .qq-stage4-step-label{color:#2e7d32}
.qq-stage4-step.done .qq-stage4-step-value{color:#1b5e20}
.qq-stage4-status{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;border:1px solid transparent}
.qq-stage4-status.draft{background:#eceff1;color:#546e7a;border-color:#cfd8dc}
.qq-stage4-status.ready{background:#e3f2fd;color:#1565c0;border-color:#90caf9}
.qq-stage4-status.sent{background:#fff3e0;color:#e65100;border-color:#ffcc80}
.qq-stage4-status.followup{background:#f3e5f5;color:#6a1b9a;border-color:#ce93d8}
.qq-stage4-status.approved{background:#e8f5e9;color:#2e7d32;border-color:#a5d6a7}
.qq-stage4-status.declined{background:#ffebee;color:#c62828;border-color:#ef9a9a}
.qq-stage4-hint{font-size:12px;color:#546e7a;margin-top:10px;line-height:1.45}
#qq-smart-action{min-width:150px;justify-content:center}
@media(max-width:768px){.qq-stage4-flow{grid-template-columns:1fr 1fr}.qq-stage4-total{font-size:24px}.qq-stage4-num{font-size:22px}}

/* ===== STEP 2 SAFE UI TIGHTENING ===== */
.card:hover,.stat-card:hover,.job-card:hover{box-shadow:0 6px 16px rgba(0,0,0,.08)}
.btn:hover{transform:translateY(-1px)}
.nav-item,.tab-btn,.inv-tab,.rpt-tab,.mob-nav-item,.cat-item,.tpl-card,.job-card,.stat-card,.card,.btn{transition:all .18s ease}
input,select,textarea{min-height:38px}
textarea{min-height:90px}
table{font-size:12.5px}
.empty-state{padding:44px 20px}
.page-header h2{letter-spacing:-.2px}

</style>` +
    '</head><body>' + html + '</body></html>';
  var w = window.open('', '_blank');
  if (!w) {
    // Popup blocked — fallback to same-window iframe print
    showToast('Popup blocked — allow popups or use Ctrl+P to print','warning',6000);
    return;
  }
  w.document.open();
  w.document.write(fullHtml);
  w.document.close();
  w.document.title = filename;
  // r455: letter page, 0.5in sides → 7.5in wide; 11in − 0.5in − 0.6in margins → 9.9in (950px) tall
  setTimeout(function(){ try { _pbFitSections(w.document, 950, '7.5in'); } catch(e){} w.focus(); w.print(); }, 600);
  if (typeof qrFreeze === 'function') qrFreeze(q, 'print', '');   // r466: printed / saved as PDF for the customer → freeze this revision
}

function printInternal() {
  var q = _previewQuoteData || getQData();
  if (!q.num || q.num === 'PREVIEW') q.num = (document.getElementById('qq-num')||{}).value || 'INTERNAL';
  var html = buildPrintHTML(q, 'internal');
  var filename = 'Internal-' + (q.num||'') + '-' + (q.cn||'').replace(/[^a-zA-Z0-9]/g,'-');
  var fullHtml = '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
    '<title>' + filename + '</title>' +
    '</head><body>' + html + '</body></html>';
  var w = window.open('', '_blank');
  if (!w) { showToast('Popup blocked. Please allow popups for this site and try again.','error'); return; }
  w.document.open();
  w.document.write(fullHtml);
  w.document.close();
  w.document.title = filename;
  // r455: letter page, 0.5in sides → 7.5in wide; 11in − 0.5in − 0.6in margins → 9.9in (950px) tall
  setTimeout(function(){ try { _pbFitSections(w.document, 950, '7.5in'); } catch(e){} w.focus(); w.print(); }, 600);
}

// =============================================
// V6: EMAIL QUOTE (Option A — mailto)
// =============================================
// Convert quote notes (which may be rich-text HTML from the editor) into clean,
// readable PLAIN TEXT for emails. Preserves line breaks and bullet structure,
// strips every tag, and decodes HTML entities. Safe on plain-text notes too.
function _notesToEmailText(notes, isHtml) {
  if (!notes) return '';
  var t = String(notes);
  var looksHtml = isHtml || /<[a-z!/][\s\S]*>/i.test(t);
  if (!looksHtml) return t.trim();
  return t
    .replace(/<\s*(br|hr)\s*\/?\s*>/gi, '\n')                    // <br>/<hr> -> newline
    .replace(/<\s*li[^>]*>/gi, '\n• ')                      // <li> -> bullet (its \n starts the line)
    .replace(/<\s*\/(p|div|h[1-6]|tr|ul|ol|table)\s*>/gi, '\n') // block ends -> newline
    .replace(/<[^>]*>/g, '')                                     // drop remaining tags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')                                     // decode &amp; last
    .replace(/[ \t]+\n/g, '\n')                                  // trim line-end spaces
    .replace(/\n{3,}/g, '\n\n')                                  // collapse blank lines
    .replace(/[ \t]{2,}/g, ' ')                                  // collapse space runs
    .trim();
}

function buildEmailBody(q, intro) {
  if (intro == null) intro = proposalIntroText(q);   // r404
  const s      = DB.settings || {};
  // (r188) DCC-flagged quote → text body carries DCC name/phone/email/web/address. TCSS unchanged.
  const _tb    = (typeof _brandFor==='function') ? _brandFor(q) : { cname:s.cname, cphone:s.cphone, cemail:s.cemail, cweb:s.cweb, caddr:s.caddr, _isDCC:false };
  const cname  = _tb.cname  || 'TCSS';
  const cphone = _tb.cphone || '';
  const cemail = _tb.cemail || '';
  const cweb   = _tb.cweb   || '';
  const caddr  = _tb.caddr  || '';
  const _rc     = _quoteRepContact(q);   // r411: the quote's rep, not the company-wide Settings person
  const uname  = _rc.name;
  const utitle = _rc.title;
  // For DCC, don't fall back to the rep's TCSS direct line/email — use the DCC brand contacts.
  const uphone = _tb._isDCC ? cphone : (_rc.phone || cphone);
  const uemail = _tb._isDCC ? cemail : (_rc.email || cemail);

  const validUntil = q.vu
    ? calDate(q.vu).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})
    : '30 days from quote date';
  const quoteDate = q.dt
    ? calDate(q.dt).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})
    : new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});

  const contactGreeting = q.contactName ? q.contactName.split(' ')[0] : (q.cn || 'Valued Customer');

  const lines = [];
  lines.push('Dear ' + contactGreeting + ',');
  lines.push('');
  if (String(intro).trim()) { lines.push(String(intro).trim()); lines.push(''); }   // r404: same sentence as the HTML copy
  lines.push('PROPOSAL DETAILS');
  lines.push('─────────────────────────────────────────');
  lines.push('  Quote Number:   ' + (q.num||''));
  lines.push('  Project:        ' + (q.jn||''));
  lines.push('  Job Type:       ' + (q.jt||''));
  var _site = quoteSiteAddress(q);   // r339: job site from the stored parts (survives sync)
  if (_site) lines.push('  Job Site:       ' + _site);
  lines.push('  Quote Date:     ' + quoteDate);
  lines.push('  Valid Until:    ' + validUntil);
  lines.push('');
  lines.push('INVESTMENT SUMMARY');
  lines.push('─────────────────────────────────────────');
  if (q.lumpSum && q.lumpSum.enabled) {
    lines.push('  ' + (q.lumpSum.label||'Complete Low Voltage Installation') + ':');
    lines.push('  Total Investment:   $ ' + (q.total||0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,','));
  } else {
    if (q.sellBeforeTax) lines.push('  Subtotal:           $ ' + (q.sellBeforeTax||0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,','));
    if (q.discount > 0)  lines.push('  Discount:          -$ ' + (q.discount||0).toFixed(2));
    if (q.taxAmt > 0)    lines.push('  Tax:                $ ' + (q.taxAmt||0).toFixed(2));
    lines.push('  Total Investment:   $ ' + (q.total||0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,','));
  }
  if (q.pt) { lines.push(''); lines.push('  Payment Terms: ' + q.pt); }
  lines.push('');
  var scopeText = _notesToEmailText(q.notes, q.notesIsHtml);
  if (scopeText) {
    lines.push('SCOPE OF WORK');
    lines.push('─────────────────────────────────────────');
    lines.push(scopeText);
    lines.push('');
  }
  lines.push('─────────────────────────────────────────');
  lines.push('Please review the attached proposal and don\'t hesitate to reach out');
  lines.push('with any questions. We look forward to earning your business!');
  lines.push('');
  lines.push('Best regards,');
  lines.push('');
  lines.push(uname + (utitle ? '  |  ' + utitle : ''));
  lines.push(cname);
  if (uphone) lines.push('Direct: ' + uphone);
  if (uemail) lines.push('Email:  ' + uemail);
  if (cweb)   lines.push('Web:    ' + cweb);
  if (caddr)  lines.push(caddr);

  return lines.join('\n');
}

// =============================================
// V9: EMAIL QUOTE — HTML proposal email + Review & Send + Mailgun
// =============================================
// Currency + escape helpers (email builder)
function _emMoney(n){ return '$'+(Number(n)||0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,','); }
function _emEsc(x){ return (x==null?'':String(x)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
// Extract just "City, ST ZIP" from a full address, regardless of how many commas it has.
// (Footer shows only the locality; the full street address is in the header.)
function _emLocality(a){
  a=(a==null?'':String(a)).trim(); if(!a) return '';
  var m=a.match(/^(.*?)[,\s]+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)\s*$/);
  if(!m||!m[1].trim()) return a;
  var head=m[1].trim().replace(/,+\s*$/,'').trim();
  var city = head.indexOf(',')>=0 ? head.slice(head.lastIndexOf(',')+1).trim() : head.split(/\s+/).pop();
  return (city?city+', ':'')+m[2]+' '+m[3];
}

// Build the branded, email-safe HTML body (table layout + inline styles for Outlook/Gmail).
// Logo is loaded from the app's own hosted /assets/email-logo.png (data URLs don't render in email).
function buildEmailBodyHTML(q, intro){
  if (intro == null) intro = proposalIntroText(q);   // r404
  var s = DB.settings || {};
  // (r188) DCC brand: a quote flagged brand==='DCC' renders the proposal email under the DCC
  // identity (name/address/phone/web/logo + signature company). Legacy/TCSS quotes are byte-unchanged.
  var b = (typeof _brandFor==='function') ? _brandFor(q) : { cname:s.cname, caddr:s.caddr, cphone:s.cphone, cweb:s.cweb, logoDataUrl:s.logoDataUrl, _isDCC:false };
  var cname  = b.cname  || 'Total Communications, Inc.';
  var caddr  = b.caddr  || '';
  var cphone = b.cphone || '';
  var cwebRaw= (b.cweb || '').trim();
  var cweb   = cwebRaw.replace(/^https?:\/\//,'').replace(/\/$/,'');
  var webHref= cwebRaw ? (/^https?:/i.test(cwebRaw)?cwebRaw:('https://'+cweb)) : '';
  var _rc    = _quoteRepContact(q);   // r411: the quote's rep, not the company-wide Settings person
  var uname  = _rc.name;
  var utitle = _rc.title;

  var validUntil = q.vu
    ? calDate(q.vu).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})
    : '30 days from quote date';
  var quoteDate = q.dt
    ? calDate(q.dt).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})
    : new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
  var greet = q.contactName ? q.contactName.split(' ')[0] : (q.cn || 'there');

  var baseUrl = window.location.origin + window.location.pathname.replace('index.html','').replace(/\/$/,'');
  // TCSS uses the app's hosted email-logo.png (swapped to cid: at send). DCC has no hosted asset —
  // its logo is a data URL from Settings; use it directly (renders in the preview iframe) and the send
  // step embeds it as cid:tcsslogo too. DCC with no logo → the header shows the DCC name (see logoCell).
  var logoUrl = baseUrl + '/assets/email-logo.png';
  var logoSrc = b._isDCC ? (b.logoDataUrl || '') : logoUrl;
  // Approval portal link for this quote (generate a token if missing; persisted to the
  // cloud on a real send in sendQuoteConfirmed so the customer's click resolves).
  if (!q.approvalToken) q.approvalToken = _generateToken();
  var portalUrl = baseUrl + '/portal.html?token=' + q.approvalToken;

  // --- Proposal Details rows ---
  function drow(k,v){
    return '<tr><td style="padding:6px 0;color:#6b7686;font-weight:bold;font-size:13px;font-family:Arial,Helvetica,sans-serif;width:150px;vertical-align:top">'+k+'</td>'
      +'<td style="padding:6px 0;color:#1f2733;font-weight:bold;font-size:13px;font-family:Arial,Helvetica,sans-serif;vertical-align:top">'+v+'</td></tr>';
  }
  var details = '';
  details += drow('Quote Number', _emEsc(q.num||''));
  if (q.jn) details += drow('Project', _emEsc(q.jn));
  if (q.jt) details += drow('Job Type', _emEsc(q.jt));
  var _siteH = quoteSiteAddress(q);   // r339: job site from the stored parts (survives sync)
  if (_siteH) details += drow('Job Site', _emEsc(_siteH));
  details += drow('Quote Date', quoteDate);
  details += drow('Valid Until', validUntil);

  // --- Investment rows ---
  function irow(k,v){
    return '<tr><td style="padding:6px 0;color:#6b7686;font-weight:bold;font-size:13px;font-family:Arial,Helvetica,sans-serif">'+k+'</td>'
      +'<td align="right" style="padding:6px 0;color:#1f2733;font-weight:bold;font-size:13px;font-family:Arial,Helvetica,sans-serif">'+v+'</td></tr>';
  }
  var inv = '';
  if (q.lumpSum && q.lumpSum.enabled){
    if (q.lumpSum.label) inv += irow(_emEsc(q.lumpSum.label), '');
  } else {
    if (q.sellBeforeTax) inv += irow('Subtotal', _emMoney(q.sellBeforeTax));
    if (q.discount > 0)  inv += irow('Discount', '-'+_emMoney(q.discount));
    if (q.taxAmt > 0)    inv += irow('Tax', _emMoney(q.taxAmt));
  }
  // total row (navy top border)
  inv += '<tr><td colspan="2" style="border-top:2px solid #0D2B4E;font-size:0;line-height:0;padding:0">&nbsp;</td></tr>'
       + '<tr><td style="padding:9px 0 2px;color:#0D2B4E;font-weight:bold;font-size:15px;font-family:Arial,Helvetica,sans-serif">Total Investment</td>'
       + '<td align="right" style="padding:9px 0 2px;color:#0D2B4E;font-weight:bold;font-size:15px;font-family:Arial,Helvetica,sans-serif">'+_emMoney(q.total)+'</td></tr>';

  var terms = q.pt
    ? '<p style="margin:14px 0 0;font-size:13px;color:#6b7686;font-family:Arial,Helvetica,sans-serif"><strong style="color:#1f2733">Payment Terms:</strong> '+_emEsc(q.pt)+'</p>'
    : '';

  // company block (header right)
  // Format address as two clean lines: street on line 1, "City, ST ZIP" (kept together)
  // on line 2. Works whether or not there's a comma between the street and the city.
  var _addrHtml;
  (function(){
    var a = (caddr||'').trim();
    if (!a) { _addrHtml = ''; return; }
    function oneLine(x){ return '<span style="white-space:nowrap">'+_emEsc(x)+'</span>'; }
    // Find the trailing "ST ZIP" (state + 5/9-digit zip), optionally preceded by a comma.
    var m = a.match(/^(.*?)[,\s]+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)\s*$/);
    if (!m || !m[1].trim()) { _addrHtml = oneLine(a); return; }
    var head  = m[1].trim().replace(/,+\s*$/,'').trim();  // street + city
    var stzip = m[2] + ' ' + m[3];
    var street, city;
    if (head.indexOf(',') >= 0) {                          // "...street, City"
      var idx = head.lastIndexOf(',');
      street = head.slice(0, idx).trim();
      city   = head.slice(idx+1).trim();
    } else {                                               // "...street City" (no comma) → city = last word
      var parts = head.split(/\s+/);
      city   = parts.pop();
      street = parts.join(' ');
    }
    if (!street || !city) { _addrHtml = oneLine(head + ', ' + stzip); return; }
    _addrHtml = _emEsc(street) + '<br><span style="white-space:nowrap">' + _emEsc(city + ', ' + stzip) + '</span>';
  })();
  var coBlock = '<div style="font-weight:bold;color:#0D2B4E;font-size:12px;letter-spacing:.4px;font-family:Arial,Helvetica,sans-serif">'+_emEsc((cname||'').toUpperCase())+'</div>'
    + (caddr ? '<div style="color:#5b6675;font-size:11px;line-height:1.55;margin-top:3px;font-family:Arial,Helvetica,sans-serif">'+_addrHtml+'</div>' : '')
    + (cphone?'<div style="color:#5b6675;font-size:11px;margin-top:3px;font-family:Arial,Helvetica,sans-serif;white-space:nowrap">'+_emEsc(cphone)+'</div>':'')
    + (webHref?'<div style="font-size:11px;margin-top:1px;font-family:Arial,Helvetica,sans-serif;white-space:nowrap"><a href="'+_emEsc(webHref)+'" style="color:#1565C0;text-decoration:none;font-weight:bold">'+_emEsc(cweb)+'</a></div>':'');

  var footWeb = webHref ? ' &middot; <a href="'+_emEsc(webHref)+'" style="color:#9fb3cc;text-decoration:none;font-weight:bold;white-space:nowrap">'+_emEsc(cweb)+'</a>' : '';
  var footPhone = cphone ? ' or call <a href="tel:'+_emEsc(cphone.replace(/[^0-9+]/g,''))+'" style="color:#ffffff;text-decoration:none;font-weight:bold;white-space:nowrap">'+_emEsc(cphone)+'</a>' : '';

  var html =
// Lock the CTA button text colors across ALL link states (link/visited/hover/active).
// Without this, after the customer clicks a button the email client recolors the "visited"
// link text to its purple/magenta default, which looked dark and ugly on return to the email.
'<style>'
+'a.tcss-btn-green,a.tcss-btn-green:link,a.tcss-btn-green:visited,a.tcss-btn-green:hover,a.tcss-btn-green:active{color:#ffffff !important;text-decoration:none !important}'
+'a.tcss-btn-green span{color:#ffffff !important}'
+'a.tcss-btn-outline,a.tcss-btn-outline:link,a.tcss-btn-outline:visited,a.tcss-btn-outline:hover,a.tcss-btn-outline:active{color:#0D2B4E !important;text-decoration:none !important}'
+'a.tcss-btn-outline span{color:#0D2B4E !important}'
+'</style>'
+'<div style="background:#e9edf2;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">'
+'<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center" style="max-width:600px;width:100%;margin:0 auto;background:#ffffff;border:1px solid #e6eaf0;border-radius:14px;overflow:hidden">'
  // header
  +'<tr><td style="padding:22px 32px 16px">'
    +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
      +'<td valign="middle" style="width:170px">'+(logoSrc
          ? '<img src="'+logoSrc+'" width="150" alt="'+_emEsc(cname)+'" style="display:block;width:150px;max-width:150px;height:auto;border:0">'
          : '<div style="font-weight:bold;color:#0D2B4E;font-size:17px;letter-spacing:.3px;font-family:Arial,Helvetica,sans-serif">'+_emEsc(cname)+'</div>')+'</td>'
      +'<td valign="middle" align="right">'+coBlock+'</td>'
    +'</tr></table>'
  +'</td></tr>'
  // navy accent + red tab
  +'<tr><td style="padding:0 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:3px solid #0D2B4E;font-size:0;line-height:0">&nbsp;</td></tr></table>'
    +'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="60" style="border-top:3px solid #C8102E;font-size:0;line-height:0">&nbsp;</td></tr></table>'
  +'</td></tr>'
  // body
  +'<tr><td style="padding:22px 32px 4px">'
    +'<div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#C8102E;font-weight:bold;font-family:Arial,Helvetica,sans-serif">Proposal Enclosed</div>'
    +'<div style="margin:8px 0 16px;font-size:19px;color:#0D2B4E;font-weight:bold;line-height:1.3;font-family:Georgia,\'Times New Roman\',serif">'+_emEsc(q.jn||'Your Proposal')+'</div>'
    +'<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#1f2733;font-family:Arial,Helvetica,sans-serif">Hi '+_emEsc(greet)+',</p>'
    +(String(intro).trim() ? '<p style="margin:0 0 4px;font-size:15px;line-height:1.6;color:#1f2733;font-family:Arial,Helvetica,sans-serif">'+_emEsc(String(intro).trim()).replace(/\n/g,'<br>')+'</p>' : '')
  +'</td></tr>'
  // proposal details
  +'<tr><td style="padding:16px 32px 0">'
    +'<div style="font-size:12px;letter-spacing:1.3px;text-transform:uppercase;color:#0D2B4E;font-weight:bold;border-bottom:2px solid #eef1f6;padding-bottom:7px;font-family:Arial,Helvetica,sans-serif">Proposal Details</div>'
    +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:6px">'+details+'</table>'
  +'</td></tr>'
  // investment summary
  +'<tr><td style="padding:18px 32px 0">'
    +'<div style="font-size:12px;letter-spacing:1.3px;text-transform:uppercase;color:#0D2B4E;font-weight:bold;border-bottom:2px solid #eef1f6;padding-bottom:7px;font-family:Arial,Helvetica,sans-serif">Investment Summary</div>'
    +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:6px">'+inv+'</table>'
    +terms
  +'</td></tr>'
  // respond card — approve / request changes (opens the approval portal for this quote)
  +'<tr><td style="padding:20px 32px 0">'
    +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#f6f9fc;border:1px solid #dbe3ec;border-radius:10px;padding:16px 18px;text-align:center">'
      +'<div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#0D2B4E;font-weight:bold;font-family:Arial,Helvetica,sans-serif">Respond to This Proposal</div>'
      +'<div style="font-size:12.5px;color:#6b7686;margin:5px 0 13px;font-family:Arial,Helvetica,sans-serif">Review the full proposal online, then approve with a signature or request changes.</div>'
      // Outlook desktop (Word engine) repaints a clicked link's text with its purple
      // "Followed Hyperlink" style, overriding inline colors. VML buttons lock the label
      // color inside the button shape, so Outlook can't recolor it. Every other client
      // skips the VML and uses the HTML buttons below (which the <style> block protects).
      +'<!--[if mso]>'
      +'<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>'
        +'<td style="padding:0 6px">'
          +'<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="'+portalUrl+'" style="height:40px;v-text-anchor:middle;width:185px;" arcsize="16%" stroke="f" fillcolor="#2E7D32">'
            +'<w:anchorlock/>'
            +'<center style="color:#ffffff;font-family:Arial,sans-serif;font-size:13px;font-weight:bold;">&#10003; Approve Proposal</center>'
          +'</v:roundrect>'
        +'</td>'
        +'<td style="padding:0 6px">'
          +'<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="'+portalUrl+'" style="height:40px;v-text-anchor:middle;width:185px;" arcsize="16%" strokecolor="#9FB0C2" fillcolor="#ffffff">'
            +'<w:anchorlock/>'
            +'<center style="color:#0D2B4E;font-family:Arial,sans-serif;font-size:13px;font-weight:bold;">&#9998; Request Changes</center>'
          +'</v:roundrect>'
        +'</td>'
      +'</tr></table>'
      +'<![endif]-->'
      +'<!--[if !mso]><!-- -->'
      +'<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>'
        +'<td align="center" valign="middle" bgcolor="#2E7D32" style="background:#2E7D32;border:1.5px solid #2E7D32;border-radius:6px;padding:10px 20px;mso-padding-alt:10px 20px"><a href="'+portalUrl+'" class="tcss-btn-green" style="color:#ffffff !important;text-decoration:none;font-weight:bold;font-size:13px;line-height:1;font-family:Arial,Helvetica,sans-serif;white-space:nowrap"><span style="color:#ffffff !important;text-decoration:none">&#10003;&nbsp;Approve Proposal</span></a></td>'
        +'<td style="width:12px;font-size:0;line-height:0">&nbsp;</td>'
        +'<td align="center" valign="middle" bgcolor="#ffffff" style="background:#ffffff;border:1.5px solid #9FB0C2;border-radius:6px;padding:10px 20px;mso-padding-alt:10px 20px"><a href="'+portalUrl+'" class="tcss-btn-outline" style="color:#0D2B4E !important;text-decoration:none;font-weight:bold;font-size:13px;line-height:1;font-family:Arial,Helvetica,sans-serif;white-space:nowrap"><span style="color:#0D2B4E !important;text-decoration:none">&#9998;&nbsp;Request Changes</span></a></td>'
      +'</tr></table>'
      +'<!--<![endif]-->'
      +'<div style="font-size:10.5px;color:#90a4ae;margin-top:9px;font-family:Arial,Helvetica,sans-serif">Secure link &middot; no login required &middot; about a minute</div>'
    +'</td></tr></table>'
  +'</td></tr>'
  // signature
  +'<tr><td style="padding:24px 32px 4px">'
    +'<p style="margin:0;font-size:15px;color:#1f2733;font-family:Arial,Helvetica,sans-serif">Respectfully,</p>'
    +'<div style="margin:5px 0 0;font-size:22px;color:#0D2B4E;font-family:\'Segoe Script\',\'Brush Script MT\',cursive">'+_emEsc(uname||cname)+'</div>'
    +'<div style="margin-top:3px;font-size:12px;color:#6b7686;font-family:Arial,Helvetica,sans-serif">'+_emEsc(utitle?(utitle+', '+cname):cname)+'</div>'
  +'</td></tr>'
  // footer
  +'<tr><td style="padding:22px 32px 0">'
    +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#0D2B4E;border-radius:10px;padding:16px 22px;text-align:center">'
      +'<div style="color:#c9d6e6;font-size:11.5px;line-height:1.6;font-family:Arial,Helvetica,sans-serif">This proposal is valid until '+validUntil+'. &nbsp;Questions? Reply to this email'+footPhone+'.</div>'
      +'<div style="color:#7f93ad;font-size:11px;margin-top:5px;font-family:Arial,Helvetica,sans-serif"><span style="white-space:nowrap">'+_emEsc(cname)+'</span>'+(caddr?' &middot; <span style="white-space:nowrap">'+_emEsc(_emLocality(caddr))+'</span>':'')+footWeb+'</div>'
    +'</td></tr></table>'
  +'</td></tr>'
  +'<tr><td style="height:14px;font-size:0;line-height:0">&nbsp;</td></tr>'
+'</table>'
+'</div>';
  return html;
}

// Resolve who a proposal / approval email should go to. The quote's own email wins; if it's
// blank (common on older quotes), fall back to the linked customer record's invoicing email,
// then their main email. So setting a customer's invoicing email now actually takes effect.
function _quoteRecipientEmail(q) {
  if (!q) return '';
  if (q.em && q.em.trim()) return q.em.trim();
  var cust = q.customerId
    ? (DB.customers || []).find(function (c) { return c.id === q.customerId; })
    : (DB.customers || []).find(function (c) { return (c.name || '').toLowerCase() === (q.cn || '').toLowerCase(); });
  if (cust) return ((cust.invoicingEmail || cust.email || '') + '').trim();
  return '';
}

// Basic email validation + splitter (comma / semicolon / whitespace separated)
function _parseEmails(str){
  return (str||'').split(/[,;\s]+/).map(function(x){return x.trim();}).filter(Boolean);
}
function _validEmail(e){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }

// Entry point (called by emailQuote / emailQuoteQQ / emailSavedQuote): opens the Review & Send modal.
var _emailQuoteData = null;
async function fireEmailQuote(q) {
  if (!q) return;
  if (!(await _quoteCheckBeforeOut(q, 'send'))) return;   // r448
  // Reuse the quote's EXISTING approval token so the portal link stays stable across re-sends.
  // Form-derived quote objects (getQData) don't carry approvalToken, which previously made every
  // send mint a NEW token — breaking any link already emailed. Pull it from the saved quote.
  if (!q.approvalToken) {
    var _savedQ = (DB.quotes || []).find(function(x){ return (q.id && x.id === q.id) || (q.num && x.num === q.num); });
    if (_savedQ && _savedQ.approvalToken) q.approvalToken = _savedQ.approvalToken;
  }
  _emailQuoteData = q;
  openEmailQuoteModal(q);
}

// r403: the proposal email subject template. Blank — or the old built-in default that named TCSS, which older builds
// wrote into settings on every save — means the built-in default, where {company} becomes the quote's own company
// (DCC quotes say DCC). Never hardwire a company here (non-negotiable #7).
var PROPOSAL_SUBJECT_DEFAULT = 'Your Proposal from {company} — {quote_num}';
function proposalSubjectTpl(saved){
  var t = String(saved == null ? '' : saved).trim();
  if (!t || t === 'Your Proposal from TCSS — {quote_num}') return PROPOSAL_SUBJECT_DEFAULT;
  return t;
}
if (typeof window !== 'undefined') window.proposalSubjectTpl = proposalSubjectTpl;
// r404: the email's opening sentence (Joe 3:03 PM: "make the Settings box drive the email's opening sentence, plus an editable
// message box in Review & Send"). Blank — or the filler text older builds put in the box (never used by any email) — = the
// sentence the email has always used, so nothing a customer receives changes until someone types new wording.
var PROPOSAL_INTRO_DEFAULT = 'Thank you for the opportunity to work with {customer}. Your detailed proposal is attached as a PDF for your review — a summary is below.';
var _PROPOSAL_INTRO_OLD_FILLER = 'Please find attached your proposal for {job_name}. We appreciate the opportunity to earn your business.';
function proposalIntroTpl(saved){
  var t = String(saved == null ? '' : saved).trim();
  if (!t || t === _PROPOSAL_INTRO_OLD_FILLER) return PROPOSAL_INTRO_DEFAULT;
  return t;
}
// The quote's own company for {company}: a DCC-letterhead quote speaks as DCC, anything else as the tenant (never hardwired).
// r411 (rule 90, Joe 2026-12-06: "all things created are under the current login … no exceptions"):
// The proposal's contact block shows the QUOTE's sales rep — their name, job title, phone and email from the Team list.
// The company-wide Settings → User Profile values are used only when the rep is not on the Team list AND is that same
// Settings person (or the quote has no rep), so one person's details never print on another person's proposal.
// r719: which phone prints for the rep is a company setting (Settings → Quoting → Phone on proposals), never one person's
// cell by accident. Modes: office_else_company (default) · company · mobile · none. The company number is the quote's own
// letterhead's (so a DCC quote shows DCC's).
var QUOTE_PHONE_MODES = [
  { v:'office_else_company', label:"Person's office phone (company main number if they have none)" },
  { v:'company',             label:'Company main number only' },
  { v:'mobile',              label:"Person's mobile phone" },
  { v:'none',                label:'No phone' }
];
function _quotePhoneMode(){ var m = (DB && DB.settings && DB.settings.quotePhoneMode) || ''; return QUOTE_PHONE_MODES.some(function(x){ return x.v === m; }) ? m : 'office_else_company'; }
function _quotePickPhone(q, mobile, office){
  var s = (DB && DB.settings) || {};
  var b = null; try { b = (typeof _brandFor === 'function') ? _brandFor(q) : null; } catch(_){}
  var company = (b && b.cphone) || s.cphone || '';
  switch (_quotePhoneMode()) {
    case 'company': return company;
    case 'mobile':  return mobile || '';
    case 'none':    return '';
    default:        return office || company;
  }
}
function _quoteRepContact(q){
  var s = (DB && DB.settings) || {};
  var rep = String((q && q.rep) || '').trim();
  var m = rep ? (DB.team||[]).find(function(t){ return String(t.name||'').trim().toLowerCase() === rep.toLowerCase(); }) : null;
  if (m) return { name: m.name || rep, title: m.title || '', phone: _quotePickPhone(q, m.phone || '', m.officePhone || ''), email: m.email || '' };
  var isSettingsPerson = !rep || (s.uname && String(s.uname).trim().toLowerCase() === rep.toLowerCase());
  if (isSettingsPerson) return { name: rep || s.uname || '', title: s.utitle || '', phone: _quotePickPhone(q, '', s.uphone || ''), email: s.uemail || '' };
  return { name: rep, title: '', phone: _quotePickPhone(q, '', ''), email: '' };
}
// r411: who is SENDING an email right now — the signed-in person (their name + login email).
function _meSender(){
  var u = (typeof _currentUser !== 'undefined' && _currentUser) || {};
  return { name: u.full_name || '', email: String(u.email || '').trim() };
}
// r461 (Joe 12/12): a reply to a proposal goes to the QUOTE's sales rep (the person on the proposal), like most companies.
// Rep email = the Team list entry printed on the proposal (_quoteRepContact). No usable rep email → the old rule
// (DCC quote → the DCC company email, otherwise the sending address).
// r462: the address a DCC proposal is sent from — Settings → DCC Brand "DCC proposals send from" when it is on the
// verified sending domain (Mailgun sends only from that domain), else the normal Proposals From address.
function _dccQuoteFrom(qb, mc){
  var a = String((qb && qb.qfrom) || '').trim();
  return (a && mc && mc.isCompanyAddress(a)) ? a : (mc ? mc.quoteAddr : '');
}
function _proposalReplyTo(q, fromAddr, qb){
  var r = '';
  try { r = String((_quoteRepContact(q) || {}).email || '').trim(); } catch(_){}
  if (r && (typeof _validEmail !== 'function' || _validEmail(r))) return r;
  return (qb && qb._isDCC) ? (qb.cemail || fromAddr) : fromAddr;
}
function _proposalCompany(q){
  var s = (typeof DB !== 'undefined' && DB.settings) || {};
  var b = (typeof _brandFor === 'function') ? _brandFor(q) : { _isDCC:false };
  return b._isDCC ? (b.cname || 'DCC') : (typeof coLabel === 'function' ? coLabel() : (s.cname || ''));
}
function proposalIntroText(q, tpl){
  var t = (tpl == null) ? proposalIntroTpl(((typeof DB !== 'undefined' && DB.settings) || {}).sgBody) : String(tpl);
  var first = q.contactName ? String(q.contactName).split(' ')[0] : (q.cn || 'there');
  return t.split('{customer}').join(String(q.cn || 'your organization').replace(/\.+$/, ''))
          .split('{contact}').join(first)
          .split('{job_name}').join(q.jn || 'your project')
          .split('{quote_num}').join(q.num || '')
          .split('{company}').join(_proposalCompany(q) || '');
}
// The message for THIS send: what is in Review & Send's Message box when it is open, else the Settings default.
function _proposalIntroForSend(q){
  var box = (typeof document !== 'undefined') ? document.getElementById('eq-message') : null;
  if (box && _emailQuoteData === q) return box.value;
  return proposalIntroText(q);
}
if (typeof window !== 'undefined') { window.proposalIntroTpl = proposalIntroTpl; window.proposalIntroText = proposalIntroText; }

function openEmailQuoteModal(q){
  var modal = document.getElementById('modal-email-quote');
  if (!modal) { showToast('Email dialog missing','error'); return; }
  var s = DB.settings || {};
  // r86: persist the portal token NOW (before the link is ever shown/copied) so the emailed
  // "Approve Proposal" link always resolves — even if the proposal is sent from Outlook.
  _ensureApprovalToken(q);
  var toEmail = _quoteRecipientEmail(q);
  // (r188) DCC-flagged quote → subject + from line read under the DCC brand.
  var _qb0 = (typeof _brandFor==='function') ? _brandFor(q) : {_isDCC:false};
  var _co = _proposalCompany(q) || 'us';   // r404: one company helper for subject + message
  var subjectTpl = proposalSubjectTpl(s.sgSubject);   // r403
  var subject = subjectTpl.split('{company}').join(_co||'us').replace('{quote_num}',q.num||'').replace('{job_name}',q.jn||'Project Quote').replace('{customer}',q.cn||'');

  var toEl = document.getElementById('eq-to');
  var ccEl = document.getElementById('eq-cc');
  var subEl = document.getElementById('eq-subject');
  var fromEl = document.getElementById('eq-from');
  if (toEl) toEl.value = toEmail || '';
  if (ccEl) ccEl.value = '';
  var bccEl = document.getElementById('eq-bcc');   // r461: hidden copy to the sender, removable, more can be added
  if (bccEl) bccEl.value = (typeof bccMyEmail === 'function') ? bccMyEmail() : (_meSender().email || '');   // r673: empty on staging
  var bccHint = document.getElementById('eq-bcc-hint'); if (bccHint && typeof bccHintText === 'function') bccHint.textContent = bccHintText();
  if (subEl) subEl.value = subject;
  var msgEl = document.getElementById('eq-message');   // r404: this send's opening sentence, from the Settings default
  if (msgEl) {
    msgEl.value = proposalIntroText(q);
    msgEl.oninput = function(){ var f = document.getElementById('eq-preview'); if (f) { try { f.srcdoc = buildEmailBodyHTML(q, msgEl.value); } catch(_){} } };
  }
  var _mgAddr0 = mailCfg().quoteAddr;   // r360
  // DCC: keep the verified Mailgun sending address (DCC has no verified domain), show the DCC NAME,
  // and replies route to the DCC email (set as Reply-To at send). TCSS: logged-in user's @tcss.com.
  var _me0 = _meSender();   // r411: the signed-in person sends it (was the company-wide Settings name/email)
  var fromAddr = _qb0._isDCC ? _dccQuoteFrom(_qb0, mailCfg())   // r462
               : ((_me0.email && mailCfg().isCompanyAddress(_me0.email)) ? _me0.email : _mgAddr0);   // r360: company domain from Settings
  var fromName = _qb0._isDCC ? (_qb0.cname || 'DCC') : (_me0.name || s.cname || coLabel());   // r360 / r411
  var _replyShow = _proposalReplyTo(q, fromAddr, _qb0);   // r461: the quote's sales rep
  if (fromEl) fromEl.textContent = fromName + ' <' + fromAddr + '>' + (_replyShow && _replyShow !== fromAddr ? '  ·  Replies go to: ' + _replyShow : '');

  // live preview
  var frame = document.getElementById('eq-preview');
  if (frame) {
    try { frame.srcdoc = buildEmailBodyHTML(q, msgEl ? msgEl.value : undefined); } catch(e){ frame.srcdoc = '<p style="font-family:sans-serif;padding:20px;color:#c00">Preview error: '+e.message+'</p>'; }
  }
  modal.style.display = 'flex';
}

function closeEmailQuoteModal(){
  var modal = document.getElementById('modal-email-quote');
  if (modal) modal.style.display = 'none';
}

async function sendQuoteConfirmed(){
  var q = _emailQuoteData;
  if (!q) { showToast('No quote loaded','error'); return; }
  // r102: resolve the quote's canonical SAVED record + id ONCE, up front, by id OR number. A quote sent
  // from the editor can arrive as a form-built object with an empty id; without this, the email gets
  // tagged with the quote NUMBER instead of the id AND the "flip to Sent" step silently misses — so the
  // quote shows Delivered but stays stuck on Draft (that's what happened to Q-2073). Both steps below use
  // this one stable id so a delivered proposal always flips to Sent.
  var _savedQuote = (q.id ? (DB.quotes||[]).find(function(x){ return x.id===q.id; }) : null)
                 || (q.num ? (DB.quotes||[]).find(function(x){ return x.num===q.num; }) : null) || null;
  var _canonId = (q.id || (_savedQuote && _savedQuote.id) || q.num || '');
  var s = DB.settings || {};
  // (r188) Resolve the brand ONCE for this send — drives the PDF name, from-name, Reply-To and logo.
  var _qb = (typeof _brandFor==='function') ? _brandFor(q) : {_isDCC:false};
  if (typeof mailKeySet==='function' && !mailKeySet()) { showToast('Email sending key not set — go to Settings → Email sending','error',5000); return; }   // r497

  var toList = _parseEmails((document.getElementById('eq-to')||{}).value);
  var ccList = _parseEmails((document.getElementById('eq-cc')||{}).value);
  var bccList = _parseEmails((document.getElementById('eq-bcc')||{}).value);   // r461
  var subject = ((document.getElementById('eq-subject')||{}).value||'').trim();

  if (!toList.length) { showToast('Add at least one recipient','error'); return; }
  var bad = toList.concat(ccList, bccList).filter(function(e){ return !_validEmail(e); });
  if (bad.length) { showToast('Invalid email: '+bad[0],'error',4000); return; }
  if (!subject) { showToast('Add a subject','error'); return; }
  if (typeof confirmRecipients === 'function') {   // r358: typo check before sending (Q-2044 went to lisal@tss.com)
    var _rcQ = await confirmRecipients(toList, ccList, bccList); if (!_rcQ) return;
    toList = _rcQ.to; ccList = _rcQ.cc; bccList = _rcQ.bcc || bccList;
    var _eqT = document.getElementById('eq-to'), _eqC = document.getElementById('eq-cc'), _eqB = document.getElementById('eq-bcc');
    if (_eqT) _eqT.value = toList.join(', '); if (_eqC) _eqC.value = ccList.join(', '); if (_eqB) _eqB.value = bccList.join(', ');
  }

  var sendBtn = document.getElementById('eq-send-btn');
  if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Sending...'; }
  showToast('Generating PDF and sending...','info',4000);

  try {
    // Load html2canvas + jsPDF if needed
    if (typeof html2canvas === 'undefined') {
      await new Promise(function(res,rej){ var el=document.createElement('script'); el.src='https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'; el.onload=res; el.onerror=rej; document.head.appendChild(el); });
    }
    if (typeof window.jspdf === 'undefined') {
      await new Promise(function(res,rej){ var el=document.createElement('script'); el.src='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'; el.onload=res; el.onerror=rej; document.head.appendChild(el); });
    }

    // Render the proposal PDF (reuse the client print layout). (r192) Render at 609px (≈700/1.15) so the
    // emailed proposal PDF prints ~15% bigger — jsPDF fits the captured width to the full page.
    var proposalHTML = buildPrintHTML(q, 'client');
    var div = document.createElement('div');
    div.style.cssText = 'position:fixed;left:-9999px;top:0;width:609px;background:#fff';
    // r448: the emailed page is narrower than a Word table pasted at 6.5in — let such a table fit instead of running off the page
    div.innerHTML = '<style>.scope-box table{max-width:100%!important}.scope-box table:not(.scope-tbl){width:100%!important}.scope-box table:not(.scope-tbl) td,.scope-box table:not(.scope-tbl) th{width:auto!important}</style>' + proposalHTML;
    document.body.appendChild(div);
    // r448/r450: pages with margins + a footer, and no block cut by a page line (same rules as Print)
    var pdf;
    try { pdf = await _pdfFromDiv(div, { repeatHeads:true, footer: String((q.num||'') + (q.cn ? ' · ' + q.cn : '')) }); }
    finally { if (div.parentNode) div.parentNode.removeChild(div); }
    var pdfBlob = pdf.output('blob');
    var pdfName = _proposalFileBase(q) + '.pdf';   // r312: same name as Print/Save (was "<co>-Q-####.pdf")

    // From = logged-in user's @tcss.com (falls back to mgFrom). (r188) For a DCC quote we keep the
    // VERIFIED Mailgun sending address (DCC has no verified domain — swapping the from-domain would fail
    // SPF/DKIM), but show the DCC NAME and route replies to the DCC email (Reply-To below).
    var _mcQ = mailCfg(); if (_mcQ.missing) { showToast(_mcQ.missing,'error',6000); if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Send Proposal'; } return; }   // r360
    var _mgAddrS = _mcQ.quoteAddr;
    var _meS = _meSender();   // r411: the signed-in person sends it
    var fromAddr = _qb._isDCC ? _dccQuoteFrom(_qb, _mcQ)   // r462
                 : ((_meS.email && _mcQ.isCompanyAddress(_meS.email)) ? _meS.email : _mgAddrS);   // r360
    var fromName = _qb._isDCC ? (_qb.cname || 'DCC') : (_meS.name || s.cname || coLabel());   // r360 / r411
    var fromHdr  = fromName + ' <' + fromAddr + '>';
    var _replyTo = _proposalReplyTo(q, fromAddr, _qb);   // r461: the quote's sales rep

    var _intro = _proposalIntroForSend(q);   // r404: exactly what is in the Message box
    var htmlBody = buildEmailBodyHTML(q, _intro);
    var textBody = buildEmailBody(q, _intro);

    var fd = new FormData();
    fd.append('from', fromHdr);
    fd.append('to', toList.join(','));
    if (ccList.length) fd.append('cc', ccList.join(','));
    if (bccList.length) fd.append('bcc', bccList.join(','));   // r461
    fd.append('h:Reply-To', _replyTo);
    fd.append('subject', subject);
    // Embed the logo inline (cid) so it always displays — email clients (Outlook, Gmail)
    // block remote images by default, which left the header logo blank.
    // (r188) DCC quote: its logo is a data URL (no hosted asset) — embed those bytes as cid:tcsslogo
    // and swap the data URL in the body. TCSS (and DCC with no logo) use the hosted email-logo.png.
    try {
      if (typeof _emailSizeImgs==='function') htmlBody = await _emailSizeImgs(htmlBody);   // r344: Outlook ignores CSS max-size on images
      if (_qb._isDCC && _qb.logoDataUrl && /^data:/.test(_qb.logoDataUrl)) {
        var _dblob = await (await fetch(_qb.logoDataUrl)).blob();
        // (r189) Set the CID content-type from the ACTUAL bytes, not the (possibly wrong) data-URL label.
        var _dmime = (typeof _imgMimeFromDataUrl==='function') ? _imgMimeFromDataUrl(_qb.logoDataUrl) : (_dblob.type || 'image/png');
        htmlBody = htmlBody.split(_qb.logoDataUrl).join('cid:tcsslogo');
        fd.append('inline', new File([_dblob], 'tcsslogo', { type: _dmime }));
      } else if (!_qb._isDCC) {
        var _logoUrl2 = (window.location.origin + window.location.pathname.replace('index.html','').replace(/\/$/,'')) + '/assets/email-logo.png';
        var _lr2 = await fetch(_logoUrl2);
        if (_lr2.ok) {
          var _lb2 = await _lr2.blob();
          htmlBody = htmlBody.split(_logoUrl2).join('cid:tcsslogo');
          fd.append('inline', new File([_lb2], 'tcsslogo', { type: _lb2.type || 'image/png' }));
        }
      }
    } catch(_logoErr){ console.warn('[Email Quote] inline logo embed failed; using remote URL', _logoErr); }
    fd.append('html', htmlBody);
    fd.append('text', textBody);
    fd.append('attachment', new File([pdfBlob], pdfName, {type:'application/pdf'}));
    // Email tracking: open-tracking (pixel) ON so the webhook reports delivery/opens, but CLICK-tracking
    // OFF. r87: Mailgun click-tracking rewrites every link through the tracking domain (email.tcss.com);
    // when that domain isn't resolving, the "Approve Proposal" link dies at the redirect ("can't reach
    // page") before it ever reaches the portal. A customer's approval must never depend on the tracking
    // CNAME being healthy, so the approval link ships as the raw portal URL.
    fd.append('o:tracking','yes');
    fd.append('o:tracking-opens','yes');
    fd.append('o:tracking-clicks','no');
    fd.append('v:probid_type','quote');
    fd.append('v:probid_id', String(_canonId));   // r102: canonical id (uuid when saved) so delivery events key to THIS quote

    var mgDomain = _mcQ.domain;   // r360
    var res = await mgSend(fd, 'quote', _canonId);   // r497: through the server; r637: + the quote id (approval check)
    var data = await res.json().catch(function(){ return {}; });

    if (res.ok) {
      var allTo = toList.concat(ccList).join(', ');
      showToast('✅ Proposal emailed to '+allTo,'success',5000);
      // Pull the delivery status in a few seconds so the Sent/Delivered badge appears
      // on this quote without needing a page reload (events arrive ~2s after send).
      setTimeout(function(){ if(typeof loadEmailEvents==='function') loadEmailEvents(true); }, 4000);
      setTimeout(function(){ if(typeof loadEmailEvents==='function') loadEmailEvents(true); }, 14000);
      // mark quote sent (only after a successful send) — use the canonical saved record resolved up top,
      // so this flips reliably even when the send started from a form-derived quote that had no id.
      // r272: a (re)send flips the quote to 'sent'. Besides a first send of a draft, this now also
      // covers a RESEND after the customer clicked "Request Changes" (status 'followup'/'review') —
      // i.e. the revised quote going back out. In that revised-resend case we restart the age clock
      // (sentDate=today) and recompute a fresh follow-up date, so the pipeline treats it as a new
      // send. Closed quotes (approved/won/declined) are never resurrected.
      function _applySendStatus(obj){
        var s = String(obj.status||'').toLowerCase();
        var hadChangeReq = !!(obj.approval && obj.approval.status === 'changes_requested');
        var wasRevised = (s==='followup' || s==='review' || hadChangeReq);  // customer had asked for changes
        if (s==='' || s==='draft' || wasRevised) obj.status = 'sent';
        if (wasRevised || !obj.sentDate) {
          obj.sentDate = getTodayISO();
          try { if (typeof calcFollowupDate==='function') obj.followupDate = calcFollowupDate(obj.sentDate); } catch(_e){}
        }
        // r273: sending the revised quote RESOLVES the change request — clear the approval signal so
        // the blinking "Changes Requested" list badge and the dashboard "needs a response" bucket
        // drop it. The quote_approvals audit history is untouched. Pushes approval_status=null.
        if (hadChangeReq) obj.approval = null;
      }
      var saved = _savedQuote;
      if (saved) {
        _applySendStatus(saved);
        saved.emailedTo = allTo; saved.emailedAt = new Date().toISOString();
        if (q.approvalToken) saved.approvalToken = q.approvalToken;
        saveDB(); renderQuotes && renderQuotes(); renderDash && renderDash();
      } else {
        _applySendStatus(q);
      }
      // Persist the approval token to the cloud so the portal link in the email resolves.
      try {
        if (q.id && _sb && _currentUser && q.approvalToken) {
          await _sb.from('quotes').update({ approval_token: q.approvalToken }).eq('id', q.id);
        }
      } catch(_tokErr){ console.warn('[Email Quote] approval token persist failed', _tokErr); }
      var stEl = document.getElementById('qq-status');
      if (stEl && (stEl.value==='draft' || stEl.value==='followup' || stEl.value==='review')) stEl.value='sent';
      // r473: redraw the stage bar + status badge — live 12/12 the sent Q-2095 still read 'DRAFT' / Stage 1 (DB said Sent)
      try { if (typeof updateQQStage3UI==='function') updateQQStage3UI(); if (typeof qqStage4Init==='function') qqStage4Init(); } catch(_stE){}
      closeEmailQuoteModal();
      if (typeof qrFreeze === 'function') qrFreeze(_savedQuote || q, 'email', allTo, pdfBlob);   // r466: freeze this revision with the PDF that went out
    } else {
      showToast('Mailgun error: '+(data.message||('Status '+res.status)),'error',6000);
      console.error('[Mailgun quote]',data);
    }
  } catch(e) {
    showToast('Failed to send: '+e.message,'error',5000);
    console.error('[Email Quote]',e);
  } finally {
    if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Send Proposal'; }
  }
}

// From preview modal — uses the currently previewed quote data
function emailQuote() {
  if (typeof hasPermission==='function' && !hasPermission('quote.send')) { showToast('You do not have permission to send quotes','error'); return; }
  // Get quote data from the current QQ form (same as what's in preview)
  const q = getQData();
  q.num = (document.getElementById('qq-num')||{}).value || '';
  // r313: email the quote the preview is SHOWING. A preview opened from the Quotes list / View
  // (previewFromView) holds the SAVED record (it has an id); the old check here keyed on
  // `_printMode==='saved'`, which nothing ever sets — so it always fell through to the editor form,
  // emailing a blank quote (no number/customer/recipient) or whatever quote the editor last held.
  // A preview opened from the editor (previewQQ) is form-built with no id → keep the form path.
  if (_previewQuoteData && _previewQuoteData.id) {
    const saved = DB.quotes.find(function(x){ return x.id == _previewQuoteData.id; });
    if (saved) { fireEmailQuote(saved); return; }
  }
  fireEmailQuote(q);
}

// From QQ toolbar — r103: actually SAVE + number the quote first (the old code only claimed to,
// and emailed an unsaved quote tagged num='DRAFT' — so the delivery could never flip it to Sent,
// the Q-2073-class "delivered but stuck on Draft" bug from a second trigger). Now we save, then
// email the real saved+numbered record so sendQuoteConfirmed's canonical-id flip always lands.
async function emailQuoteQQ() {
  if (typeof hasPermission==='function' && !hasPermission('quote.send')) { showToast('You do not have permission to send quotes','error'); return; }
  const cn = (document.getElementById('qq-cn')||{}).value || '';
  const jn = (document.getElementById('qq-jn')||{}).value || '';
  if (!cn.trim() || !jn.trim()) {
    showToast('Please enter a customer name and job name before emailing.','error'); return;
  }
  // Save first if this quote has no id yet, so it exists in DB.quotes with a real number
  // before the email goes out. saveQQ is idempotent now (r103 identity fix) — a quote that is
  // already saved just updates in place, no duplicate.
  if (!_qqCurrentId() && typeof saveQQ === 'function') { await saveQQ(); }
  const id = _qqCurrentId();
  const saved = id ? (DB.quotes||[]).find(function(x){ return x.id === id; }) : null;
  // Prefer the saved record; fall back to form data (never a 'DRAFT'-numbered stub).
  const q = saved || getQData();
  if (!saved) q.num = _qqCurrentNum() || '';
  fireEmailQuote(q);
}

// From quotes list / view modal — uses saved quote
function emailSavedQuote(qid) {
  const q = DB.quotes.find(function(x){ return x.id == qid; });
  if (q) fireEmailQuote(q);
}
let _viewingQuoteId = null;

// r467 (Joe 12/12): ONE duplicate for every path — the list's ⧉ Copy, the preview's Duplicate and the editor's Duplicate.
// Confirm → save unsaved changes (when it is the quote open in the editor) → new number → a fresh draft with no
// revisions, no internal approval, no customer approval / signature, no send marks, no lead link → saved → opened.
function dupQuoteClone(q, newId, newNum, today, meId){
  var nq = JSON.parse(JSON.stringify(q));
  // every app-only mark (sync baseline, "existing record" flags…) stays with the original
  Object.keys(nq).forEach(function(k){ if (k.charAt(0) === '_') delete nq[k]; });
  nq.id = newId;
  nq.num = newNum;
  nq.status = 'draft';
  // A duplicate is a brand-new draft — it must AGE FROM TODAY, not inherit the original's dates.
  nq.createdAt = new Date().toISOString();
  nq.updatedAt = nq.createdAt;
  nq.dt = today; nq.createdDate = today;
  nq.sentDate = null; nq.wonDate = null; nq.followupDate = '';
  // Valid Until → recompute from today, keeping the original validity window when it can be read
  var validDays = 0;
  if (q.vu && (q.dt || q.createdDate)) validDays = Math.round((new Date(q.vu) - new Date(q.dt || q.createdDate)) / 86400000);
  if (!(validDays > 0)) validDays = (typeof DB !== 'undefined' && DB.settings && DB.settings.validDays) || 30;
  nq.vu = new Date(new Date(today).getTime() + validDays * 86400000).toISOString().split('T')[0];
  // nothing about the original's trip out of ProBid carries over
  delete nq.ia;                       // internal approval (the database starts the copy with none)
  nq.approval = null;                 // customer approval / signature
  nq.approvalToken = (typeof _generateToken === 'function') ? _generateToken() : null;   // its own link, never the original's
  nq.marginBypass = { enabled:false, by:null, at:null };
  delete nq.emailedTo; delete nq.emailedAt; delete nq.portalView;
  nq.leadId = '';                     // the lead stays with the original quote
  nq.createdBy = meId || null;        // the person making the copy created it
  nq.sectionCollapse = {};            // r110: opens fully expanded
  if (nq.items) nq.items = nq.items.map(function(item){ return Object.assign({}, item, { _id: nextLiId() }); });
  return nq;
}
async function dupQuote(id, opts) {
  opts = opts || {};
  var q = DB.quotes.find(function(x){ return x.id == id; });
  if (!q) { showToast('Save the quote first', 'error'); return null; }
  if (typeof hasPermission === 'function' && !hasPermission('quote.create')) { showToast('You do not have permission to create quotes', 'error'); return null; }
  if (!opts.confirmed) {
    var ok = (typeof showConfirm === 'function') ? await showConfirm('Make a copy of ' + (q.num || 'this quote') + '?\n\nThe copy gets a new number and starts as a draft. Revisions, approvals and the customer\'s signature stay with ' + (q.num || 'the original') + '.', { title:'Duplicate quote', okLabel:'Duplicate' }) : true;
    if (!ok) return null;
  }
  // the quote open in the editor with unsaved changes → save them first, so the copy has them and nothing is lost
  var openId = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null;
  if (openId && String(openId) === String(id) && typeof _qqDirty !== 'undefined' && _qqDirty && typeof saveQQ === 'function') {
    await saveQQ();
    if (typeof _qqDirty !== 'undefined' && _qqDirty) { showToast('The quote could not be saved — nothing was copied', 'error', 5000); return null; }
    q = DB.quotes.find(function(x){ return x.id == id; }) || q;
  }
  // r528: the copy takes a few seconds — show it's working and ignore extra clicks meanwhile
  if (window._dupQuoteBusy) { showToast('Already copying — one moment…', 'info', 2500); return null; }
  window._dupQuoteBusy = true;
  showToast('Copying ' + (q.num || 'the quote') + '…', 'info', 4000);
  try {
  var me = (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.id) || null;
  var nq = dupQuoteClone(q, (typeof makeUUID === 'function') ? makeUUID() : Date.now().toString(), await nextQNum(), getTodayISO(), me);
  DB.quotes.unshift(nq);
  saveDB();
  if (typeof _pushQuoteToCloud === 'function') { try { await _pushQuoteToCloud(nq); } catch(e){ console.warn('[dup] push', e); } }
  editQuote(nq.id);
  showToast('Copied ' + (q.num || '') + ' → ' + nq.num + ' (draft)', 'success', 4000);
  return nq;
  } finally { window._dupQuoteBusy = false; }
}
// the editor's Duplicate button: it copies the quote on screen (saving it first when needed)
async function qqDuplicate(){
  if (window._dupQuoteBusy) { showToast('Already copying — one moment…', 'info', 2500); return; }   // r528
  var id = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null;
  var num = (typeof _qqCurrentNum === 'function') ? _qqCurrentNum() : '';
  var ok = (typeof showConfirm === 'function') ? await showConfirm('Make a copy of ' + ((num && num !== 'PREVIEW' && num !== 'DRAFT') ? num : 'this quote') + '?\n\nUnsaved changes are saved first. The copy gets a new number and starts as a draft. Revisions, approvals and the customer\'s signature stay with the original.', { title:'Duplicate quote', okLabel:'Duplicate' }) : true;
  if (!ok) return;
  if ((!id || (typeof _qqDirty !== 'undefined' && _qqDirty)) && typeof saveQQ === 'function') {
    await saveQQ();
    id = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null;
    if (!id || (typeof _qqDirty !== 'undefined' && _qqDirty)) { showToast('Save the quote first — nothing was copied', 'error', 5000); return; }
  }
  return dupQuote(id, { confirmed: true });
}

function viewQuote(id) {
  const q = DB.quotes.find(function(x){return x.id==id});
  if (!q) return;
  _viewingQuoteId = id;
  const body = document.getElementById('modal-view-body');
  if (!body) return;
  const envLabel = q.envLabel || (ENV_PRESETS[q.env] ? ENV_PRESETS[q.env].label : q.env || '');
  const healthColor = q.pricingHealth==='Healthy'?'#2e7d32':q.pricingHealth==='Watch'?'#e65100':'#c62828';
  body.innerHTML = '<div class="form-row cols3">' +
    '<div><label>Quote #</label><div style="font-weight:700;font-size:15px;color:#1565c0">' + escHtml(q.num||'') + '</div></div>' +
    '<div><label>Customer</label><div style="font-weight:700">' + escHtml(q.cn||'') + '</div></div>' +
    '<div><label>Status</label><span class="status-badge s-' + (q.status||'draft') + '">' + (q.status||'draft') + '</span></div>' +
    '</div>' +
    '<div class="form-row cols3">' +
    '<div><label>Job Name</label><div>' + escHtml(q.jn||'') + '</div></div>' +
    '<div><label>Job Type</label><div>' + escHtml(q.jt||'') + '</div></div>' +
    '<div><label>Environment</label><div>' + escHtml(envLabel) + '</div></div>' +
    '</div>' +
    '<div class="card" style="background:#f8fafc">' +
    '<div class="card-title">💰 Pricing Summary (Margin-Based)</div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;font-size:13px">' +
    '<div><div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #e0e0e0"><span>Material Cost</span><span>' + fmt(q.totalMaterialCost||0) + '</span></div>' +
    '<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #e0e0e0"><span>Labor Hours</span><span>' + ((q.totalLaborHours||0).toFixed(2)) + ' hrs</span></div>' +
    '<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #e0e0e0"><span>Labor Sell' + (laborRateNote(q.laborSell, q.totalLaborHours, q.laborRate) ? ' <span style="color:#78909c;font-size:12px">(' + escHtml(laborRateNote(q.laborSell, q.totalLaborHours, q.laborRate)) + ')</span>' : '') + '</span><span>' + fmt(q.laborSell||0) + '</span></div>' +   // r463
    '<div style="display:flex;justify-content:space-between;padding:4px 0;font-weight:700"><span>Total True Cost</span><span>' + fmt(q.totalCost||0) + '</span></div></div>' +
    '<div><div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #e0e0e0"><span>Target Margin</span><span>' + pct(q.targetMargin||35) + '</span></div>' +
    '<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #e0e0e0"><span>Achieved Margin</span><span style="font-weight:700;color:' + healthColor + '">' + pct(q.achievedMargin||0) + '</span></div>' +
    '<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #e0e0e0"><span>Sell Before Tax</span><span>' + fmt(q.sellBeforeTax||q.subtotal||0) + '</span></div>' +
    '<div style="display:flex;justify-content:space-between;padding:4px 0;font-weight:800;font-size:15px"><span>TOTAL</span><span style="color:#1565c0">' + fmt(q.total||0) + '</span></div></div>' +
    '</div></div>' +
    '<div id="signed-approval-panel"></div>';   // r88: office view of the customer's signed approval
  openModal('modal-view-quote');
  _loadSignedApproval(id);
  // Prev/next arrows — step through quotes by number (read-only view, no dirty guard)
  if (typeof showDocNav === 'function') showDocNav('quote', id, viewQuote, null, 'modal-view-quote');
}

// r88 OFFICE-SIDE view of the signed approval. Reads quote_approvals (authenticated office read)
// for this quote and renders the signature image + the audit block (who/when/method/consent/
// total-at-approval/device) plus any change requests. Best-effort + fully guarded: a missing table,
// no cloud, or no rows simply shows nothing — it never disrupts the Quote Details view.
function _saRow(k, v){ return '<div style="color:#90a4ae;font-weight:700">'+k+'</div><div style="text-align:right">'+v+'</div>'; }
async function _loadSignedApproval(quoteId){
  var el = document.getElementById('signed-approval-panel'); if (!el) return;
  el.innerHTML = '';
  if (typeof _sb==='undefined' || !_sb || typeof _currentUser==='undefined' || !_currentUser) return;
  try {
    var res = await _sb.from('quote_approvals').select('*').eq('quote_id', quoteId).order('created_at', { ascending:false });
    if (res && res.error) { console.warn('[signed approval] load failed', res.error); return; }
    var rows = (res && res.data) || [];
    if (document.getElementById('signed-approval-panel') !== el) return;   // view moved on (prev/next) — don't clobber
    var approved = rows.filter(function(r){ return r.action==='approved'; });
    var changes  = rows.filter(function(r){ return r.action==='changes_requested'; });
    if (!approved.length && !changes.length) return;
    var html = '';
    if (approved.length){
      var a = approved[0];
      var when = a.created_at ? new Date(a.created_at).toLocaleString('en-US',{dateStyle:'long', timeStyle:'short'}) : '';
      var sig = (a.method==='draw' && a.signature_png)
        ? '<img src="'+a.signature_png+'" alt="signature" style="max-height:110px;max-width:100%">'
        : '<div style="font-family:\'Segoe Script\',\'Brush Script MT\',cursive;font-size:36px;color:#1a2332">'+escHtml(a.signer_name||'')+'</div>';
      html += '<div class="card" style="background:#f4faf5;border:1px solid #cfe8d4">'
        + '<div class="card-title" style="color:#2e7d32">✅ Signed Approval</div>'
        + '<div style="border:1px solid #e0e7ef;border-radius:10px;background:#fff;padding:10px;display:flex;align-items:center;justify-content:center;min-height:90px;margin-bottom:12px">'+sig+'</div>'
        + '<div style="display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:13px">'
        + _saRow('Signed by', escHtml(a.signer_name||''))
        + _saRow('Signed', escHtml(when))
        + _saRow('Method', a.method==='draw'?'Drawn signature':'Typed signature')
        + _saRow('Consent', a.consent ? 'Agreed to e-signature' : '—')
        + _saRow('Total at approval', a.total_at_time!=null ? fmt(a.total_at_time) : '—')
        + (a.margin_at_time!=null ? _saRow('Margin at approval', pct(a.margin_at_time)) : '')
        + _saRow('Device', escHtml(a.device||'—'))
        + (a.signer_ip ? _saRow('IP address', escHtml(a.signer_ip)) : '')
        + '</div></div>';
    }
    if (changes.length){
      html += '<div class="card" style="background:#fff8f0;border:1px solid #ffe0b2">'
        + '<div class="card-title" style="color:#e65100">📝 Change Requests</div>';
      changes.forEach(function(c){
        var cw = c.created_at ? new Date(c.created_at).toLocaleString('en-US',{dateStyle:'medium', timeStyle:'short'}) : '';
        html += '<div style="font-size:13px;padding:6px 0;border-bottom:1px solid #f0e0d0">'
          + '<div style="color:#90a4ae">'+escHtml(cw)+(c.signer_name?' · '+escHtml(c.signer_name):'')+'</div>'
          + escHtml(c.note||'') + '</div>';
      });
      html += '</div>';
    }
    el.innerHTML = html;
  } catch(e){ console.warn('[signed approval] load error', e); }
}

// ---- MODAL HELPERS ----
function openModal(id) { const m=document.getElementById(id); if(m){
    // Stack this modal above any modal already open, so a modal launched from
    // within another modal (e.g. Add Manual Entry / Assign Techs from a work order)
    // isn't hidden behind it — all overlays share z-index 1500 by default.
    try {
      var others = [].slice.call(document.querySelectorAll('.modal-overlay.open')).filter(function(o){ return o!==m; });
      if (others.length) {
        var maxZ = 1500;
        // r687: in-app dialogs (confirm/prompt) live at 100000 and up — a window opened or re-opened while one is
        // showing must stay UNDER it (the WO window re-opened at 100010 and hid "Track this job" behind itself)
        others.forEach(function(o){ var z=parseInt(getComputedStyle(o).zIndex,10); if(!isNaN(z)&&z>maxZ&&z<100000) maxZ=z; });
        maxZ = Math.min(maxZ, 99980);
        m.style.zIndex = (maxZ+10);
      } else { m.style.zIndex=''; }
    } catch(e){}
    m.classList.add('open'); const box=m.querySelector('.modal-box'); if(box) box.scrollTop=0; const body=m.querySelector('.modal-body'); if(body) body.scrollTop=0; m.scrollTop=0; } }
function closeModal(id) { if (typeof btForgetModal === 'function') btForgetModal(id);   /* r715: closed → a refresh won't reopen it */
  const m=document.getElementById(id); if(m){ m.classList.remove('open'); m.style.zIndex=''; }
  if (id === 'modal-work-order' && window._woRtfFullId && typeof woRtfCollapse === 'function') woRtfCollapse();   // r443
  // Hide the document prev/next arrows when a document modal closes
  if (typeof hideDocNav === 'function' && ['modal-view-quote','modal-work-order','modal-invoice','modal-contract'].indexOf(id) >= 0) hideDocNav();
}

// ============================================================
// Quote email vs. linked contact — confirmation prompt
// When the user edits the email on the quote form and it differs from the saved
// email of the quote's linked contact, ask whether to keep it just for this quote
// or also update the contact record. Prevents silent contact overwrites and makes
// an intentional per-quote address explicit. Triggered on blur/change of qq-em.
// ============================================================
var _emcState = null;
function _qqCheckEmailVsContact() {
  var emEl  = document.getElementById('qq-em');
  var ctIdEl= document.getElementById('qq-contact-id');
  if (!emEl || !ctIdEl) return;
  var newEmail = (emEl.value || '').trim();
  var ctId     = (ctIdEl.value || '').trim();
  if (!ctId || !newEmail) return;                       // no linked contact or empty field
  var c = (DB.contacts || []).find(function(x){ return x.id === ctId; });
  if (!c || !c.email) return;                           // contact has no email to compare
  if (String(c.email).trim().toLowerCase() === newEmail.toLowerCase()) return;  // same → no prompt
  if (emEl.getAttribute('data-emc-ack') === newEmail) return;  // already decided for this value
  _emcState = { contactId: c.id, newEmail: newEmail, contactEmail: c.email, contactName: c.name || 'this contact' };
  var sv = function(id, v){ var e=document.getElementById(id); if(e) e.textContent = v; };
  sv('emc-new-email', newEmail);
  sv('emc-contact-name', _emcState.contactName);
  sv('emc-contact-name2', _emcState.contactName);
  sv('emc-contact-email', c.email);
  openModal('modal-email-contact-sync');
}
function emcUseForQuoteOnly() {
  var emEl = document.getElementById('qq-em');
  if (emEl && _emcState) emEl.setAttribute('data-emc-ack', _emcState.newEmail);
  closeModal('modal-email-contact-sync');
  _emcState = null;
}
function emcUpdateContact() {
  if (_emcState) {
    var c = (DB.contacts || []).find(function(x){ return x.id === _emcState.contactId; });
    if (c) {
      c.email = _emcState.newEmail;
      try { if (typeof saveDB === 'function') saveDB(); } catch(e){}
      try {
        if (typeof _pushContactToCloud === 'function') _pushContactToCloud(c);
        else if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 300);
      } catch(e){}
      if (typeof showToast === 'function') showToast("Updated " + (c.name || 'contact') + "'s email to " + _emcState.newEmail, 'success');
    }
    var emEl = document.getElementById('qq-em');
    if (emEl) emEl.setAttribute('data-emc-ack', _emcState.newEmail);
  }
  closeModal('modal-email-contact-sync');
  _emcState = null;
}
function emcRevert() {
  var emEl = document.getElementById('qq-em');
  if (emEl && _emcState) { emEl.value = _emcState.contactEmail; emEl.removeAttribute('data-emc-ack'); if (typeof setQQDirty==='function') setQQDirty(true,'Unsaved changes in Quick Quote'); }
  closeModal('modal-email-contact-sync');
  _emcState = null;
}

// ============================================================
// INLINE SECTION EDITORS — click a proposal-section label to edit
// its content in a popup without leaving the quote you're building.
// exec + terms = THIS quote; assumptions + exclusions = the shared
// defaults used on every proposal.
// ============================================================
var _sectionEditorKind = null;
function openSectionEditor(kind) {
  _sectionEditorKind = kind;
  var titleEl = document.getElementById('sec-ed-title');
  var hintEl  = document.getElementById('sec-ed-hint');
  var scopeEl = document.getElementById('sec-ed-scope');
  var ta      = document.getElementById('sec-ed-text');
  if (!ta) return;
  if (kind === 'exec') {
    titleEl.textContent = '📝 Executive Summary';
    scopeEl.textContent = 'This quote only';
    hintEl.textContent  = 'This is what prints. Edit it to override for this quote; clear it (or leave it unchanged) to keep auto-generating from the line items.';
    // Pre-fill with the custom override if there is one, otherwise the SAME auto-generated
    // summary that shows in print preview — so "Edit" never opens blank.
    var _customExec = ((document.getElementById('qq-exec-summary')||{}).value || '').trim();
    ta.value = _customExec ? _customExec : _autoExecSummaryFor(getQData());
    ta.setAttribute('data-placeholder','Leave blank to auto-generate a summary from the equipment on this quote…');
  } else if (kind === 'terms') {
    // Terms is now a full rich editor inline — jump to it instead of the plain popup.
    var _tc = document.getElementById('qq-tc');
    if (_tc) { try { _tc.scrollIntoView({block:'center'}); _tc.focus(); } catch(e){} }
    _sectionEditorKind = null;
    return;
  } else if (kind === 'assumptions') {
    titleEl.textContent = '✅ Assumptions';
    scopeEl.textContent = 'Default — used on ALL proposals';
    hintEl.textContent  = 'Your standard assumptions, applied to every proposal. Format with the toolbar; use the • List button for bullets.';
    var pdA = (typeof getProposalDefaults==='function') ? getProposalDefaults() : (DB.settings.proposalDefaults||{});
    ta.value = (typeof clauseToHtml==='function') ? clauseToHtml(pdA.assumptions, (typeof DEFAULT_ASSUMPTIONS!=='undefined'?DEFAULT_ASSUMPTIONS:[])) : (pdA.assumptions||'');
    ta.setAttribute('data-placeholder','Standard assumptions — use the • List button for bullets…');
  } else if (kind === 'exclusions') {
    titleEl.textContent = '🚫 Exclusions';
    scopeEl.textContent = 'Default — used on ALL proposals';
    hintEl.textContent  = 'Your standard exclusions, applied to every proposal. Format with the toolbar; use the • List button for bullets.';
    var pdE = (typeof getProposalDefaults==='function') ? getProposalDefaults() : (DB.settings.proposalDefaults||{});
    ta.value = (typeof clauseToHtml==='function') ? clauseToHtml(pdE.exclusions, (typeof DEFAULT_EXCLUSIONS!=='undefined'?DEFAULT_EXCLUSIONS:[])) : (pdE.exclusions||'');
    ta.setAttribute('data-placeholder','Standard exclusions — use the • List button for bullets…');
  } else { return; }
  openModal('modal-section-editor');
  setTimeout(function(){ try{ ta.focus(); }catch(e){} }, 60);
}

function saveSectionEditor() {
  var kind = _sectionEditorKind;
  var ta = document.getElementById('sec-ed-text');
  if (!ta) { closeModal('modal-section-editor'); return; }
  var val = ta.value;
  if (kind === 'exec') {
    // Keep "blank = auto": compare the editor's TEXT (tags stripped) to the auto summary; if it's
    // unchanged (or empty) store nothing so it keeps regenerating, else store the rich HTML override.
    var _auto = _autoExecSummaryFor(getQData());
    var _plain = function(s){ return String(s||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim(); };
    var _vt = _plain(val);
    var h = document.getElementById('qq-exec-summary');
    if (h) h.value = (_vt && _vt !== _plain(_auto)) ? val : '';
    if (typeof scheduleQQDraftSave === 'function') scheduleQQDraftSave();
  } else if (kind === 'terms') {
    var t = document.getElementById('qq-tc'); if (t) t.value = val;
    if (typeof scheduleQQDraftSave === 'function') scheduleQQDraftSave();
  } else if (kind === 'assumptions' || kind === 'exclusions') {
    // r30: store free-form rich HTML (was a one-per-line array). Normalize the OTHER (unedited)
    // list through clauseToHtml so a legacy array there is migrated too, never left mixed-type.
    var cur = (typeof getProposalDefaults==='function') ? getProposalDefaults() : (DB.settings.proposalDefaults||{});
    var _toHtml = (typeof clauseToHtml==='function') ? clauseToHtml : function(v){ return (typeof v==='string')?v:''; };
    var pd = {
      showAssumptions: cur.showAssumptions !== false,
      showExclusions:  cur.showExclusions  !== false,
      assumptions: _toHtml(cur.assumptions, (typeof DEFAULT_ASSUMPTIONS!=='undefined'?DEFAULT_ASSUMPTIONS:[])),
      exclusions:  _toHtml(cur.exclusions,  (typeof DEFAULT_EXCLUSIONS!=='undefined'?DEFAULT_EXCLUSIONS:[]))
    };
    if (kind === 'assumptions') pd.assumptions = val; else pd.exclusions = val;
    DB.settings.proposalDefaults = pd;
    if (typeof saveDB === 'function') saveDB();
  }
  closeModal('modal-section-editor');
  if (typeof showToast === 'function') showToast('Saved — back to your quote', 'success', 1800);
  _sectionEditorKind = null;
}

async function deleteQuote(id) {
  // Layer 1 (UX): only offer deletion to roles the permission matrix allows.
  // The database (soft_delete_quote RPC) is the real lock — this just keeps the
  // UI honest and gives a clear message if a disallowed path is reached.
  if (typeof hasPermission === 'function' && !hasPermission('quote.delete')) {
    showToast('Your role is not permitted to delete quotes.', 'error', 5000);
    return;
  }
  if (!(await showConfirm('Delete this quote?\n\nIt moves to the recycle bin — an owner or manager can restore it.', { title:'Delete quote', okLabel:'Delete', danger:true }))) return;   // r368: in-app dialog
  if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
  if (DB.deletedIds.quotes.indexOf(id) < 0) DB.deletedIds.quotes.push(id);
  DB.quotes = DB.quotes.filter(function(q){ return q.id != id; });
  saveDB(); // persist the removal + tombstone right away so a refresh can't resurrect it
  if (window._syncTimer) { clearTimeout(window._syncTimer); window._syncTimer = null; }
  if (_sb && _currentUser) {
    // Server-authoritative soft delete: the RPC checks the caller's role, marks
    // the row deleted_at (recoverable, line items preserved), and writes the audit
    // record — atomically, server-side. A blocked delete returns an error, so we
    // keep the tombstone and retry on the next sync (also covers offline).
    _sb.rpc('soft_delete_quote', { p_id: id }).then(function(r){
      if (r && r.error) {
        console.warn('[Delete] soft_delete_quote:', r.error.message);
        showToast('Cloud delete pending (' + r.error.message + ') — will retry on next sync.', 'error', 6000);
      }
      if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 300);
    });
  }
  renderQuotes(); renderDash();
  showToast('Quote deleted (recoverable)', 'info');
}

// One-time cleanup: remove empty draft "stub" quotes that the pre-fix auto-save left
// orphaned in the DB (customer + job name saved with no line items, $0 total). Routes
// through the SAME tombstone + Supabase delete path as deleteQuote() so the rows are
// removed locally AND in the cloud and can't be resurrected by the next pushAllToCloud.
async function cleanupEmptyDraftQuotes() {
  var openId = (document.getElementById('qq-id')||{}).value || '';
  function isEmptyStub(q) {
    if (!q || !q.id) return false;
    if (q.id === openId) return false;                          // never touch the quote open in the form
    if ((q.status || 'draft').toLowerCase() !== 'draft') return false; // only unsent drafts
    var noItems = !q.items || q.items.length === 0;
    var noEquip = !q.equipmentRows || q.equipmentRows.length === 0;
    var noPD    = !q.perDiemCost || Number(q.perDiemCost) <= 0;
    var noLump  = !(q.lumpSum && q.lumpSum.enabled);
    var zeroTot = !q.total || Number(q.total) <= 0;
    return noItems && noEquip && noPD && noLump && zeroTot;
  }
  var victims = (DB.quotes || []).filter(isEmptyStub);
  if (!victims.length) { showToast('No empty draft quotes to clean up ✓', 'success'); return; }
  if (!(await showConfirm('Found ' + victims.length + ' empty draft quote' + (victims.length===1?'':'s') +
               ' (no line items, $0 total). Delete permanently? This cannot be undone.', { title:'Remove empty drafts', okLabel:'Remove', danger:true }))) return;   // r368: in-app dialog
  if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
  var ids = victims.map(function(q){ return q.id; });
  ids.forEach(function(id){ if (DB.deletedIds.quotes.indexOf(id) < 0) DB.deletedIds.quotes.push(id); });
  DB.quotes = DB.quotes.filter(function(q){ return ids.indexOf(q.id) < 0; });
  if (window._syncTimer) { clearTimeout(window._syncTimer); window._syncTimer = null; }
  if (_sb && _currentUser) {
    ids.forEach(function(id){
      _sb.rpc('soft_delete_quote', { p_id: id }).then(function(r){ if (r && r.error) console.warn('[Cleanup] Quote', id, r.error.message); });
    });
    saveDB();
    if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 400);
  } else {
    saveDB();
  }
  if (typeof renderQuotes === 'function') renderQuotes();
  if (typeof renderDash === 'function') renderDash();
  showToast('Removed ' + victims.length + ' empty draft quote' + (victims.length===1?'':'s') + ' ✓', 'success');
}

function _generateToken() {
  // Generates a secure random UUID-style token
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// ── r339: what the customer approval page shows ───────────────────────────────────────────────────────────
// The approval page must show what the customer received — the CLIENT proposal's line items, equipment rental and
// pricing summary — not a second calculation. So the view is COPIED from the same buildPrintHTML(q,'client') the PDF
// uses, as plain text cells (never cost or margin: the client proposal never contains them). Stored on the quote
// (quotes.portal_view) and returned by portal_get_quote(token). Pure string parsing so it runs (and is tested) anywhere.
var _PV_SECTIONS = /^(Equipment, Materials|Equipment Rental|Pricing Summary)/i;
function _pvText(h){
  var t = String(h||'').replace(/<br\s*\/?>/gi,' ').replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
    .replace(/&mdash;/g,'—').replace(/&ndash;/g,'–').replace(/&middot;/g,'·').replace(/&times;/g,'×')
    .replace(/&#(\d+);/g,function(_,n){ return String.fromCharCode(parseInt(n,10)); });
  return t.replace(/\s+/g,' ').trim();
}
function _portalViewFromHTML(html){
  var out=[];
  String(html||'').split('<div class="prop-section"').slice(1).forEach(function(chunk){
    chunk = chunk.slice(chunk.indexOf('>')+1);   // drop the rest of the opening tag
    var tm = chunk.match(/<div class="prop-section-title">([\s\S]*?)<\/div>/);
    var title = tm ? _pvText(tm[1]) : '';
    if (!_PV_SECTIONS.test(title)) return;
    var tables=[], rest=chunk.replace(tm?tm[0]:'','');
    (chunk.match(/<table[\s\S]*?<\/table>/g)||[]).forEach(function(tb){
      rest = rest.replace(tb,' ');
      var head=[], rows=[];
      var hm = tb.match(/<thead[\s\S]*?<\/thead>/);
      if (hm) (hm[0].match(/<th[\s\S]*?<\/th>/g)||[]).forEach(function(th){ head.push(_pvText(th)); });
      var body = hm ? tb.replace(hm[0],'') : tb;
      var re=/<tr([^>]*)>([\s\S]*?)<\/tr>/g, m;
      while ((m=re.exec(body))){
        var cells=[], wide=false;
        (m[2].match(/<t[dh][\s\S]*?<\/t[dh]>/g)||[]).forEach(function(td){ if(/colspan/i.test(td.slice(0,td.indexOf('>')))) wide=true; cells.push(_pvText(td)); });
        if (!cells.length || !cells.some(Boolean)) continue;
        var cls=(m[1].match(/class="([^"]*)"/)||[])[1]||'';
        rows.push({ c: cells, k: /total-row/.test(cls) ? 'total' : (wide && cells.length===1 ? 'note' : '') });
      }
      if (head.length || rows.length) tables.push({ head: head, rows: rows });
    });
    // Notes = text in the section outside its tables (e.g. "Installation Labor included"). Not for the Pricing Summary —
    // the proposal continues after it with other blocks that are not part of this section.
    var notes=/^Pricing Summary/i.test(title) ? '' : _pvText(rest).slice(0,600);
    if (tables.length || notes) out.push({ title: title, tables: tables, notes: notes });
  });
  return out;
}
function quotePortalView(q){
  try {
    if (!q || typeof buildPrintHTML!=='function') return null;
    var sections=_portalViewFromHTML(buildPrintHTML(q,'client'));
    if (!sections.length) return null;
    return { v:1, total: Math.round((parseFloat(q.total)||0)*100)/100, site: (typeof quoteSiteAddress==='function'?quoteSiteAddress(q):''),
             lump: !!(q.lumpSum && q.lumpSum.enabled), sections: sections, at: new Date().toISOString() };
  } catch(e){ console.warn('[portal view] not built', e && e.message); return null; }
}

// r86: Make the approval-portal token BULLETPROOF. The portal (portal.html) resolves a proposal
// link by matching the URL's token to a quotes row; if that token was never written to the cloud,
// the customer's click 404s ("Proposal Not Found"). That is exactly what happened to Q-2071: the
// token was minted into the email link but only ever persisted as a SIDE EFFECT of a successful
// in-app Mailgun send — so a proposal copied out and sent from Outlook (or any send that didn't
// complete that exact path) shipped a dead link. _ensureApprovalToken makes the token exist AND be
// persisted the MOMENT a link is generated (email modal open / copy-link), independent of how the
// mail actually goes out. Synchronous assign + local mirror (so sync carries it); fire-and-forget
// cloud write (so the portal can resolve it immediately). Idempotent — reuses an existing token so
// links already sent stay stable.
function _ensureApprovalToken(q){
  if (!q) return null;
  var saved = (DB.quotes||[]).find(function(x){ return (q.id && x.id===q.id) || (q.num && x.num===q.num); });
  var tok = q.approvalToken || (saved && saved.approvalToken) || _generateToken();
  q.approvalToken = tok;
  if (saved && saved.approvalToken !== tok){ saved.approvalToken = tok; try { if (typeof saveDB==='function') saveDB(); } catch(_e){} }
  // r339: refresh the approval-page copy from the record being sent, so the link shows what the customer gets.
  var _pvSrc = saved || q, _pv = quotePortalView(_pvSrc);
  if (_pv){ _pvSrc.portalView = _pv; if (saved && saved !== q) q.portalView = _pv; try { if (typeof saveDB==='function') saveDB(); } catch(_e){} }
  _persistApprovalTokenCloud(_pvSrc, tok);
  return tok;
}
function _persistApprovalTokenCloud(q, tok){
  try {
    var cloudId = q && q.id;
    if (cloudId && typeof _sb!=='undefined' && _sb && typeof _currentUser!=='undefined' && _currentUser && tok){
      // two-arg .then (onFulfilled,onRejected) — no .catch chain (keeps the fake-client test honest too)
      var _upd = { approval_token: tok };
      if (q.portalView) _upd.portal_view = q.portalView;   // r339: the approval page's copy of the proposal
      _sb.from('quotes').update(_upd).eq('id', cloudId).then(
        function(r){ if (r && r.error) console.warn('[approval token] cloud persist error', r.error); },
        function(e){ console.warn('[approval token] cloud persist failed', e); }
      );
    }
  } catch(_e){ console.warn('[approval token] persist threw', _e); }
}

async function copyPortalLink(id) {
  var q = DB.quotes.find(function(x){ return x.id === id; });
  if (!q) { showToast('Quote not found', 'error'); return; }
  if (typeof qaGateOut === 'function' && !(await qaGateOut(q, 'link'))) return;   // r464: no approval link until approved
  if (typeof qrFreeze === 'function') { try { await qrLoad(q); } catch(_){} qrFreeze(q, 'link', q.em || ''); }   // r466: the customer gets this version

  // r86: single source of truth for token generation + persistence (local mirror + cloud write),
  // so the link this builds is always backed by a resolvable row.
  _ensureApprovalToken(q);

  var baseUrl = window.location.origin + window.location.pathname.replace('index.html','').replace(/\/$/, '');
  var portalUrl = baseUrl + '/portal.html?token=' + q.approvalToken;
  // r539 (Story 6): a link made on staging opens staging (the portal defaults to production).
  if (typeof PROBID_ENV !== 'undefined' && PROBID_ENV === 'staging') portalUrl += '&env=staging';

  // Send the approval link by opening the user's email client pre-composed; clipboard is the last
  // resort when there's no email on file. (Direct Mailgun send is the main proposal Email flow;
  // this quick action just composes the link.)
  var toEmail = _quoteRecipientEmail(q);
  var toName  = q.contactName || q.cn || '';
  // r539 (Story 6): the email names the QUOTE's letterhead company (a DCC quote said "from ( TCSS ) -- Total Communications…").
  var _lh     = (typeof _brandFor === 'function') ? _brandFor(q) : (DB.settings || {});
  var cname   = (_lh && _lh.cname) || (DB.settings && DB.settings.cname) || '';
  var cabbr   = ((_lh && _lh.cabbr) || '').trim();
  var sender  = (typeof _currentUser!=='undefined' && _currentUser && _currentUser.full_name) || cabbr || cname;   // r411: the person sending it
  // Subject: "Review & approve your proposal Q-#### from ( TCSS ) -- Full Company Name"
  // (the ( abbr ) -- prefix is only added when a short name / abbreviation is set)
  var fromLabel = cabbr ? ('( ' + cabbr + ' ) -- ' + cname) : cname;
  var subject = 'Review & approve your proposal' + (q.num ? ' ' + q.num : '') + ' from ' + fromLabel;
  var body = (toName ? 'Hi ' + toName.split(' ')[0] + ',' : 'Hello,') + '\n\n'
    + 'Your proposal' + (q.jn ? ' for ' + q.jn : '') + ' is ready for your review. You can see the '
    + 'full details and approve it online here:\n\n' + portalUrl + '\n\n'
    + 'If you have any questions, just reply to this email.\n\nThank you,\n' + sender;

  if (!toEmail) {                                      // no email → keep the old copy behavior
    try { await navigator.clipboard.writeText(portalUrl); showToast('No email on file — approval link copied to clipboard', 'info', 5000); }
    catch (e) { await showPrompt('Approval link', 'Copy this link for your customer:', { value: portalUrl, okLabel:'Done' }); }   // r368
    return;
  }
  showToast('Opening your email with the approval link…', 'info', 3000);
  window.location.href = 'mailto:' + encodeURIComponent(toEmail) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}

// ============================================================
// INVOICES PAGE
// ============================================================
// Invoices page: bounded working set is in DB.invoices; a search also queries the FULL
// invoice history in the cloud (load-on-demand) so any historical invoice is findable.
var _invPage = 1, _invKey = null, _invSearchTimer = null, _invCloudRows = [], _invCloudTerm = '', _invCloudBusy = false;
function _invSearch(){
  clearTimeout(_invSearchTimer);
  _invSearchTimer = setTimeout(function(){
    var term = ((document.getElementById('invp-search')||{}).value||'').trim();
    if (term && typeof fetchInvoicesCloud==='function') {
      _invCloudBusy = true; try{ renderInvoicesPage(); }catch(e){}
      fetchInvoicesCloud({ search: term, limit: 400 }).then(function(res){
        _invCloudRows = (res && res.data) || []; _invCloudTerm = term.toLowerCase(); _invCloudBusy = false;
        try{ renderInvoicesPage(); }catch(e){}
      });
    } else {
      _invCloudRows = []; _invCloudTerm = ''; _invCloudBusy = false;
      try{ renderInvoicesPage(); }catch(e){}
    }
  }, 200);
}
function _invGoPage(n){ _invPage = n; renderInvoicesPage(); var t=document.getElementById('invp-list'); if(t&&t.scrollIntoView) t.scrollIntoView({block:'start'}); }
// Column-sort value accessor for the Invoices list headers (see lsHdr/lsApply).
function _invSortVal(inv, f){
  switch(f){
    case 'invoice': return inv.num||'';
    case 'jobcust': return (((inv.job&&inv.job.name)||'')+' '+((inv.job&&inv.job.customer)||'')).trim();
    case 'date':    return inv.date||'';
    case 'due':     return inv.due||'';
    case 'amount':  return inv.total||0;
    default: return '';
  }
}
// r650: ONE "late" rule for an invoice, the same as the overdue alert (fn_inv_overdue_list) and the page totals
// (invoice_page_totals): not draft / void / paid, more than $0 still owed; "Due on Receipt" → late after the invoice
// date + Settings "count as late after (days)" (default 30); other terms → after the due date.
function _invIsoAddDays(iso, n){ var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||'')); if(!m) return ''; var d=new Date(Date.UTC(+m[1], +m[2]-1, +m[3]+n)); return d.toISOString().slice(0,10); }
function _invBalance(inv){ var paid=(DB.invoicePayments||[]).filter(function(p){ return p.invoiceId===inv.id; }).reduce(function(s,p){ return s+(parseFloat(p.amount)||0); },0); return (parseFloat(inv.total)||0)-paid; }
function invIsLate(inv, today, balance){
  if (!inv) return false;
  var st = inv.status || 'draft';
  if (st==='paid' || st==='void' || st==='draft') return false;
  if (!((parseFloat(inv.total)||0) > 0)) return false;
  if (balance != null && !(balance > 0.005)) return false;
  var days = parseInt(((typeof DB!=='undefined' && DB.settings) || {}).invoiceDueOnReceiptDays, 10); if (!(days >= 1)) days = 30;
  var re = /^\d{4}-\d{2}-\d{2}$/, eff = '';
  if (/receipt/i.test(inv.terms||'')) { var base = re.test(inv.date||'') ? inv.date : (re.test(inv.due||'') ? inv.due : ''); if (base) eff = _invIsoAddDays(base, days); }
  else if (re.test(inv.due||'')) eff = inv.due;
  return !!eff && eff < today;
}
// r650: the tiles — the server's numbers for every invoice the person may read; the loaded set until it answers.
var _invTilesCache = null, _invTilesSeq = 0, _invTilesTimer = null;
function _invTilesLocal(invs, today){
  var t = { n:0, out:0, paid:0, over:0 };
  invs.forEach(function(i){
    var st = i.status || 'draft'; if (st==='draft' || st==='void') return;
    var tot = parseFloat(i.total)||0, bal = _invBalance(i);
    t.n++;
    if (st==='paid') t.paid += tot; else { t.out += Math.max(bal, 0); t.paid += Math.min(Math.max(tot-bal,0), tot); }
    if (invIsLate(i, today, bal)) t.over++;
  });
  return t;
}
function _invTilesShow(t){
  function setS(id,v){ var el=document.getElementById(id); if(el) el.textContent=v; }
  setS('invp-total',  (t.n||0).toLocaleString());
  setS('invp-unpaid', '$'+Math.round(t.out||0).toLocaleString());
  setS('invp-paid',   '$'+Math.round(t.paid||0).toLocaleString());
  setS('invp-overdue',(t.over||0).toLocaleString());
}
function _invTilesFetch(co, today){
  if (typeof _sb==='undefined' || !_sb || typeof _currentUser==='undefined' || !_currentUser) return;
  var seq = ++_invTilesSeq, key = co+'|'+today;
  clearTimeout(_invTilesTimer);
  _invTilesTimer = setTimeout(async function(){
    try {
      var r = await _sb.rpc('invoice_page_totals', { p_co: co || null, p_today: today });
      if (seq !== _invTilesSeq || !r || r.error || !r.data || !r.data[0]) return;   // an older answer or no server function → keep the local numbers
      var x = r.data[0];
      var t = { n:+x.n||0, out:+x.outstanding||0, paid:+x.paid||0, over:+x.overdue||0 };
      _invTilesCache = { key:key, t:t };
      if (document.getElementById('invp-total')) _invTilesShow(t);
    } catch(e){}
  }, 400);
}

function renderInvoicesPage() {
  var search = ((document.getElementById('invp-search')||{}).value||'').toLowerCase();
  var filter = (document.getElementById('invp-filter')||{}).value||'';
  var today  = getTodayISO();
  var _key = search+'|'+filter+'|'+(((document.getElementById('invp-co')||{}).value)||'');
  if (_key !== _invKey) { _invPage = 1; _invKey = _key; }
  // Base = bounded working set; when searching, merge in cloud matches (dedupe by id)
  var base = (DB.invoices||[]).slice();
  if (search && _invCloudTerm===search && _invCloudRows.length) {
    var have = {}; base.forEach(function(i){ if(i&&i.id) have[i.id]=1; });
    _invCloudRows.forEach(function(i){ if(i&&i.id&&!have[i.id]) base.push(i); });
  }
  var invs = base.filter(function(i){ return i.type!=='recurring' && !(i.num||'').match(/^INV-(RC|MSC)/); }).slice();
  // r523 (Joe 12/17): company filter — the company the invoice was issued under (no company saved = TCSS, as on the
  // invoice itself). Applied before the totals, so the cards above show that company's numbers.
  var _coSel = document.getElementById('invp-co');
  var _dccOn = !!(DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname);
  if (_coSel) {
    _coSel.style.display = _dccOn ? '' : 'none';
    if (!_dccOn) _coSel.value = '';
    // r523 (Joe 12/17): starts on your own company (your login's home company); "All companies" shows both
    else if (!_coSel.dataset.init) {
      _coSel.dataset.init = '1';
      var _home = (typeof coMine === 'function') ? coMine().home : null;
      _coSel.value = (_home === 'TCSS' || _home === 'DCC') ? _home : '';
    }
  }
  var _co = _coSel ? _coSel.value : '';
  if (_co) invs = invs.filter(function(i){ return ((i.brand==='DCC') ? 'DCC' : 'TCSS') === _co; });

  // r650: overdue = the alert's rule (invIsLate): never a draft, void, paid or $0 invoice; "Due on Receipt" gets the grace days
  invs = invs.map(function(inv){
    return Object.assign({}, inv, {isOverdue: invIsLate(inv, today, _invBalance(inv))});
  });

  // r650: the tiles count EVERY invoice the person may read (server, invoice_page_totals), not only the loaded ones —
  // prod showed 474 / $1,042,809 with 12,158 invoices in the database. Drafts and voids are left out; Outstanding takes
  // payments off. Until the server answers (or offline) the same rules run on the loaded set.
  _invTilesShow((_invTilesCache && _invTilesCache.key===(_co||'')+'|'+today) ? _invTilesCache.t : _invTilesLocal(invs, today));
  _invTilesFetch(_co||'', today);

  // Search + filter
  if (search) invs = invs.filter(function(i){
    return (i.num||'').toLowerCase().includes(search)||
           (i.job&&(i.job.customer||'').toLowerCase().includes(search))||
           (i.job&&(i.job.name||'').toLowerCase().includes(search));
  });
  if (filter==='sent')    invs = invs.filter(function(i){ return i.status!=='paid' && i.status!=='void' && i.status!=='draft'; });   // r650: Unpaid = sent and owing
  if (filter==='draft')   invs = invs.filter(function(i){ return !i.status || i.status==='draft'; });   // r650
  if (filter==='counter') invs = invs.filter(function(i){ return i.type==='counter' || i.counterSale; });   // r653
  if (filter==='paid')    invs = invs.filter(function(i){ return i.status==='paid'; });
  if (filter==='overdue') invs = invs.filter(function(i){ return i.isOverdue; });

  var cont = document.getElementById('invp-list');
  if (!cont) return;

  if (!invs.length) {
    cont.innerHTML = '<div style="padding:40px;text-align:center;color:#90a4ae">'+
      (search||filter?'No invoices match your search.':'No invoices yet. Generate one from any job using the 🧾 button.')+
    '</div>';
    return;
  }

  var _invCols = [['invoice','Invoice'],['jobcust','Job / Customer'],['date','Date'],['due','Due'],['amount','Amount'],[null,'Actions']];
  var header = '<div style="display:grid;grid-template-columns:1fr 1.5fr 0.8fr 0.8fr 0.8fr 300px;gap:12px;padding:8px 14px;border-bottom:2px solid #e8e8e8;background:#f8f9fa;border-radius:8px 8px 0 0">'+
    _invCols.map(function(c){
      var inner = c[0] ? lsHdr('invoices', c[0], c[1]) : escHtml(c[1]);
      return '<span style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px">'+inner+'</span>';
    }).join('')+
  '</div>';

  // Default order is newest-first; a clicked column header (lsApply) overrides it.
  invs.sort(function(a,b){ return (b.date||'').localeCompare(a.date||''); });
  invs = lsApply('invoices', invs, _invSortVal);
  // Pagination (100/page) — bounds the DOM even when a broad search returns many.
  var _invTotal = invs.length;
  var _invPages = Math.max(1, Math.ceil(_invTotal/100));
  if (_invPage > _invPages) _invPage = _invPages;
  if (_invPage < 1) _invPage = 1;
  var _invStart = (_invPage-1)*100;
  var _canEd = _invCan('invoice.edit'), _canVoid = _invCan('invoice.void');   // r418 (rule 92): buttons follow the matrix; the database enforces it
  var rows = invs.slice(_invStart, _invStart+100)
  .map(function(inv){
    var isPaid    = inv.status==='paid';
    var isPartial = inv.status==='partial';
    var isVoid    = inv.status==='void';
    var isDraft   = !inv.status || inv.status==='draft';   // r650: a draft hasn't gone out — it reads "Draft", never Unpaid / Overdue
    var isOverdue = inv.isOverdue && !isVoid && !isDraft;
    var payments  = (DB.invoicePayments||[]).filter(function(p){ return p.invoiceId===inv.id; });
    var totalPaid = payments.reduce(function(s,p){ return s+parseFloat(p.amount||0); }, 0);
    var balance   = (inv.total||0) - totalPaid;
    var statusBg  = isVoid?'#eceff1':isDraft?'#f1f3f5':isPaid?'#e8f5e9':isPartial?'#e3f2fd':isOverdue?'#ffebee':'#fff3e0';
    var statusCol = isVoid?'#78909c':isDraft?'#546e7a':isPaid?'#2e7d32':isPartial?'#1565c0':isOverdue?'#c62828':'#e65100';
    var statusLbl = isVoid?'⊘ Void':isDraft?'✎ Draft':isPaid?'✓ Paid':isPartial?('⬛ Partial ($'+balance.toLocaleString('en-US',{minimumFractionDigits:2})+' due)'):isOverdue?'⚠ Overdue':'Unpaid';

    return '<div style="display:grid;grid-template-columns:1fr 1.5fr 0.8fr 0.8fr 0.8fr 300px;gap:12px;padding:12px 14px;border-bottom:1px solid #f0f0f0;align-items:center;cursor:pointer" onclick="reprintInvoice(\''+inv.id+'\')">'+
      '<div>'+
        '<div style="font-weight:700;font-size:13px;color:#1565c0">'+escHtml(inv.num||'')+
          (inv.brand==='DCC' && _dccOn ? ' <span style="background:#f3e5f5;color:#6a1b9a;border-radius:4px;padding:0 5px;font-size:10px;font-weight:700">DCC</span>' : '')+'</div>'+   // r523
        (inv.po?'<div style="font-size:11px;color:#90a4ae">PO: '+escHtml(inv.po)+'</div>':'')+
        ((inv.type==='counter'||inv.counterSale)?'<div style="font-size:10px;font-weight:700;color:#6a1b9a;letter-spacing:.3px">🧾 COUNTER SALE'+(inv.walkIn?' · WALK-IN':'')+'</div>':'')+   /* r653 */
      '</div>'+
      '<div>'+
        '<div style="font-weight:600;font-size:13px">'+escHtml(_invClean((inv.job&&inv.job.name)||''))+'</div>'+
        '<div style="font-size:11px;color:#546e7a">'+escHtml((inv.job&&inv.job.customer)||'')+'</div>'+
      '</div>'+
      '<div style="font-size:12px;color:#546e7a">'+escHtml(inv.date||'')+'</div>'+
      '<div style="font-size:12px;color:'+(isOverdue?'#c62828':'#546e7a')+'">'+escHtml(inv.due||'—')+'</div>'+   /* r650: red only when truly late */
      '<div>'+
        '<div style="font-weight:700;font-size:14px;color:#0d1b2a">'+fmt(inv.total||0)+'</div>'+
        '<span style="background:'+statusBg+';color:'+statusCol+';border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">'+statusLbl+'</span>'+
      '</div>'+
      // r523 (Joe 12/17): every button keeps its own spot. Edit · Print · Record payment · Paid · Void — a button that
      // doesn't apply leaves an empty space instead of letting the ones to its right slide over, and Unvoid takes
      // Void's spot. Fixed widths add up to the 300px Actions column (66+38+38+62+80 + 4 gaps of 4px).
      '<div style="display:flex;gap:4px" onclick="event.stopPropagation()">'+
        _invSlot(66, _canEd?'<button class="btn btn-outline btn-sm" onclick="reprintInvoice(\''+inv.id+'\')" title="Edit">✏ Edit</button>':'<button class="btn btn-outline btn-sm" onclick="reprintInvoice(\''+inv.id+'\')" title="View">👁 View</button>')+
        _invSlot(38, '<button class="btn btn-outline btn-sm" onclick="printInvoiceDirect(\''+inv.id+'\')" title="Print">🖨</button>')+
        _invSlot(38, _canEd&&!isVoid&&!isPaid?'<button class="btn btn-outline btn-sm" onclick="openRecordPayment(\''+inv.id+'\')" title="Record Payment">💵</button>':'')+
        _invSlot(62, _canEd&&!isVoid&&!isPaid?'<button class="btn btn-primary btn-sm" onclick="markInvoicePaid(\''+inv.id+'\')" title="Mark Fully Paid">✓ Paid</button>':'')+
        _invSlot(80, !_canVoid?'':(isVoid?'<button class="btn btn-outline btn-sm" onclick="unvoidInvoice(\''+inv.id+'\')" title="Restore (un-void)">↩ Unvoid</button>':'<button class="btn btn-danger btn-sm" onclick="voidInvoice(\''+inv.id+'\')" title="Void this invoice">⊘ Void</button>'))+
      '</div>'+
    '</div>';
  }).join('');

  var note = search
    ? '<div class="list-pager-info" style="padding:6px 14px">'+(_invCloudBusy?'Searching all invoice history…':('Searched all invoice history — '+_invTotal+' match'+(_invTotal===1?'':'es')))+'</div>'
    : '<div class="list-pager-info" style="padding:6px 14px">Showing recent &amp; open invoices — type in the search box to find any invoice in your full history.</div>';
  var pager = _listPager(_invPage, _invPages, _invTotal, _invStart, Math.min(100,_invTotal-_invStart), '_invGoPage');
  cont.innerHTML = header + rows + note + pager;
}

// r344: Payment Terms / Invoice Date change → due date follows (user can still type a different due date after)
function invSyncDue(){
  var t=(document.getElementById('inv-terms')||{}).value||'', d=(document.getElementById('inv-date')||{}).value||'';
  var due=document.getElementById('inv-due'); if(!due || typeof invDueFromTerms!=='function') return;
  var v=invDueFromTerms(d,t); if(v) due.value=v;
}
// r411: the invoice lines a linked QUOTE would produce (labor at its effective rates, flat labor, material at the quote's
// sell multiplier). Used by the editor's automatic fill for quote invoices and by the 'Copy lines from quote' button.
function _invItemsFromQuote(quote, invJob, inv) {
  // r491: ONE builder for quote → invoice lines (the editor's "Copy lines from quote" AND a new invoice from a job).
  // A quote line can carry material AND labor (a camera + its install hours) — bill BOTH, in the quote's order.
  // Before r491 a line with hours lost its material (Q-2041: $43.11 camera dropped, invoice $196.61 vs signed $242.74).
  // Material sells at the quote's own material price (materialSell ÷ every line's material cost); labor at the line's rate.
  var freshItems = [];
  var laborRate = resolveLaborRate({ explicit:quote.laborRate });  // WS-4a: → company default (100), not stray 125
  var qItems = quote.items || [];
  var _n = function(v){ return parseFloat(v||0) || 0; };
  var _fx = function(li){ return (typeof qLineIsFixed === 'function') && qLineIsFixed(li); };   // r644: fixed-price lines bill at their own price
  var totalMatCost = qItems.reduce(function(s,li){ return s + (_fx(li) ? 0 : _n(li.mc)*(_n(li.qty)||1)); },0);
  var fixedSellTot = qItems.reduce(function(s,li){ return s + (_fx(li) ? _n(li.fixedSell)*(_n(li.qty)||1) : 0); },0);
  var _eqSell = Math.round(_n(quote.equipmentCost)*100)/100, _pdSell = Math.round(_n(quote.perDiemCost)*100)/100;   // r648: pass-through, in the quote total
  var matSell = (_n(quote.materialSell) || Math.max(0, _n(quote.sellBeforeTax) - _n(quote.laborSell) - _eqSell - _pdSell)) - fixedSellTot;
  var matMult = (totalMatCost > 0 && matSell > 0) ? matSell/totalMatCost : 1;
  qItems.forEach(function(li){
    var qty = _n(li.qty) || 1, mc = _n(li.mc), hrs = _n(li.lh)*qty, flat = _n(li.flatLabor)*qty;
    if (li.isComment) { freshItems.push({ desc:li.desc||'', cat:'', qty:1, unitPrice:0, mc:0, isComment:true }); return; }
    if (mc > 0 || _fx(li) || (!hrs && !flat)) {
      var sell = _fx(li) ? Math.round(_n(li.fixedSell)*100)/100 : Math.round(mc*matMult*100)/100;
      // r492: invoice lines use the invoice categories; a quote's own category (Camera, Cable…) bills as Material
      var _ic = ['Labor','Material','Equipment','Expense','Other'].indexOf(li.cat) >= 0 && li.cat !== 'Labor' ? li.cat : 'Material';
      freshItems.push({ desc:li.desc||'', cat:_ic, qty:qty, unitPrice:sell, mc:sell });
    }
    if (hrs > 0) {
      var _er = (typeof qLineEffRate==='function') ? qLineEffRate(li, laborRate) : laborRate;   // r168: per-line OT/custom rate
      freshItems.push({ desc:(mc > 0 ? (li.desc ? li.desc+' — ' : '')+'Labor' : (li.desc||'Labor')), cat:'Labor', qty:hrs, unitPrice:_er, mc:_er });
    }
    if (flat > 0) freshItems.push({ desc:(li.desc?li.desc+' — ':'')+'Labor (flat)', cat:'Labor', qty:1, unitPrice:flat, mc:flat });   // r168
  });
  // r648: the quote's equipment rental (delivery included) and per diem are in its total — bill them too, worded as the proposal words them.
  // Before r648 they were dropped (prod Q-2100: invoice $87,223.51 vs quote $88,898.51 — exactly its $1,675 equipment).
  if (freshItems.length && _eqSell > 0) freshItems.push({ desc:'Equipment Rental & Delivery', cat:'Equipment', qty:1, unitPrice:_eqSell, mc:_eqSell });
  if (freshItems.length && _pdSell > 0) freshItems.push({ desc:'Per Diem / Travel', cat:'Expense', qty:1, unitPrice:_pdSell, mc:_pdSell });
  if (freshItems.length) return freshItems.map(function(li,i){ return Object.assign({},li,{_eid:i}); });
  return [{ _eid:0, desc:invJob.name||'Services Rendered', cat:'Labor', qty:1, unitPrice:parseFloat(inv.total||0), mc:parseFloat(inv.total||0) }];
}

function reprintInvoice(invId) {
  var inv = (DB.invoices||[]).find(function(i){ return i.id===invId; });
  if (!inv) {
    if (typeof fetchInvoiceById==='function') { fetchInvoiceById(invId).then(function(f){ if(f){ reprintInvoice(invId); } else { showToast && showToast('Invoice not found','error'); } }); }
    return;
  }
  if (typeof btRecord === 'function') btRecord('invoice', invId, [inv.num||'Invoice', inv.billName || (inv.job && inv.job.customer)].filter(Boolean).join(' · '), '');   // r708 Backtrack
  // r343: the invoice prints its work order number. An older closed WO may be outside the loaded window — fetch it
  // once (per invoice, per page) so the number appears, then carry on. Never blocks: a failed fetch just prints none.
  if (inv.woId && !inv.woNum && !(DB.workOrders||[]).some(function(w){ return w.id===inv.woId; })
      && typeof fetchWorkOrderById==='function' && !(window._invWoFetchTried||{})[invId]) {
    (window._invWoFetchTried = window._invWoFetchTried || {})[invId] = true;
    fetchWorkOrderById(inv.woId).then(function(){ reprintInvoice(invId); }, function(){ reprintInvoice(invId); });
    return;
  }
  // Guard against old invoice records that may not have .job object
  var invJob = inv.job || {};
  // Migrate old items: if they have mc but no unitPrice, use mc as unitPrice
  // For old invoices from pre-rebuild: try to find the sell price from the quote
  var quote = inv.quoteId ? (DB.quotes||[]).find(function(q){return q.id===inv.quoteId;}) : null;
  _invItems = (inv.items||[]).map(function(li,i){
    var up = parseFloat(li.unitPrice||li.mc||0);
    return Object.assign({},li,{_eid:i, unitPrice:up, mc:up});
  });
  var itemsTotal = _invItems.reduce(function(s,li){ return s+(parseFloat(li.unitPrice||0))*(parseFloat(li.qty||1)); },0);
  // If all items are $0 but we have a linked quote, regenerate items from quote — EXCEPT an invoice made from a work
  // order (r411, Joe 2026-12-06: the invoicer chooses): it bills the WO; the editor offers 'Copy lines from quote' instead.
  if (itemsTotal === 0 && inv.quoteId && quote && !inv.woId) {
    _invItems = _invItemsFromQuote(quote, invJob, inv);
  } else if (itemsTotal === 0 && parseFloat(inv.total||0) > 0) {
    _invItems = [{ _eid:0, desc:invJob.name||'Services Rendered', cat:'Labor', qty:1, unitPrice:parseFloat(inv.total||0), mc:parseFloat(inv.total||0) }];
  }
  function sv(id,val){ var el=document.getElementById(id); if(el) el.value=(val!==undefined&&val!==null)?String(val):''; }
  sv('inv-num',        inv.num||'');
  sv('inv-date',       inv.date||'');
  // r344: an older draft with terms but no due date (Dawn, INV-13017) gets one; the editor shows the terms it was saved with
  sv('inv-terms',      inv.terms||'Net 30');   // unchanged fallback (matches the printed invoice)
  sv('inv-due',        inv.due || ((typeof invDueFromTerms==='function') ? invDueFromTerms(inv.date||getTodayISO(), inv.terms||'Net 30') : ''));
  var _invWO = inv.woId ? (DB.workOrders||[]).find(function(w){ return w.id===inv.woId; }) : null;   // r649: older WO invoices fill blanks from their work order
  sv('inv-po',         inv.po || (_invWO && _invWO.refNum) || '');
  sv('inv-req-by',     inv.requestedBy || (_invWO && _invWO.requestedBy) || '');
  sv('inv-completed',  inv.completedDate || ((_invWO && typeof _woCompletedDate==='function') ? _woCompletedDate(_invWO) : '') || '');
  sv('inv-tax',        inv.taxRate||0);
  sv('inv-notes',      inv.notes||'');
  sv('inv-job-id',     inv.jobId||'');
  sv('inv-wo-id',      inv.woId||'');
  sv('inv-quote-id',   inv.quoteId||'');
  sv('inv-existing-id',inv.id);
  // r214: brand override picker — pre-set to the saved invoice's brand (or quote→WO→TCSS), gated by permission.
  // r522: a saved invoice's company is fixed — read-only label for everyone.
  if(typeof _brandLockFor==='function') _brandLockFor('inv', _resolveInvoiceBrand({ invId:inv.id, quoteId:inv.quoteId, woId:inv.woId }), 'Fixed when this invoice was made.');
  if(typeof _invCounterBrandOpen==='function') _invCounterBrandOpen(inv);   // r657: a counter sale may change company until emailed
  // r223/r224: fire the customer's Invoice Alert when opening an existing invoice. Resolve the customer by
  // bill name, then FALL BACK to the linked job's customer / customerName — imported invoices often have an
  // empty billName with the customer on inv.job.customer, which a bill-name-only lookup missed (caught live).
  if (typeof _fireCustomerModuleAlert==='function') {
    var _invCustName = inv.billName || (inv.job && inv.job.customer) || inv.customerName || '';
    var _invCust = _invCustName ? (DB.customers||[]).find(function(c){ return (c.name||'').toLowerCase()===String(_invCustName).toLowerCase(); }) : null;
    _fireCustomerModuleAlert(_invCust, 'invoice', '🧾 Invoice Alert', '🧾');
  }
  // Show source chain
  var chainEl2 = document.getElementById('inv-source-chain');
  if (chainEl2) {
    var chain2 = [];
    if (inv.quoteId) { var q2=(DB.quotes||[]).find(function(q){return q.id===inv.quoteId;}); if(q2) chain2.push('Quote '+escHtml(q2.num||'')); }
    if (inv.jobId)   { var j2=(typeof _findJobOrWO==="function"?_findJobOrWO(inv.jobId):(DB.jobs||[]).find(function(j){return j.id===inv.jobId;})); if(j2) chain2.push('Job '+escHtml(j2.num||'')); }
    if (inv.woId)    { var w2=(DB.workOrders||[]).find(function(w){return w.id===inv.woId;}); if(w2) chain2.push('WO '+escHtml(w2.woNumber||'')); }
    chainEl2.innerHTML = chain2.length ? '📎 Source: '+chain2.join(' → ') : '';
  }
  // Resolve customer name — cascade through multiple sources
  var invCust = null;
  if (inv.jobId) {
    var invJob2 = (typeof _findJobOrWO==="function"?_findJobOrWO(inv.jobId):(DB.jobs||[]).find(function(j){return j.id===inv.jobId;}));
    if (invJob2 && invJob2.customerId) invCust = (DB.customers||[]).find(function(c){ return c.id===invJob2.customerId; });
    if (!invCust && invJob2 && invJob2.customer) invCust = { name:invJob2.customer, address:invJob2.address||'' };
  }
  // r314: Jobs are retired — WO invoices resolve their customer via the invoice's customerId or its work order.
  if (!invCust || !invCust.id) {
    var _cid = inv.customerId || (function(){ var w=inv.woId&&(DB.workOrders||[]).find(function(x){return x.id===inv.woId;}); return w&&w.customerId; })();
    var _c2 = _cid && (DB.customers||[]).find(function(c){ return c.id===_cid; });
    if (_c2) invCust = _c2;
  }
  var _ib = (typeof _custBillTo==='function' && invCust && invCust.id) ? _custBillTo(invCust) : null;
  // r436: an invoice with no Bill To of its own, made from a work order with its own Bill To, fills from the WO.
  (function(){ var w = inv.woId && (DB.workOrders||[]).find(function(x){ return x.id===inv.woId; });
    if (w && typeof _woHasBillTo==='function' && _woHasBillTo(w)) _ib = _woBillTo(w); })();
  // r430: the account's Bill To (when set) fills an invoice that has no Bill To of its own — ahead of a job's site address.
  var _ibAcct = !!(_ib && _ib.fromBillTo);
  sv('inv-bill-name',  inv.billName||(_ibAcct?_ib.name:'')||invJob.customer||(invCust&&invCust.name)||'');
  sv('inv-bill-email', inv.billEmail||(_ib&&_ib.fromWO&&_ib.email)||(invCust&&(invCust.invoicingEmail||invCust.email))||'');
  sv('inv-bill-addr',  inv.billAddr||(_ibAcct?_ib.addr:'')||invJob.address||(_ib?_ib.addr:(invCust&&(invCust.street||invCust.address)))||'');
  sv('inv-bill-city',  inv.billCity||(_ib?_ib.city:(invCust&&invCust.city))||'');
  sv('inv-bill-state', inv.billState||(_ib?_ib.state:(invCust&&invCust.state))||'');
  sv('inv-bill-zip',   inv.billZip||(_ib?_ib.zip:(invCust&&invCust.zip))||'');
  sv('inv-job-name',   invJob.name||'');
  sv('inv-job-addr',   invJob.address || ((_invWO && typeof _woSiteLine==='function') ? _woSiteLine(_invWO) : '') || '');   // r649
  sv('inv-job-num',    invJob.num||'');
  renderInvItemsEditor();
  refreshInvTotals();
  openModal('modal-invoice');
  _invApplyEditorPerms();   // r418: view-only without "Edit Invoices"
  if (typeof _invPaintLetterhead==='function') _invPaintLetterhead();   // r658: the page's letterhead follows the brand just set
  // Prev/next arrows — step through invoices by number
  if (typeof showDocNav === 'function') showDocNav('invoice', invId, reprintInvoice, null, 'modal-invoice');
}

function printInvoiceDirect(invId) {
  var inv = (DB.invoices||[]).find(function(i){ return i.id===invId; });
  if (!inv) {
    if (typeof fetchInvoiceById==='function') { fetchInvoiceById(invId).then(function(f){ if(f){ printInvoiceDirect(invId); } else { showToast && showToast('Invoice not found','error'); } }); }
    return;
  }
  // Check if items are empty/zero — if so, try to reload from quote first
  var itemsTotal = (inv.items||[]).reduce(function(s,li){ return s+(parseFloat(li.unitPrice||li.mc||0))*(parseFloat(li.qty||1)); },0);
  if (itemsTotal === 0 && parseFloat(inv.total||0) > 0) {
    var invJob = inv.job || {};
    inv.items = [{ desc:invJob.name||'Services Rendered', cat:'Labor', qty:1, unitPrice:parseFloat(inv.total||0), mc:parseFloat(inv.total||0) }];
  }
  if (typeof invOpenPdf === 'function') invOpenPdf(inv);   // r541: the one invoice file (print from the PDF viewer)
}

function previewInvoice() {
  var jobId = (document.getElementById('inv-job-id')||{}).value||'';
  var job = (typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;}))||{};
  var invData = buildInvoiceData(job);
  if (!invData.woNum) { var _exP = (DB.invoices||[]).find(function(i){ return i.id === invData.id; }); if (_exP && _exP.woNum) invData.woNum = _exP.woNum; }
  if (typeof invOpenPdf === 'function') invOpenPdf(invData);   // r541: Preview = the same PDF that is printed and emailed
}

// r406 (Joe 3:24 PM "what is best practice of the 5 best apps … follow it"): saving is its own action, separate from
// print and send (QuickBooks, FreshBooks, Jobber, Xero, Housecall Pro). ONE save step shared by 💾 Save and 🖨 Print.
// Plan: claude/MAP-invoice-editor-plain-save-r406-2026-12-06.md
// r407 (found in the r406 live check): the editor rebuilds the invoice from its form fields only (buildInvoiceData), so a
// save/print DROPPED every field the form doesn't hold (customerId, woNum, labor/parts breakdown, paidAmount, paidDate,
// sentAt, emailedAt, rcId, historical …) and always set status 'sent' — a plain Save turned a draft into 'sent', and
// printing a paid or void invoice flipped it back to 'sent'. Now: the saved copy keeps every field it had, the form's
// fields win; Save never changes the status (a new invoice starts as 'draft'); Print moves only a draft (or new) to 'sent'.
// r539 (Story 6): a work order is marked "Invoice Sent" when its invoice actually goes out (printed or emailed),
// never when a draft is made or saved — a draft made early hid a not-yet-worked job from its techs (closed status).
// Only moves an OPEN work order (a job already billed/closed keeps its status).
function _invMarkWOSent(inv, job, how) {
  try {
    if (!inv || typeof setWOStatus !== 'function') return;
    var woId = inv.woId || (job && job._isWO && job.id) || inv.jobId;
    var wo = woId && (DB.workOrders||[]).find(function(w){ return w.id === woId; });
    if (!wo) return;
    var def = (typeof _getWOStatusDef === 'function') ? _getWOStatusDef(wo.status||'') : null;
    if (def && def.open === false) return;
    // r649 (Dawn 12/23): printed → "Invoice Sent (MAILED)", emailed → "Invoice Sent (By E-MAIL)". The mailed status is
    // used only when the company's status list has it (looked up by alias, never minted); otherwise the emailed one.
    var _sent = 'Invoiced';
    if (how === 'print' && typeof _normalizeWOStatusId === 'function' && typeof _getWOStatuses === 'function') {
      var _m = _normalizeWOStatusId('invoiced (mailed)');
      if (_getWOStatuses().some(function(s){ return s && s.id === _m; })) _sent = _m;
    }
    setWOStatus(wo, _sent);
    wo.invoiceId = wo.invoiceId || inv.id; wo.invoiceNum = wo.invoiceNum || inv.num;
    if (job && job._isWO) job.status = wo.status;
  } catch(e){}
}
function _invStatusAfter(prevStatus, mode) {
  var p = prevStatus || 'draft';
  return (p === 'draft' && mode === 'print') ? 'sent' : p;
}
async function _invSaveFromEditor(mode) {
  var jobId = (document.getElementById('inv-job-id')||{}).value||'';
  var job   = (typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;}))||{};
  var invData = buildInvoiceData(job);

  if (!DB.invoices) DB.invoices = [];
  var existingId = (document.getElementById('inv-existing-id')||{}).value||'';
  if (existingId) {
    var idx = DB.invoices.findIndex(function(i){ return i.id===existingId; });
    if (idx>=0) {
      // r373: the rebuilt invoice keeps its company; a cloud-confirmed one is never re-stamped (the rebuild drops _synced)
      var _invPrior = DB.invoices[idx];
      if (_invPrior && _invPrior.ownerCo && !invData.ownerCo) invData.ownerCo = _invPrior.ownerCo;
      if (_invPrior && _invPrior._synced === true) invData._coExisting = true;
      var _keepCreated = _invPrior && _invPrior.createdAt;
      invData = Object.assign({}, _invPrior, invData);   // r407: keep every field the form doesn't hold
      // r657: the company changes only on a counter sale that may still change (checked again here, on the saved copy);
      // anything else keeps the company it was made under. A real change is audited.
      var _priorBrand = (_invPrior && _invPrior.brand === 'DCC') ? 'DCC' : 'TCSS';
      if (_invPrior && invData.brand && invData.brand !== _priorBrand) {
        if (invCounterBrandEditable(_invPrior)) {
          try { auditLog('invoice_company_changed','invoice',existingId,{ old:_priorBrand, new:invData.brand, note:(_invPrior.num||existingId)+' counter sale: issued under '+_priorBrand+' → '+invData.brand }); } catch(e){}
        } else { invData.brand = _invPrior.brand || _priorBrand; }
      }
      if (_keepCreated) invData.createdAt = _keepCreated;
      invData.status = _invStatusAfter(_invPrior && _invPrior.status, mode);   // r407
      invData.id=existingId; DB.invoices[idx]=invData;
    }
    else { invData.status = _invStatusAfter('draft', mode); DB.invoices.push(invData); }   // r407
  } else {
    // NEW invoice — allocate the authoritative number now (atomic, server-side),
    // unless the user typed a custom one (blank field surfaces as 'INV-0001').
    var typed = (invData.num||'').trim();
    if (!typed || typed === 'INV-0001') {
      var invFloor = _maxNum(DB.invoices, function(i){ return i.num; }, /INV-(?:MSC-)?(\d+)/);
      var invN = await allocNumber('invoice', invFloor);
      invData.num = 'INV-' + invN;
      var _nEl = document.getElementById('inv-num'); if (_nEl) _nEl.value = invData.num;
    }
    invData.status = _invStatusAfter('draft', mode);   // r407: Save → draft, Print → sent (as before)
    DB.invoices.push(invData);
    if (job.id) {
      // r539 (Story 6): a SAVED draft no longer marks the job "Invoice Sent" — only Print/Email does (_invMarkWOSent).
      if (!job._isWO) job.status='Invoiced';
      job.invoiced=true; job.invoiceNum=invData.num;
    }
  }
  if (mode === 'print' && typeof _invMarkWOSent === 'function') _invMarkWOSent(invData, job, 'print');   // r649: printed = mailed   // r539: the bill went out → the job reads "Invoice Sent"

  // r411 (rule 89): the bill belongs to whoever sends it = the company of its letterhead (new AND edited invoices —
  // switching the letterhead moves the invoice to that company). Unknown letterhead → keep what it had.
  var _invCo = (typeof coForLetterhead === 'function') ? coForLetterhead(invData.brand) : null;
  if (_invCo) invData.ownerCo = _invCo;
  saveDB();
  var _exEl = document.getElementById('inv-existing-id'); if (_exEl) _exEl.value = invData.id;   // r406: next Save/Print/Email updates THIS invoice
  return invData;
}

// 💾 Save — keeps the editor open (Ctrl+S presses this; r404 rule 83)
async function saveInvoiceOnly() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof _invCan==='function' && !_invCan('invoice.edit')) { showToast('You can view invoices but not change them (no "Edit Invoices" permission)','error',4000); return; }
  var invData = await _invSaveFromEditor('save');
  renderInvoicesPage();
  if (typeof renderJobs === 'function') renderJobs();
  showToast('Invoice '+invData.num+' saved ✓','success');
}

// 🖨 Print / Generate & Print — unchanged behaviour: save, close, print
async function saveAndPrintInvoice() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof _invCan==='function' && !_invCan('invoice.edit')) { showToast('You can view invoices but not change them (no "Edit Invoices" permission)','error',4000); return; }
  if (typeof _invZeroOk==='function' && !(await _invZeroOk('Print & mark sent'))) return;   // r652: a $0 line is asked about before it goes out
  var invData = await _invSaveFromEditor('print');
  closeModal('modal-invoice');
  renderInvoicesPage();
  if (typeof renderJobs === 'function') renderJobs();

  if (typeof invOpenPdf === 'function') invOpenPdf(invData);   // r541: the same PDF as Preview and the email — print or save it from the viewer
  showToast('Invoice '+invData.num+' saved ✓ — print it from the PDF that opened','success');
}

function markInvoicePaid(invId) {
  if (typeof _invCan==='function' && !_invCan('invoice.edit')) { showToast('You do not have permission to change invoices','error',4000); return; }
  // r648: "✓ Paid" records a real payment — the same window and save as Record Payment, prefilled with the balance,
  // so a payment row exists and a paid-in-full invoice moves its work order to BILLED. Before r648 it only flipped
  // the status (prod INV-13019: paid, no payment, WO-904528 still "Invoice Sent").
  var inv = (DB.invoices||[]).find(function(i){ return i.id===invId; });
  if (!inv) return;
  if ((parseFloat(inv.total)||0) <= 0) { showToast('Nothing is owed on '+(inv.num||'this invoice')+' ($0.00) — there is no payment to record.','info',6000); return; }
  if (typeof openRecordPayment==='function') openRecordPayment(invId);
}

async function voidInvoice(invId) {
  if (typeof _invCan==='function' && !_invCan('invoice.void')) { showToast('You do not have permission to void invoices','error',4000); return; }
  var inv = (DB.invoices||[]).find(function(i){ return i.id===invId; });
  if (!inv) { if (typeof fetchInvoiceById==='function') { fetchInvoiceById(invId).then(function(f){ if(f) voidInvoice(invId); }); } return; }
  if (!(await showConfirm('Void invoice '+(inv.num||'')+'? It stays on record (marked Void) instead of being deleted.', { title:'Void invoice', okLabel:'Void', danger:true }))) return;   // r368: in-app dialog
  // r648: a download can replace DB.invoices while the confirm is open — void the copy the page holds NOW (r537 pattern).
  // Before r648 the old copy was voided and pushed, then the current (still draft) copy was pushed over it, while the
  // work order had already been reopened (staging INV-13063 / INV-13058).
  inv = (DB.invoices||[]).find(function(i){ return i.id===invId; }) || inv;
  if (inv.status === 'void') { renderInvoicesPage(); return; }
  var _prev = { status:inv.status, voidedDate:inv.voidedDate, voidedBy:inv.voidedBy };
  inv.status = 'void';
  inv.voidedDate = getTodayISO();
  inv.voidedBy = (typeof _currentUser!=='undefined' && _currentUser) ? (_currentUser.email||_currentUser.id) : null;
  if (typeof _sb!=='undefined' && _sb && typeof _currentUser!=='undefined' && _currentUser && typeof _pushInvoiceToCloud==='function') {
    if (typeof _writesBlocked==='function' && _writesBlocked()) {
      inv.status=_prev.status; inv.voidedDate=_prev.voidedDate; inv.voidedBy=_prev.voidedBy;
      showToast('App is updating — please refresh the page, then void the invoice.','error',6000); return;
    }
    var _err = await _pushInvoiceToCloud(inv);
    if (_err) {
      inv.status=_prev.status; inv.voidedDate=_prev.voidedDate; inv.voidedBy=_prev.voidedBy;
      showToast('Could not void '+(inv.num||'the invoice')+': '+(_err.message||_err),'error',7000); renderInvoicesPage(); return;
    }
  }
  // r648: the work order is reopened only once the void is saved.
  if (inv.woId) { var _w=(DB.workOrders||[]).find(function(w){return w.id===inv.woId;}); if(_w && _w.invoiceId===inv.id){ setWOStatus(_w,'Open',{noSave:true,noPush:true}); _w.invoiceId=null; _w.invoiceNum=null; if(typeof _pushWOToCloud==='function') _pushWOToCloud(_w); } }
  saveDB();
  renderInvoicesPage();
  showToast('Invoice '+(inv.num||'')+' voided','info');
}

// r523: one fixed-width spot in the invoice list's Actions column; empty when its button doesn't apply.
function _invSlot(w, btn){
  btn = btn ? btn.replace('class="btn ', 'style="width:100%;padding-left:2px;padding-right:2px;justify-content:center;white-space:nowrap" class="btn ') : '';
  return '<div style="flex:0 0 '+w+'px;width:'+w+'px;display:flex">'+btn+'</div>';
}
async function unvoidInvoice(invId) {
  if (typeof _invCan==='function' && !_invCan('invoice.void')) { showToast('You do not have permission to restore voided invoices','error',4000); return; }
  var inv = (DB.invoices||[]).find(function(i){ return i.id===invId; });
  if (!inv) return;
  // r651: Unvoid puts the work order link back (Void took it off) — but one work order never has two live invoices
  // (r343): if the work order already has another one, nothing is restored and the person is told which.
  var wo = null;
  if (inv.woId) {
    wo = (typeof fetchWorkOrderById==='function') ? await fetchWorkOrderById(inv.woId) : (DB.workOrders||[]).find(function(w){ return w.id===inv.woId; });
    if (wo) {
      var _live = function(x){ return x && !x.deleted && !/^(void|cancel)/i.test(x.status||''); };
      var other = (DB.invoices||[]).find(function(i){ return i && i.id!==invId && i.woId===wo.id && _live(i); });
      if (!other && wo.invoiceId && wo.invoiceId !== invId) {
        var linked = (DB.invoices||[]).find(function(i){ return i.id===wo.invoiceId; });
        if (!linked && typeof fetchInvoiceById==='function') { try { linked = await fetchInvoiceById(wo.invoiceId); } catch(e){} }
        if (!linked || _live(linked)) other = linked || { num: wo.invoiceNum || 'another invoice' };
      }
      if (other) {
        showToast('Not restored: work order '+(wo.woNumber||'')+' already has invoice '+(other.num||'')+'. Void that one first if '+(inv.num||'this invoice')+' is the one to keep.','error',9000);
        return;
      }
    }
  }
  inv = (DB.invoices||[]).find(function(i){ return i.id===invId; }) || inv;   // r651: the copy the page holds after the waits (r537 pattern)
  if (inv.status !== 'void') { renderInvoicesPage(); return; }
  var _prev = { status:inv.status, voidedDate:inv.voidedDate, voidedBy:inv.voidedBy };
  inv.status = 'draft'; inv.voidedDate = null; inv.voidedBy = null;
  if (typeof _sb!=='undefined' && _sb && typeof _currentUser!=='undefined' && _currentUser && typeof _pushInvoiceToCloud==='function') {
    if (typeof _writesBlocked==='function' && _writesBlocked()) {
      inv.status=_prev.status; inv.voidedDate=_prev.voidedDate; inv.voidedBy=_prev.voidedBy;
      showToast('App is updating — please refresh the page, then restore the invoice.','error',6000); return;
    }
    var _err = await _pushInvoiceToCloud(inv);
    if (_err) {
      inv.status=_prev.status; inv.voidedDate=_prev.voidedDate; inv.voidedBy=_prev.voidedBy;
      showToast('Could not restore '+(inv.num||'the invoice')+': '+(_err.message||_err),'error',7000); renderInvoicesPage(); return;
    }
  }
  // r651: linked again only once the restore is saved. A draft hasn't gone out, so the work order's status is left as it is.
  var _linked = false;
  if (wo && !wo.invoiceId) {
    wo.invoiceId = inv.id; wo.invoiceNum = inv.num || null; _linked = true;
    if (typeof _pushWOToCloud==='function') { try { _pushWOToCloud(wo); } catch(e){} }
  }
  saveDB();
  renderInvoicesPage();
  showToast('Invoice '+(inv.num||'')+' restored as a draft'+(_linked ? ' and linked to work order '+(wo.woNumber||'') : ''),'success',5000);
}

// UI now voids instead of hard-deleting; alias keeps any internal callers safe.
function deleteInvoice(invId) { return voidInvoice(invId); }

// ============================================================
// END INVOICES PAGE
// ============================================================

function exportCSV() {
  if (typeof hasPermission==='function' && !hasPermission('quote.export')) { showToast('You do not have permission to export quotes','error'); return; }
  const rows = [['Quote#','Customer','Job Name','Environment','Total','Target Margin','Achieved Margin','Health','Status','Date']];
  DB.quotes.forEach(function(q){
    const envLabel = q.envLabel || (ENV_PRESETS[q.env] ? ENV_PRESETS[q.env].label : q.env||'');
    rows.push([q.num||'',q.cn||'',q.jn||'',envLabel,q.total||0,pct(q.targetMargin||35),pct(q.achievedMargin||0),q.pricingHealth||'',q.status||'',q.dt||'']);
  });
  const csv = rows.map(function(r){return r.map(function(c){return '"'+(c+'').replace(/"/g,'""')+'"';}).join(',');}).join('\n');
  const blob = new Blob([csv],{type:'text/csv'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tcss-quotes.csv'; a.click();
}

var _invoiceJobId = null;



// ---- INVOICE LINE ITEM EDITOR ----
var _invItems = [];

function initInvItemsEditor(items) {
  _invItems = items ? items.map(function(li,i){ return Object.assign({},li,{_eid:i}); }) : [];
  renderInvItemsEditor();
  refreshInvTotals();
}

function _populateCatalogDatalist() {
  var dl = document.getElementById('inv-catalog-dl');
  if (!dl) return;
  dl.innerHTML = (DB.catalog||[]).map(function(c){
    return '<option value="'+escHtml(c.name||c.desc||'')+'">';
  }).join('');
}

function invPickFromCatalog(idx, val) {
  var item = (DB.catalog||[]).find(function(c){ return (c.name||c.desc||'').toLowerCase()===val.toLowerCase(); });
  if (!item) { updateInvItem(idx,'desc',val); return; }
  // r653: price = what the item SELLS for (catalogSellUnit: MSRP or cost + parts markup) — was the catalog COST (mc),
  // so a part picked here went on the invoice at cost.
  var _exId = (document.getElementById('inv-existing-id')||{}).value || '';
  var _exInv = _exId ? (DB.invoices||[]).find(function(i){ return i.id===_exId; }) : null;
  var _sell = (typeof catalogSellUnit==='function') ? catalogSellUnit(item, _exInv && _exInv.customerId) : parseFloat(item.mc||0);
  _invItems[idx].desc      = item.name||item.desc||val;
  _invItems[idx].unitPrice = _sell;
  _invItems[idx].mc        = _sell;
  _invItems[idx].cost      = parseFloat(item.cost != null ? item.cost : item.mc) || 0;
  _invItems[idx].cat       = item.cat||'Material';
  renderInvItemsEditor();
  refreshInvTotals();
}

// r411 (Joe 2026-12-06): the invoicer decides whether a work-order invoice bills the work order or the quote's lines.
// The button shows whenever the invoice open in the editor is linked to a quote we have; clicking copies the quote's
// lines (asks first if the invoice already has priced lines). Nothing is saved until Save.
function _invLinkedQuote() {
  var qid = (document.getElementById('inv-quote-id')||{}).value || '';
  return qid ? (DB.quotes||[]).find(function(q){ return q.id === qid; }) || null : null;
}
function _invSyncCopyQuoteBtn() {
  var b = document.getElementById('inv-copy-quote-btn'); if (!b) return;
  var q = _invLinkedQuote();
  b.style.display = q ? '' : 'none';
  if (q) b.textContent = '📋 Copy lines from quote ' + (q.num || '');
}
async function invCopyQuoteLines() {
  var q = _invLinkedQuote();
  if (!q) { showToast('This invoice is not linked to a quote', 'error'); return; }
  var priced = _invItems.some(function(li){ return (parseFloat(li.unitPrice||0) * parseFloat(li.qty||1)) !== 0; });
  if (priced && !(await showConfirm('Replace the ' + _invItems.length + ' line(s) on this invoice with the lines from quote ' + (q.num||'') + '?', { title:'Copy lines from quote', okLabel:'Replace lines', cancelLabel:'Keep these lines' }))) return;
  var invJob = { name: (document.getElementById('inv-job-name')||{}).value || q.jn || '' };
  _invItems = _invItemsFromQuote(q, invJob, { total: 0 });
  renderInvItemsEditor();
  refreshInvTotals();
  showToast('Copied ' + _invItems.length + ' line(s) from ' + (q.num||'the quote') + ' — press Save to keep them', 'info', 4000);
}

// r652 (audit item 12): a line that bills $0 is flagged while editing, and Print & mark sent / Email ask before it goes
// to the customer. Comment lines are never counted. Same amount rule as the editor's own line total (price × qty, qty blank = 1).
function _invLineAmount(li){ return (parseFloat(li.unitPrice||li.mc||0)||0) * (parseFloat(li.qty||1)||0); }
function _invZeroLines(items){
  return (items||[]).map(function(li, i){ return { li:li, i:i }; })
    .filter(function(x){ return x.li && !x.li.isComment && !(_invLineAmount(x.li) > 0.004); });
}
function _invZeroWarnPaint(){
  var z = _invZeroLines(_invItems);
  var el = document.getElementById('inv-zero-warn');
  if (el) {
    if (!z.length) { el.style.display = 'none'; el.innerHTML = ''; }
    else {
      var names = z.slice(0,3).map(function(x){ var d = String(x.li.desc||'').replace(/<[^>]*>/g,'').trim(); return d ? '“'+escHtml(d.length>40 ? d.slice(0,40)+'…' : d)+'”' : 'line '+(x.i+1)+' (no description)'; }).join(', ') + (z.length>3 ? ' and '+(z.length-3)+' more' : '');
      el.style.display = '';
      el.innerHTML = '⚠ '+z.length+' line'+(z.length>1?'s bill':' bills')+' $0.00: '+names+'. Add a price, or remove '+(z.length>1?'them':'it')+' if it shouldn\'t be on the invoice.';
    }
  }
  var zi = {}; z.forEach(function(x){ zi[x.i] = 1; });
  document.querySelectorAll('#inv-items-rows .inv-price-in').forEach(function(inp){
    var i = +inp.getAttribute('data-i'); inp.style.borderColor = zi[i] ? '#e53935' : '#e0e7ef'; inp.style.background = zi[i] ? '#fff5f5' : '';
  });
}
// r652: before an invoice goes out (Print & mark sent, Email). true = go ahead.
async function _invZeroOk(action, items){
  var z = _invZeroLines(items || _invItems);   // r653: the Quick sale passes its own lines
  if (!z.length || typeof showConfirm !== 'function') return true;
  var names = z.slice(0,5).map(function(x){ var d = String(x.li.desc||'').replace(/<[^>]*>/g,'').trim(); return '• '+(d || 'Line '+(x.i+1)+' (no description)'); }).join('\n');
  return await showConfirm(z.length+(z.length>1?' lines on this invoice bill':' line on this invoice bills')+' $0.00:\n\n'+names+(z.length>5?'\n…and '+(z.length-5)+' more':'')+'\n\nThe customer will see '+(z.length>1?'them':'it')+' at $0.00. '+action+' anyway?',
    { title:'$0 line on the invoice', okLabel: action+' anyway', cancelLabel:'Go back and fix' });
}

function renderInvItemsEditor() {
  _invSyncCopyQuoteBtn();
  _populateCatalogDatalist();
  var rows = document.getElementById('inv-items-rows');
  if (!rows) return;
  if (!_invItems.length) {
    rows.innerHTML = '<div style="padding:14px;text-align:center;color:#8a94a3;font-size:12.5px">No line items yet — click + Add Line Item</div>';
    _invZeroWarnPaint();
    return;
  }
  var _itemRows = _invItems.map(function(li,i) {
    var lineTotal = (parseFloat(li.unitPrice||li.mc||0)) * (parseFloat(li.qty||1));
    return '<div class="inv-li-grid inv-li-row'+(i%2?' inv-li-alt':'')+'">'+   // r658: paper-invoice row (Look B) — same fields and handlers
      // Description with catalog autocomplete
      '<input value="'+escHtml(li.desc||'')+'" list="inv-catalog-dl" '+
        'oninput="updateInvItem('+i+',\'desc\',this.value)" '+
        'onchange="invPickFromCatalog('+i+',this.value)" '+
        'placeholder="Description or search catalog..." aria-label="Description">'+
      // Category
      '<select onchange="updateInvItem('+i+',\'cat\',this.value)" aria-label="Category">'+
        (function(){ var _cats=['Labor','Material','Equipment','Expense','Other']; if (li.cat && _cats.indexOf(li.cat)<0) _cats=[li.cat].concat(_cats);   /* r492: an older line's own category shows as it is, not as Labor */
          return _cats.map(function(c){return '<option'+(li.cat===c?' selected':'')+'>'+c+'</option>';}).join(''); })()+
      '</select>'+
      // Qty
      '<input type="number" value="'+(li.qty||1)+'" min="0.01" step="0.01" '+
        'oninput="updateInvItem('+i+',\'qty\',this.value)" aria-label="Qty" '+
        'style="text-align:right">'+
      // Unit Price
      '<input type="number" class="inv-price-in" data-i="'+i+'" value="'+parseFloat(li.unitPrice||li.mc||0).toFixed(2)+'" min="0" step="0.01" '+
        'oninput="updateInvItem('+i+',\'unitPrice\',this.value)" aria-label="Rate" '+
        'style="text-align:right">'+
      // Line total (read only)
      '<div class="inv-line-total">'+fmt(lineTotal)+'</div>'+
      // Remove
      '<button type="button" class="inv-li-x" onclick="removeInvItem('+i+')" aria-label="Remove line" title="Remove line">×</button>'+
    '</div>';
  }).join('');
  rows.innerHTML = _invMaterialsControl() + _invPartsMarkupControl() + _itemRows   // r521: materials one line / itemized
    + '<div id="inv-zero-warn" style="display:none;margin:6px 12px 2px;padding:7px 10px;border:1px solid #ffcdd2;background:#fff5f5;color:#b71c1c;border-radius:6px;font-size:12px"></div>';   // r652
  _invZeroWarnPaint();
}

// r521 (Dawn 12/17 + Joe: "sometimes we just lump it together and we don't itemize"): materials as ONE line or itemized.
// One line = a single "Materials" line (qty 1, price = the lines' total) that keeps the original lines inside it, so
// switching back restores them exactly. Only category "Material" lines take part.
function _invCombineMaterials(items){
  items = (items || []).slice();
  var mats = items.filter(function(li){ return li && li.cat === 'Material' && !li._matsCombined && !li.isComment; });
  if (mats.length < 2) return items;
  var r2 = function(n){ return Math.round((Number(n) || 0) * 100) / 100; };
  var total = r2(mats.reduce(function(a, li){ return a + (parseFloat(li.unitPrice || li.mc || 0)) * (parseFloat(li.qty || 1)); }, 0));
  var cost  = r2(mats.reduce(function(a, li){ return a + (parseFloat(li.cost || 0)) * (parseFloat(li.qty || 1)); }, 0));
  var first = items.indexOf(mats[0]);
  var line = { desc: 'Materials', cat: 'Material', qty: 1, unit: 'ls', unitPrice: total, mc: total, cost: cost,
               _matsCombined: true, _matsDetail: mats.map(function(li){ var c = Object.assign({}, li); delete c._eid; return c; }) };
  var out = items.filter(function(li){ return mats.indexOf(li) < 0; });
  out.splice(Math.min(first, out.length), 0, line);
  return out;
}
function _invSplitMaterials(items){
  var out = [];
  (items || []).forEach(function(li){
    if (li && li._matsCombined && Array.isArray(li._matsDetail) && li._matsDetail.length) li._matsDetail.forEach(function(d){ out.push(Object.assign({}, d)); });
    else out.push(li);
  });
  return out;
}
function _invMaterialsControl(){
  var items = _invItems || [];
  var combined = items.some(function(li){ return li && li._matsCombined; });
  var nMats = items.filter(function(li){ return li && li.cat === 'Material' && !li._matsCombined && !li.isComment; }).length;
  if (!combined && nMats < 2) return '';
  var on  = 'background:#1565c0;color:#fff;border:1px solid #1565c0', off = 'background:#fff;color:#1565c0;border:1px solid #90caf9';
  return '<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:#e3f2fd;border-top:1px solid #f0f4f8;font-size:12px;flex-wrap:wrap">'+
    '<span style="font-weight:700;color:#0d47a1">Materials on the invoice</span>'+
    '<button type="button" id="inv-mats-itemized" onclick="invMaterialsMode(\'itemized\')" style="'+(combined?off:on)+';border-radius:4px;padding:4px 10px;font-size:12px;cursor:pointer">Itemized</button>'+
    '<button type="button" id="inv-mats-oneline" onclick="invMaterialsMode(\'one\')" style="'+(combined?on:off)+';border-radius:4px;padding:4px 10px;font-size:12px;cursor:pointer">One line</button>'+
    '<span style="color:#546e7a">'+(combined ? 'shown as one "Materials" line — the items are kept and come back if you choose Itemized' : nMats+' material lines listed one by one')+'</span>'+
  '</div>';
}
function invMaterialsMode(mode){
  _invItems = (mode === 'one') ? _invCombineMaterials(_invItems) : _invSplitMaterials(_invItems);
  _invItems.forEach(function(li, i){ li._eid = i; });
  renderInvItemsEditor();
  if (typeof refreshInvTotals === 'function') refreshInvTotals();
}

// Wave 1c: a gated "Parts markup %" control shown above the line items whenever the invoice has
// part lines (cat Material with a cost). Permitted users can re-price all part lines from cost;
// others see the current markup read-only. Anyone can still hand-edit a single line's unit price.
function _invPartsMarkupControl() {
  var partLines = (_invItems||[]).filter(function(li){ return li._part && parseFloat(li.cost) >= 0; });
  if (!partLines.length) return '';
  var canMk = (typeof hasPermission!=='function') || hasPermission('invoice.adjustmarkup');
  var cur = 0, pl0 = partLines[0];
  if (pl0 && parseFloat(pl0.cost) > 0) cur = Math.round(((parseFloat(pl0.unitPrice||pl0.mc||0)/parseFloat(pl0.cost)) - 1) * 1000) / 10;
  return '<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:#f1f8e9;border-top:1px solid #f0f4f8;font-size:12px;flex-wrap:wrap">'+
    '<span style="font-weight:700;color:#33691e">Parts markup</span>'+
    (canMk
      ? '<input type="number" id="inv-parts-markup" value="'+cur+'" step="1" style="width:78px;padding:4px 6px;border:1px solid #cfd8dc;border-radius:4px;text-align:right"> %'+
        ' <button class="btn btn-outline btn-sm" onclick="applyInvPartsMarkup()">Apply to parts</button>'+
        '<span style="color:#90a4ae">re-prices '+partLines.length+' part line'+(partLines.length!==1?'s':'')+' from cost</span>'
      : '<span style="color:#607d8b">'+cur+'% (no permission to change)</span>')+
  '</div>';
}

function applyInvPartsMarkup() {
  if (typeof hasPermission==='function' && !hasPermission('invoice.adjustmarkup')) { showToast('You don’t have permission to change parts markup','error'); return; }
  var pct = parseFloat((document.getElementById('inv-parts-markup')||{}).value); if (isNaN(pct)) pct = 0;
  (_invItems||[]).forEach(function(li){
    if (li._part && parseFloat(li.cost) >= 0) { var sell = Math.round((parseFloat(li.cost||0)*(1+pct/100))*100)/100; li.unitPrice = sell; li.mc = sell; }
  });
  renderInvItemsEditor();
  refreshInvTotals();
  showToast('Parts re-priced at '+pct+'% markup', 'success', 2000);
}

function updateInvItem(idx, field, val) {
  if (!_invItems[idx]) return;
  _invItems[idx][field] = field==='qty'||field==='unitPrice'||field==='mc' ? parseFloat(val)||0 : val;
  if (field==='unitPrice') _invItems[idx].mc = parseFloat(val)||0;
  // r522b: a category change can make the "Materials: Itemized | One line" switch (r521) appear or go away — redraw the
  // rows (a dropdown change, so no typing focus to lose). Measured on staging: the switch stayed hidden until a redraw.
  if (field==='cat' && typeof renderInvItemsEditor==='function') { renderInvItemsEditor(); refreshInvTotals(); return; }
  // Update just this row's line total display without re-rendering (preserves focus)
  var lineTotals = document.querySelectorAll('#inv-items-rows .inv-line-total');
  if (lineTotals[idx]) {
    var lt = (parseFloat(_invItems[idx].unitPrice||0)) * (parseFloat(_invItems[idx].qty||1));
    lineTotals[idx].textContent = fmt(lt);
  }
  refreshInvTotals();
  _invZeroWarnPaint();   // r652
}

function removeInvItem(idx) {
  _invItems.splice(idx,1);
  _invItems.forEach(function(li,i){ li._eid=i; });
  renderInvItemsEditor();
  refreshInvTotals();
}

function addInvLineItem() {
  _invItems.push({ _eid:_invItems.length, desc:'', cat:'Labor', qty:1, unitPrice:0, mc:0 });
  renderInvItemsEditor();
  refreshInvTotals();
}

function refreshInvTotals() {
  var taxRate = parseFloat((document.getElementById('inv-tax')||{}).value)||0;
  var invId   = (document.getElementById('inv-existing-id')||{}).value||'';
  var _r2=function(n){return Math.round((Number(n)||0)*100)/100;};
  var subtotal = _r2(_invItems.reduce(function(s,li){ return s + (parseFloat(li.unitPrice||li.mc||0))*(parseFloat(li.qty||1)); },0));
  var taxAmt   = _r2(subtotal*(taxRate/100));
  var payments = _r2(invId ? (DB.invoicePayments||[]).filter(function(p){return p.invoiceId===invId;}).reduce(function(s,p){return s+parseFloat(p.amount||0);},0) : 0);
  var total    = _r2(subtotal + taxAmt - payments);

  var stEl=document.getElementById('inv-subtotal-display'); if(stEl) stEl.textContent=fmt(subtotal);
  var txRow=document.getElementById('inv-tax-row');        if(txRow) txRow.style.display=taxRate>0?'flex':'none';
  var txEl=document.getElementById('inv-tax-display');     if(txEl)  txEl.textContent=fmt(taxAmt);
  var pmtRow=document.getElementById('inv-payments-row');  if(pmtRow) pmtRow.style.display='none';   // r658: each payment has its own line below (like the printout); the sum row stays for older code
  var itRow=document.getElementById('inv-invtotal-row');   if(itRow) itRow.style.display=payments>0?'flex':'none';   // r658: "Invoice total" before the payments, as invDocHTML prints it
  var itEl=document.getElementById('inv-invtotal-display'); if(itEl) itEl.textContent=fmt(_r2(subtotal + taxAmt));
  var pmtEl=document.getElementById('inv-payments-display'); if(pmtEl) pmtEl.textContent='-'+fmt(payments);
  // r657: one line per payment saying how it was paid (date · Cash / Check #…) under Payments Applied
  var pmtList=document.getElementById('inv-payments-list');
  if(pmtList){
    var _pl = invId ? (DB.invoicePayments||[]).filter(function(p){return p.invoiceId===invId;}) : [];
    pmtList.innerHTML = _pl.map(function(p){ var d=(typeof _invDateUS==='function')?_invDateUS(p.paymentDate||''):(p.paymentDate||''); var how=invPayHow(p);
      return '<div class="inv-pay-line"><span>'+escHtml(['Payment received'+(d?' '+d.slice(0,5):''), how].filter(Boolean).join(' · '))+'</span><span>−'+fmt(parseFloat(p.amount)||0)+'</span></div>'; }).join('');
    pmtList.style.display = _pl.length ? '' : 'none';
  }
  var totEl=document.getElementById('inv-total-display');  if(totEl)  totEl.textContent=fmt(total);
  _invPaintLetterhead();   // r658
}

// r658 (MAP-r658): the editor's page shows the issuing company's own letterhead and remit line — the same _invCoRemit()
// and _invRemitText() the printed invoice and the PDF use, so switching Issue under (TCSS/DCC) shows the right company.
function _invPaintLetterhead(){
  var lh = document.getElementById('inv-letterhead'), rl = document.getElementById('inv-remit-line');
  if (!lh && !rl) return;
  try {
    var cr = _invCoRemit({ brand: (typeof _currentInvBrand==='function' ? _currentInvBrand() : '') });
    var co = cr.co || {}, e = escHtml;
    var head = co.logoDataUrl ? '<img src="'+co.logoDataUrl+'" alt="'+e(co.cname||'')+'">' : '<div class="inv-lh-name">'+e(co.cname||'')+'</div>';
    var contact = [co.logoDataUrl ? e(co.cname||'') : '', e(co.caddr||''), [e(co.cphone||''), e(cr.remitEmail||'')].filter(Boolean).join(' &nbsp;·&nbsp; '), co.clic ? 'License: '+e(co.clic) : ''].filter(Boolean).join('<br>');
    if (lh) lh.innerHTML = head + '<div>'+contact+'</div>';
    if (rl) rl.textContent = _invRemitText({ num: ((document.getElementById('inv-num')||{}).value||'').trim() }, co);
  } catch(err) { if (lh) lh.innerHTML = ''; if (rl) rl.textContent = ''; }
}
window._invPaintLetterhead = _invPaintLetterhead;

// ---- OPEN INVOICE MODAL ----
// r223: fire a customer's module alert (office roles only) — shared by the invoice + PO triggers so they
// behave exactly like the quote/WO alerts. No-op if the customer has no alert text for that key.
function _fireCustomerModuleAlert(cust, key, title, icon){
  try{
    if (!cust) return;
    var isOffice = typeof _currentUser!=='undefined' && _currentUser && ['owner','manager','back_office','estimator'].includes(_currentUser.role);
    var msg = (cust.moduleAlerts && cust.moduleAlerts[key]) || '';
    if (isOffice && msg && typeof _showHotNotesQueue==='function') {
      _showHotNotesQueue([{ title: title+' — '+escHtml(cust.name||''), body: msg, icon: icon }]);
    }
  }catch(e){}
}
window._fireCustomerModuleAlert = _fireCustomerModuleAlert;

function openInvoiceModal(job) {
  // r365: older expenses are no longer kept in memory for every WO — load this WO's full set first, then build.
  if (job && job.woId && typeof ensureWOExpensesLoaded === 'function' && typeof _ondemandExpWOIds !== 'undefined' && !_ondemandExpWOIds[job.woId] && !job._expLoaded) {
    var _j2 = Object.assign({}, job, { _expLoaded: true });
    ensureWOExpensesLoaded(job.woId).then(function(){ openInvoiceModal(_j2); }, function(){ openInvoiceModal(_j2); });
    return;
  }
  // Invoice number is NOT allocated here anymore. Opening (and cancelling) the
  // modal used to burn a number off the counter; now the authoritative number is
  // allocated atomically on SAVE (saveAndPrintInvoice), so cancels cost nothing.
  var today = getTodayISO();

  // Find linked WO and Quote
  var wo    = job.woId ? (DB.workOrders||[]).find(function(w){ return w.id===job.woId; }) : null;
  var quoteId = job.quoteId || job.qid || (wo&&wo.quoteId) || null;
  var quote = quoteId ? (DB.quotes||[]).find(function(q){ return q.id===quoteId; }) : null;
  var cust  = job.customerId ? (DB.customers||[]).find(function(c){ return c.id===job.customerId; }) : null;
  if (!cust && job.customer) cust = (DB.customers||[]).find(function(c){ return (c.name||'').toLowerCase()===(job.customer||'').toLowerCase(); });
  // r223: fire the customer's Invoice Alert (office roles) when an invoice is opened for them — this was
  // configurable on the Alerts tab but NEVER fired (no code read moduleAlerts.invoice). Mirrors the quote/WO alerts.
  if (typeof _fireCustomerModuleAlert==='function') _fireCustomerModuleAlert(cust, 'invoice', '🧾 Invoice Alert', '🧾');

  // Payment terms — customer default → quote → Net 30
  var terms = (cust&&cust.defaultTerms) || (quote&&quote.pt) || 'Due on Receipt';
  // r344: shared rule, local dates (the old toISOString() turned a 7 PM+ invoice's due date into the next day)
  var dueDate = (typeof invDueFromTerms==='function') ? invDueFromTerms(today, terms) : '';

  function sv(id,val){ var el=document.getElementById(id); if(el) el.value=(val!==undefined&&val!==null)?String(val):''; }
  sv('inv-num',      '');   // blank → auto-assigned on save (user may type a custom # to override)
  sv('inv-date',     today);
  sv('inv-due',      dueDate);
  sv('inv-terms',    terms);
  sv('inv-po',       job.poNumber || (wo && wo.refNum) || '');   // r649: + the WO's PO / Reference #
  sv('inv-req-by',   (wo && wo.requestedBy) || '');
  sv('inv-completed',(wo && typeof _woCompletedDate==='function') ? _woCompletedDate(wo) : '');
  sv('inv-tax',      docTaxRate(cust, [ (wo&&wo.taxRate), (quote&&quote.taxRate) ])   /* r648: one tax rule */);  // WS-4a: exempt→0, else customer default, else upstream/company
  sv('inv-notes',    (DB.settings&&DB.settings.invNotes) || (DB.settings&&DB.settings.payTerms) || '');
  sv('inv-job-id',   job.id||'');
  sv('inv-wo-id',    (wo&&wo.id)||'');
  sv('inv-quote-id', quoteId||'');
  sv('inv-existing-id','');
  // r214: brand override picker — pre-set to the inherited brand (quote → WO → TCSS), gated by permission.
  // r522: an invoice from a work order (or a quote) takes that company and can't be switched. Only an invoice with
  // neither keeps the choice (people with quote.switch_brand), starting from the customer's company.
  (function(){
    var _b = _resolveInvoiceBrand({ quoteId:quoteId||'', woId:(wo&&wo.id)||'', customerId:(cust&&cust.id)||'' });
    var _qq = quoteId ? (DB.quotes||[]).find(function(x){ return x.id===quoteId; }) : null;
    if (wo && typeof _brandLockFor==='function') _brandLockFor('inv', _b, 'Follows work order '+(wo.woNumber||'')+'.');
    else if (quoteId && typeof _brandLockFor==='function') _brandLockFor('inv', _b, 'Follows quote '+((_qq&&_qq.num)||'')+'.');
    else if (typeof _brandPickerGateFor==='function') _brandPickerGateFor('inv', _b);
  })();

  // Bill to — customer billing address
  // r430: the account's Bill To when set, else the customer address (as before)
  // r436: an invoice for a work order with its own Bill To ("Bill this job to someone else") fills from the WO.
  var _nb = (wo && typeof _woHasBillTo==='function' && _woHasBillTo(wo)) ? _woBillTo(wo)
          : ((cust && typeof _custBillTo==='function') ? _custBillTo(cust) : null);
  var billName = (_nb && _nb.fromBillTo && _nb.name) || job.customer || (cust&&cust.name) || '';
  sv('inv-bill-name',  billName);
  sv('inv-bill-email', (_nb && _nb.fromWO && _nb.email) || (cust ? (cust.invoicingEmail||cust.email||'') : ''));
  sv('inv-bill-addr',  _nb ? _nb.addr : (job.address||''));
  sv('inv-bill-city',  _nb ? _nb.city : '');
  sv('inv-bill-state', _nb ? _nb.state : '');
  sv('inv-bill-zip',   _nb ? _nb.zip : '');

  // Job info
  sv('inv-job-name', job.name||'');
  sv('inv-job-addr', ((wo && typeof _woSiteLine==='function') ? _woSiteLine(wo) : '') || (wo&&wo.siteAddr) || job.address || '');   // r649: street, city, state, zip
  sv('inv-job-num',  job.num||'');

  // Source chain display
  var chain = [];
  if (quote) chain.push('Quote '+escHtml(quote.num||''));
  chain.push('Job '+escHtml(job.num||''));
  if (wo) chain.push('WO '+escHtml(wo.woNumber||''));
  var chainEl = document.getElementById('inv-source-chain');
  if (chainEl) chainEl.innerHTML = '📎 Source: ' + chain.join(' → ');

  // Build line items — WO labor/expenses first, then quote, then blank
  var items = [];
  var laborRate = resolveLaborRate({ fallbacks:[ (wo&&wo.laborRate), (quote&&quote.laborRate) ] });  // WS-4a: → company default (100), not stray 125
  var taxRate   = docTaxRate(cust, [ (wo&&wo.taxRate), (quote&&quote.taxRate) ])   /* r648: one tax rule */;  // WS-4a
  sv('inv-tax', taxRate);

  if (wo) {
    // Labor from WO time entries
    var woLabor    = (DB.woLabor||[]).filter(function(l){ return l.woId===wo.id; });
    var woExpenses = (DB.woExpenses||[]).filter(function(e){ return e.woId===wo.id; });
    var woParts    = (DB.woParts||[]).filter(function(p){ return p.woId===wo.id && p.status==='received'; });

    // Group labor by tech
    var laborByTech = {};
    woLabor.forEach(function(l){
      var key = l.techName||'Labor';
      laborByTech[key] = (laborByTech[key]||0) + parseFloat(l.hours||0);
    });
    // r314: with billable rounding ON, labor bills as ONE line of rounded total hours (the same rule as the
    // WO "Invoice" button — rounding is applied to the work order's total, not per tech). OFF = per-tech lines.
    var _lrc = (typeof _laborRoundingCfg==='function') ? _laborRoundingCfg() : { on:false };
    if (_lrc.on) {
      var _actual = Object.keys(laborByTech).reduce(function(s,k){ return s + laborByTech[k]; }, 0);
      var _billed = _billableLaborHours(_actual, _lrc);
      if (_billed > 0) items.push({ desc:'Labor ('+_billed.toFixed(2)+' hrs)', cat:'Labor', qty:_billed, unitPrice:laborRate, mc:laborRate });
    } else Object.keys(laborByTech).forEach(function(tech){
      var hrs = laborByTech[tech];
      if (hrs > 0) items.push({ desc:tech+' — Labor ('+hrs.toFixed(2)+' hrs)', cat:'Labor', qty:hrs, unitPrice:laborRate, mc:laborRate });
    });

    // Expenses
    woExpenses.forEach(function(e){
      items.push({ desc:e.category+(e.description?' — '+e.description:''), cat:'Expense', qty:1, unitPrice:parseFloat(e.amount||0), mc:parseFloat(e.amount||0) });
    });

    // Parts — (r194 Phase 1) bill at cost × parts-markup (customer override → company default → 0),
    // reusing the same resolver/helper as createWOInvoice so both invoice paths price identically.
    // A part with no stored unitCost (e.g. received before cost-carry) falls to $0 and can be edited.
    var _woMkPct = (typeof _partsMarkupFor==='function') ? _partsMarkupFor(cust&&cust.id) : 0;
    woParts.forEach(function(p){
      var _cost = parseFloat(p.unitCost||0);
      var _sell = (typeof _sellUnit==='function') ? _sellUnit(_cost, _woMkPct) : Math.round(_cost*(1+(_woMkPct/100))*100)/100;
      items.push({ desc:p.name||'Part', cat:'Material', qty:parseFloat(p.qty||1), unitPrice:_sell, mc:_cost });
    });
  }

  // If WO had nothing logged yet, fall back to quote sell prices — r491: the one shared builder (material + labor per line)
  if (!items.length && quote) {
    items = _invItemsFromQuote(quote, { name: job.name }, { total: quote.total }).map(function(li){ var c = Object.assign({}, li); delete c._eid; return c; });
  }

  // Last resort — single blank line
  if (!items.length) {
    items.push({ desc:job.name||'', cat:'Labor', qty:1, unitPrice:0, mc:0 });
  }

  initInvItemsEditor(items);
  openModal('modal-invoice');
  _invApplyEditorPerms();   // r418: view-only without "Edit Invoices"
  if (typeof _invPaintLetterhead==='function') _invPaintLetterhead();   // r658: the page's letterhead follows the brand just set
}

function buildInvoiceData(job) {
  var taxRate = parseFloat((document.getElementById('inv-tax')||{}).value||0);
  var _r2=function(n){return Math.round((Number(n)||0)*100)/100;};
  var subtotal = _r2(_invItems.reduce(function(s,li){ return s+(parseFloat(li.unitPrice||li.mc||0))*(parseFloat(li.qty||1)); },0));
  var taxAmt = _r2(subtotal*(taxRate/100));
  var total  = _r2(subtotal + taxAmt);
  function gv(id){ var el=document.getElementById(id); return el?el.value.trim():''; }
  return {
    id:        (document.getElementById('inv-existing-id')||{}).value || 'inv-'+Date.now(),
    jobId:     gv('inv-job-id'),
    woId:      gv('inv-wo-id'),
    quoteId:   gv('inv-quote-id'),
    num:       gv('inv-num') || 'INV-0001',
    date:      gv('inv-date'),
    due:       gv('inv-due'),
    terms:     gv('inv-terms'),
    po:        gv('inv-po'),
    requestedBy:   gv('inv-req-by'),     // r649
    completedDate: gv('inv-completed'),  // r649
    taxRate:   taxRate,
    taxAmt:    taxAmt,
    subtotal:  subtotal,
    total:     total,
    notes:     gv('inv-notes'),
    status:    'sent',
    billName:  gv('inv-bill-name'),
    billEmail: gv('inv-bill-email'),
    billAddr:  gv('inv-bill-addr'),
    billCity:  gv('inv-bill-city'),
    billState: gv('inv-bill-state'),
    billZip:   gv('inv-bill-zip'),
    job: {
      name:    gv('inv-job-name'),
      address: gv('inv-job-addr'),
      num:     gv('inv-job-num'),
      customer:gv('inv-bill-name')
    },
    items:     _invItems.map(function(li){ return Object.assign({},li); }),
    brand:     _currentInvBrand(),   // r187: DCC/TCSS, inherited from the source quote (or kept if saved)
    createdAt: getTodayISO()
  };
}

function _invClean(s){ return String(s==null?'':s).replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/\s+/g,' ').trim(); }

// r517 (Joe 12/17 picked design C "Traditional, compact" — https://claude.ai/artifact/DH3Ywh8uuF8oYhkqYoEawP):
// ONE invoice layout for Preview, Print, the email body and the emailed PDF (before: two different layouts, and the
// emailed one always said "Upon receipt" and never took payments off). Table-based + inline styles only, so the same
// HTML works in email clients, html2canvas (PDF) and the print window. Company details come only from the invoice's
// brand (_brandFor / Settings) — a blank field is simply left out (no hardwired company values).
function _invDateUS(x){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(x||'')); return m ? (m[2]+'/'+m[3]+'/'+m[1]) : String(x||''); }
function _invDueDisplay(inv){
  inv = inv || {};
  if (inv.due) return _invDateUS(inv.due);
  var t = String(inv.terms||''), m = /net\s*(\d+)/i.exec(t), d = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(inv.date||''));
  if (m && d){ var dt = new Date(Date.UTC(+d[1], +d[2]-1, +d[3] + parseInt(m[1],10))); return _invDateUS(dt.toISOString().slice(0,10)); }
  if (!t || /receipt/i.test(t)) return 'Due on receipt';
  return '';   // other terms (e.g. "50% deposit") — the Terms row says it; no due date is invented
}
// r657 (Joe 12/24: "it doesn't show on the invoice what the payment was"): how a payment was made, from its method and
// reference — "Cash", "Check #1234", "Card · ref 88A1". Used by the document (Preview / Print / PDF / email) and the editor.
function invPayHow(p){
  if (!p) return '';
  var m = String(p.paymentMethod || p.method || '').trim().toLowerCase(), ref = String(p.reference || '').trim();
  var names = { cash:'Cash', check:'Check', cheque:'Check', card:'Card', credit:'Card', 'credit card':'Card', ach:'ACH', wire:'Wire', zelle:'Zelle', other:'Other' };
  var label = names[m] || (m ? m.charAt(0).toUpperCase() + m.slice(1) : '');
  if (!ref) return label;
  if (label === 'Check') return 'Check #' + ref.replace(/^#/, '');
  return (label ? label + ' · ' : '') + 'ref ' + ref;
}
window.invPayHow = invPayHow;
function invDocHTML(inv, co, opts){
  inv = inv || {}; co = co || {}; opts = opts || {};
  function e(x){ return String(x==null?'':x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function m(n){ n = Number(n)||0; return (n<0?'−':'')+'$'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
  var r2 = function(n){ return Math.round((Number(n)||0)*100)/100; };
  var INK = '#1b3a63', LINE = '#c9d1dc', SOFT = '#f1f4f8', MUTED = '#4a5363', TXT = '#1a202c', FONT = 'Arial,Helvetica,sans-serif';   // r534: back to Arial (Joe 12/17) — the PDF drawing can't use a web font, so Inter would only show on screen
  var items = inv.items || [];
  var subtotal = (inv.subtotal != null && inv.subtotal !== '') ? r2(inv.subtotal) : r2(items.reduce(function(a,li){ return li && li.isComment ? a : a + (parseFloat(li.unitPrice||li.mc||0))*(parseFloat(li.qty||1)); },0));
  var taxRate = parseFloat(inv.taxRate||0) || 0;
  var taxAmt = (inv.taxAmt != null && inv.taxAmt !== '') ? r2(inv.taxAmt) : r2(subtotal*taxRate/100);
  var total = (inv.total != null && inv.total !== '') ? r2(inv.total) : r2(subtotal + taxAmt);
  var pays = (opts.payments != null) ? opts.payments : ((typeof DB!=='undefined' && DB.invoicePayments) || []).filter(function(p){ return p && inv.id && p.invoiceId === inv.id; });
  var paid = r2(pays.reduce(function(a,p){ return a + (parseFloat(p.amount)||0); }, 0));
  var balance = r2(total - paid);
  var remitEmail = opts.remitEmail != null ? opts.remitEmail : (co.cemail || '');
  var job = inv.job || {};
  var woNum = inv.woNum || '';
  if (!woNum && inv.woId && typeof DB!=='undefined'){ var w = (DB.workOrders||[]).find(function(x){ return x.id===inv.woId; }); woNum = w ? (w.woNumber||'') : ''; }
  var billName = inv.billName || job.customer || '';
  var acct = (function(){ if (typeof DB==='undefined') return ''; var c = (DB.customers||[]).find(function(x){ return (x.name||'').toLowerCase() === billName.toLowerCase(); }); return (c && c.accountNumber) ? c.accountNumber : ''; })();
  var cityLine = [inv.billCity, inv.billState].filter(Boolean).join(', '); if (inv.billZip) cityLine = (cityLine ? cityLine + ' ' : '') + inv.billZip;
  var cust = function(t){ return typeof _invCustDesc==='function' ? _invCustDesc(t) : t; };
  var notes = typeof _invCustNotes==='function' ? _invCustNotes(inv.notes) : String(inv.notes||'');
  var hasNotes = !!String(notes).replace(/<[^>]*>|&nbsp;|\s/g,'');
  // r521 (Joe 12/17): one even style — the note's own colors/sizes (rich text) no longer leak onto the invoice
  var notesHTML = hasNotes ? e(typeof htmlToPlain==='function' ? htmlToPlain(notes) : String(notes).replace(/<[^>]*>/g,'')).replace(/\n/g,'<br>') : '';
  var lbl = 'font-size:10.5px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:'+MUTED;
  var cell = 'padding:5px 9px;font-size:12px;border-bottom:1px solid '+LINE;

  var head = co.logoDataUrl
    ? '<img src="'+co.logoDataUrl+'" alt="'+e(co.cname||'')+'" style="display:block;max-height:46px;max-width:230px;width:auto;height:auto;margin:0 0 8px">'
    : '<div style="font-size:18px;font-weight:800;color:'+TXT+';margin:0 0 6px">'+e(co.cname||'')+'</div>';
  var contact = [co.logoDataUrl ? e(co.cname||'') : '', e(co.caddr||''), [e(co.cphone||''), e(remitEmail||'')].filter(Boolean).join(' &nbsp;·&nbsp; '), co.clic ? 'License: '+e(co.clic) : ''].filter(Boolean).join('<br>');

  var meta = [['Invoice #', e(inv.num||''), true], ['Date', e(_invDateUS(inv.date)), false], ['Terms', e(inv.terms||''), false],
              ['Due date', e(_invDueDisplay(inv)), true], ['Customer PO', e(inv.po||''), false], ['Work order', e(woNum), false],
              ['Requested by', e(inv.requestedBy||''), false], ['Work completed', inv.completedDate ? e(_invDateUS(inv.completedDate)) : '', false]]   // r649
    .filter(function(r){ return r[1]; });
  var metaRows = meta.map(function(r, i){ var last = i === meta.length-1; var b = 'border-top:0;border-left:0;border-right:0;' + (last ? 'border-bottom:0;' : 'border-bottom:1px solid '+LINE+';');
    return '<tr><td style="padding:5px 9px;font-size:12px;background:'+SOFT+';color:'+MUTED+';'+b+'white-space:nowrap">'+r[0]+'</td>'
         + '<td style="padding:5px 9px;font-size:12px;text-align:right;color:'+TXT+';'+b+(r[2]?'font-weight:700;':'')+'white-space:nowrap">'+r[1]+'</td></tr>'; }).join('');

  function box(title, body){
    return '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid '+LINE+'">'
      + '<tr><td style="background:'+SOFT+';padding:5px 10px;border:0;border-bottom:1px solid '+LINE+';'+lbl+'">'+title+'</td></tr>'
      + '<tr><td style="padding:8px 10px;border:0;font-size:12.5px;line-height:1.5;color:#3a4352">'+body+'</td></tr></table>';
  }
  var billBody = '<span style="font-weight:700;color:'+TXT+'">'+e(billName)+'</span>'
    + (acct ? '<br><span style="font-size:11.5px;color:'+MUTED+'">Account #'+e(acct)+'</span>' : '')
    + (inv.billAddr ? '<br>'+e(inv.billAddr) : '') + (cityLine ? '<br>'+e(cityLine) : '')
    + (inv.billEmail ? '<br>'+e(inv.billEmail) : '');
  // r515 (Dawn): the job title is the work order's task text — internal, left off. Site address + job # stay.
  var siteBody = [e(job.address||''), job.num ? 'Job #'+e(job.num) : ''].filter(Boolean).join('<br>');
  var boxes = siteBody
    ? '<table data-pb-keep="1" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:20px"><tr>'
      + '<td width="50%" style="vertical-align:top;padding:0 10px 0 0;border:0">'+box('Bill to', billBody)+'</td>'
      + '<td width="50%" style="vertical-align:top;padding:0 0 0 10px;border:0">'+box('Job site', siteBody)+'</td></tr></table>'
    : '<table data-pb-keep="1" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:20px"><tr>'
      + '<td style="vertical-align:top;padding:0;border:0">'+box('Bill to', billBody)+'</td></tr></table>';   // r521: full width when there's no job site (was half width + a blank space)

  var th = 'border:1px solid '+INK+';padding:7px 10px;font-size:10.5px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:#ffffff;background:'+INK;
  var shown = items.filter(function(li){ return li && !(li.isComment && !li.desc); });
  var rows = shown.map(function(li, i){
    var bg = i % 2 ? 'background:#fafbfc;' : '', bb = 'border-top:0;border-left:0;border-right:0;' + (i === shown.length-1 ? 'border-bottom:0;' : 'border-bottom:1px solid #e3e7ee;');
    if (li.isComment) return '<tr><td colspan="4" style="padding:8px 10px;font-size:12.5px;font-weight:700;color:'+TXT+';'+bg+bb+'">'+e(li.desc)+'</td></tr>';
    var qty = parseFloat(li.qty||1), price = parseFloat(li.unitPrice||li.mc||0);
    var td = 'padding:8px 10px;font-size:12.5px;color:'+TXT+';'+bg+bb;
    return '<tr><td style="'+td+'">'+e(cust(li.desc||li.description||''))+'</td>'
      + '<td style="'+td+'text-align:right">'+(isFinite(qty)?qty:1)+'</td>'
      + '<td style="'+td+'text-align:right;white-space:nowrap">'+m(price)+'</td>'
      + '<td style="'+td+'text-align:right;white-space:nowrap">'+m(qty*price)+'</td></tr>';
  }).join('');
  if (!rows) rows = '<tr><td colspan="4" style="padding:10px;font-size:12.5px;color:'+MUTED+'">Services rendered</td></tr>';

  var tr = function(l, v, top){ var b = 'border:0;' + (top ? 'border-top:1px solid #e3e7ee;' : ''); return '<tr><td style="padding:6px 10px;font-size:12.5px;color:'+MUTED+';'+b+'">'+l+'</td><td style="padding:6px 10px;font-size:12.5px;text-align:right;color:'+TXT+';white-space:nowrap;'+b+'">'+v+'</td></tr>'; };
  var tot = tr('Subtotal', m(subtotal))
    + (taxAmt ? tr('Tax'+(taxRate ? ' ('+(typeof pctTax==='function' ? pctTax(taxRate) : taxRate+'%')+')' : ''), m(taxAmt)) : '')
    + (pays.length ? tr('Invoice total', m(total), true) + pays.map(function(p){ var d = _invDateUS(p.paymentDate||p.date||''); var how = (typeof invPayHow==='function') ? invPayHow(p) : ''; return tr('Payment received'+(d ? ' '+e(d.slice(0,5)) : '')+(how ? ' · '+e(how) : ''), m(-(parseFloat(p.amount)||0))); }).join('') : '')
    + '<tr><td colspan="2" style="padding:0;border:0;background:'+INK+'"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>'
    + '<td style="padding:8px 10px;border:0;font-size:13px;font-weight:700;color:#ffffff">Balance due</td>'
    + '<td style="padding:8px 10px;border:0;font-size:16px;font-weight:800;text-align:right;color:#ffffff;white-space:nowrap">'+m(balance)+'</td></tr></table></td></tr>';

  var remitLine = [e(co.cname||''), e(co.caddr||'')].filter(Boolean).join(' &nbsp;&middot;&nbsp; ');   // r521: name exactly as entered ('Inc.' keeps its period; no 'LLC., 432')
  return '<div style="max-width:720px;margin:0 auto;background:#ffffff;font-family:'+FONT+';color:'+TXT+'">'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>'
      + '<td style="vertical-align:top;padding:0 20px 0 0;border:0">'+head+'<div style="font-size:12px;line-height:1.5;color:'+MUTED+'">'+contact+'</div></td>'
      + '<td style="vertical-align:top;width:250px;padding:0;border:0"><div style="font-size:22px;font-weight:800;letter-spacing:3px;text-align:right;color:'+INK+';margin:0 0 8px">INVOICE</div>'
        + '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid '+LINE+'">'+metaRows+'</table></td>'
    + '</tr></table>'
    + boxes
    + '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:20px;border:1px solid '+LINE+'">'
      + '<thead><tr><th style="'+th+';text-align:left">Description</th><th style="'+th+';text-align:right;width:56px">Qty</th><th style="'+th+';text-align:right;width:90px">Rate</th><th style="'+th+';text-align:right;width:100px">Amount</th></tr></thead>'
      + '<tbody>'+rows+'</tbody></table>'
    + '<table data-pb-keep="1" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:16px"><tr>'
      + '<td style="vertical-align:top;padding:0 24px 0 0;border:0;font-size:12px;line-height:1.5;color:#3a4352">'
        + (hasNotes ? '<div style="'+lbl+';margin-bottom:4px">Work Performed</div>'+notesHTML : '') + '</td>'   // r519 (Joe 12/17): "Work Performed", not "Notes"
      + '<td style="vertical-align:top;width:280px;padding:0;border:0"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid '+LINE+'">'+tot+'</table></td>'
    + '</tr></table>'
    // r518 (Joe 12/17): a short footer - one small remit line; "Thank you for your business." centered at the very
    // bottom (the PDF draws it in its own page footer, with the page number at the bottom right - opts.pdf leaves it out here)
    + (opts.pdf ? '' : '<div data-pb-keep="1" style="margin-top:22px;padding-top:8px;border-top:1px solid '+LINE+';font-size:10.5px;line-height:1.4;color:'+MUTED+'">'
      + (remitLine ? '<span style="font-weight:700;color:'+TXT+'">Remit to:</span> '+remitLine+' &nbsp;&middot;&nbsp; ' : '')
      + 'Please include '+e(inv.num||'the invoice number')+' with your payment.</div>')   // r541: the PDF draws remit + thanks at the page bottom
    + (opts.pdf ? '' : '<div style="margin-top:18px;text-align:center;font-size:11.5px;color:'+MUTED+'">Thank you for your business.</div>')
  + '</div>';
}

function buildInvoiceHTML(inv) {
  // r517: the print / preview window = the one invoice layout (invDocHTML) on a letter page with a Print / Close bar.
  var b = _brandFor(inv);
  var remit = b._isDCC ? (b.cemail || mailCfg().info) : ((DB.settings&&DB.settings.billingEmail) || b.cemail || mailCfg().info);   // r360
  return '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Invoice '+escHtml(inv.num||'')+'</title>'
    + '<style>body{margin:0;background:#eef1f5;font-family:Arial,Helvetica,sans-serif}'
    + '.no-print{padding:10px 16px;background:#f8f9fa;border-bottom:1px solid #e0e0e0;display:flex;gap:10px;align-items:center}'
    + '.no-print button{border-radius:6px;padding:7px 16px;font-size:13px;cursor:pointer}'
    + '.sheet{width:816px;max-width:100%;box-sizing:border-box;margin:16px auto;background:#fff;padding:44px 48px;box-shadow:0 1px 4px rgba(0,0,0,.12)}'
    + '@media print{body{background:#fff}.no-print{display:none!important}.sheet{margin:0;padding:0;box-shadow:none;width:auto}@page{size:letter;margin:0.5in}}'
    + '</style></head><body>'
    + '<div class="no-print"><button onclick="window.print()" style="background:#1b3a63;color:#fff;border:none;font-weight:700">Print invoice</button>'
    + '<button onclick="window.close()" style="background:#fff;border:1px solid #ccc">Close</button>'
    + '<span style="font-size:12px;color:#5a6474;margin-left:6px">'+escHtml(inv.num||'')+' · '+escHtml(inv.billName||(inv.job&&inv.job.customer)||'')+'</span></div>'
    + '<div class="sheet">'+invDocHTML(inv, b, { remitEmail: remit })+'</div>'
    + '</body></html>';
}

// ---- RENDER CUSTOMERS ----
function _openEditForInvEmail(custId) {
  editCustomer(custId);
}

// ---- List performance helpers (customers + contacts) -----------------------
// These big lists were recomputing every row's cross-references (quotes/jobs/
// WOs/invoices/contacts per customer) on EVERY render, including every search
// keystroke, and drawing all rows at once. That is fine at 40 rows, sluggish at
// ~1,850. Fixes: (1) debounce the search box, (2) render in pages, (3) compute
// counts by a single linear pass with lookup maps instead of nested scans.
var LIST_PAGE_SIZE = 100;
var _custPage = 1, _custKey = null, _custSearchTimer = null;
var _custSel = {};   // r376: customers ticked for "Assign to…" (id → true)
var _custAssignTo = '';   // r378: the person chosen in the Assign-to bar — survives a background re-draw of the list
var _contPage = 1, _contKey = null, _contSearchTimer = null;
function _custSearch(){ clearTimeout(_custSearchTimer); _custSearchTimer = setTimeout(function(){ try{ renderCustomers(); }catch(e){} }, 160); }
function _contSearch(){ clearTimeout(_contSearchTimer); _contSearchTimer = setTimeout(function(){ try{ renderContacts(); }catch(e){} }, 160); }
function _custGoPage(n){ _custPage = n; renderCustomers(); var t=document.getElementById('cust-tbl'); if(t&&t.scrollIntoView) t.scrollIntoView({block:'start'}); }
function _contGoPage(n){ _contPage = n; renderContacts(); var t=document.getElementById('cont-tbl'); if(t&&t.scrollIntoView) t.scrollIntoView({block:'start'}); }
function _listPager(page, pages, total, start, shown, goFn){
  if (pages <= 1) return '<div class="list-pager"><span class="list-pager-info">'+total+' total</span></div>';
  var from = total ? start+1 : 0, to = start+shown;
  return '<div class="list-pager">'+
    '<button class="btn btn-outline btn-sm"'+(page<=1?' disabled':' onclick="'+goFn+'('+(page-1)+')"')+'>← Prev</button>'+
    '<span class="list-pager-info">'+from+'–'+to+' of '+total+' &nbsp;·&nbsp; page '+page+' of '+pages+'</span>'+
    '<button class="btn btn-outline btn-sm"'+(page>=pages?' disabled':' onclick="'+goFn+'('+(page+1)+')"')+'>Next →</button>'+
  '</div>';
}

// Blank-last comparator for list column sorts: empty/blank values always sort to the
// bottom regardless of direction (matches lsApply's behavior on the grid lists).
function _sblCmp(av, bv, asc, numeric){
  av = (av==null?'':String(av)); bv = (bv==null?'':String(bv));
  var an = !av.trim(), bn = !bv.trim();
  if (an && bn) return 0; if (an) return 1; if (bn) return -1;
  var c = av.localeCompare(bv, undefined, numeric ? {numeric:true, sensitivity:'base'} : {sensitivity:'base'});
  return asc ? c : -c;
}
function renderCustomers() {
  var search  = ((document.getElementById('cust-search')||{}).value||'').trim();
  var sort    = (document.getElementById('cust-sort')||{}).value||'name-asc';
  var filter  = (document.getElementById('cust-filter')||{}).value||'';
  var sl      = search.toLowerCase();

  // Reset to page 1 whenever the search/sort/filter changes (page persists otherwise)
  var _key = sl+'|'+sort+'|'+filter;
  if (_key !== _custKey) { _custPage = 1; _custKey = _key; }

  var allWOs   = DB.workOrders || [];
  // Invoice counts for the list card come from a cloud rollup (invoices are load-on-demand,
  // not all held in memory). Kick off the one-time fetch; until it lands, fall back to the
  // legacy commsLog-derived count so the bubble is never blank.
  if (typeof _ensureInvoiceRollup === 'function') _ensureInvoiceRollup();
  if (typeof _ensureWORollup === 'function') _ensureWORollup();
  var _invRollup = DB.invoiceRollup || null;
  var _woRollup = DB.woRollup || null;
  var invoices = (DB.commsLog||[]).filter(function(x){ return x.type==='invoice'; });
  var woDefs   = (DB.woSettings&&DB.woSettings.statuses&&DB.woSettings.statuses.length)?DB.woSettings.statuses:(typeof WO_STATUSES!=='undefined'?WO_STATUSES:[]);
  var woOpenMap = {}; woDefs.forEach(function(s){ woOpenMap[s.id] = !!s.open; });

  // --- Linear aggregation: one pass per data set, each record attributed to a
  //     single customer (by customerId, else by matching name). Turns the old
  //     O(customers × records) nested scans into O(customers + records). ---
  var agg = {}, nameToId = {};
  (DB.customers||[]).forEach(function(c){
    agg[c.id] = { q:0,qOpen:0,won:0,lastQ:null, j:0,jOpen:0, wo:0,woOpen:0, inv:0,invOpen:0, ct:0 };
    var k = (c.name||'').toLowerCase();
    if (k && !(k in nameToId)) nameToId[k] = c.id;
  });
  function _ownerId(id, name){
    if (id && agg[id]) return id;
    var k = (name||'').toLowerCase();
    return k ? nameToId[k] : undefined;
  }
  var _closedQ = { approved:1, rejected:1, archived:1, won:1, lost:1 };
  (DB.quotes||[]).forEach(function(q){
    var id = _ownerId(q.customerId, q.cn); if (!id) return; var a = agg[id];
    a.q++;
    if (!_closedQ[q.status]) a.qOpen++;
    if (q.status==='approved') a.won += (q.total||0);
    if (!a.lastQ || (q.dt||'') > (a.lastQ.dt||'')) a.lastQ = q;
  });
  var _jobsSrc = (typeof _getActiveWOsAsJobs==='function'?_getActiveWOsAsJobs():(DB.jobs||[]));
  _jobsSrc.forEach(function(j){
    var id = _ownerId(j.customerId, j.customer||j.customerName); if (!id) return; var a = agg[id];
    a.j++;
    if (j.status!=='complete' && j.status!=='closed') a.jOpen++;
  });
  allWOs.forEach(function(w){
    var id = _ownerId(w.customerId, w.customerName); if (!id) return; var a = agg[id];
    a.wo++;
    if (w.status in woOpenMap ? woOpenMap[w.status] : true) a.woOpen++;
  });
  if (_woRollup) {
    // WO total from the cloud rollup (work orders are load-on-demand). Keep woOpen from the
    // working set below — all open-status WOs are pulled, so the open count stays accurate.
    Object.keys(_woRollup).forEach(function(cid){
      if (agg[cid]) agg[cid].wo = _woRollup[cid].cnt;
    });
  }
  if (_invRollup) {
    // Authoritative counts from the cloud rollup, keyed by customer id.
    Object.keys(_invRollup).forEach(function(cid){
      if (agg[cid]) { agg[cid].inv = _invRollup[cid].cnt; agg[cid].invOpen = _invRollup[cid].open; }
    });
  } else {
    // Fallback until the rollup loads: legacy commsLog-derived count.
    invoices.forEach(function(i){
      var id = _ownerId(i.customerId, i.customerName); if (!id) return; var a = agg[id];
      a.inv++;
      if (!i.paidAt && !i.paid) a.invOpen++;
    });
  }
  (DB.contacts||[]).forEach(function(x){
    if (x.customerId && agg[x.customerId]) agg[x.customerId].ct++;
  });

  var customers = (DB.customers||[]).map(function(c) {
    var a = agg[c.id] || {};
    return Object.assign({},c,{_qct:a.q||0,_qOpen:a.qOpen||0,_jct:a.j||0,_jOpen:a.jOpen||0,_woct:a.wo||0,_woOpen:a.woOpen||0,_invct:a.inv||0,_invOpen:a.invOpen||0,_cct:a.ct||0,_wonRev:a.won||0,_lastQ:a.lastQ||null});
  });

  // Summary strip
  var totalWon  = customers.reduce(function(s,c){ return s+c._wonRev; },0);
  var totalQ    = customers.reduce(function(s,c){ return s+c._qct; },0);
  var totalJ    = customers.reduce(function(s,c){ return s+c._jct; },0);
  var totalCont = customers.reduce(function(s,c){ return s+c._cct; },0);
  function setS(id,v){ var el=document.getElementById(id); if(el) el.textContent=v; }
  setS('cs-total',    customers.length);
  setS('cs-won',      '$'+Math.round(totalWon).toLocaleString());
  setS('cs-quotes',   totalQ);
  setS('cs-jobs',     totalJ);
  setS('cs-contacts', totalCont);

  // Search — matches name, phone, email OR address, but RANKS by where the match
  // is so name matches beat coincidental address/email matches (e.g. typing "Old"
  // surfaces "Old Dominion …" ahead of customers merely on an "Old ___ Rd"). Tiers:
  //   0 name starts-with · 1 name contains · 2 matched only in phone/email/address.
  // _mfield records the matched field for a hint when the name itself didn't match.
  if (sl) customers = customers.filter(function(c){
    var n = (c.name||'').toLowerCase(), at = n.indexOf(sl);
    if (at === 0) { c._mrank = 0; c._mfield = ''; return true; }
    if (at >  0) { c._mrank = 1; c._mfield = ''; return true; }
    var _acct=(c.accountNumber||'').toLowerCase();
    if (_acct && _acct.indexOf(sl)===0) { c._mrank = 0; c._mfield = ''; return true; }
    if (_acct && _acct.indexOf(sl)>0)   { c._mrank = 1; c._mfield = 'account #'; return true; }
    if ((c.phone||'').toLowerCase().includes(sl))   { c._mrank = 2; c._mfield = 'phone';   return true; }
    if ((c.email||'').toLowerCase().includes(sl))   { c._mrank = 2; c._mfield = 'email';   return true; }
    if ((c.address||'').toLowerCase().includes(sl)) { c._mrank = 2; c._mfield = 'address'; return true; }
    return false;
  });
  if (filter==='active')     customers = customers.filter(function(c){ return c._qct>0; });
  if (filter==='won')        customers = customers.filter(function(c){ return c._wonRev>0; });
  if (filter==='jobs')       customers = customers.filter(function(c){ return c._jct>0; });
  if (filter==='no-contact') customers = customers.filter(function(c){ return c._cct===0; });

  function _custCmp(a,b){
    if (sort==='name-asc')    return (a.name||'').localeCompare(b.name||'');
    if (sort==='name-desc')   return (b.name||'').localeCompare(a.name||'');
    if (sort==='won-desc')    return b._wonRev - a._wonRev;
    if (sort==='won-asc')     return a._wonRev - b._wonRev;
    if (sort==='phone-asc')   return _sblCmp(a.phone||a.email, b.phone||b.email, true, true);
    if (sort==='phone-desc')  return _sblCmp(a.phone||a.email, b.phone||b.email, false, true);
    if (sort==='quotes-desc') return b._qct - a._qct;
    if (sort==='recent')      return (b.createdAt||'').localeCompare(a.createdAt||'');
    if (sort==='acct-asc')    return String(a.accountNumber||'~~~').localeCompare(String(b.accountNumber||'~~~'), undefined, {numeric:true});
    if (sort==='acct-desc')   { var _ax=String(a.accountNumber||'').trim(), _bx=String(b.accountNumber||'').trim(); if (!_ax!==!_bx) return _ax?-1:1; return _bx.localeCompare(_ax, undefined, {numeric:true}); }   // r430: newest (highest) account # first, blanks last
    if (sort==='acct-noacct') { var _an=!(a.accountNumber&&String(a.accountNumber).trim()), _bn=!(b.accountNumber&&String(b.accountNumber).trim()); if (_an!==_bn) return _an?-1:1; return (a.name||'').localeCompare(b.name||''); }
    return (a.name||'').localeCompare(b.name||'');
  }
  customers.sort(function(a,b){
    if (sl) { var r=(a._mrank||0)-(b._mrank||0); if (r) return r; }  // best matches first
    return _custCmp(a,b);
  });

  var el = document.getElementById('cust-tbl');
  if (!el) return;

  // Content gate: cust.view is a finer gate beneath the page toggle (page.customers).
  if (typeof hasPermission==='function' && !hasPermission('cust.view')) {
    el.innerHTML = '<div style="padding:40px;text-align:center;color:#90a4ae">You do not have permission to view customers.</div>';
    return;
  }
  if (!customers.length) {
    el.innerHTML = '<div style="padding:40px;text-align:center;color:#90a4ae">'+(search||filter?'No customers match your search.':'No customers yet. Click + New Customer to add one.')+'</div>';
    return;
  }

  function _custInd(aKey,dKey){ return sort===aKey?' ▲':sort===dKey?' ▼':' ⇅'; }
  var header = '<div class="cust-col-header">'+
    '<span style="cursor:pointer" onclick="setCustSort(\''+(sort==='name-asc'?'name-desc':'name-asc')+'\')">Customer'+_custInd('name-asc','name-desc')+'</span>'+
    '<span style="cursor:pointer" onclick="setCustSort(\''+(sort==='phone-asc'?'phone-desc':'phone-asc')+'\')">Contact Info'+_custInd('phone-asc','phone-desc')+'</span>'+
    '<span>Activity <span style="font-weight:400;opacity:.6;font-size:9px">(open / total)</span></span>'+
    '<span style="cursor:pointer" onclick="setCustSort(\''+(sort==='won-desc'?'won-asc':'won-desc')+'\')">Won Rev'+_custInd('won-asc','won-desc')+'</span>'+
    '<span>Actions</span>'+
  '</div>';

  function mkBubbles(open, total, cls, page, custName) {
    var nav = 'goPage(\''+page+'\');setTimeout(function(){var s=document.getElementById(\'cust-search\');if(s){s.value=\''+custName.replace(/'/g,'')+'\';if(typeof renderCustomers===\'function\')renderCustomers();}},300)';
    return '<span class="cust-bubble open '+cls+'" onclick="'+nav+'" title="Open '+page+'">'+open+'</span>'+
           '<span class="cust-act-sep">/</span>'+
           '<span class="cust-bubble tot" onclick="'+nav+'" title="All '+page+'">'+total+'</span>';
  }

  // Pagination — render one page of rows, not all ~1,850 at once.
  var _total = customers.length;
  var _pages = Math.max(1, Math.ceil(_total / LIST_PAGE_SIZE));
  if (_custPage > _pages) _custPage = _pages;
  if (_custPage < 1) _custPage = 1;
  var _start = (_custPage - 1) * LIST_PAGE_SIZE;
  var _pageItems = customers.slice(_start, _start + LIST_PAGE_SIZE);

  var _canReassign = (typeof coCanReassign==='function') && coCanReassign();
  if (typeof coLoadPeople==='function' && !_CO_PEOPLE && !window._custPeopleTried) { window._custPeopleTried = true; coLoadPeople().then(function(p){ if (p && p.length && typeof renderCustomers==='function') renderCustomers(); }); }   // one try per page load — never a render loop
  var rows = _pageItems.map(function(c) {
    var phoneHtml = c.phone
      ? '<a href="tel:'+escHtml(c.phone)+'" class="cust-phone-link">'+escHtml(c.phone)+'</a>'
      : '<span style="color:#d0d0d0;font-size:12px">—</span>';
    var emailHtml = c.email
      ? '<div style="margin-top:1px"><a href="mailto:'+escHtml(c.email)+'" class="cust-phone-link" style="font-size:11px;color:#546e7a">'+escHtml(c.email)+'</a></div>'
      : '';

    var invEmailHtml = c.invoicingEmail
      ? '<div class="cust-inv-email-present"><span style="color:#2e7d32;font-size:13px;flex-shrink:0">📄</span><div class="cust-inv-email-present-inner"><span class="cust-inv-email-label">Invoicing email</span><span class="cust-inv-email-addr">'+escHtml(c.invoicingEmail)+'</span></div></div>'
      : '<div class="cust-inv-email-missing" onclick="_openEditForInvEmail(\'' + c.id + '\')"><span style="color:#f57f17;font-size:13px;flex-shrink:0">⚠️</span><div class="cust-inv-email-missing-inner"><span class="cust-inv-email-missing-label">Invoicing email</span><span class="cust-inv-email-missing-cta">Not set — click to add</span></div></div>';

    var alertPill = (c.hotNoteOffice||c.hotNoteTech)
      ? '<div class="cust-alert-pill" onclick="openCustomerProfile(\''+c.id+'\')">⚠ Alert</div>'
      : '';

    var lastQ = c._lastQ;
    var lastActivity = lastQ ? 'Last quote: '+escHtml(lastQ.dt||'') : '';
    var matchHint = (sl && c._mfield) ? '<div class="cust-match-hint">🔎 matched in '+c._mfield+'</div>' : '';
    // r376 (rule 70): who the customer is assigned to (everyone sees it) + a tick box for people who may reassign.
    var _asgName = (c.assignedTo && typeof coPersonName==='function') ? coPersonName(c.assignedTo) : '';
    var asgHtml = c.assignedTo ? '<div class="cust-card-sub" title="Assigned to">👤 '+escHtml(_asgName || 'Assigned')+'</div>' : '';
    var selBox = _canReassign ? '<input type="checkbox" class="cust-sel" data-cust-sel="'+c.id+'"'+(_custSel[c.id]?' checked':'')+' onclick="event.stopPropagation();custToggleSel(\''+c.id+'\',this.checked)" title="Select for Assign to…" style="width:16px;height:16px;min-width:16px;min-height:0;flex:0 0 auto;margin:0;padding:0;margin-right:6px;vertical-align:middle;cursor:pointer;display:inline-block">' : '';

    var n = escHtml(c.name||'');
    var actCol =
      '<div class="cust-act-col">'+
        '<div class="cust-act-header"><div class="cust-act-grid"><div class="cust-act-col-lbl" style="color:#1565c0">Open</div><div></div><div class="cust-act-col-lbl">Total</div></div></div>'+
        '<div class="cust-act-row"><span class="cust-act-label">📋 Quotes</span><div class="cust-act-bubbles">'+mkBubbles(c._qOpen,c._qct,'q','quotes',c.name||'')+'</div></div>'+
        '<div class="cust-act-row"><span class="cust-act-label">🔧 Jobs</span><div class="cust-act-bubbles">'+mkBubbles(c._jOpen,c._jct,'j','jobs',c.name||'')+'</div></div>'+
        '<div class="cust-act-row"><span class="cust-act-label">🔨 Work Orders</span><div class="cust-act-bubbles">'+mkBubbles(c._woOpen,c._woct,'wo','workorders',c.name||'')+'</div></div>'+
        '<div class="cust-act-row"><span class="cust-act-label">🧾 Invoices</span><div class="cust-act-bubbles">'+mkBubbles(c._invOpen,c._invct,'inv','invoices',c.name||'')+'</div></div>'+
        '<div class="cust-act-row"><span class="cust-act-label">👤 Contacts</span><div class="cust-act-bubbles">'+mkBubbles(c._cct,c._cct,'ct','contacts',c.name||'')+'</div></div>'+
      '</div>';

    var wonHtml = c._wonRev>0
      ? '<span class="cust-won">$'+Math.round(c._wonRev).toLocaleString()+'</span>'
      : '<span class="cust-won zero">$0</span>';

    return '<div class="cust-card">'+
      '<div>'+selBox+'<div class="cust-card-name" style="display:inline" onclick="openCustomerProfile(\''+c.id+'\')">'+n+(c.accountNumber?' <span style="font-size:11px;color:#546e7a;font-weight:700;background:#eceff1;border-radius:4px;padding:1px 6px;margin-left:6px;white-space:nowrap">#'+escHtml(c.accountNumber)+'</span>':'')+'</div>'+(lastActivity?'<div class="cust-card-sub">'+lastActivity+'</div>':'')+asgHtml+matchHint+alertPill+'</div>'+
      '<div><div>'+phoneHtml+'</div>'+emailHtml+invEmailHtml+'</div>'+
      actCol+
      '<div>'+wonHtml+'</div>'+
      '<div class="cust-actions">'+
        '<button class="btn btn-primary btn-sm" onclick="openCustomerProfile(\''+c.id+'\')" title="View profile">Profile</button>'+
        '<button class="btn btn-outline btn-sm" data-action="editCustomer" data-id="'+c.id+'" title="Edit"><span style="font-size:16px;line-height:1;vertical-align:-2px">✏️</span></button>'+
        ((typeof hasPermission!=='function' || hasPermission('cust.delete')) ? '<button class="btn btn-danger btn-sm" data-action="delCustomer" data-id="'+c.id+'" title="Delete">✕</button>' : '')+
      '</div>'+
    '</div>';
  }).join('');

  el.innerHTML = (_canReassign ? custAssignBarHTML(_pageItems) : '') + header + rows + _listPager(_custPage, _pages, _total, _start, _pageItems.length, '_custGoPage');
}
// r376 (rule 70): batch hand-over. Only for people with cust.reassign (central matrix; the database enforces the same).
function custAssignBarHTML(pageItems){
  var ids = Object.keys(_custSel).filter(function(k){ return _custSel[k]; });
  var people = (typeof _CO_PEOPLE !== 'undefined' && _CO_PEOPLE) || [];
  var pageIds = (pageItems||[]).map(function(c){ return c.id; });
  var allOnPage = pageIds.length && pageIds.every(function(id){ return _custSel[id]; });
  return '<div id="cust-assign-bar" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;margin-bottom:8px;border:1px solid #e0e7ef;border-radius:8px;background:#f8fafc;font-size:12px;color:#455a64">'+
    '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap;margin:0"><input type="checkbox"'+(allOnPage?' checked':'')+' onclick="custSelPage(this.checked)" style="width:16px;height:16px;min-width:16px;min-height:0;flex:0 0 auto;margin:0;padding:0"> Select this page</label>'+
    '<span style="font-weight:700;color:#0d1b2a">'+ids.length+' selected</span>'+
    (ids.length ? '<span style="white-space:nowrap">Assign to</span><select id="cust-assign-to" onchange="_custAssignTo=this.value" style="width:auto;min-width:180px;max-width:260px;flex:0 0 auto;display:inline-block;padding:5px 8px;border:1px solid #cfd8dc;border-radius:6px;font-size:12px">'+
      '<option value="">— choose a person —</option>'+
      people.map(function(p){ return '<option value="'+escHtml(p.id)+'"'+(p.id===_custAssignTo?' selected':'')+'>'+escHtml(p.full_name||'')+'</option>'; }).join('')+
      '</select><button class="btn btn-primary btn-sm" onclick="custAssignSelected()">Assign</button>'+
      '<button class="btn btn-ghost btn-sm" onclick="custClearSel()">Clear</button>' : '<span style="color:#90a4ae">Tick customers to hand them over to someone.</span>')+
  '</div>';
}
function custToggleSel(id, on){ if (on) _custSel[id] = true; else delete _custSel[id]; renderCustomers(); }
function custSelPage(on){
  var boxes = document.querySelectorAll('input[data-cust-sel]');
  Array.prototype.forEach.call(boxes, function(b){ var id = b.getAttribute('data-cust-sel'); if (on) _custSel[id] = true; else delete _custSel[id]; });
  renderCustomers();
}
function custClearSel(){ _custSel = {}; _custAssignTo = ''; renderCustomers(); }
async function custAssignSelected(){
  var ids = Object.keys(_custSel).filter(function(k){ return _custSel[k]; });
  var to = (document.getElementById('cust-assign-to')||{}).value || '';
  if (!ids.length) { showToast('Tick at least one customer','error'); return; }
  if (!to) { showToast('Choose who to assign them to','error'); return; }
  var name = (typeof coPersonName==='function') ? coPersonName(to) : '';
  if (!(await showConfirm('Assign '+ids.length+' customer'+(ids.length===1?'':'s')+' to '+(name||'this person')+'?', { title:'Assign customers', okLabel:'Assign' }))) return;
  var res = await coReassignCustomers(ids, to);
  if (res.error && !res.changed) { showToast('Not assigned: '+res.error,'error',6000); return; }
  var msg = res.changed+' customer'+(res.changed===1?'':'s')+' assigned to '+(name||'them');
  if (res.kept) msg += ' · '+res.kept+' not changed (no permission)';
  if (res.failed) msg += ' · '+res.failed+' could not be saved';
  showToast(msg+((res.kept||res.failed)?'':' ✓'), (res.kept||res.failed)?'error':'success', 5000);
  _custSel = {}; _custAssignTo = '';
  renderCustomers();
}
function setCustSort(val) {
  var sel = document.getElementById('cust-sort');
  if (sel) sel.value = val;
  renderCustomers();
}
function _custFieldIds() { return ['m-cname','m-caccount','m-cphone','m-cemail','m-cinvoicing-contact','m-cinvoicing-email','m-cparts-markup','m-ctax-rate','m-cstreet','m-ccity','m-cstate','m-czip','m-cnotes','m-cid']; }
// r430 — customer Bill To (where the bill goes; NULL = same as the customer address). Ticked "Same as" hides the fields.
function custBillSameToggle(){
  var same = !!(document.getElementById('m-cbill-same')||{}).checked, f = document.getElementById('m-cbill-fields');
  if (f) f.style.display = same ? 'none' : '';
  if (!same){ var n=document.getElementById('m-cbill-name'); if (n && !n.value) n.value = (document.getElementById('m-cname')||{}).value || ''; }
}
function _custBillLoad(c){
  var b = (c && c.billTo && typeof c.billTo === 'object') ? c.billTo : null;
  var set = function(id,v){ var el=document.getElementById(id); if (el) el.value = v || ''; };
  set('m-cbill-name', b && b.name); set('m-cbill-street', b && b.street); set('m-cbill-city', b && b.city); set('m-cbill-state', b && b.state); set('m-cbill-zip', b && b.zip);
  var cb = document.getElementById('m-cbill-same'); if (cb) cb.checked = !b;
  var f = document.getElementById('m-cbill-fields'); if (f) f.style.display = b ? '' : 'none';
}
function _custBillRead(){
  var cb = document.getElementById('m-cbill-same'); if (!cb || cb.checked) return null;
  var g = function(id){ return String((document.getElementById(id)||{}).value||'').trim(); };
  var b = { name:g('m-cbill-name'), street:g('m-cbill-street'), city:g('m-cbill-city'), state:g('m-cbill-state').toUpperCase(), zip:g('m-cbill-zip') };
  return (b.street || b.city || b.zip) ? b : null;   // a Bill To with no address is the same as "same as the customer address"
}
function _custAddress(c) {
  // Build combined address from split fields for backward compat (quotes display, Supabase, etc)
  var parts = [c.street, c.city && c.state ? c.city+', '+c.state : (c.city||c.state||''), c.zip].filter(Boolean);
  return parts.join(' ');
}
function _clearPrimaryContact() {
  var section = document.getElementById('m-c-primary-contact-section');
  if (section) section.innerHTML = '';
}

function _contactRoleOptions(selected) {
  var roles = (DB.settings && DB.settings.lists && DB.settings.lists.contactRoles && DB.settings.lists.contactRoles.length)
    ? DB.settings.lists.contactRoles
    : ['Owner','Facilities Manager','Property Manager','General Contractor','IT Director','Office Manager','Project Manager','Superintendent','Purchasing Agent','Operations Manager','Director of Facilities','Financial Manager','CEO','Other'];
  return '<option value="">-- Select Title --</option>' +
    roles.map(function(r){ return '<option'+(r===selected?' selected':'')+'>'+escHtml(r)+'</option>'; }).join('');
}
function _contactTypeOptions(selected) {
  var types = (DB.settings && DB.settings.lists && DB.settings.lists.contactTypes && DB.settings.lists.contactTypes.length)
    ? DB.settings.lists.contactTypes.map(function(t){ return [t, t]; })
    : [['Decision Maker','⭐ Decision Maker'],['Billing Contact','💳 Billing Contact'],['Site Contact','📍 Site Contact'],['Technical Contact','🔧 Technical Contact'],['Other','Other']];
  return '<option value="">-- Select Type --</option>' +
    types.map(function(t){ return '<option value="'+escHtml(t[0])+'"'+(t[0]===selected?' selected':'')+'>'+escHtml(t[1])+'</option>'; }).join('');
}

function _phoneTypeOptions(sel) {
  var t = ['mobile','office','direct','fax'];
  return '<option value="">-- Type --</option>' +
    t.map(function(x){ return '<option value="'+x+'"'+(x===sel?' selected':'')+'>'+x.charAt(0).toUpperCase()+x.slice(1)+'</option>'; }).join('');
}
function _contactMethodOptions(sel) {
  var m = (typeof getList==='function') ? getList('contactMethods') : ['Phone Call','Text Message','Email'];
  return '<option value="">-- Preference --</option>' +
    m.map(function(x){ return '<option'+(x===sel?' selected':'')+'>'+escHtml(x)+'</option>'; }).join('');
}

// Shared contact field-set — SAME fields as the full New Contact modal, so the
// inline add-contact experience (on the customer form) matches it exactly.
// Rendered empty; edit prefills the values afterward.
function _contactFieldsHTML() {
  return ''+
    '<div class="form-row cols2" style="margin-bottom:12px">'+
      '<div><label>Contact Name</label><input id="m-pc-name" placeholder="Full name" autocomplete="off"></div>'+
      '<div><label>Title / Role</label><select id="m-pc-role">'+_contactRoleOptions('')+'</select></div>'+
    '</div>'+
    '<div class="form-row cols2" style="margin-bottom:12px">'+
      '<div style="display:flex;gap:6px">'+
        '<div style="flex:1"><label>Primary Phone</label><input id="m-pc-phone" type="tel" placeholder="Phone number" autocomplete="off"></div>'+
        '<div style="width:104px"><label>Type</label><select id="m-pc-phtype" style="width:100%">'+_phoneTypeOptions('')+'</select></div>'+
      '</div>'+
      '<div><label>Email</label><input id="m-pc-email" type="email" placeholder="Email address" autocomplete="off"></div>'+
    '</div>'+
    '<div class="form-row cols2" style="margin-bottom:12px">'+
      '<div style="display:flex;gap:6px">'+
        '<div style="flex:1"><label>Second Phone</label><input id="m-pc-phone2" type="tel" placeholder="Second number" autocomplete="off"></div>'+
        '<div style="width:104px"><label>Type</label><select id="m-pc-ph2type" style="width:100%">'+_phoneTypeOptions('')+'</select></div>'+
      '</div>'+
      '<div><label>Contact Type</label><select id="m-pc-type">'+_contactTypeOptions('')+'</select></div>'+
    '</div>'+
    '<div class="form-row cols2" style="margin-bottom:12px">'+
      '<div><label>Best Contact Method</label><select id="m-pc-pref">'+_contactMethodOptions('')+'</select></div>'+
      '<div><label>Street Address</label><input id="m-pc-street" placeholder="If different from company" autocomplete="off"></div>'+
    '</div>'+
    '<div style="display:flex;gap:10px;margin-bottom:12px">'+
      '<div style="flex:1"><label>City</label><input id="m-pc-city" autocomplete="off"></div>'+
      '<div style="width:70px"><label>State</label><input id="m-pc-state" maxlength="2" style="text-transform:uppercase" autocomplete="off"></div>'+
      '<div style="width:110px"><label>ZIP</label><input id="m-pc-zip" autocomplete="off"></div>'+
    '</div>'+
    '<div class="form-row" style="margin-bottom:12px">'+
      '<div><label>Notes</label><input id="m-pc-notes" placeholder="Optional" autocomplete="off"></div>'+
    '</div>'+
    '<div class="form-row" style="margin-bottom:0">'+
      '<label style="display:flex;align-items:center;gap:8px;font-weight:600;cursor:pointer;font-size:13px"><input type="checkbox" id="m-pc-isdefault" style="width:auto;margin:0;flex:0 0 auto"> Set as the default contact for this customer</label>'+
    '</div>';
}

function _contactAddForm(customerId) {
  return '<div id="m-pc-add-form" style="background:#f8f9fb;border-radius:10px;border:1px solid #e0e7ef;padding:16px;margin-top:12px">'+
    '<div style="font-size:12px;font-weight:700;color:#1565c0;margin-bottom:12px;text-transform:uppercase;letter-spacing:.5px">New Contact</div>'+
    _contactFieldsHTML()+
    '<div style="display:flex;gap:8px;margin-top:14px">'+
      '<button data-save-main class="btn btn-primary btn-sm" onclick="_saveInlineContact(\''+customerId+'\')">💾 Save Contact</button>'+
      '<button class="btn btn-ghost btn-sm" onclick="_hideInlineContactForm()">Cancel</button>'+
    '</div>'+
  '</div>';
}

function _renderContactSection(mode, customerId, customerName) {
  var section = document.getElementById('m-c-primary-contact-section');
  if (!section) return;

  if (mode === 'new') {
    // New customer — simple single-add form
    section.innerHTML =
      '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">'+
        '<div style="width:32px;height:32px;border-radius:50%;background:#e3f2fd;display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0">👤</div>'+
        '<div>'+
          '<div style="font-size:13px;font-weight:700;color:#0d1b2a">Primary Contact</div>'+
          '<div style="font-size:11px;color:#90a4ae;margin-top:1px">Optional — leave blank to skip. Linked automatically when saved.</div>'+
        '</div>'+
      '</div>'+
      '<div style="background:#f8f9fb;border-radius:10px;border:1px solid #e0e7ef;padding:16px">'+
        _contactFieldsHTML()+
      '</div>';
    return;
  }

  // Edit mode — show existing contacts + add form
  var contacts = (DB.contacts||[]).filter(function(ct){ return ct.customerId === customerId; });
  // r219: current primary (default) contact, so the list can show a PRIMARY badge + top picker.
  var _cust = (DB.customers||[]).find(function(c){ return c.id===customerId; });
  var _curPrimary = (_cust && _cust.defaultContactId) || '';

  var typeLabels = { decision:'⭐ Decision Maker', billing:'💳 Billing', site:'📍 Site', technical:'🔧 Technical', other:'Other' };

  var listHtml = contacts.length
    ? contacts.map(function(ct) {
        return '<div id="m-pc-contact-'+ct.id+'" style="display:flex;align-items:center;gap:12px;padding:11px 14px;background:#fff;border-radius:9px;border:1px solid #e0e7ef;margin-bottom:8px">'+
          '<div style="width:34px;height:34px;border-radius:50%;background:#e3f2fd;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700;color:#1565c0;flex-shrink:0">'+
            escHtml((ct.name||'?').charAt(0).toUpperCase())+
          '</div>'+
          '<div style="flex:1;min-width:0">'+
            '<div style="font-size:13px;font-weight:700;color:#0d1b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml(ct.name||'')+(ct.id===_curPrimary?' <span style="font-size:9px;color:#1565c0;font-weight:800;background:#e3f2fd;padding:1px 6px;border-radius:10px;vertical-align:middle">⭐ PRIMARY</span>':'')+'</div>'+
            '<div style="font-size:11px;color:#546e7a;margin-top:2px">'+
              (ct.role||ct.title ? '<span>'+escHtml(ct.role||ct.title||'')+'</span>' : '')+
              (ct.contactType && typeLabels[ct.contactType] ? '<span style="margin-left:6px;color:#1565c0">'+typeLabels[ct.contactType]+'</span>' : '')+
            '</div>'+
            '<div style="font-size:11px;color:#90a4ae;margin-top:2px">'+
              (ct.phone ? escHtml(ct.phone) : '')+(ct.phone && ct.email ? ' · ' : '')+(ct.email ? escHtml(ct.email) : '')+
            '</div>'+
          '</div>'+
          '<div style="display:flex;gap:6px;flex-shrink:0">'+
            '<button onclick="_editInlineContact(\''+ct.id+'\',\''+customerId+'\')" style="padding:5px 10px;background:#e3f2fd;color:#1565c0;border:none;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer">✏ Edit</button>'+
            ((typeof hasPermission!=='function' || hasPermission('cust.delete')) ? '<button onclick="_deleteInlineContact(\''+ct.id+'\')" style="padding:5px 10px;background:#ffebee;color:#c62828;border:none;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer">✕</button>' : '')+
          '</div>'+
        '</div>';
      }).join('')
    : '<div style="color:#90a4ae;font-size:13px;padding:8px 0 12px">No contacts yet for this customer.</div>';

  // r219: top-of-list Primary-contact picker — set the primary straight from the list, no need to open a contact.
  var _primaryPicker = contacts.length
    ? '<div style="display:flex;align-items:center;gap:8px;background:#f0f7ff;border:1px solid #d0e3f7;border-radius:8px;padding:8px 12px;margin-bottom:12px">'+
        '<span style="font-size:12px;font-weight:700;color:#1565c0;white-space:nowrap">⭐ Primary contact:</span>'+
        '<select onchange="_setInlinePrimaryContact(\''+customerId+'\',this.value)" style="flex:1;min-width:0;padding:6px 8px;border:1px solid #cfe0f2;border-radius:6px;font-size:12px;background:#fff">'+
          '<option value="">— None —</option>'+
          contacts.map(function(ct){ return '<option value="'+escHtml(ct.id)+'"'+(ct.id===_curPrimary?' selected':'')+'>'+escHtml(ct.name||'(unnamed)')+((ct.role||ct.title)?' — '+escHtml(ct.role||ct.title):'')+'</option>'; }).join('')+
        '</select>'+
      '</div>'
    : '';

  section.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">'+
      '<div style="display:flex;align-items:center;gap:10px">'+
        '<div style="width:32px;height:32px;border-radius:50%;background:#e3f2fd;display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0">👥</div>'+
        '<div>'+
          '<div style="font-size:13px;font-weight:700;color:#0d1b2a">Contacts</div>'+
          '<div style="font-size:11px;color:#90a4ae;margin-top:1px">'+contacts.length+' contact'+(contacts.length!==1?'s':'')+' linked to this customer</div>'+
        '</div>'+
      '</div>'+
      '<button onclick="_showInlineContactForm(\''+customerId+'\')" style="display:flex;align-items:center;gap:5px;padding:6px 12px;background:#1565c0;color:#fff;border:none;border-radius:7px;font-size:12px;font-weight:600;cursor:pointer">+ Add Contact</button>'+
    '</div>'+
    _primaryPicker+
    '<div id="m-pc-contact-list">'+listHtml+'</div>'+
    '<div id="m-pc-add-form-container"></div>';

  // Store customerId for the add form
  section.dataset.custId = customerId;
  section.dataset.custName = customerName || '';
}

// r219: set the customer's primary (default) contact straight from the Edit Customer contact list.
// Persists locally AND to the cloud (the older crm "Set default" link only saved locally), then
// re-renders so the ⭐ PRIMARY badge + picker reflect the change immediately.
function _setInlinePrimaryContact(customerId, contactId) {
  var cust = (DB.customers||[]).find(function(c){ return c.id===customerId; });
  if (!cust) return;
  cust.defaultContactId = contactId || null;
  if (typeof saveDB==='function') saveDB();
  if (typeof _pushCustomerToCloud==='function') _pushCustomerToCloud(cust);
  var sec = document.getElementById('m-c-primary-contact-section');
  _renderContactSection('edit', customerId, (sec && sec.dataset.custName) || cust.name || '');
  // r222: also refresh the customer profile behind the modal, so the primary shows updated on exit
  // regardless of whether the user hits Save or Cancel (the picker commits immediately).
  if (typeof _refreshOpenCustomerProfile === 'function') _refreshOpenCustomerProfile(customerId);
  if (typeof showToast==='function') showToast(contactId ? 'Primary contact updated' : 'Primary contact cleared', 'success', 2000);
}
window._setInlinePrimaryContact = _setInlinePrimaryContact;

function _showInlineContactForm(customerId) {
  var container = document.getElementById('m-pc-add-form-container');
  if (!container) return;
  container.innerHTML = _contactAddForm(customerId);
  var nameEl = document.getElementById('m-pc-name');
  if (nameEl) nameEl.focus();
}

function _hideInlineContactForm() {
  var container = document.getElementById('m-pc-add-form-container');
  if (container) container.innerHTML = '';
}

function _saveInlineContact(customerId) {
  var name = ((document.getElementById('m-pc-name')||{}).value||'').trim();
  if (!name) { showToast('Contact name is required','error'); return; }
  if (typeof probidCheckEmailField==='function' && !probidCheckEmailField('m-pc-email')) return;
  var gv = function(id){ return ((document.getElementById(id)||{}).value||'').trim(); };
  var ph = function(id){ var v=gv(id); return (typeof formatPhone==='function') ? formatPhone(v) : v; };
  var section = document.getElementById('m-c-primary-contact-section');
  var custName = section ? (section.dataset.custName||'') : '';
  var editId = section ? (section.dataset.editContactId||'') : '';

  var contact = {
    id:          editId || (typeof makeUUID==='function' ? makeUUID() : 'ct-'+Date.now()),
    name:        name,
    company:     custName,
    phone:       ph('m-pc-phone'),
    phoneType:   gv('m-pc-phtype'),
    phone2:      ph('m-pc-phone2'),
    phone2Type:  gv('m-pc-ph2type'),
    email:       gv('m-pc-email').toLowerCase(),
    role:        gv('m-pc-role'),
    title:       gv('m-pc-role'),
    contactType: gv('m-pc-type'),
    contactPref: gv('m-pc-pref'),
    street:      gv('m-pc-street'),
    city:        gv('m-pc-city'),
    state:       gv('m-pc-state').toUpperCase(),
    zip:         gv('m-pc-zip'),
    notes:       gv('m-pc-notes'),
    customerId:  customerId
  };
  var isDefault = !!(document.getElementById('m-pc-isdefault')||{}).checked;

  if (!DB.contacts) DB.contacts = [];
  if (editId) {
    var idx = DB.contacts.findIndex(function(c){ return c.id === editId; });
    if (idx >= 0) DB.contacts[idx] = contact; else DB.contacts.push(contact);
    delete section.dataset.editContactId;
  } else {
    DB.contacts.push(contact);
  }
  if (customerId) {
    var custRec = (DB.customers||[]).find(function(c){ return c.id===customerId; });
    if (custRec && isDefault) custRec.defaultContactId = contact.id;
  }
  saveDB();
  // Persist to the cloud too — without this the edit was local-only and reverted on reload
  // (the "contact didn't save" bug). Push both the contact and (if default changed) the customer.
  if (typeof _pushContactToCloud === 'function') _pushContactToCloud(contact);
  if (isDefault && customerId && typeof _pushCustomerToCloud === 'function') {
    var _cr=(DB.customers||[]).find(function(c){ return c.id===customerId; });
    if (_cr) _pushCustomerToCloud(_cr);
  }
  showToast((editId ? 'Contact updated' : '"'+name+'" added') + ' ✓','success');
  // Re-render the contacts section
  _renderContactSection('edit', customerId, custName);
  // If this was launched from a quote, push the contact's new info back onto that open quote.
  if (_editCustReturnToQuote && _editCustReturnToQuote === customerId) {
    try { refreshQuoteCustomerFields(customerId); } catch (e) {}
  }
}

function _editInlineContact(contactId, customerId) {
  var ct = (DB.contacts||[]).find(function(c){ return c.id === contactId; });
  if (!ct) return;
  var section = document.getElementById('m-c-primary-contact-section');
  var custName = section ? (section.dataset.custName||'') : '';
  // Show add form with prefilled values
  var container = document.getElementById('m-pc-add-form-container');
  if (!container) return;
  container.innerHTML = _contactAddForm(customerId);
  // Prefill
  var set = function(id, val){ var el=document.getElementById(id); if(el) el.value=val||''; };
  set('m-pc-name', ct.name);
  set('m-pc-role', ct.role||ct.title||'');
  set('m-pc-phone', ct.phone);
  set('m-pc-phtype', ct.phoneType);
  set('m-pc-phone2', ct.phone2);
  set('m-pc-ph2type', ct.phone2Type);
  set('m-pc-email', ct.email);
  set('m-pc-type', ct.contactType);
  set('m-pc-pref', ct.contactPref);
  set('m-pc-street', ct.street);
  set('m-pc-city', ct.city);
  set('m-pc-state', ct.state);
  set('m-pc-zip', ct.zip);
  set('m-pc-notes', ct.notes);
  var custRec = (DB.customers||[]).find(function(c){ return c.id===customerId; });
  var dchk = document.getElementById('m-pc-isdefault'); if (dchk) dchk.checked = !!(custRec && custRec.defaultContactId===ct.id);
  // Update button label
  var btn = container.querySelector('.btn-primary');
  if (btn) btn.textContent = '💾 Update Contact';
  // Store edit ID
  if (section) section.dataset.editContactId = contactId;
  var nameEl = document.getElementById('m-pc-name');
  if (nameEl) nameEl.focus();
}

async function _deleteInlineContact(contactId) {
  if (typeof hasPermission === 'function' && !hasPermission('cust.delete')) {
    showToast('Your role is not permitted to delete contacts.', 'error', 5000);
    return;
  }
  if (!(await showConfirm('Remove this contact?\n\nIt is hidden and can be restored by an owner or manager.', { title:'Remove contact', okLabel:'Remove', danger:true }))) return;   // r368: in-app dialog
  var isReal = String(contactId).length > 10;
  if (isReal) {
    if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
    if (!DB.deletedIds.contacts) DB.deletedIds.contacts = [];
    if (DB.deletedIds.contacts.indexOf(contactId) < 0) DB.deletedIds.contacts.push(contactId);
  }
  DB.contacts = (DB.contacts||[]).filter(function(c){ return c.id !== contactId; });
  saveDB();
  if (_sb && _currentUser && isReal) {
    // Previously this removed the contact only locally, so it returned on the next
    // cloud pull. Route it through the authorized soft-delete like every other path.
    _sb.rpc('soft_delete_contact', { p_id: contactId }).then(function(r){
      if (r && r.error) console.warn('[Delete] soft_delete_contact (inline):', r.error.message);
      if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 300);
    });
  }
  var section = document.getElementById('m-c-primary-contact-section');
  var custId  = section ? (section.dataset.custId||'') : '';
  var custName= section ? (section.dataset.custName||'') : '';
  showToast('Contact removed','success');
  _renderContactSection('edit', custId, custName);
}

function newCustomer() {
  document.getElementById('modal-cust-title').textContent='New Customer';
  _custFieldIds().forEach(function(id){var el=document.getElementById(id);if(el)el.value='';});
  var sel=document.getElementById('m-cterms'); if(sel) sel.value='Due on Receipt';
  var _taxEl=document.getElementById('m-ctax-taxable'); if(_taxEl) _taxEl.checked=true;
  _custBillLoad(null);   // r430
  _renderContactSection('new', '', '');
  if (typeof coMountPicker === 'function') coMountPicker('m-cco-wrap', 'm-cco', coMine().home);   // r373: defaults to the person's home company
  var _asgW = document.getElementById('m-casg-wrap'); if (_asgW) _asgW.innerHTML = '';   // r376: a new customer is assigned to its creator silently (rule 62)
  window._newCustReturnToQuote = false;   // r644: only createCustomerFromQuote sets it (after this)
  openModal('modal-customer');
}
// Launched from the quote's customer dropdown (✏️ Edit): opens the customer editor and
// remembers to refresh the open quote's customer fields when it's saved.
var _editCustReturnToQuote = null;
function editCustomerFromQuote(id) {
  if (typeof closeCustomerDropdown === 'function') closeCustomerDropdown();
  _editCustReturnToQuote = id;
  editCustomer(id);
}
// ── r339: JOB SITE ADDRESS ─────────────────────────────────────────────────────────────────────────────
// The quote's address (qq-ad / qq-city / qq-state / qq-zip) is the JOB SITE — often not the customer's address.
// One fill rule for every path that used to copy the customer/contact address in: fill only while the job site is
// EMPTY or was itself AUTO-filled (data-auto="1"). Anything the user typed is never overwritten. Before r339,
// picking a contact or editing the customer from the quote always overwrote it (Joe 2026-12-03: "it reverted").
var _QQ_SITE_IDS = ['qq-ad','qq-city','qq-state','qq-zip'];
function _qqSiteEls(){ return _QQ_SITE_IDS.map(function(id){ return document.getElementById(id); }); }
function _qqSiteEmpty(){ return _qqSiteEls().every(function(el){ return !el || !String(el.value||'').trim(); }); }
function _qqSiteIsAuto(){ var a=document.getElementById('qq-ad'); return !!(a && a.getAttribute('data-auto')==='1'); }
function _qqSiteSetAuto(on){ _qqSiteEls().forEach(function(el){ if(!el) return; if(on) el.setAttribute('data-auto','1'); else el.removeAttribute('data-auto'); }); }
// src = {street, city, state, zip}. force=true only for the explicit "Use customer's address" button.
function _qqSiteFill(src, force){
  if (!src) return false;
  if (!force && !_qqSiteEmpty() && !_qqSiteIsAuto()) return false;   // typed by the user → leave it
  var v=[src.street||'', src.city||'', src.state||'', src.zip||''];
  if (!force && !v.some(function(x){ return String(x).trim(); })) return false;
  _qqSiteEls().forEach(function(el,i){ if(el) el.value=v[i]; });
  _qqSiteSetAuto(true);
  _qqSiteHint();
  return true;
}
function _qqSiteTyped(){ _qqSiteSetAuto(false); _qqSiteHint(); if (typeof _siteUnlinkOnType==='function') _siteUnlinkOnType('qq-site-id','qq-site-pick'); }   // r341: typed address unlinks a saved site
// A saved quote's job site counts as typed (it was saved on purpose), unless it is empty.
function _qqSiteMarkLoaded(){ _qqSiteSetAuto(false); _qqSiteHint(); }
function _qqCustAddrParts(c){
  if (!c) return null;
  return { street: c.street || c.address || '', city: c.city||'', state: c.state||'', zip: c.zip||'' };   // same as the old fill
}
function _qqSiteHint(){
  var h=document.getElementById('qq-site-hint'); if(!h) return;
  h.textContent = _qqSiteEmpty() ? 'Not set — the email and proposal will show no job site.'
               : (_qqSiteIsAuto() ? 'Filled from the customer/contact — type over it if the work is somewhere else.' : '');
}
function qqUseCustomerAddress(){
  var cid=(document.getElementById('qq-customer-id')||{}).value||'';
  var c=cid ? (DB.customers||[]).find(function(x){ return x.id===cid; }) : null;
  if (!c){ showToast('Pick the customer first','warning'); return; }
  var p=_qqCustAddrParts(c);
  if (!p.street && !p.city && !p.zip){ showToast('This customer has no address on file','warning'); return; }
  _qqSiteFill(p, true);
  if (typeof _woRtfDirty==='function') { try{ _woRtfDirty(); }catch(e){} }
  showToast('Job site set to the customer’s address','success');
}
// ONE reader for every output (email, proposal, portal, convert-to-WO). Uses the stored parts (they round-trip
// through the cloud as site_address/site_city/site_state/site_zip); the old combined `ad` is only a fallback —
// it is NOT stored in the cloud, which is why the email lost its Location line after a sync (r339).
function quoteSiteAddress(q){
  if (!q) return '';
  var st=(q.adStreet||'').trim(), ci=(q.adCity||'').trim(), sa=(q.adState||'').trim(), z=(q.adZip||'').trim();
  if (st||ci||sa||z){
    var cityLine = ci && sa ? ci+', '+sa : (ci||sa);
    if (st && ci && st.toLowerCase() === ci.toLowerCase()) st = '';   // r448: "Wilmington Wilmington" — street holding the city shows once
    return [st, cityLine, z].filter(Boolean).join(' ');
  }
  return (q.ad||'').trim();
}
// After a customer is saved, pull the latest values back onto the quote that's open on it.
function refreshQuoteCustomerFields(custId) {
  var cidEl = document.getElementById('qq-customer-id');
  if (!cidEl || cidEl.value !== custId) return;   // the open quote isn't on this customer
  var c = (DB.customers||[]).find(function(x){ return x.id === custId; });
  if (!c) return;
  function sv(eid, v){ var el=document.getElementById(eid); if(el) el.value=(v==null?'':v); }
  sv('qq-cn', c.name);
  sv('qq-ph', c.phone);
  sv('qq-em', c.email);
  // r339: the job site is filled only while empty/auto-filled (a contact with an address takes priority below).
  var _ctIdNow=(document.getElementById('qq-contact-id')||{}).value||'';
  var _ctNow=_ctIdNow ? (DB.contacts||[]).find(function(x){ return x.id===_ctIdNow; }) : null;
  if (!(_ctNow && (_ctNow.street||_ctNow.city))) _qqSiteFill(_qqCustAddrParts(c));
  if (typeof qqSitesRefresh==='function') qqSitesRefresh();   // r341
  if (c.defaultTerms) sv('qq-pt', c.defaultTerms);
  // r71: cascade the customer's default tax rate onto the quote. Tax-exempt wins (→ 0); else the
  // customer's default rate if set; else leave the company-default seed. The qq-tx field stays editable.
  (function(){ var _tx=document.getElementById('qq-tx'); if(!_tx) return;
    if (c.taxExempt) _tx.value='0'; else if (c.defaultTaxRate!=null) _tx.value=c.defaultTaxRate; })();
  // If a contact is selected, re-apply it on TOP of the customer values — the contact's
  // name, title, phone, email and address take priority on a quote (same as selecting the
  // contact). This is what makes an edited contact's PHONE/EMAIL actually show on the quote;
  // the old version only refreshed the contact name and left the customer phone in place.
  var ctIdEl = document.getElementById('qq-contact-id');
  var ctId = ctIdEl ? ctIdEl.value : '';
  var ct = ctId ? (DB.contacts||[]).find(function(x){ return x.id === ctId; }) : null;
  if (ct && typeof selectContact === 'function') {
    selectContact(ct.id);
  }
  if (typeof setQQDirty === 'function') setQQDirty(true, 'customer edited from quote');
  if (typeof showToast === 'function') showToast('Quote updated with the latest customer/contact info', 'success');
}
function editCustomer(id) {
  const c = DB.customers.find(function(x){return x.id==id});
  if(!c) return;
  document.getElementById('modal-cust-title').textContent='Edit Customer';
  function sv(eid,v){const el=document.getElementById(eid);if(el)el.value=v||'';}
  sv('m-cname',c.name); sv('m-cphone',c.phone); sv('m-cemail',c.email);
  sv('m-cinvoicing-contact',c.invoicingContact); sv('m-cinvoicing-email',c.invoicingEmail);
  var _pmEl=document.getElementById('m-cparts-markup'); if(_pmEl) _pmEl.value=(c.partsMarkupPct!=null?c.partsMarkupPct:'');
  sv('m-cstreet',c.street||(c.address&&!c.city?c.address:'')); sv('m-ccity',c.city||''); sv('m-cstate',c.state||''); sv('m-czip',c.zip||'');
  _custBillLoad(c);   // r430
  sv('m-cnotes',c.notes); sv('m-cid',c.id); sv('m-caccount',c.accountNumber||'');
  var sel=document.getElementById('m-cterms'); if(sel) sel.value=c.defaultTerms||'Due on Receipt';
  var taxEl=document.getElementById(c.taxExempt?'m-ctax-exempt':'m-ctax-taxable'); if(taxEl) taxEl.checked=true;
  var _txrEl=document.getElementById('m-ctax-rate'); if(_txrEl) _txrEl.value=(c.defaultTaxRate!=null?c.defaultTaxRate:'');
  var htEl=document.getElementById('m-c-hotnote-tech');   if(htEl) htEl.value=c.hotNoteTech||'';
  var hoEl=document.getElementById('m-c-hotnote-office'); if(hoEl) hoEl.value=c.hotNoteOffice||'';
  var scopes = c.officeAlertScope || {quotes:true,workorders:true,invoices:false,customers:false,dispatch:false};
  ['quotes','workorders','invoices','customers','dispatch'].forEach(function(k){
    var cb=document.getElementById('m-calert-'+k); if(cb) cb.checked=!!scopes[k];
  });
  _renderContactSection('edit', c.id, c.name);
  // r522 (Joe 12/17): only an owner moves a customer to the other company (cust.move_company, central matrix; the database
  // enforces the same). Moving it changes only what is made from now on — existing work orders and invoices stay as made.
  if (typeof hasPermission === 'function' && hasPermission('cust.move_company')) {
    if (typeof coMountPicker === 'function') coMountPicker('m-cco-wrap', 'm-cco', c.ownerCo || coMine().home);   // r373
  } else {
    var _ccw = document.getElementById('m-cco-wrap');
    if (_ccw) _ccw.innerHTML = (c.ownerCo && typeof coMine === 'function' && coMine().multi)
      ? '<span style="font-size:12px;font-weight:700;color:#455a64">Company: '+escHtml(typeof coShortName === 'function' ? coShortName(c.ownerCo) : c.ownerCo)+'</span>' : '';
  }
  custMountAssign(c);   // r376
  openModal('modal-customer');
}
// r376 (rule 70): "Assigned to" on the customer form. People with cust.reassign get a picker of active people (no
// "Unassigned" — Joe 2026-12-05: a customer always belongs to a person); everyone else sees the name read-only.
function custMountAssign(c){
  var w = document.getElementById('m-casg-wrap'); if (!w) return;
  function draw(){
    var cur = (c && c.assignedTo) || '';
    var lbl = '<span style="font-size:12px;font-weight:700;color:#455a64;white-space:nowrap">Assigned to</span> ';
    if (!(typeof coCanReassign==='function' && coCanReassign())) {
      var nm = cur && typeof coPersonName==='function' ? coPersonName(cur) : '';
      w.innerHTML = cur ? '<div>'+lbl+'<span style="font-size:13px;color:#37474f">'+escHtml(nm || 'Someone')+'</span></div>' : '';
      return;
    }
    var people = (typeof _CO_PEOPLE !== 'undefined' && _CO_PEOPLE) || [];
    w.innerHTML = '<label style="display:inline-flex;align-items:center;gap:6px">'+lbl+
      '<select id="m-casg" style="width:auto;min-width:180px;display:inline-block;padding:6px 8px;border:1px solid #cfd8dc;border-radius:6px;font-size:13px">'+
      (cur ? '' : '<option value="" selected disabled>— not assigned yet —</option>')+
      people.map(function(p){ return '<option value="'+escHtml(p.id)+'"'+(p.id===cur?' selected':'')+'>'+escHtml(p.full_name||'')+'</option>'; }).join('')+
      '</select></label>';
  }
  draw();
  if (typeof coLoadPeople==='function' && !_CO_PEOPLE) coLoadPeople().then(function(p){ if (p && p.length) draw(); });
}
async function _allocCustomerNumber(){
  var mx = 0;
  (DB.customers||[]).forEach(function(c){ var n = parseInt(c.accountNumber,10); if (!isNaN(n) && n>mx) mx=n; });
  try { if (typeof allocNumber==='function'){ var r = await allocNumber('customer', mx); if (r) return String(r); } } catch(e){}
  return '';
}
function _buildCustomerData(id) {
  function gv(eid){var el=document.getElementById(eid); return el?el.value.trim():'';}
  // r221: build ON TOP OF the existing record so fields that AREN'T on the form survive a save — most
  // importantly defaultContactId (the primary contact, set by the picker, not a form field), plus
  // moduleAlerts / createdAt / createdBy. Before this, saveCustomer did DB.customers[idx]=_buildCustomerData(id),
  // REPLACING the record with only the rebuilt fields — so picking a primary then hitting Save reverted it.
  var _existing = id ? (DB.customers||[]).find(function(c){ return String(c.id)==String(id); }) : null;
  var street=gv('m-cstreet'), city=gv('m-ccity'), state=gv('m-cstate').toUpperCase(), zip=gv('m-czip');
  var addrParts=[street, city&&state?city+', '+state:(city||state), zip].filter(Boolean);
  return Object.assign({}, _existing||{}, {
    id:           id || (typeof makeUUID==='function' ? makeUUID() : 'cust-'+Date.now()),
    name:         gv('m-cname'),
    phone:        gv('m-cphone'),
    email:        gv('m-cemail'),
    street:       street,
    city:         city,
    state:        state,
    zip:          zip,
    address:      addrParts.join(' '),
    defaultTerms:  (document.getElementById('m-cterms')||{}).value||'Due on Receipt',
    taxExempt:     document.getElementById('m-ctax-exempt') ? !!document.getElementById('m-ctax-exempt').checked : false,
    notes:         gv('m-cnotes'),
    hotNoteTech:      (document.getElementById('m-c-hotnote-tech')||{}).value||'',
    hotNoteOffice:    (document.getElementById('m-c-hotnote-office')||{}).value||'',
    invoicingContact: gv('m-cinvoicing-contact'),
    invoicingEmail:   gv('m-cinvoicing-email'),
    billTo:           _custBillRead(),   // r430: null = same as the customer address
    accountNumber:    gv('m-caccount'),
    partsMarkupPct:   (function(){ var v=gv('m-cparts-markup'); return (v!=='' && !isNaN(parseFloat(v))) ? parseFloat(v) : null; })(),
    defaultTaxRate:   (function(){ var v=gv('m-ctax-rate'); return (v!=='' && !isNaN(parseFloat(v))) ? parseFloat(v) : null; })(),
    officeAlertScope: {
      quotes:      !!((document.getElementById('m-calert-quotes')||{}).checked),
      workorders:  !!((document.getElementById('m-calert-workorders')||{}).checked),
      invoices:    !!((document.getElementById('m-calert-invoices')||{}).checked),
      customers:   !!((document.getElementById('m-calert-customers')||{}).checked),
      dispatch:    !!((document.getElementById('m-calert-dispatch')||{}).checked),
    },
    // r373: the Company choice (multi-company people only). Nobody else sends a company here: an existing customer keeps
    // its own, a brand-new one is stamped with the person's home company by coStamp when it is sent.
    ownerCo:      ((typeof coPickerVal === 'function') && coPickerVal('m-cco')) || (_existing && _existing.ownerCo) || null,
    // r376: the Assigned-to choice (people with cust.reassign only); otherwise the saved person. Never back to nobody.
    assignedTo:   ((typeof coPickerVal === 'function') && coPickerVal('m-casg')) || (_existing && _existing.assignedTo) || null,
    updatedAt:    new Date().toISOString()   // r26: stamp every edit for last-writer-wins sync
  });
}
function _savePrimaryContact(customerId, customerName, noPush) {   // r735: noPush = the customer isn't in the cloud yet
  var name = ((document.getElementById('m-pc-name')||{}).value||'').trim();
  if (!name) return; // blank = skip
  var gv = function(id){ return ((document.getElementById(id)||{}).value||'').trim(); };
  var ph = function(id){ var v=gv(id); return (typeof formatPhone==='function') ? formatPhone(v) : v; };
  var contact = {
    id:          typeof makeUUID==='function' ? makeUUID() : 'ct-'+Date.now(),
    name:        name,
    company:     customerName || '',
    phone:       ph('m-pc-phone'),
    phoneType:   gv('m-pc-phtype'),
    phone2:      ph('m-pc-phone2'),
    phone2Type:  gv('m-pc-ph2type'),
    email:       gv('m-pc-email').toLowerCase(),
    role:        gv('m-pc-role'),
    title:       gv('m-pc-role'),
    contactType: gv('m-pc-type'),
    contactPref: gv('m-pc-pref'),
    street:      gv('m-pc-street'),
    city:        gv('m-pc-city'),
    state:       gv('m-pc-state').toUpperCase(),
    zip:         gv('m-pc-zip'),
    notes:       gv('m-pc-notes'),
    customerId:  customerId
  };
  if (!DB.contacts) DB.contacts = [];
  DB.contacts.push(contact);
  if (!noPush && typeof _pushContactToCloud === 'function') _pushContactToCloud(contact);   // r735: sent only after its customer (the sync sends it later otherwise)
  if ((document.getElementById('m-pc-isdefault')||{}).checked) {
    var custRec = (DB.customers||[]).find(function(c){ return c.id===customerId; });
    if (custRec) custRec.defaultContactId = contact.id;
  }
}

async function saveCustomer() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('cust.edit')) { showToast('You do not have permission to add or edit customers','error'); return; }
  const id = document.getElementById('m-cid').value;
  const name = (document.getElementById('m-cname')||{}).value||'';
  if (!name.trim()) { showToast('Customer name required','error'); return; }
  if (typeof probidCheckContactFields==='function' && !probidCheckContactFields('modal-customer')) return;
  // Duplicate detection — block exact name match on NEW customers only
  if (!id) {
    var normalizedNew = name.trim().toLowerCase();
    var duplicate = (DB.customers||[]).find(function(c){
      return c.name && c.name.trim().toLowerCase() === normalizedNew;
    });
    if (duplicate) {
      showToast('A customer named "'+duplicate.name+'" already exists. Edit the existing record instead.','error',5000);
      return;
    }
  }
  var _custPrevAsg = id ? (((DB.customers||[]).find(function(c){return String(c.id)===String(id);})||{}).assignedTo || null) : undefined;   // r376
  const data = _buildCustomerData(id);
  if (!id && !data.accountNumber) { try { data.accountNumber = await _allocCustomerNumber(); } catch(e){} }
  if (id) { const idx=DB.customers.findIndex(function(c){return c.id==id}); if(idx>=0) DB.customers[idx]=data; else DB.customers.push(data); }
  else { DB.customers.push(data); }
  // r735: wait for the cloud — a customer is "saved" only when the database has it; its primary contact goes after it
  var _cRes = (typeof _pushCustomerToCloud === 'function') ? await _pushCustomerToCloud(data) : { ok:true };
  var _cOk = !!(_cRes && _cRes.ok);
  if (!id) _savePrimaryContact(data.id, data.name, !_cOk);
  if (id && _custPrevAsg !== undefined && data.assignedTo && data.assignedTo !== _custPrevAsg && typeof auditLog === 'function') {   // r376: audit a hand-over
    try { auditLog('customer_reassigned','customer',id,{ old:{ id:_custPrevAsg, name:coPersonName(_custPrevAsg)||null }, new:{ id:data.assignedTo, name:coPersonName(data.assignedTo)||null }, note:'Customer "'+data.name+'" reassigned from '+(coPersonName(_custPrevAsg)||'nobody')+' to '+(coPersonName(data.assignedTo)||data.assignedTo) }); } catch(e){}   // r377: old/new/note are the fields auditLog keeps
  }
  saveDB(); closeModal('modal-customer'); renderCustomers();
  // r222: if this customer's profile is open behind the modal, refresh it so the edit (e.g. a changed
  // primary contact) shows right away instead of only after a hard refresh.
  if (typeof _refreshOpenCustomerProfile === 'function') _refreshOpenCustomerProfile(id);
  if (_cOk) showToast('"'+name+'" saved','success');
  else showToast('"'+name+'" is NOT SAVED to the cloud yet' + (typeof _pushErrPlain === 'function' && _cRes && _cRes.error ? ' — ' + _pushErrPlain('x: ' + (_cRes.error.message || _cRes.error)).replace(/^x \(|\)$/g, '') : '') + '. It is kept on this device and will keep retrying. It can\'t be used on a quote or work order until it saves.', 'error', 12000);   // r735
  // If this edit was launched from a quote's customer dropdown, push the new values back
  // onto that open quote so its customer fields stay in step.
  if (_editCustReturnToQuote && _editCustReturnToQuote === id) {
    try { refreshQuoteCustomerFields(id); } catch (e) {}
  }
  _editCustReturnToQuote = null;
  // r644: a NEW customer made from the quote's "Create new customer" is picked on that quote
  if (!id && _cOk && window._newCustReturnToQuote && typeof selectCustomer === 'function') {   // r735: never pick an unsaved customer
    try { selectCustomer(data.id); } catch (e) {}
  }
  window._newCustReturnToQuote = false;
  // If this edit was launched from a work order's customer dropdown (✏️ Edit), refresh the
  // open WO too. refreshWOCustomerFields guards on the WO being open on this customer.
  if (window._editCustReturnToWO && window._editCustReturnToWO === id && typeof refreshWOCustomerFields === 'function') {
    try { refreshWOCustomerFields(id); } catch (e) {}
  }
  window._editCustReturnToWO = null;
}
async function saveCustomerAndAnother() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('cust.edit')) { showToast('You do not have permission to add or edit customers','error'); return; }
  const id = document.getElementById('m-cid').value;
  const name = (document.getElementById('m-cname')||{}).value||'';
  if (!name.trim()) { showToast('Customer name required','error'); return; }
  // Duplicate detection — same as saveCustomer — block on NEW customers only
  if (!id) {
    var normalizedNew = name.trim().toLowerCase();
    var duplicate = (DB.customers||[]).find(function(c){
      return c.name && c.name.trim().toLowerCase() === normalizedNew;
    });
    if (duplicate) {
      showToast('A customer named "'+duplicate.name+'" already exists. Edit the existing record instead.','error',5000);
      return;
    }
  }
  const data = _buildCustomerData(id);
  if (!id && !data.accountNumber) { try { data.accountNumber = await _allocCustomerNumber(); } catch(e){} }
  if (id) { const idx=DB.customers.findIndex(function(c){return c.id==id}); if(idx>=0) DB.customers[idx]=data; else DB.customers.push(data); }
  else { DB.customers.push(data); }
  var _cRes2 = (typeof _pushCustomerToCloud === 'function') ? await _pushCustomerToCloud(data) : { ok:true };   // r735: wait for the cloud
  if (!id) _savePrimaryContact(data.id, data.name, !(_cRes2 && _cRes2.ok));
  if (!(_cRes2 && _cRes2.ok)) showToast('"'+name+'" is NOT SAVED to the cloud yet — kept on this device and retrying. It can\'t be used on a quote or work order until it saves.', 'error', 12000);
  window._newCustReturnToQuote = false;   // r644: "Save + Add Another" doesn't pick anything on a quote
  saveDB(); renderCustomers();
  _renderContactSection('new', '', '');
  _custFieldIds().forEach(function(fid){var el=document.getElementById(fid);if(el)el.value='';});
  var sel=document.getElementById('m-cterms'); if(sel) sel.value='Due on Receipt'; var _taxEl=document.getElementById('m-ctax-taxable'); if(_taxEl) _taxEl.checked=true;
  const titleEl=document.getElementById('modal-cust-title'); if(titleEl) titleEl.textContent='New Customer';
  var _asgW2=document.getElementById('m-casg-wrap'); if(_asgW2) _asgW2.innerHTML='';   // r376: the next customer is new — assigned to its creator, not the previous customer's person
  if (typeof coMountPicker === 'function') coMountPicker('m-cco-wrap', 'm-cco', coMine().home);   // r376: and starts at the home company again
  const nameEl=document.getElementById('m-cname'); if(nameEl) nameEl.focus();
  showToast('"'+name+'" saved — ready for next customer','success');
}
async function delCustomer(id) {
  // UI-layer authorization; the database (soft_delete_customer RPC) is the real lock.
  if (typeof hasPermission === 'function' && !hasPermission('cust.delete')) {
    showToast('Your role is not permitted to delete customers.', 'error', 5000);
    return;
  }
  if (!(await showConfirm('Delete customer?\n\nIt is hidden and can be restored by an owner or manager.', { title:'Delete customer', okLabel:'Delete', danger:true }))) return;   // r368: in-app dialog
  var isReal = String(id).length > 10;
  if (isReal) {
    if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
    if (!DB.deletedIds.customers) DB.deletedIds.customers = [];
    if (DB.deletedIds.customers.indexOf(id) < 0) DB.deletedIds.customers.push(id);
  }
  DB.customers = DB.customers.filter(function(c){ return c.id != id; });
  saveDB();
  if (_sb && _currentUser && isReal) {
    // Authorized soft delete: role check + audit, atomic, server-side. On error the
    // tombstone is kept and pushAllToCloud retries (also covers offline).
    _sb.rpc('soft_delete_customer', { p_id: id }).then(function(r){
      if (r && r.error) { console.warn('[Delete] soft_delete_customer:', r.error.message); showToast('Cloud delete pending ('+r.error.message+') — will retry on next sync.', 'error', 6000); }
      if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 300);
    });
  }
  renderCustomers();
  showToast('Customer deleted (recoverable)','info');
}

// ---- RENDER CONTACTS ----
function renderContacts() {
  var search = (document.getElementById('cont-search')||{}).value||'';
  var sort   = (document.getElementById('cont-sort')||{}).value||'name-asc';
  var filter = (document.getElementById('cont-filter')||{}).value||'';
  var sl     = search.toLowerCase();

  // Reset to page 1 whenever the search/sort/filter changes (page persists otherwise)
  var _key = sl+'|'+sort+'|'+filter;
  if (_key !== _contKey) { _contPage = 1; _contKey = _key; }

  // Lookup maps built ONCE (were an O(contacts × customers) find + an
  // O(contacts × quotes) scan per row before).
  var _custById = {};
  (DB.customers||[]).forEach(function(x){ _custById[x.id] = x; });
  var _lastQByContact = {};
  (DB.quotes||[]).forEach(function(q){
    if (!q.contactId) return;
    var prev = _lastQByContact[q.contactId];
    if (!prev || (q.dt||'') > (prev.dt||'')) _lastQByContact[q.contactId] = q;
  });

  var contacts = DB.contacts.slice();

  // Summary
  var linked    = contacts.filter(function(c){ return c.customerId; }).length;
  // Normalize contactType — handle both old short values and new full string values
  function normType(t) {
    if (!t) return '';
    var tl = t.toLowerCase();
    if (tl==='decision' || tl.includes('decision maker')) return 'decision';
    if (tl==='billing'  || tl.includes('billing'))        return 'billing';
    if (tl==='site'     || tl.includes('site'))           return 'site';
    if (tl==='technical'|| tl.includes('technical'))      return 'technical';
    return tl;
  }

  var decisions = contacts.filter(function(c){ return normType(c.contactType)==='decision'; }).length;
  var noEmail   = contacts.filter(function(c){ return !c.email; }).length;
  function setS(id,v){ var el=document.getElementById(id); if(el) el.textContent=v; }
  setS('ct-total',    contacts.length);
  setS('ct-linked',   linked);
  setS('ct-decision', decisions);
  setS('ct-no-email', noEmail);

  // Search
  // Search — matches name, company, phone, email OR role, RANKED by where the match
  // is: name beats company beats other fields. Tiers:
  //   0 name starts-with · 1 name contains · 2 company starts-with · 3 company contains
  //   · 4 matched only in phone/email/role. _mfield = matched field when name+company miss.
  if (sl) contacts = contacts.filter(function(c){
    var n = (c.name||'').toLowerCase(), na = n.indexOf(sl);
    if (na === 0) { c._mrank = 0; c._mfield = ''; return true; }
    if (na >  0) { c._mrank = 1; c._mfield = ''; return true; }
    var co = (c.company||'').toLowerCase(), ca = co.indexOf(sl);
    if (ca === 0) { c._mrank = 2; c._mfield = ''; return true; }
    if (ca >  0) { c._mrank = 3; c._mfield = ''; return true; }
    if ((c.phone||'').toLowerCase().includes(sl)) { c._mrank = 4; c._mfield = 'phone'; return true; }
    if ((c.email||'').toLowerCase().includes(sl)) { c._mrank = 4; c._mfield = 'email'; return true; }
    if ((c.role||'').toLowerCase().includes(sl))  { c._mrank = 4; c._mfield = 'role';  return true; }
    return false;
  });

  // Filter
  if (filter==='decision')  contacts=contacts.filter(function(c){ return normType(c.contactType)==='decision'; });
  if (filter==='billing')   contacts=contacts.filter(function(c){ return normType(c.contactType)==='billing'; });
  if (filter==='site')      contacts=contacts.filter(function(c){ return normType(c.contactType)==='site'; });
  if (filter==='no-email')  contacts=contacts.filter(function(c){ return !c.email; });
  if (filter==='no-phone')  contacts=contacts.filter(function(c){ return !c.phone; });
  if (filter==='unlinked')  contacts=contacts.filter(function(c){ return !c.customerId; });

  // Sort — best matches first when searching, then the chosen sort
  function _contCmp(a,b){
    if (sort==='name-asc')  return (a.name||'').localeCompare(b.name||'');
    if (sort==='name-desc') return (b.name||'').localeCompare(a.name||'');
    if (sort==='company')      return _sblCmp(a.company, b.company, true, false);
    if (sort==='company-desc') return _sblCmp(a.company, b.company, false, false);
    if (sort==='phone-asc')    return _sblCmp(a.phone, b.phone, true, true);
    if (sort==='phone-desc')   return _sblCmp(a.phone, b.phone, false, true);
    if (sort==='email-asc')    return _sblCmp(a.email, b.email, true, false);
    if (sort==='email-desc')   return _sblCmp(a.email, b.email, false, false);
    if (sort==='type-asc')     return _sblCmp(normType(a.contactType), normType(b.contactType), true, false);
    if (sort==='type-desc')    return _sblCmp(normType(a.contactType), normType(b.contactType), false, false);
    if (sort==='recent')    return (b.createdAt||'').localeCompare(a.createdAt||'');
    return (a.name||'').localeCompare(b.name||'');
  }
  contacts.sort(function(a,b){
    if (sl) { var r=(a._mrank||0)-(b._mrank||0); if (r) return r; }
    return _contCmp(a,b);
  });

  var el = document.getElementById('cont-tbl');
  if (!el) return;

  if (!contacts.length) {
    el.innerHTML='<div style="padding:40px;text-align:center;color:#90a4ae">'+
      (search||filter?'No contacts match your search.':'No contacts yet. Click + New Contact to add one.')+
    '</div>';
    return;
  }

  var typeLabels = {decision:'⭐ Decision Maker',billing:'💳 Billing',site:'📍 Site',technical:'🔧 Technical'};
  var prefIcons  = {phone:'📞',text:'💬',email:'✉️'};

  function _contInd(aKey,dKey){ return sort===aKey?' ▲':sort===dKey?' ▼':' ⇅'; }
  var header = '<div class="cont-col-header">'+
    '<span style="cursor:pointer" onclick="setContSort(\''+(sort==='name-asc'?'name-desc':'name-asc')+'\')">Contact'+_contInd('name-asc','name-desc')+'</span>'+
    '<span style="cursor:pointer" onclick="setContSort(\''+(sort==='company'?'company-desc':'company')+'\')">Company'+_contInd('company','company-desc')+'</span>'+
    '<span style="cursor:pointer" onclick="setContSort(\''+(sort==='phone-asc'?'phone-desc':'phone-asc')+'\')">Phone'+_contInd('phone-asc','phone-desc')+'</span>'+
    '<span style="cursor:pointer" onclick="setContSort(\''+(sort==='email-asc'?'email-desc':'email-asc')+'\')">Email'+_contInd('email-asc','email-desc')+'</span>'+
    '<span style="cursor:pointer" onclick="setContSort(\''+(sort==='type-asc'?'type-desc':'type-asc')+'\')">Type / Role'+_contInd('type-asc','type-desc')+'</span>'+
    '<span>Actions</span>'+
  '</div>';

  // Pagination — render one page of rows, not all at once.
  var _total = contacts.length;
  var _pages = Math.max(1, Math.ceil(_total / LIST_PAGE_SIZE));
  if (_contPage > _pages) _contPage = _pages;
  if (_contPage < 1) _contPage = 1;
  var _start = (_contPage - 1) * LIST_PAGE_SIZE;
  var _pageItems = contacts.slice(_start, _start + LIST_PAGE_SIZE);

  var rows = _pageItems.map(function(c){
    // Find linked customer (O(1) map lookup)
    var cust = c.customerId ? _custById[c.customerId] : null;
    var custName = cust ? cust.name : (c.company||'');

    // Last quote involving this contact (precomputed)
    var lastQ = _lastQByContact[c.id];

    var phoneHtml = c.phone
      ? '<a href="tel:'+escHtml(c.phone)+'" class="cust-phone-link">'+escHtml(c.phone)+(c.phoneType?'<span style="color:#90a4ae;font-size:10px"> ('+escHtml(c.phoneType)+')</span>':'')+'</a>'+
        (c.phone2?'<br><a href="tel:'+escHtml(c.phone2)+'" class="cust-phone-link">'+escHtml(c.phone2)+(c.phone2Type?'<span style="color:#90a4ae;font-size:10px"> ('+escHtml(c.phone2Type)+')</span>':'')+'</a>':'')
      : '<span style="color:#d0d0d0;font-size:12px">—</span>';

    var emailHtml = c.email
      ? '<a href="mailto:'+escHtml(c.email)+'" class="cust-phone-link" style="color:#546e7a;font-size:12px">'+escHtml(c.email)+'</a>'
      : '<span style="color:#ffb74d;font-size:11px;font-weight:700">⚠ No email</span>';

    var companyHtml = cust
      ? '<a href="#" class="cont-company-link" onclick="openCustomerProfile(\''+cust.id+'\');return false">'+escHtml(custName)+'</a>'
      : (custName?'<span style="font-size:13px;color:#546e7a">'+escHtml(custName)+'</span>':'<span style="color:#d0d0d0;font-size:12px">—</span>');

    var typeBadge = c.contactType && typeLabels[normType(c.contactType)]
      ? '<span class="cont-type-badge '+normType(c.contactType)+'">'+typeLabels[normType(c.contactType)]+'</span>'
      : '';
    var roleTxt = c.role||c.title||'';

    var prefHtml = c.contactPref ? '<span style="font-size:10px;color:#90a4ae;margin-left:4px">'+( prefIcons[c.contactPref]||'')+' Prefers '+c.contactPref+'</span>' : '';

    var newQuoteUrl = 'javascript:void(0)';

    return '<div class="cont-card">'+
      // Name + last activity
      '<div>'+
        '<div class="cont-name">'+escHtml(c.name||'')+'</div>'+
        ((sl&&c._mfield)?'<div class="cust-match-hint">🔎 matched in '+c._mfield+'</div>':'')+
        (lastQ?'<div class="cont-sub">Last quote: '+escHtml(lastQ.dt||'')+'</div>':'')+
        (c.notes?(function(){var _t=(typeof stripHtmlToText==='function'?stripHtmlToText(c.notes):c.notes);return '<div class="cont-sub" style="font-style:italic">'+escHtml(_t.slice(0,60))+(_t.length>60?'…':'')+'</div>';})():'')+
      '</div>'+
      // Company (clickable)
      '<div>'+companyHtml+'</div>'+
      // Phone
      '<div>'+phoneHtml+'</div>'+
      // Email
      '<div>'+emailHtml+'</div>'+
      // Type + Role
      '<div>'+
        (typeBadge?typeBadge+'<br>':'')+
        (roleTxt?'<span style="font-size:11px;color:#546e7a">'+escHtml(roleTxt)+'</span>':'')+
        prefHtml+
      '</div>'+
      // Quick actions — always show all buttons, gray out when data missing
      '<div class="cont-quick-actions">'+
        (c.phone
          ? '<a href="tel:'+escHtml(c.phone)+'" class="cont-quick-btn" title="Call '+escHtml(c.phone)+'">📞 Call</a>'
          : '<span class="cont-quick-btn cont-quick-disabled" title="No phone on file">📞 Call</span>')+
        (c.email
          ? '<a href="mailto:'+escHtml(c.email)+'" class="cont-quick-btn" title="Email '+escHtml(c.email)+'">✉️ Email</a>'
          : '<span class="cont-quick-btn cont-quick-disabled" title="No email on file">✉️ Email</span>')+
        '<button class="cont-quick-btn" onclick="newQuoteForContact(\''+c.id+'\')" title="New Quote">📋 Quote</button>'+
        '<button class="cont-quick-btn" data-action="editContact" data-id="'+c.id+'" title="Edit">✏ Edit</button>'+
        ((typeof hasPermission!=='function' || hasPermission('cust.delete')) ? '<button class="btn btn-danger btn-sm" data-action="delContact" data-id="'+c.id+'" title="Delete">✕</button>' : '')+
      '</div>'+
    '</div>';
  }).join('');

  el.innerHTML = header + rows + _listPager(_contPage, _pages, _total, _start, _pageItems.length, '_contGoPage');
}

function setContSort(val) {
  var sel = document.getElementById('cont-sort');
  if (sel) sel.value = val;
  renderContacts();
}

function newQuoteForContact(contactId) {
  var c = (DB.contacts||[]).find(function(x){ return x.id===contactId; });
  if (!c) return;
  var cust = c.customerId ? (DB.customers||[]).find(function(x){ return x.id===c.customerId; }) : null;
  goPage('qq');
  setTimeout(function(){
    // r103: this starts a NEW quote — drop any remembered id so the first save creates a fresh
    // record instead of overwriting whatever quote was open before.
    if (typeof _qqClearCurrent==='function') _qqClearCurrent();
    // r454 (rule 67): like a quote started from the customer's profile, a lead, or picking the customer — a new quote
    // started from a CONTACT goes on that customer's company letterhead (prod 12/9: Q-2091 on a DCC customer came out TCSS).
    var _bs = document.getElementById('qq-brand');
    if (cust && cust.ownerCo && _bs && _bs.value !== cust.ownerCo && Array.prototype.some.call(_bs.options, function(o){ return o.value === cust.ownerCo; }) && typeof _applyBrandPickerGate === 'function') {
      _applyBrandPickerGate(cust.ownerCo);
      var _lr = document.getElementById('qq-lr'); if (_lr && typeof companyLaborRate === 'function') _lr.value = companyLaborRate(cust.ownerCo, 'Standard');
    }
    var cnEl  = document.getElementById('qq-cn');
    var cidEl = document.getElementById('qq-customer-id');
    var ctEl  = document.getElementById('qq-contact-name');
    var ctIdEl= document.getElementById('qq-contact-id');
    var ttEl  = document.getElementById('qq-contact-title');
    var phEl  = document.getElementById('qq-ph');
    var emEl  = document.getElementById('qq-em');
    var adEl  = document.getElementById('qq-ad');
    var cyEl  = document.getElementById('qq-city');
    var stEl  = document.getElementById('qq-state');
    var zpEl  = document.getElementById('qq-zip');

    if (cnEl)   cnEl.value   = (cust ? cust.name : c.company)||'';
    if (cidEl)  cidEl.value  = c.customerId||'';
    if (ctEl)   ctEl.value   = c.name||'';
    if (ctIdEl) ctIdEl.value = c.id||'';
    if (ttEl)   ttEl.value   = c.role||c.title||'';
    if (phEl && !phEl.value) phEl.value = c.phone||'';
    if (emEl && !emEl.value) emEl.value = c.email||'';

    if (cust) {
      // r339: one job-site fill rule (only while empty/auto-filled); no hard-coded default state.
      _qqSiteFill({ street: cust.street||cust.address||cust.addr||'', city: cust.city||'', state: cust.state||'', zip: cust.zip||'' });
      // Apply customer defaults: payment terms and tax exempt
      var ptEl2 = document.getElementById('qq-pt');
      if (ptEl2 && cust.defaultTerms) { refreshAllPaymentTermsDropdowns && refreshAllPaymentTermsDropdowns(); ptEl2.value = cust.defaultTerms; }
      var txEl2 = document.getElementById('qq-tx');
      if (txEl2) {
        if (cust.taxExempt) txEl2.value = '0';
        else if (cust.defaultTaxRate != null) txEl2.value = cust.defaultTaxRate;  // r71 customer default tax
      }
    }
    // Do NOT dispatch input events — that triggers draft save which can wipe quote data
  }, 300);
  showToast('New quote for '+(c.name||''), 'info');
}
async function delContact(id) {
  if (typeof hasPermission === 'function' && !hasPermission('cust.delete')) {
    showToast('Your role is not permitted to delete contacts.', 'error', 5000);
    return;
  }
  if (!(await showConfirm('Delete contact?\n\nIt is hidden and can be restored by an owner or manager.', { title:'Delete contact', okLabel:'Delete', danger:true }))) return;   // r368: in-app dialog
  var isReal = String(id).length > 10;
  if (isReal) {
    if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
    if (!DB.deletedIds.contacts) DB.deletedIds.contacts = [];
    if (DB.deletedIds.contacts.indexOf(id) < 0) DB.deletedIds.contacts.push(id);
  }
  DB.contacts = DB.contacts.filter(function(c){return c.id!=id});
  saveDB();
  if (_sb && _currentUser && isReal) {
    _sb.rpc('soft_delete_contact', { p_id: id }).then(function(r){
      if (r && r.error) { console.warn('[Delete] soft_delete_contact:', r.error.message); showToast('Cloud delete pending ('+r.error.message+') — will retry on next sync.', 'error', 6000); }
      if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 300);
    });
  }
  renderContacts();
  showToast('Contact deleted (recoverable)','info');
}
function newJob(){
  if (typeof hasPermission==='function' && !hasPermission('job.create')) { showToast('You do not have permission to create jobs','error'); return; }
  ['m-jname','m-jcust','m-jqnum','m-jnotes','m-jid','m-jassign'].forEach(function(id){const el=document.getElementById(id);if(el)el.value='';});
  const lh=document.getElementById('m-jlh');if(lh)lh.value=0;
  const act=document.getElementById('m-jactual');if(act)act.value=0;
  const st=document.getElementById('m-jstart');if(st)st.value=getTodayISO();
  const stat=document.getElementById('m-jstatus');if(stat)stat.value='Scheduled';
  openModal('modal-job');
}
function editJob(id){
  // r13: Active Jobs rows are Work Orders now. If this id is a WO, open the WO editor
  // (the old path looked up DB.jobs, which is retired/empty, and silently no-op'd).
  if ((DB.workOrders||[]).some(function(w){ return w.id===id; })) {
    if (typeof openWorkOrder==='function') return openWorkOrder(id);
  }
  if (typeof hasPermission==='function' && !hasPermission('job.create')) { showToast('You do not have permission to edit jobs','error'); return; }
  const j=DB.jobs.find(function(x){return x.id==id});
  if(!j)return;
  function sv(eid,v){const el=document.getElementById(eid);if(el)el.value=v!==undefined&&v!==null?v:'';}
  sv('m-jname',j.name);sv('m-jcust',j.customer);sv('m-jqnum',j.qnum||'');
  sv('m-jstatus',j.status||'Scheduled');sv('m-jlh',j.estLaborHours||j.laborHours||0);
  sv('m-jnotes',j.notes);sv('m-jid',j.id);
  // V6 fields
  sv('m-jstart',j.startDate||'');sv('m-jassign',j.assignedTo||'');sv('m-jactual',j.actualLaborHours||0);
  openModal('modal-job');
}
function saveJob(){if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('job.create')) { showToast('You do not have permission to add or edit jobs','error'); return; }
  const id=document.getElementById('m-jid').value;
  const name=document.getElementById('m-jname').value;
  if(!name.trim()){showToast('Job name required.','error'); return;}
  const existing = id ? DB.jobs.find(function(j){return j.id==id;}) : null;
  const data = Object.assign({}, existing||{}, {
    id: id||Date.now().toString(),
    name: name,
    customer: document.getElementById('m-jcust').value,
    qnum: document.getElementById('m-jqnum').value,
    status: document.getElementById('m-jstatus').value,
    estLaborHours: parseFloat(document.getElementById('m-jlh').value)||0,
    laborHours: parseFloat(document.getElementById('m-jlh').value)||0, // legacy
    actualLaborHours: parseFloat(document.getElementById('m-jactual').value)||0,
    startDate: document.getElementById('m-jstart').value||'',
    assignedTo: document.getElementById('m-jassign').value||'',
    notes: document.getElementById('m-jnotes').value
  });
  if(id){const idx=DB.jobs.findIndex(function(j){return j.id==id});if(idx>=0)DB.jobs[idx]=data;else DB.jobs.push(data);}
  else DB.jobs.push(data);
  if (typeof _pushJobToCloud === 'function') _pushJobToCloud(data);
  saveDB();closeModal('modal-job');renderJobs();renderDash();
}
async function delJob(id) {
  // r13: Active Jobs rows are Work Orders now. If this id is a WO, void/delete the WO
  // (the old path filtered DB.jobs, which is retired/empty, and silently no-op'd).
  if ((DB.workOrders||[]).some(function(w){ return w.id===id; })) {
    if (typeof deleteWorkOrder==='function') return deleteWorkOrder(id);
  }
  if (typeof hasPermission === 'function' && !hasPermission('job.delete')) {
    showToast('Your role is not permitted to delete jobs.', 'error', 5000);
    return;
  }
  if (!(await showConfirm('Delete job?\n\nIt is hidden and can be restored by an owner or manager.', { title:'Delete job', okLabel:'Delete', danger:true }))) return;   // r368: in-app dialog
  var isReal = String(id).length > 10;
  if (isReal) {
    if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
    if (!DB.deletedIds.jobs) DB.deletedIds.jobs = [];
    if (DB.deletedIds.jobs.indexOf(id) < 0) DB.deletedIds.jobs.push(id);
  }
  DB.jobs = DB.jobs.filter(function(j){return j.id!=id});
  saveDB();
  if (_sb && _currentUser && isReal) {
    _sb.rpc('soft_delete_job', { p_id: id }).then(function(r){
      if (r && r.error) { console.warn('[Delete] soft_delete_job:', r.error.message); showToast('Cloud delete pending ('+r.error.message+') — will retry on next sync.', 'error', 6000); }
      if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 300);
    });
  }
  renderJobs();
  showToast('Job deleted (recoverable)','info');
}

// ---- RENDER TEAM ----
// ---- TEAM MANAGEMENT V2 (with invite system) ----

function onTmAccessChange() {
  var role = (document.getElementById('m-tmaccess')||{}).value||'';
  var row = document.getElementById('tm-wo-view-row');
  // Show WO visibility toggle for any non-admin role that can access WOs
  var adminRoles = ['owner','office','manager','back_office'];
  var fieldOnlyRoles = ['field','helper_tech','subcontractor','estimator'];
  var showToggle = adminRoles.indexOf(role) < 0 && fieldOnlyRoles.indexOf(role) < 0;
  if (row) row.style.display = showToggle ? '' : 'none';
}

var _accessLabels = {
  owner:'Owner',manager:'Manager',back_office:'Back Office',office:'Office',
  lead_tech:'Lead Tech',helper_tech:'Helper Tech',field:'Field Tech',
  estimator:'Estimator',project_manager:'Project Manager',subcontractor:'Subcontractor'
};

// Build the Access Level <select> (#m-tmaccess) from ALL roles — built-ins plus any
// custom role the owner added in Settings → Roles (getRoles() reads DB.settings.customRoles).
// Any new role appears here automatically; no hardcoded list to maintain. Names only.
// r423: what the Access Level box showed when the Edit form opened, and whether the owner changed it since.
// Save changes a person's LOGIN role only when the owner actually changed the box (rule 99).
var _tmAccessOpened = null, _tmAccessTouched = false;
function _tmAccessChanged(){ return _tmAccessOpened === null || _tmAccessTouched; }
// If the member has a login, show the login's role (the truth) — unless the owner already touched the box.
function _tmShowLoginRole(t){
  if (!t || !t.email || typeof _lookupLoginRole !== 'function') return;
  var id = t.id;
  _lookupLoginRole(t.email).then(function(role){
    if (!role || _tmAccessTouched) return;
    var idEl = document.getElementById('m-tmid'); if (!idEl || String(idEl.value) !== String(id)) return;   // another person opened since
    var sel = document.getElementById('m-tmaccess'); if (!sel) return;
    if ([].some.call(sel.options, function(o){ return o.value === role; })) { sel.value = role; _tmAccessOpened = role; }
  });
}
function _lookupLoginRole(email){
  if (!email || typeof _sb === 'undefined' || !_sb) return Promise.resolve(null);
  var em = String(email).trim().toLowerCase();
  function pick(rows){ var r = (rows||[]).find(function(x){ return String(x.email||'').trim().toLowerCase() === em; }); return r ? (r.role || null) : null; }
  if (window._uapRows && _uapRows.length) { var hit = pick(_uapRows); if (hit) return Promise.resolve(hit); }
  return _sb.rpc('list_user_profiles').then(function(res){
    if (res && !res.error && res.data) { _uapRows = res.data; return pick(res.data); }
    return null;
  }).catch(function(){ return null; });
}
document.addEventListener('change', function(e){ if (e.target && e.target.id === 'm-tmaccess') _tmAccessTouched = true; }, true);

function _populateAccessDropdown(selectedVal) {
  var sel = document.getElementById('m-tmaccess');
  if (!sel) return;
  var roleIds = (typeof getRoles==='function') ? getRoles() : Object.keys(_accessLabels);
  var labelOf = (typeof getRoleLabel==='function') ? getRoleLabel : function(r){ return _accessLabels[r]||r; };
  // Preserve an existing member's legacy value (e.g. 'field'/'office') if it isn't a current role id.
  if (selectedVal && roleIds.indexOf(selectedVal) < 0) roleIds = roleIds.concat([selectedVal]);
  sel.innerHTML = roleIds.map(function(r){
    return '<option value="'+escHtml(r)+'"'+(r===selectedVal?' selected':'')+'>'+escHtml(labelOf(r))+'</option>';
  }).join('');
  if (selectedVal) sel.value = selectedVal;
  // Changing a person's ROLE is an owner-only action (it moves their login access).
  // Non-owners with settings.team can still edit other details, but not the role.
  var isOwner = (typeof _currentUser!=='undefined' && _currentUser && _currentUser.role==='owner');
  sel.disabled = !isOwner;
  sel.title = isOwner ? '' : 'Only the owner can change a team member’s role';
}

// Login Status (Team page): a roster row is "Active" when its email matches a real login account.
// The login-email set comes from the login_account_emails() RPC (office roles only), fetched once.
var _loginEmails = null;            // Set of lowercased emails that have a login, or null until loaded
var _loginEmailsLoaded = false;
function _teamHasLogin(t) {
  if (!_loginEmails) return false;
  var e = (t && t.email ? String(t.email).trim().toLowerCase() : '');
  return !!e && _loginEmails.has(e);
}
function _ensureLoginEmails(force) {
  if (_loginEmailsLoaded && !force) return;
  if (typeof _sb === 'undefined' || !_sb || !_currentUser) return;
  _loginEmailsLoaded = true;
  _sb.rpc('login_account_emails').then(function(res){
    if (res && !res.error && Array.isArray(res.data)) {
      _loginEmails = new Set(res.data.map(function(r){ return String(r.email || '').trim().toLowerCase(); }).filter(Boolean));
      if (typeof renderTeam === 'function') renderTeam();   // re-render now that we know who can log in
    }
  }).catch(function(){ /* non-office roles get nothing — badge falls back to No Login */ });
}

// ── Active / Inactive / All filter for the team roster ──────────────────────────
// Active members live in DB.team (the pull is is_active=true only). Inactive members
// are loaded on demand so DB.team (used by pickers/dispatch) stays active-only.
var _teamFilter = 'active';
var _teamInactive = null;   // null = not loaded yet
function setTeamFilter(f){
  _teamFilter = f || 'active';
  _syncTeamFilterButtons();
  if ((_teamFilter==='inactive' || _teamFilter==='all') && _teamInactive===null) {
    _loadInactiveTeam().then(function(){ renderTeam(); });
  }
  renderTeam();
}
function _syncTeamFilterButtons(){
  ['active','inactive','all'].forEach(function(k){
    var b=document.getElementById('tmf-'+k); if(!b) return;
    var on=(_teamFilter===k);
    b.style.background = on?'#1565c0':'#fff';
    b.style.color      = on?'#fff':'#546e7a';
    b.style.borderColor= on?'#1565c0':'#cfd6e0';
  });
}
function _mapTeamRow(m, rates, hires){
  var _rt = rates || {}, _hr = hires || {};
  return { id:m.id, name:m.full_name||'', role:m.role||'field', phone:m.phone||'', email:m.email||'',
           ...((String(m.id) in _rt) ? { rate:_rt[String(m.id)]||65 } : {}), hireDate:(_hr[String(m.id)]||{}).hire||'',   /* r495 */ showVacation:!!m.show_vacation, showPTO:!!m.show_pto,
           active:(m.is_active!==false), smsEnabled:(m.sms_enabled!==false), invitedAt:m.invited_at||null, _inactive:true };
}
async function _loadInactiveTeam(){
  try{
    // purged_at rows are leftover/test entries the owner hid from the list — keep the record
    // (never hard-deleted) but exclude it from the Inactive view.
    var r = await _sb.from('team').select(TEAM_COLS).eq('is_active', false).is('purged_at', null).order('full_name');   // r494
    var _rts = (typeof teamRatesMap === 'function') ? await teamRatesMap() : {};
    var _hrs = (typeof teamHireMap === 'function') ? await teamHireMap() : {};   // r495
    _teamInactive = (r && !r.error && r.data) ? r.data.map(function(m){ return _mapTeamRow(m, _rts, _hrs); }) : [];
  }catch(e){ _teamInactive = []; }
}
function _lookupLoginUid(email){
  if(!email) return Promise.resolve(null);
  var em=String(email).trim().toLowerCase();
  if (window._uapRows && _uapRows.length){ var r=_uapRows.find(function(x){return String(x.email||'').toLowerCase()===em;}); if(r) return Promise.resolve(r.id); }
  return _sb.rpc('list_user_profiles').then(function(res){
    if(res && !res.error && res.data){ _uapRows=res.data; var r2=res.data.find(function(x){return String(x.email||'').toLowerCase()===em;}); if(r2) return r2.id; }
    return null;
  }).catch(function(){ return null; });
}
// Deactivate: drop off the active roster + cut the login, keep all history, reversible.
async function deactivateTeamMember(id){
  if(!(_currentUser && _currentUser.role==='owner')){ showToast('Only the owner can deactivate team members','error'); return; }
  var m=(DB.team||[]).find(function(t){return t.id==id;}); if(!m) return;
  if(!(await showConfirm('Deactivate '+(m.name||'this member')+'?\n\nThey drop off the active team and can no longer sign in. ALL their history is kept, and you can Reactivate them anytime.', { title:'Deactivate team member', okLabel:'Deactivate', danger:true }))) return;   // r368: in-app dialog
  var tr = await _sb.from('team').update({ is_active:false }).eq('id', id);
  if(tr && tr.error){ showToast('Could not deactivate: '+tr.error.message,'error',6000); return; }
  var uid = await _lookupLoginUid(m.email);
  if(uid){ try{ await _sb.rpc('deactivate_user', { p_user_id: uid }); }catch(e){ console.warn('[Deactivate login]', e.message||e); } }
  DB.team = (DB.team||[]).filter(function(t){return t.id!=id;}); if(typeof saveDB==='function') saveDB();
  if(_teamInactive){ m._inactive=true; m.active=false; _teamInactive.unshift(m); }
  renderTeam();
  if(typeof renderUserAccessPanel==='function'){ var el=document.getElementById('user-access-panel'); if(el&&el.style.display!=='none') renderUserAccessPanel(); }
  showToast((m.name||'Member')+' deactivated','info',4000);
  try{ auditLog('team_deactivated','team',id,{note:(m.name||id)+' deactivated by '+((_currentUser&&_currentUser.full_name)||'owner')}); }catch(e){}
}
// Reactivate: back on the active roster + login re-enabled; re-links all their history.
async function reactivateTeamMember(id){
  if(!(_currentUser && _currentUser.role==='owner')){ showToast('Only the owner can reactivate team members','error'); return; }
  var m=(_teamInactive||[]).find(function(t){return t.id==id;});
  var email=(m&&m.email)||'', role=(m&&(m.access||m.systemRole||m.role))||'', name=(m&&m.name)||'';
  // Fallback: if the member isn't cached (e.g. list not loaded), read the row so the login still re-enables.
  if(!email || !role){
    try{ var tr = await _sb.from('team').select('email,role,full_name').eq('id',id).single(); if(tr && tr.data){ email=email||tr.data.email||''; role=role||tr.data.role||''; name=name||tr.data.full_name||''; } }catch(e){}
  }
  if(!(await showConfirm('Reactivate '+(name||'this member')+'?\n\nThey return to the active team and can sign in again.', { title:'Reactivate team member', okLabel:'Reactivate' }))) return;   // r368: in-app dialog
  var rr = await _sb.rpc('restore_team', { p_id: id });
  if(rr && rr.error){ showToast('Could not reactivate: '+rr.error.message,'error',6000); return; }
  if(email){
    var uid = await _lookupLoginUid(email);
    if(uid){ try{ await _sb.rpc('set_user_role', { p_user_id: uid, p_role: (role||'helper_tech'), p_active: true }); }catch(e){ console.warn('[Reactivate login]', e.message||e); } }
  }
  // clear any legacy delete tombstone so the sync stops hiding them
  if(DB.deletedIds && DB.deletedIds.team){ var di=DB.deletedIds.team.indexOf(id); if(di>=0) DB.deletedIds.team.splice(di,1); }
  if(_teamInactive) _teamInactive = _teamInactive.filter(function(t){return t.id!=id;});
  if(m){ m._inactive=false; m.active=true; if(!(DB.team||[]).some(function(t){return t.id==id;})) DB.team.push(m); if(typeof saveDB==='function') saveDB(); }
  renderTeam();
  if(typeof renderUserAccessPanel==='function'){ var el=document.getElementById('user-access-panel'); if(el&&el.style.display!=='none') renderUserAccessPanel(); }
  showToast(((m&&m.name)||'Member')+' reactivated ✓','success',4000);
  try{ auditLog('team_reactivated','team',id,{note:((m&&m.name)||id)+' reactivated by '+((_currentUser&&_currentUser.full_name)||'owner')}); }catch(e){}
}
// Remove a leftover/test row from the Inactive list. NOT a hard delete — the record is kept
// (the block_hard_delete guard protects real data from ever being destroyed); this only sets
// purged_at so the row stops showing in the list. Owner-only, reversible server-side.
async function purgeTeamFromList(id, name){
  if(!(_currentUser && _currentUser.role==='owner')){ showToast('Only the owner can do this','error'); return; }
  if(!(await showConfirm('Remove '+(name||'this entry')+' from the Inactive list?\n\nUse this only for leftover or test rows. The record is kept (not destroyed) and no history is deleted — it just stops showing in the list.', { title:'Remove from Inactive list', okLabel:'Remove', danger:true }))) return;   // r368: in-app dialog
  var r;
  try { r = await _sb.rpc('purge_team_from_list', { p_id: id }); }
  catch(e){ r = {error:{message:e.message||String(e)}}; }
  if(r && r.error){ showToast('Could not remove: '+r.error.message,'error',6000); return; }
  if(_teamInactive) _teamInactive = _teamInactive.filter(function(t){return t.id!=id;});
  renderTeam();
  showToast((name||'Entry')+' removed from the list','info',4000);
  try{ auditLog('team_purged_from_list','team',id,{note:(name||id)+' hidden from Inactive list by '+((_currentUser&&_currentUser.full_name)||'owner')}); }catch(e){}
}

function renderTeam() {
  var tbody = document.getElementById('team-tbl');
  if (!tbody) return;
  _ensureLoginEmails();               // fires once; re-renders when the login set arrives
  _syncTeamFilterButtons();
  var isOwner = _currentUser && _currentUser.role === 'owner';
  var canViewPay = (typeof _canViewPay === 'function') ? _canViewPay() : isOwner;
  var canManageTeam = (typeof hasPermission!=='function') || hasPermission('settings.team');
  // Hide the add/invite header buttons unless the user may manage team members.
  var _tAdd = document.getElementById('team-add-btn'); if (_tAdd) _tAdd.style.display = canManageTeam ? '' : 'none';
  var _tInv = document.getElementById('team-invite-btn'); if (_tInv) _tInv.style.display = canManageTeam ? '' : 'none';

  // Choose the list by the Active / Inactive / All filter.
  var active = DB.team || [];
  var inactive = _teamInactive || [];
  var list = (_teamFilter==='inactive') ? inactive : (_teamFilter==='all') ? active.concat(inactive) : active;

  if (!list.length) {
    var msg = (_teamFilter==='inactive') ? 'No inactive team members.'
            : (_teamFilter==='all')      ? 'No team members yet.'
            : 'No active team members. Click Invite Member to add your first.';
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state"><p>'+msg+'</p></td></tr>';
    return;
  }

  tbody.innerHTML = list.map(function(t) {
    var isInactive = (t._inactive === true) || (t.active === false);
    var access    = t.access || t.systemRole || t.role || 'field';
    var accessLbl = _accessLabels[access] || access;
    var invited   = !!t.invitedAt;
    var hasLogin  = _teamHasLogin(t);
    var statusBadge = isInactive
      ? '<span style="background:#eceff1;color:#78909c;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">🚫 Inactive</span>'
      : (hasLogin
          ? '<span style="background:#e8f5e9;color:#2e7d32;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">✓ Active</span>'
          : invited
            ? '<span style="background:#fff3e0;color:#e65100;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">⏳ Invite Sent</span>'
            : '<span style="background:#f5f5f5;color:#90a4ae;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">No Login</span>');
    var actions;
    if (isInactive) {
      actions =
        '<button class="btn btn-outline btn-sm" onclick="openTechJournalView(\''+escHtml(t.name)+'\')" style="color:#1565c0">📋 Journal</button> '+
        '<button class="btn btn-outline btn-sm" onclick="openQuarterlyReview(\''+escHtml(t.name)+'\')" style="color:#7b1fa2">📊 Review</button> '+
        (isOwner ? '<button class="btn btn-sm" style="background:#e8f5e9;color:#2e7d32;border:1px solid #a5d6a7;border-radius:6px;padding:5px 12px;cursor:pointer;font-weight:700" title="Bring them back to the active team and re-enable their login" onclick="reactivateTeamMember(\''+t.id+'\')">↩ Reactivate</button> ' : '')+
        (isOwner ? '<button class="btn btn-sm" style="background:#fdecea;color:#b71c1c;border:1px solid #ef9a9a;border-radius:6px;padding:5px 10px;cursor:pointer" title="Hide this leftover from the Inactive list. The record is kept (never destroyed) — use only for junk/test rows with no real history." onclick="purgeTeamFromList(\''+t.id+'\',\''+escHtml((t.name||'').replace(/[\"\\\\]/g,''))+'\')">✕ Remove from list</button>' : '');
    } else {
      actions =
        (canManageTeam ? '<button class="btn btn-outline btn-sm" data-action="editTeamMember" data-id="'+t.id+'">Edit</button> ' : '')+
        (isOwner && hasLogin ? '<button class="btn btn-outline btn-sm" onclick="openAccessReportForEmail(\''+escHtml(String(t.email||'').trim().toLowerCase())+'\')" title="Everything this person\'s login can open and read — counted by the database as them">🔎 Access report</button> ' : '')+   // r619
        '<button class="btn btn-outline btn-sm" onclick="openTechJournalView(\''+escHtml(t.name)+'\')" style="color:#1565c0">📋 Journal</button> '+
        '<button class="btn btn-outline btn-sm" onclick="openQuarterlyReview(\''+escHtml(t.name)+'\')" style="color:#7b1fa2">📊 Review</button> '+
        (canManageTeam ? (
          (!hasLogin && t.email)
            ? '<button class="btn btn-outline btn-sm" data-action="inviteTeamMember" data-id="'+t.id+'">✉ '+(invited?'Re-invite':'Invite')+'</button> '
            : '<button class="btn btn-sm" disabled title="'+(hasLogin?'Already has a login account':'Add an email address first to send an invite')+'" style="background:#eceff1;border:1px solid #607d8b;color:#455a64;cursor:not-allowed">✉ Invite</button> '
        ) : '')+
        (isOwner ? '<button class="btn btn-sm" style="background:#fff3e0;color:#e65100;border:1px solid #ffcc80;border-radius:6px;padding:5px 12px;cursor:pointer;font-weight:700" title="Deactivate — keeps all history, cuts their login, fully reversible" onclick="deactivateTeamMember(\''+t.id+'\')">Deactivate</button>' : '');
    }
    return '<tr'+(isInactive?' style="opacity:.62"':'')+'>'+
      '<td style="font-weight:700;font-size:13px">'+escHtml(t.name||'')+'</td>'+
      '<td style="font-size:12px;color:#546e7a">'+escHtml(t.title||'')+'</td>'+   /* r412: the Job Title (was t.role = the access level) */
      '<td><span style="background:#e3f2fd;color:#1565c0;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">'+escHtml(accessLbl)+'</span></td>'+
      '<td style="font-size:12px">'+escHtml(t.email||'—')+'</td>'+
      '<td class="team-rate-col">'+(canViewPay ? '$'+escHtml(String(t.rate||'0'))+'/hr' : '—')+'</td>'+
      '<td>'+statusBadge+'</td>'+
      '<td style="white-space:nowrap">'+actions+'</td>'+
    '</tr>';
  }).join('');
}

// AZ-6: owner-only login-access panel. Lists real login users (from list_user_profiles),
// lets the owner approve pending sign-ups, set roles, and revoke access — all via the
// owner-only, audited RPCs. Rendered on the Team page (goPage 'team').
var _UAP_ROLE_LABELS = { owner:'Owner', manager:'Manager', back_office:'Back Office', lead_tech:'Lead Tech', helper_tech:'Helper Tech' };
var _uapRows = [];
// Payroll perms are governed by the dedicated "Sees Pay" toggle, so they're excluded from
// the general per-user editor to avoid two controls for one concept.
// r620: payroll WORK (view / process / export) is now set per person here (Joe 12/21: Jordan yes, Dawn not needed); pay
// AMOUNTS stay on the "Sees pay" toggle. The payroll report shows money, so it stays with that toggle.
var _PERM_EDITOR_EXCLUDE = { 'rpt.payroll':1 };
async function renderUserAccessPanel() {
  var el = document.getElementById('user-access-panel'); if (!el) return;
  if (!(_currentUser && _currentUser.role === 'owner')) { el.innerHTML=''; el.style.display='none'; return; }
  if (typeof _sb==='undefined' || !_sb) { el.innerHTML=''; return; }
  el.style.display='';
  el.innerHTML = '<div class="card" style="margin-top:16px">'+
    '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">'+
      '<div class="card-title" style="margin:0">🔑 User Login Access</div>'+
      '<button class="btn btn-outline btn-sm" onclick="renderUserAccessPanel()" title="Check for newly signed-in team members waiting for approval">↻ Refresh</button>'+
    '</div>'+
    '<p style="font-size:12px;color:#546e7a;margin:4px 0 12px">Everyone who has signed in. A new sign-up shows as <strong>⏳ Pending</strong> with no access until you set a role and approve them. Just invited someone and they’re not listed yet? Tap <strong>↻ Refresh</strong>. Only you (owner) can see or change this.</p>'+
    '<div id="uap-body" style="font-size:13px;color:#90a4ae">Loading…</div></div>';
  var res;
  try { res = await _sb.rpc('list_user_profiles'); }
  catch(e){ res = {error:{message:e.message||String(e)}}; }
  // An expired/stale login token makes the server see the caller as "not owner" even though
  // they are (the owner-gated RPC raises that). Renew the session once and retry before giving up
  // — this is what the owner hit after being idle: in-page Refresh failed but a full reload worked.
  if (res && res.error && /owner|42501|jwt|token|not authenticated|auth|session/i.test(String((res.error&&res.error.message)||(res.error&&res.error.code)||''))) {
    try { await _sb.auth.refreshSession(); res = await _sb.rpc('list_user_profiles'); }
    catch(e){ res = {error:{message:e.message||String(e)}}; }
  }
  var body = document.getElementById('uap-body'); if (!body) return;
  if (res.error) { body.innerHTML = '<div style="color:#c62828">Could not load users: '+escHtml(res.error.message)+'<div style="margin-top:6px;color:#90a4ae;font-size:12px">If this keeps happening, your sign-in may have timed out — reload the page to refresh it.</div></div>'; return; }
  var rows = res.data || [];
  // r439: the logins list just changed or was refreshed — re-read the people used by every "Assign to" picker so a login
  // approved here shows up there without a page reload (Test Eric run 12/8).
  try { if (typeof coLoadPeople === 'function') coLoadPeople(true); } catch(_e){}
  _uapRows = rows; // cache for the Customize Access editor (FULL list — keeps reactivate/uid lookups working)
  // Deactivated people are managed from the roster's Inactive view, not here. Hide any login
  // whose email belongs to a deactivated (is_active=false) team member so they stop showing as
  // "Pending" on this screen. A genuine new sign-up (team row still active, or no team row yet)
  // stays visible as Pending so the owner can approve it.
  // Hide ONLY people who are genuinely deactivated: their email has an inactive team row
  // AND no active team row. Emails get reused by old soft-deleted duplicate rows (e.g. a stale
  // "John Wilson" row left on spam3@tcss.com), so an ACTIVE member must never be hidden just
  // because a leftover inactive row shares their email. Active logins always show.
  var _activeEmails = {}, _deactEmails = {};
  try {
    var _tr = await _sb.from('team').select('email,is_active');
    if (_tr && !_tr.error && _tr.data) _tr.data.forEach(function(t){
      var e=String(t.email||'').trim().toLowerCase(); if(!e) return;
      if (t.is_active===false) _deactEmails[e]=1; else _activeEmails[e]=1;
    });
  } catch(e) {}
  rows = rows.filter(function(u){
    if (u.is_active) return true;                        // an active login is a working user — always show
    var e = String(u.email||'').trim().toLowerCase();
    return !(e && _deactEmails[e] && !_activeEmails[e]); // hide only a truly-deactivated person
  });
  if (!rows.length) { body.innerHTML = '<div style="color:#90a4ae">No pending or active logins. Deactivated people appear in the roster’s <strong>Inactive</strong> filter.</div>'; return; }
  var roles = (typeof getRoles==='function') ? getRoles() : ['owner','manager','back_office','lead_tech','helper_tech'];
  // r376 (rule 70): each person's companies + home company. The owner can read every profile row directly (RLS), so
  // no change to list_user_profiles is needed. Only an owner can change them (database guard, rule 66).
  try { var _cr = await _sb.from('profiles').select('id,home_company,companies');
        if (_cr && !_cr.error && _cr.data) _cr.data.forEach(function(p){ var r = rows.find(function(x){ return x.id===p.id; }); if (r) { r.home_company = p.home_company; r.companies = p.companies; } }); } catch(e){}
  var html = '<table style="width:100%;border-collapse:collapse"><thead><tr style="background:#f0f4f8">'+
    '<th style="text-align:left;padding:8px 10px;font-size:11px;color:#546e7a;text-transform:uppercase">Name</th>'+
    '<th style="text-align:left;padding:8px 10px;font-size:11px;color:#546e7a;text-transform:uppercase">Status</th>'+
    '<th style="text-align:left;padding:8px 10px;font-size:11px;color:#546e7a;text-transform:uppercase">Role</th>'+
    '<th style="text-align:left;padding:8px 10px;font-size:11px;color:#546e7a;text-transform:uppercase">Sees Pay</th>'+
    '<th style="text-align:left;padding:8px 10px;font-size:11px;color:#546e7a;text-transform:uppercase">Companies</th>'+
    '<th style="padding:8px 10px"></th></tr></thead><tbody>';
  rows.forEach(function(u){
    var pending = !u.is_active;
    // Orphan = a login with no matching team member (a duplicate, or a leftover from an email change/typo)
    var orphan = !!u.email && !(DB.team||[]).some(function(t){ return String(t.email||'').trim().toLowerCase()===String(u.email).trim().toLowerCase(); });
    var badge = (pending
      ? '<span style="background:#fff3e0;color:#e65100;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">⏳ Pending</span>'
      : '<span style="background:#e8f5e9;color:#2e7d32;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">✓ Active</span>')
      + (orphan ? ' <span title="This login has no matching team member — likely a duplicate or a leftover from an email change. Safe to remove." style="background:#fdecea;color:#c62828;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">⚠ No team record</span>' : '');
    var sel = '<select id="uap-role-'+u.id+'" style="padding:5px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px">'+
      roles.map(function(r){ var lbl=(typeof getRoleLabel==='function')?getRoleLabel(r):(_UAP_ROLE_LABELS[r]||r); return '<option value="'+escHtml(r)+'"'+(u.role===r?' selected':'')+'>'+escHtml(lbl)+'</option>'; }).join('')+'</select>';
    var safeName = (u.full_name||'').replace(/["'\\]/g,'');
    var ovCount = u.perm_overrides ? Object.keys(u.perm_overrides).length : 0;
    var custBtn = (u.role==='owner') ? '' :
      '<button class="btn btn-outline btn-sm" onclick="openUserPermsEditor(\''+u.id+'\')" title="Grant or restrict individual permissions">⚙ Access'+(ovCount?' <span style="background:#1565c0;color:#fff;border-radius:8px;padding:0 6px;font-size:10px">'+ovCount+'</span>':'')+'</button> ';
    var seesPay = u.can_view_pay === true;
    var payCell = (u.role==='owner')
      ? '<span style="font-size:11px;color:#90a4ae">Always</span>'
      : '<button class="btn btn-sm" onclick="uapSetPay(\''+u.id+'\','+(seesPay?'false':'true')+')" '+
        'style="border:1px solid '+(seesPay?'#a5d6a7':'#e0e7ef')+';background:'+(seesPay?'#e8f5e9':'#fff')+';color:'+(seesPay?'#2e7d32':'#90a4ae')+';font-size:11px;font-weight:700;border-radius:10px;padding:3px 10px;cursor:pointer">'+
        (seesPay?'✓ Pay ON':'Pay off')+'</button>';
    html += '<tr style="border-bottom:1px solid #f0f4f8">'+
      '<td style="padding:6px 10px"><div style="font-weight:700;font-size:13px">'+escHtml(u.full_name||'(no name)')+'</div><div style="font-size:11px;color:#90a4ae">'+escHtml(u.email||'')+'</div></td>'+
      '<td style="padding:6px 10px">'+badge+'</td>'+
      '<td style="padding:6px 10px">'+sel+'</td>'+
      '<td style="padding:6px 10px">'+payCell+'</td>'+
      '<td style="padding:6px 10px">'+uapCompaniesCell(u)+'</td>'+
      '<td style="padding:6px 10px;white-space:nowrap;text-align:right">'+
        '<button class="btn btn-primary btn-sm" onclick="uapSetRole(\''+u.id+'\')">'+(pending?'Approve &amp; Set Role':'Save Role')+'</button> '+
        custBtn+
        (_currentUser && _currentUser.role==='owner' && u.id!==_currentUser.id ? '<button class="btn btn-outline btn-sm" onclick="openAccessReport(\''+u.id+'\')" title="Everything this login can open and read — counted by the database as them">🔎 Access report</button> ' : '')+   // r619
        (u.email ? '<button class="btn btn-outline btn-sm" onclick="uapSendReset(\''+u.id+'\')" title="Email this person a link to set a new password">✉ Reset PW</button> ' : '')+
        (u.is_active ? '<button class="btn btn-sm" style="background:#fff3e0;color:#e65100;border:1px solid #ffcc80;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:700" title="Deactivate — keeps all history, cuts their login, fully reversible from the roster’s Inactive filter" onclick="uapDeactivate(\''+u.id+'\',\''+escHtml(safeName)+'\')">Deactivate</button> ' : '')+
        (u.role!=='owner' ? '<button class="btn btn-sm" style="background:#fdecea;color:#b71c1c;border:1px solid #ef9a9a;border-radius:6px;padding:5px 10px;cursor:pointer" title="Permanently delete this login account" onclick="uapRemoveLogin(\''+u.id+'\',\''+escHtml(safeName)+'\')">🗑 Remove</button>' : '')+
      '</td></tr>';
  });
  html += '</tbody></table>';
  body.innerHTML = html;
}
// r376 (rule 70): Companies per person — which companies they may work in, and their home company (where their new
// records go). Edited by an owner only (the database guard refuses anyone else). Companies come from the registry.
function uapCompaniesCell(u){
  var list = Array.isArray(u.companies) ? u.companies : [];
  var label = list.length ? list.map(function(c){ return (typeof coShortName==='function') ? coShortName(c) : c; }).join(' · ') : '—';
  var home = u.home_company ? ((typeof coShortName==='function') ? coShortName(u.home_company) : u.home_company) : '';
  return '<button class="btn btn-sm" onclick="uapOpenCompanies(\''+u.id+'\')" title="Choose which companies this person works in and their home company" '+
    'style="border:1px solid #e0e7ef;background:#fff;color:#37474f;font-size:11px;font-weight:700;border-radius:10px;padding:3px 10px;cursor:pointer">'+
    escHtml(label)+(home && list.length > 1 ? ' <span style="color:#90a4ae;font-weight:600">(home '+escHtml(home)+')</span>' : '')+' ✎</button>';
}
function uapOpenCompanies(uid){
  var u = (_uapRows||[]).find(function(r){ return r.id===uid; }); if (!u) { showToast('Reopen the panel and try again','error'); return; }
  var reg = (typeof coRegistry==='function') ? coRegistry() : [];
  if (!reg.length) { showToast('Company list not loaded yet — try again in a moment','error'); return; }
  var cur = Array.isArray(u.companies) ? u.companies : [];
  var rowsHtml = reg.map(function(c){
    var on = cur.indexOf(c.code) >= 0;
    return '<label style="display:flex;align-items:center;justify-content:flex-start;gap:8px;padding:6px 0;font-size:13px;color:#37474f;cursor:pointer">'+   // r377: fixed sizes (app-wide input styles stretched these)
      '<input type="checkbox" data-uap-co="'+escHtml(c.code)+'"'+(on?' checked':'')+' onchange="uapCompaniesHomeSync()" style="width:16px;height:16px;min-width:16px;min-height:0;flex:0 0 auto;margin:0;padding:0"> '+
      '<strong>'+escHtml(c.short_name||c.code)+'</strong> <span style="color:#90a4ae">'+escHtml(c.name||'')+'</span></label>';
  }).join('');
  var o = document.getElementById('uap-co-overlay');
  if (!o) { o = document.createElement('div'); o.id = 'uap-co-overlay'; document.body.appendChild(o); }
  o.style.cssText = 'position:fixed;inset:0;z-index:2000000;background:rgba(13,27,42,.5);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,Arial,sans-serif';
  o.innerHTML = '<div style="background:#fff;border-radius:12px;max-width:440px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.3)">'+
    '<div style="padding:16px 20px;border-bottom:1px solid #eceff1"><div style="font-size:17px;font-weight:800;color:#0d1b2a">Companies — '+escHtml(u.full_name||'')+'</div>'+
    '<div style="font-size:12px;color:#607d8b;margin-top:3px">Tick every company this person works in. Their <strong>home company</strong> is where their new records go. People in more than one company get a small Company choice on the forms.</div></div>'+
    '<div style="padding:8px 20px">'+rowsHtml+
    '<div style="margin-top:10px;font-size:12px;font-weight:700;color:#455a64">Home company <select id="uap-co-home" data-uid="'+escHtml(uid)+'" style="width:auto;min-width:120px;display:inline-block;margin-left:6px;padding:5px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px"></select></div></div>'+
    '<div style="padding:12px 20px;border-top:1px solid #eceff1;text-align:right"><button class="btn btn-ghost" onclick="uapCloseCompanies()">Cancel</button> '+
    '<button data-save-main class="btn btn-primary" onclick="uapSaveCompanies(\''+uid+'\')">Save Companies</button></div></div>';
  o.addEventListener('click', function(e){ if (e.target === o) uapCloseCompanies(); });
  uapCompaniesHomeSync(u.home_company);
}
function uapCompaniesHomeSync(pref){
  var sel = document.getElementById('uap-co-home'); if (!sel) return;
  var keep = pref || sel.value;
  var ticked = Array.prototype.slice.call(document.querySelectorAll('#uap-co-overlay input[data-uap-co]')).filter(function(b){ return b.checked; }).map(function(b){ return b.getAttribute('data-uap-co'); });
  sel.innerHTML = ticked.map(function(c){ return '<option value="'+escHtml(c)+'"'+(c===keep?' selected':'')+'>'+escHtml((typeof coShortName==='function')?coShortName(c):c)+'</option>'; }).join('');
  if (ticked.indexOf(keep) < 0 && ticked.length) sel.value = ticked[0];
}
function uapCloseCompanies(){ var o = document.getElementById('uap-co-overlay'); if (o && o.parentNode) o.parentNode.removeChild(o); }
async function uapSaveCompanies(uid){
  if (!(_currentUser && _currentUser.role === 'owner')) { showToast('Only the owner can do this','error'); return; }
  var u = (_uapRows||[]).find(function(r){ return r.id===uid; }); if (!u) return;
  var list = Array.prototype.slice.call(document.querySelectorAll('#uap-co-overlay input[data-uap-co]')).filter(function(b){ return b.checked; }).map(function(b){ return b.getAttribute('data-uap-co'); });
  var home = (document.getElementById('uap-co-home')||{}).value || '';
  if (!list.length) { showToast('Tick at least one company','error'); return; }
  if (list.indexOf(home) < 0) { showToast('Pick a home company from the ticked ones','error'); return; }
  var before = { companies: u.companies || [], home_company: u.home_company || null };
  var r;
  try { r = await _sb.from('profiles').update({ companies: list, home_company: home }).eq('id', uid).select('id,companies,home_company'); }
  catch(e){ r = { error: { message: e.message || String(e) } }; }
  if (r && r.error) { showToast('Could not save companies: '+r.error.message,'error',6000); return; }
  if (!r || !r.data || !r.data.length) { showToast('Not saved — the database did not accept the change (owner only)','error',6000); return; }
  if (typeof auditLog === 'function') { try { auditLog('user_companies_changed','profile',uid,{ old:before, new:{ companies:list, home_company:home }, note:(u.full_name||'Person')+': companies '+(before.companies||[]).join(',')+' (home '+(before.home_company||'-')+') → '+list.join(',')+' (home '+home+')' }); } catch(e){} }   // r377: old/new/note
  if (_currentUser && _currentUser.id === uid) { _currentUser.companies = list; _currentUser.home_company = home; }
  showToast('Companies saved for '+(u.full_name||'this person')+' ✓','success');
  uapCloseCompanies();
  renderUserAccessPanel();
}
// Owner-triggered password reset: email any login user a link to set a new password.
// Works for both pending and active users (the recovery link lands them on the
// "Set Your Password" gate). Same email channel as invites, so it may hit Junk until
// the sending domain's email auth (SPF/DKIM/DMARC) is configured.
async function uapSendReset(uid){
  var u = (_uapRows||[]).find(function(r){ return r.id===uid; });
  var email = u && u.email;
  if (!email) { showToast('No email on file for this user','error'); return; }
  if (!(await showConfirm('Send a password-reset link to '+email+'?\n\nTell them to check their Junk/Spam folder — reset emails can land there.', { title:'Send password reset', okLabel:'Send' }))) return;   // r368: in-app dialog
  var redirectTo = window.location.origin + window.location.pathname;
  var res;
  try { res = await _sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo }); }
  catch(e){ res = {error:{message:e.message||String(e)}}; }
  if (res && res.error) { showToast('Could not send reset: '+res.error.message,'error',6000); return; }
  showToast('✉️ Password-reset link sent to '+email+' ✓','success',5000);
  try { auditLog('password_reset_sent','user',uid,{note:'Reset link sent to '+email+' by '+((_currentUser&&_currentUser.full_name)||'owner')}); } catch(e){}
}
// Owner-only: PERMANENTLY remove a login (auth account + profile) via the secure
// admin-delete-login edge function. Unlike Revoke (which only disables), this deletes
// the account — used to clear duplicate / leftover logins for good.
async function uapRemoveLogin(uid, name){
  if (!(_currentUser && _currentUser.role==='owner')) { showToast('Only the owner can remove a login','error'); return; }
  if (uid === (_currentUser && _currentUser.id)) { showToast('You cannot remove your own login','error'); return; }
  if (!(await showConfirm('Permanently remove the login for '+(name||'this user')+'?\n\nThis deletes their ProBid sign-in account for good. Their team roster entry (if any) is NOT touched — remove that separately on the Team page. To restore access later, re-invite them.', { title:'Remove login', okLabel:'Remove', danger:true }))) return;   // r368: in-app dialog
  var res;
  try { res = await _sb.functions.invoke('admin-delete-login', { body: { user_id: uid } }); }
  catch(e){ res = { error: { message: e.message||String(e) } }; }
  if (res && res.error) {
    var msg = res.error.message || 'Remove failed';
    try { if (res.error.context && typeof res.error.context.json==='function') { var j = await res.error.context.json(); if (j && j.error) msg = j.error; } } catch(e){}
    showToast('Could not remove: '+msg,'error',6000); return;
  }
  if (res && res.data && res.data.error) { showToast('Could not remove: '+res.data.error,'error',6000); return; }
  _uapRows = (_uapRows||[]).filter(function(r){ return r.id!==uid; });
  renderUserAccessPanel();
  showToast('Login removed ✓','success',4000);
  try { auditLog('login_removed','user',uid,{note:(name||uid)+' login permanently removed by '+((_currentUser&&_currentUser.full_name)||'owner')}); } catch(e){}
}
async function uapSetRole(uid){
  var sel = document.getElementById('uap-role-'+uid); if (!sel) return;
  var res;
  try { res = await _sb.rpc('set_user_role', { p_user_id: uid, p_role: sel.value, p_active: true }); }
  catch(e){ res = {error:{message:e.message||String(e)}}; }
  if (res && res.error) { showToast('Could not update access: '+res.error.message,'error',5000); return; }
  // Mirror onto the local Team roster so the Team page reflects it immediately
  // (the RPC already updated team.role server-side; this keeps the in-memory copy honest).
  try {
    var urow = (_uapRows||[]).find(function(r){ return r.id===uid; });
    var em = urow && urow.email;
    if (em) {
      (DB.team||[]).forEach(function(t){
        if ((t.email||'').toLowerCase() === em.toLowerCase()) { t.access=sel.value; t.systemRole=sel.value; t.role=sel.value; }
      });
      if (typeof renderTeam==='function') renderTeam();
    }
  } catch(e){}
  showToast('Access updated ✓','success');
  renderUserAccessPanel();
}
async function uapSetPay(uid, canPay){
  var res;
  try { res = await _sb.rpc('set_pay_visibility', { p_user_id: uid, p_can: !!canPay }); }
  catch(e){ res = {error:{message:e.message||String(e)}}; }
  if (res && res.error) { showToast('Could not update pay visibility: '+res.error.message,'error',5000); return; }
  showToast(canPay ? 'Pay visibility turned ON ✓' : 'Pay visibility turned off','success');
  renderUserAccessPanel();
}
// ---- Per-user permission overrides (owner-only "Customize Access") ----
function openUserPermsEditor(uid){
  var u = _uapRows.find(function(r){ return r.id===uid; });
  if(!u){ showToast('Reopen the panel and try again','error'); return; }
  if(typeof PERM_DEFS==='undefined'){ showToast('Permissions not loaded','error'); return; }
  var roleLabel = (_UAP_ROLE_LABELS[u.role]||u.role);
  var matrix = (typeof getPermMatrix==='function') ? getPermMatrix() : {};
  var ov = u.perm_overrides || {};
  var groups = {};
  PERM_DEFS.forEach(function(p){
    if(p.fixed) return;                     // structural (e.g. company settings) — not overridable here
    if(_PERM_EDITOR_EXCLUDE[p.key]) return; // pay handled by the Sees Pay toggle
    (groups[p.group]=groups[p.group]||[]).push(p);
  });
  var body='';
  // r611 (Joe 12/20): Page Access first — which pages a person can open is the first thing you set for them.
  var _gOrder = Object.keys(groups).sort(function(a,b){ return (a==='Page Access'?0:1) - (b==='Page Access'?0:1); });
  _gOrder.forEach(function(g){
    body += '<div style="font-size:11px;font-weight:800;color:#1565c0;text-transform:uppercase;letter-spacing:.4px;margin:14px 0 6px">'+escHtml(g)+'</div>';
    groups[g].forEach(function(p){
      var roleDef = !!(matrix[p.key] && matrix[p.key][u.role]);
      var _isRestr = (typeof RESTRICTION_PERMS !== 'undefined') && RESTRICTION_PERMS.indexOf(p.key) >= 0;
      var cur = Object.prototype.hasOwnProperty.call(ov,p.key) ? (ov[p.key]===true?'allow':'deny') : 'default';
      var flag = (cur!=='default') ? ' <span style="color:#1565c0;font-weight:700">•</span>' : '';
      body += '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid #f4f7fa">'+
        '<div style="font-size:13px;color:#37474f">'+escHtml(p.label)+flag+'</div>'+
        '<select data-perm="'+p.key+'" style="padding:4px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;min-width:150px">'+
          // r377: a narrowing switch (RESTRICTION_PERMS, e.g. own-only) reads On/Off — "Allow" there meant "restrict him".
          (_isRestr
            ? '<option value="default"'+(cur==='default'?' selected':'')+'>Default ('+(roleDef?'On':'Off')+')</option>'+
              '<option value="allow"'+(cur==='allow'?' selected':'')+'>On (restricted)</option>'+
              '<option value="deny"'+(cur==='deny'?' selected':'')+'>Off</option>'
            : '<option value="default"'+(cur==='default'?' selected':'')+'>Default ('+(roleDef?'Allow':'Deny')+')</option>'+
              '<option value="allow"'+(cur==='allow'?' selected':'')+'>Allow</option>'+
              '<option value="deny"'+(cur==='deny'?' selected':'')+'>Deny</option>')+
        '</select></div>';
    });
  });
  var o = document.getElementById('user-perms-overlay');
  if(!o){ o=document.createElement('div'); o.id='user-perms-overlay'; document.body.appendChild(o); }
  o.style.cssText='position:fixed;inset:0;z-index:2000000;background:rgba(13,27,42,.5);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,Arial,sans-serif';
  o.innerHTML='<div style="background:#fff;border-radius:12px;max-width:640px;width:100%;max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.3)">'+
      '<div style="padding:16px 20px;border-bottom:1px solid #eceff1">'+
        '<div style="font-size:17px;font-weight:800;color:#0d1b2a">Customize Access — '+escHtml(u.full_name||'')+'</div>'+
        '<div style="font-size:12px;color:#607d8b;margin-top:3px">Role: <strong>'+escHtml(roleLabel)+'</strong> — Allow grants beyond the role, Deny revokes below it, Default follows the role. Pay visibility is set by the “Sees Pay” toggle.</div>'+
      '</div>'+
      '<div id="user-perms-body" style="padding:4px 20px 12px;overflow:auto"><div id="qa-access-slot"></div>'+body+'</div>'+
      '<div style="padding:12px 20px;border-top:1px solid #eceff1;text-align:right">'+
        '<button class="btn btn-ghost" onclick="closeUserPermsEditor()">Cancel</button> '+
        '<button data-save-main class="btn btn-primary" onclick="saveUserPermsEditor(\''+uid+'\')">Save Access</button>'+
      '</div>'+
    '</div>';
  o.addEventListener('click', function(e){ if(e.target===o) closeUserPermsEditor(); });
  // r464: the person's quote-approval rule (company settings), filled once the names are loaded
  if (typeof qaAccessSectionHTML === 'function') {
    var _slot = document.getElementById('qa-access-slot');
    var _appr = null;   // r526: who may approve quotes (database list) — null = unknown, then the picker is not narrowed
    var _fill = function(people){ var sl = document.getElementById('qa-access-slot'); if (sl) sl.innerHTML = qaAccessSectionHTML(uid, (people||[]).length ? people : (_uapRows||[]).filter(function(r){ return r.is_active !== false; }), _appr); };
    var _loadAppr = (typeof _sb !== 'undefined' && _sb) ? Promise.resolve(_sb.rpc('list_quote_approvers')).then(function(r){ if (r && !r.error && Array.isArray(r.data)) _appr = r.data; }, function(){}) : Promise.resolve();
    if (_slot) { if (typeof coLoadPeople === 'function') Promise.all([coLoadPeople(true), _loadAppr]).then(function(a){ _fill(a[0]); }, function(){ _fill([]); }); else _loadAppr.then(function(){ _fill([]); }); }
  }
}
function closeUserPermsEditor(){ var o=document.getElementById('user-perms-overlay'); if(o&&o.parentNode) o.parentNode.removeChild(o); }
async function saveUserPermsEditor(uid){
  var u = _uapRows.find(function(r){ return r.id===uid; }); if(!u) return;
  var ov = u.perm_overrides || {};
  var sels = document.querySelectorAll('#user-perms-body select[data-perm]');
  var changes=[];
  sels.forEach(function(s){
    var key=s.getAttribute('data-perm'), val=s.value;
    var curVal = Object.prototype.hasOwnProperty.call(ov,key) ? (ov[key]===true?'allow':'deny') : 'default';
    if(val!==curVal) changes.push({ key:key, p_value: val==='default'?null:(val==='allow') });
  });
  var _qaChanged = (typeof qaAccessSave === 'function') ? qaAccessSave(uid) : false;   // r464
  if (_qaChanged === null) return;   // a choice was refused — keep the window open
  if(!changes.length){ showToast(_qaChanged ? 'Quote approval saved ✓' : 'No changes', _qaChanged ? 'success' : 'info'); closeUserPermsEditor(); return; }
  var ok=0, fail=0;
  for(var i=0;i<changes.length;i++){
    var c=changes[i];
    try{
      var r=await _sb.rpc('set_user_perm_override',{ p_user_id:uid, p_key:c.key, p_value:c.p_value });
      if(r&&r.error){ fail++; console.warn('[perm]',c.key,r.error.message); } else ok++;
    }catch(e){ fail++; console.warn('[perm]',c.key,e.message); }
  }
  showToast(ok+' access change'+(ok===1?'':'s')+' saved'+(fail?(' · '+fail+' failed'):' ✓'), fail?'error':'success', 4500);
  closeUserPermsEditor();
  renderUserAccessPanel();
}
// Deactivate from the access screen == roster Deactivate (one consistent concept):
// cut the login AND drop the team row off the active roster, so the person leaves this
// screen entirely and lives only in the roster's Inactive view. Fully reversible there.
async function uapDeactivate(uid, name){
  if(!(_currentUser && _currentUser.role==='owner')){ showToast('Only the owner can do this','error'); return; }
  if (!(await showConfirm('Deactivate '+(name||'this user')+'?\n\nThey drop off the active team and can no longer sign in. ALL their history is kept, and you can Reactivate them anytime from the roster’s Inactive filter.', { title:'Deactivate user', okLabel:'Deactivate', danger:true }))) return;   // r368: in-app dialog
  // 1) Cut the login
  var res;
  try { res = await _sb.rpc('deactivate_user', { p_user_id: uid }); }
  catch(e){ res = {error:{message:e.message||String(e)}}; }
  if (res && res.error) { showToast('Could not deactivate: '+res.error.message,'error',5000); return; }
  // 2) Also deactivate the matching team row so they leave the access screen and land in
  //    the roster's Inactive view. Without this the person would still show as "Pending" here.
  var u = (_uapRows||[]).find(function(r){ return r.id===uid; });
  var email = u && u.email ? String(u.email).trim().toLowerCase() : '';
  if (email) {
    try { var tr = await _sb.from('team').update({ is_active:false }).ilike('email', email); if (tr && tr.error) console.warn('[Deactivate team]', tr.error.message); }
    catch(e){ console.warn('[Deactivate team]', e.message||e); }
    DB.team = (DB.team||[]).filter(function(t){ return String(t.email||'').trim().toLowerCase()!==email; });
    if (typeof saveDB==='function') saveDB();
    if (typeof _loadInactiveTeam==='function') { try{ await _loadInactiveTeam(); }catch(e){} }
  }
  showToast((name||'User')+' deactivated','info',4000);
  if (typeof renderTeam==='function') renderTeam();
  renderUserAccessPanel();
  try{ auditLog('user_deactivated','user',uid,{note:(name||uid)+' deactivated by '+((_currentUser&&_currentUser.full_name)||'owner')}); }catch(e){}
}

function newTeamMemberV2() {
  if (typeof hasPermission==='function' && !hasPermission('settings.team')) { showToast('You do not have permission to add team members','error'); return; }
  ['m-tmname','m-tmrole','m-tmph','m-tmoph','m-tmem','m-tmid','m-tmhire','m-tm-invited','m-tm-clockstart'].forEach(function(id){   // GPS step 4: + paid time starts at (blank = company default)
    var el=document.getElementById(id); if(el) el.value='';
  });
  var el=document.getElementById('m-tmrate');        if(el)  el.value=65;
  _populateAccessDropdown('helper_tech');
  _tmAccessOpened = null; _tmAccessTouched = false;   // r423: a new member's level is always applied
  var sv=document.getElementById('m-tm-show-vacation');if(sv)sv.checked=false;
  var sp=document.getElementById('m-tm-show-pto');   if(sp)  sp.checked=false;
  var sms=document.getElementById('m-tm-sms-enabled'); if(sms) sms.checked=true;
  var st=document.getElementById('tm-invite-status');if(st){st.style.display='none';st.innerHTML='';}
  var rb=document.getElementById('tm-resend-btn');   if(rb)  rb.style.display='none';
  document.getElementById('team-modal-title').textContent='New Team Member';
  _applyTeamModalPayGate();
  openModal('modal-team');
}

// Keep old name working
function newTeamMember() { newTeamMemberV2(); }

// Hide the Hourly Rate field from anyone who may not see pay (back office).
function _applyTeamModalPayGate() {
  var canPay = (typeof _canViewPay === 'function') ? _canViewPay()
             : (_currentUser && _currentUser.role === 'owner');
  var rw = document.getElementById('m-tmrate-wrap');
  if (rw) rw.style.display = canPay ? '' : 'none';
}

function editTeamMemberV2(id) {
  if (typeof hasPermission==='function' && !hasPermission('settings.team')) { showToast('You do not have permission to edit team members','error'); return; }
  var t=DB.team.find(function(x){return x.id==id;}); if(!t) return;
  function sv(eid,v){var el=document.getElementById(eid);if(el)el.value=v||'';}
  sv('m-tmname',t.name); sv('m-tmrole',t.title||'');   /* r411: Job Title has its own field (was t.role = access level) */ sv('m-tmph',t.phone||''); sv('m-tmoph',t.officePhone||''); sv('m-tmem',t.email||'');
  sv('m-tmrate',(t.rate!=null&&t.rate!=='')?t.rate:65); sv('m-tmid',t.id); sv('m-tmhire',t.hireDate||'');
  sv('m-tm-invited',t.invitedAt||'');
  // r423 (Addendum 4 rule 99): open on the person's REAL access level. Rows downloaded from the cloud carry only
  // `role` (no access/systemRole) — the old fallback opened them on Helper Tech and a plain Save demoted the login.
  var _tmOpenRole = t.access||t.systemRole||t.role||'helper_tech';
  _populateAccessDropdown(_tmOpenRole);
  _tmAccessOpened = _tmOpenRole; _tmAccessTouched = false;
  _tmShowLoginRole(t);
  var sv2=document.getElementById('m-tm-show-vacation'); if(sv2) sv2.checked=!!t.showVacation;
  var sp=document.getElementById('m-tm-show-pto');       if(sp)  sp.checked=!!t.showPTO;
  var sms2=document.getElementById('m-tm-sms-enabled'); if(sms2) sms2.checked=(t.smsEnabled!==false);

  // Show invite status
  var stEl=document.getElementById('tm-invite-status');
  var rbEl=document.getElementById('tm-resend-btn');
  if (stEl) {
    if (_teamHasLogin(t)) {
      stEl.style.display=''; stEl.style.background='#e8f5e9'; stEl.style.color='#2e7d32';
      stEl.innerHTML='✓ This member has an active login account.';
      if(rbEl) rbEl.style.display='none';
    } else if (t.invitedAt) {
      stEl.style.display=''; stEl.style.background='#fff3e0'; stEl.style.color='#e65100';
      stEl.innerHTML='⏳ Invite sent on '+escHtml(t.invitedAt.split('T')[0])+' — waiting for them to accept.';
      if(rbEl) rbEl.style.display='';
    } else {
      stEl.style.display='none';
      if(rbEl) rbEl.style.display='none';
    }
  }
  var woViewEl = document.getElementById('m-tm-wo-view');
  if (woViewEl) woViewEl.value = t.woViewMode||'all';
  // GPS step 4: where this person's paid time starts (blank = the company default)
  var _csEl=document.getElementById('m-tm-clockstart');
  if (_csEl){ var _csMap=((DB.settings&&DB.settings.payroll&&DB.settings.payroll.clockStart)||{}), _csV='';
    Object.keys(_csMap).forEach(function(k){ if (String(k).trim().toLowerCase()===String(t.name||'').trim().toLowerCase()) _csV=_csMap[k]; });
    _csEl.value=(_csV==='site'||_csV==='base')?_csV:''; }
  onTmAccessChange();
  document.getElementById('team-modal-title').textContent='Edit: '+escHtml(t.name||'');
  _applyTeamModalPayGate();
  openModal('modal-team');
}

// Keep old name working
function editTeamMember(id) { editTeamMemberV2(id); }

function _buildTeamMemberData() {
  function gv(id){var el=document.getElementById(id);return el?el.value.trim():'';}
  var id   = gv('m-tmid');
  var name = gv('m-tmname');
  if (!name) { showToast('Name is required','error'); return null; }
  var email = gv('m-tmem');
  var existing = id ? DB.team.find(function(t){return t.id==id;}) : null;

  // ── DUPLICATE / ORPHAN GUARDS (stop a person ending up with two accounts) ──
  if (email) {
    var em = email.trim().toLowerCase();
    // (1) No two team members may share an email.
    var clash = (DB.team||[]).find(function(t){
      return t && String(t.id)!==String(id||'') && String(t.email||'').trim().toLowerCase()===em;
    });
    if (clash) {
      showToast('That email is already used by '+(clash.name||'another team member')+'. Open that person’s record instead of creating a second one.','error',7000);
      return null;
    }
    // (2) Don't let changing an email orphan an existing login.
    if (existing && String(existing.email||'').trim().toLowerCase() !== em) {
      var hadLogin = !!existing.invitedAt || (typeof _teamHasLogin==='function' && _teamHasLogin(existing));
      if (hadLogin) {
        showToast(name+' already has a login under '+(existing.email||'their current email')+'. Changing the email here would leave a duplicate, stranded login. Keep the email, or first remove the old login in Team → User Login Access → Remove.','error',10000);
        return null;
      }
    }
  }

  return {
    id:          id || crypto.randomUUID(),
    name:        name,
    title:       gv('m-tmrole'),   // r411: the Job Title box → team.title
    role:        gv('m-tmaccess') || (existing && existing.role) || 'field',   // r411: team.role = the access level only (the login sync keeps it so)
    access:      gv('m-tmaccess') || 'field',
    systemRole:  gv('m-tmaccess') || 'field',
    phone:       gv('m-tmph'),
    officePhone: gv('m-tmoph'),   // r719: office phone (prints on proposals per Settings → Quoting)
    email:       email,
    // r494: the rate is part of a save only for someone who may see pay (the box is hidden otherwise and holds no real value)
    ...(((typeof _canViewPay === 'function') ? _canViewPay() : true) ? { rate: parseFloat(gv('m-tmrate')) || 65 } : {}),
    hireDate:    gv('m-tmhire'),
    showVacation:!!(document.getElementById('m-tm-show-vacation')||{}).checked,
    showPTO:     !!(document.getElementById('m-tm-show-pto')||{}).checked,
    smsEnabled:  !!(document.getElementById('m-tm-sms-enabled')||{}).checked,
    invitedAt:   existing ? (existing.invitedAt||null) : null,
    _hireWas:    existing ? (existing.hireDate||'') : '',   // r495: hire date saved separately, only when it changed
    _rateWas:    existing ? existing.rate : undefined,   // r494: rate is saved separately, only when it changed
    authUserId:  existing ? (existing.authUserId||null) : null
  };
}

function saveTeamMemberV2() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('settings.team')) { showToast('You do not have permission to add or edit team members','error'); return; }
  if (typeof probidCheckContactFields==='function' && !probidCheckContactFields('modal-team')) return;
  var data = _buildTeamMemberData(); if(!data) return;
  _upsertTeamMember(data);
  _tmSaveClockStart(data.name);   // GPS step 4
  saveDB(); closeModal('modal-team'); renderTeam();
  showToast(data.name+' saved ✓','success');
  _syncLoginRoleFromTeam(data);   // owner-only: push the role onto their login profile too
  _syncLoginNameFromTeam(data);   // owner-only: push a renamed name onto their login profile too
}

// When the owner sets a team member's Access Level, mirror it onto their LOGIN role
// (profiles) via set_role_by_email so the roster and login can never disagree. No-op
// for non-owners, roster-only members (no email), and custom/legacy roles that aren't
// login roles. The server keeps team.role in sync as well.
var _LOGIN_ROLES = (typeof BUILT_IN_ROLES!=='undefined') ? BUILT_IN_ROLES
  : ['owner','manager','back_office','estimator','lead_tech','project_manager','helper_tech','subcontractor'];
async function _syncLoginRoleFromTeam(data) {
  try {
    if (!_sb || !data || !data.email) return;
    if (!(_currentUser && _currentUser.role==='owner')) return;      // role change is owner-only
    if (typeof _tmAccessChanged === 'function' && !_tmAccessChanged()) return;   // r423: box not changed → login role untouched
    var role = data.access || data.systemRole;
    if (_LOGIN_ROLES.indexOf(role) < 0) return;                       // custom/legacy: roster only
    var res = await _sb.rpc('set_role_by_email', { p_email: data.email, p_role: role });
    if (res && res.error) { console.warn('[RoleSync]', res.error.message); return; }
    if (typeof res.data === 'number' && res.data > 0) {
      showToast(data.name+"'s login access set to "+((typeof getRoleLabel==='function')?getRoleLabel(role):role),'success',4000);
    }
  } catch(e) { console.warn('[RoleSync]', e.message||e); }
}
// Owner-only: push a renamed team member's name onto their login profile (no-op without a login),
// then refresh the access panel if it's on screen so the new name shows immediately.
async function _syncLoginNameFromTeam(data) {
  try {
    if (!_sb || !data || !data.email || !data.name) return;
    if (!(_currentUser && _currentUser.role==='owner')) return;
    var res = await _sb.rpc('set_display_name_by_email', { p_email: data.email, p_name: data.name });
    if (res && res.error) { console.warn('[NameSync]', res.error.message); return; }
    if (typeof renderUserAccessPanel==='function') {
      var el=document.getElementById('user-access-panel');
      if (el && el.style.display!=='none') { _uapRows=null; renderUserAccessPanel(); }
    }
  } catch(e) { console.warn('[NameSync]', e.message||e); }
}

// GPS step 4: Team → Edit "Paid time starts at" — kept with the other per-person time rules (settings.payroll.clockStart,
// keyed by name like noClock / leaveStart). Blank = the company default (Settings → Field Operations).
function _tmSaveClockStart(name){
  var el=document.getElementById('m-tm-clockstart'); if (!el || !name) return;
  var v=el.value==='site'||el.value==='base' ? el.value : '';
  var pay=Object.assign({}, (DB.settings&&DB.settings.payroll)||{}), map=Object.assign({}, pay.clockStart||{}), nl=String(name).trim().toLowerCase(), had=null;
  Object.keys(map).forEach(function(k){ if (String(k).trim().toLowerCase()===nl){ had=map[k]; delete map[k]; } });
  if (v) map[name]=v;
  if ((had||'')===v) return;   // unchanged — don't touch the company settings
  pay.clockStart=map;
  DB.settings=Object.assign({}, DB.settings, { payroll: pay });
  if (typeof _pushSettingsToSupabase==='function') { try { _pushSettingsToSupabase(); } catch(e){} }
}

// Keep old name working
function saveTeamMember() { saveTeamMemberV2(); }

async function saveAndInviteTeamMember() {
  var data = _buildTeamMemberData(); if(!data) return;
  if (!data.email) { showToast('Email address is required to send an invite','error'); return; }
  _upsertTeamMember(data);
  _tmSaveClockStart(data.name);   // GPS step 4
  saveDB();
  showToast('Sending invite to '+data.email+'...','info',3000);
  await sendInviteToMember(data.id);
  closeModal('modal-team');
  renderTeam();
}

async function sendInviteToMember(id) {
  var t = DB.team.find(function(x){return x.id==id;}); if(!t) return;
  if (!t.email) { showToast('No email address for this team member','error'); return; }
  if (!_sb) { showToast('Not connected to database','error'); return; }
  try {
    // Use Supabase admin invite — requires service role key
    // With anon key we use signInWithOtp (magic link) as fallback
    var redirectTo = window.location.origin + window.location.pathname;
    var result = await _sb.auth.signInWithOtp({
      email: t.email,
      options: {
        emailRedirectTo: redirectTo,
        data: {
          full_name: t.name,
          role:      t.access || 'field',
          team_id:   t.id
        }
      }
    });
    if (result.error) {
      // Try admin invite via edge function if available
      showToast('Could not send via magic link: '+result.error.message+'. Please invite from Supabase Auth dashboard.','error',6000);
      return;
    }
    t.invitedAt = new Date().toISOString();
    saveDB();
    // Push to Supabase team record
    if (_sb && _currentUser) {
      _sb.from('team').update({ invited_at: t.invitedAt }).eq('id', t.id).then(function(){});
    }
    showToast('✉️ Login invite sent to '+t.email+' ✓','success',5000);
  } catch(e) {
    showToast('Invite error: '+e.message,'error');
  }
}

async function resendTeamInvite() {
  var id = (document.getElementById('m-tmid')||{}).value||'';
  if (id) await sendInviteToMember(id);
}

function _upsertTeamMember(data) {
  if (!DB.team) DB.team = [];
  var idx = DB.team.findIndex(function(t){return t.id==data.id;});
  if (idx>=0) DB.team[idx]=data; else DB.team.push(data);
  // Push to Supabase
  if (_sb && _currentUser) {
    _sb.from('team').upsert({
      id:           data.id,
      full_name:    data.name,
      role:         data.access||'field',
      phone:        data.phone||null,
      ...(('officePhone' in data) ? { office_phone: data.officePhone || null } : {}),   // r720: office phone (r719 missed this save path)
      email:        data.email||null,
      show_vacation:!!data.showVacation,
      show_pto:     !!data.showPTO,
      is_active:    true,
      created_by:   _currentUser.id
    }).then(function(r){
      if(r.error) { console.warn('[Team Push]',r.error.message); return; }
      // r494: the rate is saved on its own, only by someone who may see pay, only when it changed
      if ('rate' in data && (typeof _canViewPay !== 'function' || _canViewPay()) && String(data.rate) !== String(data._rateWas)) {
        if (typeof teamSaveRate === 'function') teamSaveRate(data.id, data.rate).then(function(ok){ if(!ok && typeof showToast==='function') showToast('Saved — but the pay rate could not be changed','warning'); });
      }
      // r495: hire date the same way (Manage Team), only when it changed
      if (String(data.hireDate||'') !== String(data._hireWas||'') && typeof teamSaveHire === 'function') {
        teamSaveHire(data.id, data.hireDate||null).then(function(ok){ if(!ok && typeof showToast==='function') showToast('Saved — but the hire date could not be changed','warning'); });
      }
    });
  }
}
async function delTeamMember(id){
  // Removing a staff record is high-privilege: owner/manager only, enforced at the DB
  // by soft_delete_team. This client check just keeps the UI honest.
  var _role = _currentUser && _currentUser.role;
  if (_role !== 'owner' && _role !== 'manager') {
    showToast('Only an owner or manager can remove team members.', 'error', 5000);
    return;
  }
  if(!(await showConfirm('Remove team member?\n\nTheir ProBid login (if they have one) is removed too, so no stray login is left behind. The roster entry is hidden and can be restored by an owner or manager — but a restored person would be re-invited for a new login.', { title:'Remove team member', okLabel:'Remove', danger:true }))) return;   // r368: in-app dialog
  var _delMember = (DB.team||[]).find(function(t){ return t.id==id; });
  var _delEmail  = _delMember && _delMember.email;
  if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
  if (!DB.deletedIds.team) DB.deletedIds.team = [];
  if (DB.deletedIds.team.indexOf(id) < 0) DB.deletedIds.team.push(id);
  DB.team = DB.team.filter(function(t){ return t.id != id; });
  saveDB();
  if (window._syncTimer) { clearTimeout(window._syncTimer); window._syncTimer = null; }
  if (_sb && _currentUser) {
    // Authorized soft-delete: role check + audit, recoverable. Was a raw hard DELETE
    // that any signed-in user could invoke and the server confirmed.
    _sb.rpc('soft_delete_team', { p_id: id }).then(function(r){
      if (r && r.error) { console.warn('[Delete] soft_delete_team:', r.error.message); showToast('Cloud removal pending ('+r.error.message+') — will retry on next sync.', 'error', 6000); }
      else if (_delEmail && _role === 'owner') {
        // Remove the matching LOGIN too, so a deleted member never leaves an orphaned login.
        // Owner-gated edge function; a no-op if they had no login. (Owner guard inside it.)
        _sb.functions.invoke('admin-delete-login', { body: { email: _delEmail } }).then(function(fr){
          if (fr && fr.error) { console.warn('[Delete] login removal:', fr.error.message); }
          var el=document.getElementById('user-access-panel');
          if (el && el.style.display!=='none' && typeof renderUserAccessPanel==='function') renderUserAccessPanel();
        }).catch(function(e){ console.warn('[Delete] login removal:', e.message||e); });
      }
      if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 300);
    });
  }
  renderTeam();
  showToast('Team member removed (recoverable)', 'info');
  if (_delEmail && _role === 'manager') {
    showToast('Heads-up: ask an owner to remove this person’s login in Team → User Login Access (managers can’t delete logins).', 'info', 8000);
  }
}


// ---- CATALOG ----
var _pumActive = false;
// r229: sortable table view. Click a column header to sort; click again to flip direction.
var _catSortKey = 'name';
var _catSortDir = 1;   // 1 = ascending, -1 = descending
function catSort(key){
  if (_catSortKey === key) _catSortDir = -_catSortDir;
  else { _catSortKey = key; _catSortDir = 1; }
  renderCatalog();
}

function renderCatalog() {
  var search = (document.getElementById('cat-search')||{}).value || '';
  var filter = (document.getElementById('cat-filter')||{}).value || '';
  var vfilter= (document.getElementById('cat-vfilter')||{}).value || '';
  var list   = DB.catalog.slice();
  if (search) { var sl=search.toLowerCase(); list=list.filter(function(i){return (i.name||'').toLowerCase().includes(sl)||(i.cat||'').toLowerCase().includes(sl)||(i.vendor||'').toLowerCase().includes(sl)||(i.part||i.partNum||'').toLowerCase().includes(sl);}); }
  if (filter) list = list.filter(function(i){return (i.cat||'')===filter;});
  if (vfilter) list = list.filter(function(i){return (i.vendor||'')===vfilter;});
  var grid = document.getElementById('catalog-grid');
  if (!grid) return;
  // r422 (Addendum 4 rule 98): Edit / + Add Item follow "Edit Price Catalog" — the database enforces the same switch
  var _catCanEdit = (typeof hasPermission !== 'function') || hasPermission('settings.catalog');
  var _catAdd = document.querySelector('[data-action="newCatalogItem"]'); if (_catAdd) _catAdd.style.display = _catCanEdit ? '' : 'none';
  grid.style.display = 'block';   // r229: table view overrides the .catalog-grid CSS grid
  if (_pumActive) grid.classList.add('price-update-mode'); else grid.classList.remove('price-update-mode');

  if (!list.length) {
    grid.innerHTML = '<div class="empty-state"><div class="empty-icon">📦</div><p>No catalog items found.</p></div>';
  } else {
    // ---- r229: SORTABLE TABLE VIEW (replaces the card grid; scales to the ~800-item catalog) ----
    var sk = _catSortKey, sd = _catSortDir;
    var _sval = function(it){
      switch(sk){
        case 'vendor': return (it.vendor||'').toLowerCase();
        case 'part':   return (it.part||it.partNum||'').toLowerCase();
        case 'cat':    return (it.cat||'').toLowerCase();
        case 'msrp':   return (it.msrp!=null ? it.msrp : -1);
        case 'mc':     return (it.mc||0);
        case 'lh':     return (it.lh||0);
        default:       return (it.name||'').toLowerCase();
      }
    };
    list.sort(function(a,b){
      var va=_sval(a), vb=_sval(b);
      if (typeof va==='number' && typeof vb==='number') return (va-vb)*sd;
      return String(va).localeCompare(String(vb))*sd;
    });
    var _arrow = function(k){ return sk===k ? (sd>0?' ▲':' ▼') : ''; };
    var _th = function(k,lbl,al){
      return '<th onclick="catSort(\''+k+'\')" title="Sort by '+lbl+'" style="position:sticky;top:0;background:#eef3f8;z-index:1;padding:8px 10px;text-align:'+(al||'left')+';font-size:11px;color:'+(sk===k?'#1565c0':'#546e7a')+';text-transform:uppercase;font-weight:700;cursor:pointer;white-space:nowrap;border-bottom:2px solid #d9e2ec;user-select:none">'+lbl+_arrow(k)+'</th>';
    };
    var rows = list.map(function(item){
      var _isMsrp = (item.priceMode==='msrp') || (item.msrp!=null);
      var _dispName = item.name || '';
      if (item.vendor && _dispName.indexOf(item.vendor + ' ') === 0) _dispName = _dispName.slice(item.vendor.length + 1);
      var _part = item.part||item.partNum||'';
      var vendCell = item.vendor
        ? '<span style="display:inline-block;background:#e3f2fd;color:#1565c0;font-weight:700;font-size:10px;padding:1px 6px;border-radius:4px">'+escHtml(item.vendor)+'</span>'
        : '<span style="color:#cfd8e3">—</span>';
      var msrpCell = _pumActive
        ? (_isMsrp ? '<input type="number" data-pumid="'+item.id+'" data-pumfield="msrp" value="'+(item.msrp!=null?item.msrp:'')+'" min="0" step="0.01" style="width:84px;text-align:right" title="MSRP (list price)">' : '<span style="color:#cfd8e3">—</span>')
        : (_isMsrp ? '<span style="color:#2e7d32;font-weight:700;font-family:ui-monospace,Menlo,Consolas,monospace">'+fmt(item.msrp||0)+'</span>' : '<span style="color:#cfd8e3">—</span>');
      var costCell = _pumActive
        ? '<input type="number" data-pumid="'+item.id+'" data-pumfield="mc" value="'+(item.mc||0)+'" min="0" step="0.01" style="width:84px;text-align:right" title="Material cost">'
        : '<span style="font-family:ui-monospace,Menlo,Consolas,monospace">'+fmt(item.mc||0)+'</span>';
      var lhCell = _pumActive
        ? '<input type="number" data-pumid="'+item.id+'" data-pumfield="lh" value="'+(item.lh||0)+'" min="0" step="0.25" style="width:60px;text-align:right" title="Labor hours">'
        : ((item.lh||0)+' hr');
      return '<tr data-catid="'+item.id+'" style="border-bottom:1px solid #f0f4f8">'
        + '<td style="padding:7px 10px;white-space:nowrap">'+vendCell+'</td>'
        + '<td style="padding:7px 10px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;color:#1565c0;white-space:nowrap">'+escHtml(_part)+'</td>'
        + '<td style="padding:7px 10px;font-size:13px;color:#263238">'+escHtml(_dispName)+'</td>'
        + '<td style="padding:7px 10px;font-size:12px;color:#546e7a;white-space:nowrap">'+escHtml(item.cat||'')+'</td>'
        + '<td style="padding:7px 10px;text-align:right;white-space:nowrap;font-size:12.5px">'+msrpCell+'</td>'
        + '<td style="padding:7px 10px;text-align:right;white-space:nowrap;font-size:12.5px">'+costCell+'</td>'
        + '<td style="padding:7px 10px;text-align:right;white-space:nowrap;font-size:12px;color:#455a64">'+lhCell+'</td>'
        + '<td style="padding:6px 10px;text-align:right;white-space:nowrap">'
        +   '<button class="btn btn-primary btn-sm" data-action="addCatToQQ" data-id="'+item.id+'" style="margin-right:4px">+ Add</button>'
        +   (_catCanEdit?'<button class="cat-edit-btn" data-action="editCatalogItem" data-id="'+item.id+'">Edit</button>':'')
        + '</td></tr>';
    }).join('');
    grid.innerHTML =
      '<div style="font-size:12px;color:#78909c;margin-bottom:6px">'+list.length+' item'+(list.length!==1?'s':'')+(DB.catalog.length!==list.length?(' of '+DB.catalog.length):'')+'</div>'
      + '<div style="overflow:auto;max-height:68vh;border:1px solid #e8edf3;border-radius:8px">'
      + '<table style="width:100%;border-collapse:collapse;font-size:13px;background:#fff">'
      + '<thead><tr>'
      +   _th('vendor','Vendor') + _th('part','Model') + _th('name','Name') + _th('cat','Category')
      +   _th('msrp','MSRP','right') + _th('mc','Cost','right') + _th('lh','Labor','right')
      +   '<th style="position:sticky;top:0;background:#eef3f8;z-index:1;border-bottom:2px solid #d9e2ec"></th>'
      + '</tr></thead>'
      + '<tbody>' + rows + '</tbody></table></div>';
  }

  // Update category filter
  var cats = [];
  DB.catalog.forEach(function(i){ if(cats.indexOf(i.cat||'General')<0) cats.push(i.cat||'General'); });
  cats.sort();
  var cf = document.getElementById('cat-filter');
  if (cf) { cf.innerHTML = '<option value="">All Categories</option>' + cats.map(function(c){return '<option value="'+escHtml(c)+'">'+escHtml(c)+'</option>';}).join(''); if(filter) cf.value=filter; }

  // Vendor filter — populated from whatever vendors exist in the catalog (Verkada, Rhombus, etc.)
  var vends = [];
  DB.catalog.forEach(function(i){ if(i.vendor && vends.indexOf(i.vendor)<0) vends.push(i.vendor); });
  vends.sort();
  var vf = document.getElementById('cat-vfilter');
  if (vf) { vf.innerHTML = '<option value="">All Vendors</option>' + vends.map(function(v){return '<option value="'+escHtml(v)+'">'+escHtml(v)+'</option>';}).join(''); if(vfilter) vf.value=vfilter; }
}

function togglePriceUpdateMode() {
  _pumActive = !_pumActive;
  var banner = document.getElementById('pum-banner');
  var btn    = document.getElementById('pum-toggle-btn');
  if (banner) banner.style.display = _pumActive ? 'flex' : 'none';
  if (btn) {
    btn.textContent = _pumActive ? '✕ Exit Price Mode' : '✏️ Price Update Mode';
    btn.style.background  = _pumActive ? '#fff3e0' : '';
    btn.style.borderColor = _pumActive ? '#f57f17' : '';
    btn.style.color       = _pumActive ? '#e65100' : '';
  }
  renderCatalog();
}

function savePriceUpdates() {
  var inputs = document.querySelectorAll('[data-pumid]');
  var changed = 0;
  inputs.forEach(function(input){
    var id    = input.getAttribute('data-pumid');
    var field = input.getAttribute('data-pumfield');
    var val   = parseFloat(input.value) || 0;
    var item  = DB.catalog.find(function(i){ return i.id===id; });
    if (item && item[field] !== val) { item[field] = val; changed++; }
  });
  saveDB();
  _pumActive = false;
  var banner = document.getElementById('pum-banner');
  var btn    = document.getElementById('pum-toggle-btn');
  if (banner) banner.style.display = 'none';
  if (btn)    { btn.textContent = '✏️ Price Update Mode'; btn.style.background=''; btn.style.borderColor=''; btn.style.color=''; }
  renderCatalog();
  // Flash confirmation
  var result = document.getElementById('catalog-import-result');
  if (result) {
    result.style.display='block'; result.style.background='#e8f5e9'; result.style.border='1px solid #a5d6a7'; result.style.color='#2e7d32';
    result.textContent = '✓ Saved ' + changed + ' price change' + (changed!==1?'s':'') + ' to ' + (inputs.length/2) + ' catalog items.';
    setTimeout(function(){ result.style.display='none'; }, 4000);
  }
}

// Wave 2e (quote side): expand a kit into individual quote line items — one per component, each priced
// the normal way a material/labor line is (the quote's own margin applies), consistent with decision #3.
function _expandKitToQuoteRows(kit, kitQty) {
  const comps = kit.kitComponents || [];
  const mult = parseFloat(kitQty) || 1;
  let n = 0;
  comps.forEach(function(k){
    const ci = DB.catalog.find(function(x){ return String(x.id)===String(k.itemId); });
    const nm  = k.name || (ci && ci.name) || 'Component';
    const cat = (ci && ci.cat) || 'Material';
    const unit= (ci && ci.unit) || 'ea';
    const mc  = ci ? (ci.mc!=null ? ci.mc : (ci.cost||0)) : 0;
    const lh  = ci ? (ci.lh||ci.hours||0) : 0;
    addRow(newLI(nm, cat, (parseFloat(k.qty)||1)*mult, unit, mc, lh));
    n++;
  });
  return n;
}

function addCatToQQ(id, skipNav) {
  const item = DB.catalog.find(function(i){return i.id==id});
  if (!item) return;
  if (item.itemType === 'kit') {
    const n = _expandKitToQuoteRows(item, 1);
    if (typeof showToast === 'function') showToast(item.name + ' expanded to ' + n + ' line' + (n!==1?'s':''), 'success');
  } else {
    var li = newLI(item.name, item.cat, 1, item.unit||'ea', item.mc||0, item.lh||0);
    // r227: MSRP-priced item → remember vendor/msrp so the deal-reg discount can drive its cost.
    if (item.priceMode === 'msrp') {
      li.vendor = item.vendor || '';
      li.priceMode = 'msrp';
      li.msrp = (item.msrp != null ? item.msrp : null);
      var _d = (li.vendor && typeof quoteVendorDiscounts !== 'undefined' && quoteVendorDiscounts[li.vendor]) ? quoteVendorDiscounts[li.vendor] : 0;
      if (li.msrp != null) li.mc = Math.round(li.msrp * (1 - _d) * 100) / 100;   // cost = MSRP − current deal-reg discount (0% until set)
    }
    addRow(li);
  }
  if (!skipNav) goPage('qq');   // r230: typeahead adds in-place (skipNav) so the view doesn't jump to the top
}

// ── r227: Deal-registration discount per vendor ───────────────────────────
// MSRP-priced lines carry {vendor, msrp, priceMode:'msrp'}. The estimator sets one % off MSRP per
// vendor on THIS quote; cost = MSRP × (1 − %). The existing markup/margin then produces the sell price.
// Resolve a line's MSRP identity. A line added from an OLDER catalog state, or on a quote saved
// before the per-line MSRP tag existed, can lack {vendor,msrp,priceMode} even though it IS a catalog
// MSRP item — so the deal-reg box would silently omit that vendor. Match such a line to the CURRENT
// catalog by part# (or exact name) and back-fill the tag so the panel includes it (old quotes self-heal).
function _qqLineMsrp(it) {
  if (!it) return null;
  if (it.priceMode === 'msrp' && it.vendor && it.msrp != null) return { vendor: it.vendor, msrp: it.msrp };
  var cat = (typeof DB !== 'undefined' && DB.catalog) ? DB.catalog : [];
  var p = it.part || it.partNum || '';
  var c = cat.find(function(x){
    if (!(x && x.priceMode === 'msrp' && x.vendor && x.msrp != null)) return false;
    if (p && (x.part === p || x.partNum === p)) return true;
    if (it.desc && x.name && x.name === it.desc) return true;
    return false;
  });
  if (c) { it.vendor = c.vendor; it.msrp = c.msrp; it.priceMode = 'msrp'; return { vendor: c.vendor, msrp: c.msrp }; }
  return null;
}
function _qqMsrpVendors() {
  var vends = [];
  (lineItems || []).forEach(function(it){
    var m = _qqLineMsrp(it);
    if (m && vends.indexOf(m.vendor) < 0) vends.push(m.vendor);
  });
  return vends.sort();
}
// r707: one row per MSRP vendor on a saved/preview quote: {vendor, pct (0-100), n, msrpSub, costSub}.
// Reads the quote object (q.items + q.vendorDiscounts), not the open editor, so the internal copy works anywhere.
function qqVendorDiscountRows(q) {
  var by = {}, order = [];
  var disc = (q && q.vendorDiscounts && typeof q.vendorDiscounts === 'object') ? q.vendorDiscounts : {};
  ((q && q.items) || []).forEach(function(it0){
    var it = Object.assign({}, it0);
    var m = (typeof _qqLineMsrp === 'function') ? _qqLineMsrp(it) : ((it.priceMode === 'msrp' && it.vendor && it.msrp != null) ? { vendor: it.vendor, msrp: it.msrp } : null);
    if (!m) return;
    var qty = parseFloat(it.qty) || 0;
    if (!by[m.vendor]) { by[m.vendor] = { vendor: m.vendor, pct: Math.round((parseFloat(disc[m.vendor]) || 0) * 10000) / 100, n: 0, msrpSub: 0, costSub: 0 }; order.push(m.vendor); }
    var r = by[m.vendor]; r.n++; r.msrpSub += (parseFloat(m.msrp) || 0) * qty; r.costSub += (parseFloat(it.mc) || 0) * qty;
  });
  return order.sort().map(function(v){ return by[v]; });
}
function _recomputeVendorLines(vendor) {
  var disc = (quoteVendorDiscounts && quoteVendorDiscounts[vendor]) ? quoteVendorDiscounts[vendor] : 0;
  (lineItems || []).forEach(function(it){
    var m = _qqLineMsrp(it);
    if (m && m.vendor === vendor) {
      it.mc = Math.round(m.msrp * (1 - disc) * 100) / 100;
    }
  });
}
function setVendorDiscount(vendor, pctStr) {
  var pct = parseFloat(pctStr); if (isNaN(pct)) pct = 0;
  pct = Math.max(0, Math.min(100, pct));
  if (typeof quoteVendorDiscounts === 'undefined' || !quoteVendorDiscounts) quoteVendorDiscounts = {};
  quoteVendorDiscounts[vendor] = pct / 100;
  _recomputeVendorLines(vendor);
  if (typeof renderLI === 'function') renderLI();         // re-renders lines AND this panel
  if (typeof calcTotals === 'function') calcTotals();
  if (typeof updateQQStage3UI === 'function') updateQQStage3UI();   // r227: refresh the sticky total bar too (calcTotals alone doesn't)
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Deal-reg discount changed');
}
function renderDealRegPanel() {
  var el = document.getElementById('dealreg-discount-panel');
  if (!el) return;
  var vends = _qqMsrpVendors();
  if (!vends.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = 'block';
  var rows = vends.map(function(v){
    var disc = (quoteVendorDiscounts && quoteVendorDiscounts[v]) ? quoteVendorDiscounts[v] : 0;
    var n = 0, msrpSub = 0, costSub = 0;
    (lineItems || []).forEach(function(it){
      var m = _qqLineMsrp(it);
      if (m && m.vendor === v) {
        var qty = parseFloat(it.qty) || 0; n++; msrpSub += m.msrp * qty; costSub += (parseFloat(it.mc)||0) * qty;
      }
    });
    return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:6px 0;border-top:1px solid #eef2f7">'
      + '<span style="min-width:84px;font-weight:700;color:#1565c0">' + escHtml(v) + '</span>'
      + '<label style="font-size:12px;color:#37474f;white-space:nowrap">'
      +   '<input type="number" min="0" max="100" step="0.5" value="' + (disc ? (Math.round(disc*1000)/10) : '') + '" '
      +     'onchange="setVendorDiscount(\'' + escHtml(v) + '\',this.value)" '
      +     'style="width:64px;padding:4px 6px;border:1px solid #cfd8e3;border-radius:5px;font-size:13px;text-align:right" placeholder="0"> % off MSRP'
      + '</label>'
      + '<span style="font-size:11px;color:#78909c">' + n + ' item' + (n!==1?'s':'') + ' · MSRP ' + fmt(msrpSub) + ' → cost <strong style="color:#2e7d32">' + fmt(costSub) + '</strong></span>'
      + '</div>';
  }).join('');
  el.innerHTML = '<div style="background:#f1f8ff;border:1px solid #d6e8fb;border-radius:8px;padding:10px 12px;margin-bottom:12px">'
    + '<div style="font-size:12px;font-weight:700;color:#0d47a1;margin-bottom:2px">🏷️ Deal Registration Discount '
    +   '<span style="font-weight:400;color:#78909c">— your cost = MSRP − discount, then your markup applies</span></div>'
    + rows
    + '</div>';
}

// ── r230: Typeahead "add to quote" ────────────────────────────────────────
// Type a part #/name/vendor in the quote's Line Items card → instant matches → Enter/click adds the
// line via addCatToQQ (which carries vendor/msrp/priceMode so the deal-reg discount applies). Keeps
// focus after each add for rapid line-building without opening the catalog page.
var _qqTaMatches = [];
var _qqTaIdx = -1;
function qqTypeaheadInput(){
  var inp = document.getElementById('qq-ta-input');
  var box = document.getElementById('qq-ta-results');
  if (!inp || !box) return;
  var q = (inp.value||'').trim().toLowerCase();
  if (q.length < 2) { _qqTaMatches = []; _qqTaIdx = -1; qqTypeaheadRender(); return; }
  var terms = q.split(/\s+/);
  var matched = (DB.catalog||[]).filter(function(c){
    if (!c || c.active === false) return false;
    var hay = ((c.name||'')+' '+(c.part||c.partNum||'')+' '+(c.vendor||'')+' '+(c.cat||'')).toLowerCase();
    return terms.every(function(t){ return hay.indexOf(t) >= 0; });
  });
  // Rank: exact part# > part# starts-with > name starts-with > part# contains > anything else.
  // So "R520" surfaces the R520 camera before an accessory that only says "for R520" in its name.
  var _score = function(c){
    var part = (c.part||c.partNum||'').toLowerCase();
    var name = (c.name||'').toLowerCase();
    var vend = (c.vendor||'').toLowerCase();
    var nameNoVend = (vend && name.indexOf(vend+' ')===0) ? name.slice(vend.length+1) : name;
    if (part === q) return 0;
    if (part.indexOf(q) === 0) return 1;
    if (nameNoVend.indexOf(q) === 0 || name.indexOf(q) === 0) return 2;
    if (part.indexOf(q) >= 0) return 3;
    return 4;
  };
  matched.sort(function(a,b){ return _score(a) - _score(b); });
  _qqTaMatches = matched.slice(0, 12);
  _qqTaIdx = _qqTaMatches.length ? 0 : -1;
  qqTypeaheadRender();
}
function qqTypeaheadRender(){
  var box = document.getElementById('qq-ta-results');
  if (!box) return;
  if (!_qqTaMatches.length) { box.style.display='none'; box.innerHTML=''; return; }
  box.style.display = 'block';
  box.innerHTML = _qqTaMatches.map(function(c,i){
    var _isMsrp = (c.priceMode==='msrp') || (c.msrp!=null);
    var price = _isMsrp ? ('MSRP ' + fmt(c.msrp||0)) : fmt(c.mc||0);
    var vend = c.vendor ? '<span style="background:#e3f2fd;color:#1565c0;font-weight:700;font-size:10px;padding:1px 6px;border-radius:4px;margin-right:6px;flex-shrink:0">'+escHtml(c.vendor)+'</span>' : '';
    var part = (c.part||c.partNum) ? '<span style="font-family:ui-monospace,Menlo,Consolas,monospace;color:#1565c0;font-size:12px;margin-right:6px;flex-shrink:0">'+escHtml(c.part||c.partNum)+'</span>' : '';
    var nm = c.name||''; if (c.vendor && nm.indexOf(c.vendor+' ')===0) nm = nm.slice(c.vendor.length+1);
    return '<div data-taidx="'+i+'" onmousedown="event.preventDefault();qqTypeaheadAdd('+i+')" onmouseover="qqTaHover('+i+')" '
      + 'style="display:flex;align-items:center;gap:4px;padding:8px 12px;cursor:pointer;border-bottom:1px solid #f0f4f8;'+(i===_qqTaIdx?'background:#eef6ff':'')+'">'
      + vend + part
      + '<span style="flex:1;font-size:13px;color:#263238;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml(nm)+'</span>'
      + '<span style="font-size:12px;color:#2e7d32;font-weight:600;white-space:nowrap;flex-shrink:0">'+price+'</span>'
      + '</div>';
  }).join('');
}
// r611 (live story run 12/20, measured: 10 re-draws a second with the mouse resting on one row): hovering re-drew the whole
// list, the row under the pointer was replaced, that fired another hover… — so a MOUSE CLICK on a result never added the line
// (only Enter did). Hover now only moves the highlight in place.
function qqTaHover(i){
  if (_qqTaIdx === i) return;
  _qqTaIdx = i;
  var rows = document.querySelectorAll('#qq-ta-results [data-taidx]');
  Array.prototype.forEach.call(rows, function(el){ el.style.background = (+el.getAttribute('data-taidx') === i) ? '#eef6ff' : ''; });
}
function qqTypeaheadAdd(i){
  var c = _qqTaMatches[i]; if (!c) return;
  addCatToQQ(c.id, true);   // skipNav: carries vendor/msrp/priceMode, applies deal-reg discount, stays in place
  var inp = document.getElementById('qq-ta-input');
  qqTypeaheadClose();
  if (inp) { inp.value=''; setTimeout(function(){ try{ inp.focus(); }catch(e){} }, 0); }  // ready for the next add
  if (typeof showToast === 'function') showToast('Added: ' + (c.name||'item'), 'success', 1200);
}
function qqTypeaheadClose(){
  var box = document.getElementById('qq-ta-results');
  if (box) { box.style.display='none'; box.innerHTML=''; }
  _qqTaMatches = []; _qqTaIdx = -1;
}
function qqTypeaheadKey(e){
  var box = document.getElementById('qq-ta-results');
  if (!box || box.style.display==='none') return;
  if (e.key==='ArrowDown') { e.preventDefault(); _qqTaIdx = Math.min(_qqTaIdx+1, _qqTaMatches.length-1); qqTypeaheadRender(); }
  else if (e.key==='ArrowUp') { e.preventDefault(); _qqTaIdx = Math.max(_qqTaIdx-1, 0); qqTypeaheadRender(); }
  else if (e.key==='Enter') { e.preventDefault(); if (_qqTaIdx>=0) qqTypeaheadAdd(_qqTaIdx); }
  else if (e.key==='Escape') { qqTypeaheadClose(); }
}

function newCatalogItem(){if(typeof hasPermission==='function'&&!hasPermission('settings.catalog')){showToast('You do not have permission to edit the price catalog','error');return;}   /* r422 */document.getElementById('cat-modal-title').textContent='New Catalog Item';['m-caname','m-cacat','m-caunit','m-canotes','m-caid','m-cavendor','m-capart','m-camsrp'].forEach(function(id){const el=document.getElementById(id);if(el)el.value='';});const mc=document.getElementById('m-camc');if(mc)mc.value=0;const lh=document.getElementById('m-calh');if(lh)lh.value=0;const pm=document.getElementById('m-capricemode');if(pm)pm.checked=false;openModal('modal-catalog-item');}
function editCatalogItem(id){if(typeof hasPermission==='function'&&!hasPermission('settings.catalog')){showToast('You do not have permission to edit the price catalog','error');return;}   /* r422 */const item=DB.catalog.find(function(x){return x.id==id});if(!item)return;document.getElementById('cat-modal-title').textContent='Edit Item';function sv(eid,v){const el=document.getElementById(eid);if(el)el.value=(v!==undefined&&v!==null)?v:'';}sv('m-caname',item.name);sv('m-cacat',item.cat);sv('m-caunit',item.unit);sv('m-camc',item.mc||0);sv('m-calh',item.lh||0);sv('m-canotes',item.notes);sv('m-caid',item.id);sv('m-cavendor',item.vendor);sv('m-capart',item.part||item.partNum);sv('m-camsrp',item.msrp!=null?item.msrp:'');const pm=document.getElementById('m-capricemode');if(pm)pm.checked=(item.priceMode==='msrp');openModal('modal-catalog-item');}
// r226: PRESERVE existing fields on save (Object.assign from the existing record) so editing a loaded
// Verkada/Rhombus item through this quick form no longer wipes vendor/part/msrp/stock fields — same bug
// class as the customer-save wipe (r221). Also wires the new Vendor / Part / MSRP / MSRP-priced fields.
function saveCatalogItem(){if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if(typeof hasPermission==='function'&&!hasPermission('settings.catalog')){showToast('You do not have permission to edit the price catalog','error');return;}
  const id=document.getElementById('m-caid').value;
  const name=document.getElementById('m-caname').value;
  if(!name.trim()){showToast('Name required.','error'); return;}
  const _existing = id ? (DB.catalog.find(function(i){return i.id==id})||{}) : {};
  const _mc = parseFloat(document.getElementById('m-camc').value)||0;
  const _part = (document.getElementById('m-capart')||{}).value||'';
  const _msrpRaw = (document.getElementById('m-camsrp')||{}).value;
  const _msrp = (_msrpRaw===''||_msrpRaw==null) ? null : (parseFloat(_msrpRaw)||0);
  const _priceMode = ((document.getElementById('m-capricemode')||{}).checked) ? 'msrp' : 'cost';
  const data=Object.assign({}, _existing, {
    id:id||Date.now().toString(),
    name,
    cat:document.getElementById('m-cacat').value||'General',
    unit:document.getElementById('m-caunit').value||'ea',
    mc:_mc, cost:_mc,
    lh:parseFloat(document.getElementById('m-calh').value)||0,
    notes:document.getElementById('m-canotes').value,
    vendor:(document.getElementById('m-cavendor')||{}).value||'',
    part:_part, partNum:_part,
    msrp:_msrp,
    priceMode:_priceMode
  });
  if(id){const idx=DB.catalog.findIndex(function(i){return i.id==id});if(idx>=0)DB.catalog[idx]=data;else DB.catalog.push(data);}else DB.catalog.push(data);
  saveDB();closeModal('modal-catalog-item');renderCatalog();
}
async function delCatalogItem(id){
  if(typeof hasPermission==='function'&&!hasPermission('settings.catalog')){showToast('You do not have permission to edit the price catalog','error');return;}
  if(!(await showConfirm('Delete catalog item?', { title:'Delete catalog item', okLabel:'Delete', danger:true })))return;   // r368: in-app dialog
  DB.catalog=DB.catalog.filter(function(i){return i.id!=id});
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.catalog)DB.deletedIds.catalog=[];
  if(DB.deletedIds.catalog.indexOf(id)<0)DB.deletedIds.catalog.push(id);
  saveDB();
  // Soft-delete in the cloud (is_active=false) so it doesn't resurrect on the next pull.
  if(_sb&&_currentUser){ _sb.from('catalog').update({is_active:false}).eq('id',id).then(function(r){ if(r&&r.error)console.warn('[Delete] catalog:',r.error.message); if(typeof pushAllToCloud==='function')setTimeout(pushAllToCloud,300); }); }
  renderCatalog();
}

// ---- CATALOG PICKER MODAL ----
function openCatalog() {
  // Build category dropdown ONCE when modal opens
  const cpCat = document.getElementById('cp-cat');
  if (cpCat) {
    const cats = [...new Set(DB.catalog.map(function(i){return i.cat||'General'}))].sort();
    cpCat.innerHTML = '<option value="">All Categories</option>' + cats.map(function(c){
      return '<option value="'+escHtml(c)+'">'+escHtml(c)+'</option>';
    }).join('');
    cpCat.value = ''; // reset to All on open
  }
  // Clear search on open
  const cpSearch = document.getElementById('cp-search');
  if (cpSearch) cpSearch.value = '';
  renderCPick();
  openModal('modal-catalog-pick');
}

function renderCPick() {
  const search = (document.getElementById('cp-search')||{}).value || '';
  const cpCat  = document.getElementById('cp-cat');
  const cat    = cpCat ? cpCat.value : '';

  let list = DB.catalog.slice();
  if (search) {
    const sl = search.toLowerCase();
    list = list.filter(function(i){ return (i.name||'').toLowerCase().includes(sl) || (i.cat||'').toLowerCase().includes(sl); });
  }
  if (cat) list = list.filter(function(i){ return (i.cat||'') === cat; });

  const cpList = document.getElementById('cp-list');
  if (!cpList) return;

  if (!list.length) {
    cpList.innerHTML = '<div style="text-align:center;padding:20px;color:#90a4ae">No items found.</div>';
    return;
  }

  cpList.innerHTML = list.map(function(item){
    var isKit = item.itemType === 'kit';
    var kitN = isKit ? ((item.kitComponents||[]).length) : 0;
    var sub = isKit
      ? '📦 Kit / bundle &nbsp;·&nbsp; ' + kitN + ' component' + (kitN!==1?'s':'') + ' (expands into line items)'
      : escHtml(item.cat||'General') + ' &nbsp;·&nbsp; Mat: ' + fmt(item.mc||0) + ' &nbsp;·&nbsp; ' + (item.lh||0) + ' hrs &nbsp;·&nbsp; ' + escHtml(item.unit||'ea');
    return '<div class="cpick-row" data-cpid="' + item.id + '" style="display:flex;align-items:center;gap:10px;padding:10px 6px;border-bottom:1px solid #f0f0f0;cursor:pointer">' +
      '<input type="checkbox" data-cpid="' + item.id + '" style="width:18px;height:18px;flex-shrink:0">' +
      '<div style="flex:1;min-width:0">' +
        '<div style="font-weight:600;font-size:13px;color:#0d1b2a">' + (isKit?'📦 ':'') + escHtml(item.name||'(no name)') + '</div>' +
        '<div style="font-size:11px;color:#90a4ae;margin-top:2px">' + sub + '</div>' +
      '</div>' +
      '<div style="font-size:12px;font-weight:700;color:#1565c0;flex-shrink:0">' + (isKit ? '' : fmt(item.mc||0)) + '</div>' +
    '</div>';
  }).join('');
}
function addFromCatalog() {
  const checked = document.querySelectorAll('#cp-list input[type=checkbox]:checked');
  checked.forEach(function(cb) {
    const id = cb.getAttribute('data-cpid');
    const item = DB.catalog.find(function(i){return i.id==id});
    if (!item) return;
    if (item.itemType === 'kit') _expandKitToQuoteRows(item, 1);   // Wave 2e: kit → component lines
    else addRow(newLI(item.name, item.cat, 1, item.unit||'ea', item.mc||0, item.lh||0));
  });
  closeModal('modal-catalog-pick');
  calcTotals();
}

// =============================================
// TEMPLATE LIBRARY
// =============================================

// Category definitions — icon, label, order
var TLIB_CATEGORIES = [
  { id:'Structured Wiring', icon:'🔌', label:'Structured Wiring' },
  { id:'Networking',        icon:'🌐', label:'Networking' },
  { id:'Security',          icon:'📷', label:'Security / Cameras' },
  { id:'Access Control',    icon:'🚪', label:'Access Control' },
  { id:'Infrastructure',    icon:'🖥️', label:'Infrastructure / IDF' },
  { id:'Service',           icon:'🔧', label:'Service' },
  { id:'Custom',            icon:'⭐', label:'Custom' },
];

// Merge duplicate display labels
function getTlibCategoryInfo(catId) {
  const match = TLIB_CATEGORIES.find(function(c){ return c.id === catId; });
  if (match) return match;
  return { id: catId, icon: '📐', label: catId || 'Uncategorized' };
}

// =============================================
// V8 COMMAND CENTER TEMPLATE LIBRARY
// =============================================

let tlibSelectedIds  = new Set();
let tlibActiveCat    = 'starred';   // default to starred on open
let tlibActiveId     = null;        // currently previewed template id
let _tlibSearch      = '';

// Usage tracking — stored in DB.settings.tlibUsage = { tplId: {count, lastUsed} }
function tlibGetUsage(id) {
  if (!DB.settings.tlibUsage) DB.settings.tlibUsage = {};
  return DB.settings.tlibUsage[id] || { count: 0, lastUsed: 0 };
}
function tlibRecordUse(id) {
  if (!DB.settings.tlibUsage) DB.settings.tlibUsage = {};
  const u = tlibGetUsage(id);
  DB.settings.tlibUsage[id] = { count: u.count + 1, lastUsed: Date.now() };
  saveDB();
}
function tlibIsFav(id) {
  return (DB.settings.favTemplates || []).includes(id);
}
function tlibToggleFav(event, id) {
  if (event) event.stopPropagation();
  if (!DB.settings.favTemplates) DB.settings.favTemplates = [];
  const idx = DB.settings.favTemplates.indexOf(id);
  if (idx >= 0) DB.settings.favTemplates.splice(idx, 1);
  else           DB.settings.favTemplates.unshift(id);
  saveDB();
  renderTplLibrary();
}

// ---- MAIN RENDER ----
// r701: until the person picks a category, open on Starred only when something is starred — with nothing starred the quote's
// Template Library read "No starred templates yet" and looked empty (Eric, 12/29: "no templates").
var _tlibCatPicked = false;
function _tlibFirstCat() {
  if (_tlibCatPicked) return tlibActiveCat;
  var fav = (DB.settings && DB.settings.favTemplates) || [];
  return (DB.templates || []).some(function(t){ return fav.indexOf(t.id) >= 0; }) ? 'starred' : 'all';
}
function renderTplLibrary() {
  tlibActiveCat = _tlibFirstCat();
  _buildTlibNav();
  _buildTlibList();
  _buildTlibPreview(tlibActiveId);
  _updateSelectBar();
}

function _buildTlibNav() {
  const nav = document.getElementById('tlib-nav');
  if (!nav) return;

  const favIds  = DB.settings.favTemplates || [];
  const favCount= favIds.filter(function(id){ return DB.templates.find(function(t){ return t.id===id; }); }).length;

  // Build category counts
  const catMap = {};
  DB.templates.forEach(function(t){
    const c = t.cat || 'Custom';
    catMap[c] = (catMap[c] || 0) + 1;
  });

  // Order by TLIB_CATEGORIES then alpha for unknown
  const orderedCats = Object.keys(catMap).sort(function(a, b){
    const ai = TLIB_CATEGORIES.findIndex(function(c){ return c.id === a; });
    const bi = TLIB_CATEGORIES.findIndex(function(c){ return c.id === b; });
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });

  let html = '';

  // Starred row
  html += '<div class="tlib-nav-item starred' + (tlibActiveCat === 'starred' ? ' active' : '') + '" onclick="tlibSetCat(\'starred\')">' +
    '<span class="tlib-nav-icon">⭐</span>' +
    '<span class="tlib-nav-label">Starred</span>' +
    '<span class="tlib-nav-count">' + favCount + '</span></div>';

  // All row
  html += '<div class="tlib-nav-item' + (tlibActiveCat === 'all' ? ' active' : '') + '" onclick="tlibSetCat(\'all\')">' +
    '<span class="tlib-nav-icon">📋</span>' +
    '<span class="tlib-nav-label">All Templates</span>' +
    '<span class="tlib-nav-count">' + DB.templates.length + '</span></div>';

  html += '<div class="tlib-nav-divider"></div>';

  // Category rows
  orderedCats.forEach(function(cat){
    const info  = TLIB_CATEGORIES.find(function(c){ return c.id === cat; }) || { icon: '📐' };
    const isActive = tlibActiveCat === cat;
    html += '<div class="tlib-nav-item' + (isActive ? ' active' : '') + '" onclick="tlibSetCat(' + JSON.stringify(cat) + ')">' +
      '<span class="tlib-nav-icon">' + info.icon + '</span>' +
      '<span class="tlib-nav-label">' + escHtml(cat) + '</span>' +
      '<span class="tlib-nav-count">' + catMap[cat] + '</span></div>';
  });

  nav.innerHTML = html;
}

function _buildTlibList() {
  const listEl = document.getElementById('tlib-list');
  if (!listEl) return;

  const search = _tlibSearch.toLowerCase();
  const sort   = (document.getElementById('tlib-sort') || {}).value || 'recent';
  const favIds = DB.settings.favTemplates || [];

  // Filter by category/search
  let list = DB.templates.slice();

  if (tlibActiveCat === 'starred') {
    list = list.filter(function(t){ return favIds.includes(t.id); });
  } else if (tlibActiveCat !== 'all') {
    list = list.filter(function(t){ return (t.cat || 'Custom') === tlibActiveCat; });
  }

  if (search) {
    list = list.filter(function(t){
      return (t.name||'').toLowerCase().includes(search) ||
             (t.cat||'').toLowerCase().includes(search) ||
             (t.items||[]).some(function(i){ return (i.desc||'').toLowerCase().includes(search); });
    });
  }

  // Sort
  list.sort(function(a, b){
    if (sort === 'recent') {
      return (tlibGetUsage(b.id).lastUsed || 0) - (tlibGetUsage(a.id).lastUsed || 0);
    } else if (sort === 'most') {
      return (tlibGetUsage(b.id).count || 0) - (tlibGetUsage(a.id).count || 0);
    } else if (sort === 'name') {
      return (a.name||'').localeCompare(b.name||'');
    } else if (sort === 'margin') {
      return (b.margin||35) - (a.margin||35);
    }
    return 0;
  });

  if (!list.length) {
    listEl.innerHTML = '<div class="tlib-empty">' +
      (search ? 'No templates match "' + escHtml(search) + '"' :
       tlibActiveCat === 'starred' ? 'No starred templates yet.<br>Click ☆ on any template to star it.' :
       'No templates in this category.') + '</div>';
    return;
  }

  // Group by category when showing All or search results
  const showGrouped = tlibActiveCat === 'all' || (search && tlibActiveCat === 'all');

  if (showGrouped || search) {
    // Show category labels
    const grouped = {};
    const groupOrder = [];
    list.forEach(function(t){
      const c = t.cat || 'Custom';
      if (!grouped[c]) { grouped[c] = []; groupOrder.push(c); }
      grouped[c].push(t);
    });
    let html = '';
    groupOrder.forEach(function(cat){
      html += '<div class="tlib-mid-cat-label">' + escHtml(cat) + '</div>';
      grouped[cat].forEach(function(t){ html += _buildTlibRowHTML(t, favIds); });
    });
    listEl.innerHTML = html;
  } else {
    listEl.innerHTML = list.map(function(t){ return _buildTlibRowHTML(t, favIds); }).join('');
  }
}

function _buildTlibRowHTML(t, favIds) {
  const isFav    = favIds.includes(t.id);
  const usage    = tlibGetUsage(t.id);
  const isActive = tlibActiveId === t.id;
  const isSel    = tlibSelectedIds.has(t.id);
  const estHrs   = (t.items||[]).reduce(function(s,i){ return s+(parseFloat(i.lh)||0)*(parseFloat(i.qty)||1); },0);

  return '<div class="tlib-row' + (isActive?' active':'') + '" onclick="tlibSelectRow(\'' + t.id + '\')">' +
    '<span class="tlib-row-icon">' + escHtml(t.icon||'📐') + '</span>' +
    '<div style="flex:1;min-width:0">' +
      '<div class="tlib-row-name">' + escHtml(t.name||'') + '</div>' +
      '<div class="tlib-row-meta">' + (t.margin||35) + '% &nbsp;·&nbsp; ' + (t.items||[]).length + ' items' + (estHrs>0?' &nbsp;·&nbsp; ~'+estHrs.toFixed(1)+'h':'') + '</div>' +
    '</div>' +
    (usage.count > 0 ? '<span class="tlib-row-badge">×' + usage.count + '</span>' : '') +
    (isSel ? '<span style="font-size:11px;color:#1565c0;font-weight:700;flex-shrink:0">✓</span>' : '') +
    '<button class="tlib-row-star' + (isFav?' on':'') + '" onclick="tlibToggleFav(event,\'' + t.id + '\')" title="' + (isFav?'Unstar':'Star') + '">' + (isFav?'★':'☆') + '</button>' +
  '</div>';
}

function tlibSetCat(cat) {
  _tlibCatPicked = true;   // r701
  tlibActiveCat = cat;
  tlibActiveId  = null;
  renderTplLibrary();
}

function tlibSelectRow(id) {
  tlibActiveId = id;
  _buildTlibList();      // re-render list to show active state
  _buildTlibPreview(id);
}

// ---- PREVIEW PANE ----
function _buildTlibPreview(id) {
  const el = document.getElementById('tlib-right');
  if (!el) return;

  if (!id) {
    el.innerHTML = '<div class="tlib-right-empty"><div class="tlib-right-empty-icon">📐</div><div>Select a template<br>to preview</div></div>';
    return;
  }

  const t = DB.templates.find(function(x){ return x.id === id; });
  if (!t) { el.innerHTML = '<div class="tlib-right-empty"><div>Template not found.</div></div>'; return; }

  const items    = t.items || [];
  const usage    = tlibGetUsage(id);
  const isFav    = tlibIsFav(id);
  const estHrs   = items.reduce(function(s,i){ return s+(parseFloat(i.lh)||0)*(parseFloat(i.qty)||1); },0);
  const matCost  = items.reduce(function(s,i){ return s+(parseFloat(i.mc)||0)*(parseFloat(i.qty)||1); },0);
  const envInfo  = ENV_PRESETS[t.env] || { label: 'Office' };
  const isSel    = tlibSelectedIds.has(id);

  el.innerHTML =
    '<div class="tlib-preview-head">' +
      '<div class="tlib-preview-title">' +
        escHtml(t.icon||'📐') + ' ' + escHtml(t.name||'') +
        '<button class="tlib-row-star' + (isFav?' on':'') + '" onclick="tlibToggleFav(event,\'' + id + '\')" style="margin-left:auto">' + (isFav?'★':'☆') + '</button>' +
      '</div>' +
      '<div class="tlib-preview-cat">' + escHtml(t.cat||'') + ' &nbsp;·&nbsp; ' + escHtml(envInfo.label) + '</div>' +
    '</div>' +
    '<div class="tlib-preview-stats">' +
      '<div class="tlib-stat-box"><div class="tlib-stat-val">' + (t.margin||35) + '%</div><div class="tlib-stat-lbl">Margin</div></div>' +
      '<div class="tlib-stat-box"><div class="tlib-stat-val">' + items.length + '</div><div class="tlib-stat-lbl">Items</div></div>' +
      '<div class="tlib-stat-box"><div class="tlib-stat-val">' + (estHrs>0?'~'+estHrs.toFixed(1)+'h':'—') + '</div><div class="tlib-stat-lbl">Est. Hours</div></div>' +
      '<div class="tlib-stat-box"><div class="tlib-stat-val">' + (matCost>0?'$'+Math.round(matCost):'—') + '</div><div class="tlib-stat-lbl">Mat. Cost</div></div>' +
    '</div>' +
    '<div class="tlib-preview-items">' +
      '<div class="tlib-preview-item-head">Line Items</div>' +
      (items.length > 0 ? items.map(function(i){
        return '<div class="tlib-item-row">' +
          '<span class="tlib-item-desc">' + escHtml(i.desc||'') + '</span>' +
          '<span class="tlib-item-detail">×' + (i.qty||1) + ' ' + escHtml(i.unit||'ea') + (i.mc>0?' · $'+i.mc:'') + '</span>' +
        '</div>';
      }).join('') : '<div style="color:#90a4ae;font-size:12px">No items in this template.</div>') +
    '</div>' +
    '<div class="tlib-preview-actions">' +
      '<button class="tlib-btn-append" onclick="appendTemplate(\'' + id + '\', false)">+ Append to Quote</button>' +
      '<button class="tlib-btn-append-stay" onclick="appendTemplate(\'' + id + '\', true)">+ Append &amp; Stay</button>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:2px">' +
        '<button class="tlib-row-star' + (isSel?' on':'') + '" style="font-size:12px;padding:0;background:none;border:none;color:' + (isSel?'#1565c0':'#90a4ae') + ';cursor:pointer" onclick="tlibToggleSelect(\'' + id + '\')">' + (isSel?'☑ In multi-select':'☐ Add to multi-select') + '</button>' +
        (usage.count > 0 ? '<div class="tlib-usage-note">Used ' + usage.count + '× · Last: ' + new Date(usage.lastUsed).toLocaleDateString() + '</div>' : '<div class="tlib-usage-note">Never used yet</div>') +
      '</div>' +
    '</div>';
}

// ---- APPEND LOGIC ----
function appendTemplate(id, stay) {
  const t = DB.templates.find(function(x){ return x.id === id; });
  if (!t) return;

  const wasEmpty = lineItems.length === 0;
  const newItems = (t.items||[]).map(function(item){ return Object.assign({}, item, { _id: nextLiId() }); });
  lineItems = lineItems.concat(newItems);

  // Apply env/margin only if quote was blank
  if (wasEmpty) {
    const envEl  = document.getElementById('qq-env');
    const mkEl   = document.getElementById('qq-mk');
    const noteEl = document.getElementById('env-default-note');
    if (envEl && t.env)    envEl.value = t.env;
    if (mkEl && t.margin)  { mkEl.value = t.margin; if (noteEl) noteEl.classList.add('visible'); }
  }

  tlibRecordUse(id);
  renderLI();
  calcTotals();

  // Flash confirmation
  const flash = document.getElementById('tlib-appended-flash');
  if (flash) { flash.style.display='inline'; setTimeout(function(){ flash.style.display='none'; }, 2000); }

  if (!stay) {
    // Scroll to line items
    const liCard = document.getElementById('li-body');
    if (liCard) liCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // Refresh usage badge in preview
  _buildTlibPreview(id);
  _buildTlibList();
}

function appendSelectedTemplates() {
  if (!tlibSelectedIds.size) return;
  let first = true;
  tlibSelectedIds.forEach(function(id){
    const t = DB.templates.find(function(x){ return x.id===id; });
    if (!t) return;
    const wasEmpty = first && lineItems.length === 0;
    const newItems = (t.items||[]).map(function(item){ return Object.assign({}, item, { _id: nextLiId() }); });
    lineItems = lineItems.concat(newItems);
    if (wasEmpty) {
      const envEl = document.getElementById('qq-env');
      const mkEl  = document.getElementById('qq-mk');
      if (envEl && t.env)   envEl.value = t.env;
      if (mkEl && t.margin) mkEl.value  = t.margin;
    }
    tlibRecordUse(id);
    first = false;
  });
  renderLI();
  calcTotals();
  tlibSelectedIds.clear();
  _updateSelectBar();
  _buildTlibList();
  const flash = document.getElementById('tlib-appended-flash');
  if (flash) { flash.style.display='inline'; setTimeout(function(){ flash.style.display='none'; }, 2000); }
}

function tlibToggleSelect(id) {
  if (tlibSelectedIds.has(id)) tlibSelectedIds.delete(id);
  else                          tlibSelectedIds.add(id);
  _updateSelectBar();
  _buildTlibList();
  _buildTlibPreview(id);
}

function clearTemplateSelection() {
  tlibSelectedIds.clear();
  _updateSelectBar();
  _buildTlibList();
}

function _updateSelectBar() {
  const bar   = document.getElementById('tlib-select-bar');
  const count = document.getElementById('tlib-select-count');
  if (!bar) return;
  const n = tlibSelectedIds.size;
  bar.classList.toggle('visible', n > 0);
  if (count) count.textContent = n + ' template' + (n !== 1 ? 's' : '') + ' selected';
}

// ---- SEARCH / SORT (called by input listeners) ----
function tlibOnSearch(val) {
  _tlibSearch = val || '';
  if (_tlibSearch) tlibActiveCat = 'all'; // switch to all when searching
  _buildTlibNav();
  _buildTlibList();
}

function clearTlibSearch() {
  _tlibSearch = '';
  const el = document.getElementById('tlib-search');
  if (el) el.value = '';
  _buildTlibList();
}

// ---- TEMPLATE MANAGEMENT PAGE (Command Center) ----
var _tmgmtActiveCat = 'all';
var _tmgmtActiveId  = null;
var _tmgmtSearch    = '';

function renderTemplates() {
  _buildTmgmtNav();
  _buildTmgmtList();
  _buildTmgmtPreview(_tmgmtActiveId);
}

function _buildTmgmtNav() {
  var nav = document.getElementById('tmgmt-nav');
  if (!nav) return;
  var catMap = {};
  DB.templates.forEach(function(t){ var c = t.cat||'Custom'; catMap[c] = (catMap[c]||0)+1; });
  var orderedCats = Object.keys(catMap).sort(function(a,b){
    var ai = TLIB_CATEGORIES.findIndex(function(c){return c.id===a;});
    var bi = TLIB_CATEGORIES.findIndex(function(c){return c.id===b;});
    return (ai===-1?999:ai)-(bi===-1?999:bi);
  });
  var html = '';
  var allActive = _tmgmtActiveCat === 'all' ? ' active' : '';
  html += '<div class="tlib-nav-item' + allActive + '" data-tmcat="all" onclick="_tmgmtSetCat(this.getAttribute(\'data-tmcat\'))">';
  html += '<span class="tlib-nav-icon">📋</span><span class="tlib-nav-label">All Templates</span>';
  html += '<span class="tlib-nav-count">' + DB.templates.length + '</span></div>';
  html += '<div class="tlib-nav-divider"></div>';
  orderedCats.forEach(function(cat){
    var info = TLIB_CATEGORIES.find(function(c){return c.id===cat;})||{icon:'📐'};
    var isAct = _tmgmtActiveCat === cat ? ' active' : '';
    html += '<div class="tlib-nav-item' + isAct + '" data-tmcat="' + escHtml(cat) + '" onclick="_tmgmtSetCat(this.getAttribute(\'data-tmcat\'))">';
    html += '<span class="tlib-nav-icon">' + info.icon + '</span><span class="tlib-nav-label">' + escHtml(cat) + '</span>';
    html += '<span class="tlib-nav-count">' + catMap[cat] + '</span></div>';
  });
  nav.innerHTML = html;
}

function _buildTmgmtList() {
  var listEl = document.getElementById('tmgmt-list');
  if (!listEl) return;
  var search = _tmgmtSearch.toLowerCase();
  var sortEl = document.getElementById('tmgmt-sort');
  var sort   = sortEl ? sortEl.value : 'name';
  var list   = DB.templates.slice();
  if (_tmgmtActiveCat !== 'all') {
    list = list.filter(function(t){ return (t.cat||'Custom') === _tmgmtActiveCat; });
  }
  if (search) {
    list = list.filter(function(t){
      return (t.name||'').toLowerCase().includes(search) ||
             (t.cat||'').toLowerCase().includes(search) ||
             (t.items||[]).some(function(i){ return (i.desc||'').toLowerCase().includes(search); });
    });
  }
  list.sort(function(a,b){
    if (sort === 'margin') return (b.margin||35) - (a.margin||35);
    if (sort === 'most')   return (tlibGetUsage(b.id).count||0) - (tlibGetUsage(a.id).count||0);
    return (a.name||'').localeCompare(b.name||'');
  });
  if (!list.length) {
    listEl.innerHTML = '<div class="tlib-empty">' + (search ? 'No match for "'+escHtml(search)+'"' : 'No templates here.') + '</div>';
    return;
  }
  var showGrouped = _tmgmtActiveCat === 'all' || !!search;
  var html = '';
  if (showGrouped) {
    var grouped = {}; var groupOrder = [];
    list.forEach(function(t){
      var c = t.cat||'Custom';
      if (!grouped[c]) { grouped[c]=[]; groupOrder.push(c); }
      grouped[c].push(t);
    });
    groupOrder.forEach(function(cat){
      html += '<div class="tlib-mid-cat-label">' + escHtml(cat) + '</div>';
      grouped[cat].forEach(function(t){ html += _buildTmgmtRowHTML(t); });
    });
  } else {
    list.forEach(function(t){ html += _buildTmgmtRowHTML(t); });
  }
  listEl.innerHTML = html;
}

function _buildTmgmtRowHTML(t) {
  var isActive = _tmgmtActiveId === t.id ? ' active' : '';
  var usage    = tlibGetUsage(t.id);
  var estHrs   = (t.items||[]).reduce(function(s,i){ return s+(parseFloat(i.lh)||0)*(parseFloat(i.qty)||1); },0);
  var html = '<div class="tlib-row' + isActive + '" data-tid="' + t.id + '" onclick="_tmgmtSelectRow(this.getAttribute(\'data-tid\'))">';
  html += '<span class="tlib-row-icon">' + escHtml(t.icon||'📐') + '</span>';
  html += '<div style="flex:1;min-width:0">';
  html += '<div class="tlib-row-name">' + escHtml(t.name||'') + '</div>';
  html += '<div class="tlib-row-meta">' + (t.margin||35) + '% &nbsp;&middot;&nbsp; ' + (t.items||[]).length + ' items' + (estHrs>0?' &nbsp;&middot;&nbsp; ~'+estHrs.toFixed(1)+'h':'') + '</div>';
  html += '</div>';
  if (usage.count > 0) html += '<span class="tlib-row-badge">&times;' + usage.count + '</span>';
  html += '</div>';
  return html;
}

function _tmgmtSetCat(cat) { _tmgmtActiveCat = cat; _tmgmtActiveId = null; renderTemplates(); }
function _tmgmtSelectRow(id) { _tmgmtActiveId = id; _buildTmgmtList(); _buildTmgmtPreview(id); }

function _buildTmgmtPreview(id) {
  var el = document.getElementById('tmgmt-right');
  if (!el) return;
  if (!id) {
    el.innerHTML = '<div class="tlib-right-empty"><div class="tlib-right-empty-icon">📐</div><div>Select a template<br>to preview</div></div>';
    return;
  }
  var t = DB.templates.find(function(x){ return x.id===id; });
  if (!t) { el.innerHTML = '<div class="tlib-right-empty"><div>Not found.</div></div>'; return; }
  var items   = t.items||[];
  var usage   = tlibGetUsage(id);
  var estHrs  = items.reduce(function(s,i){ return s+(parseFloat(i.lh)||0)*(parseFloat(i.qty)||1); },0);
  var matCost = items.reduce(function(s,i){ return s+(parseFloat(i.mc)||0)*(parseFloat(i.qty)||1); },0);
  var envInfo = ENV_PRESETS[t.env]||{label:'Office'};
  var itemRows = '';
  if (items.length > 0) {
    items.forEach(function(i){
      itemRows += '<div class="tlib-item-row">';
      itemRows += '<span class="tlib-item-desc">' + escHtml(i.desc||'') + '</span>';
      itemRows += '<span class="tlib-item-detail">&times;' + (i.qty||1) + ' ' + escHtml(i.unit||'ea') + (i.mc>0?' &middot; $'+i.mc:'') + '</span>';
      itemRows += '</div>';
    });
  } else {
    itemRows = '<div style="color:#90a4ae;font-size:12px;padding:6px 0">No items.</div>';
  }
  var usageNote = usage.count > 0
    ? '<div class="tlib-usage-note">Used &times;' + usage.count + ' &middot; Last: ' + new Date(usage.lastUsed).toLocaleDateString() + '</div>'
    : '<div class="tlib-usage-note">Never used in a quote yet</div>';
  var html = '';
  html += '<div class="tlib-preview-head">';
  html += '<div class="tlib-preview-title">' + escHtml(t.icon||'📐') + ' ' + escHtml(t.name||'') + '</div>';
  html += '<div class="tlib-preview-cat">' + escHtml(t.cat||'') + ' &nbsp;&middot;&nbsp; ' + escHtml(envInfo.label) + '</div>';
  html += '</div>';
  html += '<div class="tlib-preview-stats">';
  html += '<div class="tlib-stat-box"><div class="tlib-stat-val">' + (t.margin||35) + '%</div><div class="tlib-stat-lbl">Margin</div></div>';
  html += '<div class="tlib-stat-box"><div class="tlib-stat-val">' + items.length + '</div><div class="tlib-stat-lbl">Items</div></div>';
  html += '<div class="tlib-stat-box"><div class="tlib-stat-val">' + (estHrs>0?'~'+estHrs.toFixed(1)+'h':'—') + '</div><div class="tlib-stat-lbl">Est. Hours</div></div>';
  html += '<div class="tlib-stat-box"><div class="tlib-stat-val">' + (matCost>0?'$'+Math.round(matCost):'—') + '</div><div class="tlib-stat-lbl">Mat. Cost</div></div>';
  html += '</div>';
  html += '<div class="tlib-preview-items"><div class="tlib-preview-item-head">Line Items</div>' + itemRows + '</div>';
  html += '<div class="tlib-preview-actions">';
  html += '<button class="tlib-btn-append" data-action="editTemplate" data-id="' + id + '">&#9998; Edit Template</button>';
  html += '<button class="tlib-btn-append-stay" data-action="tmgmtDuplicate" data-id="' + id + '">&#10697; Duplicate</button>';
  html += usageNote;
  html += '<button data-action="delTemplate" data-id="' + id + '" style="margin-top:4px;width:100%;padding:6px;border-radius:8px;border:1px solid #ffcdd2;background:#ffebee;color:#c62828;font-size:12px;cursor:pointer">&#128465; Delete</button>';
  html += '</div>';
  el.innerHTML = html;
}

function tmgmtDuplicate(id) {
  var t = DB.templates.find(function(x){ return x.id===id; });
  if (!t) return;
  var copy = JSON.parse(JSON.stringify(t));
  copy.id = Date.now().toString();
  copy.name = t.name + ' (Copy)';
  DB.templates.push(copy);
  saveDB();
  _tmgmtActiveId = copy.id;
  renderTemplates();
}

// ---- SAVE AS TEMPLATE FROM QUOTE ----
function saveAsTemplate() {
  if (lineItems.length === 0) { showToast('Add some line items first before saving as a template.','error'); return; }
  const jn  = (document.getElementById('qq-jn')||{}).value || '';
  const env = (document.getElementById('qq-env')||{}).value || 'office';
  const mkEl = document.getElementById('qq-mk'); const mk = (mkEl && mkEl.value!=='' && mkEl.value!==undefined) ? mkEl.value : '0'; // blank = 0 (was silently 35%)
  document.getElementById('sat-name').value   = jn ? jn + ' Template' : '';
  document.getElementById('sat-icon').value   = '📐';
  document.getElementById('sat-cat').value    = '';
  document.getElementById('sat-env').value    = env;
  document.getElementById('sat-margin').value = mk;
  const cats = [...new Set(DB.templates.map(function(t){ return t.cat||'Custom'; }))].sort();
  const dl   = document.getElementById('sat-cat-list');
  if (dl) dl.innerHTML = cats.map(function(c){ return '<option value="'+escHtml(c)+'">'; }).join('');
  const prev = document.getElementById('sat-preview');
  if (prev) prev.textContent = lineItems.length + ' items · Margin: ' + mk + '% · ' + (ENV_PRESETS[env]||{label:'Office'}).label;
  openModal('modal-save-template');
}

function confirmSaveAsTemplate() {
  const name = document.getElementById('sat-name').value.trim();
  if (!name) { showToast('Template name is required.','error'); return; }
  const t = {
    id:     Date.now().toString(),
    name:   name,
    icon:   document.getElementById('sat-icon').value.trim() || '📐',
    cat:    document.getElementById('sat-cat').value.trim() || 'Custom',
    env:    document.getElementById('sat-env').value || 'office',
    margin: (function(){ var v=parseFloat(document.getElementById('sat-margin').value); return isNaN(v)?35:v; })(),
    items:  lineItems.map(function(item){ return { desc:item.desc, cat:item.cat, qty:item.qty, unit:item.unit, mc:item.mc, lh:item.lh }; })
  };
  DB.templates.push(t);
  saveDB();
  closeModal('modal-save-template');
  renderTplLibrary();
  showToast('Template "'+name+'" saved in '+t.cat,'success');
}

// TEMPLATE LIBRARY — END
// =============================================


function newTemplate(){document.getElementById('tpl-modal-title').textContent='New Template';['m-tplname','m-tplicon','m-tplcat','m-tplid'].forEach(function(id){const el=document.getElementById(id);if(el)el.value='';});const mg=document.getElementById('m-tplmargin');if(mg)mg.value=35;const ev=document.getElementById('m-tplenv');if(ev)ev.value='office';renderTplItems([]);openModal('modal-template');}
function editTemplate(id){const t=DB.templates.find(function(x){return x.id==id});if(!t)return;document.getElementById('tpl-modal-title').textContent='Edit Template';function sv(eid,v){const el=document.getElementById(eid);if(el)el.value=v!==undefined?v:'';}sv('m-tplname',t.name);sv('m-tplicon',t.icon||'');sv('m-tplcat',t.cat||'');sv('m-tplmargin',t.margin!==undefined&&t.margin!==null?t.margin:35);sv('m-tplenv',t.env||'office');sv('m-tplid',t.id);renderTplItems(t.items||[]);openModal('modal-template');}
let tplItems = [];
function renderTplItems(items) {
  tplItems = items.map(function(i,idx){return Object.assign({_idx:idx},i);});
  const body = document.getElementById('tpl-items-body');
  if (!body) return;
  body.innerHTML = tplItems.map(function(item, i){
    return '<tr><td><input data-tplidx="'+i+'" data-tplf="desc" value="'+escHtml(item.desc||'')+'" placeholder="Description" style="min-width:120px"></td><td><input data-tplidx="'+i+'" data-tplf="cat" value="'+escHtml(item.cat||'')+'" style="width:80px" placeholder="Category"></td><td><input data-tplidx="'+i+'" data-tplf="qty" type="number" value="'+(item.qty||1)+'" style="width:50px"></td><td><input data-tplidx="'+i+'" data-tplf="unit" value="'+escHtml(item.unit||'ea')+'" style="width:45px"></td><td><input data-tplidx="'+i+'" data-tplf="mc" type="number" value="'+(item.mc||0)+'" style="width:70px"></td><td><input data-tplidx="'+i+'" data-tplf="lh" type="number" value="'+(item.lh||0)+'" style="width:60px"></td><td><button class="btn btn-danger btn-sm" data-action="delTplRow" data-id="'+i+'">×</button></td></tr>';
  }).join('');
}
function addTplRow(){tplItems.push({_idx:tplItems.length,desc:'',cat:'',qty:1,unit:'ea',mc:0,lh:0});renderTplItems(tplItems);}
function delTplRow(idx){tplItems.splice(parseInt(idx),1);renderTplItems(tplItems);}
function saveTemplate(){if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  const id=document.getElementById('m-tplid').value;
  const name=document.getElementById('m-tplname').value;
  if(!name.trim()){showToast('Template name required.','error'); return;}
  const body=document.getElementById('tpl-items-body');
  const rows=body?body.querySelectorAll('tr'):[];
  const items=Array.from(rows).map(function(row){
    function gv(f){const el=row.querySelector('[data-tplf="'+f+'"]');return el?el.value:'';}
    return {desc:gv('desc'),cat:gv('cat'),qty:parseFloat(gv('qty'))||1,unit:gv('unit')||'ea',mc:parseFloat(gv('mc'))||0,lh:parseFloat(gv('lh'))||0};
  });
  const data={id:id||Date.now().toString(),name,icon:document.getElementById('m-tplicon').value||'📐',cat:document.getElementById('m-tplcat').value||'Custom',margin:(function(){ var v=parseFloat(document.getElementById('m-tplmargin').value); return isNaN(v)?35:v; })(),env:document.getElementById('m-tplenv').value||'office',items};
  if(id){const idx=DB.templates.findIndex(function(t){return t.id==id});if(idx>=0)DB.templates[idx]=data;else DB.templates.push(data);}else DB.templates.push(data);
  saveDB();closeModal('modal-template');renderTemplates();renderTplLibrary();
}
async function delTemplate(id){
  if(!(await showConfirm('Delete this template?', { title:'Delete template', okLabel:'Delete', danger:true })))return;   // r368: in-app dialog
  DB.templates=DB.templates.filter(function(t){return t.id!=id});
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.templates)DB.deletedIds.templates=[];
  if(DB.deletedIds.templates.indexOf(id)<0)DB.deletedIds.templates.push(id);
  if(_tmgmtActiveId===id)_tmgmtActiveId=null;
  saveDB();
  if(_sb&&_currentUser){ _sb.from('templates').update({is_active:false}).eq('id',id).then(function(r){ if(r&&r.error)console.warn('[Delete] template:',r.error.message); if(typeof pushAllToCloud==='function')setTimeout(pushAllToCloud,300); }); }
  renderTemplates();renderTplLibrary();
}

// ---- REPORTS ----
// =============================================
// V7 PHASE 3: REPORTS & ANALYTICS ENGINE
// =============================================

let _rptActiveTab = 'overview';
let _rptDateFilter = 'all';

// Report-tab → permission map (rpt.* keys). 'overview' is the high-level summary and
// requires ANY report permission; each detail tab requires its specific key. Margins is
// part of the quoting/pipeline picture, so it shares rpt.quotes.
var _RPT_TAB_PERM = { overview:'*', pipeline:'rpt.quotes', margins:'rpt.quotes', jobs:'rpt.job_profit', techs:'rpt.tech', tools:'rpt.tools', payroll:'rpt.payroll' };
var _RPT_TABS = ['overview','pipeline','margins','jobs','techs','tools','payroll'];
function _rptAnyPerm(){ return ['rpt.quotes','rpt.job_profit','rpt.tech','rpt.tools','rpt.payroll'].some(function(k){ return (typeof hasPermission!=='function') || hasPermission(k); }); }
function _rptCanView(tab){
  // Payroll report follows pay visibility (role perm OR per-user flag), not rpt.payroll alone.
  if (tab==='payroll') return (typeof _canViewPay==='function') ? _canViewPay() : false;
  if (typeof hasPermission!=='function') return true;
  var p = _RPT_TAB_PERM[tab]; if (!p) return true;
  return p==='*' ? _rptAnyPerm() : hasPermission(p);
}
// Hide report-tab buttons the current user can't view, and if their active tab isn't
// permitted, fall back to the first one that is. Called at the top of renderReports so it
// stays correct on every render.
function _applyReportTabPermissions(){
  _RPT_TABS.forEach(function(t){ var b=document.getElementById('rpt-tabbtn-'+t); if(b) b.style.display=_rptCanView(t)?'':'none'; });
  if (!_rptCanView(_rptActiveTab)){
    var first = _RPT_TABS.filter(_rptCanView)[0] || 'overview';
    _rptActiveTab = first;
    document.querySelectorAll('.rpt-tab').forEach(function(b,i){ b.classList.toggle('active', _RPT_TABS[i]===first); });
    document.querySelectorAll('.rpt-section').forEach(function(s){ s.classList.toggle('active', s.id==='rpt-'+first); });
  }
}

function switchRptTab(tab) {
  if (!_rptCanView(tab)) { showToast('You do not have permission to view this report','error'); return; }
  _rptActiveTab = tab;
  document.querySelectorAll('.rpt-tab').forEach(function(b,i){
    const tabs = ['overview','pipeline','margins','jobs','techs','tools','payroll'];
    b.classList.toggle('active', tabs[i] === tab);
  });
  document.querySelectorAll('.rpt-section').forEach(function(s){
    s.classList.toggle('active', s.id === 'rpt-' + tab);
  });
  renderReports();
}

function getFilteredQuotes() {
  const days = parseInt((document.getElementById('rpt-date-filter')||{}).value) || 0;
  if (!days) return DB.quotes.slice();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutStr = cutoff.toISOString().split('T')[0];
  return DB.quotes.filter(function(q){ return (q.dt||'') >= cutStr; });
}

function makeBar(label, value, maxVal, color, suffix) {
  suffix = suffix || '';
  const pctW = maxVal > 0 ? Math.max(4, Math.round(value/maxVal*100)) : 0;
  return '<div class="bar-row">' +
    '<div class="bar-label" title="'+escHtml(label)+'">'+escHtml(label)+'</div>' +
    '<div class="bar-outer"><div class="bar-inner" style="width:'+pctW+'%;background:'+color+'"></div></div>' +
    '<div class="bar-val">'+suffix+'</div>' +
  '</div>';
}

function renderReports() {
  if (typeof _applyReportTabPermissions==='function') _applyReportTabPermissions();
  _rptDateFilter = (document.getElementById('rpt-date-filter')||{}).value || 'all';
  const quotes = getFilteredQuotes();
  const tab    = _rptActiveTab;

  function setT(id,v){const el=document.getElementById(id);if(el)el.textContent=v;}
  const hc = function(q){ return q.pricingHealth==='Healthy'?'#2e7d32':q.pricingHealth==='Watch'?'#e65100':'#c62828'; };
  const empty = function(cols,msg){ return '<tr><td colspan="'+cols+'" class="empty-state"><p>'+(msg||'No data yet.')+'</p></td></tr>'; };

  // ---- OVERVIEW TAB ----
  if (tab === 'overview') {
    const total     = quotes.length;
    const wonQ      = quotes.filter(function(q){ return q.status==='approved'; });
    const revQ      = quotes.reduce(function(s,q){ return s+(q.total||0); },0);
    const revWon    = wonQ.reduce(function(s,q){ return s+(q.total||0); },0);
    const winRate   = total>0 ? wonQ.length/total*100 : 0;
    // Avg margin reflects only MARGIN-TRACKED won quotes — quotes deliberately priced at
    // cost ("No Margin") are excluded so the KPI isn't dragged to ~0 by lump-sum work.
    const marginWonQ = wonQ.filter(function(q){ return !(q.marginBypass && q.marginBypass.enabled); });
    const avgMargin = marginWonQ.length>0 ? marginWonQ.reduce(function(s,q){ return s+(q.achievedMargin||0); },0)/marginWonQ.length : 0;
    const avgDeal   = wonQ.length>0 ? revWon/wonQ.length : 0;

    setT('ko-quotes', total);
    setT('ko-rev-quoted', '$'+Math.round(revQ).toLocaleString());
    setT('ko-rev-won', '$'+Math.round(revWon).toLocaleString());
    setT('ko-winrate', pct(winRate));
    setT('ko-winrate-sub', wonQ.length+' won of '+total);
    setT('ko-avgmargin', marginWonQ.length>0 ? pct(avgMargin) : '—');
    setT('ko-avgdeal', '$'+Math.round(avgDeal).toLocaleString());

    // Revenue trend by month (last 12)
    const monthBuckets = {};
    quotes.forEach(function(q){
      if (!q.dt) return;
      const m = q.dt.substring(0,7);
      if (!monthBuckets[m]) monthBuckets[m] = {quoted:0,won:0};
      monthBuckets[m].quoted += q.total||0;
      if (q.status==='approved') monthBuckets[m].won += q.total||0;
    });
    const months  = Object.keys(monthBuckets).sort().slice(-12);
    const maxRev  = Math.max.apply(null, months.map(function(m){ return monthBuckets[m].quoted; }).concat([1]));
    const trendEl = document.getElementById('ko-trend');
    const lblEl   = document.getElementById('ko-trend-labels');
    if (trendEl) {
      trendEl.innerHTML = months.map(function(m){
        const v   = monthBuckets[m].quoted;
        const h   = Math.max(4, Math.round(v/maxRev*76));
        const lbl = m.substring(5)+'/'+m.substring(2,4);
        return '<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:0">' +
          '<div style="width:100%;background:#1565c0;border-radius:3px 3px 0 0;height:'+h+'px;cursor:default;position:relative" title="'+lbl+': $'+Math.round(v).toLocaleString()+'"></div>' +
        '</div>';
      }).join('') || '<div style="color:#90a4ae;font-size:12px;padding:20px">No dated quotes yet.</div>';
      if (lblEl) lblEl.innerHTML = months.map(function(m){ return '<div style="flex:1;text-align:center">'+m.substring(5)+'</div>'; }).join('');
    }

    // Top customers — group by customerId if available, else by name
    const custRev = {};
    const custNames = {};
    quotes.forEach(function(q){
      var key = q.customerId || q.cn || '';
      if (!key) return;
      custRev[key]  = (custRev[key]||0)+(q.total||0);
      // Store display name — prefer customer record name, fall back to q.cn
      if (!custNames[key]) {
        var cust = q.customerId ? (DB.customers||[]).find(function(c){ return c.id===q.customerId; }) : null;
        custNames[key] = cust ? cust.name : (q.cn||key);
      }
    });
    const topCust = Object.keys(custRev).sort(function(a,b){ return custRev[b]-custRev[a]; }).slice(0,6);
    const maxCR   = topCust.length>0 ? custRev[topCust[0]] : 1;
    const tcEl    = document.getElementById('ko-top-customers');
    if (tcEl) tcEl.innerHTML = topCust.length>0 ? topCust.map(function(k){
      return makeBar(escHtml(custNames[k]||k), custRev[k], maxCR, '#1565c0', '$'+Math.round(custRev[k]/1000)+'k');
    }).join('') : '<div style="color:#90a4ae;font-size:12px">No data yet.</div>';

    // All quotes table
    const rptTbl = document.getElementById('rpt-tbl');
    const cntEl  = document.getElementById('rpt-quote-count');
    if (cntEl) cntEl.textContent = total + ' quote'+(total!==1?'s':'');
    if (rptTbl) rptTbl.innerHTML = quotes.length>0 ? quotes.map(function(q){
      const envL = q.envLabel||(ENV_PRESETS[q.env]?ENV_PRESETS[q.env].label:(q.env||''));
      return '<tr><td style="color:#1565c0;font-weight:700;font-size:12px">'+escHtml(q.num||'')+'</td>' +
        '<td style="font-size:12px">'+escHtml(q.cn||'')+'</td>' +
        '<td style="font-size:12px">'+escHtml(q.jn||'')+'</td>' +
        '<td style="font-size:11px">'+escHtml(envL)+'</td>' +
        '<td style="font-weight:700">'+fmt(q.total||0)+'</td>' +
        '<td style="font-weight:700;color:'+hc(q)+'">'+pct(q.achievedMargin||0)+'</td>' +
        '<td><span style="font-size:10px;font-weight:700;color:'+hc(q)+'">'+escHtml(q.pricingHealth||'—')+'</span></td>' +
        '<td><span class="status-badge s-'+(q.status||'draft')+'" style="font-size:10px">'+(q.status||'draft')+'</span></td>' +
        '<td style="color:#90a4ae;font-size:11px">'+(q.dt||'')+'</td></tr>';
    }).join('') : empty(9);
  }

  // ---- PIPELINE TAB ----
  if (tab === 'pipeline') {
    const today = getTodayISO();
    const pipe  = {draft:0,sent:0,followup:0,approved:0,declined:0};
    const pipeRev = {draft:0,sent:0,followup:0,approved:0,declined:0};
    let overdue = 0;
    quotes.forEach(function(q){
      const s = q.status||'draft';
      pipe[s]=(pipe[s]||0)+1;
      pipeRev[s]=(pipeRev[s]||0)+(q.total||0);
      if (isFollowupDue(q) && isFollowupOverdue(q)) overdue++;
    });
    setT('kp-draft',pipe.draft||0); setT('kp-sent',pipe.sent||0);
    setT('kp-followup',pipe.followup||0); setT('kp-won',pipe.approved||0);
    setT('kp-lost',pipe.declined||0); setT('kp-overdue',overdue);

    const maxPR = Math.max.apply(null, Object.values(pipeRev).concat([1]));
    const PCOLS = {'draft':'#607d8b','sent':'#1565c0','followup':'#6a1b9a','approved':'#2e7d32','declined':'#c62828'};
    const PLBLS = {'draft':'Draft','sent':'Sent','followup':'Follow-Up','approved':'Won','declined':'Lost'};
    const revEl = document.getElementById('kp-rev-by-stage');
    if (revEl) revEl.innerHTML = Object.keys(PLBLS).map(function(k){
      return makeBar(PLBLS[k], pipeRev[k]||0, maxPR, PCOLS[k], '$'+Math.round((pipeRev[k]||0)/1000)+'k');
    }).join('');

    // Overdue follow-ups table
    const overdueQ = quotes.filter(function(q){ return isFollowupDue(q) && isFollowupOverdue(q); });
    const odTbl = document.getElementById('kp-overdue-tbl');
    if (odTbl) odTbl.innerHTML = overdueQ.length>0 ? overdueQ.map(function(q){
      const daysOD = Math.floor((new Date(today)-new Date(q.followupDate||today))/(86400000));
      return '<tr><td style="color:#1565c0;font-weight:700;font-size:12px">'+escHtml(q.num||'')+'</td>' +
        '<td>'+escHtml(q.cn||'')+'</td><td>'+escHtml(q.jn||'')+'</td><td>'+fmt(q.total||0)+'</td>' +
        '<td style="color:#c62828">'+escHtml(q.followupDate||'')+'</td>' +
        '<td style="font-weight:700;color:#c62828">'+daysOD+' days</td>' +
        '<td><button class="btn btn-outline btn-sm" data-action="editQuote" data-id="'+q.id+'">Edit</button></td></tr>';
    }).join('') : empty(7,'No overdue follow-ups — great work!');

    // Days to close
    const daysCloseEl = document.getElementById('kp-days-close');
    if (daysCloseEl) {
      const wonWithDates = quotes.filter(function(q){ return q.status==='approved' && q.dt && q.wonDate; });
      if (wonWithDates.length > 0) {
        const totalDays = wonWithDates.reduce(function(s,q){ return s+Math.max(0,Math.floor((new Date(q.wonDate)-new Date(q.dt))/(86400000))); },0);
        const avg = (totalDays/wonWithDates.length).toFixed(1);
        daysCloseEl.innerHTML = '<div style="font-size:32px;font-weight:900;color:#2e7d32">'+avg+'</div><div style="font-size:12px;color:#607d8b">average days from quote to close (based on '+wonWithDates.length+' won quotes)</div>';
      } else {
        daysCloseEl.innerHTML = '<div style="color:#90a4ae;font-size:13px">Not enough data yet — need won quotes with dates.</div>';
      }
    }
  }

  // ---- MARGINS TAB ----
  if (tab === 'margins') {
    const allM = quotes.filter(function(q){ return q.achievedMargin>0; });
    const wonM = quotes.filter(function(q){ return q.status==='approved' && q.achievedMargin>0; });
    const avgAll = allM.length>0 ? allM.reduce(function(s,q){ return s+(q.achievedMargin||0); },0)/allM.length : 0;
    const avgWon = wonM.length>0 ? wonM.reduce(function(s,q){ return s+(q.achievedMargin||0); },0)/wonM.length : 0;
    const belowFloor = quotes.filter(function(q){ return q.belowMarginFloor; }).length;
    const lowHealth  = quotes.filter(function(q){ return q.pricingHealth==='Low'; }).length;

    setT('km-avg-all', pct(avgAll)); setT('km-avg-won', pct(avgWon));
    setT('km-below-floor', belowFloor); setT('km-low-health', lowHealth);

    // Margin by environment
    const envMap = {}; const jtMap = {};
    quotes.forEach(function(q){
      if (!q.achievedMargin) return;
      const e = q.envLabel||(ENV_PRESETS[q.env]?ENV_PRESETS[q.env].label:(q.env||'Unknown'));
      if (!envMap[e]) envMap[e]={sum:0,n:0};
      envMap[e].sum+=q.achievedMargin; envMap[e].n++;
      const j = q.jt||'Unknown';
      if (!jtMap[j]) jtMap[j]={sum:0,n:0};
      jtMap[j].sum+=q.achievedMargin; jtMap[j].n++;
    });

    function buildMarginBars(map, elId) {
      const el = document.getElementById(elId);
      if (!el) return;
      const entries = Object.keys(map).map(function(k){ return {k:k,avg:map[k].sum/map[k].n,n:map[k].n}; }).sort(function(a,b){ return b.avg-a.avg; });
      if (!entries.length) { el.innerHTML='<div style="color:#90a4ae;font-size:12px">No data yet.</div>'; return; }
      const max = Math.max.apply(null, entries.map(function(e){ return e.avg; }).concat([50]));
      el.innerHTML = entries.map(function(e){
        const color = e.avg>=35?'#2e7d32':e.avg>=25?'#e65100':'#c62828';
        return makeBar(e.k+' ('+e.n+')', e.avg, max, color, pct(e.avg));
      }).join('');
    }
    buildMarginBars(envMap, 'km-by-env');
    buildMarginBars(jtMap,  'km-by-jt');

    // Margin distribution histogram (buckets: <20, 20-25, 25-30, 30-35, 35-40, 40-45, 45-50, 50+)
    const buckets = [0,0,0,0,0,0,0,0];
    const bLabels = ['<20%','20-25','25-30','30-35','35-40','40-45','45-50','50%+'];
    allM.forEach(function(q){
      const m = q.achievedMargin||0;
      const i = m<20?0:m<25?1:m<30?2:m<35?3:m<40?4:m<45?5:m<50?6:7;
      buckets[i]++;
    });
    const maxB = Math.max.apply(null,buckets.concat([1]));
    const distEl = document.getElementById('km-distribution');
    const distLbl = document.getElementById('km-dist-labels');
    if (distEl) distEl.innerHTML = buckets.map(function(v,i){
      const h = Math.max(2,Math.round(v/maxB*76));
      const color = i<2?'#c62828':i<3?'#e65100':i<4?'#f57f17':'#2e7d32';
      return '<div style="flex:1;background:'+color+';border-radius:3px 3px 0 0;height:'+h+'px;cursor:default" title="'+bLabels[i]+': '+v+' quotes"></div>';
    }).join('');
    if (distLbl) distLbl.innerHTML = bLabels.map(function(l){ return '<div style="flex:1;text-align:center">'+l+'</div>'; }).join('');

    // Below floor quotes
    const bfTbl = document.getElementById('km-below-tbl');
    const bfQ   = quotes.filter(function(q){ return q.belowMarginFloor; });
    if (bfTbl) bfTbl.innerHTML = bfQ.length>0 ? bfQ.map(function(q){
      const gap = (q.marginFloor||35) - (q.achievedMargin||0);
      return '<tr><td style="color:#1565c0;font-weight:700;font-size:12px">'+escHtml(q.num||'')+'</td>' +
        '<td>'+escHtml(q.cn||'')+'</td><td>'+escHtml(q.jn||'')+'</td>' +
        '<td>'+pct(q.targetMargin||35)+'</td>' +
        '<td style="font-weight:700;color:#c62828">'+pct(q.achievedMargin||0)+'</td>' +
        '<td>'+pct(q.marginFloor||35)+'</td>' +
        '<td style="font-weight:700;color:#c62828">-'+pct(gap)+'</td>' +
        '<td><span class="status-badge s-'+(q.status||'draft')+'" style="font-size:10px">'+(q.status||'draft')+'</span></td></tr>';
    }).join('') : empty(8,'No below-floor quotes — margins are solid!');
  }

  // ---- JOB PROFIT TAB (r682) ---- replaced the old Job Performance tab (it read only the device's copy, one flat
  // labor rate, no parts/expenses/invoices). Numbers come from the server: js/jobprofit.js → job_profit_report.
  if (tab === 'jobs') {
    if (typeof renderJobProfitTab === 'function') renderJobProfitTab();
  }

  // ---- TECHNICIAN PERFORMANCE TAB ----
  if (tab === 'techs') {
    setT('kt-count', DB.team.length);

    // Pull hours from workDays (actual clock data)
    const techMap = {};
    (DB.workDays||[]).forEach(function(d){
      if (!d.techName||!d.totalPaidMins) return;
      const name = d.techName;
      if (!techMap[name]) techMap[name]={regMins:0,otMins:0,jobs:new Set(),checkoffs:0,reworks:0};
      techMap[name].regMins += d.regularMins||d.totalPaidMins||0;
      techMap[name].otMins  += d.otMins||0;
      if (d.jobName) techMap[name].jobs.add(d.jobName);
    });
    // Add check-off data from WT
    (DB.wtCheckoffs||[]).forEach(function(c){
      if (!c.techName) return;
      if (!techMap[c.techName]) techMap[c.techName]={regMins:0,otMins:0,jobs:new Set(),checkoffs:0,reworks:0};
      techMap[c.techName].checkoffs++;
    });
    // Add rework attribution
    (DB.wtReworks||[]).forEach(function(r){
      if (!r.origTech||r.fault!=='original') return;
      if (!techMap[r.origTech]) techMap[r.origTech]={regMins:0,otMins:0,jobs:new Set(),checkoffs:0,reworks:0};
      techMap[r.origTech].reworks++;
    });
    // Fall back to job assignments if no time tracking data
    jobs.forEach(function(j){
      if (!j.assignedTo) return;
      const name = j.assignedTo.trim();
      if (!techMap[name]) techMap[name]={regMins:0,otMins:0,jobs:new Set(),checkoffs:0,reworks:0};
      techMap[name].jobs.add(j.name||j.id);
    });

    const techEntries = Object.keys(techMap);
    const totalDone = jobs.filter(function(j){ return j.status==='Complete'||j.status==='Closed'; }).length;
    const avgHrsJ   = techEntries.length>0 ? (Object.values(techMap).reduce(function(s,t){ return s+(t.regMins+t.otMins)/60; },0)/Math.max(1,techEntries.length)).toFixed(1) : 0;
    setT('kt-jobs-done', totalDone); setT('kt-avg-hrs', avgHrsJ);

    const laborRate = (DB.settings&&DB.settings.laborRate)||100;
    const ktTbl = document.getElementById('kt-tbl');
    if (ktTbl) {
      if (!techEntries.length) { ktTbl.innerHTML = empty(8,'No technician data yet. Time tracking data appears here automatically.'); return; }
      // Update header
      var ktHead = ktTbl.closest('table')&&ktTbl.closest('table').querySelector('thead tr');
      if (ktHead) ktHead.innerHTML = '<th>Name</th><th>Role</th><th>Reg Hrs</th><th>OT Hrs</th><th>Check-offs</th><th>Reworks</th><th>Est Cost</th><th>Rating</th>';

      ktTbl.innerHTML = techEntries.sort(function(a,b){
        return (techMap[b].regMins+techMap[b].otMins)-(techMap[a].regMins+techMap[a].otMins);
      }).map(function(name){
        const t        = techMap[name];
        const regHrs   = (t.regMins/60).toFixed(1);
        const otHrs    = (t.otMins/60).toFixed(1);
        const estCost  = fmt((t.regMins/60)*laborRate + (t.otMins/60)*laborRate*1.5);
        const reworkRate = t.checkoffs>0 ? Math.round(t.reworks/t.checkoffs*100) : 0;
        const rating   = reworkRate>15 ? '<span class="perf-badge perf-over">High Rework</span>' :
                         reworkRate>5  ? '<span class="perf-badge perf-watch">Watch</span>' :
                         t.checkoffs>0 ? '<span class="perf-badge perf-good">Good</span>' : '—';
        const teamMember = DB.team.find(function(tm){ return tm.name===name; });
        const role = teamMember ? escHtml(teamMember.role||'Tech') : '—';
        return '<tr>'+
          '<td style="font-weight:700">'+escHtml(name)+'</td>'+
          '<td style="font-size:11px;color:#607d8b">'+role+'</td>'+
          '<td>'+regHrs+'</td>'+
          '<td style="color:'+(parseFloat(otHrs)>0?'#e65100':'inherit')+'">'+otHrs+'</td>'+
          '<td>'+t.checkoffs+'</td>'+
          '<td style="color:'+(t.reworks>0?'#c62828':'inherit')+'">'+t.reworks+'</td>'+
          '<td>'+estCost+'</td>'+
          '<td>'+rating+'</td>'+
        '</tr>';
      }).join('');
    }
  }

  // ---- TOOL UTILIZATION TAB ----
  if (tab === 'tools') {
    const tools    = DB.tools||[];
    const checkouts= DB.toolCheckouts||[];
    const today    = getTodayISO();
    const active   = checkouts.filter(function(c){ return !c.returnedAt&&c.status!=='verified'; });
    const overdue  = active.filter(function(c){ return c.expectedReturn&&c.expectedReturn<today; });

    // Utilization = tools currently out / total tools
    const utilRate = tools.length>0 ? Math.round(active.length/tools.length*100) : 0;
    setT('rtl-total', tools.length);
    setT('rtl-out', active.length);
    setT('rtl-overdue', overdue.length);
    setT('rtl-checkouts', checkouts.length);
    setT('rtl-utilization', utilRate+'%');

    // Most used tools by checkout count
    const toolUsage = {};
    checkouts.forEach(function(c){
      if (!c.toolId) return;
      toolUsage[c.toolId] = (toolUsage[c.toolId]||0)+1;
    });
    const muEl = document.getElementById('rtl-most-used');
    if (muEl) {
      const sorted = Object.keys(toolUsage).sort(function(a,b){ return toolUsage[b]-toolUsage[a]; }).slice(0,8);
      const maxU = sorted.length ? toolUsage[sorted[0]] : 1;
      muEl.innerHTML = sorted.length ? sorted.map(function(tid){
        const t = tools.find(function(x){ return x.id===tid; });
        const name = t ? t.name : tid;
        return makeBar(escHtml(name), toolUsage[tid], maxU, '#1565c0', toolUsage[tid]+' uses');
      }).join('') : '<div style="color:#90a4ae;font-size:12px">No checkout history yet.</div>';
    }

    // Checkouts by tech
    const techUsage = {};
    checkouts.forEach(function(c){
      if (!c.toName) return;
      techUsage[c.toName] = (techUsage[c.toName]||0)+1;
    });
    const btEl = document.getElementById('rtl-by-tech');
    if (btEl) {
      const sorted2 = Object.keys(techUsage).sort(function(a,b){ return techUsage[b]-techUsage[a]; }).slice(0,8);
      const maxT = sorted2.length ? techUsage[sorted2[0]] : 1;
      btEl.innerHTML = sorted2.length ? sorted2.map(function(name){
        return makeBar(escHtml(name), techUsage[name], maxT, '#2e7d32', techUsage[name]+' checkouts');
      }).join('') : '<div style="color:#90a4ae;font-size:12px">No data yet.</div>';
    }

    // Overdue table
    const odEl = document.getElementById('rtl-overdue-tbl');
    if (odEl) odEl.innerHTML = overdue.length ? overdue.map(function(c){
      const t = tools.find(function(x){ return x.id===c.toolId; });
      const days = c.expectedReturn ? Math.floor((new Date(today)-new Date(c.expectedReturn))/86400000) : '?';
      return '<tr>'+
        '<td style="font-weight:700">'+escHtml((t&&t.name)||'Unknown')+'</td>'+
        '<td>'+escHtml(c.toName||'')+'</td>'+
        '<td style="font-size:11px">'+escHtml(c.checkoutDate||'')+'</td>'+
        '<td style="color:#c62828;font-weight:700">'+escHtml(c.expectedReturn||'—')+'</td>'+
        '<td style="font-weight:700;color:#c62828">'+days+' days</td>'+
      '</tr>';
    }).join('') : empty(5,'No overdue returns — all tools accounted for!');

    // History table (last 20)
    const histEl = document.getElementById('rtl-history-tbl');
    if (histEl) {
      const hist = checkouts.slice().sort(function(a,b){ return (b.checkoutDate||'').localeCompare(a.checkoutDate||''); }).slice(0,20);
      histEl.innerHTML = hist.length ? hist.map(function(c){
        const t = tools.find(function(x){ return x.id===c.toolId; });
        const dur = c.checkoutDate&&c.returnedAt ?
          Math.round((new Date(c.returnedAt)-new Date(c.checkoutDate))/86400000)+' days' : c.returnedAt?'Same day':'—';
        return '<tr>'+
          '<td style="font-weight:700;font-size:12px">'+escHtml((t&&t.name)||'Unknown')+'</td>'+
          '<td>'+escHtml(c.toName||'')+'</td>'+
          '<td style="font-size:11px">'+escHtml(c.checkoutDate||'')+'</td>'+
          '<td style="font-size:11px">'+escHtml(c.returnedAt||'—')+'</td>'+
          '<td>'+dur+'</td>'+
          '<td style="font-size:11px">'+escHtml(c.jobName||'—')+'</td>'+
        '</tr>';
      }).join('') : empty(6,'No checkout history yet.');
    }
  }

  // ---- PAYROLL SUMMARY TAB ----
  if (tab === 'payroll') {
    var period = (document.getElementById('rpr-period-filter')||{}).value || 'current';
    var today2 = getTodayISO();

    // Determine date range
    function getPayPeriodBounds(offsetPeriods) {
      var anchor = new Date('2025-01-06');
      var now    = new Date();
      var msIn2Weeks = 14*24*60*60*1000;
      var periodsElapsed = Math.floor((now-anchor)/msIn2Weeks);
      var start = new Date(anchor.getTime()+(periodsElapsed-offsetPeriods)*msIn2Weeks);
      var end   = new Date(start.getTime()+msIn2Weeks-1);
      return {
        start: start.toISOString().split('T')[0],
        end:   end.toISOString().split('T')[0]
      };
    }
    var bounds = null;
    if (period==='current')  bounds = getPayPeriodBounds(0);
    else if (period==='last') bounds = getPayPeriodBounds(1);
    else if (period==='month') {
      var now2 = new Date();
      bounds = { start: now2.getFullYear()+'-'+(String(now2.getMonth()+1).padStart(2,'0'))+'-01', end: today2 };
    }

    // Filter workDays
    var days = (DB.workDays||[]).filter(function(d){
      if (!d.totalPaidMins) return false;
      if (bounds && d.date < bounds.start) return false;
      if (bounds && d.date > bounds.end) return false;
      return true;
    });

    // Aggregate totals
    var totalReg=0, totalOT=0;
    days.forEach(function(d){
      totalReg += d.regularMins||d.totalPaidMins||0;
      totalOT  += d.otMins||0;
    });
    var laborRate2 = (DB.settings&&DB.settings.laborRate)||100;
    var estCost = (totalReg/60)*laborRate2 + (totalOT/60)*laborRate2*1.5;
    setT('rpr-total-hrs', ((totalReg+totalOT)/60).toFixed(1));
    setT('rpr-reg-hrs',   (totalReg/60).toFixed(1));
    setT('rpr-ot-hrs',    (totalOT/60).toFixed(1));
    setT('rpr-labor-cost', fmt(estCost));

    // Per-tech summary
    var techPayMap = {};
    days.forEach(function(d){
      var n = d.techName||'Unknown';
      if (!techPayMap[n]) techPayMap[n]={reg:0,ot:0,days:0,flags:0,pto:0};
      techPayMap[n].reg  += d.regularMins||d.totalPaidMins||0;
      techPayMap[n].ot   += d.otMins||0;
      techPayMap[n].days++;
      if (d.flag) techPayMap[n].flags++;
    });
    // Add leave hours from timeOffRequests
    (DB.timeOffRequests||[]).filter(function(r){ return r.status==='approved'; }).forEach(function(r){
      if (bounds && r.startDate < bounds.start) return;
      if (bounds && r.startDate > bounds.end) return;
      var n = r.techName||'';
      if (!techPayMap[n]) techPayMap[n]={reg:0,ot:0,days:0,flags:0,pto:0};
      techPayMap[n].pto += (r.hours!=null && r.hours!=='') ? parseFloat(r.hours)||0 : ((typeof planTimeOff==='function') ? planTimeOff(r, 1e6).paidMins/60 : 8);   // r330: blank = full workdays
    });

    var rprTbl = document.getElementById('rpr-tech-tbl');
    if (rprTbl) {
      var entries = Object.keys(techPayMap);
      rprTbl.innerHTML = entries.length ? entries.sort(function(a,b){
        return (techPayMap[b].reg+techPayMap[b].ot)-(techPayMap[a].reg+techPayMap[a].ot);
      }).map(function(name){
        var t    = techPayMap[name];
        var regH = (t.reg/60).toFixed(1);
        var otH  = (t.ot/60).toFixed(1);
        var cost = fmt((t.reg/60)*laborRate2 + (t.ot/60)*laborRate2*1.5);
        var flagBadge = t.flags>0 ? '<span style="background:#fff3e0;color:#e65100;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">'+t.flags+' flagged</span>' : '✓';
        return '<tr>'+
          '<td style="font-weight:700">'+escHtml(name)+'</td>'+
          '<td>'+regH+'</td>'+
          '<td style="color:'+(parseFloat(otH)>0?'#e65100':'inherit')+'">'+otH+'</td>'+
          '<td style="font-weight:700">'+(  (parseFloat(regH)+parseFloat(otH)).toFixed(1))+'</td>'+
          '<td style="color:#6a1b9a">'+( t.pto>0?t.pto+' hrs':'—')+'</td>'+
          '<td style="font-weight:700;color:#2e7d32">'+cost+'</td>'+
          '<td>'+flagBadge+'</td>'+
        '</tr>';
      }).join('') : empty(7,'No time tracking data for this period.');
    }

    // Daily detail (last 30 rows)
    var dailyTbl = document.getElementById('rpr-daily-tbl');
    if (dailyTbl) {
      var sorted3 = days.slice().sort(function(a,b){ return b.date.localeCompare(a.date); }).slice(0,30);
      dailyTbl.innerHTML = sorted3.length ? sorted3.map(function(d){
        var reg = ((d.regularMins||d.totalPaidMins||0)/60).toFixed(2);
        var ot  = ((d.otMins||0)/60).toFixed(2);
        var flagEl = d.flag ? '<span style="color:#e65100;font-size:10px;font-weight:700">⚠ '+escHtml(d.flagReason||'flagged')+'</span>' : '';
        return '<tr>'+
          '<td style="font-size:11px">'+escHtml(d.date||'')+'</td>'+
          '<td style="font-weight:700">'+escHtml(d.techName||'')+'</td>'+
          '<td style="font-size:11px">'+escHtml(d.clockInTime||'')+'</td>'+
          '<td style="font-size:11px">'+escHtml(d.clockOutTime||'—')+'</td>'+
          '<td>'+reg+'</td>'+
          '<td style="color:'+(parseFloat(ot)>0?'#e65100':'inherit')+'">'+ot+'</td>'+
          '<td style="font-size:11px">'+escHtml(d.jobName||'—')+'</td>'+
          '<td>'+flagEl+'</td>'+
        '</tr>';
      }).join('') : empty(8,'No daily records for this period.');
    }
  }
}

function exportReportCSV() {
  const quotes = getFilteredQuotes();
  const rows = [['Quote#','Customer','Job','Environment','Job Type','Total','Target Margin','Achieved Margin','Health','Status','Date','Follow-Up Date','Equipment Cost','Per Diem Cost','Lump Sum']];
  quotes.forEach(function(q){
    const envL = q.envLabel||(ENV_PRESETS[q.env]?ENV_PRESETS[q.env].label:(q.env||''));
    rows.push([
      q.num||'', q.cn||'', q.jn||'', envL, q.jt||'',
      q.total||0, pct(q.targetMargin||35), pct(q.achievedMargin||0),
      q.pricingHealth||'', q.status||'', q.dt||'', q.followupDate||'',
      q.equipmentCost||0, q.perDiemCost||0,
      (q.lumpSum&&q.lumpSum.enabled)?'Yes':'No'
    ]);
  });
  const csv = rows.map(function(r){ return r.map(function(c){ return '"'+(c+'').replace(/"/g,'""')+'"'; }).join(','); }).join('\n');
  const blob = new Blob([csv],{type:'text/csv'});
  const a = document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='tcss-report-'+getTodayISO()+'.csv'; a.click();
}

// =============================================
// V8 PHASE 4: INVENTORY & TOOL TRACKING
// =============================================

let _invActiveTab = 'items';
var _invView = 'table';  // Wave 2f: 'table' | 'grid' (photo grid)

function setInvView(v) {
  _invView = (v === 'grid') ? 'grid' : 'table';
  renderInventory();
}

// Wave 2f: Sortly-style photo grid. Resolves each item's primary photo from the catalog master.
function renderInvGrid(list) {
  var host = document.getElementById('inv-grid'); if (!host) return;
  if (!list || !list.length) { host.innerHTML = '<div class="card"><div class="empty-state" style="padding:40px"><p>'+(DB.inventory.length?'No items match filter.':'No items yet.')+'</p></div></div>'; return; }
  var canAdjust = (typeof hasPermission==='function') ? hasPermission('inv.adjust') : true;
  host.innerHTML = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px">' +
    list.map(function(item){
      var m = (DB.catalog||[]).find(function(c){ return String(c.id)===String(item.id); }) || {};
      var photo = m.photoUrl || ((m.photos&&m.photos[0])||'');
      var nPhotos = (m.photos&&m.photos.length) ? m.photos.length : (photo?1:0);
      var qty = item.qty||0, min = item.minQty||1;
      var qtyClass = qty===0?'inv-qty-out':qty<=min?'inv-qty-low':'inv-qty-ok';
      return '<div class="card" style="padding:0;overflow:hidden;cursor:pointer" data-action="editInventoryItem" data-id="'+item.id+'">'+
        '<div style="height:120px;background:#f4f6f8;display:flex;align-items:center;justify-content:center;position:relative">'+
          (photo ? '<img src="'+photo+'" style="width:100%;height:100%;object-fit:cover">' : '<span style="font-size:32px;color:#cfd8dc">📦</span>')+
          (nPhotos>1 ? '<span style="position:absolute;bottom:4px;right:4px;background:rgba(0,0,0,.6);color:#fff;font-size:10px;padding:1px 6px;border-radius:8px">🖷 '+nPhotos+'</span>' : '')+
          '<button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();toggleInvFavorite(\''+item.id+'\',event)" style="position:absolute;top:2px;left:2px;font-size:15px;padding:2px 5px;color:'+(_isInvFav(item.id)?'#f9a825':'#eceff1')+'">'+(_isInvFav(item.id)?'★':'☆')+'</button>'+
        '</div>'+
        '<div style="padding:8px 10px">'+
          '<div style="font-weight:700;font-size:12px;line-height:1.25;height:30px;overflow:hidden">'+escHtml(item.name||'')+'</div>'+
          '<div style="font-size:10px;color:#90a4ae;margin:2px 0 6px">'+escHtml(item.cat||'General')+'</div>'+
          ((typeof _primaryBin==='function' && _primaryBin(item))?'<div style="font-size:10px;color:#8d6e63;margin:-4px 0 6px">📍 '+escHtml(_primaryBin(item))+'</div>':'')+
          '<div style="display:flex;justify-content:space-between;align-items:center">'+
            '<span class="inv-qty-badge '+qtyClass+'" style="font-size:10px">'+qty+'</span>'+
            (canAdjust ? '<button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openAdjustQty(\''+item.id+'\')" style="font-size:10px;padding:2px 6px">± Adjust</button>' : '')+
          '</div>'+
        '</div>'+
      '</div>';
    }).join('') + '</div>';
}

function switchInvTab(tab) {
  _invActiveTab = tab;
  // Highlight the button whose data-tab matches (robust to tab count changing).
  document.querySelectorAll('.inv-tab').forEach(function(b){
    b.classList.toggle('active', (b.getAttribute('data-tab')||'') === tab);
  });
  document.querySelectorAll('.inv-section').forEach(function(s){
    s.classList.toggle('active', s.id === 'inv-' + tab);
  });
  renderInventory();
}

// ---- ASSET TAG GENERATOR ----
// Own allocation — must NOT touch DB.invSeq. It used to draw from the invoice
// counter, so creating an inventory item silently shifted invoice numbering.
// Asset tags are identifiers (gaps are fine), so self-heal over existing
// inventory AND tool tags to avoid 'TCSS -' collisions across the two domains.
function nextAssetTag() {
  var mx = 0;
  function scan(arr){ (arr||[]).forEach(function(o){ var m=/TCSS\s*-\s*(\d+)/.exec(String((o&&o.tag)||'')); if(m){ var n=parseInt(m[1],10); if(n>mx) mx=n; } }); }
  scan(DB.inventory); scan(DB.tools);
  return 'TCSS -' + (mx + 1);
}

// ---- RENDER INVENTORY ----
function renderInventory() {
  const tab       = _invActiveTab;
  const search    = ((document.getElementById('inv-search')||{}).value || '').toLowerCase();
  const catFilter = (document.getElementById('inv-cat-filter')||{}).value || '';
  const locFilter = (document.getElementById('inv-loc-filter')||{}).value || '';

  // Build filter dropdowns
  const cats = [...new Set(DB.inventory.map(function(i){ return i.cat||'General'; }))].sort();
  const locs = [...new Set(DB.inventory.map(function(i){ return i.location||''; }).filter(Boolean))].sort();
  const catSel = document.getElementById('inv-cat-filter');
  const locSel = document.getElementById('inv-loc-filter');
  if (catSel) { const cv=catSel.value; catSel.innerHTML='<option value="">All Categories</option>'+cats.map(function(c){return '<option value="'+escHtml(c)+'"'+( c===cv?' selected':'')+'>'+escHtml(c)+'</option>';}).join(''); }
  if (locSel) { const lv=locSel.value; locSel.innerHTML='<option value="">All Locations</option>'+locs.map(function(l){return '<option value="'+escHtml(l)+'"'+(l===lv?' selected':'')+'>'+escHtml(l)+'</option>';}).join(''); }

  // Stats — reorder count is par-aware (Wave 2a): distinct items on the Buy List. No fallback to
  // the old "qty <= min||1" heuristic — an item with NO reorder point set is not "low", it's just
  // untracked for reordering, so it must not inflate this count (that was pure noise before).
  const totalItems  = DB.inventory.length;
  const coItems     = DB.checkoutLog.filter(function(c){ return !c.returnDate; }).length;
  const reorderRows = (typeof getReorderList === 'function') ? getReorderList() : [];
  const lowItems    = new Set(reorderRows.map(function(r){ return r.itemId; })).size;
  const uniqueCats  = new Set(DB.inventory.map(function(i){ return i.cat||'General'; })).size;
  function setT(id,v){ const el=document.getElementById(id); if(el) el.textContent=v; }
  setT('inv-total', totalItems);
  setT('inv-checked-out', coItems);
  setT('inv-low-count', lowItems);
  setT('inv-categories', uniqueCats);

  // Low stock warning bar — driven off the par-aware Buy List.
  const lowWarn = document.getElementById('inv-low-warn');
  if (lowWarn) {
    const lowNames = [...new Set(reorderRows.map(function(r){ return r.name; }))].slice(0,5).map(escHtml);
    if (lowNames.length > 0) { lowWarn.classList.add('visible'); lowWarn.innerHTML = '🛒 Below reorder point: <strong>' + lowNames.join(', ') + (lowItems>5?' + '+(lowItems-5)+' more...':'') + '</strong>'; }
    else lowWarn.classList.remove('visible');
  }

  // ---- ITEMS TAB ----
  if (tab === 'items') {
    let list = DB.inventory.slice();
    if (search) list = list.filter(function(i){ return (i.name||'').toLowerCase().includes(search)||(i.tag||'').toLowerCase().includes(search)||(i.cat||'').toLowerCase().includes(search)||(i.location||'').toLowerCase().includes(search); });
    if (catFilter) list = list.filter(function(i){ return (i.cat||'General')===catFilter; });
    if (locFilter) list = list.filter(function(i){ return (i.location||'')===locFilter; });

    // Wave 2f: table vs photo-grid view.
    var _view = (typeof _invView !== 'undefined') ? _invView : 'table';
    var _tableCard = document.getElementById('inv-table-card'), _gridEl = document.getElementById('inv-grid');
    if (_tableCard) _tableCard.style.display = (_view==='grid') ? 'none' : '';
    if (_gridEl) _gridEl.style.display = (_view==='grid') ? '' : 'none';
    var _btT = document.getElementById('inv-view-table'), _btG = document.getElementById('inv-view-grid');
    if (_btT) _btT.className = 'btn btn-sm ' + (_view==='grid' ? 'btn-ghost' : 'btn-primary');
    if (_btG) _btG.className = 'btn btn-sm ' + (_view==='grid' ? 'btn-primary' : 'btn-ghost');
    if (_view === 'grid') { if (typeof renderInvGrid === 'function') renderInvGrid(list); return; }

    const tbl = document.getElementById('inv-tbl');
    if (!tbl) return;
    if (!list.length) { tbl.innerHTML='<tr><td colspan="7" class="empty-state"><p>'+(DB.inventory.length?'No items match filter.':'No items yet. Click + Add Item to get started.')+'</p></td></tr>'; return; }

    const canAdjust = (typeof hasPermission==='function') ? hasPermission('inv.adjust') : true;
    tbl.innerHTML = list.map(function(item){
      const qty      = item.qty||0;
      const min      = item.minQty||1;
      const qtyClass = qty===0?'inv-qty-out':qty<=min?'inv-qty-low':'inv-qty-ok';
      const qtyLabel = qty===0?'Out':qty<=min?'Low':'In Stock';
      const reservedQty = (typeof _reservedTotal==='function') ? _reservedTotal(item.id) : 0;
      const activeCoCount = DB.checkoutLog.filter(function(c){ return c.itemId===item.id && !c.returnDate; }).length;
      return '<tr>' +
        '<td><span class="asset-tag">'+escHtml(item.tag||'—')+'</span></td>' +
        '<td><div style="font-weight:700;font-size:13px">'+escHtml(item.name||'')+'</div>'+(item.notes?'<div style="font-size:11px;color:#90a4ae">'+escHtml((typeof stripHtmlToText==='function'?stripHtmlToText(item.notes):item.notes).substring(0,60))+'</div>':'')+'</td>' +
        '<td style="font-size:12px">'+escHtml(item.cat||'General')+'</td>' +
        '<td style="font-size:12px">'+escHtml(item.location||'—')+((typeof _primaryBin==='function' && _primaryBin(item))?'<div style="font-size:10px;color:#8d6e63">📍 '+escHtml(_primaryBin(item))+'</div>':'')+'</td>' +
        '<td><span class="inv-qty-badge '+qtyClass+'">'+qty+' — '+qtyLabel+'</span>'+(reservedQty>0?'<div style="font-size:10px;color:#6a1b9a;margin-top:2px">'+reservedQty+' reserved · '+(qty-reservedQty)+' avail</div>':'')+((typeof isSerialized==='function' && isSerialized(item.id))?(function(){var c=_serialCounts(item.id);var rr=_warrantyRollup(item.id);return '<div style="font-size:10px;color:#5c6bc0;margin-top:2px">🔢 '+c.total+' serial'+(c.total===1?'':'s')+(c.installed?' ('+c.installed+' installed)':'')+(rr.expired?' <span style="color:#c62828">·'+rr.expired+' exp</span>':'')+(rr.expiring?' <span style="color:#e65100">·'+rr.expiring+' soon</span>':'')+'</div>';})():'')+'</td>' +
        '<td>'+(activeCoCount>0?'<span class="checkout-badge co-out">'+activeCoCount+' Out</span>':'<span class="checkout-badge co-in">Available</span>')+'</td>' +
        '<td style="white-space:nowrap">' +
          '<button class="btn btn-ghost btn-sm" onclick="toggleInvFavorite(\''+item.id+'\',event)" title="Favorite (surfaces at top of Add-Item picker)" style="font-size:15px;padding:2px 6px;color:'+(_isInvFav(item.id)?'#f9a825':'#cfd8dc')+'">'+(_isInvFav(item.id)?'★':'☆')+'</button> ' +
          '<button class="btn btn-outline btn-sm" data-action="checkoutItem" data-id="'+item.id+'" title="Check Out">↗ Out</button> ' +
          (canAdjust ? '<button class="btn btn-outline btn-sm" data-action="openAdjustQty" data-id="'+item.id+'" title="Correct on-hand quantity">± Adjust</button> ' : '') +
          ((typeof isSerialized==='function' && isSerialized(item.id)) ? '<button class="btn btn-outline btn-sm" onclick="openSerials(\''+item.id+'\')" title="Manage serial numbers / warranty">🔢 Serials</button> ' : '') +
          '<button class="btn btn-ghost btn-sm" data-action="editInventoryItem" data-id="'+item.id+'">Edit</button> ' +
          '<button class="btn btn-danger btn-sm" data-action="delInventoryItem" data-id="'+item.id+'">Del</button>' +
        '</td></tr>';
    }).join('');
  }

  // ---- CHECKOUTS TAB ----
  if (tab === 'checkout') {
    // Active checkouts
    const active = DB.checkoutLog.filter(function(c){ return !c.returnDate; });
    const coTbl  = document.getElementById('inv-co-tbl');
    if (coTbl) coTbl.innerHTML = active.length>0 ? active.map(function(c){
      const item    = DB.inventory.find(function(i){ return i.id===c.itemId; });
      const today   = getTodayISO();
      const overdue = c.expectedReturn && c.expectedReturn < today;
      return '<tr style="'+(overdue?'background:#fff8f8':'')+'">'+
        '<td><span class="asset-tag">'+escHtml((item&&item.tag)||'—')+'</span></td>'+
        '<td style="font-weight:700;font-size:12px">'+escHtml((item&&item.name)||'Unknown')+'</td>'+
        '<td>'+escHtml(c.to||'')+'</td>'+
        '<td style="font-size:12px">'+escHtml(c.job||'—')+'</td>'+
        '<td>'+escHtml(c.checkoutDate||'')+'</td>'+
        '<td style="'+(overdue?'color:#c62828;font-weight:700':'')+'">'+escHtml(c.expectedReturn||'—')+(overdue?' ⚠️':'')+'</td>'+
        '<td><button class="btn-checkin" data-action="checkinItem" data-id="'+c.id+'">✓ Return</button></td>'+
      '</tr>';
    }).join('') : '<tr><td colspan="7" class="empty-state"><p>No active checkouts.</p></td></tr>';

    // History (last 30 returned)
    const history = DB.checkoutLog.filter(function(c){ return !!c.returnDate; }).slice(-30).reverse();
    const histTbl = document.getElementById('inv-hist-tbl');
    if (histTbl) histTbl.innerHTML = history.length>0 ? history.map(function(c){
      const item = DB.inventory.find(function(i){ return i.id===c.itemId; });
      return '<tr>'+
        '<td><span class="asset-tag">'+escHtml((item&&item.tag)||'—')+'</span></td>'+
        '<td style="font-size:12px">'+escHtml((item&&item.name)||'Unknown')+'</td>'+
        '<td style="font-size:12px">'+escHtml(c.to||'')+'</td>'+
        '<td style="font-size:11px;color:#90a4ae">'+escHtml(c.checkoutDate||'')+'</td>'+
        '<td style="font-size:11px;color:#90a4ae">'+escHtml(c.returnDate||'')+'</td>'+
        '<td><span class="checkout-badge co-in">Returned</span></td>'+
      '</tr>';
    }).join('') : '<tr><td colspan="6" class="empty-state"><p>No checkout history.</p></td></tr>';
  }

  // ---- BUY LIST TAB (Wave 2a) — par-aware reorder list, grouped by vendor ----
  if (tab === 'lowstock') {
    if (typeof renderBuyList === 'function') renderBuyList();
  }

  if (tab === 'counts') {
    if (typeof renderCountsList === 'function') renderCountsList();
  }
}

// ---- NEW / EDIT INVENTORY ITEM ----
function newInventoryItem() {
  document.getElementById('inv-modal-title').textContent = 'New Inventory Item';
  // Wave 1d: reset the full field set. No auto asset-tag on bulk items.
  ['inv-name','inv-cat','inv-item-notes','inv-id','inv-part-num','inv-barcode','inv-mfr','inv-mfr-part','inv-vendor','inv-photo-url','inv-tag','inv-loc']
    .forEach(function(id){ const el=document.getElementById(id); if(el) el.value=''; });
  const setv=function(id,v){ const el=document.getElementById(id); if(el) el.value=v; };
  setv('inv-qty-shop',0); setv('inv-min',1); setv('inv-reorder-max',0); setv('inv-cost',0); setv('inv-uom','EA');
  setv('inv-purchase-unit',''); setv('inv-conv-factor',1); setv('inv-bin-shop','');
  if (typeof _renderInvLocParsEditor==='function') _renderInvLocParsEditor({}, {});
  if (typeof _updateConvHint==='function') _updateConvHint();
  if (typeof renderKitEditor==='function') renderKitEditor([]);
  const typeEl=document.getElementById('inv-type'); if(typeEl) typeEl.value='stock';
  const retEl=document.getElementById('inv-returnable'); if(retEl) retEl.checked=false;
  const serEl=document.getElementById('inv-serialized'); if(serEl) serEl.checked=false;
  const serBtn=document.getElementById('inv-serials-btn'); if(serBtn) serBtn.style.display='none';
  const actEl=document.getElementById('inv-active'); if(actEl) actEl.checked=true;
  const phEl=document.getElementById('inv-photo'); if(phEl) phEl.value='';
  const ooEl=document.getElementById('inv-onorder-row'); if(ooEl){ ooEl.style.display='none'; ooEl.textContent=''; }
  if (typeof _renderInvPhotoPreview==='function') _renderInvPhotoPreview('');
  populateInvDataLists();
  if (typeof _populateInvVendorList==='function') _populateInvVendorList();
  if (typeof invTypeChanged==='function') invTypeChanged();
  openModal('modal-inv-item');
}

function populateInvDataLists() {
  const cats = [...new Set(DB.inventory.map(function(i){ return i.cat||'General'; }))].sort();
  const locs = [...new Set(DB.inventory.map(function(i){ return i.location||''; }).filter(Boolean))].sort();
  const cdl  = document.getElementById('inv-cat-datalist'); if(cdl) cdl.innerHTML=cats.map(function(c){return '<option value="'+escHtml(c)+'">';}).join('');
  const ldl  = document.getElementById('inv-loc-datalist'); if(ldl) ldl.innerHTML=locs.map(function(l){return '<option value="'+escHtml(l)+'">';}).join('');
}

function saveInventoryItem() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  // Legacy alias — the inventory modal now saves through the unified item master.
  if (typeof saveInventoryItemV2 === 'function') return saveInventoryItemV2();
}

async function delInventoryItem(id) {
  // Unified item master (Step 0): removing an item from inventory UNTRACKS it (stops stock
  // tracking) but keeps it in the price book — it's the same master row. Checkout history preserved.
  if (!(await showConfirm('Remove this item from inventory tracking? It stays in your price book — only stock tracking is turned off.', { title:'Stop tracking item', okLabel:'Remove', danger:true }))) return;   // r368: in-app dialog
  var m = (DB.catalog||[]).find(function(c){ return String(c.id)==String(id); });
  if (m) { m.tracked = false; }
  saveDB();
  if (typeof _deriveInventoryFromCatalog === 'function') _deriveInventoryFromCatalog();
  if(_sb&&_currentUser){ _sb.from('catalog').update({tracked:false}).eq('id',id).then(function(r){ if(r&&r.error)console.warn('[Untrack] inventory:',r.error.message); }); }
  renderInventory();
}

// ---- CHECKOUT ----
function checkoutItem(id) {
  const item = DB.inventory.find(function(i){ return i.id==id; });
  if (!item) return;
  if ((item.qty||0) <= 0) { showToast('This item is out of stock and cannot be checked out.','error'); return; }

  document.getElementById('co-item-id').value = id;
  document.getElementById('checkout-item-info').innerHTML =
    '<strong>'+escHtml(item.name)+'</strong> &nbsp;<span class="asset-tag">'+escHtml(item.tag||'')+'</span>'+
    '<br><span style="font-size:12px;color:#546e7a">Available: '+item.qty+' &nbsp;·&nbsp; Location: '+(item.location||'—')+'</span>';

  // Pre-fill form
  document.getElementById('co-to').value = (typeof _currentUser!=='undefined' && _currentUser && _currentUser.full_name) || '';   // r411: the signed-in person
  document.getElementById('co-job').value = '';
  document.getElementById('co-notes').value = '';
  const co_qty = document.getElementById('co-qty'); if(co_qty){ co_qty.value=1; co_qty.max=item.qty; }
  const retDate = document.getElementById('co-return');
  if (retDate) { const d=new Date(); d.setDate(d.getDate()+7); retDate.value=d.toISOString().split('T')[0]; }

  // Populate team datalist
  const toList = document.getElementById('co-to-list');
  if (toList) toList.innerHTML = DB.team.map(function(t){ return '<option value="'+escHtml(t.name)+'">'; }).join('');
  // Populate job datalist
  const jobList = document.getElementById('co-job-list');
  if (jobList) jobList.innerHTML = (typeof _getActiveWOsAsJobs==="function"?_getActiveWOsAsJobs():(DB.jobs||[])).filter(function(j){ return j.status==='Scheduled'||j.status==='In Progress'; }).map(function(j){ return '<option value="'+escHtml(j.name)+'">'; }).join('');

  openModal('modal-checkout');
}

function confirmCheckout() {
  const itemId = document.getElementById('co-item-id').value;
  const to     = document.getElementById('co-to').value.trim();
  if (!to) { showToast('Please enter who is checking this out.','error'); return; }
  const qty = parseInt(document.getElementById('co-qty').value)||1;

  const item = DB.inventory.find(function(i){ return i.id==itemId; });
  if (!item) return;
  if (item.qty < qty) { showToast('Not enough stock. Available: '+item.qty,'error'); return; }

  // Reduce qty
  item.qty -= qty;

  // Low stock alert — fire immediately if below minimum
  if (DB.settings.invLowStockWarn !== false) {
    var minQty = item.minQty || 0;
    if (minQty > 0 && item.qty < minQty) {
      if (typeof addNotification === 'function') {
        addNotification(
          'low_stock',
          '📦 Low Stock — '+item.name,
          'Qty now '+item.qty+' (minimum: '+minQty+'). Checked out by: '+to,
          'inventory'
        );
      }
    }
  }

  // Log checkout
  const log = {
    id:             Date.now().toString(),
    itemId:         itemId,
    qty:            qty,
    to:             to,
    job:            document.getElementById('co-job').value.trim(),
    notes:          document.getElementById('co-notes').value.trim(),
    checkoutDate:   getTodayISO(),
    expectedReturn: document.getElementById('co-return').value || '',
    returnDate:     null
  };
  DB.checkoutLog.push(log);
  saveDB();
  closeModal('modal-checkout');
  renderInventory();
}

async function checkinItem(logId) {
  const log  = DB.checkoutLog.find(function(c){ return c.id==logId; });
  if (!log) return;
  const item = DB.inventory.find(function(i){ return i.id===log.itemId; });
  const name = item ? item.name : 'item';
  if (!(await showConfirm('Return '+log.qty+' × '+name+' from '+log.to+'?', { title:'Return item', okLabel:'Return' }))) return;   // r368: in-app dialog

  log.returnDate = getTodayISO();
  if (item) item.qty += log.qty;
  saveDB();
  renderInventory();
}

function exportInventoryCSV() {
  const rows = [['Asset Tag','Item Name','Category','Location','Qty On Hand','Min Level','Unit Cost','Notes']];
  DB.inventory.forEach(function(i){
    rows.push([i.tag||'',i.name||'',i.cat||'',i.location||'',i.qty||0,i.minQty||1,i.cost||0,i.notes||'']);
  });
  const csv = rows.map(function(r){ return r.map(function(c){ return '"'+(c+'').replace(/"/g,'""')+'"'; }).join(','); }).join('\n');
  const blob = new Blob([csv],{type:'text/csv'});
  const a = document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='tcss-inventory-'+getTodayISO()+'.csv'; a.click();
}


// ════════════════════════════════════════════════════════════════════════════════════════════════
// r653 QUICK SALE — a counter sale with no work order or quote (Joe 2026-12-24: "they bought a jack, 50 ft of Cat 6 —
// we always had to make a work order to bill it"). MAP: claude/MAP-r653-quick-sale-counter-invoice-2026-12-24.md
//  • customer (existing) or Walk-in; lines from the catalog (catalogSellUnit) or typed; tax by docTaxRate
//  • Walk-in: pays the whole total now (no terms, no balance). Account: pay now, or Bill on account (usual terms)
//  • saved as type 'counter'; payment through the one payment path (_recordInvoicePayment)
// ════════════════════════════════════════════════════════════════════════════════════════════════
var _qs = { lines:[], invId:null, custId:null, custMap:{}, payTouched:false };
function _qsR2(n){ return Math.round((parseFloat(n)||0)*100)/100; }
function _qsToday(){ return (typeof getTodayISO==='function') ? getTodayISO() : new Date().toISOString().slice(0,10); }
function _qsWalkin(){ var el=document.getElementById('qs-walkin'); return !!(el && el.checked); }
function _qsCust(){ return _qs.custId ? (DB.customers||[]).find(function(c){ return c.id===_qs.custId; }) || null : null; }
function _qsLineAmt(li){ return (typeof _invLineAmount==='function') ? _invLineAmount(li) : (parseFloat(li.unitPrice||0)||0)*(parseFloat(li.qty||1)||0); }
// r657: the company a counter sale is issued under. Account customer → the CUSTOMER's company (r522 rule, the same
// _woCompanyFor a work order uses); walk-in → the pick in the window (defaults to the person's home company).
function _qsDccOn(){ return !!(DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname); }
function _qsBrand(){
  if (!_qsWalkin()) { var c=_qsCust(); if (!c) return null; return (typeof _woCompanyFor==='function' ? _woCompanyFor({ customerId:c.id }) : null) || 'TCSS'; }
  var sel=document.getElementById('qs-brand');
  if (_qsDccOn() && sel && (sel.value==='DCC' || sel.value==='TCSS')) return sel.value;
  return (typeof _defaultBrandForUser==='function' ? _defaultBrandForUser() : null) || 'TCSS';
}
function _qsBrandName(b){ return b==='DCC' ? ((DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname) || 'DCC') : 'TCSS'; }
function _qsUsedLines(){ return _qs.lines.filter(function(li){ return String(li.desc||'').trim() || (parseFloat(li.unitPrice)||0) > 0; }); }
function _qsTotals(){
  var sub = _qsR2(_qsUsedLines().reduce(function(s,li){ return s + _qsLineAmt(li); }, 0));
  var rate = (typeof docTaxRate==='function') ? docTaxRate(_qsWalkin() ? null : _qsCust(), []) : 0;
  var tax = _qsR2(sub * rate / 100);
  return { sub:sub, rate:rate, tax:tax, total:_qsR2(sub + tax) };
}

function qsOpen(){
  if (typeof _invCan==='function' && !_invCan('invoice.edit')) { showToast('You do not have permission to make invoices','error',4000); return; }
  if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;
  _qs = { lines:[{ desc:'', qty:1, unitPrice:0, cat:'Material', _auto:false }], invId:null, custId:null, custMap:{}, payTouched:false };
  // customer list: every active customer by name; the same name twice gets its city / account # so each pick is exact
  var seen = {}, opts = [];
  (DB.customers||[]).filter(function(c){ return c && c.name && !c.deleted && !c.deletedAt && !c.hidden; })
    .sort(function(a,b){ return String(a.name).localeCompare(String(b.name)); })
    .forEach(function(c){
      var label = String(c.name).trim();
      if (seen[label.toLowerCase()]) label += ' · ' + (c.city || c.accountNum || c.id.slice(-4));
      seen[label.toLowerCase()] = 1; _qs.custMap[label.toLowerCase()] = c.id;
      opts.push('<option value="'+escHtml(label)+'">');
    });
  var dl=document.getElementById('qs-customer-dl'); if (dl) dl.innerHTML = opts.join('');
  if (typeof _populateCatalogDatalist==='function') _populateCatalogDatalist();
  ['qs-customer','qs-walkin-name','qs-pay-ref'].forEach(function(id){ var e=document.getElementById(id); if(e) e.value=''; });
  var w=document.getElementById('qs-walkin'); if (w) w.checked=false;
  var cu=document.getElementById('qs-customer'); if (cu) cu.disabled=false;
  var wn=document.getElementById('qs-walkin-name'); if (wn) wn.style.display='none';
  var m=document.getElementById('qs-pay-method'); if (m) m.value='cash';
  var bs=document.getElementById('qs-brand');   // r657: walk-in company pick
  if (bs) { bs.innerHTML = '<option value="TCSS">TCSS</option><option value="DCC">'+escHtml(_qsBrandName('DCC'))+'</option>'; bs.value = (typeof _defaultBrandForUser==='function' && _defaultBrandForUser()==='DCC') ? 'DCC' : 'TCSS'; }
  qsRender();
  openModal('modal-quick-sale');
}
function qsCustomerChanged(){
  var v=String((document.getElementById('qs-customer')||{}).value||'').trim().toLowerCase();
  var id=_qs.custMap[v] || null;
  if (id === _qs.custId) return;
  _qs.custId = id;
  // lines priced from the catalog follow this customer's markup (a price typed by hand is never changed)
  _qs.lines.forEach(function(li){ if (li._auto && li._cat) { var it=(DB.catalog||[]).find(function(c){ return c.id===li._cat; }); if (it) li.unitPrice = catalogSellUnit(it, id); } });
  qsRender();
}
function qsWalkinChanged(){
  var on=_qsWalkin();
  var cu=document.getElementById('qs-customer'), wn=document.getElementById('qs-walkin-name');
  if (on) { _qs.custId=null; if (cu) { cu.value=''; cu.disabled=true; } if (wn) wn.style.display=''; }
  else { if (cu) cu.disabled=false; if (wn) { wn.style.display='none'; wn.value=''; } }
  _qs.lines.forEach(function(li){ if (li._auto && li._cat) { var it=(DB.catalog||[]).find(function(c){ return c.id===li._cat; }); if (it) li.unitPrice = catalogSellUnit(it, null); } });
  qsRender();
}
function qsAddLine(){ _qs.lines.push({ desc:'', qty:1, unitPrice:0, cat:'Material', _auto:false }); qsRender(); }
function qsRemoveLine(i){ _qs.lines.splice(i,1); if (!_qs.lines.length) _qs.lines.push({ desc:'', qty:1, unitPrice:0, cat:'Material', _auto:false }); qsRender(); }
function qsLine(i, field, val){
  var li=_qs.lines[i]; if (!li) return;
  if (field==='qty' || field==='unitPrice') { li[field] = parseFloat(val)||0; if (field==='unitPrice') li._auto=false; } else li[field]=val;
  var tot=document.querySelectorAll('#qs-lines .qs-line-total'); if (tot[i]) tot[i].textContent = fmt(_qsLineAmt(li));
  qsRefresh();
}
function qsPick(i, val){
  var li=_qs.lines[i]; if (!li) return;
  var it=(DB.catalog||[]).find(function(c){ return String(c.name||c.desc||'').toLowerCase()===String(val||'').toLowerCase(); });
  if (!it) { li.desc=val; qsRefresh(); return; }
  li.desc = it.name||it.desc||val; li.cat = it.cat||'Material'; li._cat = it.id; li._auto = true;
  li.cost = parseFloat(it.cost != null ? it.cost : it.mc) || 0;
  li.unitPrice = catalogSellUnit(it, _qsWalkin() ? null : _qs.custId);
  qsRender();
}
function qsPayTouched(){ _qs.payTouched = true; }
function qsRender(){
  var box=document.getElementById('qs-lines'); if (!box) return;
  box.innerHTML = '<div style="display:grid;grid-template-columns:3fr 70px 100px 90px 30px;gap:4px;font-size:11px;font-weight:700;color:#78909c;padding:0 2px 4px"><div>ITEM</div><div style="text-align:center">QTY</div><div style="text-align:right">PRICE</div><div style="text-align:right">TOTAL</div><div></div></div>' +
    _qs.lines.map(function(li,i){
      return '<div style="display:grid;grid-template-columns:3fr 70px 100px 90px 30px;gap:4px;align-items:center;margin-bottom:4px">'+
        '<input value="'+escHtml(li.desc||'')+'" list="inv-catalog-dl" placeholder="Search the catalog or type an item" oninput="qsLine('+i+',\'desc\',this.value)" onchange="qsPick('+i+',this.value)" style="width:100%">'+
        '<input type="number" value="'+(li.qty==null?1:li.qty)+'" min="0" step="0.01" oninput="qsLine('+i+',\'qty\',this.value)" style="width:100%;text-align:center">'+
        '<input type="number" class="qs-price" data-i="'+i+'" value="'+(parseFloat(li.unitPrice)||0).toFixed(2)+'" min="0" step="0.01" oninput="qsLine('+i+',\'unitPrice\',this.value)" style="width:100%;text-align:right">'+
        '<div class="qs-line-total" style="text-align:right;font-weight:700;color:#1565c0">'+fmt(_qsLineAmt(li))+'</div>'+
        '<button type="button" onclick="qsRemoveLine('+i+')" title="Remove this line" style="background:none;border:none;color:#c62828;cursor:pointer;font-size:18px">×</button>'+
      '</div>';
    }).join('');
  qsRefresh();
}
function qsRefresh(){
  var t=_qsTotals(), walk=_qsWalkin(), c=_qsCust();
  var tb=document.getElementById('qs-totals');
  if (tb) tb.innerHTML = 'Subtotal <b>'+fmt(t.sub)+'</b> &nbsp;·&nbsp; Tax '+t.rate+'% <b>'+fmt(t.tax)+'</b> &nbsp;·&nbsp; <span style="font-size:16px">Total <b>'+fmt(t.total)+'</b></span>';
  var cn=document.getElementById('qs-cust-note');
  if (cn) cn.textContent = walk ? 'Walk-in: pays the full amount now. Tax at the company rate.' : (c ? ('Account · terms '+(c.defaultTerms||'Net 30')+(c.taxExempt?' · tax exempt':'')) : 'Pick a customer, or tick Walk-in.');
  var bill=document.getElementById('qs-bill-btn'); if (bill) bill.style.display = walk ? 'none' : '';
  // r657 (Joe 12/24: an address and contact he "never typed" appeared — they were the customer record's own): show what the
  // sale bills to and which company issues it BEFORE it is made.
  var bx=document.getElementById('qs-billto');
  if (bx) {
    if (!walk && c) {
      var bt=(typeof _custBillTo==='function') ? _custBillTo(c) : {};
      var line2=[bt.addr, [bt.city, [bt.state, bt.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
      var ct = c.defaultContactId ? (DB.contacts||[]).find(function(x){ return String(x.id)===String(c.defaultContactId); }) : null;
      bx.innerHTML = '<b>Bills to:</b> '+escHtml(bt.name||c.name||'')+(line2?' · '+escHtml(line2):' · <i>no address on file</i>')+
        (ct && ct.name ? ' · contact '+escHtml(ct.name) : '')+(bt.email ? ' · '+escHtml(bt.email) : '')+
        (_qsDccOn() ? '<br><b>Issued under:</b> '+escHtml(_qsBrandName(_qsBrand()))+' <span style="color:#78909c">— from the customer</span>' : '')+
        ' &nbsp;<a href="#" onclick="event.preventDefault();if(typeof editCustomer===\'function\')editCustomer(\''+escHtml(String(c.id))+'\')" style="color:#1565c0">Edit customer</a>';
      bx.style.display='';
    } else { bx.style.display='none'; bx.innerHTML=''; }
  }
  var bw=document.getElementById('qs-brand-wrap'); if (bw) bw.style.display = (walk && _qsDccOn()) ? 'flex' : 'none';
  var amt=document.getElementById('qs-pay-amount');
  if (amt) {
    if (walk) { amt.value = t.total.toFixed(2); amt.readOnly = true; }
    else { amt.readOnly = false; if (!_qs.payTouched) amt.value = t.total.toFixed(2); }
  }
  var pn=document.getElementById('qs-pay-note'); if (pn) pn.textContent = walk ? 'A walk-in pays the whole total — no balance can be left.' : 'Take a payment now (all or part), or use Bill on account to send it on their terms.';
  // $0 lines, same rule and wording as the invoice editor (r652)
  var z=(typeof _invZeroLines==='function') ? _invZeroLines(_qsUsedLines()) : [];
  var zi={}; _qs.lines.forEach(function(li,i){ if (z.some(function(x){ return x.li===li; })) zi[i]=1; });
  document.querySelectorAll('#qs-lines .qs-price').forEach(function(inp){ var i=+inp.getAttribute('data-i'); inp.style.borderColor = zi[i] ? '#e53935' : ''; inp.style.background = zi[i] ? '#fff5f5' : ''; });
  var zw=document.getElementById('qs-zero-warn');
  // r654: shown/hidden with visibility so its space stays — the fields never move under the pointer
  if (zw) { if (z.length) { zw.style.visibility='visible'; zw.textContent='⚠ '+z.length+(z.length>1?' lines bill':' line bills')+' $0.00 — add a price, or remove '+(z.length>1?'them':'it')+'.'; } else { zw.style.visibility='hidden'; zw.textContent='⚠'; } }
}

// Checks before anything is saved; returns the totals or null.
async function _qsCheck(action){
  if (!_qsWalkin() && !_qs.custId) { showToast('Pick a customer from the list, or tick Walk-in.','error',5000); return null; }
  var used=_qsUsedLines(), t=_qsTotals();
  if (!used.length || !(t.sub > 0)) { showToast('Add at least one item with a price.','error',5000); return null; }
  if (typeof _invZeroOk==='function' && !(await _invZeroOk(action, used))) return null;
  return t;
}
// Makes (once) the counter-sale invoice in the database; returns it or null. A retry after a failed payment reuses it.
async function _qsSaveInvoice(t){
  if (_qs.invId) { var ex=(DB.invoices||[]).find(function(i){ return i.id===_qs.invId; }); if (ex) return ex; }
  if (typeof _staleSaveStop==='function' && _staleSaveStop()) return null;
  var walk=_qsWalkin(), c=walk ? null : _qsCust();
  var bt=(c && typeof _custBillTo==='function') ? _custBillTo(c) : {};
  var wname=String((document.getElementById('qs-walkin-name')||{}).value||'').trim();
  var name = walk ? (wname ? wname+' (walk-in)' : 'Walk-in customer') : (c.name||'');
  if (!DB.invoices) DB.invoices=[];
  var floor=(typeof _maxNum==='function') ? _maxNum(DB.invoices, function(i){ return i.num; }, /INV-(?:MSC-)?(\d+)/) : 0;
  var n=await allocNumber('invoice', floor);
  var inv={
    id:'inv-'+Date.now(), num:'INV-'+n, type:'counter', counterSale:true, walkIn:walk,
    status:'draft', date:_qsToday(),
    terms: walk ? 'Due on Receipt' : (c.defaultTerms||'Net 30'), due:'',
    customerId: c ? c.id : null,
    brand: _qsBrand(),   // r657: customer's company (account) or the pick (walk-in) — was the PERSON's home company
    job:{ name:'Counter sale', customer:name, address:'' },
    billName:(bt.fromBillTo && bt.name) || name, billEmail: c ? (c.invoicingEmail||c.email||'') : '',
    billAddr:bt.addr||'', billCity:bt.city||'', billState:bt.state||'', billZip:bt.zip||'',
    items:_qsUsedLines().map(function(li,i){ var p=_qsR2(li.unitPrice); return { _id:'qs-'+i, desc:li.desc||'', cat:li.cat||'Material', qty:(li.qty==null?1:li.qty), unit:'ea', unitPrice:p, mc:p, cost:li.cost!=null?li.cost:null }; }),
    subtotal:t.sub, taxRate:t.rate, taxAmt:t.tax, total:t.total, notes:''
  };
  if (typeof invDueFromTerms==='function') inv.due = invDueFromTerms(inv.date, inv.terms);
  DB.invoices.push(inv);
  var err = (typeof _pushInvoiceToCloud==='function') ? await _pushInvoiceToCloud(inv) : null;
  if (err) {
    DB.invoices = DB.invoices.filter(function(i){ return i.id!==inv.id; });
    showToast('Could not save the sale: '+(err.message||err),'error',8000); return null;
  }
  _qs.invId = inv.id;
  saveDB();
  return inv;
}
async function qsTakePayment(){
  var t=await _qsCheck('Take payment'); if (!t) return;
  var walk=_qsWalkin();
  var amt=_qsR2((document.getElementById('qs-pay-amount')||{}).value);
  if (walk && Math.abs(amt - t.total) > 0.005) { amt = t.total; }   // a walk-in always pays the whole total
  if (!(amt > 0)) { showToast('Enter the payment amount.','error',5000); return; }
  if (amt > t.total + 0.005) { showToast('The payment ($'+amt.toFixed(2)+') is more than the total ($'+t.total.toFixed(2)+').','error',6000); return; }
  var inv=await _qsSaveInvoice(t); if (!inv) return;
  var ok=await _recordInvoicePayment(inv, { amount:amt, date:_qsToday(),
    method:(document.getElementById('qs-pay-method')||{}).value||'cash',
    reference:(document.getElementById('qs-pay-ref')||{}).value||'', notes:'Counter sale' });
  if (!ok) {
    // the sale is kept as a draft (not owed, not in the totals); pressing Take payment again uses the same invoice
    showToast('Payment not recorded — the sale is saved as draft '+inv.num+'. Fix the problem and press Take payment again.','error',9000);
    renderInvoicesPage(); return;
  }
  var done=(DB.invoices||[]).find(function(i){ return i.id===inv.id; }) || inv;
  closeModal('modal-quick-sale');
  renderInvoicesPage();
  showToast('Counter sale '+done.num+' — '+(done.status==='paid' ? 'paid in full ✓' : 'payment recorded, balance on the account'),'success',6000);
  if (typeof showConfirm==='function' && typeof invOpenPdf==='function') {
    if (await showConfirm('Open '+done.num+' to print or save a copy for the customer?', { title:'Counter sale done', okLabel:'Open the invoice', cancelLabel:'No thanks' })) invOpenPdf(done);
  }
}
async function qsBillOnAccount(){
  if (_qsWalkin()) { showToast('A walk-in pays now — use Take payment.','error',5000); return; }
  var t=await _qsCheck('Bill on account'); if (!t) return;
  var inv=await _qsSaveInvoice(t); if (!inv) return;
  closeModal('modal-quick-sale');
  if (typeof goPage==='function') goPage('invoices');
  renderInvoicesPage();
  if (typeof reprintInvoice==='function') { try { reprintInvoice(inv.id); } catch(e){} }
  showToast('Counter sale '+inv.num+' made on '+(inv.terms||'their terms')+' — check it, then "Print & mark sent" or Email','success',7000);
}
