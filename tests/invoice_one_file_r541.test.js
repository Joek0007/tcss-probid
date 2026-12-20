// r541 — one invoice file for Preview, Print, the list's print icon, the email review and the attachment.
const fs = require('fs'), path = require('path'), vm = require('vm');
const Q = fs.readFileSync(path.join(__dirname, '..', 'js/quotes.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r541 one invoice file everywhere ──');
// labor line filtered when notes use <br> (INV-13023)
const ctx = {}; vm.createContext(ctx); vm.runInContext(grab(Q, '_invCustNotes'), ctx);
const out = vm.runInContext("_invCustNotes('Labor: 24.00 hrs @ $125/hr<br>Troubleshot (2) cameras.<br>Tested and reinstalled cameras.')", ctx);
ok(!/Labor:/.test(out) && /Troubleshot \(2\) cameras\./.test(out) && /Tested and reinstalled/.test(out), 'labor-rate line dropped from <br> notes; the real work text stays');
const out2 = vm.runInContext("_invCustNotes('<div>Labor: 2.50 hrs @ $95/hr</div><div>Pulled 4 cables</div>')", ctx);
ok(!/Labor:/.test(out2) && /Pulled 4 cables/.test(out2), 'same for <div> lines');
ok(vm.runInContext("_invCustNotes('Parts: X\\nFixed it')", ctx) === 'Parts: X\nFixed it', 'notes without a labor line are unchanged');
// every view uses the one PDF
ok(/invOpenPdf\(invData\);\s+\/\/ r541: Preview/.test(grab(Q, 'previewInvoice')), 'Preview opens the PDF');
ok(/invOpenPdf\(invData\)/.test(grab(Q, 'saveAndPrintInvoice', 'async function ')), 'Print opens the same PDF');
ok(/invOpenPdf\(inv\)/.test(grab(Q, 'printInvoiceDirect')), 'the list print icon opens the same PDF');
const eid = grab(Q, 'emailInvoiceDirect');
ok(/invRenderPdf\(parts\.inv/.test(eid) && /frame\.src = URL\.createObjectURL\(parts\.pdfBlob\)/.test(eid), 'email review shows the PDF that will be attached');
ok(/var pdfBlob = parts\.pdfBlob \|\|/.test(grab(Q, 'sendInvoiceConfirmed', 'async function ')), 'Send attaches the exact previewed file');
const r = grab(Q, 'invRenderPdf', 'async function ');
ok(/width:816px/.test(r) && /padding:0 48px/.test(r) && /pdf: true/.test(r), 'drawn at true size: 816 px page, 48 px margins (no 661 px stretch)');
// footer: no overlap, remit + thanks at the bottom of the last page, page numbers, page-2 header
const f = grab(Q, '_pdfFromDiv', 'async function ');
ok(/'Page ' \+ \(pi \+ 1\) \+ ' of ' \+ pages/.test(f) && /pi === pages - 1/.test(f) && /Thank you for your business\./.test(f) && /Thank you for your business\./.test(f), 'thank-you goes on its own line under the remit line (no overlap)');
ok(/pi > 0 && foot/.test(f) && /— continued/.test(f), 'page 2+ gets a small header');
ok(!/if \(foot\) pdf\.text\(foot, 18, pageH - 12/.test(f), 'old overlapping footer text is gone');
const d = grab(Q, 'invDocHTML');
ok(/opts\.pdf \? '' : '<div data-pb-keep="1" style="margin-top:22px;padding-top:8px/.test(d), 'the PDF leaves the remit block to its page footer (email body keeps it)');

// quote editor loop (measured live on r540): qaRenderBar → getQData → calcTotals → qaRenderBar every ~260 ms
const RP = fs.readFileSync(path.join(__dirname, '..', 'js/reports.js'), 'utf8');
const ct = grab(Q, 'calcTotals'), gq = grab(RP, 'getQData');
ok(/window\._qqReadDepth > 0/.test(ct) && /setTimeout\(qaRenderBar, 250\)/.test(ct), 'calcTotals skips scheduling the approval bar / chip during a read');
ok(/_gw\._qqReadDepth = \(_gw\._qqReadDepth \|\| 0\) \+ 1;\s*\n\s*try \{ totals = calcTotals\(\); \} finally \{ _gw\._qqReadDepth--; \}/.test(gq), 'getQData marks its calcTotals call as a read');
{ // run it: a read must not schedule; a normal call must
  let scheduled = 0; const w = { _qqReadDepth: 0 };
  const c = { window: w, qaRenderBar(){}, qrRenderChipSoon(){ scheduled++; }, clearTimeout(){}, setTimeout(){ scheduled++; } };
  vm.createContext(c);
  vm.runInContext("function run(read){ if (read) window._qqReadDepth++; try {" + ct.slice(ct.indexOf("if (!(typeof window"), (ct.indexOf("// r610\n  }") >= 0 ? ct.indexOf("// r610\n  }") + 12 : ct.indexOf("// r466\n  }") + 12)) + " } finally { if (read) window._qqReadDepth--; } }", c);
  vm.runInContext('run(true)', c); const afterRead = scheduled; vm.runInContext('run(false)', c);
  ok(afterRead === 0 && scheduled >= 2, 'a read schedules nothing; a real change schedules the bar and the chip (r610: + the status redraw)');
}

// r542 (Joe 12/18 2 AM): the last Work Performed line was clipped; the footer wrapped with a hanging indent
ok(/padding:0 48px 28px/.test(r) && /mb:72/.test(r), 'r542: room under the content so the last line is never clipped');
const f2 = grab(Q, '_pdfFromDiv', 'async function ');
ok(/_body\.indexOf\('Please include'\)/.test(f2) && /k \? _fx : _fx \+ _lw/.test(f2), 'r542: wrapped remit lines flush left (no hanging indent)');
ok(/'  \\u00b7  ' : ''\) \+ 'Thank you for your business\.'/.test(f2) && /pdf\.text\(_l2, _fx, _last\)/.test(f2) && /pageW - _fx, _last, \{ align:'right' \}/.test(f2) && /_last = pageH - 26/.test(f2), 'r543 (Joe): "Please include … · Thank you for your business." on one line, Page x of y at its right, footer low on the page');

// r544 (Joe: "whatever you think"): the email MESSAGE is a short note; the attached PDF is the only copy of the invoice
const eb = grab(Q, '_invEmailBuild');
ok(/var invoiceHTML = _invEmailNoteHTML\(inv, co, _remitEmail, _pays\);/.test(eb), 'r544: the email message is the short note, not a second drawing of the invoice');
{ const c = { _invDateUS: x => x, _invDueDisplay: () => 'Due on receipt' }; vm.createContext(c); vm.runInContext(grab(Q, '_invEmailNoteHTML'), c);
  const h = vm.runInContext("_invEmailNoteHTML({num:'INV-9', billName:'Acme', total:300, date:'2026-12-17'}, {cname:'Co A', caddr:'1 Main St', cphone:'555'}, 'ap@co.com', [{amount:100}])", c);
  ok(/INV-9/.test(h) && /\$200\.00/.test(h) && /is attached as a PDF/.test(h) && /Remit payment to<\/div>Co A<br>1 Main St/.test(h) && /Amount due/.test(h) && !/Work Performed|DESCRIPTION/i.test(h), 'r544: note shows number, amount due after payments, remit; no line items'); }

// r545: the logo was still loading when the PDF was drawn (measured live: complete:false, width 0 → no logo in the email PDF)
ok(/im\.decode\(\)\.catch/.test(r) && /setTimeout\(r, 4000\)/.test(r) && r.indexOf('im.decode') < r.indexOf('_pdfFromDiv(div'), 'r545: waits for the logo (and every image) before drawing the PDF, at most 4 s');
console.log(`  ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
