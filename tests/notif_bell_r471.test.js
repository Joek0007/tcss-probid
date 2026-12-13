// r471 (2026-12-12): bell cleanup — New / All tabs + day groups in the bell, filter by kind (module) on the full page,
// no alert to the person who did it, "created" alerts name the signed-in person.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r471 bell ──');
const W=R('js/worktracking.js'), H=R('index.html');
// run the category helper alone
const m=W.match(/var WT_NOTIF_CATS = \{[\s\S]*?\n\};\nfunction wtNotifCat\(n\)\{[\s\S]*?\n\}/);
ok('category helper present', !!m);
global.WT_NOTIF_ICONS={lunch:'🍽'}; global._notifTypeLabel=t=>t; global.window={};
eval(m[0].replace('var WT_NOTIF_CATS','global.WT_NOTIF_CATS').replace('function wtNotifCat','global.wtNotifCat=function'));
ok('engine bells sorted by module: quote / approval / work order / time', wtNotifCat({type:'notif_rule',refmod:'quote'}).k==='quotes' && wtNotifCat({type:'notif_rule',refmod:'qapproval'}).k==='approvals' && wtNotifCat({type:'notif_rule',refmod:'wo'}).k==='wo' && wtNotifCat({type:'notif_rule',refmod:'clockoffice'}).k==='time');
ok('unknown module → Other; old local types keep their own kind', wtNotifCat({type:'notif_rule',refmod:'zzz'}).k==='other' && wtNotifCat({type:'lunch'}).k==='t_lunch');
ok('bell panel: New / All tabs, day headers, short list', /var _notifPanelTab = 'new';/.test(W) && /function _notifByDayHTML\(items\)/.test(W) && /all\.slice\(0, 15\) : unreadAll\.slice\(0, 15\)/.test(W) && /You\\'re all caught up\./.test(W));
ok('tab clicks don\'t close the panel', /event\.stopPropagation\(\);wtNotifPanelTab/.test(W));
ok('full page filters by kind with counts', /wtNotifCat\(n\)\.k!==_notifPageFilter\.type/.test(W) && /cats\[c\.k\]\.n\+\+/.test(W));
const sqlp=path.join(__dirname,'../migrations/r471-notif-actor-no-self-bell.sql');
if (fs.existsSync(sqlp)) { const sql=fs.readFileSync(sqlp,'utf8');
  ok('RUN ON header', /^-- RUN ON: /.test(sql));
  ok('dispatch skips the person who did it (patched in place, refuses if moved)', /v_ctx->>''skip_uid''/.test(sql) && /hook line not found, nothing applied/.test(sql));
  ok('"created" alerts name the signed-in person and pass skip_uid', (sql.match(/coalesce\(v_actor, nullif\(NEW\.(sales_rep_name|created_by_name),''\), 'Someone'\)/g)||[]).length===2 && (sql.match(/jsonb_build_object\('skip_uid'/g)||[]).length===2);
} else console.log('  (SQL file not in this copy — database checks skipped)');
ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H) && /js\/worktracking\.js\?v=r[4-9][0-9][0-9]/.test(H));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
