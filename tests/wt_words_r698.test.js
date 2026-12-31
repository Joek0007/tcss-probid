// r698 — Batch E: each company names its own work steps and status words (claude/MAP-r698-batch-e-your-words-2026-12-29.md)
// Joe 12/27 walkthrough #14. Runs the REAL worktracking.js + wtreport.js in a sandbox; static checks for the SQL.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r698 Work Tracking: your own words for steps and statuses');

const el = () => ({ style:{}, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }, addEventListener(){}, appendChild(){}, setAttribute(){}, querySelectorAll(){ return []; }, querySelector(){ return null; }, remove(){} });
const nodes = {}, store = {};
let toasts = [], rpcs = [], serverJson = {};
const sb = { DB:{ settings:{}, workOrders:[], team:[], wtProjects:[] }, console, setTimeout(f){ return 1; }, clearTimeout(){}, setInterval(){ return 1; }, clearInterval(){}, JSON, Math, Date, Promise, Object, Array, String,
  localStorage:{ getItem(k){ return store[k] || null; }, setItem(k, v){ store[k] = v; }, removeItem(k){ delete store[k]; } }, navigator:{ onLine:true },
  escHtml: s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  saveDB(){}, showToast(m){ toasts.push(String(m)); }, hasPermission(){ return true; }, logTimeEvent(){},
  showConfirm(){ return Promise.resolve(true); },
  document:{ getElementById(id){ return nodes[id] || null; }, querySelectorAll(){ return []; }, querySelector(q){ return q === '[data-wt-words]' && nodes['wt-word-done'] ? {} : null; }, addEventListener(){}, createElement(){ const e = el(); e.innerHTML=''; return e; }, head:el(), body:Object.assign(el(), { appendChild(){} }) },
  fetch: () => Promise.resolve({ ok:false }), _currentUser:{ id:'u1', full_name:'Test Owner' } };
sb.window = sb; sb.self = sb; sb.addEventListener = () => {};
vm.createContext(sb);
vm.runInContext(R('js/worktracking.js'), sb, { filename:'worktracking.js' });
vm.runInContext(R('js/wtreport.js'), sb, { filename:'wtreport.js' });
const run = c => vm.runInContext(c, sb);

// ── standard words when nothing is saved ──
ok(run(`wtWord('todo')`) === 'Tap to complete' && run(`wtWord('done')`) === 'Done' && run(`wtWord('confirmed')`) === 'Confirmed', 'standard status words');
ok(run(`wtWordMid('done')`) === 'done' && run(`wtWordMid('confirmed')`) === 'confirmed', 'mid-sentence = lower-case standard word');
ok(run(`wtPhaseLabel('devicing')`) === 'Devicing & Terminating' && run(`WT_PHASE_LABELS.devicing`) === 'Device & Term', 'standard step names (full + Field View button)');
ok(run(`WT_PHASES_ALL.find(function(p){return p.id==='testing';}).short`) === 'T&L', 'standard short code kept');

// ── a company renames ──
run(`DB.settings.wtWords = { rough_in:'Pull', devicing:'  Trim out ', testing:'Test & tag', todo:'Tap when done', done:'Complete', confirmed:'QC passed' }; wtApplyWords();`);
ok(run(`wtPhaseLabel('rough_in')`) === 'Pull' && run(`wtPhaseLabel('devicing')`) === 'Trim out', 'step names follow the setting (trimmed)');
ok(run(`WT_PHASE_LABELS.testing`) === 'Test & tag' && run(`WT_PHASES_ALL.find(function(p){return p.id==='testing';}).short`) === 'Test & tag', 'Field View button + short name follow');
ok(run(`WT_PHASES.map(function(p){return p.label;}).join('|')`) === 'Pull|Trim out|Test & tag', 'the step list every screen reads follows');
ok(run(`wtWordMid('done')`) === 'Complete', 'renamed word used as typed mid-sentence');
ok(run(`wtPhaseLabel('rough_in_verify')`) === 'Rough-In Verification', 'retired verify steps untouched');
// settings arriving as a string (older copies) still work
run(`DB.settings.wtWords = JSON.stringify({ done:'Finished' }); wtApplyWords();`);
ok(run(`wtWord('done')`) === 'Finished' && run(`wtPhaseLabel('rough_in')`) === 'Rough-In', 'string form read; unrenamed step falls back to the standard word');
run(`DB.settings.wtWords = { done:'   ' }; wtApplyWords();`);
ok(run(`wtWord('done')`) === 'Done', 'blank = standard word');
run(`DB.settings.wtWords = ['x']; wtApplyWords();`);
ok(run(`wtWord('done')`) === 'Done', 'junk setting ignored');

// ── the field buttons use the words (rendered by the real code) ──
run(`DB.settings.wtWords = { todo:'Tap when done', done:'Complete', confirmed:'QC passed', testing:'Test & tag' }; wtApplyWords();
WT.proj = { id:'p1', name:'Job', work_order_id:'wo-1' };
WT.data = { p1: { buildings:[], floors:[], rooms:[{ id:'r1', room_number:'302' }], items:[{ id:'i1', room_id:'r1', name:'Outlet', phases_required:['rough_in','devicing','testing'] }], checkoffs:[], flags:[], reworks:[], handouts:[] } };
wtConfirmOn = function(){ return true; }; wtOrderOn = function(){ return false; };`);
const src = R('js/worktracking.js');
ok(/escHtml\(wtWord\('todo'\)\)\+' · 📸 photo needed' : escHtml\(wtWord\('todo'\)\)\)/.test(src), 'pale button says the company\'s "Tap to complete" (photo variant too)');
ok(/'✓ '\+escHtml\(wtWord\('done'\)\)\+' · '\+escHtml\(wtWord\('confirmed'\)\)\+'<\/div>'/.test(src), 'confirmed button = "<done> · <confirmed>"');
ok((src.match(/&#x2714; '\+escHtml\(wtWord\('done'\)\)/g) || []).length === 2, 'both dark Done buttons use the word');
ok(/✅ '\+escHtml\(wtWord\('done'\)\)\+'<\/span>/.test(src) && /rDone\+'\/'\+rCount\.length\+' '\+escHtml\(wtWordMid\('done'\)\)/.test(src), 'unit badge + "0/6 done" count');
ok(/' of ' \+ st\.steps \+ ' ' \+ escHtml\(wtWordMid\('done'\)\)/.test(src) && /<span class="wt-sq-key all"><\/span>'\+escHtml\(wtWord\('done'\)\)/.test(src), 'Rooms board key + square read-out');
ok(/escHtml\(ph\.short\|\|phId\)\+' '\+escHtml\(wtWordMid\('done'\)\)\+' in '/.test(src), '"Mark all 5 … done in 302"');
ok(/escHtml\(wtWord\('confirmed'\)\)\+' today'/.test(src) && /escHtml\(wtWord\('confirmed'\)\)\+' since your last look/.test(src) && /'✅ '\+escHtml\(wtWord\('confirmed'\)\)\+' by '/.test(src), 'Confirm screen + check-off window headings');
ok(/\(wtConfirmOn\(\) \? wtWordMid\('confirmed'\) : wtWordMid\('done'\)\)/.test(src), 'work-in-order message uses the words');
ok(run(`wtOrderBlockMsg({ label: wtPhaseLabel('rough_in') })`) === 'Rough-In has to be QC passed first on this item — this job works in order.', 'order message renders with the words');
ok(!/Test &amp; Label|for Test & Label on|'Device & Terminate waits/.test(src), 'no step names typed out by hand left (catalog switch, apply question, rules text)');
ok(/wtApplyWords\(\);   \/\/ r698: the company's own step names/.test(src) && /wtApplyWords\(\);   \/\/ r698: once at load/.test(src), 'words applied at load and on every Work Tracking redraw');
ok(/if \(typeof wtApplyWords === 'function'\) wtApplyWords\(\);/.test(R('js/workorders.js')), 'work order\'s Work Tracking tab applies them too');

// ── the Rules window: form, preview, save + read back ──
const html = run('wtWordsFormHTML()');
ok(['rough_in','devicing','testing','todo','done','confirmed'].every(k => html.includes('id="wt-word-' + k + '"')), 'six boxes');
ok(/placeholder="Tap to complete"/.test(html) && /maxlength="24"/.test(html) && /Use the standard words/.test(html), 'standard word shown as the hint, 24-char limit, reset link');
['rough_in','devicing','testing','todo','done','confirmed'].forEach(k => { nodes['wt-word-' + k] = { value:'' }; });
nodes['wt-word-done'].value = ' Complete '; nodes['wt-word-confirmed'].value = 'QC passed'; nodes['wt-word-testing'].value = 'x'.repeat(40);
const f = run('_wtWordsFromForm()');
ok(f.done === 'Complete' && f.confirmed === 'QC passed' && !('todo' in f) && f.testing.length === 24, 'form → only filled words, trimmed, cut to 24');
nodes['wt-words-preview'] = { innerHTML:'' };
run('wtWordsPreview()');
ok(/wt-btn-todo[^>]*>Tap to complete</.test(nodes['wt-words-preview'].innerHTML) && /wt-btn-waiting[^>]*>&#x2714; Complete · Pat /.test(nodes['wt-words-preview'].innerHTML) && /wt-btn-confirmed[^>]*>✓ Complete · QC passed</.test(nodes['wt-words-preview'].innerHTML), 'preview: pale / dashed / solid with the typed words');
run('wtWordsReset()');
ok(nodes['wt-word-done'].value === '' && nodes['wt-word-confirmed'].value === '', 'reset clears every box');

// save: sends wtWords with the two rules; refuses when the server kept old words
nodes['wt-rule-confirm'] = { checked:true }; nodes['wt-rule-order'] = { checked:false }; nodes['wt-word-done'].value = 'Complete';
sb.window.__settingsBaseline = {};
sb._sb = { rpc(n, a){ rpcs.push({ n, a }); serverJson = { wtConfirmRequired:true, wtPhaseOrder:false, wtWords: a.p_sets.find(s => s.path[0] === 'wtWords').value }; return Promise.resolve({ error:null }); },
  from(){ return { select(){ return { eq(){ return { maybeSingle(){ return Promise.resolve({ data:{ settings_json: serverJson } }); } }; } }; } }; } };
run('wtRenderCurrentView = function(){};');
(async () => {
  await run('wtSaveRules()');
  const call = rpcs[0];
  ok(call && call.n === 'merge_company_settings_paths' && call.a.p_sets.some(s => s.path[0] === 'wtWords' && s.value.done === 'Complete'), 'saved with the rules in one server call');
  ok(run('wtWord("done")') === 'Complete' && sb.window.__settingsBaseline.wtWords && sb.window.__settingsBaseline.wtWords.done === 'Complete', 'this session uses the new words at once (and the no-clobber baseline knows)');
  ok(toasts.some(t => /Rules saved for everyone/.test(t)), 'says saved');
  // server keeps the old words → told plainly
  toasts = []; rpcs = []; nodes['wt-word-done'].value = 'Ready';
  sb._sb.rpc = (n, a) => { rpcs.push({ n, a }); serverJson = { wtConfirmRequired:true, wtPhaseOrder:false, wtWords:{ done:'Complete' } }; return Promise.resolve({ error:null }); };
  await run('wtSaveRules()');
  ok(toasts.some(t => /Not saved — the server kept the old words/.test(t)), 'server kept the old words → "Not saved"');
  // no right → server refusal shown in plain words
  toasts = [];
  sb._sb.rpc = () => Promise.resolve({ error:{ message:'settings_not_allowed: wtWords' } });
  await run('wtSaveRules()');
  ok(toasts.some(t => /your login can't change the Work Tracking rules/.test(t)), 'server refusal shown plainly');

  // ── progress report: step names + the fixed square key ──
  const rp = R('js/wtreport.js');
  ok(!/'RI verified'|'Final verified'/.test(rp) && /\['Not started'\]\.concat\(/.test(rp), 'report square key = Not started + the steps (stale verify colours gone)');
  ok(/var C = \['#e2e6ec', '#e65100', '#1565c0', '#2e7d32'\]/.test(rp), 'square colours: one per level, green = all done');
  ok(/function wtReportData\(proj, d, opts\) \{\n  if \(typeof wtApplyWords === 'function'\) wtApplyWords\(\);/.test(rp), 'report applies the words first');

  // ── server file ──
  if (require('fs').existsSync(require('path').join(__dirname, '..', 'migrations', 'r698-your-words.sql'))) {   // rule 106: *.sql never ships, so CI's copy has none
  const sql = R('migrations/r698-your-words.sql');
  ok(/create or replace function public\.app_wt_word\(p_key text, p_default text\)[\s\S]*security invoker[\s\S]*left\(btrim\(coalesce\(\(select cs\.settings_json -> 'wtWords' ->> p_key/.test(sql), 'app_wt_word reads the same setting, trims, caps');
  ok(/revoke all on function public\.app_wt_word\(text, text\) from public, anon;/.test(sql), 'not open to anon');
  ok(/'wtStandardsJSON','wtConfirmRequired','wtPhaseOrder','wtWords'\) then return co or public\.app_perm_or_default\('wt\.create'/.test(sql), 'allow-list: same people as the rules');
  ok((sql.match(/app_wt_word\('/g) || []).length >= 9, 'bell + photo refusal + order refusal use the words');
  ok(!/then 'Device & Terminate' end/.test(sql) && /raise exception 'A fix needs a photo — add one, then resubmit\.'/.test(sql) && /r696: a step the item lists/.test(sql), 'rules otherwise unchanged (prod text kept)');
  ok(/^begin;/m.test(sql) && /^commit;/m.test(sql) && /as word_fn/.test(sql), 'one transaction + a check query');
  } else console.log('  (SQL file not in this copy — database checks skipped)');

  // ── build ──
  const idx = R('index.html'), sw = R('sw.js');
  ok(/worktracking\.js\?v=r(69[8-9]|7\d\d)/.test(idx) && /wtreport\.js\?v=r(69[8-9]|7\d\d)/.test(idx) && /workorders\.js\?v=r(69[8-9]|7\d\d)/.test(idx) && /APP_BUILD = 'v9 · r(69[8-9]|7\d\d)'/.test(idx) && /SHELL_VERSION = 'r(69[8-9]|7\d\d)'/.test(sw), 'build r698 bumped (3 files)');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
