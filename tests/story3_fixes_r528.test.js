// r528 — Story 2/3 fixes: part cost carried, PO "Sent" saved, team on a new WO, stale screens, backup named, Duplicate busy.
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const INV = R('js/inventory.js'), PO = R('js/purchaseorders.js'), WO = R('js/workorders.js'), AU = R('js/auth.js'),
      WT = R('js/worktracking.js'), QA = R('js/quoteapproval.js'), Q = R('js/quotes.js');
// 1 part cost
ok(/unitCost:\s+parseFloat\(li\.unitCost\|\|0\),\s+\/\/ r528/.test(INV), 'receiving lines carry the PO unit cost');
ok(/unitCost:\s+\(_factor>1 && _master\) \? \(\(parseFloat\(_master\.mc\)\|\|0\)\) : \(rl\.unitCost\|\|undefined\)/.test(INV), 'WO part takes the receiving line cost');
// 2 PO sent
const mailto = PO.slice(PO.indexOf("var mailto='mailto:"), PO.indexOf("showToast('Email client opened with the PO'"));
ok(/_pushPOToCloud\(po\)/.test(mailto), 'email backup path saves the PO to the database');
ok(/function _poShowSentStatus\(po\)/.test(PO) && (PO.match(/_poShowSentStatus\(po\);/g) || []).length === 2, 'open PO window shows Sent after either send path');
// 3 new WO team
ok(/window\._woPendingTeam = \[\];/.test(WO), 'new WO starts with no picked techs');
ok(/assignedTechs:\s+isNew \? \(window\._woPendingTeam\|\|\[\]\)\.slice\(\)/.test(WO), 'first save stores the picked techs');
ok(/if \(!_woCurrentId\) \{\s+window\._woPendingTeam = _assigned\.slice\(\);/.test(WO), 'Save Team on a new WO keeps the picks');
ok(/function woRemoveTech\(techName\) \{[\s\S]{0,140}if \(!_woCurrentId\) \{/.test(WO), 'remove a pick on a new WO');
// 4 stale screens
ok(/function woRefreshOpenAfterSync\(\)/.test(WO) && /if \(_woDirty \|\| noteTyped\)/.test(WO), 'open WO window redraws after a download unless typing is unsaved');
ok(/window\._woOpenedStamp = _woRecStamp\(wo\);/.test(WO), 'WO window remembers what it shows');
ok(/woRefreshOpenAfterSync\(\); \} catch\(_e\)\{\}/.test(AU), 'every download checks the open WO window');
ok(/function _syncForNewAlert\(tries\)/.test(AU) && /_syncForNewAlert\(\);\s+\/\/ r528/.test(WT), 'a new alert downloads (waits its turn, not dropped)');
ok(/case 'refreshDash': \(async function\(btn\)\{/.test(WT) && /await syncAllFromCloud\(true\)/.test(WT), 'dashboard Refresh downloads first');
// 5 backup named
ok(/\(backup\) if ' \+ _esc\(appr\) \+ ' is out'/.test(QA), 'waiting banner names the backup');
// 6 duplicate
ok(/window\._dupQuoteBusy = true;/.test(Q) && /showToast\('Copying ' \+/.test(Q) && /finally \{ window\._dupQuoteBusy = false; \}/.test(Q), 'Duplicate shows Copying… and blocks a second click');
// C. PO job list: open/new only, WO number shown, newest first
ok(/escHtml\(j\.woNumber\|\|j\.num\|\|''\)/.test(PO) && /_getActiveWOsAsJobs\(\)/.test(PO), 'PO job list shows WO numbers, open/new work orders only');
// B. Receive All on a job PO → to the job
ok(/rl\.toWO=_toJob\?remaining:0; rl\.toStock=_toJob\?0:remaining;/.test(INV), 'Receive All on a job-linked PO puts the parts on the job');
// r529: the stamp line belongs in openWorkOrder — r528 put it in openNewWorkOrder (no \`wo\` there → New Work Order threw)
const _fnBody = (name) => { const a = WO.indexOf('function ' + name + '('); const b = WO.indexOf('\nfunction ', a + 10); return WO.slice(a, b); };
ok(!/_woRecStamp\(wo\)/.test(_fnBody('openNewWorkOrder')), 'New Work Order does not touch an undefined wo (r528 crash)');
ok(/window\._woOpenedStamp = _woRecStamp\(wo\);/.test(_fnBody('openWorkOrder')), 'opening an existing WO records what it shows');
const sql = path.join(__dirname, '..', 'migrations', 'r528-parts-needed-alert-to-office.sql');
if (fs.existsSync(sql)) { const S = fs.readFileSync(sql, 'utf8');
  ok(/'Open -- Part\(s\) Needed'/.test(S) && /"bell":1,"email":1/.test(S) && !/sms/.test(S), 'sql: Parts Needed → office, bell + email, no text'); }
console.log((fail ? '✗' : '✓') + ' story3_fixes_r528: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
