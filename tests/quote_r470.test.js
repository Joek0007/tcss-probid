// r470 (2026-12-12, found in the Eric/Owner live run): the approval gate acts on the quote it was opened for (not the
// editor's quote) · the Waiting-on-me card follows each download · a signed-online quote with no work order can be converted.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r470 ──');
const QA=R('js/quoteapproval.js'), A=R('js/auth.js'), RP=R('js/reports.js'), H=R('index.html');
ok('gate passes ITS quote id to Approve now / Request approval', /var _gid = \(qaSaved\(q\) \|\| \{\}\)\.id \|\| q\.id \|\| null;/.test(QA) && /qaDecide\('approved', _gid\)/.test(QA) && /await qaRequest\(_gid\)/.test(QA));
ok('request for a quote not open in the editor never saves the editor', /var _useEd = !qidArg \|\| qidArg === _ed;/.test(QA) && /if \(_useEd && typeof saveQQ === 'function'\)/.test(QA));
ok('decide uses the caller\'s quote first', /async function qaDecide\(decision, qidArg\)\{\n    var id = qidArg \|\|/.test(QA));
ok('Waiting-on-me card re-drawn after each download of approval states', /if \(typeof qaRenderWaitingOnMe === 'function'\) qaRenderWaitingOnMe\(\); \} catch\(_\)\{\}   \/\/ r470/.test(A));
ok('signed-online Won quote with no work order keeps ▶ Job', /var canConvert = q\.status!=='declined' && \(q\.status!=='approved' \|\| \(q\.approval && q\.approval\.status==='approved' && !_woExistsForQuote\(q\.id, q\.num, DB\.workOrders\)\)\);/.test(RP));
ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H) && ['quoteapproval','auth','reports'].every(f=>new RegExp('js/'+f+'\\.js\\?v=r[4-9][0-9][0-9]').test(H)));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
