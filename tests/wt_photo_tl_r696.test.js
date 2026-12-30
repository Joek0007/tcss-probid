// r696 — a photo before Test & Label, per item type (claude/MAP-r696-photo-before-test-label-2026-12-28.md). Joe 12/28:
// "a toggle that a pic is required before completing test and label" — only some item types, default ON.
// Runs the REAL worktracking.js in a sandbox; static checks for the SQL.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r696 Work Tracking: photo before Test & Label, per item type');

const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; }, remove(){} });
const nodes = {};
let toasts = [], opened = [], saved = [], perms = {}, confirms = [], rpcs = [];
const sb = { DB:{ settings:{}, workOrders:[], team:[], wtProjects:[] }, console, setTimeout(){ return 1; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array,
  localStorage:{ getItem(){ return null; }, setItem(){}, removeItem(){} }, navigator:{ onLine:true },
  escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(m){ toasts.push(String(m)); }, hasPermission(k){ return perms[k] !== false; }, logTimeEvent(){},
  showConfirm(m){ confirms.push(m); return Promise.resolve(true); },
  document:{ getElementById(id){ return nodes[id] || null; }, querySelectorAll(){ return []; }, querySelector(){ return null; }, addEventListener(){}, createElement(){ const e = el(); e.innerHTML=''; return e; }, head:el(), body:Object.assign(el(), { insertAdjacentHTML(w, h){ sb.__bodyHtml = h; } }) },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'me', full_name:'Me' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
const run = c => vm.runInContext(c, sb);

// ── the catalog switch ──
ok(run(`wtCatPhotoOn({ name:'x' })`) === true && run(`wtCatPhotoOn({ photo_tl:false })`) === false, 'missing = ON (Joe: default ON); off only when turned off');
ok(JSON.stringify(run(`wtCatPhotoPhases({})`)) === '["testing"]' && JSON.stringify(run(`wtCatPhotoPhases({ photo_tl:false })`)) === '[]', 'an item made from the type copies ["testing"] or []');
const wt = R('js/worktracking.js');
ok((wt.match(/photo_required_phases:\s*wtCatPhotoPhases\(ci\)/g) || []).length === 4, 'all four catalog item-making paths copy it (wizard, builder create, commercial counts, Add Items)');
ok(/photo_required_phases:item\.photo_required_phases\|\|\[\]/.test(wt), 'copy building keeps each item\'s own setting');
run(`DB.wtItemCatalog = [{ id:'c1', name:'IP Camera', category:'device', item_type:'camera', cable_count:1, cable_types:['Cat6'] }, { id:'c2', name:'Panel', category:'device', item_type:'panel', cable_count:0, photo_tl:false }]`);
const tbl = run('wtRenderCatalogTable()');
ok((tbl.match(/data-wt-cat-photo/g) || []).length === 1 && /📸 T&amp;L/.test(tbl), 'catalog list tags the types that need a photo (camera yes, panel no)');
nodes['wt-catitem-modal'] = { remove(){} };
run(`wtOpenCatalogItemForm('c1')`);
ok(/id="ci-photo-tl" checked/.test(sb.__bodyHtml) && /Photo required to complete Test &amp; Label/.test(sb.__bodyHtml), 'item form: "📸 Photo required to complete Test & Label", ticked for a type that has it');
run(`wtOpenCatalogItemForm('c2')`);
ok(/id="ci-photo-tl" (?!checked)/.test(sb.__bodyHtml), '… and unticked for a type that turned it off');
run(`wtOpenCatalogItemForm(null)`);
ok(/id="ci-photo-tl" checked/.test(sb.__bodyHtml), 'a new item type starts ON');

// ── field: one-tap opens the window; submit / mark all respect it ──
run(`WT.proj = { id:'p1' }; WT.data = { p1: { items:[
   { id:'i1', name:'IP Camera — Lobby', room_id:'r1', item_type:'camera', phases_required:['rough_in','devicing','testing'], photo_required_phases:['testing'] },
   { id:'i2', name:'Panel — Closet', room_id:'r1', item_type:'panel', phases_required:['rough_in','devicing','testing'], photo_required_phases:[] },
   { id:'i3', name:'IP Camera — Hall', room_id:'r1', item_type:'camera', phases_required:['rough_in','devicing','testing'], photo_required_phases:['testing'] } ],
   checkoffs:[], rooms:[{ id:'r1', room_number:'101' }], flags:[], reworks:[] } };
   wtOrderOn = function(){ return false; }; wtRenderFieldItems = function(){};`);
run('globalThis.__o = []; globalThis.__s = [];');
run(`openWTCheckoffModal = function(i, p){ __o.push(i + ':' + p); }; wtSaveCheckoff = function(pl){ __s.push(pl); return Promise.resolve(pl); };`);
ok(run('wtNeedsPhoto(WT.data.p1.items[0], "testing")') === true && run('wtNeedsPhoto(WT.data.p1.items[1], "testing")') === false && run('wtNeedsPhoto(WT.data.p1.items[0], "devicing")') === false, 'wtNeedsPhoto: only that item type, only Test & Label');
const btn = run(`wtBigPhaseButton(WT.data.p1.items[0], 'testing')`);
ok(/Tap to complete · 📸 photo needed/.test(btn), 'the big button says "📸 photo needed"');
ok(/>Tap to complete</.test(run(`wtBigPhaseButton(WT.data.p1.items[1], 'testing')`)), 'other items keep plain "Tap to complete"');
(async () => {
  await run(`wtQuickComplete('i1', 'testing')`);
  ok(run('__o.join()') === 'i1:testing' && run('__s.length') === 0, 'one tap on a photo item opens the check-off window instead of saving');
  await run(`wtQuickComplete('i2', 'testing')`);
  ok(run('__s.length') === 1 && run('__s[0].item_id') === 'i2', 'one tap on other items still completes in one tap');
  // submit with no photo
  nodes['wt-co-status'] = { value:'complete' }; nodes['wt-co-note'] = { value:'' };
  toasts = [];
  run(`_wtCheckoffItem = WT.data.p1.items[0]; _wtCheckoffPhase = 'testing'; _wtCheckoffPhotos = []; __s.length = 0;`);
  await run('wtSubmitCheckoff()');
  if (!toasts.some(t => /needs a photo/.test(t))) console.log('DEBUG toasts', toasts, run('__s.length'));
  ok(toasts.some(t => /needs a photo to finish Testing & Labeling — add one\./.test(t)) && run('__s.length') === 0, 'Submit with no photo → "This item needs a photo to finish Testing & Labeling — add one." and nothing saved');
  // mark all leaves photo items out and says so
  const items = run('WT.data.p1.items');
  ok(run(`wtUnitPendingItems(WT.data.p1.items, 'testing', true).map(function(i){ return i.id; }).join()`) === 'i2', 'Mark all only takes the items that don\'t need a photo');
  run(`WT.data.p1.items.push({ id:'i4', name:'Panel — B', room_id:'r1', item_type:'panel', phases_required:['rough_in','devicing','testing'], photo_required_phases:[] })`);
  const ub = run(`wtUnitDoneButtonHTML('r1', WT.data.p1.items, 'testing', { room_number:'101' })`);
  ok(/Mark all 2 /.test(ub) && /2 left out — need a photo, do them one by one/.test(ub), 'Mark all button: "Mark all 2" + "2 left out — need a photo, do them one by one"');
  ok(/data-wt-photo-needed/.test(wt) && /Add a photo to finish this step/.test(wt), 'the check-off window says to add a photo');

  // ── apply to open jobs ──
  run(`WT.data.p1.items[2].photo_required_phases = ['testing']`);
  sb._sb = { rpc(name, args){ rpcs.push({ name, args }); return Promise.resolve({ data:2, error:null }); } };
  toasts = []; confirms = [];
  await run(`wtOfferApplyPhotoRule('IP Camera', 'camera', false)`);
  ok(rpcs[0] && rpcs[0].name === 'wt_apply_photo_rule' && rpcs[0].args.p_on === false && rpcs[0].args.p_type === 'camera', 'switch turned off → asks, then runs wt_apply_photo_rule on the server');
  ok(JSON.stringify(run('WT.data.p1.items[0].photo_required_phases')) === '[]' && JSON.stringify(run('WT.data.p1.items[2].photo_required_phases')) === '[]' && toasts.some(t => /2 items on open jobs updated/.test(t)), 'items on this device follow, and it says how many changed');
  sb._sb = { rpc(){ return Promise.resolve({ data:null, error:null }); } }; toasts = [];
  await run(`wtOfferApplyPhotoRule('IP Camera', 'camera', true)`);
  ok(toasts.some(t => /Open jobs not updated/.test(t)), 'no answer from the server is "not updated", never "0 changed" (rule 235)');
  ok(/wt_apply_photo_rule:1/.test(R('js/auth.js')), 'an out-of-date app can\'t run it (write-RPC list)');
  ok(/if \(_was && _was\.on !== photoTl\) wtOfferApplyPhotoRule/.test(wt), 'only offered when the switch actually changed');

  // ── server ──
  if (require('fs').existsSync(require('path').join(__dirname, '..', 'migrations', 'r696-photo-before-test-label.sql'))) {   // rule 106: *.sql never ships, so CI's copy has none
  const sql = R('migrations/r696-photo-before-test-label.sql');
  ok(/photo_steps \? new\.phase/.test(sql) && /This item needs a photo to finish %/.test(sql) && /'Testing & Labeling'/.test(sql) && /finishing := moving and new\.status = 'complete'/.test(sql), 'server: finishing a step the item lists, with no photo, is refused');
  ok(/A fix needs a photo/.test(sql) && /works in order/.test(sql), 'server: the r694 rules are kept');
  ok(/create or replace function public\.wt_apply_photo_rule/.test(sql) && !/security definer/i.test(sql.slice(sql.indexOf('wt_apply_photo_rule'))) && /revoke all on function public\.wt_apply_photo_rule\(text, text, boolean\) from public, anon/.test(sql), 'server: apply function runs as the caller (row rules decide), not open to signed-out visitors');
  ok(/'\\%'/.test(sql) && /p\.status in \('active','paused'\)/.test(sql), 'server: name wildcards escaped; open jobs only');
  } else console.log('  (SQL file not in this copy — database checks skipped)');
  ok(/js\/worktracking\.js\?v=(r69[6-9]|r7\d\d)/.test(R('index.html')) && /js\/auth\.js\?v=(r69[6-9]|r7\d\d)/.test(R('index.html')) && /APP_BUILD = 'v9 · (r69[6-9]|r7\d\d)'/.test(R('index.html')) && /SHELL_VERSION = '(r69[6-9]|r7\d\d)'/.test(R('sw.js')), 'build r696: tokens, APP_BUILD, SHELL_VERSION');

  console.log(`\nwt_photo_tl_r696: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
