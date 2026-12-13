// r473 (2026-12-12): a bell / email link to a quote this device hasn't downloaded yet waits for one sync and opens
// THAT quote (live: Joe's phone opened Q-2093 for the Q-2095 approval email) · the stage bar redraws after an email send.
const fs=require('fs'), path=require('path'), vm=require('vm');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r473 ──');
const QA=R('js/quoteapproval.js'), W=R('js/worktracking.js'), Q=R('js/quotes.js'), H=R('index.html');
function grab(src, head){ const i=src.indexOf(head); if(i<0) return ''; let d=0,j=src.indexOf('{',i); for(let k=j;k<src.length;k++){ if(src[k]==='{')d++; else if(src[k]==='}'){ d--; if(!d) return src.slice(i,k+1);} } return ''; }
const fEnsure=grab(QA,'async function qaEnsureQuote('), fOpen=grab(QA,'async function qaOpenFromNotif('), fTarget=grab(W,'function _openQuoteTarget(');
ok('functions present', fEnsure && fOpen && fTarget);
function sandbox(local, cloud){
  const log={edited:[], viewed:[], toasts:[], syncs:0};
  const ctx={ DB:{quotes:local.slice()}, _sb:{}, window:{}, document:{getElementById:()=>null},
    syncAllFromCloud: async ()=>{ log.syncs++; ctx.DB.quotes = ctx.DB.quotes.concat(cloud); },
    editQuote: id=>log.edited.push(id), viewQuote: id=>log.viewed.push(id), qaRenderBar: ()=>{},
    showToast: (m,t)=>log.toasts.push(t+':'+m), scrollTo: ()=>{} };
  ctx.window.scrollTo=()=>{}; vm.createContext(ctx);
  vm.runInContext(fEnsure+'\n'+fOpen+'\n'+fTarget, ctx); return {ctx,log};
}
(async()=>{
  // quote already on the device → opens at once, no sync
  let s=sandbox([{id:'A',num:'Q-2093'},{id:'B',num:'Q-2095'}],[]);
  await s.ctx.qaOpenFromNotif('B'); ok('local quote opens directly, no sync', s.log.edited.join()==='B' && s.log.syncs===0);
  // brand-new quote not on the device → one sync, then THAT quote (never the other one)
  s=sandbox([{id:'A',num:'Q-2093'}],[{id:'B',num:'Q-2095'}]);
  await s.ctx.qaOpenFromNotif('B'); ok('missing quote: syncs once, opens Q-2095 (not Q-2093)', s.log.syncs===1 && s.log.edited.join()==='B');
  // still missing after the sync → says so, opens nothing
  s=sandbox([{id:'A',num:'Q-2093'}],[]);
  await s.ctx.qaOpenFromNotif('Z'); ok('not found after sync: message, nothing opened', s.log.edited.length===0 && s.log.toasts.some(t=>/^error:.*isn't available/.test(t)));
  // plain quote alerts use the same wait
  s=sandbox([],[{id:'C',num:'Q-2096'}]);
  await s.ctx._openQuoteTarget('C'); ok('quote alert waits for sync then views it', s.log.syncs===1 && s.log.viewed.join()==='C');
  s=sandbox([],[]); await s.ctx._openQuoteTarget('X'); ok('quote alert not found: message, nothing viewed', s.log.viewed.length===0 && s.log.toasts.length===1);
  ok('approval links land on the Quotes list (not the editor showing the last quote)', /qapproval: \{ page:'quotes',\s+opener:F\('qaOpenFromNotif'\)/.test(W));
  ok('quote alerts use the waiting opener', /quote:\s+\{ page:'quotes',\s+opener:_openQuoteTarget \}/.test(W));
  ok('email send redraws the stage bar + badge', /stEl\.value='sent';\s*\n\s*\/\/ r473[^\n]*\n\s*try \{ if \(typeof updateQQStage3UI==='function'\) updateQQStage3UI\(\); if \(typeof qqStage4Init==='function'\) qqStage4Init\(\);/.test(Q));
  ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H) && /js\/quotes\.js\?v=r[4-9][0-9][0-9]/.test(H) && /js\/quoteapproval\.js\?v=r[4-9][0-9][0-9]/.test(H) && /js\/worktracking\.js\?v=r[4-9][0-9][0-9]/.test(H));
  console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
})();
