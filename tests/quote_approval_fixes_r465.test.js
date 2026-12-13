// r465: fixes from the r464 live check — approver name for reps, reset reason shown, bell opens at the top.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
console.log('── r465 quote approval fixes ──');
const QA=fs.readFileSync(path.join(__dirname,'../js/quoteapproval.js'),'utf8');
global.DB={ settings:{ quoteApproval:{ enabled:true, people:{ e1:{ every:true, approver:'o1', approverName:'Test Owner', backup:'t1', backupName:'Test Tech' } } } }, quotes:[] };
global._currentUser={ id:'e1', role:'estimator' };
delete require.cache[require.resolve(path.join(__dirname,'../js/quoteapproval.js'))];
require(path.join(__dirname,'../js/quoteapproval.js'));
const grab=n=>{ const i=QA.indexOf('function '+n+'('); let d=0,j=QA.indexOf('{',i); for(let k=j;k<QA.length;k++){ if(QA[k]==='{')d++; else if(QA[k]==='}'){d--; if(!d) return QA.slice(i,k+1);} } };
const pn=new Function('qaCfg','coPersonName', grab('_pname')+'; return _pname;')(()=>DB.settings.quoteApproval, ()=> '');
ok('a rep with no people lookup still sees the approver\'s name', pn('o1')==='Test Owner' && pn('t1')==='Test Tech');
ok('names are stored with the rule when the owner saves', /approverName: appr \? _sel\('qa-approver'\) : ''/.test(QA) && /backupName: bk \? _sel\('qa-backup'\) : ''/.test(QA));
ok('an older rule without names gets them on the next save', /\(!appr \|\| cur\.approverName\) && \(!bk \|\| cur\.backupName\)/.test(QA));
ok('the reason (e.g. price changed after approval) shows on the bar', /\(ia\.note \? '<div style="margin-top:4px;color:#5d4037">' \+ _esc\(ia\.note\)/.test(QA));
ok('bell opens the quote at the top, no late scroll', /function qaOpenFromNotif[\s\S]{0,1400}window\.scrollTo\(0, 0\)/.test(QA) && !/setTimeout\(function\(\)\{ qaRenderBar\(\); var b = document\.getElementById\('qa-bar'\)/.test(QA));
console.log('\n'+pass+' passed, '+fail+' failed'); if(fail) process.exit(1);
