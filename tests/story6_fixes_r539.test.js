// r539 — Story 6 (DCC sells, TCSS installs) fixes. Runs the REAL helpers where it can.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const Q = R('js/quotes.js'), W = R('js/workorders.js'), N = R('js/notifrules.js'), QR = R('js/quoterevisions.js');
const SQLP = path.join(__dirname, '..', 'migrations/r539-story6-dcc-sells-tcss-installs.sql');
const SQL = fs.existsSync(SQLP) ? fs.readFileSync(SQLP, 'utf8') : null;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return null; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r539 Story 6 fixes ──');

// 1) the person who made the quote hears when the customer answers
const appr = N.slice(N.indexOf("name:'Quote — approved → office'"), N.indexOf("name:'Quote — approved → office'") + 400);
const chg  = N.slice(N.indexOf("name:'Quote — changes requested → office'"), N.indexOf("name:'Quote — changes requested → office'") + 700);
ok(/cat:'ctx', id:'owner_rec'/.test(appr), 'customer approves → the quote\'s creator is on the default rule');
ok(/cat:'ctx', id:'owner_rec'/.test(chg), 'customer asks for changes → the quote\'s creator is on the default rule');

// 2) approval link: staging link opens staging; the email names the quote's company
const cpl = grab(Q, 'copyPortalLink', 'async function ') || '';
ok(/PROBID_ENV === 'staging'\) portalUrl \+= '&env=staging'/.test(cpl), 'a link made on staging carries env=staging');
ok(/_brandFor\(q\)/.test(cpl) && !/var cname\s*=\s*DB\.settings\.cname/.test(cpl), 'the approval email names the quote\'s letterhead company (not always the main one)');

// 3) the job reads "Invoice Sent" only when the bill goes out
const mark = grab(Q, '_invMarkWOSent');
ok(!!mark, '_invMarkWOSent exists');
if (mark) {
  const ctx = { DB:{}, Math, String };
  vm.createContext(ctx);
  vm.runInContext(mark + `
    function _getWOStatusDef(s){ return { open: !(s === 'Invoiced' || s === 'Closed') }; }
    function setWOStatus(wo, s){ wo.status = s; }`, ctx);
  ctx.DB = { workOrders:[ { id:'w1', status:'Scheduled' }, { id:'w2', status:'Closed' } ] };
  vm.runInContext("_invMarkWOSent({ id:'i1', num:'INV-1', woId:'w1' })", ctx);
  ok(ctx.DB.workOrders[0].status === 'Invoiced' && ctx.DB.workOrders[0].invoiceNum === 'INV-1', 'sending the invoice marks an open job Invoice Sent and links the invoice');
  vm.runInContext("_invMarkWOSent({ id:'i2', woId:'w2' })", ctx);
  ok(ctx.DB.workOrders[1].status === 'Closed', 'an already-closed job is left alone');
  vm.runInContext("_invMarkWOSent({ id:'i3', woId:'nope' })", ctx);
  ok(true, 'no matching job → nothing happens (no error)');
}
const mk = W.slice(W.indexOf("r539 (Story 6): making the DRAFT"), W.indexOf("r539 (Story 6): making the DRAFT") + 600);
ok(mk.length > 0 && !/setWOStatus\(wo, 'Invoiced', \{noSave:true, noPush:true\}\);/.test(W), 'making a draft invoice from a work order no longer closes the work order');
const sfe = grab(Q, '_invSaveFromEditor', 'async function ') || grab(Q, '_invSaveFromEditor') || '';
ok(/if \(mode === 'print' && typeof _invMarkWOSent === 'function'\) _invMarkWOSent\(invData, job(, 'print')?\)/.test(sfe), 'Print (sent) marks the job; Save (draft) does not');
ok(/_invMarkWOSent\(inv2(, null, 'email')?\)/.test(Q), 'emailing the invoice marks the job');

// 4) the open work order window shows the status the save stored
ok(/_stEl\.value !== status\) _stEl\.value = status/.test(W), 'after Save, the open window\'s status matches what was saved (no stale NEW)');

// r540: the revision chip / job line retries when the quote's revisions weren't loaded yet (first open after start)
const rc = grab(QR, 'qrRenderChip', 'async function ') || '';
ok(/_chipRetry\.n\+\+ < 5/.test(rc) && /setTimeout\(function\(\)\{ var e = _editorQuote\(\); if \(e && e\.id === _chipRetry\.id\) qrRenderChip\(\)/.test(rc), 'chip + job line try again (same quote, up to 5 times) when the revisions were not loaded yet');
ok(!/This marks the work order as invoiced and locks it/.test(W) && /stays open until the invoice is printed or emailed/.test(W), 'the create-invoice question says the job stays open until the invoice goes out');

// 5) the seller sees the job's status on the quote
const jl = grab(QR, 'qrRenderJobLine', 'async function ');
ok(!!jl && /rpc\('quote_job_status'/.test(jl), 'quote screen asks the server for the job status');
if (jl) {
  const el = { innerHTML:'' };
  const ctx = { document:{ getElementById: id => id === 'qq-job-line' ? el : null }, Date, String,
    _esc: s => String(s), _sb:{ rpc: async (n, a) => ({ data:[{ wo_number:'WO-9', status:'Scheduled', scheduled_date:'2026-12-18', date_closed:null }] }) } };
  vm.createContext(ctx); vm.runInContext(jl, ctx);
  vm.runInContext("qrRenderJobLine('589b7b5e-b427-47eb-ac10-236aafd587cc')", ctx).then(() => {
    ok(/Job WO-9 · Scheduled · scheduled Dec 18/.test(el.innerHTML), 'shows "Job WO-9 · Scheduled · scheduled Dec 18"');
    finish();
  });
} else finish();

function finish(){
  // 6) database (only where the .sql ships)
  if (SQL) {
    const cust = SQL.slice(SQL.indexOf('alter policy company_scope on public.customers'), SQL.indexOf('alter policy company_scope on public.contacts'));
    ok(/using \(/.test(cust) && /app_my_wo_customer_ids/.test(cust) && !/with check/i.test(cust), 'customers: techs READ the customer of their own job; writes untouched');
    ok(/qjs: read if quote readable/.test(SQL) && /exists \(select 1 from public\.quotes q/.test(SQL), 'job-status rows follow the normal quote read rules');
    ok(/security invoker/.test(SQL.slice(SQL.indexOf('function public.quote_job_status('))), 'the lookup runs as the person (cannot see other companies\' jobs)');
    ok(/revoke all on public\.quote_job_status_t from anon/.test(SQL) && /revoke insert, update, delete/.test(SQL), 'nobody can write the status copy; anon cannot read it');
  } else console.log('  · SQL file not shipped here — database checks skipped');
  console.log(`  ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}
