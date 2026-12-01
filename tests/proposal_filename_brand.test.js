// r312 — the proposal PDF name carries the quote's brand short name, for BOTH Print/Save-as-PDF and the
// emailed attachment: "<short name> Proposal-<quote #>-<customer>". Runs the REAL _brandFor +
// _proposalFileBase sliced from quotes.js (brace-matched) against a settings shim.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(name){
  var i = src.indexOf('function '+name+'('); if (i<0) return null;
  var d=0, j=src.indexOf('{', i);
  for (; j<src.length; j++){ if (src[j]==='{') d++; else if (src[j]==='}' && --d===0) break; }
  return src.slice(i, j+1);
}
console.log('── r312 proposal PDF filename follows the Issue-under brand ──');
var a = slice('_brandFor'), b = slice('_proposalFileBase');
ok('_brandFor and _proposalFileBase exist in quotes.js', !!a && !!b);
var window = {}; var DB;
eval(a + ';' + b);
var T = { cname:'Total Communications Systems & Solutions, Inc.', cabbr:'TCSS', dccBrand:{ cname:'Davis Coastal Cabling LLC.', cabbr:'DCC' } };
var q = { num:'Q-2088', cn:'Test Company' };
DB = { settings:T };
ok('TCSS quote → "TCSS Proposal-Q-2088-Test-Company"', _proposalFileBase(Object.assign({brand:'TCSS'}, q)) === 'TCSS Proposal-Q-2088-Test-Company');
ok('DCC quote → "DCC Proposal-Q-2088-Test-Company"', _proposalFileBase(Object.assign({brand:'DCC'}, q)) === 'DCC Proposal-Q-2088-Test-Company');
ok('legacy quote (no brand) → TCSS prefix', _proposalFileBase(q) === 'TCSS Proposal-Q-2088-Test-Company');
DB = { settings:{ cname:T.cname, cabbr:'TCSS', dccBrand:{ cname:'Davis Coastal Cabling LLC.' } } };
ok('DCC short name blank → full DCC company name', _proposalFileBase(Object.assign({brand:'DCC'}, q)) === 'Davis Coastal Cabling LLC. Proposal-Q-2088-Test-Company');
DB = { settings:{ cabbr:'A/B: Co*' } };
ok('filename-illegal characters are stripped from the prefix', _proposalFileBase({num:'Q-1', cn:'X'}) === 'AB Co Proposal-Q-1-X');
// wiring: both the print title and the email attachment use the one helper
ok('Print/Save title uses _proposalFileBase', /var filename = _proposalFileBase\(q\);/.test(src));
ok('emailed attachment uses _proposalFileBase', /var pdfName = _proposalFileBase\(q\) \+ '\.pdf';/.test(src));
console.log((fail===0?'✅':'❌')+' proposal filename brand: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
