// r479 (Joe 12/13): proposal PDF name "DCC Proposal Q-2096   [R1.2026.12.13 -- TEST Eric Customer A]" — revision parts,
// the Settings pattern box, both print and email use it.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
console.log('── r479 ──');
global.DB={ quotes:[{ id:'q9', num:'Q-9' }] };
global.buildPrintHTML=function(q){ return '<html>'+(q.scope||'A')+'</html>'; };
const R=require(path.join(__dirname,'../js/quoterevisions.js'));
const q={ id:'q9', num:'Q-9', cn:'Acme', scope:'A' };
ok('no parts until the revisions are known', R.qrFileParts(q)===null);
R._qrTest.loaded.q9=true; R._qrTest.cache.q9=[];
let p=R.qrFileParts(q); ok('first send → Rev 1 with today as YYYY.MM.DD', p && p.rev===1 && /^\d{4}\.\d{2}\.\d{2}$/.test(p.date));
R._qrTest.cache.q9=[{ rev:1, created_at:'2026-12-10T15:00:00Z', content_hash:R.qrHash(q) }];
p=R.qrFileParts(q); ok('an unchanged proposal keeps Rev 1 and the date it went out', p.rev===1 && p.date==='2026.12.10');
q.scope='B'; p=R.qrFileParts(q); ok('a changed proposal is Rev 2 (dated today)', p.rev===2 && p.date!=='2026.12.10');
const H=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'), W=fs.readFileSync(path.join(__dirname,'../js/worktracking.js'),'utf8'), Q=fs.readFileSync(path.join(__dirname,'../js/quotes.js'),'utf8');
ok('default pattern = Joe\'s format (r482: job name)', /var PROPOSAL_FILENAME_DEFAULT = '\{company\} Proposal \{quote\}   \[\{revdate\} -- \{job\}\]';/.test(Q));
ok('Settings box present, loaded and saved', /id="s-pfname"/.test(H) && /sv\('s-pfname'/.test(W) && /DB\.settings\.proposalFileName = gv\('s-pfname'\)/.test(W));
ok('r483: the box is in the Email templates save group (Save Settings saves it) and shows the saved pattern', /'s-po-replyto','s-pfname'\]/.test(fs.readFileSync(path.join(__dirname,'../js/settingsave.js'),'utf8')) && /sv\('s-pfname', s\.proposalFileName \|\| ''\)/.test(W));
ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8')) && /js\/quotes\.js\?v=r[4-9][0-9][0-9]/.test(H) && /js\/quoterevisions\.js\?v=r[4-9][0-9][0-9]/.test(H) && /js\/worktracking\.js\?v=r[4-9][0-9][0-9]/.test(H));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
