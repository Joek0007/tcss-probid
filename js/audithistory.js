// ============================================================
// r721 — Record history + company Audit screen helpers
// The database records every change on the main records (fn_audit_row_change, r721 SQL): who, when, which box,
// before → after. This file reads that log back: a History window on each record, and the words the company-wide
// Audit Log screen (core.js) uses. Reading is enforced by the server: the office (audit.view) reads everything;
// anyone else reads only the history of records they are allowed to open.
// Plan: claude/MAP-audit-log-change-history-2026-12-30.md
// ============================================================
(function(){
  'use strict';

  // Record types the History window knows, with the older names some app events used for the same records.
  var AH_TYPES = {
    quote:          { word:'Quote',          also:[],            bt:'quote' },
    work_order:     { word:'Work order',     also:[],            bt:'wo' },
    purchase_order: { word:'Purchase order', also:['po'],        bt:'po' },
    invoice:        { word:'Invoice',        also:[],            bt:'invoice' },
    customer:       { word:'Customer',       also:['customers'], bt:'customer' },
    contact:        { word:'Contact',        also:[],            bt:'contact' },
    lead:           { word:'Lead',           also:[],            bt:'lead' },
    wt_project:     { word:'Work Tracking job', also:[],         bt:'wt' },
    catalog:        { word:'Catalog item',   also:[],            bt:null }
  };

  // Plain words for the boxes. Anything not listed is turned into words from its name (site_city → "Site city").
  var AH_FIELD_WORDS = {
    job_name:'Job name', quote_type:'Quote type', environment:'Environment', status:'Status', sales_rep_id:'Sales rep',
    sales_rep_name:'Sales rep', quote_date:'Quote date', valid_until:'Valid until', follow_up_date:'Follow-up date',
    followup_date:'Follow-up date', customer_id:'Customer', customer_name:'Customer', customer_email:'Customer email',
    customer_phone:'Customer phone', pricing_mode:'Pricing mode', target_margin:'Target margin %', labor_rate:'Labor rate',
    tax_rate:'Tax rate', discount:'Discount', equip_cost:'Equipment cost', per_diem_cost:'Per diem cost',
    total_sell:'Total', achieved_margin_pct:'Margin %', margin_floor:'Margin floor %', scope_notes:'Scope of work',
    internal_notes:'Internal notes', quote_terms:'Terms', payment_terms:'Payment terms', priority:'Priority',
    lump_sum_enabled:'Lump sum', lump_sum_label:'Lump sum label', lump_sum_show_items:'Lump sum shows items',
    approval_status:'Approval', approval_note:'Approval note', approved_by_name:'Approved by', approved_at:'Approved at',
    contact_name:'Contact', contact_id:'Contact', contact_title:'Contact title', phone:'Phone', email:'Email',
    site_address:'Site address', site_city:'Site city', site_state:'Site state', site_zip:'Site ZIP', site_id:'Job site',
    show_labor_banner:'Labor banner', permit_data:'Permits', margin_bypass:'Margin floor bypass',
    proposal_sections:'Proposal sections', quote_extras:'Quote extras (lines and options)', portal_view:'Customer portal view',
    owner_co:'Company', lead_id:'Lead', ia_state:'Internal approval', ia_note:'Internal approval note',
    wo_number:'WO #', description:'Description', work_performed:'Work performed', service_type:'Service type',
    service_rep:'Service rep', reference_num:'Reference #', date_opened:'Date opened', date_closed:'Date closed',
    date_verified:'Date verified', date_followup:'Follow-up date', date_requested:'Date requested', invoice_id:'Invoice',
    quote_id:'Quote', assigned_techs:'Techs', parent_wo_id:'Parent WO', is_change_order:'Change order',
    change_order_reason:'Change order reason', scheduled_date:'Scheduled date', scheduled_time:'Scheduled time',
    scheduled_duration:'Scheduled hours', wt_project_id:'Work Tracking job', vehicle_id:'Vehicle', brand:'Company',
    bill_to:'Bill to', quote_rev:'Quote revision', site_radius_ft:'Site radius (ft)', requested_by:'Requested by',
    urgent_acknowledged:'Urgent acknowledged',
    po_number:'PO #', vendor_id:'Vendor', vendor_name:'Vendor', job_id:'Job', wo_id:'Work order', ship_to_name:'Ship to',
    ship_to_address:'Ship-to address', ship_to_city:'Ship-to city', ship_to_state:'Ship-to state', ship_to_zip:'Ship-to ZIP',
    subtotal:'Subtotal', tax_amount:'Tax', total:'Total', date_needed:'Date needed', notes:'Notes',
    vendor_invoice_num:'Vendor invoice #', vendor_invoice_amount:'Vendor invoice amount', match_status:'Invoice match',
    ready_to_pay:'Ready to pay', approved_by:'Approved by', approval_required:'Approval required', approved:'Approved',
    freight_amount:'Freight',
    num:'Invoice #', type:'Type', clientName:'Bill to name', due:'Due date', date:'Invoice date', job:'Job',
    customerId:'Customer', quoteNumber:'Quote #', tax:'Tax', netSell:'Net', paidDate:'Paid date', po:'Customer PO',
    taxRate:'Tax rate', taxAmt:'Tax', billEmail:'Billing email', woId:'Work order', jobId:'Job', laborAmt:'Labor',
    partsAmt:'Parts', partsCost:'Parts cost', partsMarkupPct:'Parts markup %', expAmt:'Expenses', billZip:'Bill-to ZIP',
    billAddr:'Bill-to address', billCity:'Bill-to city', billName:'Bill-to name', billState:'Bill-to state',
    laborBilledHrs:'Labor hours billed', laborActualHrs:'Labor hours actual', terms:'Terms', items:'Line items',
    lineItems:'Line items', voidedBy:'Voided by', voidedDate:'Voided date', voidReason:'Void reason', emailedAt:'Emailed at',
    emailedTo:'Emailed to', amountPaid:'Amount paid', balanceDue:'Balance due', paymentStatus:'Payment status',
    amount:'Amount', payment_method:'Payment method', reference:'Reference', payment_date:'Payment date',
    name:'Name', company:'Company', email_addr:'Email', phone_alt:'Other phone', address:'Address', street:'Street',
    city:'City', state:'State', zip:'ZIP', default_terms:'Default terms', hot_note_tech:'Hot note (techs)',
    hot_note_office:'Hot note (office)', tax_exempt:'Tax exempt', office_alert_scope:'Office alerts',
    invoicing_email:'Invoicing email', invoicing_contact:'Invoicing contact', module_alerts:'Alerts',
    parts_markup_pct:'Parts markup %', account_number:'Account #', default_tax_rate:'Default tax rate',
    default_contact_id:'Default contact', assigned_to:'Assigned to', is_active:'Active', title:'Title',
    is_primary:'Primary contact', contact_type:'Contact type', contact_pref:'Prefers', role:'Role',
    pipeline_id:'Pipeline', stage_id:'Stage', source_id:'Source', service_interest:'Service interest',
    est_value:'Estimated value', probability:'Chance to win %', expected_close:'Expected close',
    company_name:'Company', contact_email:'Contact email', contact_phone:'Contact phone', lost_reason_id:'Lost reason',
    lost_note:'Lost note', next_action_date:'Next action date', next_action_time:'Next action time',
    next_action_note:'Next action', converted_customer_id:'Made customer', converted_contact_id:'Made contact',
    converted_quote_id:'Made quote', converted_wo_id:'Made work order', referred_by:'Referred by', origin_wo_id:'From work order',
    site_street:'Site street',
    project_number:'Job #', structure_type:'Structure', parent_project_id:'Parent job', customer_visibility:'Customer can see',
    flag_visibility_roles:'Flag visibility', systems:'Systems', work_order_id:'Work order', job_shape:'Job shape',
    start_date:'Start date', target_date:'Target date', report_look:'Report look', budget_hours:'Budget hours',
    next_steps:'Next steps', closed_at:'Closed at', closed_by_name:'Closed by', confirm_mode:'Confirm mode', order_mode:'Order',
    part_num:'Part #', default_cost:'Cost', msrp:'MSRP', price_mode:'Price mode', default_hours:'Labor hours', unit:'Unit'
  };

  function ahEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }

  function ahFieldWord(field){
    if (!field) return '';
    if (AH_FIELD_WORDS[field]) return AH_FIELD_WORDS[field];
    if (/^Line (added|removed|changed)$|^Payment removed$|^Line items$/.test(field)) return field;
    var w = String(field).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim().toLowerCase();
    return w.charAt(0).toUpperCase() + w.slice(1);
  }

  // A stored value as a person would say it: JSON lists joined, yes/no, ISO times in local time.
  function ahValue(v){
    if (v == null || v === '') return '(blank)';
    var s = String(v);
    if (s === 'true') return 'Yes';
    if (s === 'false') return 'No';
    if (/^\[.*\]$/.test(s)) { try { var a = JSON.parse(s); if (Array.isArray(a) && a.every(function(x){ return typeof x !== 'object' || x === null; })) return a.length ? a.join(', ') : '(blank)'; } catch(_){} }
    if (/^"[^"]*"$/.test(s)) { try { return JSON.parse(s) || '(blank)'; } catch(_){} }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) { var d = new Date(s); if (!isNaN(d)) return d.toLocaleString([], { month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit' }); }
    return s.length > 300 ? s.slice(0, 300) + '…' : s;
  }

  var AH_EVENT_WORDS = {
    po_lines_changed:'PO lines changed', po_receiving:'Items received', po_receiving_correct:'Receipt corrected', 'recorded payment':'Payment recorded',
    quote_approval_requested:'Approval requested', quote_approval_approved:'Approved', quote_approval_reset:'Approval reset',
    quote_approval_returned:'Approval sent back', quote_revision_frozen:'Revision saved', quote_deleted:'Deleted',
    customer_reassigned:'Reassigned', customer_site_saved:'Job site saved', lead_customer_made:'Made a customer',
    lead_reassigned:'Reassigned', invoice_company_changed:'Company changed', ms_invoice_sent:'Invoice sent',
    ms_invoice_generated:'Invoice generated', ms_invoice_paid:'Marked paid', perm_guard_kept:'Change refused (no permission)',
    quote_zero_totals_blocked:'Save stopped — lines had amounts but totals were $0', quote_zero_totals_kept:'Totals kept — a save tried to set them to $0'
  };
  function ahEventWord(ev){
    if (AH_EVENT_WORDS[ev]) return AH_EVENT_WORDS[ev];
    return String(ev || '').replace(/_/g, ' ').replace(/^wo /, 'work order ').replace(/^\w/, function(c){ return c.toUpperCase(); });
  }

  // One log line → { what, before, after } in plain words.
  function ahDescribe(row){
    var ev = row.event || '';
    if (ev === 'created')  return { what:'Created', before:'', after:'' };
    if (ev === 'deleted')  return { what:'Deleted', before:'', after:'' };
    if (ev === 'restored') return { what:'Restored', before:'', after:'' };
    if (ev === 'changed') {
      var f = ahFieldWord(row.field);
      if (/^Line added$/.test(row.field))   return { what:'Line added', before:'', after:ahValue(row.new_value) };
      if (/^Line removed$/.test(row.field)) return { what:'Line removed', before:ahValue(row.old_value), after:'' };
      return { what:f, before:ahValue(row.old_value), after:ahValue(row.new_value) };
    }
    if (ev === 'wo_status_changed') return { what:'Status', before:ahValue(row.old_value), after:ahValue(row.new_value) };
    // the app's own events (approval, payment, revision, …): the event in words plus its note
    return { what:ahEventWord(ev) + (row.note ? ' — ' + row.note : ''), before:'', after:'' };
  }

  function ahWhen(ts){
    var d = new Date(ts); if (isNaN(d)) return '';
    return d.toLocaleString([], { month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit' });
  }

  // r723: a readable name for a line's record. Lines written before r721 (and the database's own status lines) carry
  // no record_label, so the screen showed the raw id ("wo-cismoke-…"). Try, in order: the line's label, another line
  // for the same record that has one, the record on this device, the number at the start of the note, then the id.
  function ahRecordName(row, rows){
    if (!row) return '';
    if (row.record_label) return row.record_label;
    var id = row.record_id == null ? '' : String(row.record_id);
    if (rows && id) { var sib = rows.find(function(x){ return x && x.record_label && String(x.record_id) === id; }); if (sib) return sib.record_label; }
    if (id && AH_LABEL_CACHE[id]) return AH_LABEL_CACHE[id];   // found on the server (ahFillLabels)
    try {
      var D = (typeof DB !== 'undefined') ? DB : {};
      var t = row.record_type, f = function(list){ return (list || []).find(function(x){ return x && String(x.id) === id; }); };
      var join = function(a, b){ return [a, b].filter(Boolean).join(' · '); };
      if (t === 'work_order') { var w = f(D.workOrders); if (w) return join(w.woNumber, w.customerName); }
      if (t === 'quote') { var q = f(D.quotes); if (q) return join(q.num, q.cn); }
      if (t === 'purchase_order' || t === 'po') { var p = f(D.purchaseOrders); if (p) return join(p.poNumber, p.vendorName); }
      if (t === 'invoice') { var i = f(D.invoices); if (i) return join(i.num, i.clientName || i.billName); }
      if (t === 'customer' || t === 'customers') { var c = f(D.customers); if (c) return c.name || ''; }
      if (t === 'contact') { var ct = f(D.contacts); if (ct) return join(ct.name, ct.company); }
    } catch(_){}
    var m = String(row.note || '').match(/^((?:WO|Q|PO|INV|J)-[A-Za-z0-9-]+)/);
    if (m) return m[1];
    if (id && AH_GONE[id]) return 'Deleted — no number on record (' + id + ')';
    return id;
  }

  // Names found on the server for records no longer on this device (a deleted work order's other lines still carry
  // its name): one query for the ids on the current page that have no name yet.
  var AH_LABEL_CACHE = {}, AH_GONE = {};   // AH_GONE: deleted before the r721 log, no name recorded anywhere
  async function ahFillLabels(rows){
    try {
      var need = [];
      (rows || []).forEach(function(r){
        var id = r && r.record_id != null ? String(r.record_id) : '';
        if (!id || r.record_label || AH_LABEL_CACHE[id] || need.indexOf(id) >= 0) return;
        var nm = ahRecordName(r, rows);
        if (nm === id) need.push(id);
      });
      if (!need.length || typeof _sb === 'undefined' || !_sb) return 0;
      var res = await _sb.from('probid_audit').select('record_id,record_label').in('record_id', need.slice(0, 200)).not('record_label', 'is', null).limit(1000);
      if (res.error || !res.data) return 0;
      var found = 0;
      res.data.forEach(function(x){ if (x.record_label && !AH_LABEL_CACHE[x.record_id]) { AH_LABEL_CACHE[x.record_id] = x.record_label; found++; } });
      // still unnamed: ask the record's own table (it may exist on the server but not on this device)
      var SRC = { work_order:['work_orders','id,wo_number,customer_name',function(r){ return [r.wo_number, r.customer_name].filter(Boolean).join(' · '); }],
                  purchase_order:['purchase_orders','id,po_number,vendor_name',function(r){ return [r.po_number, r.vendor_name].filter(Boolean).join(' · '); }],
                  invoice:['app_invoices','id,num,customer_name',function(r){ return [r.num, r.customer_name].filter(Boolean).join(' · '); }] };
      var byType = {};
      (rows || []).forEach(function(r){ var id = String(r.record_id || ''), t = r.record_type === 'po' ? 'purchase_order' : r.record_type;
        if (SRC[t] && need.indexOf(id) >= 0 && !AH_LABEL_CACHE[id]) { (byType[t] = byType[t] || []); if (byType[t].indexOf(id) < 0) byType[t].push(id); } });
      for (var t in byType) {
        var q = await _sb.from(SRC[t][0]).select(SRC[t][1]).in('id', byType[t].slice(0, 200));
        (q.data || []).forEach(function(r){ var nm = SRC[t][2](r); if (nm) { AH_LABEL_CACHE[r.id] = nm; found++; } });
        byType[t].forEach(function(id){ if (!AH_LABEL_CACHE[id]) AH_GONE[id] = 1; });
      }
      return found || Object.keys(AH_GONE).length;
    } catch(_) { return 0; }
  }

  // Which record is open in each editor right now (a new, unsaved record has none).
  function ahCurrent(type){
    var gv = function(id){ var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
    try {
      if (type === 'work_order')     return (typeof _woCurrentId !== 'undefined' && _woCurrentId) ? { id:_woCurrentId } : null;
      if (type === 'purchase_order') return (typeof _poCurrentId !== 'undefined' && _poCurrentId) ? { id:_poCurrentId } : null;
      if (type === 'quote')          return gv('qq-id') ? { id:gv('qq-id'), label:gv('qq-num') } : null;
      if (type === 'invoice')        return gv('inv-existing-id') ? { id:gv('inv-existing-id'), label:gv('inv-num') } : null;
      if (type === 'customer')       return (typeof _cpCustomerId !== 'undefined' && _cpCustomerId) ? { id:_cpCustomerId } : null;
      if (type === 'contact')        return gv('m-ctid') ? { id:gv('m-ctid'), label:gv('m-ctname') } : null;
      if (type === 'wt_project')     return (typeof WT !== 'undefined' && WT.proj && WT.proj.id) ? { id:WT.proj.id, label:WT.proj.name } : null;
    } catch(_){}
    return null;
  }

  var _ah = { rows:[], type:null, id:null, label:'', person:'' };

  function ahClose(){ var m = document.getElementById('modal-ah'); if (m) m.remove(); }

  // Open the History window for a record. id/label optional: without them, the record open in that editor.
  async function openRecordHistory(type, id, label){
    if (!AH_TYPES[type]) return;
    if (!id) { var cur = ahCurrent(type); if (cur) { id = cur.id; label = label || cur.label; } }
    if (!id) { if (typeof showToast === 'function') showToast('Save it first — a new record has no history yet.', 'info'); return; }
    _ah = { rows:[], type:type, id:String(id), label:label || '', person:'', loading:true, error:null };
    ahClose();
    var wrap = document.createElement('div');
    wrap.innerHTML = '<div class="modal-overlay open" id="modal-ah" style="z-index:13000"><div class="modal-box" style="max-width:860px;width:96%">' +
      '<div class="modal-head" data-win-head="1"><h3 id="ah-title">🕘 History</h3><button class="close-btn" onclick="ahClose()" aria-label="Close">×</button></div>' +
      '<div class="modal-body" id="ah-body" style="max-height:70vh;overflow-y:auto"><div style="padding:30px;text-align:center;color:#90a4ae">Loading…</div></div></div></div>';
    document.body.appendChild(wrap.firstChild);
    var types = [type].concat(AH_TYPES[type].also);
    try {
      var all = [], from = 0, page = 1000;
      while (true) {
        var res = await _sb.from('probid_audit').select('id,event,record_type,record_id,actor_name,actor_role,old_value,new_value,note,field,record_label,source,view_as_mode,real_actor,created_at')
          .in('record_type', types).eq('record_id', String(id)).order('created_at', { ascending:false }).range(from, from + page - 1);
        if (res.error) throw res.error;
        all = all.concat(res.data || []);
        if (!res.data || res.data.length < page || all.length >= 5000) break;
        from += page;
      }
      _ah.rows = all;
    } catch(e) { _ah.error = (e && e.message) || String(e); }
    _ah.loading = false;
    if (!_ah.label && _ah.rows.length) { var lab = ahRecordName(_ah.rows[0], _ah.rows); if (lab && lab !== _ah.id) _ah.label = lab; }
    ahRender();
  }

  function ahSetPerson(v){ _ah.person = v || ''; ahRender(); }

  function ahRender(){
    var body = document.getElementById('ah-body'), title = document.getElementById('ah-title');
    if (!body) return;
    if (title) title.textContent = '🕘 History — ' + (_ah.label || AH_TYPES[_ah.type].word);
    if (_ah.error) { body.innerHTML = '<div style="padding:24px;color:#c62828">Could not load the history: ' + ahEsc(_ah.error) + '</div>'; return; }
    var rows = _ah.rows;
    var created = rows.filter(function(r){ return r.event === 'created'; }).pop();
    var last = rows[0];
    var people = []; rows.forEach(function(r){ var n = r.actor_name || 'Unknown'; if (people.indexOf(n) < 0) people.push(n); }); people.sort();
    var shown = _ah.person ? rows.filter(function(r){ return (r.actor_name || 'Unknown') === _ah.person; }) : rows;
    var bt = AH_TYPES[_ah.type].bt;
    var head = '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px">' +
      '<div class="ah-head" style="font-size:13px;color:#455a64;line-height:1.6">' +
        (created ? 'Created by <b>' + ahEsc(created.actor_name || 'Unknown') + '</b> on ' + ahEsc(ahWhen(created.created_at)) : '<span style="color:#90a4ae">Created before the change log started</span>') +
        (last ? '<br>Last changed by <b>' + ahEsc(last.actor_name || 'Unknown') + '</b> on ' + ahEsc(ahWhen(last.created_at)) : '') +
      '</div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        (people.length > 1 ? '<select id="ah-person" onchange="ahSetPerson(this.value)" aria-label="Filter by person" style="padding:6px 10px;border:1px solid #cfd8dc;border-radius:6px;font-size:13px"><option value="">Everyone</option>' +
          people.map(function(p){ return '<option' + (p === _ah.person ? ' selected' : '') + '>' + ahEsc(p) + '</option>'; }).join('') + '</select>' : '') +
        (bt && _ah.type !== 'catalog' ? '<button class="btn btn-outline btn-sm" onclick="ahOpenRecord()">Open record</button>' : '') +
      '</div></div>';
    if (!shown.length) {
      body.innerHTML = head + '<div style="padding:24px;text-align:center;color:#90a4ae">No changes recorded yet.</div>';
      return;
    }
    var list = '<div class="ah-list">' + shown.map(function(r){
      var d = ahDescribe(r);
      var change = (d.before || d.after)
        ? '<div class="ah-change" style="margin-top:3px;font-size:13px;color:#37474f;word-break:break-word">' +
            (d.before ? '<span style="background:#ffebee;color:#b71c1c;border-radius:4px;padding:1px 6px">' + ahEsc(d.before) + '</span>' : '') +
            (d.before && d.after ? ' <span style="color:#90a4ae">→</span> ' : '') +
            (d.after ? '<span style="background:#e8f5e9;color:#1b5e20;border-radius:4px;padding:1px 6px">' + ahEsc(d.after) + '</span>' : '') +
          '</div>'
        : '';
      return '<div class="ah-row" style="padding:9px 4px;border-bottom:1px solid #eceff1">' +
        '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;color:#78909c">' +
          '<span><b class="ah-who" style="color:#263238">' + ahEsc(r.actor_name || 'Unknown') + '</b>' + (r.view_as_mode && r.real_actor ? ' (viewing as — really ' + ahEsc(r.real_actor) + ')' : '') + '</span>' +
          '<span>' + ahEsc(ahWhen(r.created_at)) + '</span></div>' +
        '<div class="ah-what" style="font-size:14px;font-weight:700;color:#263238;margin-top:2px">' + ahEsc(d.what) + '</div>' + change + '</div>';
    }).join('') + '</div>';
    body.innerHTML = head + list + (_ah.rows.length >= 5000 ? '<div style="padding:10px;color:#90a4ae;font-size:12px">Showing the newest 5,000 changes.</div>' : '');
  }

  function ahOpenRecord(){
    var bt = AH_TYPES[_ah.type] && AH_TYPES[_ah.type].bt, id = _ah.id;
    ahClose();
    try { if (bt && window.BT_TYPES && window.BT_TYPES[bt]) window.BT_TYPES[bt].open(id); } catch(_){}
  }

  var api = { AH_TYPES:AH_TYPES, AH_FIELD_WORDS:AH_FIELD_WORDS, ahFieldWord:ahFieldWord, ahValue:ahValue, ahDescribe:ahDescribe,
              ahWhen:ahWhen, ahEsc:ahEsc, ahRecordName:ahRecordName, ahFillLabels:ahFillLabels, AH_LABEL_CACHE:AH_LABEL_CACHE, ahCurrent:ahCurrent, openRecordHistory:openRecordHistory, ahClose:ahClose,
              ahSetPerson:ahSetPerson, ahRender:ahRender, ahOpenRecord:ahOpenRecord };
  if (typeof window !== 'undefined') { for (var k in api) window[k] = api[k]; }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
