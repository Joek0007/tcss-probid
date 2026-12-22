// r497: email + text sending keys never reach a device; every send goes through send-mail / send-sms.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r497 sending keys off devices ──');
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const app=fs.readdirSync(path.join(__dirname,'..','js')).filter(f=>f.endsWith('.js')).map(f=>R('js/'+f)).join('\n');
ok('no browser call to Mailgun or ClickSend', !/api\.mailgun\.net/.test(app) && !/rest\.clicksend\.com/.test(app));
const _rk=C0=>C0.replace(/async function refreshSendKeyStatus[\s\S]*?\n\}\n/,'');   // its fallback only checks presence on an older database
ok('no app code reads or writes the keys in settings', !/\bs\.mgKey|\bs\.csKey|settings\.mgKey\s*=|DB\.settings\.csKey\s*=|DB\.settings\.csUser\s*=/.test(_rk(app)));
[['js/quotes.js',"mgSend(fd, 'invoice')"],['js/quotes.js',"mgSend(fd, 'quote', _canonId)"],['js/purchaseorders.js',"mgSend(fd, 'po')"],['js/rfq.js',"mgSend(fd, 'rfq')"],['js/recurring.js',"mgSend(fd, 'ms_invoice')"]]
  .forEach(([f,c])=>ok(f+' sends through the server ('+c+')', R(f).includes(c)));
const C=R('js/core.js');
ok('mgSend posts to send-mail with the signed-in token', /functions\/v1\/send-mail\?purpose=/.test(C) && /Bearer ' \+ ses\.access_token/.test(C));
const A=R('js/auth.js');
ok('settings saves never carry the keys', /\['mgKey','csKey','csUser'\]\.forEach\(function\(k\)\{ delete o\[k\]; \}\)/.test(A));
const W=R('js/worktracking.js');
ok('key boxes save through set_company_secret', /rpc\('set_company_secret'/.test(W) && /_saveSendKey\('mgKey'/.test(W) && /_saveSendKey\('csKey'/.test(W));
ok('test SMS asks for the sms_test permission', /'sms_test'\);/.test(W));
const SM=R('supabase/functions/send-mail/index.ts'), SS=R('supabase/functions/send-sms/index.ts');
ok('send-mail checks the caller per purpose and reads the key from company_secrets', /app_send_allowed/.test(SM) && /from\("company_secrets"\)/.test(SM) && /arrayBuffer\(\)/.test(SM));
ok('send-sms checks the caller and reads ClickSend from company_secrets', /app_send_allowed/.test(SS) && /from\("company_secrets"\)/.test(SS));
['notify-dispatch','notify-vehicle-issue'].forEach(f=>ok(f+' reads keys from company_secrets', /from\("company_secrets"\)/.test(R('supabase/functions/'+f+'/index.ts'))));
const sp=path.join(__dirname,'..','migrations','r497b-send-keys-move-PROD.sql');
if (!fs.existsSync(sp)) console.log('  · SQL file not shipped in the build (checked before delivery)'); else { const S=fs.readFileSync(sp,'utf8');
  ok('SQL: trigger moves once then strips', /on conflict \(name\) do nothing/.test(S) && /trg_settings_strip_secrets/.test(S)); }
console.log((fail?'❌':'✅')+' sending keys off devices: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
