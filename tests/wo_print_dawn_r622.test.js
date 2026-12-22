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
ok('Billing block prints the Bill To', /<h2>Billing<\/h2>/.test(h) && /PO Box 997/.test(h) && /Rock Hill, SC 29731/.test(h));
ok('PO # / Reference # prints', /PO # \/ Reference #/.test(h) && />100</.test(h));
ok('tax-exempt customer prints "Tax exempt" (not the WO 7%)', /Tax exempt/.test(h));
ok('manual time entry prints with tech, time and hours', /Ernie Johnson/.test(h) && /Time entry/.test(h) && /4\.67/.test(h) && /8:00 AM–12:40 PM/.test(h));
ok('lunch time never prints as labor', (h.match(/Ernie Johnson/g) || []).length === 1);
ok('footer has only what the letterhead has — no empty pieces, no hardwired site', !/tcssbuild/.test(h) && !/\|&nbsp;\s*&nbsp;\|/.test(h) && /336-629-7474/.test(h));
ok('signature line names the WO\'s company, not "TCSS" hardwired', /Authorized By \(TCSS\)/.test(h) && !/Authorized By \(TCSS\)/.test(W));
const h2 = run({ 'wo.view_financial': true }, { taxExempt: false, defaultTaxRate: 6.75 });
ok('not exempt → the WO\'s own rate', /7%/.test(h2));
const h3 = run({}, { taxExempt: true });
ok('no money permission → no Billing block, no $ totals', !/<h2>Billing<\/h2>/.test(h3) && !/TOTAL ESTIMATED COST/.test(h3) && !/\$95\/hr/.test(h3));
const css = new Function(doc + '; return _woDocCss("");')();
ok('text a couple sizes bigger (body 14, tables 13, labels 11)', /body\{padding:24px;font-size:14px/.test(css) && /table\{width:100%;border-collapse:collapse;font-size:13px/.test(css) && /\.field-label\{font-size:11px/.test(css));
ok('print window offers Save PDF and Print', /⬇ Save PDF<\/button><button onclick="window\.print\(\)">🖨 Print/.test(W));
ok('Save PDF makes a real file from the same document', /async function woSavePdf\(woId\)/.test(W) && /_woDocHTML\(woId, pdRows\)\+'<\/div>'/.test(W) && /pdf\.save\(_woPdfName\(wo\)\+'\.pdf'\)/.test(W));
ok('editor has a Save PDF button beside Print', /onclick="woSavePdf\(_woCurrentId\)" id="wo-btn-pdf"/.test(H));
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
ok('r625: Bill To box plain white with a gray border', /\.bill-box\{background:#fff;border:1px solid #cfd8dc/.test(W) && !/#f3effa/.test(W));
ok('r625: PDF keeps rows/boxes whole and moves a heading with what follows — not whole sections', /blocks:'tr,\.bill-box,\.desc-box,\.sig-section,\.field-val,\[data-pb-keep\]', heads:'h2'/.test(W) && !/blocks:'tr,\.section,/.test(W));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
