// r518 — Joe 12/17 after the first live design-C invoice: faint grey lines between sections + a seam in the Balance due
// bar (the app's own td{padding;border-bottom} style leaked into the PDF), a slow send (html2canvas copied ~16,000 app
// elements: 8.2 s vs 0.5 s), "LLC., 432", and a footer that was too big ("Thank you" centered at the very bottom, page #
// bottom right). Also Lisa 12/17: "6 change(s) could not be saved" for a day with no names — the warning now says which + why.
const fs = require('fs'), path = require('path'), vm = require('vm');
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
const A = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) throw new Error('missing ' + name); let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r518 invoice polish + named sync warnings ──');

const ctx = { DB: { invoicePayments: [], workOrders: [], customers: [] }, Math, Number, String, Date, isFinite, parseFloat, parseInt };
vm.createContext(ctx);
vm.runInContext(['_invCustDesc', '_invCustNotes', '_invDateUS', '_invDueDisplay', 'invDocHTML'].map(n => grab(Q, n)).join('\n'), ctx);
const run = (inv, co, opts) => { ctx.__a = [inv, co, opts]; return vm.runInContext('invDocHTML(__a[0], __a[1], __a[2])', ctx); };
const co = { cname: 'Coastal Cabling LLC.', caddr: '9 Dock St, Port, NC 28400', cphone: '555-0200', cemail: 'office@coastal.test' };
const inv = { id: 'i1', num: 'INV-1', date: '2026-12-01', due: '2026-12-31', terms: 'Net 30', billName: 'Cust', job: { address: '1 Site Rd' },
  items: [{ desc: 'A', qty: 1, unitPrice: 10 }, { desc: 'B', qty: 2, unitPrice: 5 }], subtotal: 20, taxAmt: 0, total: 20 };
inv.notes = 'Installed 12 drops.'; const h = run(inv, co, {});

// 1) no app style leaks: every <td>/<th> sets its own border + padding
const cells = h.match(/<t[dh][\s>][^>]*>/g) || [];
const leaky = cells.filter(c => !/border(-bottom)?:/.test(c) || !/padding:/.test(c));
ok(cells.length > 10 && leaky.length === 0, 'every table cell sets its own border + padding (the app\'s td style can\'t add grey lines or spacing) — ' + cells.length + ' cells');
// 2) Balance due is one navy cell (no seam)
ok(/<td colspan="2" style="padding:0;border:0;background:#1b3a63"><table[^>]*><tr><td[^>]*>Balance due<\/td>/.test(h) && !/<td[^>]*background:#1b3a63[^>]*>Balance due/.test(h), 'Balance due bar is one navy cell — no seam between label and amount');
// 3) footer: short remit line, no "LLC., ", thank-you centered; PDF version leaves the thank-you to the page footer
ok(/Remit to:<\/span> Coastal Cabling LLC\. &nbsp;&middot;&nbsp; 9 Dock St/.test(h) && !/LLC\., /.test(h), 'remit line: name exactly as entered, then · address (no "LLC., "; r521)');
ok(/font-size:10\.5px[^"]*">[\s\S]*Remit to:/.test(h), 'remit line is small (10.5px)');
ok(/text-align:center[^"]*">Thank you for your business\.<\/div>/.test(h), 'on screen / in the email: "Thank you for your business." centered at the end');
const hp = run(inv, co, { pdf: true });
ok(!/Thank you for your business/.test(hp), 'PDF copy leaves the thank-you to the page footer');
// 4) PDF builder: invoice footer + skips the app's own elements
const P = grab(Q, '_pdfFromDiv');
ok(/opts\.invoiceFooter/.test(P) && /'Page ' \+ \(pi \+ 1\) \+ ' of ' \+ pages/.test(P) && /pi === pages - 1/.test(P) && /Thank you for your business\./.test(P), 'PDF footer: page # bottom right, "Thank you" on the last page (r541: under the remit line, no overlap)');
ok(/var _skipApp = function\(n\)/.test(P) && /ignoreElements:_skipApp/.test(P) && /n\.parentElement === document\.body && n !== el && !n\.contains\(el\)/.test(P), 'PDF capture skips the app\'s other top-level blocks (8.2 s → 0.5 s measured live)');
ok(/invoiceFooter:true/.test(grab(Q, 'invRenderPdf', 'async function ')) && /pdf: true/.test(grab(Q, 'invRenderPdf', 'async function ')) && /parts\.pdfBlob \|\| \(await invRenderPdf/.test(grab(Q, 'sendInvoiceConfirmed')), 'invoice email: PDF made from the pdf copy with the invoice footer (r541: the one shared invoice file)');
// 5) named sync warnings (run the real helper)
const c2 = { String }; vm.createContext(c2); vm.runInContext(grab(A, '_pushErrPlain'), c2);
const P2 = s => { c2.__s = s; return vm.runInContext('_pushErrPlain(__s)', c2); };
ok(P2('customer Acme Inc: duplicate key value violates unique constraint "customers_account_number_uidx"') === 'customer Acme Inc (its account # is already used by another customer)', 'account # clash said in plain words, with the customer\'s name');
ok(P2('contact Bob: insert or update on table "contacts" violates foreign key constraint "contacts_customer_id_fkey"') === 'contact Bob (its customer is not saved yet)', 'contact waiting on its customer said in plain words');
ok(/could not be saved to the cloud — kept locally and will retry: ' \+ _pushErrors\.slice\(0,3\)\.map\(_pushErrPlain\)/.test(A), 'the warning toast names up to 3 items and why');
// r519 (Joe): "Work Performed" heading; navy edges on the header cells (no light seams)
ok(/>Work Performed<\/div>/.test(h) && !/>Notes<\/div>/.test(h), 'r519: the notes box is headed "Work Performed"');
ok(/<th style="border:1px solid #1b3a63;padding:7px 10px;/.test(h), 'r519: header cells have navy edges (no seams)');
// r520 (measured on Joe's Windows laptop at 150%): the browser draws the invoice (exact text, no seams); blank/failed → old drawing
const P3 = grab(Q, '_pdfFromDiv');
ok(/if \(opts\.browserDraw\)/.test(P3) && /foreignObjectRendering:true/.test(P3) && /el\.style\.cssText = _prev/.test(P3) && /if \(!canvas\) canvas = await html2canvas\(el, \{ scale:2/.test(P3), 'r520: invoice PDF drawn by the browser, element put back after, old drawing as the fallback');
ok(/browserDraw:true/.test(grab(Q, 'invRenderPdf', 'async function ')), 'r520: the invoice PDF asks for browser drawing (r541: in the shared builder)');
const c3 = {}; vm.createContext(c3); vm.runInContext(grab(Q, '_pdfCanvasHasInk'), c3);
const fakeCanvas = (px) => ({ width: 4, height: 4, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16).fill(px) }) }) });
c3.__a = fakeCanvas(255); c3.__b = fakeCanvas(30);
ok(vm.runInContext('_pdfCanvasHasInk(__a)', c3) === false && vm.runInContext('_pdfCanvasHasInk(__b)', c3) === true, 'r520: a blank white capture is detected (→ fallback); a drawn one is kept');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
