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
var a = slice('_brandFor'), b = slice('_proposalFileBase'), c = slice('proposalFileNameTpl');
var PROPOSAL_FILENAME_DEFAULT = (src.match(/var PROPOSAL_FILENAME_DEFAULT = '([^']+)'/)||[])[1];
ok('_brandFor and _proposalFileBase exist in quotes.js', !!a && !!b);
var window = {}; var DB;
eval(a + ';' + b + ';' + c);
var qrFileParts = function(q){ return q && q._parts || null; };
var TODAY = (function(){ var d=new Date(),m=d.getMonth()+1,dd=d.getDate(); return d.getFullYear()+'.'+(m<10?'0':'')+m+'.'+(dd<10?'0':'')+dd; })();
var T = { cname:'Total Communications Systems & Solutions, Inc.', cabbr:'TCSS', dccBrand:{ cname:'Davis Coastal Cabling LLC.', cabbr:'DCC' } };
var q = { num:'Q-2088', cn:'Test Company', jn:'Lobby Cameras' };
DB = { settings:T };
// r479: "<company> Proposal <quote>   [R<rev>-<YYYY.MM.DD> -- <customer>]" (Joe 12/13)
var R1 = { _parts:{ rev:1, date:'2026.12.13' } };
ok('Joe\'s example (r482 job name): DCC Proposal Q-2096   [R1-2026.12.13 -- TEST Eric lead — A warehouse cameras]', _proposalFileBase(Object.assign({brand:'DCC', num:'Q-2096', cn:'TEST Eric Customer A', jn:'TEST Eric lead — A warehouse cameras'}, R1)) === 'DCC Proposal Q-2096   [R1-2026.12.13 -- TEST Eric lead — A warehouse cameras]');
ok('TCSS quote uses TCSS', _proposalFileBase(Object.assign({brand:'TCSS'}, q, R1)) === 'TCSS Proposal Q-2088   [R1-2026.12.13 -- Lobby Cameras]');
ok('legacy quote (no brand) → TCSS prefix', _proposalFileBase(Object.assign({}, q, R1)) === 'TCSS Proposal Q-2088   [R1-2026.12.13 -- Lobby Cameras]');
ok('revision not known yet → today\'s date only', _proposalFileBase(Object.assign({brand:'DCC'}, q)) === 'DCC Proposal Q-2088   [' + TODAY + ' -- Lobby Cameras]');
ok('Rev 2 on its own date', _proposalFileBase(Object.assign({brand:'DCC'}, q, { _parts:{ rev:2, date:'2026.12.20' } })) === 'DCC Proposal Q-2088   [R2-2026.12.20 -- Lobby Cameras]');
DB = { settings:{ cname:T.cname, cabbr:'TCSS', dccBrand:{ cname:'Davis Coastal Cabling LLC.' } } };
ok('DCC short name blank → full DCC company name', _proposalFileBase(Object.assign({brand:'DCC'}, q, R1)) === 'Davis Coastal Cabling LLC. Proposal Q-2088   [R1-2026.12.13 -- Lobby Cameras]');
DB = { settings:{ cabbr:'A/B: Co*' } };
ok('characters a file name can\'t hold are dropped', _proposalFileBase(Object.assign({num:'Q-1', cn:'X', jn:'X/Y: Z?'}, R1)) === 'A B Co Proposal Q-1   [R1-2026.12.13 -- X Y Z]');
DB = { settings:{ cabbr:'TCSS', proposalFileName:'{quote} Rev {rev} - {customer} - {job}' } };
ok('a company can set its own pattern', _proposalFileBase(Object.assign({num:'Q-5', cn:'Acme', jn:'Lobby cameras'}, { _parts:{ rev:3, date:'2026.12.13' } })) === 'Q-5 Rev 3 - Acme - Lobby cameras');
DB = { settings:T };
ok('{company_name} = the full letterhead name', (function(){ DB.settings = Object.assign({}, T, { proposalFileName:'{company_name} Proposal {quote}' }); var r=_proposalFileBase(Object.assign({brand:'DCC', num:'Q-9'}, R1)); return r === 'Davis Coastal Cabling LLC. Proposal Q-9'; })());
DB = { settings:{ cabbr:'TCSS' } };
ok('no job name → no empty "-- ]"', _proposalFileBase(Object.assign({num:'Q-7', cn:'Acme'}, R1)) === 'TCSS Proposal Q-7   [R1-2026.12.13]');
// wiring: both the print title and the email attachment use the one helper
ok('Print/Save title uses _proposalFileBase', /var filename = _proposalFileBase\(q\);/.test(src));
ok('emailed attachment uses _proposalFileBase', /var pdfName = _proposalFileBase\(q\) \+ '\.pdf';/.test(src));
console.log((fail===0?'✅':'❌')+' proposal filename brand: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
