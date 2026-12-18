// r521 — Joe 12/17 side-by-side (template vs the PDF he received) + Dawn 12/17 "one materials line".
// Runs the REAL helpers from js/quotes.js / js/workorders.js.
const fs = require('fs'), path = require('path'), vm = require('vm');
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
const W = fs.readFileSync(path.join(__dirname, '..', 'js', 'workorders.js'), 'utf8');
const C = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) throw new Error('missing ' + name); let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r521 invoice PDF fixes + materials one line ──');

const ctx = { DB: { invoicePayments: [], workOrders: [], customers: [] }, Math, Number, String, Date, isFinite, parseFloat, parseInt, Array, Object };
vm.createContext(ctx);
vm.runInContext([grab(C, 'htmlToPlain'), '_invCustDesc', '_invCustNotes', '_invDateUS', '_invDueDisplay', 'invDocHTML', '_invCombineMaterials', '_invSplitMaterials']
  .map(n => n.startsWith('function') ? n : grab(Q, n)).join('\n'), ctx);
const run = (inv, co, opts) => { ctx.__a = [inv, co, opts]; return vm.runInContext('invDocHTML(__a[0], __a[1], __a[2])', ctx); };
const co = { cname: 'Total Communications Systems & Solutions, Inc.', caddr: '3203 US Hwy 220 Business S, Asheboro, NC 27205' };
const base = { id: 'i1', num: 'INV-1', date: '2026-12-01', terms: 'Net 30', billName: 'Cust', job: {}, items: [{ desc: 'A', qty: 1, unitPrice: 10 }], subtotal: 10, taxAmt: 0, total: 10,
  notes: '<p>Tested cable and found a bad jack <span style="color:#1565c0">(UKJ600-BLUE)</span>.</p><p><b style="font-size:16px">Material:</b><br>1 C6 blue jack</p>' };
const h = run(base, co, {});

// 4) remit keeps "Inc."
ok(/Remit to:<\/span> Total Communications Systems &amp; Solutions, Inc\. &nbsp;&middot;&nbsp; 3203/.test(h) && !/Inc, 3203/.test(h), 'remit line keeps "Inc." (no "Inc, 3203")');
// 5) Work Performed plain, one style
const wp = h.slice(h.indexOf('Work Performed'), h.indexOf('Work Performed') + 400);
ok(!/color:#1565c0|<span style="color|font-size:16px|<b /.test(wp) && /\(UKJ600-BLUE\)/.test(wp) && /Material:<br>1 C6 blue jack/.test(wp), 'Work Performed shows the note as plain text in one style (no blue, no bigger bold lines), line breaks kept');
// 6) Bill To full width when there's no job site
ok(!/<td width="50%" style="padding:0;border:0"><\/td>/.test(h) && /<td style="vertical-align:top;padding:0;border:0"><table[^>]*><tr><td[^>]*>Bill to/.test(h), 'no job site: Bill To spans the full width (no blank half)');
ok(/Job site/.test(run(Object.assign({}, base, { job: { address: '1 Site Rd' } }), co, {})), 'with a job site: Bill To + Job site side by side');
// 1-3) PDF builder
const P = grab(Q, '_pdfFromDiv', 'async function ');
ok(/format: opts\.format \|\| 'a4'/.test(P) && /format:'letter'/.test(grab(Q, 'invRenderPdf', 'async function ')), 'invoice PDF is US Letter (others unchanged)');
ok(/var _bz = parseFloat\(\(document\.body && document\.body\.style\.zoom\)/.test(P) && /el\.style\.zoom = String\(1 \/ _bz\)/.test(P) && /onclone:_unzoom/.test(P) && /width:_cw, height:_ch/.test(P) && /finally \{ el\.style\.zoom = _prevZoom/.test(P),
  'Text Size zoom cancelled on the PDF copy while measuring, drawn copy un-zoomed, zoom put back after (measured: margins 37/35 px)');
ok(/else canvas = _pdfFoShift\(canvas, 2\)/.test(P) && /x\.drawImage\(canvas, -d, -d\)/.test(grab(Q, '_pdfFoShift')) && /var d = scale \* scale/.test(grab(Q, '_pdfFoShift')), 'browser drawing moved back by html2canvas\'s own scale×scale offset (measured 42/41 pt, same as the old drawing)');
ok(/format:'letter',\s*mt:34,/.test(Q), 'invoice PDF top margin matches the template (r541: true-size page, 34 px = the old 9 + 20 px padding at 1.23x)');
ok(/padding:20px 45px 32px/.test(grab(Q, '_invEmailBuild')), 'invoice PDF copy uses the template margins (smaller top)');

// Materials: one line ⇄ itemized, nothing lost
const items = [ { desc: 'Labor (2 hrs)', cat: 'Labor', qty: 2, unitPrice: 100 },
  { desc: 'CAT6 jack', cat: 'Material', qty: 12, unitPrice: 5.48, cost: 3, _part: true },
  { desc: 'Patch panel', cat: 'Material', qty: 1, unitPrice: 142, cost: 90, _part: true },
  { desc: 'Mileage', cat: 'Expense', qty: 1, unitPrice: 25 } ];
ctx.__i = items;
const one = vm.runInContext('_invCombineMaterials(__i)', ctx);
const mat = one.find(l => l._matsCombined);
ok(one.length === 3 && mat && mat.desc === 'Materials' && mat.qty === 1 && mat.unitPrice === 207.76 && mat.cost === 126, 'One line: 2 material lines → one "Materials" line, same total ($207.76), cost kept ($126)');
ok(one[1] === mat && one[0].cat === 'Labor' && one[2].cat === 'Expense', 'One line: sits where the first material line was; labor and expenses untouched');
ctx.__o = one;
const back = vm.runInContext('_invSplitMaterials(__o)', ctx);
ok(JSON.stringify(back.map(l => [l.desc, l.qty, l.unitPrice, l.cost])) === JSON.stringify(items.map(l => [l.desc, l.qty, l.unitPrice, l.cost])), 'Itemized again: the exact same lines come back (flip back and forth freely)');
ctx.__o2 = JSON.parse(JSON.stringify(one));
ok(vm.runInContext('_invSplitMaterials(__o2)', ctx).length === 4, 'still works after a save/reopen (the items are stored inside the line)');
ctx.__one1 = [items[0], items[1]];
ok(vm.runInContext('_invCombineMaterials(__one1)', ctx).length === 2, 'a single material line is left alone');
ok(/if \(field==='cat' && typeof renderInvItemsEditor==='function'\) \{ renderInvItemsEditor\(\); refreshInvTotals\(\); return; \}/.test(grab(Q,'updateInvItem')), 'r523: changing a line to Material redraws the rows, so the switch shows at once (measured on staging: it stayed hidden)');
ok(/_invMaterialsControl\(\) \+ _invPartsMarkupControl\(\) \+ _itemRows/.test(Q) && /onclick="invMaterialsMode\(\\'itemized\\'\)"/.test(Q) && /onclick="invMaterialsMode\(\\'one\\'\)"/.test(Q), 'invoice editor shows the Itemized / One line switch');

// Work order → invoice: asked at creation, and no "Parts:" list in the notes
const cw = grab(W, 'createWOInvoice', 'async function ');
ok(/billableParts\.length >= 2/.test(cw) && /okLabel:'One "Materials" line', cancelLabel:'List each part'/.test(cw) && /if \(_oneLine\) inv\.items = _invCombineMaterials\(inv\.items\)/.test(cw), 'Create Invoice asks: one "Materials" line or list each part (2+ parts); closing it keeps them itemized');
ok(!/'Parts: '\+parts\.map/.test(cw), 'the invoice notes no longer list "Parts: …"');

// r523 (Joe 12/17): invoice list buttons keep their spots — Edit · Print · Record payment · Paid · Void/Unvoid
const L = grab(Q, 'renderInvoicesPage');
const slots = (L.match(/_invSlot\((\d+),/g) || []).map(x => +x.match(/\d+/)[0]);
ok(slots.join(',') === '66,38,38,62,80' && slots.reduce((a,b)=>a+b,0) + 4*4 === 300 && /300px;gap:12px;padding:12px 14px/.test(L),
  'invoice list: 5 fixed spots that fill the 300px Actions column');
ok(/_invSlot\(80, !_canVoid\?'':\(isVoid\?'<button class="btn btn-outline btn-sm" onclick="unvoidInvoice/.test(L) && /return '<div style="flex:0 0 '\+w\+'px;width:'\+w\+'px;display:flex">'\+btn\+'<\/div>';/.test(grab(Q,'_invSlot')),
  'a missing button leaves its spot empty (Void never slides left); Unvoid sits in Void\'s spot');
// r523: the Job button took ~12 s (measured on live) — the fingerprint looped through the approval check
const QR = fs.readFileSync(path.join(__dirname, '..', 'js', 'quoterevisions.js'), 'utf8');
const WT = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
ok(/if \(!q\._noRev && typeof qaBlocks === 'function' && qaBlocks\(q\)\)/.test(Q) && /if \(_qrHashing\) return '';[\s\S]*?finally \{ _qrHashing--; \}/.test(QR),
  'the proposal fingerprint never asks the approval check (no loop); a fingerprint never starts another');
ok(/if \(_ctjOpening\) return;/.test(WT) && /showToast\('Checking the quote…', 'info'\)/.test(WT) && /finally \{ _ctjOpening = false; \}/.test(WT),
  'Job button: shows "Checking the quote…" at once and ignores extra clicks while it checks');
// r523 (Joe 12/17): every quotes column sorts, and every heading shows it can be clicked
const RP = fs.readFileSync(path.join(__dirname, '..', 'js', 'reports.js'), 'utf8');
const HT = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cols = ['num','customer','job','env','total','margin','status','age','date'];
ok(cols.every(c => new RegExp(`onclick="qColSort\\('${c}'\\)"[^>]*>[^<]*<span class="q-ind" id="qind-${c}">⇅</span>`).test(HT)), 'quotes list: all 9 columns (not Actions) are clickable and show ⇅');
const sortKeys = (RP.match(/Q_COL_SORTS = \{[\s\S]*?\};/)[0].match(/'[a-z-]+'/g) || []).map(x => x.slice(1,-1));
ok(sortKeys.every(k => new RegExp(`<option value="${k}"`).test(HT)) && sortKeys.every(k => k==='num-desc' || new RegExp(`case '${k}'`).test(RP)),
  'every column sort has a sort rule and a dropdown value (so the heading click sticks)');
const WOJ = fs.readFileSync(path.join(__dirname, '..', 'js', 'workorders.js'), 'utf8');
ok(/_woHdrCell\('techs','Techs'\)/.test(WOJ) && /_woHdrCell\('priority','Priority'\)/.test(WOJ) && /\{ Urgent:0, High:1, Normal:2, Low:3 \}/.test(WOJ),
  'work orders list: Techs and Priority sort too (priority by urgency)');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
