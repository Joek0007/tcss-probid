// r498: internal approval applies only to what has not gone out yet.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r498 approval only before it goes out ──');
global.window = { }; global.DB = { quotes: [], settings: { quoteApproval: { companies: { DCC: { enabled:true } }, people: { rep1: { every:true, approver:'boss' } } } } };
global._currentUser = { id:'rep1', role:'estimator' };
let revState = null, rpcCalls = 0, rpcAnswer = true;
global.qrLoad = async () => [];
global.qrCurrent = () => revState;
global._sb = { rpc: async (n) => { rpcCalls++; return { data: rpcAnswer }; } };
const api = require(path.join(__dirname,'..','js','quoteapproval.js'));
const base = { id:'q1', num:'Q-1', ownerCo:'DCC', brand:'DCC', salesRepId:'rep1', createdBy:'rep1', total:331.70, ia:{ state:'' } };
DB.quotes = [ Object.assign({}, base) ];
(async()=>{
  revState = { rev:1, frozen:false, last:null };   // never went out
  ok('never went out, not approved → blocked', api.qaRequired(base) && api.qaBlocks(base) === true);
  revState = { rev:1, at:'2026-12-12T20:00:00Z', frozen:true, last:{ rev:1 } };
  ok('same proposal as the last revision → not blocked', api.qaBlocks(base) === false && api.qaWentOutUnchanged(base).kind === 'rev');
  revState = { rev:2, frozen:false, last:{ rev:1 } };
  ok('changed since it went out → blocked again', api.qaBlocks(base) === true);
  // signed online before revisions existed
  revState = { rev:1, frozen:false, last:null };
  DB.quotes = [ Object.assign({}, base, { approval:{ status:'approved' } }) ];
  ok('signed, not checked yet → still blocked (safe)', api.qaBlocks(base) === true);
  await api.qaPrepare(base);
  ok('signed + price unchanged (database says so) → not blocked', rpcCalls === 1 && api.qaBlocks(base) === false && api.qaWentOutUnchanged(base).kind === 'signed');
  const edited = Object.assign({}, base, { total: 400 });
  ok('signed but a new price on screen → blocked', api.qaBlocks(edited) === true);
  rpcAnswer = false; DB.quotes = [ Object.assign({}, base, { id:'q2', approval:{ status:'approved' } }) ];
  const q2 = Object.assign({}, base, { id:'q2' });
  await api.qaPrepare(q2);
  ok('signed but price changed since signing (database says no) → blocked', api.qaBlocks(q2) === true);
  const QA = fs.readFileSync(path.join(__dirname,'..','js','quoteapproval.js'),'utf8');
  ok('the gate learns what went out before deciding', /async function qaGateOut[\s\S]{0,120}await qaPrepare\(q\)/.test(QA));
  ok('the status dropdown is undone at once, then put back if the gate allows', /t\.value = \(\['sent','followup','approved'\][\s\S]*?if \(await qaGateOut\(q, 'status'\)/.test(QA));
  const sp = path.join(__dirname,'..','migrations','r498-approval-only-before-it-goes-out.sql');
  if (!fs.existsSync(sp)) console.log('  · SQL file not shipped in the build (checked before delivery)'); else { const S = fs.readFileSync(sp,'utf8');
    ok('SQL: freeze allows the same fingerprint, portal follows what went out', /not \(found and last\.content_hash = p_hash\)/.test(S) && /and not public\.app_qa_went_out\(p_quote\)/.test(S)); }
  console.log((fail?'❌':'✅')+' approval only before out: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
})();
