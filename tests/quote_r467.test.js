// r467 (Joe 12/12): approval per company · revisions carry the approval + the customer's signature · mark Sent freezes ·
// work order linked to the revision · one Duplicate for every path.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r467 approval per company ──');
const REP='r1', APPR='a1', BK='b1';
global.coRegistry=()=>[{code:'CO_A',short_name:'Alpha'},{code:'CO_B',short_name:'Beta'}];
global.coShortName=c=>({CO_A:'Alpha',CO_B:'Beta'})[c]||c;
global.coFromBrand=b=>b||'CO_A';
global.DB={ settings:{ quoteApproval:{ companies:{ CO_A:{enabled:true,backupMode:'out'}, CO_B:{enabled:false,backupMode:'both'} },
                                     people:{ [REP]:{ every:true, approver:APPR, backup:BK } } } },
            quotes:[ { id:'qa', num:'Q-A', ownerCo:'CO_A', salesRepId:REP, total:100, ia:{state:''} },
                     { id:'qb', num:'Q-B', ownerCo:'CO_B', salesRepId:REP, total:100, ia:{state:''} } ] };
global._currentUser={ id:REP, role:'estimator' };
const qa=require(path.join(__dirname,'../js/quoteapproval.js'));
const qA=DB.quotes[0], qB=DB.quotes[1];
ok('company A on → its quote needs approval', qa.qaRequired(qA) && qa.qaBlocks(qA));
ok('company B off → the same person\'s B quote does not', !qa.qaRequired(qB));
DB.settings.quoteApproval.companies.CO_B.enabled=true; DB.settings.quoteApproval.companies.CO_A.enabled=false;
ok('flip: A off, B on — each company independent', !qa.qaRequired(qA) && qa.qaRequired(qB));
_currentUser={ id:BK, role:'back_office' };
ok('backup timing per company: B "at the same time" → backup can decide B', qa.qaCanDecideLocal(qB));
ok('backup timing per company: A "only when out" → backup cannot (the database decides out)', !qa.qaCanDecideLocal(qA));
ok('a company not in the list → not required', !qa.qaRequired({ id:'x', ownerCo:'CO_Z', salesRepId:REP, total:1 }));
ok('an unsaved quote follows its letterhead company', qa.qaCo({ brand:'CO_B' })==='CO_B');
DB.settings.quoteApproval={ enabled:true, backupMode:'out', people:{ [REP]:{ every:true, approver:APPR } } };
ok('old one-switch settings still read (until saved once)', qa.qaRequired(qA) && qa.qaRequired(qB));
const QA=R('js/quoteapproval.js'), H=R('index.html');
ok('Settings card lists every registered company (no names in code)', /<div id="qa-co-rows">/.test(H) && /qaCoList\(\)\.forEach/.test(QA) && !/TCSS|DCC/.test(QA.replace(/\/\/.*$/gm,'')));
ok('save writes companies and drops the old top-level switch', /var next = \{ companies: companies, people: prev\.people \|\| \{\} \};/.test(QA));
ok('⚙ Access says which companies it is on for', /Approval is on for: /.test(QA));

console.log('── r467 mark Sent / gate / revision ──');
const Q=R('js/quotes.js'), RP=R('js/reports.js'), QR=R('js/quoterevisions.js');
ok('saveQQ: moving into Sent / Follow-Up / Won by hand passes the approval gate', /_marking && typeof qaGateOut === 'function' && !\(await qaGateOut\(q, 'status'\)\)/.test(Q));
ok('…and freezes a revision ("marked") after the save lands', /await _qPushP; \} catch\(_\)\{\} qrFreeze\(q, 'marked', ''\)/.test(Q));
ok('Send Quote button saves (was: only flipped the dropdown, skipping the gate)', /statusEl\.value = 'sent';[\s\S]{0,200}saveQQ\(\)\.then/.test(RP));
ok('revision list: Marked Sent, approval and customer signature shown', /'Marked Sent'/.test(QR) && /Approved by ' \+ _esc\(r\.approved_name\)/.test(QR) && /Customer signed/.test(QR));
ok('chip shows signed / changed after signing', /· signed '/.test(QR) && /customer signed Rev /.test(QR));
ok('freeze waits for the quote\'s cloud save first', /await _pushQuoteToCloud\(_sv\)/.test(QR));

console.log('── r467 signature ↔ revision · work order ↔ revision ──');
const P=R('portal.html'), A=R('js/auth.js'), WO=R('js/workorders.js');
ok('approval page sends the revision it shows', /p_rev_id: \(_quoteData && _quoteData\.rev_id\) \|\| null/.test(P));
ok('approval page shows "· Rev N" and the receipt names the revision', /' · Rev ' \+ data\.rev/.test(P) && /' — Revision ' \+ _quoteData\.rev/.test(P));
ok('stale revision → told to reload', /updated after you opened it/.test(P));
ok('work order pulls its quote revision (database-owned)', /quoteRev:\(w\.quote_rev!=null\?w\.quote_rev:null\), quoteRevId:w\.quote_rev_id\|\|null/.test(A));
ok('work order shows "From quote … · Rev N" with Open', /function woRenderQuoteLink\(wo\)/.test(WO) && /data-action="qrOpenRev"/.test(WO) && /<div id="wo-quote-link"/.test(H));
ok('the push never sends the revision columns (the database sets them)', !/quote_rev/.test(WO.slice(WO.indexOf('async function _pushWOToCloud'), WO.indexOf('async function _pushWOToCloud')+4000)));

console.log('── r467 one Duplicate ──');
const m=Q.match(/function dupQuoteClone\(q, newId, newNum, today, meId\)\{[\s\S]*?\n\}/);
ok('clone function present', !!m);
global.nextLiId=(()=>{let n=0;return()=>'li'+(++n);})(); global._generateToken=()=>'tok-new';
eval(m[0].replace('function dupQuoteClone','global.dupQuoteClone=function'));
const orig={ id:'o1', num:'Q-9', status:'approved', ownerCo:'CO_B', salesRepId:REP, createdBy:'someone', leadId:'L1', dt:'2026-11-01', vu:'2026-12-01',
  sentDate:'2026-11-02', wonDate:'2026-11-05', followupDate:'2026-11-09', ia:{state:'approved',total:5}, approval:{status:'approved'}, approvalToken:'tok-old',
  marginBypass:{enabled:true,by:'x',at:'y'}, emailedTo:'c@x.com', emailedAt:'t', portalView:{total:5}, _synced:true, _sh:'h', _coExisting:true,
  sectionCollapse:{a:1}, items:[{_id:'li-old',desc:'Cable',qty:2}] };
const c=dupQuoteClone(orig,'n1','Q-10','2026-12-12','me');
ok('new id + new number + draft', c.id==='n1' && c.num==='Q-10' && c.status==='draft');
ok('no internal approval, no customer approval, its own link', c.ia===undefined && c.approval===null && c.approvalToken==='tok-new');
ok('no send / won dates, no email marks, no lead link', !c.sentDate && !c.wonDate && !c.followupDate && !c.emailedTo && !c.emailedAt && c.leadId==='' && !c.portalView);
ok('no sync marks carried (it is pushed as a new quote)', !Object.keys(c).some(k=>k.charAt(0)==='_'));
ok('dates from today, validity window kept (30 days)', c.dt==='2026-12-12' && c.vu==='2027-01-11');
ok('same company and rep; creator = the person copying', c.ownerCo==='CO_B' && c.salesRepId===REP && c.createdBy==='me');
ok('fresh line ids, below-floor bypass cleared, opens expanded', c.items[0]._id!=='li-old' && c.items[0].desc==='Cable' && c.marginBypass.enabled===false && Object.keys(c.sectionCollapse).length===0);
ok('original untouched', orig.id==='o1' && orig.ia.state==='approved' && orig._synced===true);
const W=R('js/worktracking.js');
ok('every path uses the one dupQuote: list Copy, preview Duplicate, editor Duplicate', /case 'dupQuote': dupQuote\(id\)/.test(W) && /dupFromView'[^\n]*dupQuote\(_viewingQuoteId\)/.test(W) && /case 'qqDuplicate': if\(typeof qqDuplicate==='function'\) qqDuplicate\(\)/.test(W) && /data-action="qqDuplicate"/.test(H));
ok('confirm first, then save unsaved changes, then copy + open', /showConfirm\('Make a copy of '/.test(Q) && /_qqDirty && typeof saveQQ === 'function'\) \{\n    await saveQQ\(\);/.test(Q) && /editQuote\(nq\.id\);/.test(Q) && /await _pushQuoteToCloud\(nq\)/.test(Q));

console.log('── r467 database file ──');
const sqlp=path.join(__dirname,'../migrations/r467-approval-per-company-revisions-signed.sql');
if (fs.existsSync(sqlp)) { const sql=fs.readFileSync(sqlp,'utf8');
  ok('RUN ON header', /^-- RUN ON: /.test(sql));
  ok('approval reads the quote\'s company', /create or replace function public\.app_qa_co\(p_co text\)/.test(sql) && (sql.match(/public\.app_qa_co\(q\.owner_co\)/g)||[]).length>=3);
  ok('freeze accepts "marked" and stamps the approval on the revision', /p_how not in \('email','print','link','marked'\)/.test(sql) && /case when q\.ia_state = 'approved' then q\.ia_decided_name end/.test(sql));
  ok('approval page shows the latest revision; signing an older one is refused', /r\.snapshot->'portal' else v_live end/.test(sql) && /p_rev_id <> r\.id then\s+raise exception 'This proposal was updated/.test(sql));
  ok('signature stored on the revision and the signature record', /update public\.quote_revisions set signed_at = v_now, signed_name = trim\(p_name\) where id = v_rid/.test(sql) && /total_at_time, revision_id, rev\)/.test(sql));
  ok('one portal_approve (old 6-argument one dropped — no ambiguous call)', /drop function if exists public\.portal_approve\(text, text, text, text, text, text\);/.test(sql));
  ok('work order revision set only by the database (signed first, else latest)', /order by \(signed_at is not null\) desc, rev desc limit 1/.test(sql) && /NEW\.quote_rev_id := OLD\.quote_rev_id/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');
ok('versions bumped (sw + build + edited scripts)', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H) && ['quoteapproval','quoterevisions','quotes','reports','auth','workorders','worktracking'].every(f=>new RegExp('js/'+f+'\\.js\\?v=r[4-9][0-9][0-9]').test(H)));
// r468 (found in the r467 live check): "Approve now" during a save — the save kept the form's older approval state and
// put a stale "Needs approval" bar back on screen (the database was right)
ok('r468: a save takes the stored (database-owned) approval state, never the form\'s older copy', /if \(idx >= 0 && DB\.quotes\[idx\] && DB\.quotes\[idx\]\.ia\) q\.ia = DB\.quotes\[idx\]\.ia;/.test(Q));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
