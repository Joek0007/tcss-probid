// r637 — job type sets the starting margin + floor; environment no longer touches the margin; below the floor needs
// approval without quote.bypass (client + server); the email server refuses an unapproved quote; No Margin untick → floor.
const fs=require('fs'), vm=require('vm'); const R=p=>fs.readFileSync(p,'utf8'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const W=R('js/worktracking.js'), RP=R('js/reports.js'), C=R('js/core.js'), QA=R('js/quoteapproval.js'), Q=R('js/quotes.js'), SM=R('supabase/functions/send-mail/index.ts');
const envFn = W.slice(W.indexOf('function onEnvChange()'), W.indexOf('function qqFloorPct'));
ok('environment no longer writes the margin box', !/mkEl\.value\s*=/.test(envFn) && !/preset\.margin/.test(envFn));
ok('job type change goes through qqOnJobTypeChange', /if \(e\.target\.id === 'qq-jt'\) \{ (window\._qqJtChecked = true; )?qqOnJobTypeChange\(\);/.test(W));
ok('new quote starts at the job type start margin', /mk\.value = \(typeof qqStartMargin==='function'\) \? qqStartMargin\(\)/.test(RP) && /window\._qqMkTyped = false;/.test(RP));
ok('a loaded quote counts as typed', /window\._qqMkTyped = true;   \/\/ r637: a saved quote/.test(RP));
ok('at cost counts as below the floor; $0 never', /belowMarginFloor: \(parseFloat\(totals\.totalSell\)\|\|0\) > 0 && /.test(RP) && /totals\.achievedMarginPct < (getMarginFloor|_flr - 0\.005)/.test(RP));
ok('No Margin untick: 0/blank → job type start', /if \(!isNoMarginOn\(\)\) \{[\s\S]{0,200}qqStartMargin\(\)/.test(C));
ok('approval: floor rule before the company switch', /if \(qaFloorRequired\(q\)\) return true;[\s\S]{0,80}var c = qaCoCfg/.test(QA));
ok('email passes the quote id', /mgSend\(fd, 'quote', _canonId\)/.test(Q) && /'&quote=' \+ encodeURIComponent\(quoteId\)/.test(C));
ok('email server refuses while app_qa_blocks', /purpose === "quote"/.test(SM) && /rpc\("app_qa_blocks"/.test(SM) && /blocks === true\) return out\(403/.test(SM));

// behaviour in a sandbox: job type change / typed margin / floor message
const src = W.slice(W.indexOf('function qqFloorPct'), W.indexOf('// ---- UPDATE LINE ITEM ----'));
function make(opts){
  const els={}; function el(id,v){ return els[id]||(els[id]={id,value:v||'',style:{},innerHTML:'',parentNode:{insertBefore:function(n){ els[n.id]=n; }}}); }
  el('qq-mk', opts.mk); el('qq-jt', opts.jt); el('qq-nomargin-row');
  const ctx={ window:{_qqMkTyped:!!opts.typed}, document:{ getElementById:id=>els[id]||null, createElement:()=>({style:{},innerHTML:''}) },
    getMarginFloor:jt=>({Remodel:30,'Service Call':50})[jt]||35, currentPricingMode:()=>opts.mode||'margin', isNoMarginOn:()=>false,
    hasPermission:()=>!!opts.bypass, DB:{settings:{targetMargin:30}}, calcTotals(){}, renderLI(){}, setQQDirty(){} };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return {ctx, els};
}
let t=make({mk:'30', jt:'Service Call', typed:false}); t.ctx.qqOnJobTypeChange();
ok('untyped: job type change moves the margin to the new floor (50)', t.els['qq-mk'].value===50);
// r644 (Joe 12/22): without Bypass Margin Floor the margin can't sit under the floor — a job type change raises it
t=make({mk:'40', jt:'Service Call', typed:true}); t.ctx.qqOnJobTypeChange();
ok('no bypass, typed 40, new floor 50: raised to 50 (r644)', t.els['qq-mk'].value===50);
t=make({mk:'40', jt:'Service Call', typed:true, bypass:true}); t.ctx.qqOnJobTypeChange();
ok('bypass holder, typed 40, new floor 50: margin kept', t.els['qq-mk'].value==='40');
const msg=t.els['qq-floor-msg'];
ok('… and the message names the floor with a Raise button', msg && msg.style.display==='block' && /has a 50% floor/.test(msg.innerHTML) && /Raise to 50%/.test(msg.innerHTML) && /You can go below it/.test(msg.innerHTML));
t.ctx.qqRaiseToFloor(); ok('Raise button sets the floor', t.els['qq-mk'].value===50);
t=make({mk:'60', jt:'Remodel', typed:true}); t.ctx.qqOnJobTypeChange();
ok('typed above the floor: kept, no message', t.els['qq-mk'].value==='60' && (!t.els['qq-floor-msg'] || t.els['qq-floor-msg'].style.display==='none'));
t=make({mk:'', jt:'Remodel', mode:'markup'});
ok('markup mode: floor 30% margin = 42.9% markup', t.ctx.qqStartMargin()===42.9);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
