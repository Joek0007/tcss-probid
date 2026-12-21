// r619 (Joe 2026-12-21) — Access report: for any login, what they can open and what they can read, PROVEN by the database.
// "I have no way of verifying what I've actually given them unless I can sign in as them" (Joe). The record counts are
// counted by the database AS that person (access_counts() through the View As switch, fn_view_as_pre_request — owners
// only, read-only), next to the totals counted as you. The page/permission list uses the same rules the app uses
// (role defaults → company role settings → the person's own settings; owners have everything).
(function(){
  var NAMES = {
    leads:'Leads', lead_activities:'Lead timeline entries', customers:'Customers', contacts:'Contacts', quotes:'Quotes',
    quote_approvals:'Quote approvals', quote_revisions:'Quote revisions', app_invoices:'Invoices', work_orders:'Work orders',
    wo_notes:'Work order notes', wo_field_logs:'Field logs', purchase_orders:'Purchase orders', vendors:'Vendors', rfqs:'RFQs (requests for quote)',
    team:'Team list (names, phones, emails)', profiles:'Logins', time_events:'Clock punches', clock_sessions:'Clock sessions',
    time_entries:'Time entries', time_off_requests:'Time-off requests', app_work_days:'Day records (payroll)',
    app_collections:'Payroll lists (flags, absences, requests)', recurring_contracts:'Managed services contracts',
    contracts:'Legal contracts', catalog:'Price catalog', inventory:'Inventory', tools:'Tools', tool_checkouts:'Tool check-outs',
    company_settings:'Company settings', company_secrets:'Sending keys', wt_notifications:'Bells (alerts)',
    notification_rules:'Alert rules', notification_outbox:'Sent alerts (email/text log)', probid_audit:'Audit log',
    job_sites:'Job sites', customer_sites:'Job sites', equipment_ledger:'Equipment ledger', voip_invoices:'VoIP invoices',
    expenses:'Expenses', deleted_records:'Recycle Bin (copies of deleted records)', jobs:'Jobs', quote_line_items:'Quote lines', per_diem:'Per diem', vehicles:'Vehicles', assets:'Vehicles & equipment', lead_settings:'Lead settings',
    lead_stages:'Lead stages', templates:'Job templates', margin_floors:'Margin floors', holidays:'Holidays', companies:'Companies'
  };
  // Kinds of record that are someone's work or pay — reading ALL of them is flagged so it can't be missed.
  var SENSITIVE = ['leads','lead_activities','customers','contacts','quotes','app_invoices','work_orders','purchase_orders','rfqs',
    'time_events','clock_sessions','time_entries','time_off_requests','app_work_days','app_collections','recurring_contracts',
    'contracts','probid_audit','wt_notifications','notification_outbox','expenses','per_diem','profiles','company_secrets',
    'voip_invoices','deleted_records','jobs','quote_approvals','quote_revisions','quote_line_items','equipment_ledger','tool_checkouts'];   // r620: seen in full by an estimator on staging 12/21

  function esc(s){ return (typeof escHtml === 'function') ? escHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }

  // The same answer the app gives (hasPermission), for any person.
  function permFor(p, key){
    var role = p.role || 'helper_tech';
    var ov = p.perm_overrides || {};
    if (role !== 'owner' && Object.prototype.hasOwnProperty.call(ov, key)) return ov[key] === true;
    var m = (typeof getPermMatrix === 'function') ? getPermMatrix() : {};
    return !!(m[key] && m[key][role] === true);
  }

  async function countsAs(loginId){
    var s = (await _sb.auth.getSession()).data.session;
    if (!s) throw new Error('not signed in');
    var h = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' };
    if (loginId) h['x-probid-view-as'] = loginId;
    var r = await fetch(SUPABASE_URL + '/rest/v1/rpc/access_counts', { method:'POST', headers:h, body:'{}' });
    var j = await r.json();
    if (!r.ok) throw new Error((j && j.message) || ('HTTP ' + r.status));
    return j || {};
  }

  window.openAccessReport = async function(loginId){
    if (!_currentUser || _currentUser.role !== 'owner' || window.__PB_VIEW_AS) { showToast('The Access report is for owners.', 'error'); return; }
    if (!loginId) { showToast('Pick a person first', 'error'); return; }
    var ov = document.getElementById('access-report-overlay');
    if (!ov) { ov = document.createElement('div'); ov.id = 'access-report-overlay'; ov.className = 'modal-overlay'; document.body.appendChild(ov); }
    ov.style.display = 'flex';
    ov.innerHTML = '<div class="modal-box" style="max-width:920px;width:96vw"><div class="modal-head"><h3 style="margin:0">🔎 Access report</h3>' +
      '<button class="btn btn-outline btn-sm" onclick="closeAccessReport()" aria-label="Close">✕</button></div>' +
      '<div style="padding:24px;color:#607080">Counting what this login can read, as them…</div></div>';
    var p, mine, theirs;
    try {
      var pr = await _sb.from('profiles').select('id,full_name,role,companies,home_company,perm_overrides,is_active').eq('id', loginId).single();
      if (pr.error || !pr.data) throw new Error((pr.error && pr.error.message) || 'login not found');
      p = pr.data;
      var both = await Promise.all([countsAs(null), countsAs(loginId)]);
      mine = both[0]; theirs = both[1];
    } catch(e) {
      ov.querySelector('.modal-box').innerHTML = '<div class="modal-head"><h3 style="margin:0">🔎 Access report</h3><button class="btn btn-outline btn-sm" onclick="closeAccessReport()">✕</button></div>' +
        '<div style="padding:24px;color:#c62828">Could not build the report: ' + esc(e.message || e) + '</div>';
      return;
    }
    var role = (typeof getRoleLabel === 'function') ? getRoleLabel(p.role) : p.role;
    var cos = (p.companies || []).map(function(c){ return (typeof coShortName === 'function') ? coShortName(c) : c; }).join(', ') || '—';
    var ownOnly = p.role !== 'owner' && permFor(p, 'scope.own_only');

    // Records
    var rows = Object.keys(mine).map(function(t){
      var tot = mine[t] && mine[t].n, n = theirs[t] && theirs[t].n, blocked = theirs[t] && (theirs[t].blocked || theirs[t].n == null);
      return { t:t, name: NAMES[t] || t, n: blocked ? null : n, tot: tot, known: !!NAMES[t] };
    }).filter(function(r){ return r.tot !== null && r.tot !== undefined; });
    var flagged = rows.filter(function(r){ return p.role !== 'owner' && SENSITIVE.indexOf(r.t) >= 0 && r.tot > 0 && r.n === r.tot; });
    var main = rows.filter(function(r){ return r.known; }).sort(function(a,b){ return a.name.localeCompare(b.name); });
    var other = rows.filter(function(r){ return !r.known && (r.n || 0) > 0; }).sort(function(a,b){ return a.t.localeCompare(b.t); });
    var rowHTML = function(r){
      var all = r.n !== null && r.tot > 0 && r.n === r.tot, none = !r.n;
      var flag = flagged.indexOf(r) >= 0;
      return '<tr' + (flag ? ' style="background:#fff3e0"' : '') + '><td style="padding:6px 10px">' + esc(r.name) + (r.known ? '' : ' <span style="color:#90a4ae;font-size:11px">(' + esc(r.t) + ')</span>') + '</td>' +
        '<td style="padding:6px 10px;text-align:right;font-weight:700;color:' + (r.n === null ? '#2e7d32' : none ? '#90a4ae' : flag ? '#b45309' : '#0d1b2a') + '">' + (r.n === null ? 'blocked' : r.n.toLocaleString()) + '</td>' +
        '<td style="padding:6px 10px;text-align:right;color:#607080">' + (r.tot || 0).toLocaleString() + '</td>' +
        '<td style="padding:6px 10px;font-size:12px;color:' + (flag ? '#b45309' : '#607080') + '">' + (r.n === null ? 'cannot read' : none ? 'none' : all ? (flag ? '⚠ every one' : 'all of them') : 'some (their own / their company)') + '</td></tr>';
    };

    // Permissions
    var defs = (typeof PERM_DEFS !== 'undefined') ? PERM_DEFS : [];
    var pagesOn = [], pagesOff = [], otherOn = [];
    defs.forEach(function(d){ if (!d.key) return; var on = permFor(p, d.key);
      if (d.key.indexOf('page.') === 0) (on ? pagesOn : pagesOff).push(d.label);
      else if (on) otherOn.push(d.label + ((p.perm_overrides || {}).hasOwnProperty(d.key) && p.role !== 'owner' ? ' ★' : '')); });
    var chips = function(list, bg, fg){ return list.length ? list.map(function(x){ return '<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 9px;border-radius:999px;background:' + bg + ';color:' + fg + ';font-size:12px">' + esc(x) + '</span>'; }).join('') : '<span style="color:#90a4ae;font-size:12px">none</span>'; };

    ov.querySelector('.modal-box').innerHTML =
      '<div class="modal-head"><h3 style="margin:0">🔎 Access report — ' + esc(p.full_name || '') + '</h3>' +
      '<button class="btn btn-outline btn-sm" onclick="closeAccessReport()" aria-label="Close">✕</button></div>' +
      '<div style="padding:16px 20px;max-height:76vh;overflow:auto">' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px 18px;font-size:13px;margin-bottom:12px">' +
        '<span><b>Role:</b> ' + esc(role) + '</span><span><b>Companies:</b> ' + esc(cos) + '</span>' +
        '<span><b>Only their own records:</b> ' + (p.role === 'owner' ? 'no (owner)' : ownOnly ? 'yes' : 'no') + '</span>' +
        '<span><b>Login:</b> ' + (p.is_active === false ? 'not active' : 'active') + '</span></div>' +
      (flagged.length
        ? '<div style="background:#fff3e0;border:1px solid #ffcc80;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;color:#8a4b00"><b>⚠ Can read every one of:</b> ' + esc(flagged.map(function(r){ return r.name; }).join(', ')) + '. Check that this is meant.</div>'
        : '<div style="background:#e8f5e9;border:1px solid #a5d6a7;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;color:#1b5e20">✓ No work or pay records are open to this login in full.</div>') +
      '<div style="font-size:12px;color:#607080;margin-bottom:6px">Counted by the database <b>as ' + esc(p.full_name || 'them') + '</b> just now, next to the totals counted as you.</div>' +
      '<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="border-bottom:2px solid #e0e7ef;text-align:left">' +
        '<th style="padding:6px 10px">Kind of record</th><th style="padding:6px 10px;text-align:right">They can read</th><th style="padding:6px 10px;text-align:right">Total</th><th style="padding:6px 10px">Which</th></tr></thead><tbody>' +
        main.map(rowHTML).join('') + '</tbody></table>' +
      (other.length ? '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:#546e7a">Other tables they can read (' + other.length + ')</summary><table style="width:100%;border-collapse:collapse;font-size:12px">' + other.map(rowHTML).join('') + '</table></details>' : '') +
      '<h4 style="margin:18px 0 6px">Pages they can open (' + pagesOn.length + ')</h4>' + chips(pagesOn, '#e3f2fd', '#1557b0') +
      '<h4 style="margin:14px 0 6px">Pages they can’t open (' + pagesOff.length + ')</h4>' + chips(pagesOff, '#eceff1', '#546e7a') +
      '<h4 style="margin:14px 0 6px">Other permissions they have (' + otherOn.length + ')</h4>' + chips(otherOn, '#f3e5f5', '#6a1b9a') +
      '<div style="font-size:11px;color:#78909c;margin-top:4px">★ = set for this person under ⚙ Access (overrides the role).</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">' +
        '<button class="btn btn-outline" onclick="window.print()">🖨 Print</button>' +
        '<button class="btn btn-primary" onclick="window.open(_viewAsUrl(\'' + esc(p.id) + '\'),\'_blank\')">👁 View As ↗</button></div>' +
      '</div>';
  };
  // Team rows know the person by email; logins are found the same way the login list finds them.
  window.openAccessReportForEmail = async function(email){
    email = String(email||'').trim().toLowerCase();
    try { var r = await _sb.rpc('list_user_profiles');
      var u = ((r && r.data) || []).filter(function(x){ return String(x.email||'').trim().toLowerCase() === email; })[0];
      if (!u) { showToast('No login found for ' + email, 'error'); return; }
      return window.openAccessReport(u.id);
    } catch(e){ showToast('Could not find the login: ' + (e.message||e), 'error'); }
  };
  window.closeAccessReport = function(){ var ov = document.getElementById('access-report-overlay'); if (ov) ov.style.display = 'none'; };
})();
