// r469 (2026-12-12): convert-to-job passes the approval gate · DB keeps a blocked quote out of Sent/Won ·
// approval page shows the quote's own letterhead company · "Waiting on me" dashboard card.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r469 ──');
const ME='m1', REP='r1', OTHER='o1';
global.coRegistry=()=>[{code:'CO_A'}]; global.coFromBrand=b=>b||'CO_A';
global.DB={ settings:{ quoteApproval:{ companies:{ CO_A:{enabled:true,backupMode:'out'} }, people:{ [REP]:{every:true, approver:ME} } } },
  quotes:[ {id:'a',num:'Q-1',ownerCo:'CO_A',salesRepId:REP,status:'draft',total:100,ia:{state:'pending',approver:ME,requestedName:'Rep'}},
           {id:'b',num:'Q-2',ownerCo:'CO_A',salesRepId:REP,status:'draft',total:100,ia:{state:'pending',approver:OTHER,backup:ME}},
           {id:'c',num:'Q-3',ownerCo:'CO_A',salesRepId:REP,status:'draft',total:100,ia:{state:'pending',approver:OTHER}},
           {id:'d',num:'Q-4',ownerCo:'CO_A',salesRepId:ME,status:'draft',total:100,ia:{state:'returned',decidedName:'Boss',note:'fix'}},
           {id:'e',num:'Q-5',ownerCo:'CO_A',salesRepId:ME,status:'draft',total:100,ia:{state:'approved',total:100}},
           {id:'f',num:'Q-6',ownerCo:'CO_A',salesRepId:ME,status:'sent',total:100,ia:{state:'approved',total:100}} ] };
DB.settings.quoteApproval.people[ME]={every:true, approver:OTHER};
global._currentUser={ id:ME, role:'manager' };
const qa=require(path.join(__dirname,'../js/quoteapproval.js'));
const w=qa.qaWaitingItems();
ok('waiting for my approval: mine as approver + as backup, not someone else\'s', w.approve.map(x=>x.q.num).join()==='Q-1,Q-2' && w.approve[1].backup===true);
ok('my quote sent back is listed', w.returned.map(x=>x.q.num).join()==='Q-4');
ok('my approved, not-yet-sent quote is listed; an already-sent one is not', w.ready.map(x=>x.q.num).join()==='Q-5');
const H=R('index.html'), RP=R('js/reports.js'), W=R('js/worktracking.js'), C=R('js/crm.js'), P=R('portal.html');
ok('card slot on the dashboard + rendered with the dashboard', /<div id="dash-waiting-on-me"/.test(H) && /qaRenderWaitingOnMe\(\)/.test(RP));
ok('▶ Job / Convert passes the approval gate (open + confirm)', /async function openConvertToJob\(qid\)[\s\S]{0,900}qaGateOut\(_cq, 'status'\)/.test(W) && /if \(typeof qaGateOut === 'function' && !\(await qaGateOut\(q, 'status'\)\)\) return;   \/\/ r469/.test(C));
ok('approval page uses the quote\'s own letterhead company', /if \(data\.brand_name\) brand = \{ company_name: data\.brand_name/.test(P));
const sqlp=path.join(__dirname,'../migrations/r469-quote-out-guard-portal-letterhead.sql');
if (fs.existsSync(sqlp)) { const sql=fs.readFileSync(sqlp,'utf8');
  ok('RUN ON header', /^-- RUN ON: /.test(sql));
  ok('DB keeps a blocked quote out of Sent / Approved / Won (app only) and logs it', /current_user <> 'authenticated' then return new/.test(sql) && /new\.status := old\.status/.test(sql) && /'perm_guard_kept', 'quote'/.test(sql));
  ok('letterhead from the companies registry, kept in the frozen revision copy', /'letterhead', nullif\(q\.quote_extras->>'brand',''\)/.test(sql) && /from public\.companies where code = v_lh/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');
ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H) && ['quoteapproval','reports','worktracking','crm'].every(f=>new RegExp('js/'+f+'\\.js\\?v=r[4-9][0-9][0-9]').test(H)));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
