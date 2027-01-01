// r719 — quote saves send only the boxes this person changed (three-way merge), a conflict asks Keep mine / Use theirs,
// a refused save is reported (never "Saved"), a deliberate clear is allowed only from the editor, and the proposal phone
// follows the company setting. Runs the REAL code: js/recmerge.js and the quote-merge block of js/auth.js against an
// in-memory stand-in for the server (with the server's wipe guard and "who changed it" stamp).
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r719 quote save merge ──');

const auth = R('js/auth.js'), quotes = R('js/quotes.js'), reports = R('js/reports.js'), html = R('index.html'), rmSrc = R('js/recmerge.js');
function grab(src, re){ const m = src.match(re); return m ? m[0] : ''; }

// ---------- the server stand-in ----------
const CLEARABLE_GUARD = ['quote_number','customer_name','sales_rep_name','job_name','contact_name','contact_id','contact_title','phone','email',
  'site_address','site_city','site_state','site_zip','quote_type','environment','scope_notes','internal_notes','quote_terms','lump_sum_label','permit_data'];
function makeServer(){
  const S = { rows: {}, items: {}, who: 'Server', log: [], refuse: false };
  function clone(x){ return JSON.parse(JSON.stringify(x)); }
  function full(id){ const r = S.rows[id]; if (!r) return null; const o = clone(r); o.quote_line_items = clone(S.items[id] || []).map((li, i) => Object.assign({ id: 'li' + i }, li)); return o; }
  function q(table){
    const st = { table, op: 'select', id: null, payload: null };
    const api = {
      select(){ return api; },
      eq(col, v){ st.id = v; if (st.op === 'update') return api; return api; },
      maybeSingle(){ return Promise.resolve({ data: full(st.id), error: null }); },
      update(p){ st.op = 'update'; st.payload = p; return api; },
      upsert(row){ S.log.push({ op: 'upsert', row: clone(row) }); const r = clone(row); r.updated_by_name = S.who; S.rows[row.id] = r; return Promise.resolve({ error: null }); },
      then(res, rej){
        if (st.op === 'update') {
          S.log.push({ op: 'update', payload: clone(st.payload) });
          if (S.refuse) return Promise.resolve({ data: [], error: null }).then(res, rej);
          const old = S.rows[st.id], nw = Object.assign(clone(old), clone(st.payload));
          const c = st.payload.clear_fields || [];
          CLEARABLE_GUARD.forEach(k => { if (c.indexOf(k) < 0 && old[k] != null && String(old[k]).trim() !== '' && (nw[k] == null || String(nw[k]).trim() === '')) nw[k] = old[k]; });
          if (c.indexOf('valid_until') < 0 && old.valid_until != null && nw.valid_until == null) nw.valid_until = old.valid_until;
          delete nw.clear_fields; nw.updated_by_name = S.who;
          S.rows[st.id] = nw;
          return Promise.resolve({ data: [{ id: st.id }], error: null }).then(res, rej);
        }
        return Promise.resolve({ data: null, error: null }).then(res, rej);
      }
    };
    return api;
  }
  S.sb = { from: q, rpc(name, args){ S.log.push({ op: 'rpc', name, args: clone(args) }); S.items[args.p_quote_id] = clone(args.p_items); return Promise.resolve({ error: null }); } };
  return S;
}

// ---------- load the real code ----------
const block = grab(auth, /\/\/ r719 \(2026-12-31\): QUOTE SAVES SEND ONLY WHAT CHANGED[\s\S]*?\n  return \{ ok:true, sent: sendKeys, theirs: labels, who: who \};\n\}/);
const extras = grab(auth, /function _quoteExtras\(q\)\{[\s\S]*?\n\}/) + '\n' + grab(auth, /function _applyQuoteExtras\(target, row\)\{[\s\S]*?\n  return target;\n\}/);
ok('the merge block, the row builder and the server mapper are found in auth.js', block.length > 3000 && /function _quoteRowFor/.test(block) && /function _quoteFromCloudRow/.test(block));
function makeCtx(S, askAnswer){
  const ctx = { console, window: {}, document: { getElementById(){ return null; }, body: { insertAdjacentHTML(){} }, addEventListener(){}, removeEventListener(){} },
    DB: { quotes: [] }, _currentUser: { id: 'u1' }, _sb: S.sb, getTodayISO: () => '2026-12-31', coStamp(){}, _officeMarkSynced(){}, asked: [] };
  vm.createContext(ctx);
  vm.runInContext(rmSrc, ctx);
  vm.runInContext(extras + '\n' + block + '\n;this._quoteMergePush=_quoteMergePush;this._quoteFlat=_quoteFlat;this._quoteFromCloudRow=_quoteFromCloudRow;this._quoteSetBase=_quoteSetBase;this._quoteRowFor=_quoteRowFor;', ctx);
  ctx.RM.ask = function(rows, who){ ctx.asked.push({ rows, who }); return Promise.resolve(typeof askAnswer === 'function' ? askAnswer(rows) : askAnswer); };
  return ctx;
}
function seedQuote(){
  return { id: 'Q1', num: 'Q-2049', cn: 'TEST A', jn: 'ZZ approval test', pt: 'Due on Receipt', status: 'draft', dt: '2026-12-30', vu: '2027-01-29',
    contactName: 'A Contact', intNotes: 'office note', notes: '<p>scope</p>', total: 100, laborSell: 0, materialSell: 100, totalMaterialCost: 80,
    items: [{ desc: 'Camera', cat: 'Security', qty: 1, unit: 'ea', mc: 80, lh: 0 }], createdBy: 'u0' };
}
// Each "person" has their own device: their copy of the quote + the base their device saw.
async function setup(){
  const S = makeServer();
  const seed = makeCtx(S, null);
  await seed._quoteMergePush(JSON.parse(JSON.stringify(seedQuote())), 'Q1', {});   // creates the quote on the server
  S.log.length = 0;
  function person(name, answer){
    const c = makeCtx(S, answer);
    const row = JSON.parse(JSON.stringify(S.rows.Q1)); row.quote_line_items = JSON.parse(JSON.stringify(S.items.Q1));
    const q = c._quoteFromCloudRow(row);
    c._quoteSetBase(q, true);
    c.me = q; c.name = name;
    c.save = async (opts) => { S.who = name; return c._quoteMergePush(c.me, 'Q1', opts || {}); };
    return c;
  }
  return { S, person };
}

(async function(){
  // 1) the Q-2049 case: different boxes → both stick
  { const { S, person } = await setup(); const owner = person('Test Owner'), office = person('Test Office');
    owner.me.jn = 'ZZ approval test OWNER'; const r1 = await owner.save({ interactive: true });
    office.me.pt = 'Net 30'; const r2 = await office.save({ interactive: true });
    ok('Q-2049 case: owner\'s job name and office\'s payment terms BOTH stay on the server', r1.ok && r2.ok && S.rows.Q1.job_name === 'ZZ approval test OWNER' && S.rows.Q1.payment_terms === 'Net 30');
    const up = S.log.filter(l => l.op === 'update');
    ok('each save sent only the box that person changed', up.length === 2 && JSON.stringify(Object.keys(up[0].payload)) === '["job_name"]' && JSON.stringify(Object.keys(up[1].payload)) === '["payment_terms"]');
    ok('no whole-row overwrite (no upsert) once the quote exists', !S.log.some(l => l.op === 'upsert'));
    ok('the second saver is told whose change was kept, by name', JSON.stringify(r2.theirs) === '["Job Name"]' && r2.who === 'Test Owner');
    ok('nobody was asked anything (no conflict)', owner.asked.length === 0 && office.asked.length === 0);
  }
  // 2) same box, background save → nothing sent
  { const { S, person } = await setup(); const a = person('Test Owner'), b = person('Test Office');
    a.me.jn = 'Owner name'; await a.save({ interactive: true });
    b.me.jn = 'Office name'; const r = await b.save({ background: true });
    ok('same box, background save: nothing sent, server keeps the first change', !r.ok && r.conflict === 'skipped' && S.rows.Q1.job_name === 'Owner name' && S.log.filter(l => l.op === 'update').length === 1);
  }
  // 3) same box, editor save → window; Keep mine / Use theirs / Cancel
  { const { S, person } = await setup(); const a = person('Test Owner'), b = person('Test Office', rows => ({ [rows[0].key]: 'mine' }));
    a.me.jn = 'Owner name'; a.me.pt = 'Net 15'; await a.save({ interactive: true });
    b.me.jn = 'Office name'; b.me.vu = '2027-02-15'; const r = await b.save({ interactive: true });
    ok('same box, editor save: the window opens once, names the other person and the box', b.asked.length === 1 && b.asked[0].who === 'Test Owner' && b.asked[0].rows.length === 1 && b.asked[0].rows[0].label === 'Job Name' && b.asked[0].rows[0].mine === 'Office name' && b.asked[0].rows[0].theirs === 'Owner name');
    ok('"Keep mine" → my value saved, their other change (payment terms) kept, my other change saved', r.ok && S.rows.Q1.job_name === 'Office name' && S.rows.Q1.payment_terms === 'Net 15' && S.rows.Q1.valid_until === '2027-02-15');
  }
  { const { S, person } = await setup(); const a = person('Test Owner'), b = person('Test Office', rows => ({ [rows[0].key]: 'theirs' }));
    a.me.jn = 'Owner name'; await a.save({ interactive: true });
    b.me.jn = 'Office name'; b.me.pt = 'Net 45'; const r = await b.save({ interactive: true });
    ok('"Use theirs" → their value stays, my other change still saved', r.ok && S.rows.Q1.job_name === 'Owner name' && S.rows.Q1.payment_terms === 'Net 45' && r.theirs.indexOf('Job Name') >= 0);
  }
  { const { S, person } = await setup(); const a = person('Test Owner'), b = person('Test Office', null);
    a.me.jn = 'Owner name'; await a.save({ interactive: true }); const n = S.log.length;
    b.me.jn = 'Office name'; b.me.pt = 'Net 45'; const r = await b.save({ interactive: true });
    ok('Cancel → nothing at all is sent, the result says cancelled', !r.ok && r.conflict === 'cancelled' && S.log.length === n && S.rows.Q1.payment_terms === 'Due on Receipt');
  }
  // 4) line items + totals are one box
  { const { S, person } = await setup(); const a = person('Test Owner'), b = person('Test Office');
    a.me.items.push({ desc: 'NVR', cat: 'Security', qty: 1, unit: 'ea', mc: 300, lh: 2 }); a.me.total = 500; await a.save({ interactive: true });
    b.me.cn = 'TEST A'; b.me.jn = 'Office job'; const r = await b.save({ interactive: true });
    ok('only one side changed items: the other side\'s save leaves items and totals alone', r.ok && S.items.Q1.length === 2 && Number(S.rows.Q1.total_sell) === 500 && S.rows.Q1.job_name === 'Office job' && r.theirs.indexOf('Line items and pricing') >= 0);
  }
  { const { S, person } = await setup(); const a = person('Test Owner'), b = person('Test Office', rows => ({ pricing: 'theirs' }));
    a.me.items.push({ desc: 'NVR', cat: 'Security', qty: 1, unit: 'ea', mc: 300, lh: 2 }); a.me.total = 500; await a.save({ interactive: true });
    b.me.items[0].qty = 3; b.me.total = 300; b.me.taxRate = 7; const r = await b.save({ interactive: true });
    ok('both changed pricing: ONE "Line items and pricing" choice (not a row per number)', b.asked.length === 1 && b.asked[0].rows.length === 1 && b.asked[0].rows[0].key === 'pricing' && /\$500\.00 total, 2 lines/.test(b.asked[0].rows[0].theirs) && /\$300\.00 total, 1 line/.test(b.asked[0].rows[0].mine));
    ok('"Use theirs" on pricing keeps their items AND their totals together (no mixed tax rate)', r.ok && S.items.Q1.length === 2 && Number(S.rows.Q1.total_sell) === 500 && Number(S.rows.Q1.tax_rate || 0) === 0);
  }
  // 5) deliberate clears
  { const { S, person } = await setup(); const a = person('Test Owner');
    a.me.intNotes = ''; const r = await a.save({ interactive: true });
    const p = S.log.filter(l => l.op === 'update')[0].payload;
    ok('editor clear of Internal Notes: sent with clear_fields, and the server lets it through', r.ok && JSON.stringify(p.clear_fields) === '["internal_notes"]' && S.rows.Q1.internal_notes == null);
  }
  { const { S, person } = await setup(); const a = person('Test Owner');
    a.me.intNotes = ''; const r = await a.save({ background: true });
    const p = S.log.filter(l => l.op === 'update')[0].payload;
    ok('a background save never names a clear, so the wipe guard still protects the box', r.ok && !p.clear_fields && S.rows.Q1.internal_notes === 'office note');
  }
  // 6) refusal is reported
  { const { S, person } = await setup(); const a = person('Test Office'); S.refuse = true;
    a.me.jn = 'not allowed'; const r = await a.save({ interactive: true });
    ok('a refused save comes back as not ok with a reason (never "Saved")', !r.ok && !r.conflict && /not allowed/.test(r.error));
  }
  // 7) nothing changed → nothing sent
  { const { S, person } = await setup(); const a = person('Test Owner'); const r = await a.save({ background: true });
    ok('nothing changed → no request that writes', r.ok && !S.log.some(l => l.op === 'update' || l.op === 'rpc' || l.op === 'upsert'));
  }
  // 8) a background save of a priced quote with no items never wipes the items (SF-7)
  { const { S, person } = await setup(); const a = person('Test Owner'); a.me.items = []; a.me.jn = 'x';
    const r = await a.save({ background: true });
    ok('SF-7 kept: background save with an empty item list does not touch the items', r.ok && S.items.Q1.length === 1 && !S.log.some(l => l.op === 'rpc'));
  }
  // 9) a new quote is inserted whole
  { const S = makeServer(); const c = makeCtx(S, null); const r = await c._quoteMergePush(seedQuote(), 'Q1', { interactive: true });
    ok('a new quote is inserted whole, with its items', r.ok && r.inserted && S.log[0].op === 'upsert' && S.items.Q1.length === 1);
  }

  // ---------- wiring ----------
  ok('every quote push goes through the merge (editor, background sweep)', /var res = await _quoteMergePush\(q, qId, opts \|\| \{\}\);/.test(auth) && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth));
  ok('the old whole-row upsert is gone from the background sweep', !/var _qUp = await _sb\.from\('quotes'\)\.upsert\(/.test(auth));
  ok('the pull uses the same mapper and records the base (not over an open editor)', /var cloudQuotes = quotes\.map\(_quoteFromCloudRow\);/.test(auth) && /_quoteSetBase\(cq, false\)/.test(auth));
  ok('opening a quote pins its base; clearing the editor unpins', /RM\.pin\('quotes', q\.id\)/.test(reports) && /RM\.unpin\('quotes'\)/.test(reports));
  ok('the editor save waits for the server and shows a refusal in red (NOT SAVED), never "Saved"', /_pushQuoteToCloud\(q, \{ interactive: true \}\)/.test(quotes) && /setQQDirty\(true, 'NOT SAVED — ' \+ _why\)/.test(quotes) && /qqShowSaveRefused\(q\.num, _why\)/.test(quotes));
  ok('offline is not called a refusal (saved on this device, sent later)', /saved on this device — it will be sent when you are back online/.test(quotes));
  ok('recmerge.js loads before the quote code', html.indexOf('js/recmerge.js?v=') > 0 && html.indexOf('js/recmerge.js?v=') < html.indexOf('js/quotes.js?v='));

  // ---------- RM.norm: same value, different spelling ----------
  const c0 = makeCtx(makeServer(), null);
  ok('values compare by meaning (35 = "35", "" = null, key order ignored)', c0.RM.eq(35, '35') && c0.RM.eq('', null) && c0.RM.eq({ a: 1, b: 2 }, { b: 2, a: 1 }) && !c0.RM.eq('a', 'b'));

  // ---------- phone on proposals ----------
  ok('Settings → Quoting has the Phone on proposals choice (4 options) and it is saved with the main settings', /id="quote-phone-card"/.test(html) && (html.match(/<select id="s-quote-phone"[\s\S]*?<\/select>/) || [''])[0].split('<option').length - 1 === 4 && /'s-quote-phone'/.test(R('js/settingsave.js')) && /quotePhoneMode: gv\('s-quote-phone'\)/.test(R('js/worktracking.js')));
  ok('the card sits inside the Quoting tab, not Company', (() => { const a = html.indexOf('<div class="ms-section" id="ms-quoting">'), b = html.indexOf('id="quote-phone-card"'), e = html.indexOf('<!-- end ms-section quoting -->'); return a > 0 && b > a && b < e; })());
  ok('Team has an office phone box; the old box is labelled mobile (text alerts)', /id="m-tmoph"/.test(html) && /Mobile phone <span[^>]*>\(text alerts\)/.test(html) && /officePhone: gv\('m-tmoph'\)/.test(quotes));
  ok('office phone round-trips (pulled, pushed omit-on-absent, in the team columns)', /office_phone: tm\.officePhone \|\| null/.test(auth) && /officePhone: m\.office_phone \|\| ''/.test(auth) && /TEAM_COLS = '[^']*office_phone/.test(R('js/core.js')));

  // ---------- r720 follow-ups found in the r719 live check ----------
  ok('r720: the Team editor\'s own save sends the office phone (it was only in the background sweep)', /office_phone: data\.officePhone \|\| null/.test(quotes));
  ok('r720: the server copy keeps the Created Date (local day from created_at), and a merge keeps the local one', /createdDate: q\.created_at \?/.test(auth) && /if \(keep\.createdDate\) merged\.createdDate = keep\.createdDate;/.test(auth));
  ok('r720: the conflict window\'s choices sit left-aligned next to their text', (rmSrc.match(/style="width:auto;flex:0 0 auto;margin-top:3px"/g) || []).length === 2);
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
