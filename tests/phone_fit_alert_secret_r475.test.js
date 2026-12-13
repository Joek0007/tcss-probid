// r475 (2026-12-12): phone fit — only what sticks out changes (tables → labelled cards, grid rows → 2 per line, flex rows
// wrap), never on wide screens / calendar / dispatch / typing tables · alert password out of the public code (vault check).
const fs=require('fs'), path=require('path'), vm=require('vm');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r475 ──');
const P=R('js/phonefit.js'), H=R('index.html');
ok('helper loaded after quotes.js', /js\/quotes\.js\?v=r\d+"><\/script>\n<script src="js\/phonefit\.js\?v=r4[7-9][0-9]"><\/script>/.test(H));
ok('only on phone-width screens', /matchMedia\('\(max-width: 768px\)'\)/.test(P) && /function run\(\)\{\s*if \(!phone\(\)\) return;/.test(P));
ok('calendar, dispatch board, data-nofit skipped', /SKIP = '\[data-nofit\], #page-calendar, #page-dispatch'/.test(P));
ok('only elements that stick out change', (P.match(/if \(!sticksOut\((t|el)\)\) return;/g)||[]).length===3);
ok('a table you TYPE into stays a table (dropdowns ok)', /tbody input:not\(\[type=checkbox\]\):not\(\[type=radio\]\), tbody textarea, tbody \[contenteditable=true\]/.test(P));
ok('redrawn rows get labelled again', /if \(t\.classList\.contains\('m-cards'\)\) \{ label\(t, heads\(t\)\); return; \}/.test(P));
ok('grids by inline style OR class', /forEach\(function\(el\)\{ fitGrid\(el\); fitFlex\(el\); \}\)/.test(P));
ok('deliberate sideways scrollers are left alone', /if \(cs\.overflowX === 'auto' \|\| cs\.overflowX === 'scroll'\) return;/.test(P));
ok('throttled, never starved; hidden-page churn ignored', /if \(!timer\) timer = setTimeout/.test(P) && /t\.closest\('\.page\.active'\)/.test(P));
ok('back to desktop removes every phone class', /classList\.remove\('m-cards','m-grid','m-gridhead','m-wrap','m-text'\)/.test(P));
ok('nowrap text that runs off the screen wraps', /function fitText\(el\)/.test(P) && /\.m-text\{white-space:normal!important\}/.test(H));
ok('pictures and the clock fit', /#content img\{max-width:100%;object-fit:contain\}/.test(H) && /#clock-timer-display\{font-size:52px!important\}/.test(H));
// labelling behaviour with a fake table
const fake=()=>{ const mk=(txt,span)=>({ textContent:txt, colSpan:span||1, _a:{}, getAttribute(k){return this._a[k]===undefined?null:this._a[k];}, setAttribute(k,v){this._a[k]=v;} });
  const thead={rows:[{cells:[mk('# ▲'),mk('Customer'),mk('Total')]}]}; const r1={cells:[mk('Q-1'),mk('Acme'),mk('$5')]}; const r2={cells:[mk('group',3)]};
  return {t:{tHead:thead,tBodies:[{rows:[r1,r2]}]}, r1, r2}; };
const lab=P.slice(P.indexOf('function heads('), P.indexOf('  function fitGrid'));
const ctx={}; vm.createContext(ctx); vm.runInContext(lab, ctx); const f=fake(); ctx.label(f.t, ctx.heads(f.t));
ok('cells labelled from headers (sort arrows dropped)', f.r1.cells[0]._a['data-label']==='#' && f.r1.cells[1]._a['data-label']==='Customer' && f.r1.cells[2]._a['data-label']==='Total');
ok('a full-width group row gets no label', f.r2.cells[0]._a['data-label']==='');
ok('phone styles present', /table\.m-cards td::before\{content:attr\(data-label\)/.test(H) && /\.m-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/.test(H) && /\.m-wrap\{flex-wrap:wrap!important/.test(H) && /\.qq-grid\{grid-template-columns:minmax\(0,1fr\)!important\}/.test(H) && /\.list-pager-info\{white-space:normal!important\}/.test(H));
const F=R('supabase/functions/notify-dispatch/index.ts');
ok('alert function holds no password', !/tcss_notif_dispatch_/.test(F) && !/NOTIF_DISPATCH_SECRET/.test(F));
ok('alert function checks the vault secret via the database', /sb\.rpc\("notif_dispatch_secret_ok", \{ p: req\.headers\.get\("x-notif-secret"\) \|\| "" \}\)/.test(F) && /okSecret !== true\) return new Response\("forbidden", \{ status: 401 \}\)/.test(F));
ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H));
ok('r476: wide list tables become cards before the first paint (5+ columns, no typing fields)', /function quickTable\(t\)/.test(P) && /hr\.cells\.length < 5\) return;/.test(P) && /quickTables\(muts\);/.test(P));
ok('r476: card labels stay on one line', /td::before\{content:attr\(data-label\);[^}]*letter-spacing:0;overflow-wrap:normal/.test(H));
ok('r477: whole windows fitted (title bars too) and windows opened by code are watched', /querySelectorAll\('\.modal-overlay\.open \.modal-box'\)/.test(P) && /document\.querySelectorAll\('\.modal-overlay'\)\.forEach\(function\(m\)\{ mo\.observe/.test(P));
ok('r477: window title-bar buttons and labels wrap on phones', /\.modal-head\{flex-wrap:wrap;row-gap:6px\}/.test(H) && /\.modal-box label\{max-width:100%;flex-wrap:wrap\}/.test(H));
ok('r478: full-screen panels fitted when on screen (customer/vehicle profile, Review & Send, Access, settings drawer…)', /var PANELS = '#customer-profile-overlay, #vehicle-profile-overlay, #modal-email-quote, #modal-email-invoice, #user-perms-overlay, #settings-drawer/.test(P) && /r\.left < window\.innerWidth - 4 && r\.right > 4/.test(P) && /document\.addEventListener\('click', function\(\)\{ soon\(\); \}, true\)/.test(P));
ok('r478: Review & Send drops its minimum widths, settings drawer fits the screen', /#modal-email-quote div\[style\*="min-width"\], #modal-email-invoice div\[style\*="min-width"\]\{min-width:0!important\}/.test(H) && /#settings-drawer\{width:100%!important;max-width:100%!important\}/.test(H));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
