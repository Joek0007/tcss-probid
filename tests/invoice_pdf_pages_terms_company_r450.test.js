// r450 — invoice + managed-services invoice PDFs use the shared paging builder; the agreement clause follows the letterhead.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const q = R('js/quotes.js'), rc = R('js/recurring.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r450 invoice PDF pages + agreement clause follows the letterhead ──');
ok('one shared builder _pdfFromDiv', /async function _pdfFromDiv\(el, opts\)/.test(q));
ok('builder measures in browser units and pages before the picture', /var rw = el\.getBoundingClientRect\(\)\.width/.test(q) && /_pdfPaginate\(el, pageDom, opts\)/.test(q));
ok('builder adds margins + "Page X of Y" footer', /'Page ' \+ \(pi \+ 1\) \+ ' of ' \+ pages/.test(q));
ok('paging takes its own blocks (invoices have no proposal classes)', /var BLOCKS = opts\.blocks \|\| _PB_BLOCKS/.test(q));
ok('proposal email uses the builder', /pdf = await _pdfFromDiv\(div, \{ (repeatHeads:true, )?footer: String\(\(q\.num/.test(q));
ok('invoice email uses the builder with invoice blocks', /await _pdfFromDiv\(div, \{ blocks:_PB_INV_BLOCKS/.test(q));
ok('invoice marks Bill To, totals, payment note, footer strip as keep-together', (q.match(/data-pb-keep="1"/g) || []).length >= 4);
ok('managed-services invoice email uses the builder', /pdf=await _pdfFromDiv\(div,\{ blocks:'tr,\[data-pb-keep\]'/.test(rc));
ok('managed-services invoice marks its boxes', (rc.match(/data-pb-keep="1"/g) || []).length >= 2);
ok('no old "slice every page height" loops left', !/pdf\.addImage\(canvas\.toDataURL\('image\/jpeg',0\.95\),'JPEG',0,-y/.test(q + rc));
ok('r451: a spacer row is never itself pushed (it chained into blank pages)', /if \(el\.hasAttribute && el\.hasAttribute\('data-pb-spacer'\)\) continue;/.test(q));
ok('r451: heads:"" really means no headings (not the proposal list)', /HEADS = opts\.heads !== undefined \? opts\.heads : _PB_HEADS/.test(q));
ok('r452: MS invoice header cells carry their dark background (the picture never painted the row\'s)', (rc.match(/<th style="background:#0d1b2a;padding:11px 14px;/g) || []).length >= 4);
ok('r452: MS invoice PDF has side margins (padded 840px wrapper)', /width:840px;padding:0 40px;box-sizing:border-box/.test(rc) && /pdf=await _pdfFromDiv\(div,\{/.test(rc));
const a = q.indexOf('function _termAlign('), b = q.indexOf('\n}\n', a) + 3;
const align = new Function(q.slice(a, b) + '; return _termAlign;')();
ok('old clause naming another company follows the letterhead',
   align('Governing law and dispute resolution per Total Communications’ standard agreement.', {}, 'Davis Coastal Cabling LLC.') === 'Governing law and dispute resolution per Davis Coastal Cabling LLC’s standard agreement.');
ok('{company} possessive drops the trailing period', align('per {company}’s standard agreement.', {}, 'Acme, Inc.') === 'per Acme, Inc’s standard agreement.');
ok('{company} elsewhere keeps the full name', align('Work by {company} crews.', {}, 'Acme, Inc.') === 'Work by Acme, Inc. crews.');
ok('no company name → clause unchanged', align('per Total Communications’ standard agreement.', {}, '') === 'per Total Communications’ standard agreement.');
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
