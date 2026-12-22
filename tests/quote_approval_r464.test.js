// r464 (Joe 12/12): internal quote approval — per-person rule, approver + backup, owners always, gate on every way out.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
console.log('── r464 quote approval ──');
const ERIC='e1', JORDAN='j1', JOE='o1', DAWN='d1';
global.DB={ settings:{ quoteApproval:{ enabled:true, backupMode:'out', people:{ [ERIC]:{ every:false, belowFloor:true, approver:JORDAN, backup:DAWN } } } },
            quotes:[ { id:'q1', num:'Q-1', salesRepId:ERIC, belowMarginFloor:true, total:1000, ia:{ state:'' } },
                     { id:'q2', num:'Q-2', salesRepId:ERIC, belowMarginFloor:false, total:500, ia:{ state:'' } },
                     { id:'q3', num:'Q-3', salesRepId:JOE, belowMarginFloor:true, total:900, ia:{ state:'' } } ] };
global._currentUser={ id:ERIC, role:'estimator' };
const qa=require(path.join(__dirname,'../js/quoteapproval.js'));
const q1=DB.quotes[0], q2=DB.quotes[1], q3=DB.quotes[2];
ok('below-floor rule: a below-floor quote needs approval', qa.qaRequired(q1) && qa.qaBlocks(q1));
ok('below-floor rule: a quote above the floor does not', !qa.qaRequired(q2));
// r637: below the floor needs approval unless the rep may go below it — here the owner checks their own quote
_currentUser={ id:JOE, role:'owner' }; ok('a person with no rule (owner\'s own quote) does not', !qa.qaRequired(q3)); _currentUser={ id:ERIC, role:'estimator' };
DB.settings.quoteApproval.people[ERIC].every=true;
ok('"Every quote" covers the above-floor quote too', qa.qaRequired(q2));
q1.ia={ state:'pending' }; ok('pending still blocks', qa.qaBlocks(q1));
q1.ia={ state:'returned', note:'fix' }; ok('sent back still blocks', qa.qaBlocks(q1));
q1.ia={ state:'approved', total:1000 }; ok('approved at this price → free to go', !qa.qaBlocks(q1));
ok('price changed on screen after approval → blocked again', qa.qaBlocks({ id:'q1', num:'Q-1', salesRepId:ERIC, belowMarginFloor:true, total:1100 }) && qa.qaPriceChanged({ id:'q1', total:1100 }));
DB.settings.quoteApproval.enabled=false; ok('company switch off → nothing needs approval', !qa.qaRequired(q2)); DB.settings.quoteApproval.enabled=true;
ok('the rep cannot decide his own quote', !qa.qaCanDecideLocal(q1));
_currentUser={ id:JORDAN, role:'manager' }; ok('his approver can', qa.qaCanDecideLocal(q1));
_currentUser={ id:DAWN, role:'back_office' }; ok('the backup cannot while the rule is "only when the approver is out" (the database decides "out")', !qa.qaCanDecideLocal(q1));
DB.settings.quoteApproval.backupMode='both'; ok('the backup can when the rule is "at the same time"', qa.qaCanDecideLocal(q1)); DB.settings.quoteApproval.backupMode='out';
_currentUser={ id:JOE, role:'owner' }; ok('an owner can always approve', qa.qaCanDecideLocal(q1));
// wiring
const Q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'), H=fs.readFileSync(__dirname+'/../index.html','utf8'), A=fs.readFileSync(__dirname+'/../js/auth.js','utf8'),
      R=fs.readFileSync(__dirname+'/../js/reports.js','utf8'), N=fs.readFileSync(__dirname+'/../js/notifrules.js','utf8'), W=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8'),
      S=fs.readFileSync(__dirname+'/../js/settingsave.js','utf8'), P=fs.readFileSync(__dirname+'/../portal.html','utf8'), QA=fs.readFileSync(__dirname+'/../js/quoteapproval.js','utf8');
ok('Print and Send both pass the approval gate first', /async function _quoteCheckBeforeOut\(q, action\)\{\n  if \(typeof qaGateOut === 'function' && !\(await qaGateOut\(q, action\)\)\) return false;/.test(Q) && (Q.match(/_quoteCheckBeforeOut\(q, '(print|send)'\)/g)||[]).length>=2);
ok('no approval link until approved', /copyPortalLink\(id\) \{[\s\S]{0,200}qaGateOut\(q, 'link'\)/.test(Q));
ok('hand-marking Sent / Won is blocked', /t\.id !== 'qq-status'/.test(QA) && /\['sent','followup','approved'\]/.test(QA));
ok('"DRAFT — NOT APPROVED" on preview / printed copies while blocked', /qaBlocks\(q\)\) bodyContent = '<div class="qa-wm"[^']*DRAFT — NOT APPROVED/.test(Q));
ok('approval state pulled from the cloud and always wins the merge', /ia: \(typeof qaFromRow === 'function'\) \? qaFromRow\(q\)/.test(A) && /lq\.ia = _iaById\[lq\.id\]/.test(A));
ok('an editor save keeps the approval state', /ia: \(existing && existing\.ia\) \|\| undefined/.test(R));
ok('state changes only through the database functions', /rpc\('quote_request_approval'/.test(QA) && /rpc\('quote_decide_approval'/.test(QA) && !/\.update\(\{[^}]*ia_state/.test(QA+Q+A));
ok('send back needs a note', /Add a note saying what to change/.test(QA));
ok('three default rules through the one engine, seeded once (v14)', /module:'qapproval', event:'status', status:'pending'/.test(N) && /status:'approved'/.test(N) && /module:'qapproval', event:'status', status:'returned'/.test(N) && /notifDefaultsSeededV\)>=(1[4-9]|[2-9]\d)\)/.test(N));
ok('bell / email link opens the quote with the bar (r473: lands on the Quotes list, editQuote opens the editor)', /qapproval: \{ page:'quotes',\s+opener:F\('qaOpenFromNotif'\) \}/.test(W));
ok('Settings card: company switch + backup rule, saved by the one Save Settings (r467: one row per company)', /<div id="qa-co-rows">/.test(H) && /id="s-qa-en-' \+ k/.test(QA) && /id="s-qa-mode-' \+ k/.test(QA) && /key:'qa',[^\n]*save:'saveQuoteApprovalSettings'/.test(S));
ok('⚙ Access: two toggles side by side + approver + backup', /id="qa-every"/.test(QA) && /id="qa-floor"/.test(QA) && /id="qa-approver"/.test(QA) && /id="qa-backup"/.test(QA) && /qa-access-slot/.test(Q) && /qaAccessSave\(uid\)/.test(Q));
ok('the old PIN "Manager Approval" module and card are gone', !/id="ma-card"/.test(H) && !/manager-approval/.test(H) && !/installGates/.test(H));
ok('customer approval page says "not ready yet" for a blocked quote', /if \(data\.blocked\)/.test(P));
ok('editor bar slot + script loaded', /<div id="qa-bar"/.test(H) && /js\/quoteapproval\.js\?v=r\d+/.test(H));
ok('no names or companies written in code', !/Jordan|Eric|TCSS|DCC/.test(QA.replace(/\/\/.*$/gm,'')));
const sqlp=__dirname+'/../migrations/r464-quote-internal-approval.sql';
if (fs.existsSync(sqlp)) { const sql=fs.readFileSync(sqlp,'utf8');
  ok('DB: guard keeps app writes to the approval columns', /create trigger trg_quote_ia_guard before insert or update on public\.quotes/.test(sql) && /if current_user <> 'authenticated' then return new; end if;/.test(sql));
  ok('DB: price change by a non-approver resets approval', /Price changed after approval/.test(sql));
  ok('DB: owner always, approver, backup per company rule', /role::text = 'owner'/.test(sql) && /v_mode = 'both' or v_appr is null or public\.app_person_out\(v_appr\)/.test(sql));
  ok('DB: customer page refuses a blocked quote', (sql.match(/app_qa_blocks\(q\.id\)/g)||[]).length>=3);
} else console.log('  (SQL file not in this copy — database checks skipped)');
console.log('\n'+pass+' passed, '+fail+' failed'); if(fail) process.exit(1);
