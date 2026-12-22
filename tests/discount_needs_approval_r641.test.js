// r641 — per-company switch "Any discount needs approval"; the database reads the discount from quotes.discount.
const fs=require('fs'), path=require('path'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const ERIC='e1', JOE='o1';
global.DB={ settings:{ quoteApproval:{ companies:{ TCSS:{ enabled:false, backupMode:'out', discount:true }, DCC:{ enabled:false, backupMode:'out', discount:false } }, people:{} } }, quotes:[] };
global._currentUser={ id:ERIC, role:'estimator' };
global.hasPermission=function(k){ return _currentUser.role==='owner'; };
const qa=require(path.join(__dirname,'../js/quoteapproval.js'));
const Q=(o)=>Object.assign({ id:'q1', num:'Q-1', salesRepId:ERIC, ownerCo:'TCSS', belowMarginFloor:false, total:1000, discount:0, ia:{state:''} }, o);
ok('switch on, no discount → no approval', !qa.qaRequired(Q({})));
ok('switch on, $20 discount, estimator → approval', qa.qaRequired(Q({discount:20})) && qa.qaBlocks(Q({discount:20})));
ok('switch off (DCC), $20 discount → no approval', !qa.qaRequired(Q({discount:20, ownerCo:'DCC'})));
_currentUser={ id:JOE, role:'owner' };
ok('owner (Bypass Margin Floor) with a discount → no approval', !qa.qaRequired(Q({discount:20, salesRepId:JOE})));
_currentUser={ id:ERIC, role:'estimator' };
ok('the rule is exported for the editor note', typeof qa.qaDiscountRuleOn==='function' && qa.qaDiscountRuleOn('TCSS') && !qa.qaDiscountRuleOn('DCC'));
const QAsrc=fs.readFileSync('js/quoteapproval.js','utf8'), W=fs.readFileSync('js/worktracking.js','utf8');
ok('Settings row has the switch and save keeps it', /id="s-qa-disc-'/.test(QAsrc) && /discount: !!\(dc && dc\.checked\)/.test(QAsrc));
ok('editor says a discount needs approval', /Any discount needs approval before the quote can be sent/.test(W));
const sqlP='migrations/r641-discount-needs-approval.sql';
if (fs.existsSync(sqlP)) { const S=fs.readFileSync(sqlP,'utf8');   // rule 106: CI has no .sql files
  ok('database: reads quotes.discount first', /coalesce\(nullif\(discount,0\), discount_amount, 0\) as disc/.test(S) && !/coalesce\(q\.discount_amount,0\)/.test(S));
  ok('database: the switch + bypass in app_qa_required', /app_qa_co\(q\.owner_co\)->>'discount'/.test(S) && /not v_bypass then return true/.test(S)); }
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
