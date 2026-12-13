// r472 (2026-12-12): asking for approval never alerts the asker · solid bell tab bar · Notifications page title.
const fs=require('fs'), path=require('path');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r472 ──');
const W=R('js/worktracking.js'), C=R('js/core.js'), H=R('index.html');
ok('bell tab bar has a solid background (light + dark)', /position:sticky;top:0;background:var\(--notif-tabs-bg,#fff\)/.test(W) && /body\.dark-mode \.notif-panel\{--notif-tabs-bg:#1e1e1e\}/.test(H));
ok('Notifications page has a proper title', /notifications:'Notifications'/.test(C));
const sqlp=path.join(__dirname,'../migrations/r472-approval-request-no-self-bell.sql');
if (fs.existsSync(sqlp)) { const sql=fs.readFileSync(sqlp,'utf8');
  ok('RUN ON header + patch refuses if moved', /^-- RUN ON: /.test(sql) && /changed — nothing applied/.test(sql) && /'skip_uid'', v_uid::text/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');
ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H) && /js\/core\.js\?v=r[4-9][0-9][0-9]/.test(H) && /js\/worktracking\.js\?v=r[4-9][0-9][0-9]/.test(H));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
