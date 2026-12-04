// r344 — Dawn 2026-12-04 replies on r343:
//   • INV-13017 (from WO-904526): "Net 30 — Due date blank"; notes showed "Changed VM messages on 2 phones&nbsp;"
//   • emailed invoice: "The TOTAL COMMUNICATIONS is Huge" — the 1198×163 px logo had only CSS max-width/max-height,
//     which Outlook for Windows ignores.
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
const q = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
const rc = fs.readFileSync(__dirname + '/../js/recurring.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(src, name){ const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r344 invoice due date, plain notes, email logo size ──');
eval('global.calDate=' + grab(core, 'calDate').replace(/^function \w+/, 'function'));
eval(core.slice(core.indexOf('var INV_TERMS_DAYS'), core.indexOf('\n', core.indexOf('var INV_TERMS_DAYS'))).replace('var INV_TERMS_DAYS', 'global.INV_TERMS_DAYS'));
eval('global.invDueFromTerms=' + grab(core, 'invDueFromTerms').replace(/^function \w+/, 'function'));
eval('global.htmlToPlain=' + grab(core, 'htmlToPlain').replace(/^function \w+/, 'function'));

ok('Net 30 from 2026-12-04 → 2027-01-03 (local dates, crosses the year)', invDueFromTerms('2026-12-04', 'Net 30') === '2027-01-03');
ok('Due on Receipt → same day; Net 15 → +15', invDueFromTerms('2026-12-04', 'Due on Receipt') === '2026-12-04' && invDueFromTerms('2026-12-04', 'Net 15') === '2026-12-19');
ok('unknown terms or no date → blank (left for the user)', invDueFromTerms('2026-12-04', 'Weird') === '' && invDueFromTerms('', 'Net 30') === '');
ok('"Changed VM messages on 2 phones&nbsp;" → no &nbsp;', htmlToPlain('Changed VM messages on 2 phones&nbsp;') === 'Changed VM messages on 2 phones');
ok('rich text keeps its lines', htmlToPlain('<p>Line one</p><p>Line&nbsp;two<br>three</p>') === 'Line one\nLine two\nthree');

const inv = grab(wo, 'createWOInvoice');
ok('WO invoice gets the customer\'s terms (fallback Net 30, as the editor/print always showed) and a due date', /terms:\(function\(\)\{[^\n]*defaultTerms\)\|\|'Net 30'/.test(inv) && /inv\.due = invDueFromTerms\(inv\.date, inv\.terms\)/.test(inv));
ok('WO invoice notes are plain text', /htmlToPlain\(wo\.workPerformed\|\|''\)/.test(inv));
ok('quote invoices use the same due-date rule (no UTC toISOString)', /var dueDate = \(typeof invDueFromTerms==='function'\) \? invDueFromTerms\(today, terms\)/.test(q) && !/dueDate = d\.toISOString\(\)/.test(q));
ok('opening a draft with terms but no due date fills it; terms fallback unchanged (Net 30)', /sv\('inv-terms',\s+inv\.terms\|\|'Net 30'\)/.test(q) && /sv\('inv-due',\s+inv\.due \|\| \(\(typeof invDueFromTerms/.test(q));
ok('changing Payment Terms or Invoice Date updates the due date', /id="inv-terms" onchange="invSyncDue\(\)"/.test(html) && /id="inv-date" type="date" onchange="invSyncDue\(\)"/.test(html) && /function invSyncDue\(\)/.test(q));

// email logo sizing (Outlook ignores CSS max-size): run the real helper with a fake Image
global.Image = function(){ const self = this; setTimeout(() => { self.naturalWidth = 1198; self.naturalHeight = 163; self.onload && self.onload(); }, 1); };
eval('global._emailSizeImgs=async ' + grab(core, '_emailSizeImgs').replace(/^function \w+/, 'function'));
(async () => {
  const src = '<div><img src="data:image/jpeg;base64,AAA" alt="TCSS" style="max-height:54px;max-width:240px;width:auto;height:auto;object-fit:contain"></div>';
  const out = await _emailSizeImgs(src);
  ok('1198×163 logo limited to 240×54 → width="240" height="33" attributes (Outlook honours these)', /<img width="240" height="33"/.test(out) && /style="width:240px;height:33px;/.test(out));
  ok('an image that already has a width is left alone', (await _emailSizeImgs('<img width="10" src="x" style="max-width:5px">')) === '<img width="10" src="x" style="max-width:5px">');
  ok('invoice, quote and recurring-invoice emails all size images before sending', /_emailInvoiceHTML = await _emailSizeImgs\(_emailInvoiceHTML\)/.test(q) && /htmlBody = await _emailSizeImgs\(htmlBody\)/.test(q) && /emailHTML=await _emailSizeImgs\(emailHTML\)/.test(rc));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
