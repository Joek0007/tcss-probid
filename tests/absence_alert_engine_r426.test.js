// r426 — "can't make it into work" alert goes through the ONE notification engine (MAP
// claude/MAP-r426-absence-alert-through-the-one-engine-2026-12-07.md): database trigger → fn_notif_dispatch → Notification
// Rules (default: everyone with "See Who's Out", bell + text, urgent); the phone no longer texts a typed list itself.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r426 absence alert through the one engine ──');

const nr = R('js/notifrules.js'), wt = R('js/worktracking.js'), core = R('js/core.js'), html = R('index.html'), wo = R('js/workorders.js'), py = R('js/payroll.js');

const sqlPath = __dirname + '/../migrations/r426-absence-alert-engine.sql';
if (fs.existsSync(sqlPath)) {
  const sql = fs.readFileSync(sqlPath, 'utf8');
  ok('database fires on a NEW absence item only (after insert; an upsert of an existing item is an update)',
     /create trigger trg_notif_absence after insert on public\.app_collections/.test(sql) &&
     /NEW\.collection is distinct from 'absences' or not coalesce\(NEW\.is_active, true\) then return NEW/.test(sql));
  ok('goes through fn_notif_dispatch as module absence / created',
     /perform public\.fn_notif_dispatch\('absence', 'created', 'reported', NEW\.item_id, v_who, '', v_uid, v_msg/.test(sql));
  ok('the absent person (profile by name) is passed as the one to leave out', /select p\.id into v_uid from public\.profiles p where lower\(btrim\(p\.full_name\)\) = lower\(v_who\)/.test(sql));
  ok('a failure never blocks saving the report', /exception when others then raise warning 'fn_notif_absence: %', sqlerrm; return NEW;/.test(sql));
  ok('not callable by app users or anonymous', /revoke all on function public\.fn_notif_absence\(\) from public, anon, authenticated;/.test(sql));
  ok('alert text uses the readable labels (Today only / Unpaid), not the stored keys', /coalesce\(nullif\(d->>'durationLabel',''\), d->>'duration'\)/.test(sql) && /coalesce\(nullif\(d->>'coverageLabel',''\), d->>'coverage'\)/.test(sql));
  ok('urgent WO: fires when a WO is saved Urgent (new, or changed TO Urgent) — never on a plain re-save',
     /create trigger trg_notif_wo_urgent after insert or update of priority on public\.work_orders/.test(sql) &&
     /if coalesce\(NEW\.priority,''\) <> 'Urgent' then return NEW;/.test(sql) && /if TG_OP = 'UPDATE' and coalesce\(OLD\.priority,''\) = 'Urgent' then return NEW;/.test(sql));
  ok('urgent WO goes through fn_notif_dispatch as wo / urgent, leaving out whoever marked it', /fn_notif_dispatch\('wo', 'urgent',/.test(sql) && /v_by := coalesce\(auth\.uid\(\), NEW\.created_by\)/.test(sql));
  ok('one phone = one text per alert (duplicate check compares the last 10 digits; refuses if the engine text moved)', /right\(regexp_replace\(to_addr,''\\D'','''',''g''\),10\)/.test(sql) && /raise exception 'r426: fn_notif_dispatch sms duplicate check not found/.test(sql));
  ok('RUN ON header + check row', /^-- RUN ON: BOTH/.test(sql) && /expect: true \| true \| true \| false \| false/.test(sql));
} else console.log('  (SQL file not in this copy — database checks skipped)');

ok('Notification Rules knows the Absence module', /\{key:'absence', label:'Absence \(can\\'t make it in\)', emoji:'🚨'/.test(nr));
ok('default rule: everyone with See Who\'s Out, bell + text, urgent',
   /module:'absence', event:'created', status:'', urgent:true/.test(nr) &&
   /cat:'perm', id:'absence\.view'[^}]*ch:\{ bell:1, sms:1 \}, extval:'@perm'/.test(nr));
ok('seed version 12 or later so existing companies get it once', /notifDefaultsSeededV\)>=(1[2-9]|[2-9]\d)/.test(nr) && /notifDefaultsSeededV = (1[2-9]|[2-9]\d);/.test(nr));

// the old Settings phone list is carried into the seeded rule (only when that alert was switched on)
const m = nr.match(/function _legacySms\(onKey, listKey\)\{[\s\S]*?\n  \}\n  function _legacyFor\(d\)\{[\s\S]*?\n  \}\n/);
ok('old phone list helper present', !!m);
if (m) {
  const rcp = (id,label,cat,ch,extval) => ({id,label,cat,ch:Object.assign({email:0,sms:0,bell:0},ch||{}),extval:extval||''});
  const mk = (st, d) => new Function('DB', 'rcp', 'd', m[0] + '; return _legacyFor(d);')({ settings: st }, rcp, d || { module:'absence', event:'created' });
  const on = mk({ absenceAlertEnabled: true, absenceAlertSmsTo: '(336) 555-0100; 3365550101, 12' });
  ok('switched on → each real number becomes a "text this number" recipient (junk dropped)',
     on.length === 2 && on.every(x => x.cat === 'ext' && x.id === 'ext_sms' && x.ch.sms === 1) && on[0].extval === '(336) 555-0100');
  ok('switched off → nothing carried', mk({ absenceAlertEnabled: false, absenceAlertSmsTo: '3365550100' }).length === 0);
  ok('urgent WO list carried into the urgent WO rule only', mk({ urgentWOAlertEnabled: true, urgentWOAlertSmsTo: '3365550199', absenceAlertEnabled: true, absenceAlertSmsTo: '3365550100' }, { module:'wo', event:'urgent' }).map(x => x.extval).join() === '3365550199'
     && mk({ urgentWOAlertEnabled: true, urgentWOAlertSmsTo: '3365550199' }, { module:'wo', event:'created' }).length === 0);
}
ok('carried numbers are added to the matching seeded rule', /\.concat\(_legacyFor\(d\)\)/.test(nr));
ok('default rule: urgent WO → everyone with the Dispatch Board, bell + text, urgent; event "is marked Urgent" exists',
   /module:'wo', event:'urgent', status:'', urgent:true/.test(nr) && /cat:'perm', id:'page\.dispatch'[^}]*ch:\{ bell:1, sms:1 \}, extval:'@perm'/.test(nr) && /\{key:'urgent',  label:'is marked Urgent'\}/.test(nr));
ok('the phone no longer texts urgent WOs itself, no fake bell bump, told only when it BECOMES urgent',
   !/sendUrgentWOSMS/.test(wo) && !/notif-count/.test(wo.slice(wo.indexOf('function _triggerUrgentAlert'), wo.indexOf('function _triggerUrgentAlert') + 600)) &&
   /if \(priority==='Urgent' && !\(typeof _wasUrgent!=='undefined' && _wasUrgent\)\) _triggerUrgentAlert\(data\);/.test(wo));
ok('late-notice time is a setting (Time & Payroll), default 5:30, used by the absence form',
   /absenceLateAfter: '05:30'/.test(py) && /id="mts-abslate"/.test(py) && /absenceLateAfter: v\('mts-abslate'/.test(py) &&
   /payrollCfg\(\)\.absenceLateAfter/.test(wt) && !/getHours\(\) > 5 \|\| \(now\.getHours\(\)===5/.test(wt) && !/after 5:30am/.test(html));
ok('urgent WO Settings card points to Notification Rules; a Settings save never blanks the old list',
   !/id="ms-notif-urgentwo-sms-to"/.test(html) && /urgentWOAlertSmsTo:\s+String\(/.test(core));

ok('bell opens the Dashboard (who\'s out card)', /absence:\s*\{ page:'dash',\s*opener:null \}/.test(wt));
ok('the phone no longer texts anyone itself', !/function sendAbsenceAlert/.test(wt) && !/sendAbsenceAlert\(/.test(wt) && !/function _absenceAlertMessage/.test(wt));
ok('the tech is told the truth (no "manager notified" / "SMS and email" promise)',
   /Absence reported — the people who watch absence reports are being alerted/.test(wt) && !/SMS and email/.test(html) && !/Your manager has been notified/.test(wt));
ok('Settings card points to Notification Rules; a Settings save never blanks the old values',
   /goPage\('notifrules'\)">Open Notification Rules →/.test(html) && !/id="ms-notif-absence-sms-to"/.test(html) &&
   /absenceAlertSmsTo:\s+String\(\(\(\(typeof DB!=='undefined' && DB\.settings\) \|\| \{\}\)\.absenceAlertSmsTo\) \|\| ''\)/.test(core));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
