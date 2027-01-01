// r382 — Leads step 4d (Addendum 3 rule 71, Joe D4): reminders through the ONE engine, the rule seeded for every tenant,
// bell / email links open the lead, Recycle Bin restores leads, Assigned-to limited to people in the lead's company,
// #/leads routable + titled, "Won (won)" wording gone.
const fs = require('fs');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const leads = R('js/leads.js'), core = R('js/core.js'), nr = R('js/notifrules.js'), wt = R('js/worktracking.js'), rb = R('js/recyclebin.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r382 lead reminders + follow-ups ──');

// ── database file ──
const sqlPath = __dirname + '/../migrations/r382-lead-reminders-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
if (sql) {
  ok('prod file says where to run it', /^-- RUN ON: PROD only/.test(sql));
  ok('sweep only runs for companies with the module AND reminders on', /from lead_settings where module_enabled and reminders_enabled/.test(sql));
  ok('each company is judged in its own time zone (never a constant)', /now\(\) at time zone coalesce\(nullif\(s\.time_zone,''\), 'UTC'\)/.test(sql) && !/America\//.test(sql));
  ok('a next action with a time fires once that moment has passed', /\(l\.next_action_date \+ l\.next_action_time\) <= v_now/.test(sql));
  ok('a date-only next action fires at the company reminder hour (or any later day)', /l\.next_action_date < v_date or \(l\.next_action_date = v_date and v_hour >= s\.reminder_hour\)/.test(sql));
  ok('next actions over 30 days old are ignored (switching on never floods)', /l\.next_action_date >= v_date - 30/.test(sql));
  ok('only open, non-deleted leads', (sql.match(/l\.status = 'open' and l\.deleted_at is null/g) || []).length === 2);
  ok('stale nudge uses the company\'s untouched-days setting, once per quiet spell', /l\.last_activity_at < now\(\) - make_interval\(days => s\.stale_days\)/.test(sql) && /'stale:' \|\| to_char\(r\.la at time zone 'UTC'/.test(sql));
  ok('de-duplicated through notif_date_log (module lead)', (sql.match(/insert into notif_date_log\(module, rec_id, kind, period_key\) values \('lead'/g) || []).length === 2);
  ok('sent through the ONE engine to the lead\'s assigned person', (sql.match(/perform fn_notif_dispatch\('lead', 'date'/g) || []).length === 2 && /r\.assigned_to,/.test(sql));
  ok('one company failing never stops the others', /exception when others then raise warning 'lead sweep %: %'/.test(sql));
  ok('the sweep cannot be called by anyone signed in (cron only)', /revoke all on function public\.fn_notif_lead_sweep\(\) from public, anon, authenticated/.test(sql));
  ok('scheduled every 15 minutes, re-runnable', /cron\.schedule\('notif-lead-sweep', '\*\/15 \* \* \* \*'/.test(sql) && /cron\.unschedule\('notif-lead-sweep'\)/.test(sql));
  ok('people/companies list: signed-in active users only, closed to visitors', /public\.is_active_user\(\)/.test(sql) && /revoke all on function public\.list_people_companies\(\) from public, anon/.test(sql));
} else console.log('  (r382 SQL file not in this checkout — database checks skipped)');

// ── notification rule + module ──
ok('Lead is a module on the Notification Rules screen', /\{key:'lead', label:'Lead',\s+emoji:'🎯', statuses:\[\]\}/.test(nr));
const def = (nr.match(/\{ name:'Lead reminder → assigned person'[\s\S]*?\] \},/) || [''])[0];
ok('default rule: module lead, event date, to the assigned person only (no roles — no cross-company alerts)', /module:'lead', event:'date'/.test(def) && /cat:'ctx', id:'owner_rec'/.test(def) && !/_R\(|_RE\(/.test(def));
ok('subject says which reminder it is; body carries the full sentence', /subject:'⏰ Lead \{number\} — \{status\}', body:'\{comment\}'/.test(def));
ok('seed version bumped so tenants already seeded get the new rule (8 at r382; r391 raised it to 9 — at least 8)', /notifDefaultsSeededV\)>=(8|9|[1-9][0-9])\)/.test(nr) && /notifDefaultsSeededV = (8|9|[1-9][0-9]);/.test(nr));

// ── bell / email link ──
ok('a lead bell opens the Leads page, then that lead', /lead:\s+\{ page:'leads',\s+opener:F\('ldOpenFromNotif'\)[ ,}]/.test(wt));
ok('#/leads is routable and titled "Leads"', /leads:'Leads'[,}]/.test(core));
global.window = global; global._ldcToast = null;
let toasts = []; global.showToast = (m, t) => toasts.push(m);
global.document = { getElementById: () => null, querySelector: () => null };
eval(leads.replace(/^var (_ld\w*|_LD\w+|_LDC\w+) =/gm, 'global.$1 ='));
(async () => {
  let opened = null, drawn = 0;
  eval("ldOpen = function(id){ opened = id; }; _ldDraw = function(){ drawn++; };");
  Object.assign(global._ld, { loaded: true, co: 'C1', pipe: 'p1', leads: [{ id: 'L9', owner_co: 'C2', pipeline_id: 'p2' }] });
  await ldOpenFromNotif('L9');
  ok('opening from a reminder switches to the lead\'s company + pipeline, then opens it', opened === 'L9' && _ld.co === 'C2' && _ld.pipe === 'p2' && drawn === 1);
  opened = null; toasts = [];
  await ldOpenFromNotif('gone');
  ok('a lead that is gone / no longer theirs gives a plain message instead of a dead tap', opened === null && /no longer open to you/.test(toasts[0] || ''));

  // ── Assigned-to limited to the lead's company ──
  global._ldPeopleCo = [{ id: 'o', full_name: 'Owner', role: 'owner', companies: ['C1'] }, { id: 'a', full_name: 'Amy', role: 'manager', companies: ['C1', 'C2'] }, { id: 'b', full_name: 'Bob', role: 'back_office', companies: ['C1'] }];
  const opts = _ldPeopleOptions('a', 'C2');
  ok('picker for a C2 lead offers only people in C2 + owners', /Amy/.test(opts) && /Owner/.test(opts) && !/Bob/.test(opts));
  const keepSel = _ldPeopleOptions('b', 'C2');
  ok('…but never drops the person it is already assigned to', /value="b" selected/.test(keepSel));
  ok('picker is rebuilt when the company changes on a new lead', /asg\.innerHTML = _ldPeopleOptions\(keep, co\)/.test(leads));

  // ── wording ──
  ok('"Won (won)" / "Lost (lost)" hint dropped when the name already says it', /s\.label\.toLowerCase\(\)\.indexOf\(s\.kind\) >= 0 \? ''/.test(leads));

  // ── Recycle Bin ──
  ok('Recycle Bin lists deleted leads (row security limits it to the person\'s companies)', /from\('leads'\)\.select\('id,title,company_name,owner_co,est_value,deleted_at,deleted_by'\)\.not\('deleted_at','is',null\)/.test(rb) && /section\('Leads','🎯','lead', dleads/.test(rb));
  ok('restoring a lead clears deleted_at, reads it back, says "Not restored" if the database kept it deleted', /update\(\{ deleted_at: null \}\)\.eq\('id', id\)\.select\('id,deleted_at,title,company_name'\)/.test(rb) && /Not restored — you may not have permission to restore leads/.test(rb));
  // r721: the database records the restore (deleted_at cleared → "Restored"); the app no longer writes its own line.
  ok('restores are audited (by the database, r721)', /r721: the database records the trash \/ restore/.test(rb));

  // ── tokens ──
  ['leads','core','recyclebin','notifrules','worktracking'].forEach(f => ok(f + '.js has an r-number token', new RegExp('js/' + f + '\\.js\\?v=r[0-9]+').test(html)));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
