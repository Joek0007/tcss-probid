// r622 — Dawn 12/21 "Probid Rev 618 Work Order Issues" (scanned WO-904545): the printed work order left out the Bill To,
// PO # / Reference #, tax and manual time; text too small; footer "| | | tcssbuild.com"; list cut customer names.
const fs = require('fs');
const R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const W = R('js/workorders.js'), C = R('js/core.js'), H = R('index.html');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r622 work order print + list ──');
const pick = (src, a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const doc = pick(W, 'function _woDocCss(', 'function printWorkOrder(');
const te = pick(W, 'function _woTimeEntries(', 'function renderWOLaborTab(');
const core = pick(C, 'function _numOrNull(', '// Labor rate:') + pick(C, 'function _custBillTo(', 'window._laborRoundingCfg');
function run(perms, cust){
  const DB = {
    settings: { taxRate: 7 },
    workOrders: [{ id:'wo-1', woNumber:'WO-904545', customerId:'c1', customerName:'TotalBC / Rowland & Yauger Attorneys (Carthage)', status:'Open', taxRate:7, refNum:'100', laborRate:95,
      billTo:{ street:'PO Box 997', city:'Rock Hill', state:'SC', zip:'29731', name:'' }, description:'Test data cable', siteAddr:'107 Monroe St', siteCity:'Carthage', siteState:'NC', siteZip:'28327' }],
    customers: [ Object.assign({ id:'c1', name:'TotalBC / Rowland & Yauger Attorneys (Carthage)', accountNumber:'45194' }, cust) ],
    timeEntries: [{ id:'t1', woId:'wo-1', isManual:true, techName:'Ernie Johnson', startTime:'08:00', endTime:'12:40', totalHours:4.67, date:'2026-12-21', entryType:'work' },
                  { id:'t2', woId:'wo-1', isManual:true, techName:'Ernie Johnson', totalHours:0.5, entryType:'lunch' }],
    woLabor: [], woParts: [], woExpenses: [], woChecklist: [], team: []
  };
  const brand = { cname:'Total Communications Systems & Solutions, Inc.', cabbr:'TCSS', cphone:'336-629-7474', cemail:'info@x.com', cweb:'', caddr:'3203 Hwy' };
  return new Function('DB', '_brandFor', '_woHasBillTo', 'hasPermission', 'calDate', 'mailCfg', '_getWOStatusDef', 'siteById',
    core + te + doc + '; return _woDocHTML("wo-1", []);')(DB, () => brand, w => !!(w && w.billTo && (w.billTo.street||w.billTo.city||w.billTo.zip)), k => !!perms[k], d => new Date(d + 'T12:00:00'), () => ({ info:'' }), () => ({ color:'#1565c0' }), () => null);
}
const h = run({ 'wo.view_financial': true }, { taxExempt: true, billTo: { street:'PO Box 997', city:'Rock Hill', state:'SC', zip:'29731', name:'TotalBC' } });
ok('Billing block prints the Bill To', /<div class="lbl">Bill to<\/div>/.test(h) && /PO Box 997/.test(h) && /Rock Hill, SC 29731/.test(h));
ok('PO # / Reference # prints (r626: once, in the strip)', /PO \/ Ref #/.test(h) && />100</.test(h) && (h.match(/>100</g)||[]).length === 1);
ok('tax-exempt customer prints "Tax rate: Exempt" (not the WO 7%)', /<b style="color:#17212b">Tax rate:<\/b> Exempt/.test(h));
ok('manual time entry prints with tech, time and hours', /Ernie Johnson/.test(h) && /4\.67/.test(h) && /8:00 AM–12:40 PM/.test(h));
ok('lunch time never prints as labor', (h.match(/Ernie Johnson/g) || []).length === 1);
ok('footer has only what the letterhead has — no empty pieces, no hardwired site', !/tcssbuild/.test(h) && !/\|&nbsp;\s*&nbsp;\|/.test(h) && /336-629-7474/.test(h));
ok('signature line names the WO\'s company, not "TCSS" hardwired', /Authorized by \(TCSS\)/.test(h) && !/Authorized by \(TCSS\)/.test(W));
const h2 = run({ 'wo.view_financial': true }, { taxExempt: false, defaultTaxRate: 6.75 });
ok('not exempt → the WO\'s own rate', /7%/.test(h2));
const h3 = run({}, { taxExempt: true });
ok('no money permission → no Bill To, no rate/amounts, no total', !/>Bill to</.test(h3) && !/Estimated total/.test(h3) && !/\$95/.test(h3) && /4\.67/.test(h3));
const css = new Function(doc + '; return _woDocCss("");')();
ok('r626 sizes: body 13, tables 12.5, labels 11 bold and dark (Joe: labels first, values regular)', /body\{padding:24px;font-size:13px/.test(css) && /table\{width:100%;border-collapse:collapse;font-size:12\.5px/.test(css) && /\.lbl\{font-size:11px;font-weight:700;[^}]*color:#17212b/.test(css) && /\.val\{font-size:13px;color:#3a4856/.test(css));
ok('print window offers Save PDF and Print', /⬇ Save PDF<\/button><button onclick="window\.print\(\)">🖨 Print/.test(W));
ok('Save PDF makes a real file from the same document', /async function woSavePdf\(woId(, sopts)?\)/.test(W) && /_woDocHTML\(woId, pdRows\)\+'<\/div>'/.test(W) && /pdf\.save\(_woPdfName\(wo\)\+'\.pdf'\)/.test(W));
ok('r629: the bottom has Print + Save like the top (no separate Save PDF; Print opens the work order with Save PDF inside)', !/id="wo-btn-pdf"/.test(H) && /onclick="saveWorkOrder\(\)">💾 Save<\/button>/.test(H) && !/Save Work Order<\/button>/.test(H));
ok('label says PO # / Reference #', />PO # \/ Reference #<\/label>/.test(H));
ok('picking a customer sets the tax box by the one tax rule', /tx\.value = resolveTaxRate\(\{ customer: cust/.test(W));
ok('list: customer column wider and wraps to 2 lines with full name on hover', /'88px 230px 1fr/.test(W) && /class="wo-cust-name" title=/.test(W) && /-webkit-line-clamp:2/.test(W));
ok('r624: the WO PDF is drawn without browserDraw (blank pages measured live)', !/mb:44, browserDraw:true/.test(W) && /r624: NOT browserDraw/.test(W));
ok('r624: print buttons sit on their own row, not over the WO number', /\.no-print-bar\{display:flex;justify-content:flex-end/.test(W) && !/no-print-bar\{position:fixed/.test(W));
// r625 — Joe's review of prod WO-904545's PDF
const hSame = run({ 'wo.view_financial': true }, { taxExempt: true, billTo: { street:'PO Box 997', city:'Rock Hill', state:'SC', zip:'29731', name:'TotalBC' } });
ok('r625: no "billed to someone else" when the WO Bill To equals the customer\'s', !/billed to someone else/.test(hSame));
const hDiff = run({ 'wo.view_financial': true }, { taxExempt: true, billTo: { street:'1 Other Rd', city:'Asheboro', state:'NC', zip:'27203' } });
ok('r625: the note shows when the address really differs', /billed to someone else/.test(hDiff));
ok('r625: no status badge on the printout', !/class="wo-status"/.test(hSame));
ok('r626: boxes are outlined 1.5px gray, no lavender', /\.box\{border:1\.5px solid #9aa7b4/.test(W) && !/#f3effa/.test(W));
ok('r626: PDF — headings are blocks (r625 rule never ran), a table title row moves with its first row', /blocks:'tr,h2,\.box,\.totals,\.sig-section,\.strip,\[data-pb-keep\]', heads:'h2,thead tr'/.test(W) && !/blocks:'tr,\.section,/.test(W));
// r626 — Joe's look A
const Q = R('js/quotes.js');
ok('r626: no empty fields printed (no Opened / Closed / dash placeholders in the strip)', !/>Opened</.test(h) && !/>Closed</.test(h) && !/class="val">—</.test(h));
ok('r626: SERVICE ORDER over the number, account under it, white header with a blue rule', /SERVICE ORDER<\/div><div class="wo-num">WO-904545/.test(h) && /Account 45194/.test(h) && /\.header\{[^}]*border-bottom:3px solid #1d3f94/.test(css));
ok('r626: Work requested is its own full-width box', /class="box desc-box"><div class="lbl">Work requested/.test(h));
ok('r626: tables striped every other row', /tbody tr:nth-child\(even\) td\{background:#f3f6fa\}/.test(css));
ok('r626: three signature lines (customer, technician, authorized by)', /Customer signature/.test(h) && /Technician signature/.test(h) && /Authorized by/.test(h));
ok('r626: quiet total — a bold line under a rule, Tax Exempt shown for exempt customers', /class="t-grand"><span>Estimated total<\/span><span>\$443\.65/.test(h) && /<span>Tax<\/span><span>Exempt/.test(h) && !/TOTAL ESTIMATED COST/.test(h));
ok('r626: pager — a heading followed by a table title row looks through to the first row', /var prevBot = r\.bottom;/.test(Q) && /matches\(HEADS\)\) \{ prevBot = nr\.bottom; continue; \}/.test(Q));
ok('r626: onsite contact = the WO\'s picked contact, name · phone', /var _contact = wo\.contactId \? \(DB\.contacts\|\|\[\]\)\.find/.test(W) && /Onsite contact:<\/b> '\+esc\(\[_contact\.name, _contact\.phone\]/.test(W));
// r627 — Joe's review of the r626 prod PDF
ok('r627: Tax rate on its own bold line in Bill To, level with Onsite contact (pushed to the box bottom)', /Tax rate:<\/b> 7%/.test(h2) && /\.box-sep\{border-top:1px solid #e3e8ee;margin-top:auto/.test(css) && /\.box\{[^}]*display:flex;flex-direction:column/.test(css));
ok('r627: totals and signatures are one kept block (signatures never alone on a page)', /<div class="close-block" data-pb-keep><div class="totals">[\s\S]*<div class="sig-section">/.test(h) && /\.close-block\{break-inside:avoid/.test(css));
ok('r627: tighter top and the strip spread across the page', /\.header\{[^}]*padding:0 0 10px/.test(css) && /\.strip\{display:flex;flex-wrap:wrap;justify-content:space-between/.test(css));
// r629 — Joe's review of r627/r628 prints (Q = quotes.js, declared above)
ok('r629: signatures + footer are one bottom block pinned to the bottom of the last page (PDF)', /<div class="wo-bottom"><div class="sig-section">/.test(h) && /pinBottom:'\.wo-bottom'/.test(W) && /function _pdfPinBottom\(el, pageDom, sel\)/.test(Q) && /if \(opts\.pinBottom\) _pdfPinBottom\(el, pageDom, opts\.pinBottom\)/.test(Q));
ok('r629: the print page is laid out at the printed width and pins the signatures too', /\.wo-print-page\{width:710px/.test(W) && /<div class="wo-print-page">'\+_woDocHTML\(woId, pdRows\)/.test(W) && /_pdfPinBottom\(pg,H,"\.wo-bottom"\)/.test(W));   // r630: pinned by the shared pager, not wo-pin-sp
ok('r629: a last PDF page with no ink is dropped (no blank page 2)', /while \(pages > 1\) \{/.test(Q) && /!_pdfCanvasHasInk\(_lc\)\) pages--;/.test(Q));

// r630 — print window uses the shared page breaker (real browser print of a 30-line order went to 3 pages with r629)
{
  const W630 = R('js/workorders.js');
  const pw = W630.slice(W630.indexOf('function printWorkOrder'), W630.indexOf('async function woSavePdf'));
  ok('r630: print page carries the shared pager functions', /_pdfPaginate\.toString\(\)\+_pdfRepeatHeads\.toString\(\)\+_pdfPinBottom\.toString\(\)/.test(pw));
  ok('r630: print page pages at 950 px and pins .wo-bottom', /H=950/.test(pw) && /_pdfPinBottom\(pg,H,"\.wo-bottom"\)/.test(pw));
  ok('r630: browser title/total repeat off in print', /@media print\{\.wo-print-page thead,\.wo-print-page tfoot\{display:table-row-group\}\}/.test(pw));
  ok('r630: no old spacer math left', !/wo-pin-sp/.test(pw));
}
// r632 — r631's 48px gap pushed a nearly full order (WO-904545) to 2 pages; the gap is back to 26px as the minimum,
// and the bottom pin adds space above the signatures only when the page has room.
ok('r632: 26px minimum gap above the signature lines', /\.sig-section\{margin-top:26px;/.test(R('js/workorders.js')));
// r633 — work order PDF page margins 22/24 (r632 measured WO-904545: the page's writing area was full, 0 px spare)
ok('r633: work order PDF margins mt 22 / mb 24', /pinBottom:'\.wo-bottom', format:'letter', mt:22, mb:24,/.test(R('js/workorders.js')));
// r634 — Save PDF in the print window shows the finished PDF there (Download link + viewer) instead of an automatic download
{ const W634 = R('js/workorders.js');
  ok('r634: print window Save PDF passes showIn:window', /woSavePdf\(\\'[^]*?\{showIn:window\}\)/.test(W634));
  ok('r634: woSavePdf shows the PDF in the given window', /if \(sopts\.showIn && !sopts\.showIn\.closed\) \{ _woShowPdfIn\(/.test(W634));
  ok('r634: shown page has a Download link with the file name', /id="wo-pdf-dl" href="'\+url\+'" download="'\+esc\(fname\)/.test(W634));
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
