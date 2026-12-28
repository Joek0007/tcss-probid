// r671 — Story 10 fixes (MAP-r671): every loose end found in the 12/26 run.
const fs = require('fs'), path = require('path'), vm = require('vm');
const wt = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
const rp = fs.readFileSync(path.join(__dirname, '..', 'js', 'wtreport.js'), 'utf8');
const fld = fs.readFileSync(path.join(__dirname, '..', 'js', 'field.js'), 'utf8');
const dsp = fs.readFileSync(path.join(__dirname, '..', 'js', 'dispatch.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name) { const m = new RegExp('(async\\s+)?function ' + name + '\\s*\\(').exec(src); if (!m) return ''; let d = 0, j = src.indexOf('{', m.index);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(m.index, k + 1); } } return ''; }
const g = n => grab(wt, n);
console.log('r671 Work Tracking: Story 10 fixes');

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
const store = {};
const WT = { data:{}, proj:null, online:true };
const ctx = { console, Array, Object, String, JSON, Math, Date, Number, Promise, setTimeout, WT, escHtml: esc,
  hasPermission: () => true, DB: { team:[] }, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  wtCurrentUserId: () => 'me', wtCurrentUserName: () => 'Me', _envKey: k => 'staging:' + k, showToast: () => {}, _updateConnPill: () => {} };
vm.createContext(ctx);
const ph = /var WT_PHASES_ALL = \[[\s\S]*?\];/.exec(wt); vm.runInContext(ph[0].replace('var WT_PHASES_ALL', 'WT_PHASES_ALL') + '\nWT_PHASES = WT_PHASES_ALL.filter(function(p){ return !p.isVerify; });', ctx);   // r694
['wtItemPhases','_wtRuleOn','wtConfirmOn','wtOrderOn','wtCoCounts','wtOrderBlock','wtOrderBlockMsg'].forEach(n => vm.runInContext(g(n), ctx));
['wtProjData','wtGetCheckoff','wtPhaseLabel','wtFieldPhaseFilter','wtItemNameParts','wtDupNumbers','wtPersonName','_wtFmtWhen','wtLocationText','_wtPlaceLabel',
 'wtSortCheckoffsByPlace','wtIsVerifyPhase','wtPriorWorkPhase','wtPriorWorkDone','wtPhotoTag','_wtIsDataPhoto','wtQueueGet','wtQueueSet','_wtIsRefusal','_wtDataSig',
 'wtWeeklyRows','wtIsClosed'].forEach(n => { const s = g(n); if (!s) ok(false, n + ' exists'); else vm.runInContext(s, ctx); });
vm.runInContext("var WT_OFFLINE_KEY='staging:wt_offline_queue'; var WT_VIEW_KEY='staging:wt_view_state'; var WT_VIEW_TTL=12*3600*1000;", ctx);
['wtSaveViewState','wtReadViewState','wtClearViewState','_wtFieldSearchFor'].forEach(n => vm.runInContext(g(n), ctx));

// 1. Resolve Flag photo — a named handler (the inline FileReader's quotes broke the attribute: no flag could be resolved)
const rf = g('wtOpenResolveFlag');
ok(/onchange="wtPickResolveFlagPhoto\(this\)"/.test(rf) && !/new FileReader/.test(rf), 'Resolve Flag photo uses a named handler, no inline code in the attribute');
ok(/window\._rflPhoto = await wtPrepPhoto/.test(g('wtPickResolveFlagPhoto')) && /resolution_photo: await wtStorePhoto\(window\._rflPhoto/.test(g('wtSubmitFlagResolve')), 'the photo is kept, shrunk and stored on resolve');

// 2. "All" phase can be chosen
WT.fieldPhase = 'all'; ok(ctx.wtFieldPhaseFilter() === '', '"all" = every phase');
WT.fieldPhase = 'rough_in'; ok(ctx.wtFieldPhaseFilter() === 'rough_in', 'a phase filters to that phase');
ok(/wtSetPhaseFilter\(\\'all\\'\)/.test(g('wtPhaseFilterButtons')) && /WT\.fieldPhase = phase \|\| 'all'/.test(g('wtSetPhaseFilter')), 'the All button sets "all", not blank');
ok(/WT\.fieldPhase = topPhase \|\| 'all'/.test(g('wtRenderFieldView')) && /WT\.fieldPhaseProj !== _projKey/.test(g('wtRenderFieldView')), 'the smart default runs once per project, not on every redraw');

// 5. one person = one row
WT.proj = { id:'p' }; WT.data.p = { checkoffs:[{ item_id:'i', phase:'rough_in', status:'confirmed', checked_by:[{ user_id:'u7', user_name:'TCSS Tech #1' }] }], assignments:[], reworks:[] };
ok(ctx.wtPersonName('u7') === 'TCSS Tech #1' && ctx.wtPersonName('zz') === 'Former team member', 'a login id becomes a name (never a raw id)');
const lb = g('wtShowReport');
ok(/_sc\(t\.user_id, t\.user_name\)\.confirmed\+\+/.test(lb) && /_sc\(uid, null\)\.reworks\+\+/.test(lb) && /wtPersonName\(uid, null\)/.test(lb), 'leaderboard + rework stats are keyed by login id and named once');
ok(/wtRenderTechWeekly\(el, d\)/.test(lb) && !/coming in next build/.test(wt), 'Tech Weekly is a real report');
WT.data.p.checkoffs = [{ item_id:'i', phase:'rough_in', status:'confirmed', checked_at:'2026-12-22T15:00:00Z', confirmed_at:'2026-12-22T16:00:00Z', confirmed_by:'u9', confirmed_by_name:'Lead', checked_by:[{ user_id:'u7', user_name:'TCSS Tech #1', checked_at:'2026-12-22T15:00:00Z' }] },
  { item_id:'j', phase:'rough_in', status:'rejected', rejected_at:'2026-12-23T15:00:00Z', checked_by:[{ user_id:'u7', user_name:'TCSS Tech #1', checked_at:'2026-12-23T14:00:00Z' }] }];
const wk = ctx.wtWeeklyRows(WT.data.p, new Date('2026-12-21T00:00:00'), new Date('2026-12-28T00:00:00'));
const t1 = wk.find(r => r.uid === 'u7'), ld = wk.find(r => r.uid === 'u9');
ok(t1 && t1.checked === 2 && t1.confirmedMine === 1 && t1.sentBack === 1 && ld && ld.confirmedOthers === 1, 'weekly: checked off, confirmed, sent back, confirmed-for-others per person');

// 6. fresh data
ok(/await wtLoadProjectData\(pid(, \{ quiet:true \})?\)/.test(g('wtRefreshProjectData')) && /if \(changed\)/.test(g('wtRefreshProjectData')) && /wtSafeToRedraw\(\)/.test(g('wtRefreshProjectData')), 'background refresh reloads and redraws only when changed and safe');
ok(/wtMaybeRefresh\(WT\.view\)/.test(g('wtRenderConfirmView')) && /wtMaybeRefresh\('field'\)/.test(g('wtRenderFieldView')), 'Confirm and Field View refresh when opened');
ok(/setInterval\(function\(\)\{[\s\S]*?wtRefreshProjectData\('tick'\)/.test(wt) && /visibilitychange/.test(wt), 'every 45 s and when the app comes back');
ok(ctx._wtDataSig({ checkoffs:[{ status:'complete' }] }) !== ctx._wtDataSig({ checkoffs:[{ status:'confirmed' }] }), 'a status change counts as a change');

// 7. photos
ok(/data-sp="photo\/x\.jpg"/.test(ctx.wtPhotoTag('photo/x.jpg')) && /src="data:image\/jpeg;base64,AA"/.test(ctx.wtPhotoTag('data:image/jpeg;base64,AA')), 'a stored path gets a signed link; an old base64 photo still shows');
ok(ctx._wtIsDataPhoto('data:image/jpeg;base64,AA') && !ctx._wtIsDataPhoto('wt/p/1.jpg'), 'tells a shrunk copy from a stored path');
ok(/compressImage\(file, \{ maxDim:WT_PHOTO_MAX, quality:WT_PHOTO_Q \}\)/.test(g('wtPrepPhoto')) && /storage\.from\('job-photos'\)\.upload\(path/.test(g('wtStorePhoto')) && /!WT\.online\) return v/.test(g('wtStorePhoto')), 'photos are shrunk, uploaded to job-photos, kept as the shrunk copy offline');
ok(/_ph = await wtStorePhotos\(_ph, co\.project_id\)/.test(g('wtSaveCheckoff')) && /_ph = await wtStorePhotos\(_ph, flag\.project_id\)/.test(g('wtSaveFlag')) && /resolution_photo: await wtStorePhoto\(_wtResolvePhoto/.test(g('wtSubmitResolve')), 'check-offs, flags and both resolves store paths, not base64');
ok(/wtPhotoRowHTML\(g\.co\.photos, 48\)/.test(g('wtRenderConfirmView')), 'the confirm list shows the photos themselves');

// 25. the queue never drops work
ctx.wtQueueSet([{ id:'a', type:'checkoff', attempts:5, data:{} }]);
const fq = g('wtFlushOfflineQueue');
ok(!/attempts >= 3\) continue/.test(fq) && /remaining\.push\(action\)/.test(fq) && /action\.refused = true/.test(fq), 'failures stay queued; refusals are kept for Retry / Discard');
ok(ctx._wtIsRefusal({ code:'42501' }) && ctx._wtIsRefusal({ message:'new row violates row-level security policy' }) && !ctx._wtIsRefusal({ message:'Failed to fetch' }), 'a permission refusal is told apart from no signal');
ok(/catch\(e\) \{ if \(typeof showToast==='function'\) showToast\('Phone storage is full/.test(g('wtQueueSet')), 'phone storage full is said out loud');

// 9. big jobs
ok(/var WT_BIG_JOB = 300;/.test(wt) && /if \(\(d\.items\|\|\[\]\)\.length <= WT_BIG_JOB\) return ''/.test(g('wtBigJobFloor')), 'big jobs (> 300 items) open on one floor');
ok(/\(search && !WT\.fieldFloorChosen\) \? ''/.test(g('wtRenderFieldItems')), 'a search still covers the whole job');
WT.data.p = { checkoffs:[{ item_id:'a', phase:'rough_in', status:'complete' }, { item_id:'b', phase:'rough_in', status:'confirmed' }] };
ok(ctx.wtGetCheckoff('b', 'rough_in').status === 'confirmed' && ctx.wtGetCheckoff('c', 'rough_in') === undefined, 'indexed check-off lookup finds the right one');
WT.data.p.checkoffs[0] = { item_id:'z', phase:'rough_in', status:'complete' };
ok(ctx.wtGetCheckoff('a', 'rough_in') === undefined && ctx.wtGetCheckoff('z', 'rough_in').item_id === 'z', 'an edited list cannot mislead the index');

// 10. names
const np = ctx.wtItemNameParts('Cat6 Outlet — Single — Kitchen');
ok(np.main === 'Cat6 Outlet' && np.detail === 'Single · Kitchen', 'the room part shows on a second line');
const dn = ctx.wtDupNumbers([{ id:1, name:'Cat6 Outlet' }, { id:2, name:'Cat6 Outlet' }, { id:3, name:'Wireless AP' }]);
ok(dn[1] === 1 && dn[2] === 2 && !dn[3], 'identical names in one unit get #1, #2');

// 11. offline is obvious
ok(/function _syncOfflineBar\(online, pending\)/.test(fld) && /classList\.toggle\('is-offline', !online\)/.test(fld) && /wtPendingCount/.test(fld), 'app-wide offline bar + border, Work Tracking queue counted');
ok(/body\.is-offline::after\{content:'';position:fixed;inset:0;border:5px solid #d81b60/.test(html) && /\.offline-header-bar\.back/.test(html), 'pink-red screen border and green back-online bar');

// 12. refresh comes back
WT.proj = { id:'p9' }; WT.view = 'field'; WT.fieldPhase = 'devicing'; WT.fieldSearch = '104'; WT.fieldSearchProj = 'p9';
ctx.wtSaveViewState(); const vs = ctx.wtReadViewState();
ok(vs && vs.pid === 'p9' && vs.view === 'field' && vs.phase === 'devicing' && vs.search === '104' && /^staging:/.test(Object.keys(store).find(k => /view_state/.test(k))), 'job, screen, phase and search are kept per environment');
ok(ctx.wtReadViewState(Date.now() + 13 * 3600 * 1000) === null, 'and forgotten after 12 hours');
ctx.wtCurrentUserId = () => 'someone-else'; ok(ctx.wtReadViewState() === null, 'never restored for another person on the same phone'); ctx.wtCurrentUserId = () => 'me';
ok(/wtClearViewState\(\);WT\.view=\\'list\\'/.test(g('wtNavBar')), 'the Projects button clears it');

// 13. sent-back bell opens the item
ok(/data-iid=/.test(g('wtNotifRowHTML')) && /wtOpenItemFromBell\(projectId, _bi\.iid, _bi\.type\)/.test(g('wtReadNotif')), 'a bell with an item opens that item');
ok(/WT\._restorePhase = \(type === 'rejected' && sent\) \? sent\.phase : 'all'/.test(g('wtOpenItemFromBell')) && /scrollIntoView/.test(g('wtOpenItemFromBell')), 'on the sent-back phase, unit searched, scrolled to');

// 14. rework assign list
ok(/<optgroup label="On this job">/.test(g('wtOpenReworkModal')), 'this job\'s techs first in Assign');

// 15. close / reopen
ok(ctx.wtIsClosed({ status:'completed' }) && ctx.wtIsClosed({ status:'archived' }) && !ctx.wtIsClosed({ status:'active' }), 'closed = completed or archived (the words wt_projects_status_check allows)');
ok(!/status:'complete', closed_at/.test(wt) && /status:'completed', closed_at:/.test(g('wtSetProjectClosed')) && /\.in\('status',\['completed','archived'\]\)/.test(wt), 'Close writes and Show closed reads "completed" (r671b — "complete" was refused by the database)');
ok(/hasPermission\('wt\.close'\)/.test(g('wtSetProjectClosed')) && /closed_by_name:wtCurrentUserName\(\)/.test(g('wtSetProjectClosed')), 'Close needs wt.close and stamps who/when');
ok(/key:'wt\.close'/.test(dsp), 'wt.close is in the central permission matrix');

// 16. team copy email
ok(/var to = x\.team \? '' : custAddr;/.test(grab(rp, 'wtReportEmailOpen')) && /Team copy — it shows hours/.test(grab(rp, 'wtReportEmailOpen')), 'team copy starts with To empty and a warning');
vm.runInContext(grab(rp, 'wtReportTeamCopyCustomerHits'), ctx);
ok(ctx.wtReportTeamCopyCustomerHits(true, ['Bob@Cust.com', 'joek@tcss.com'], ['bob@cust.com']).join() === 'Bob@Cust.com' && !ctx.wtReportTeamCopyCustomerHits(false, ['bob@cust.com'], ['bob@cust.com']).length, 'Send asks first when a customer address is on the team copy');

// 17. verify before work
WT.proj = { id:'p' }; WT.data.p = { checkoffs:[{ item_id:'a', phase:'rough_in', status:'complete' }] };
ok(ctx.wtPriorWorkDone({ id:'a' }, 'rough_in_verify') && !ctx.wtPriorWorkDone({ id:'b' }, 'rough_in_verify') && ctx.wtPriorWorkDone({ id:'b' }, 'rough_in'), 'RI Verify needs Rough-In done');
ok(ctx.wtPriorWorkPhase({ id:'a' }, 'final_verify').id === 'testing', 'Final Verify looks at Test & Label');
ok(/showConfirm\(p\.label\+' is not marked done on this item yet\. Verify it anyway\?'/.test(g('wtTapVerify')) && /wtUnitPendingItems\(\(d\.items\|\|\[\]\)\.filter\(function\(i\)\{ return i\.room_id===roomId; \}\), phId, true\)/.test(g('wtMarkUnitDone')), 'one item asks first; whole-unit verifies finished work only');

// 18. confirm list order + wording
WT.data.p = { items:[{ id:'x1', name:'Cat6', room_id:'r101', building_id:'b' }, { id:'x2', name:'AP', room_id:'r102', building_id:'b' }, { id:'x3', name:'AP', room_id:'r101', building_id:'b' }],
  rooms:[{ id:'r101', room_number:'101', floor_id:'f' }, { id:'r102', room_number:'102', floor_id:'f' }], floors:[{ id:'f', floor_number:1 }], buildings:[{ id:'b' }] };
const so = ctx.wtSortCheckoffsByPlace(WT.data.p, [{ item_id:'x2', phase:'rough_in' }, { item_id:'x1', phase:'rough_in' }, { item_id:'x3', phase:'rough_in' }]);
ok(so.map(c => c.item_id).join() === 'x3,x1,x2', 'confirm list in unit order (101 AP, 101 Cat6, 102 AP)');
ok(/showPrompt\('Send back', 'Why is it going back\?/.test(g('wtRejectCheckoffPrompt')), 'the window says Send back');

// 19. floor header numbers
ok(/return wtCoCounts\(wtGetCheckoff\(i\.id, phActive\)\);/.test(g('wtRenderFieldItems')) && /waiting<\/span>/.test(g('wtRenderFieldItems')) && /waitCount  = !wtConfirmOn\(\) \? 0/.test(g('wtRenderFieldItems')), 'floor header: finished count (r694 one rule) + "N waiting" (none when the job has no confirm step)');

// 20. location on cards
WT.data.p.floors[0].name = 'Floor 1';
ok(ctx.wtLocationText(WT.data.p, { item_id:'x2' }) === 'Floor 1 · Unit 102', 'flag / rework cards name the floor and unit');

// 21. calendar days
const now = new Date(2026, 11, 26, 1, 0);
ok(ctx._wtFmtWhen(new Date(2026, 11, 24, 23, 27), now) === '2 days ago' && ctx._wtFmtWhen(new Date(2026, 11, 25, 9, 0), now) === 'Yesterday', '11:27 PM two evenings ago = "2 days ago" (was "1 days ago")');

// 22–24
ok(/function wtRoomEditDialog\(r, title\)/.test(wt) && !/'Unit type \(1BR\/2BR/.test(wt) && /room_number:name\.trim\(\), unit_type:unitType/.test(g('wtAddRoom')), 'unit edit + add are one window with type buttons (add saves the unit number too)');
ok(/wiz-bldg-progress'\); if\(_pg\) _pg\.innerHTML=wtWizBldgProgress\(\)/.test(g('wtWizRosterHtml')), 'wizard "N/M typed" follows Set All');
ok(/rw\.resolved_by_name = wtCurrentUserName\(\)/.test(g('wtSubmitResolve')), 'resolved rework shows who straight away');

// 3. dark mode
ok(/body\.dark-mode #wt-main :is\(\[style\*="color:#0d1b2a"\]/.test(html) && /:not\(#wt-rpt-preview \*\)/.test(html), 'dark mode lifts Work Tracking text; the report paper stays white');

// server
const sp = path.join(__dirname, '..', 'migrations', 'r671-wt-story10.sql');
if (fs.existsSync(sp)) { const sql = fs.readFileSync(sp, 'utf8');
  ok(/new\.updated_at := now\(\)/.test(sql) && /trg_wt_checkoffs_touch before update on public\.wt_checkoffs/.test(sql), 'server: every change stamps updated_at');
  ok(/after insert or update of assigned_to on public\.wt_reworks/.test(sql) && /'Rework assigned to you'/.test(sql), 'server: an assigned rework rings the tech');
  ok(/when 'wt\.close'       then array\['owner','manager','project_manager'\]/.test(sql) && /trg_wt_project_close_guard before update on public\.wt_projects/.test(sql), 'server: closing needs wt.close');
} else console.log('  (SQL not shipped — skipped)');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
