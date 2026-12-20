// r506 — "No clock-in" rows can be closed without adding time (Joe 12/16): Mark as off (PTO / vacation / sick / didn't work /
// not scheduled) through the one time-off approve path; the person's bell; people who don't use the clock.
const fs=require('fs'), path=require('path'), R=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
const F=R('js/field.js'), W=R('js/worktracking.js'), P=R('js/payroll.js'), N=R('js/notifrules.js'), S=(fs.existsSync(path.join(__dirname,'..','migrations/r506-mark-day-off-and-no-clock.sql')) ? R('migrations/r506-mark-day-off-and-no-clock.sql') : null);   // the zip ships no .sql
console.log('mark_off_r506');
ok('"No clock-in" row has Mark as off… (needs Approve Time Off)', F.includes("hasPermission('leave.approve')) ? '<button class=\"btn btn-outline btn-sm\" onclick=\"crMarkOff(") && F.includes('Mark as off…</button>'));
ok('five reasons: PTO, vacation, sick unpaid, didn\'t work unpaid, not scheduled', /key:'pto',\s+type:'pto'/.test(F) && /key:'vacation', type:'vacation'/.test(F) && /key:'sick',\s+type:'unpaid'/.test(F) && /key:'off',\s+type:'unpaid'/.test(F) && /key:'nosched',\s+type:'unpaid'/.test(F));
ok('goes through resolveTimeOff (balances, advance, payroll day records)', /await resolveTimeOff\(tor\.id, 'approved'\)/.test(F));
ok('anything already asked for / approved on those days is refused, not doubled', /_torOverlaps\(\{ id:'', techName:name, startDate:date, endDate:end \}, \['pending','approved'\]\)/.test(F));
ok('cancelled dialog or server refusal undoes the local record and its paid days', /function undo\(why\)/.test(F) && /cur\.status!=='approved'\)\{ undo\(/.test(F) && /rr && rr\.error\)\{ undo\(/.test(F));
ok('resolveTimeOff returns its status and push result', /return \{ status: r\.status, push: _push \};/.test(W) && /return rr; \}\); \} catch/.test(W));
ok('unpaid day records carry the reason', /jobName:x\.mins\?'':\(r\.offReason\|\|'Unpaid time off'\)/.test(W));
ok('setting: Doesn\'t use the time clock (payroll.noClock)', /noClock: \[\]/.test(P) && /class="mts-noclock"/.test(P) && /noClock: \(typeof document/.test(P));
ok('app Exceptions skip noClock people', /payrollCfg\(\)\.noClock/.test(F) && /_nc\.indexOf\(_crNameL\(n\)\)>=0\) return false/.test(F));
if (S) ok('server: fn_clock_no_clock + both clock functions patched (line-ending safe)', /function public\.fn_clock_no_clock/.test(S) && /public\.fn_clock_not_in\(date\)','public\.fn_clock_sweep\(\)/.test(S) && /\\s\+and public\\\.app_user_perm/.test(S));
if (S) ok('server: person bell when time off is decided (trigger + rule)', /trg_notif_timeoff_decided after insert or update of status/.test(S) && /'d:timeoff:status:'/.test(S));
ok('client default rule + seed v17', /name:'Time off decided → the person', module:'timeoff', event:'status'/.test(N) && /notifDefaultsSeededV\)>=(1[7-9]|[2-9]\d)/.test(N));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
