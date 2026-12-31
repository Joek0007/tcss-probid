// ============================================================
// CRM MODULE — Customer Profile, Contact Linking, Quote-to-Job
// ============================================================

// ---- CUSTOMER PROFILE OVERLAY ----
var _cpCustomerId = null;
var _cpTab = 'overview';

function openCustomerProfile(customerId) {
  _cpCustomerId = customerId;
  _cpTab = 'overview';
  var customer = (DB.customers||[]).find(function(c){ return c.id===customerId; });
  if (!customer) return;
  if (typeof btRecord === 'function') btRecord('customer', customerId, customer.name||'Customer', customer.city||'');   // r708 Backtrack

  // Header
  var initials = (customer.name||'?').split(' ').map(function(w){ return w[0]; }).join('').toUpperCase().slice(0,2);
  var av = document.getElementById('cp-avatar'); if(av) av.textContent=initials;
  var nm = document.getElementById('cp-name');   if(nm) nm.textContent=customer.name||'';
  var mt = document.getElementById('cp-meta');
  if (mt) mt.textContent = [(customer.accountNumber?('Acct #'+customer.accountNumber):''),customer.phone,customer.email,customer.address].filter(Boolean).join(' · ');

  // Stats
  var quotes   = DB.quotes.filter(function(q){ return (q.cn||'').toLowerCase()===(customer.name||'').toLowerCase(); });
  var jobs     = (typeof _getActiveWOsAsJobs==="function"?_getActiveWOsAsJobs():(DB.jobs||[])).filter(function(j){ return (j.customer||j.customerName||'').toLowerCase()===(customer.name||'').toLowerCase(); });
  var contacts = DB.contacts.filter(function(x){ return x.customerId===customerId; });
  var wonRev   = quotes.filter(function(q){ return q.status==='approved'; }).reduce(function(s,q){ return s+(q.total||0); }, 0);

  var statsEl = document.getElementById('cp-stats');
  if (statsEl) statsEl.innerHTML =
    cpStat(quotes.length,'Quotes','📋','quotes','View all quotes')+
    cpStat(jobs.length,'Jobs','🔧','jobs','View all jobs')+
    cpStat(contacts.length,'Contacts','👤','contacts','View all contacts')+
    '<div class="cp-stat-card" style="cursor:pointer" title="View invoice history" onclick="switchCPTab(\'invoices\')">'+
      '<div class="cp-stat-val"><span id="cp-inv-count">🧾 …</span></div>'+
      '<div class="cp-stat-lbl">Invoices</div>'+
    '</div>'+
    '<div class="cp-stat-card" style="cursor:pointer" title="View work-order history" onclick="switchCPTab(\'workorders\')">'+
      '<div class="cp-stat-val"><span id="cp-wo-count">🔨 …</span></div>'+
      '<div class="cp-stat-lbl">Work Orders</div>'+
    '</div>'+
    cpStat('$'+Math.round(wonRev).toLocaleString(),'Won Revenue','💰');

  // Invoices + work orders are load-on-demand (Phase 2). Kick off cloud fetches for this
  // customer's full history; the stat cards + tabs fill in when ready.
  _loadCPInvoices(customer);
  _loadCPWorkOrders(customer);
  if (typeof ldLoadCustomerLeads === 'function') ldLoadCustomerLeads(customer);   // r384: "Leads" line — leads that made or used this customer

  // Show
  var overlay = document.getElementById('customer-profile-overlay');
  if (overlay) { overlay.style.display='block'; document.body.style.overflow='hidden'; }

  // Fire customer module alert for office roles — every time
  var isOffice = typeof _currentUser !== 'undefined' && _currentUser &&
    ['owner','manager','back_office','estimator'].includes(_currentUser.role);
  var custAlert = customer.moduleAlerts && customer.moduleAlerts.customer;
  if (isOffice && custAlert) {
    setTimeout(function() {
      if (typeof _showHotNotesQueue === 'function') {
        _showHotNotesQueue([{ title:'👥 Customer Alert — '+escHtml(customer.name), body:custAlert, icon:'👥' }]);
      }
    }, 150);
  }

  switchCPTab('overview');
}

function cpStat(val, label, icon, tab, titleText) {
  // When a tab is given, the bubble becomes clickable and jumps to that section —
  // same behavior as the Invoices / Work Orders bubbles.
  var clickAttrs = tab
    ? ' style="cursor:pointer" title="'+escHtml(titleText||('View '+label.toLowerCase()))+'" onclick="switchCPTab(\''+tab+'\')"'
    : '';
  return '<div class="cp-stat-card"'+clickAttrs+'>'+
    '<div class="cp-stat-val">'+icon+' '+escHtml(String(val))+'</div>'+
    '<div class="cp-stat-lbl">'+escHtml(label)+'</div>'+
  '</div>';
}

function closeCustomerProfile() {
  if (typeof btForgetOpen === 'function') btForgetOpen('customer');   // r715: back to the list → a refresh stays on the list
  var overlay = document.getElementById('customer-profile-overlay');
  if (overlay) overlay.style.display='none';
  document.body.style.overflow='';
}

function switchCPTab(tab) {
  _cpTab = tab;
  document.querySelectorAll('.cp-tab').forEach(function(t){ t.classList.remove('active'); });
  var btn = document.getElementById('cpt-'+tab);
  if (btn) btn.classList.add('active');
  var content = document.getElementById('cp-content');
  if (!content) return;
  var customer = (DB.customers||[]).find(function(c){ return c.id===_cpCustomerId; });
  if (!customer) return;

  var quotes   = DB.quotes.filter(function(q){ return q.customerId===_cpCustomerId || (q.cn||'').toLowerCase()===(customer.name||'').toLowerCase(); });
  var jobs     = (typeof _getActiveWOsAsJobs==="function"?_getActiveWOsAsJobs():(DB.jobs||[])).filter(function(j){ return j.customerId===_cpCustomerId || (j.customer||j.customerName||'').toLowerCase()===(customer.name||'').toLowerCase(); });
  var contacts = DB.contacts.filter(function(x){ return x.customerId===_cpCustomerId; });
  var projects = (DB.wtProjects||[]).filter(function(p){ return p.customerId===_cpCustomerId || (p.customer||'').toLowerCase()===(customer.name||'').toLowerCase(); });

  if (tab==='overview') content.innerHTML = renderCPOverview(customer, quotes, jobs, contacts, projects);
  else if (tab==='quotes')   content.innerHTML = renderCPQuotes(quotes);
  else if (tab==='jobs')     content.innerHTML = renderCPJobs(jobs);
  else if (tab==='contacts') content.innerHTML = renderCPContacts(contacts, customer);
  else if (tab==='sites')    content.innerHTML = (typeof renderCPSites==='function') ? renderCPSites(customer) : '';   // r341
  else if (tab==='projects') content.innerHTML = renderCPProjects(projects);
  else if (tab==='invoices') content.innerHTML = renderCPInvoices();
  else if (tab==='workorders') content.innerHTML = renderCPWorkOrders();
  else if (tab==='alerts')   content.innerHTML = renderCPAlerts(customer);
  else if (tab==='comms')    content.innerHTML = (typeof renderCPComms === 'function') ? renderCPComms(_cpCustomerId) : '<div style="padding:20px;color:#90a4ae">Loading...</div>';
  else if (tab==='documents') content.innerHTML = renderCPDocuments(_cpCustomerId);
}

// r222: refresh the OPEN customer profile in place after an edit (name, primary contact, etc.) WITHOUT
// the side effects of openCustomerProfile (which resets the tab to Overview and re-fires the hot-note
// alert popup). Updates the header line + re-renders the current tab, so a changed primary contact shows
// immediately instead of only after a hard refresh. No-op unless that customer's profile is open.
function _refreshOpenCustomerProfile(id){
  if (!_cpCustomerId || _cpCustomerId !== id) return;
  var customer = (DB.customers||[]).find(function(c){ return c.id===id; });
  if (!customer) return;
  var nm = document.getElementById('cp-name'); if (nm) nm.textContent = customer.name||'';
  var mt = document.getElementById('cp-meta');
  if (mt) mt.textContent = [(customer.accountNumber?('Acct #'+customer.accountNumber):''),customer.phone,customer.email,customer.address].filter(Boolean).join(' · ');
  if (typeof switchCPTab==='function') switchCPTab((typeof _cpTab!=='undefined' && _cpTab) ? _cpTab : 'overview');
}
window._refreshOpenCustomerProfile = _refreshOpenCustomerProfile;

// ============================================================
// CUSTOMER DOCUMENTS — account-level file attachments
// Files that belong to the CUSTOMER (contracts, agreements, tax-exempt forms,
// site docs) rather than to a single work order. Stored in the private
// job-photos bucket under customer-docs/<id>/, tracked in customer_documents,
// loaded on demand when the tab opens, viewed via short-lived signed URLs.
// ============================================================
function renderCPDocuments(customerId) {
  if (typeof hasPermission==='function' && !hasPermission('cust.view'))
    return '<div style="color:#90a4ae;padding:20px;text-align:center">You do not have permission to view this customer.</div>';
  var canUpload = (typeof hasPermission!=='function') || hasPermission('cust.edit');
  var html = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:8px">'+
      '<div style="font-size:13px;color:#546e7a;max-width:60ch">Files tied to this customer — contracts, agreements, tax-exempt forms, site docs. Stored on the customer, separate from any work order.</div>'+
      (canUpload?'<label class="btn btn-primary btn-sm" style="cursor:pointer;flex-shrink:0">⬆ Upload Document'+
        '<input type="file" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt" style="display:none" onchange="onCustomerDocSelected(this)"></label>':'')+
    '</div>'+
    '<div id="cp-docs-list"><div style="padding:24px;text-align:center;color:#90a4ae">Loading documents…</div></div>';
  setTimeout(function(){ _loadCPDocuments(customerId); }, 30);
  return html;
}

async function _loadCPDocuments(customerId) {
  var list = document.getElementById('cp-docs-list'); if(!list) return;
  if (typeof _sb==='undefined' || !_sb) { list.innerHTML='<div style="padding:20px;color:#90a4ae">Not connected.</div>'; return; }
  try {
    var res = await _sb.from('customer_documents').select('*').eq('customer_id', customerId).eq('deleted', false).order('uploaded_at', { ascending:false });
    if (res.error) throw res.error;
    var docs = res.data || [];
    list = document.getElementById('cp-docs-list'); if(!list) return;   // tab switched away during load
    if (!docs.length) { list.innerHTML='<div style="padding:28px;text-align:center;color:#90a4ae"><div style="font-size:30px;margin-bottom:6px">📁</div>No documents yet. Upload a contract, agreement, or form to keep it on this customer.</div>'; return; }
    var canDelete = (typeof hasPermission!=='function') || hasPermission('cust.edit');
    window._cpDocNames = {};
    window._cpDocs = {};
    list.innerHTML = docs.map(function(d){
      var ft = d.file_type||'';
      var isImg = ft.indexOf('image/')===0;
      var isPdf = ft.indexOf('pdf')>=0 || /\.pdf$/i.test(d.file_name||'');
      var kind = isImg?'image':(isPdf?'pdf':'file');
      var disp = _cpDocWithExt(d.name||d.file_name||'Document', d.file_name);   // name always carries the real extension
      window._cpDocNames[d.id] = disp;
      window._cpDocs[d.id] = { path:d.file_path||'', file:d.file_name||'', name:disp, kind:kind };
      var icon = isImg?'🖼️':(isPdf?'📄':'📎');
      var sizeKb = d.file_size?Math.max(1,Math.round(d.file_size/1024))+' KB':'';
      var when = d.uploaded_at?String(d.uploaded_at).slice(0,10):'';
      var isView = (isImg||isPdf);
      return '<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid #eef0f4;border-radius:10px;margin-bottom:8px;background:#fff">'+
        '<span style="font-size:22px;flex-shrink:0">'+icon+'</span>'+
        '<div style="flex:1;min-width:0">'+
          '<div style="font-weight:700;font-size:13px;color:#0d1b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml(disp)+'</div>'+
          '<div style="font-size:11px;color:#90a4ae;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml([(d.file_name?'Original: '+d.file_name:''), when, d.uploaded_by, sizeKb].filter(Boolean).join(' · '))+'</div>'+
        '</div>'+
        // Action cluster — unified icon tray; reserved slots keep every icon aligned row-to-row
        '<div class="cpdoc-tray">'+
          '<button class="dl" title="Download" onclick="downloadCustomerDoc(\''+d.id+'\')">⬇</button>'+
          (isView
            ? '<button class="vw" title="View" onclick="viewCustomerDoc(\''+d.id+'\')">👁</button>'
            : '<span class="slot"></span>')+
          (canDelete?'<button class="rn" title="Rename" onclick="renameCustomerDocument(\''+d.id+'\')">✎</button>':'<span class="slot"></span>')+
          (canDelete?'<button class="dz" title="Remove" onclick="deleteCustomerDocument(\''+d.id+'\')">🗑</button>':'<span class="slot"></span>')+
        '</div>'+
      '</div>';
    }).join('');
  } catch(e) { var l=document.getElementById('cp-docs-list'); if(l) l.innerHTML='<div style="padding:20px;color:#c62828">Could not load documents: '+escHtml(e.message||String(e))+'</div>'; }
}

// View (viewable types only): images open in the in-app viewer, PDFs open inline.
async function viewCustomerDoc(id) {
  var info = (window._cpDocs && window._cpDocs[id]) || null;
  if (!info || !info.path || typeof _sb==='undefined' || !_sb) return;
  try {
    var res = await _sb.storage.from('job-photos').createSignedUrl(info.path, 3600);
    if (res.error) throw res.error;
    var url = res.data && res.data.signedUrl;
    if (!url) { showToast('Could not open document','error'); return; }
    if (info.kind==='image' && typeof viewPhoto==='function') { viewPhoto(url, info.name||'Customer document'); return; }
    window.open(url, '_blank', 'noopener');
  } catch(e) { showToast('Could not open: '+(e.message||e),'error'); }
}

// Download (any type): saves with the document's current name (extension kept).
async function downloadCustomerDoc(id) {
  var info = (window._cpDocs && window._cpDocs[id]) || null;
  if (!info || !info.path || typeof _sb==='undefined' || !_sb) return;
  try {
    var res = await _sb.storage.from('job-photos').createSignedUrl(info.path, 3600, { download: info.name || info.file || true });
    if (res.error) throw res.error;
    var url = res.data && res.data.signedUrl;
    if (!url) { showToast('Could not download document','error'); return; }
    var a = document.createElement('a'); a.href = url; a.download = (info.name||info.file||''); a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  } catch(e) { showToast('Could not download: '+(e.message||e),'error'); }
}

async function onCustomerDocSelected(input) {
  var file = input.files && input.files[0]; if(!file) return;
  input.value='';
  await uploadCustomerDocument(file, _cpCustomerId);
}

async function uploadCustomerDocument(file, customerId, label) {
  if (!file || !customerId) return null;
  if (typeof _sb==='undefined' || !_sb || !_currentUser) { showToast('Not logged in','error'); return null; }
  if (typeof hasPermission==='function' && !hasPermission('cust.edit')) { showToast('You do not have permission to add customer documents','error'); return null; }
  if (file.size > 25*1024*1024) { showToast('File is over 25MB — please use a smaller file','error'); return null; }
  var list = document.getElementById('cp-docs-list');
  if (list) list.insertAdjacentHTML('afterbegin','<div id="cp-doc-uploading" style="padding:10px 12px;color:#1565c0;font-size:12px">Uploading '+escHtml(file.name)+'…</div>');
  try {
    if (typeof compressImage==='function') file = await compressImage(file);   // shrinks photos; PDFs/other pass through
    var safe = (file.name||'file').replace(/[^a-zA-Z0-9._-]/g,'_');
    var path = 'customer-docs/'+customerId+'/'+Date.now()+'-'+safe;
    var up = await _sb.storage.from('job-photos').upload(path, file, { cacheControl:'3600', upsert:false });
    if (up.error) throw up.error;
    var pu = _sb.storage.from('job-photos').getPublicUrl(path);
    var url = (pu && pu.data) ? pu.data.publicUrl : null;
    var id = 'cdoc-'+Date.now()+'-'+Math.random().toString(36).slice(2,5);
    var ins = await _sb.from('customer_documents').insert({
      id:id, customer_id:customerId, name:(label||file.name), file_name:file.name,
      file_type:(file.type||'application/octet-stream'), file_size:file.size, file_path:path,
      url:url, doc_type:'office', uploaded_by:(_currentUser.full_name||''), uploaded_at:new Date().toISOString()
    });
    if (ins.error) throw ins.error;
    if (typeof auditLog==='function') { try { auditLog('doc_uploaded','customer',customerId,{note:(label||file.name)+' uploaded by '+(_currentUser.full_name||'')}); } catch(e){} }
    showToast('Document uploaded','success');
    _loadCPDocuments(customerId);
    return id;
  } catch(e) {
    var u=document.getElementById('cp-doc-uploading'); if(u) u.remove();
    showToast('Upload failed: '+(e.message||e),'error');
    return null;
  }
}

async function deleteCustomerDocument(docId) {
  if (typeof _sb==='undefined' || !_sb) return;
  if (typeof hasPermission==='function' && !hasPermission('cust.edit')) { showToast('You do not have permission to remove customer documents','error'); return; }
  if (!(await showConfirm('Remove this document from the customer?', { title:'Remove', okLabel:'Remove', danger:true }))) return;   // r370: in-app dialog
  try {
    var res = await _sb.from('customer_documents').update({ deleted:true }).eq('id', docId);
    if (res.error) throw res.error;
    if (typeof auditLog==='function') { try { auditLog('doc_deleted','customer',_cpCustomerId,{note:'customer document removed'}); } catch(e){} }
    showToast('Document removed','info');
    _loadCPDocuments(_cpCustomerId);
  } catch(e) { showToast('Could not remove: '+(e.message||e),'error'); }
}

// Keep the real file extension on a document's display name: strip a trailing copy
// (any case) so it never doubles, then append the original file's extension.
function _cpDocWithExt(name, fileName){
  name = String(name==null?'':name).trim();
  var m = /(\.[A-Za-z0-9]{1,8})$/.exec(String(fileName==null?'':fileName));
  var ext = m ? m[1] : '';
  if (!ext) return name;
  if (name.length>=ext.length && name.slice(-ext.length).toLowerCase() === ext.toLowerCase()) return name;
  return name + ext;
}

async function renameCustomerDocument(docId) {
  if (typeof _sb==='undefined' || !_sb) return;
  if (typeof hasPermission==='function' && !hasPermission('cust.edit')) { showToast('You do not have permission to rename customer documents','error'); return; }
  var info = (window._cpDocs && window._cpDocs[docId]) || {};
  var fileName = info.file || '';
  var m = /(\.[A-Za-z0-9]{1,8})$/.exec(fileName); var ext = m ? m[1] : '';
  var cur = (window._cpDocNames && window._cpDocNames[docId]) || '';
  // Show the base name (without the extension) in the prompt — the type is re-added on save.
  var base = (ext && cur.length>=ext.length && cur.slice(-ext.length).toLowerCase()===ext.toLowerCase()) ? cur.slice(0, cur.length-ext.length) : cur;
  var entered = (await showPrompt('Rename document', ext ? ('New name for this document — the '+ext+' file type is kept on automatically:') : 'New name for this document:', { value: base }));   // r370: in-app dialog
  if (entered===null) return;               // cancelled
  entered = entered.trim();
  if (!entered) { showToast('Name cannot be blank','error'); return; }
  var finalName = _cpDocWithExt(entered, fileName);
  if (finalName===cur) return;              // unchanged
  try {
    var res = await _sb.from('customer_documents').update({ name:finalName }).eq('id', docId);
    if (res.error) throw res.error;
    if (typeof auditLog==='function') { try { auditLog('doc_renamed','customer',_cpCustomerId,{note:'document renamed to '+finalName}); } catch(e){} }
    showToast('Renamed to '+finalName,'success');
    _loadCPDocuments(_cpCustomerId);
  } catch(e) { showToast('Could not rename: '+(e.message||e),'error'); }
}

function renderCPAlerts(customer) {
  var alerts = customer.moduleAlerts || {};
  var techNote = customer.hotNoteTech || '';

  var modules = [
    { key:'tech',        icon:'⚡', label:'Tech Hot Note',        desc:'Pops up for field techs on every work order for this customer' },
    { key:'customer',    icon:'👥', label:'Customer Alert',        desc:'Fires when this customer\'s profile is opened' },
    { key:'quote',       icon:'📋', label:'Quote Alert',           desc:'Fires when a new quote is started for this customer' },
    { key:'workorder',   icon:'🔨', label:'Work Order Alert',      desc:'Fires when a work order is opened for this customer' },
    { key:'invoice',     icon:'🧾', label:'Invoice Alert',         desc:'Fires when an invoice is opened for this customer' },
    { key:'purchaseorder',icon:'📦',label:'Purchase Order Alert',  desc:'Fires when a PO is created for this customer' },
  ];

  var canEdit = typeof _currentUser !== 'undefined' && _currentUser &&
    ['owner','manager'].includes(_currentUser.role);

  var html = '<div style="max-width:680px">';
  html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">';
  html += '<div class="cp-section-title" style="margin:0">Module Alerts</div>';
  if (canEdit) {
    html += '<button data-save-main class="btn btn-primary btn-sm" onclick="saveCPAlerts()">💾 Save Alerts</button>';
  }
  html += '</div>';
  html += '<p style="font-size:12px;color:#90a4ae;margin-bottom:16px">Each alert fires automatically when that module is accessed for this customer. Leave blank to disable.</p>';

  modules.forEach(function(m) {
    var val = m.key === 'tech' ? techNote : (alerts[m.key] || '');
    var hasAlert = val.trim().length > 0;
    var borderColor = hasAlert ? '#ffb300' : '#e0e7ef';
    var headerBg    = hasAlert ? '#fff8e1' : '#f8f9fa';
    var headerBorder= hasAlert ? '#ffe082' : '#f0f0f0';
    var badge = hasAlert
      ? '<span style="background:#e65100;color:#fff;font-size:10px;font-weight:700;padding:2px 8px;border-radius:10px">ALERT SET</span>'
      : '<span style="background:#e0e7ef;color:#90a4ae;font-size:10px;font-weight:600;padding:2px 8px;border-radius:10px">No alert stored</span>';

    var inputHtml;
    if (canEdit) {
      inputHtml = '<textarea id="cp-alert-' + m.key + '" rows="2"' +
        ' placeholder="Type alert message... (leave blank to disable)"' +
        ' style="width:100%;padding:8px 10px;border:1.5px solid #e0e7ef;border-radius:7px;font-size:13px;color:#1a1a2e;resize:vertical;outline:none">' +
        escHtml(val) + '</textarea>';
    } else {
      inputHtml = val
        ? '<div style="font-size:13px;color:#37474f;background:#fff8e1;border-radius:7px;padding:10px 12px;border-left:3px solid #e65100">' + escHtml(val) + '</div>'
        : '<div style="font-size:12px;color:#c0c0c0;font-style:italic">No alert set</div>';
    }

    html +=
      '<div style="margin-bottom:12px;background:#fff;border-radius:10px;border:1.5px solid ' + borderColor + ';overflow:hidden">' +
        '<div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:' + headerBg + ';border-bottom:1px solid ' + headerBorder + '">' +
          '<span style="font-size:18px">' + m.icon + '</span>' +
          '<div style="flex:1">' +
            '<div style="font-size:13px;font-weight:700;color:#0d1b2a">' + m.label + '</div>' +
            '<div style="font-size:11px;color:#90a4ae">' + m.desc + '</div>' +
          '</div>' +
          badge +
        '</div>' +
        '<div style="padding:10px 14px">' + inputHtml + '</div>' +
      '</div>';
  });

  html += '</div>';
  return html;
}

function saveCPAlerts() {
  var customer = (DB.customers||[]).find(function(c){ return c.id===_cpCustomerId; });
  if (!customer) return;
  // Tech hot note saves to hotNoteTech (existing field, synced to Supabase)
  var techEl = document.getElementById('cp-alert-tech');
  if (techEl) customer.hotNoteTech = techEl.value.trim();
  // Module alerts
  var keys = ['customer','quote','workorder','invoice','purchaseorder'];
  customer.moduleAlerts = customer.moduleAlerts || {};
  keys.forEach(function(k) {
    var el = document.getElementById('cp-alert-'+k);
    customer.moduleAlerts[k] = el ? el.value.trim() : '';
  });
  saveDB();
  // was _pushCustomerToSupabase (never defined) — the reliable targeted push is
  // _pushCustomerToCloud, used by every other customer-save site. Without it, alert
  // changes rode only on the heavy debounced full push, which can fail to land on a
  // large dataset — so saved alerts could silently never reach the cloud.
  if (typeof _pushCustomerToCloud === 'function') _pushCustomerToCloud(customer);
  showToast('Alerts saved ✓','success');
  switchCPTab('alerts');
}

function renderCPOverview(customer, quotes, jobs, contacts, projects) {
  var wonQuotes   = quotes.filter(function(q){ return q.status==='approved'; });
  var openQuotes  = quotes.filter(function(q){ return q.status!=='approved'&&q.status!=='declined'; });
  var activeJobs  = jobs.filter(function(j){ return j.status==='Scheduled'||j.status==='In Progress'; });
  var wonRev      = wonQuotes.reduce(function(s,q){ return s+(q.total||0); }, 0);
  var winRate     = quotes.length ? Math.round(wonQuotes.length/quotes.length*100) : 0;
  var recentQuote = quotes.slice().sort(function(a,b){ return (b.dt||'').localeCompare(a.dt||''); })[0];
  var recentJob   = jobs.slice().sort(function(a,b){ return (b.createdAt||'').localeCompare(a.createdAt||''); })[0];

  // (r196) Show parts markup + default tax rate on the profile (previously only visible in Edit).
  var _coMk = (DB.settings&&DB.settings.partsMarkupPct!=null&&DB.settings.partsMarkupPct!=='') ? parseFloat(DB.settings.partsMarkupPct) : 0;
  var _mkDisp = (customer.partsMarkupPct!=null&&customer.partsMarkupPct!=='') ? (parseFloat(customer.partsMarkupPct)+'%') : (_coMk+'% · default');
  var _coTax = (DB.settings&&DB.settings.taxRate!=null&&DB.settings.taxRate!=='') ? parseFloat(DB.settings.taxRate) : 0;
  var _txDisp = customer.taxExempt ? 'Exempt · 0%' : ((customer.defaultTaxRate!=null&&customer.defaultTaxRate!=='') ? (parseFloat(customer.defaultTaxRate)+'%') : (_coTax+'% · default'));

  var html = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">';

  // Left: quick facts
  html += '<div>'+
    '<div class="cp-section-title">Customer Details</div>'+
    '<div style="background:#f8f9fa;border-radius:10px;padding:14px;font-size:13px;line-height:2">'+
      (customer.phone?'<div>📞 <a href="tel:'+escHtml(customer.phone)+'" style="color:#1565c0">'+escHtml(customer.phone)+'</a></div>':'')+
      (customer.email?'<div>✉️ <a href="mailto:'+escHtml(customer.email)+'" style="color:#1565c0">'+escHtml(customer.email)+'</a></div>':'')+
      (customer.address?'<div>📍 '+escHtml(customer.address)+'</div>':'')+
      (function(){ var b=customer.billTo; if(!b||typeof b!=='object'||!(b.street||b.city||b.zip)) return '';   // r430: where the bill goes
        var line=[b.street, [b.city,b.state].filter(Boolean).join(', '), b.zip].filter(Boolean).join(' ');
        return '<div style="margin-top:4px">🧾 <b>Bill To:</b> '+escHtml(b.name||customer.name||'')+(line?' — '+escHtml(line):'')+'</div>'; })()+
      '<div style="margin-top:8px;padding-top:8px;border-top:1px solid #e0e7ef;display:flex;gap:10px;flex-wrap:wrap">'+
        '<div style="background:#e3f2fd;border:1px solid #90caf9;border-radius:8px;padding:8px 14px;min-width:120px">'+
          '<span style="font-size:10px;font-weight:700;color:#1565c0;text-transform:uppercase;letter-spacing:.5px">💳 Payment Terms</span><br>'+
          '<span style="font-size:14px;font-weight:700;color:#0d47a1">'+escHtml(customer.defaultTerms||'Due on Receipt')+'</span>'+
        '</div>'+
        (customer.taxExempt
          ? '<div style="background:#e8f5e9;border:1px solid #a5d6a7;border-radius:8px;padding:8px 14px;min-width:100px">'+
              '<span style="font-size:10px;font-weight:700;color:#2e7d32;text-transform:uppercase;letter-spacing:.5px">🏷 Tax Status</span><br>'+
              '<span style="font-size:14px;font-weight:700;color:#1b5e20">✓ Tax Exempt</span>'+
            '</div>'
          : '<div style="background:#fff3e0;border:1px solid #ffb74d;border-radius:8px;padding:8px 14px;min-width:100px">'+
              '<span style="font-size:10px;font-weight:700;color:#e65100;text-transform:uppercase;letter-spacing:.5px">🏷 Tax Status</span><br>'+
              '<span style="font-size:14px;font-weight:700;color:#e65100">Taxable</span>'+
            '</div>')+
        '<div style="background:#f3e5f5;border:1px solid #ce93d8;border-radius:8px;padding:8px 14px;min-width:110px">'+
          '<span style="font-size:10px;font-weight:700;color:#6a1b9a;text-transform:uppercase;letter-spacing:.5px">📈 Parts Markup</span><br>'+
          '<span style="font-size:14px;font-weight:700;color:#4a148c">'+escHtml(_mkDisp)+'</span>'+
        '</div>'+
        '<div style="background:#e0f2f1;border:1px solid #80cbc4;border-radius:8px;padding:8px 14px;min-width:110px">'+
          '<span style="font-size:10px;font-weight:700;color:#00695c;text-transform:uppercase;letter-spacing:.5px">🧾 Tax Rate</span><br>'+
          '<span style="font-size:14px;font-weight:700;color:#004d40">'+escHtml(_txDisp)+'</span>'+
        '</div>'+
      '</div>'+
      (customer.notes?'<div style="margin-top:8px;color:#546e7a;font-size:12px;font-style:italic">'+(typeof rtfDisplayHTML==='function'?rtfDisplayHTML(customer.notes):escHtml(customer.notes))+'</div>':'')+
    '</div>'+
    '<div style="margin-top:12px;display:flex;gap:8px">'+
      '<button class="btn btn-primary btn-sm" onclick="editCustomer(\''+_cpCustomerId+'\')">✏ Edit</button>'+
      '<button class="btn btn-outline btn-sm" onclick="openQuoteForCustomer(\''+escHtml(customer.name)+'\')">+ New Quote</button>'+
      '<button class="btn btn-outline btn-sm" onclick="openNewWOForCustomer(\''+escHtml(customer.id)+'\',\''+escHtml(customer.name)+'\')">+ New Work Order</button>'+
    '</div>'+
  '</div>';

  // Right: activity summary
  html += '<div>'+
    '<div class="cp-section-title">Activity Summary</div>'+
    '<div style="background:#f8f9fa;border-radius:10px;padding:14px">'+
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">'+
        miniStat(wonRev,'$','Won Revenue','#2e7d32')+
        miniStat(winRate,'%','Win Rate','#1565c0')+
        miniStat(openQuotes.length,'','Open Quotes','#e65100')+
        miniStat(activeJobs.length,'','Active Jobs','#6a1b9a')+
      '</div>'+
      (recentQuote?'<div style="font-size:12px;color:#546e7a">Last quote: <strong>'+escHtml(recentQuote.jn||recentQuote.num||'')+'</strong> '+escHtml(recentQuote.dt||'')+'</div>':'')+
      (recentJob?'<div style="font-size:12px;color:#546e7a;margin-top:2px">Last job: <strong>'+escHtml(recentJob.name||'')+'</strong></div>':'')+
    '</div>'+
    // Primary contact quick view
    (contacts.length?
      (function(){
        var pc = contacts.find(function(c){ return c.id===customer.defaultContactId; }) || contacts[0];
        var isDefault = customer.defaultContactId === pc.id;
        return '<div class="cp-section-title" style="margin-top:14px">Primary Contact</div>'+
          '<div class="cp-contact-card">'+
            '<div class="cp-contact-avatar">'+escHtml((pc.name||'?')[0].toUpperCase())+'</div>'+
            '<div><div style="font-weight:700;font-size:13px">'+escHtml(pc.name||'')+(isDefault?' <span style="font-size:10px;color:#1565c0;font-weight:700;background:#e3f2fd;padding:1px 6px;border-radius:10px">DEFAULT</span>':'')+'</div>'+
            '<div style="font-size:12px;color:#546e7a">'+escHtml(pc.role||pc.title||'')+'</div>'+
            (pc.phone?'<div style="font-size:12px;color:#1565c0"><a href="tel:'+escHtml(pc.phone)+'" style="color:#1565c0">📞 '+escHtml(pc.phone)+(pc.phoneType?' <span style="color:#90a4ae;font-size:10px">('+escHtml(pc.phoneType)+')</span>':'')+'</a></div>':'')+
            (pc.phone2?'<div style="font-size:12px;color:#1565c0"><a href="tel:'+escHtml(pc.phone2)+'" style="color:#1565c0">📞 '+escHtml(pc.phone2)+(pc.phone2Type?' <span style="color:#90a4ae;font-size:10px">('+escHtml(pc.phone2Type)+')</span>':'')+'</a></div>':'')+
            (pc.email?'<div style="font-size:12px"><a href="mailto:'+escHtml(pc.email)+'" style="color:#1565c0">✉️ '+escHtml(pc.email)+'</a></div>':'')+
            '</div></div>';
      })():'')+
  '</div>';

  html += '</div>';
  return html;
}

function miniStat(val, prefix, label, color) {
  var display = prefix==='$' ? '$'+Math.round(val).toLocaleString() : (prefix==='%' ? val+'%' : val);
  return '<div style="text-align:center;background:#fff;border-radius:8px;padding:8px">'+
    '<div style="font-weight:800;font-size:15px;color:'+color+'">'+escHtml(String(display))+'</div>'+
    '<div style="font-size:10px;color:#90a4ae;text-transform:uppercase;letter-spacing:.4px">'+escHtml(label)+'</div>'+
  '</div>';
}

function renderCPQuotes(quotes) {
  if (!quotes.length) return '<div style="color:#90a4ae;padding:20px;text-align:center">No quotes yet for this customer.</div>';
  var statusColors = {draft:'#546e7a',sent:'#1565c0',approved:'#2e7d32',declined:'#c62828',followup:'#e65100'};
  var sorted = quotes.slice().sort(function(a,b){ return (b.dt||'').localeCompare(a.dt||''); });
  return '<div class="cp-section-title">All Quotes ('+quotes.length+')</div>'+
    sorted.map(function(q){
      var sc = statusColors[q.status||'draft']||'#546e7a';
      return '<div class="cp-quote-row" onclick="closeCustomerProfile();editQuote(\''+q.id+'\')">'+
        '<div>'+
          '<div style="font-weight:700;font-size:13px">'+escHtml(q.jn||q.num||'Untitled')+'</div>'+
          '<div style="font-size:11px;color:#546e7a">'+escHtml(q.num||'')+' · '+escHtml(q.dt||'')+(q.contactName?' · '+escHtml(q.contactName):'')+'</div>'+
        '</div>'+
        '<div style="text-align:right">'+
          '<div style="font-weight:700;font-size:14px">$'+Math.round(q.total||0).toLocaleString()+'</div>'+
          '<span style="background:'+sc+'20;color:'+sc+';border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">'+escHtml(q.status||'draft')+'</span>'+
        '</div>'+
      '</div>';
    }).join('');
}

function renderCPJobs(jobs) {
  if (!jobs.length) return '<div style="color:#90a4ae;padding:20px;text-align:center">No jobs yet for this customer.</div>';
  var statusColors={'Scheduled':'#1565c0','In Progress':'#2e7d32','Complete':'#546e7a','Closed':'#90a4ae','On Hold':'#e65100'};
  return '<div class="cp-section-title">All Jobs ('+jobs.length+')</div>'+
    jobs.map(function(j){
      var sc = statusColors[j.status]||'#546e7a';
      var items = (DB.wtItems||[]).filter(function(i){ return i.projectId && (DB.wtProjects||[]).find(function(p){ return p.id===i.projectId&&(p.jobId===j.id||(p.customer||'').toLowerCase()===(j.customer||'').toLowerCase()); }); });
      var done  = items.filter(function(i){ return i.status==='done'; }).length;
      var pct   = items.length ? Math.round(done/items.length*100) : null;
      return '<div class="cp-quote-row">'+
        '<div style="flex:1">'+
          '<div style="font-weight:700;font-size:13px">'+escHtml(j.name||'')+'</div>'+
          '<div style="font-size:11px;color:#546e7a">'+escHtml(j.num||'')+' · Started: '+escHtml(j.startDate||j.createdAt&&j.createdAt.split('T')[0]||'—')+(j.assignedTo?' · '+escHtml(j.assignedTo):'')+'</div>'+
          (pct!==null?'<div class="wt-progress-bar" style="width:160px;margin-top:4px"><div class="wt-progress-fill" style="width:'+pct+'%"></div></div>':'')+''+
        '</div>'+
        '<span style="background:'+sc+'20;color:'+sc+';border-radius:4px;padding:2px 8px;font-size:11px;font-weight:700">'+escHtml(j.status)+'</span>'+
      '</div>';
    }).join('');
}

function renderCPContacts(contacts, customer) {
  return '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">'+
      '<div class="cp-section-title" style="margin:0">Contacts ('+contacts.length+')</div>'+
      '<button class="btn btn-primary btn-sm" onclick="newContactForCustomer(\''+_cpCustomerId+'\',\''+escHtml(customer.name)+'\')">+ Add Contact</button>'+
    '</div>'+
    (contacts.length?
      contacts.map(function(c){
        var isDefault = customer.defaultContactId === c.id;
        return '<div class="cp-contact-card">'+
          '<div class="cp-contact-avatar">'+escHtml((c.name||'?')[0].toUpperCase())+'</div>'+
          '<div style="flex:1">'+
            '<div style="font-weight:700;font-size:13px">'+escHtml(c.name||'')+(isDefault?' <span style="font-size:10px;color:#1565c0;font-weight:700;background:#e3f2fd;padding:1px 6px;border-radius:10px">DEFAULT</span>':'')+'</div>'+
            '<div style="font-size:12px;color:#546e7a">'+escHtml(c.role||c.title||'')+(c.company?' · '+escHtml(c.company):'')+'</div>'+
            '<div style="font-size:12px;margin-top:4px;display:flex;flex-direction:column;gap:2px">'+
              (c.phone?'<div><a href="tel:'+escHtml(c.phone)+'" style="color:#1565c0">📞 '+escHtml(c.phone)+(c.phoneType?' <span style="color:#90a4ae;font-size:10px">('+escHtml(c.phoneType)+')</span>':'')+'</a></div>':'')+
              (c.phone2?'<div><a href="tel:'+escHtml(c.phone2)+'" style="color:#1565c0">📞 '+escHtml(c.phone2)+(c.phone2Type?' <span style="color:#90a4ae;font-size:10px">('+escHtml(c.phone2Type)+')</span>':'')+'</a></div>':'')+
              (c.email?'<div><a href="mailto:'+escHtml(c.email)+'" style="color:#1565c0">✉️ '+escHtml(c.email)+'</a></div>':'')+
              (c.street?'<div style="color:#546e7a;font-size:11px">📍 '+escHtml(c.street)+', '+escHtml(c.city||'')+(c.state?' '+escHtml(c.state):'')+(c.zip?' '+escHtml(c.zip):'')+'</div>':'')+
            '</div>'+
          '</div>'+
          '<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">'+
            '<div style="display:flex;gap:4px">'+
              '<button class="btn btn-outline btn-sm" onclick="editContact(\''+c.id+'\')">Edit</button>'+
              ((typeof hasPermission!=='function' || hasPermission('cust.delete'))
                ? '<button class="btn btn-danger btn-sm" title="Delete contact" onclick="_cpDeleteContact(\''+c.id+'\')">✕</button>' : '')+
            '</div>'+
            (isDefault
              ? '<span style="font-size:10px;color:#1565c0;cursor:pointer" onclick="setContactAsDefault(\''+_cpCustomerId+'\',\'\')">Clear default</span>'
              : '<span style="font-size:10px;color:#90a4ae;cursor:pointer" onclick="setContactAsDefault(\''+_cpCustomerId+'\',\''+c.id+'\')">Set default</span>'
            )+
          '</div>'+
        '</div>';
      }).join('') :
      '<div style="color:#90a4ae;font-size:13px;padding:12px 0">No contacts linked to this customer yet. Add one above.</div>');
}

// Delete a contact from inside the Customer Profile, then refresh the profile so BOTH the contact
// list AND the blue "Contacts" count bubble reflect the change. Before this, the bubble was rendered
// once when the profile opened and never recomputed, so it showed a stale count (8 when the list was
// 7) after a delete. delContact() handles the confirm, tombstone, soft-delete and cloud push; if the
// user cancels or lacks permission it is a no-op and the harmless re-render just shows the same data.
async function _cpDeleteContact(id){
  if (typeof delContact === 'function') await delContact(id);   // r368: delContact asks in-app now (async) — redraw after it finishes
  if (_cpCustomerId && typeof openCustomerProfile === 'function') {
    openCustomerProfile(_cpCustomerId);                               // recompute the stat bubbles from current DB
    if (typeof switchCPTab === 'function') switchCPTab('contacts');   // keep the user on the Contacts tab
  }
}
window._cpDeleteContact = _cpDeleteContact;

function renderCPProjects(projects) {
  if (!projects.length) return '<div style="color:#90a4ae;padding:20px;text-align:center">No work tracking projects for this customer yet.</div>';
  return '<div class="cp-section-title">Work Tracking Projects ('+projects.length+')</div>'+
    projects.map(function(p){
      var items = (DB.wtItems||[]).filter(function(i){ return i.projectId===p.id; });
      var done  = items.filter(function(i){ return i.status==='done'; }).length;
      var pct   = items.length ? Math.round(done/items.length*100) : 0;
      return '<div class="cp-quote-row" onclick="loadWTProject(\''+p.id+'\');closeCustomerProfile();goPage(\'worktracking\')">'+
        '<div style="flex:1">'+
          '<div style="font-weight:700;font-size:13px">'+escHtml(p.name||'')+'</div>'+
          '<div style="font-size:11px;color:#546e7a">Lead: '+escHtml(p.leadTech||'—')+' · '+escHtml(p.startDate||'')+'</div>'+
          '<div class="wt-progress-bar" style="width:200px;margin-top:4px"><div class="wt-progress-fill" style="width:'+pct+'%"></div></div>'+
        '</div>'+
        '<div style="font-weight:800;font-size:14px;color:#1565c0">'+pct+'%</div>'+
      '</div>';
    }).join('');
}

// ---- INVOICE HISTORY (load-on-demand, Phase 2) ----
var _cpInvoices = null;   // null = loading, [] = loaded/empty, [..] = loaded

function _loadCPInvoices(customer) {
  _cpInvoices = null;
  var forId = customer.id;
  // Always include any invoices already in memory for this customer (open / just-created / unpushed).
  var _cnm = (customer.name||'').toLowerCase();
  function mem() {
    return (DB.invoices||[]).filter(function(i){
      if (!i) return false;
      if (i.customerId===forId) return true;
      var n = (i.clientName||i.customerName||(i.job&&i.job.customer)||'').toLowerCase();
      return !!_cnm && n===_cnm;
    });
  }
  if (typeof fetchInvoicesCloud !== 'function') {
    _cpInvoices = mem(); _applyCPInvoices(forId); return;
  }
  fetchInvoicesCloud({ customerName: customer.name, limit: 1000 }).then(function(r){
    if (_cpCustomerId !== forId) return;           // profile switched/closed while loading
    var rows = (r && r.data) || [];
    var seen = {}; rows.forEach(function(i){ if(i && i.id) seen[i.id]=1; });
    mem().forEach(function(i){ if(!i.id || !seen[i.id]){ rows.push(i); if(i.id) seen[i.id]=1; } });
    _cpInvoices = rows;
    _applyCPInvoices(forId);
  }).catch(function(){
    if (_cpCustomerId !== forId) return;
    _cpInvoices = mem(); _applyCPInvoices(forId);
  });
}

function _applyCPInvoices(forId) {
  if (_cpCustomerId !== forId) return;
  var el = document.getElementById('cp-inv-count');
  if (el) el.textContent = '🧾 ' + (_cpInvoices ? _cpInvoices.length : '…');
  if (_cpTab === 'invoices') {
    var c = document.getElementById('cp-content');
    if (c) c.innerHTML = renderCPInvoices();
  }
}

function renderCPInvoices() {
  if (_cpInvoices === null)
    return '<div style="color:#90a4ae;padding:20px;text-align:center">Loading invoice history…</div>';
  var invs = _cpInvoices;
  if (!invs.length)
    return '<div style="color:#90a4ae;padding:20px;text-align:center">No invoices for this customer yet.</div>';
  var statusColors = { paid:'#2e7d32', partial:'#e65100', unpaid:'#c62828', sent:'#c62828', open:'#c62828', void:'#90a4ae', draft:'#78909c' };   // r654: + sent, open (legacy recurring), draft
  var sorted = invs.slice().sort(function(a,b){ return String(b.date||'').localeCompare(String(a.date||'')); });
  // r654 (rule 214, same as the Invoices page): a draft hasn't gone out and a void is cancelled — neither is billed or
  // owed. Open = what is still owed after payments on invoices that went out. Before r654 the draft counted as open
  // (Test Customer 33: Open $218 incl. a $12.84 draft) and part payments were ignored.
  var _bal = function(i){ return (typeof _invBalance==='function') ? _invBalance(i) : ((Number(i.total)||0) - (i.status==='paid' ? (Number(i.total)||0) : 0)); };
  var _isDraft = function(i){ return !i.status || i.status==='draft'; };
  var billedInvs = invs.filter(function(i){ return !_isDraft(i) && i.status!=='void'; });
  var total = billedInvs.reduce(function(s,i){ return s + (Number(i.total)||0); }, 0);
  var openBal = billedInvs.filter(function(i){ return i.status!=='paid'; }).reduce(function(s,i){ return s + Math.max(_bal(i), 0); }, 0);
  var draftAmt = invs.filter(_isDraft).reduce(function(s,i){ return s + (Number(i.total)||0); }, 0);
  var _m = function(n){ return '$'+(Math.round(n*100)/100).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}); };
  var head = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;flex-wrap:wrap;gap:6px">'+
      '<div class="cp-section-title" style="margin:0">Invoices ('+invs.length+')</div>'+
      '<div style="font-size:12px;color:#546e7a">Billed <strong>'+_m(total)+'</strong>'+
        (openBal>0.005 ? ' · Open <strong style="color:#c62828">'+_m(openBal)+'</strong>' : '')+
        (draftAmt>0.005 ? ' · Drafts <strong style="color:#78909c">'+_m(draftAmt)+'</strong>' : '')+
      '</div>'+
    '</div>';
  return head + sorted.map(function(inv){
    var sc = statusColors[inv.status] || '#546e7a';
    var jobname = (typeof _invClean==='function'?_invClean((inv.job&&inv.job.name)||inv.jobName||''):((inv.job&&inv.job.name)||inv.jobName||''));
    var idAttr = escHtml(String(inv.id||''));
    return '<div class="cp-quote-row" style="cursor:pointer" onclick="reprintInvoice(\''+idAttr+'\')">'+
        '<div style="flex:1;min-width:0">'+
          '<div style="font-weight:700;font-size:13px">#'+escHtml(String(inv.num||''))+
            (jobname ? ' <span style="font-weight:400;color:#546e7a">— '+escHtml(jobname)+'</span>' : '')+'</div>'+
          '<div style="font-size:11px;color:#546e7a">'+escHtml(String(inv.date||''))+
            (inv.po ? ' · PO '+escHtml(String(inv.po)) : '')+
            (inv.imported ? ' · <span style="color:#90a4ae">imported</span>' : '')+
            ((inv.type==='counter'||inv.counterSale) ? ' · <span style="color:#6a1b9a;font-weight:700">🧾 counter sale</span>' : '')+'</div>'+   /* r654 */
        '</div>'+
        '<div style="text-align:right;white-space:nowrap">'+
          '<div style="font-weight:700;font-size:14px">$'+ (Number(inv.total)||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}) +'</div>'+
          '<span style="background:'+sc+'20;color:'+sc+';border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">'+escHtml(String(inv.status||'unpaid'))+'</span>'+
        '</div>'+
      '</div>';
  }).join('');
}

// ---- WORK ORDER HISTORY (load-on-demand, Phase 2) ----
var _cpWorkOrders = null;   // null = loading, [] = loaded/empty

function _loadCPWorkOrders(customer) {
  _cpWorkOrders = null;
  var forId = customer.id;
  function mem() {
    return (DB.workOrders||[]).filter(function(w){
      return w && (w.customerId===forId ||
        (w.customerName||'').toLowerCase()===(customer.name||'').toLowerCase());
    });
  }
  if (typeof fetchWorkOrdersCloud !== 'function') {
    _cpWorkOrders = mem(); _applyCPWorkOrders(forId); return;
  }
  fetchWorkOrdersCloud({ customerId: forId, limit: 1000 }).then(function(r){
    if (_cpCustomerId !== forId) return;
    var rows = (r && r.data) || [];
    var seen = {}; rows.forEach(function(w){ if(w && w.id) seen[w.id]=1; });
    mem().forEach(function(w){ if(!w.id || !seen[w.id]){ rows.push(w); if(w.id) seen[w.id]=1; } });
    _cpWorkOrders = rows;
    _applyCPWorkOrders(forId);
  }).catch(function(){
    if (_cpCustomerId !== forId) return;
    _cpWorkOrders = mem(); _applyCPWorkOrders(forId);
  });
}

function _applyCPWorkOrders(forId) {
  if (_cpCustomerId !== forId) return;
  var el = document.getElementById('cp-wo-count');
  if (el) el.textContent = '🔨 ' + (_cpWorkOrders ? _cpWorkOrders.length : '…');
  if (_cpTab === 'workorders') {
    var c = document.getElementById('cp-content');
    if (c) c.innerHTML = renderCPWorkOrders();
  }
}

function renderCPWorkOrders() {
  if (_cpWorkOrders === null)
    return '<div style="color:#90a4ae;padding:20px;text-align:center">Loading work-order history…</div>';
  var wos = _cpWorkOrders;
  if (!wos.length)
    return '<div style="color:#90a4ae;padding:20px;text-align:center">No work orders for this customer yet.</div>';
  var statusColors = { 'Invoiced':'#2e7d32', 'No Charge':'#546e7a', 'Completed':'#1565c0', 'Open':'#e65100' };
  var sorted = wos.slice().sort(function(a,b){ return String(b.createdAt||'').localeCompare(String(a.createdAt||'')); });
  return '<div class="cp-section-title">Work Orders ('+wos.length+')</div>'+
    sorted.map(function(wo){
      var sc = statusColors[wo.status] || (typeof _getWOStatusDef==='function' ? (_getWOStatusDef(wo.status).color||'#546e7a') : '#546e7a');
      var desc = (typeof stripHtmlToText==='function' ? stripHtmlToText(wo.description||'') : (wo.description||''));
      var when = (wo.dateClosed || wo.dateOpened || (wo.createdAt ? String(wo.createdAt).slice(0,10) : ''));
      var idAttr = escHtml(String(wo.id||''));
      return '<div class="cp-quote-row" style="cursor:pointer" onclick="closeCustomerProfile();openWorkOrder(\''+idAttr+'\')">'+
          '<div style="flex:1;min-width:0">'+
            '<div style="font-weight:700;font-size:13px">#'+escHtml(String(wo.woNumber||''))+
              (desc ? ' <span style="font-weight:400;color:#546e7a">— '+escHtml(desc.substring(0,70))+'</span>' : '')+'</div>'+
            '<div style="font-size:11px;color:#546e7a">'+escHtml(String(when||''))+
              (wo.serviceRep ? ' · '+escHtml(wo.serviceRep) : '')+
              (wo.invoiceId ? ' · 🧾 invoiced' : '')+'</div>'+
          '</div>'+
          '<span style="background:'+sc+'20;color:'+sc+';border-radius:4px;padding:2px 8px;font-size:10px;font-weight:700;white-space:nowrap">'+escHtml(String(wo.status||''))+'</span>'+
        '</div>';
    }).join('');
}

// ---- CONTACT LINKING ----
function setContactAsDefault(customerId, contactId) {
  var cust = (DB.customers||[]).find(function(c){ return c.id===customerId; });
  if (!cust) return;
  cust.defaultContactId = contactId || null;
  saveDB();
  // r220: persist to the cloud too (was local-only — the default didn't sync or survive a clean load).
  if (typeof _pushCustomerToCloud==='function') _pushCustomerToCloud(cust);
  switchCPTab('contacts');
  showToast(contactId ? 'Default contact updated' : 'Default contact cleared', 'success', 2000);
}

function newContactForCustomer(customerId, customerName) {
  newContact();
  var custSel = document.getElementById('m-ct-custid');
  if (custSel) custSel.value = customerId;
  var coEl = document.getElementById('m-ctco');
  if (coEl) coEl.value = customerName||'';
}

function openQuoteForCustomer(customerName) {
  var cust = (DB.customers||[]).find(function(c){ return (c.name||'').toLowerCase()===(customerName||'').toLowerCase(); });
  closeCustomerProfile();
  // Clear the QQ form to a blank state BEFORE navigating.
  // Without this, any previously-loaded quote's data (customer, contact, line
  // items) stays in the form and the new customer/contact gets injected on top
  // of it — causing cross-contamination between unrelated customers.
  if (typeof clearQQ === 'function') clearQQ(true);
  goPage('qq');
  setTimeout(function(){
    // Clear again after navigation (in case goPage re-renders with stale data)
    if (typeof clearQQ === 'function') clearQQ(true);   // r370: already cleared before navigating — never ask here (an in-app ask would wipe the customer filled in below)
    // r410 (rule 67): a new quote from a customer's profile starts on THAT customer's company letterhead (when the
    // letterhead picker offers that company) — the same rule and check as a quote made from a lead (leads.js).
    var _bs = document.getElementById('qq-brand');
    if (cust && cust.ownerCo && _bs && Array.prototype.some.call(_bs.options, function(o){ return o.value === cust.ownerCo; }) && typeof _applyBrandPickerGate === 'function') {
      _applyBrandPickerGate(cust.ownerCo);
      var _lr = document.getElementById('qq-lr'); if (_lr && typeof companyLaborRate === 'function') _lr.value = companyLaborRate(cust.ownerCo, 'Standard');
    }
    var cnEl = document.getElementById('qq-cn');
    if (cnEl) {
      cnEl.value = customerName;
      // Use selectCustomer if we have the ID — fires alert + fills all fields
      if (cust && typeof selectCustomer === 'function') {
        selectCustomer(cust.id);
      } else {
        cnEl.dispatchEvent(new Event('input'));
      }
    }
  }, 200);
}

// Patch newContact and editContact to populate customer dropdown
var _origNewContact = newContact;
function newContact() {
  // Clear all fields
  ['m-ctname','m-ctph','m-ctem','m-ctco','m-ct-notes','m-ctid'].forEach(function(fid){
    var e=document.getElementById(fid); if(e) e.value='';
  });
  ['m-ctrole','m-ct-type','m-ct-pref'].forEach(function(fid){
    var e=document.getElementById(fid); if(e) e.value='';
  });
  var titleEl=document.getElementById('modal-ct-title'); if(titleEl) titleEl.textContent='New Contact';
  populateContactCustomerDropdown('');
  var dl = document.getElementById('m-ctco-list');
  if (dl) dl.innerHTML=(DB.customers||[]).map(function(c){ return '<option value="'+escHtml(c.name)+'">'; }).join('');
  if (typeof populateDynamicSelects === 'function') populateDynamicSelects();
  openModal('modal-contact');
}

var _origEditContact = editContact;
function editContact(id) {
  var c=(DB.contacts||[]).find(function(x){ return x.id==id; });
  if (!c) return;
  if (typeof btRecord === 'function') btRecord('contact', c.id, c.name||'Contact', c.company||'');   // r708 Backtrack
  function sv(eid,v){ var e=document.getElementById(eid); if(e) e.value=v||''; }
  function sc(eid,v){ var e=document.getElementById(eid); if(e) e.checked=!!v; }
  sv('m-ctname', c.name);
  sv('m-ctco',   c.company);
  sv('m-ctph',   c.phone);
  sv('m-ctphtype', c.phoneType);
  sv('m-ctph2',  c.phone2);
  sv('m-ctph2type', c.phone2Type);
  sv('m-ctem',   c.email);
  sv('m-ct-street', c.street);
  sv('m-ct-city',   c.city);
  sv('m-ct-state',  c.state);
  sv('m-ct-zip',    c.zip);
  sv('m-ct-notes',  c.notes);
  sv('m-ctid',   c.id);
  // Check if this contact is the default for its customer
  var cust = c.customerId ? (DB.customers||[]).find(function(x){ return x.id===c.customerId; }) : null;
  sc('m-ct-isdefault', cust && cust.defaultContactId === c.id);
  var titleEl=document.getElementById('modal-ct-title'); if(titleEl) titleEl.textContent='Edit Contact';
  populateContactCustomerDropdown(c.customerId||'');
  var dl = document.getElementById('m-ctco-list');
  if (dl) dl.innerHTML=(DB.customers||[]).map(function(cx){ return '<option value="'+escHtml(cx.name)+'">'; }).join('');
  if (typeof populateDynamicSelects === 'function') populateDynamicSelects();
  // Re-apply values after selects are populated
  sv('m-ctrole', c.role||c.title);
  sv('m-ct-type',c.contactType);
  sv('m-ct-pref',c.contactPref);
  openModal('modal-contact');
}

function populateContactCustomerDropdown(selectedId) {
  var sel = document.getElementById('m-ct-custid'); if(!sel) return;
  sel.innerHTML='<option value="">— Not linked —</option>';
  (DB.customers||[]).forEach(function(c){
    var opt=document.createElement('option');
    opt.value=c.id; opt.textContent=c.name;
    if(c.id===selectedId) opt.selected=true;
    sel.appendChild(opt);
  });
}

// Patch saveContact to save customerId
var _origSaveContact = saveContact;
function saveContact() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('contact.edit')) { showToast('You do not have permission to add or edit contacts','error'); return; }
  var id   = document.getElementById('m-ctid').value;
  var name = (document.getElementById('m-ctname')||{}).value||'';
  if (!name.trim()) { showToast('Name required','error'); return; }
  if (typeof probidCheckContactFields==='function' && !probidCheckContactFields('modal-contact')) return;
  var custId = (document.getElementById('m-ct-custid')||{}).value||'';
  var isDefault = !!(document.getElementById('m-ct-isdefault')||{}).checked;
  var newId = id || (typeof makeUUID==='function' ? makeUUID() : 'ct-'+Date.now());
  var data = {
    id:          newId,
    name:        name.trim(),
    company:     (document.getElementById('m-ctco')||{}).value||'',
    phone:       (document.getElementById('m-ctph')||{}).value||'',
    phoneType:   (document.getElementById('m-ctphtype')||{}).value||'',
    phone2:      (document.getElementById('m-ctph2')||{}).value||'',
    phone2Type:  (document.getElementById('m-ctph2type')||{}).value||'',
    email:       (document.getElementById('m-ctem')||{}).value||'',
    role:        (document.getElementById('m-ctrole')||{}).value||'',
    title:       (document.getElementById('m-ctrole')||{}).value||'',
    contactType: (document.getElementById('m-ct-type')||{}).value||'',
    contactPref: (document.getElementById('m-ct-pref')||{}).value||'',
    street:      (document.getElementById('m-ct-street')||{}).value||'',
    city:        (document.getElementById('m-ct-city')||{}).value||'',
    state:       (document.getElementById('m-ct-state')||{}).value||'',
    zip:         (document.getElementById('m-ct-zip')||{}).value||'',
    notes:       (document.getElementById('m-ct-notes')||{}).value||'',
    customerId:  custId,
    updatedAt:   new Date().toISOString()   // r26: stamp every edit for last-writer-wins sync
  };
  if (id) { var idx=DB.contacts.findIndex(function(c){ return c.id==id; }); if(idx>=0) DB.contacts[idx]=data; else DB.contacts.push(data); }
  else DB.contacts.push(data);
  // If set as default, mark on the customer record
  if (isDefault && custId) {
    var cust = (DB.customers||[]).find(function(c){ return c.id===custId; });
    if (cust) { cust.defaultContactId = newId; if (typeof _pushCustomerToCloud === 'function') _pushCustomerToCloud(cust); }
  }
  if (typeof _pushContactToCloud === 'function') _pushContactToCloud(data);
  saveDB(); closeModal('modal-contact'); renderContacts();
  if (_cpCustomerId) switchCPTab(_cpTab);
  // If we were editing from the QQ contact dropdown, re-select to refresh the form fields
  if (window._qqEditingContactId && typeof selectContact === 'function') {
    var wasEditing = window._qqEditingContactId;
    window._qqEditingContactId = null;
    setTimeout(function(){ selectContact(wasEditing); }, 100);
  }
  // If we ADDED a new contact from the quote's contact dropdown, link it into the quote.
  if (window._qqAddingContact && typeof selectContact === 'function') {
    window._qqAddingContact = false;
    var _qqNewId = newId;
    setTimeout(function(){ selectContact(_qqNewId); }, 100);
  }
  // If we were editing from the WO contact dropdown, re-populate it
  if (window._woEditingContactId) {
    var woWasEditing = window._woEditingContactId;
    window._woEditingContactId = null;
    setTimeout(function(){
      var custIdEl = document.getElementById('wo-customer-id');
      if (custIdEl && custIdEl.value) {
        _populateWOContacts(custIdEl.value, woWasEditing);
        if (typeof woContactSelect === 'function') woContactSelect(woWasEditing, (DB.contacts.find(function(c){ return c.id===woWasEditing; })||{}).name||'');
      }
    }, 100);
  }
  showToast('"'+name+'" saved','success');
}

function saveContactAndAnother() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('contact.edit')) { showToast('You do not have permission to add or edit contacts','error'); return; }
  var name = (document.getElementById('m-ctname')||{}).value||'';
  if (!name.trim()) { showToast('Name required','error'); return; }
  if (typeof probidCheckContactFields==='function' && !probidCheckContactFields('modal-contact')) return;
  var custId = (document.getElementById('m-ct-custid')||{}).value||'';
  var isDefault = !!(document.getElementById('m-ct-isdefault')||{}).checked;
  var newId = typeof makeUUID==='function' ? makeUUID() : 'ct-'+Date.now();
  var data = {
    id:          newId,
    name:        name.trim(),
    company:     (document.getElementById('m-ctco')||{}).value||'',
    phone:       (document.getElementById('m-ctph')||{}).value||'',
    phoneType:   (document.getElementById('m-ctphtype')||{}).value||'',
    phone2:      (document.getElementById('m-ctph2')||{}).value||'',
    phone2Type:  (document.getElementById('m-ctph2type')||{}).value||'',
    email:       (document.getElementById('m-ctem')||{}).value||'',
    role:        (document.getElementById('m-ctrole')||{}).value||'',
    title:       (document.getElementById('m-ctrole')||{}).value||'',
    contactType: (document.getElementById('m-ct-type')||{}).value||'',
    contactPref: (document.getElementById('m-ct-pref')||{}).value||'',
    street:      (document.getElementById('m-ct-street')||{}).value||'',
    city:        (document.getElementById('m-ct-city')||{}).value||'',
    state:       (document.getElementById('m-ct-state')||{}).value||'',
    zip:         (document.getElementById('m-ct-zip')||{}).value||'',
    notes:       (document.getElementById('m-ct-notes')||{}).value||'',
    customerId:  custId
  };
  if (isDefault && custId) {
    var cust2 = (DB.customers||[]).find(function(c){ return c.id===custId; });
    if (cust2) { cust2.defaultContactId = newId; if (typeof _pushCustomerToCloud === 'function') _pushCustomerToCloud(cust2); }
  }
  DB.contacts.push(data);
  if (typeof _pushContactToCloud === 'function') _pushContactToCloud(data);
  saveDB(); renderContacts();
  // Clear fields but keep company/customer for next contact at same company
  var keepCo = (document.getElementById('m-ctco')||{}).value||'';
  var keepCustId = custId;
  ['m-ctname','m-ctph','m-ctem','m-ct-notes'].forEach(function(fid){
    var e=document.getElementById(fid); if(e) e.value='';
  });
  ['m-ctrole','m-ct-type','m-ct-pref'].forEach(function(fid){
    var e=document.getElementById(fid); if(e) e.value='';
  });
  document.getElementById('m-ctid').value='';
  var coEl=document.getElementById('m-ctco'); if(coEl) coEl.value=keepCo;
  var cidEl=document.getElementById('m-ct-custid'); if(cidEl) cidEl.value=keepCustId;
  var nameEl=document.getElementById('m-ctname'); if(nameEl) nameEl.focus();
  showToast('"'+name+'" saved — ready for next contact','success');
}

// ---- UPGRADED CONVERT-TO-JOB ----
// Patch the openConvertToJob trigger to populate new fields

function prepareConvertModal(qid) {
  var q=(DB.quotes||[]).find(function(x){return x.id==qid;});
  if(!q) return;
  var el=document.getElementById('ctj-qid'); if(el) el.value=qid;
  _ctjCompanyShow(q);   // r522
  var nm=document.getElementById('ctj-name'); if(nm) nm.value=q.jn||'';
  var cu=document.getElementById('ctj-customer'); if(cu) cu.value=q.cn||'';
  // r339: street only (city/state/zip carry separately) — from the stored parts, which survive a sync.
  var ad=document.getElementById('ctj-address'); if(ad) ad.value=q.adStreet||q.ad||'';
  var st=document.getElementById('ctj-start'); if(st) st.value=getTodayISO();
  // Populate customer datalist
  var cdl=document.getElementById('ctj-cust-list'); if(cdl) cdl.innerHTML=(DB.customers||[]).map(function(c){ return '<option value="'+escHtml(c.name)+'">'; }).join('');
  // Populate tech datalist
  var tdl=document.getElementById('ctj-tech-list'); if(tdl) tdl.innerHTML=(DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'; }).join('');
  // Populate contacts for this customer
  var contactSel=document.getElementById('ctj-contact'); if(contactSel){
    contactSel.innerHTML='<option value="">— None —</option>';
    var custContacts=(DB.contacts||[]).filter(function(c){ return (c.company||'').toLowerCase()===(q.cn||'').toLowerCase()||c.customerId===((DB.customers||[]).find(function(x){ return (x.name||'').toLowerCase()===(q.cn||'').toLowerCase(); })||{}).id; });
    custContacts.forEach(function(c){ var o=document.createElement('option');o.value=c.id;o.textContent=c.name+(c.role?' ('+c.role+')':'');contactSel.appendChild(o); });
    // Pre-select if quote already has a contact
    if(q.contactId) contactSel.value=q.contactId;
  }
}

// r522 (Joe 12/17): a quote converts to a work order under the QUOTE's company. A manager or owner (wo.company_on_convert,
// central matrix) may pick the other company here — never by default, and only after a confirm. Fixed after that.
function _ctjQuoteCo(q){ return (q && (q.brand==='DCC'||q.brand==='TCSS')) ? q.brand : 'TCSS'; }
function _ctjCoName(b){ var d = DB.settings && DB.settings.dccBrand; return b==='DCC' ? ((d && d.cname) || 'DCC') : 'TCSS'; }
function _ctjCompanyShow(q){
  var row=document.getElementById('ctj-co-row'), sel=document.getElementById('ctj-co'), lk=document.getElementById('ctj-co-locked');
  if (!row) return;
  var dccOn = !!(DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname);
  var qb = _ctjQuoteCo(q);
  if (!dccOn) { row.style.display='none'; if (sel) sel.innerHTML=''; return; }
  row.style.display='';
  var can = typeof hasPermission==='function' && hasPermission('wo.company_on_convert');
  if (sel) {
    sel.innerHTML = ['TCSS','DCC'].map(function(b){ return '<option value="'+b+'"'+(b===qb?' selected':'')+'>'+escHtml(_ctjCoName(b))+(b===qb?' (the quote\'s company)':'')+'</option>'; }).join('');
    sel.value = qb; sel.style.display = can ? '' : 'none';
  }
  if (lk) { lk.textContent = _ctjCoName(qb); lk.style.display = can ? 'none' : ''; }
}
function _ctjCompanyPicked(q){
  var sel=document.getElementById('ctj-co');
  var can = typeof hasPermission==='function' && hasPermission('wo.company_on_convert');
  var v = sel && sel.style.display!=='none' ? sel.value : '';
  return (can && (v==='DCC'||v==='TCSS')) ? v : _ctjQuoteCo(q);
}
window._ctjCompanyShow=_ctjCompanyShow; window._ctjCompanyPicked=_ctjCompanyPicked;

// Override confirmConvertJob to use new fields
async function confirmConvertJob() {
  const qid  = document.getElementById('ctj-qid').value;
  const name = document.getElementById('ctj-name').value.trim();
  if (!name) { showToast('Job name is required','error'); return; }
  const q = DB.quotes.find(function(x){ return x.id == qid; });
  if (!q) return;
  if (typeof qaGateOut === 'function' && !(await qaGateOut(q, 'status'))) return;   // r469: same approval gate as every way out
  // r522: the company — the quote's, unless a manager/owner picked the other one and confirms it.
  const woCo = _ctjCompanyPicked(q);
  if (woCo !== _ctjQuoteCo(q)) {
    const okCo = await showConfirm('This was a ' + _ctjCoName(_ctjQuoteCo(q)) + ' quote. You are making it a ' + _ctjCoName(woCo) +
      ' work order.\n\nThe work order and every invoice from it will be ' + _ctjCoName(woCo) + ', and that can\'t be changed later.',
      { title:'Different company than the quote', okLabel:'Yes, make it ' + _ctjCoName(woCo), cancelLabel:'Go back' });
    if (!okCo) return;
  }

  const contactId  = (document.getElementById('ctj-contact')||{}).value||'';
  const contactName= contactId ? ((DB.contacts||[]).find(function(c){ return c.id===contactId; })||{}).name||'' : '';
  const leadTech   = (document.getElementById('ctj-assign')||{}).value||'';
  const address    = (document.getElementById('ctj-address')||{}).value||'';
  const customer   = (document.getElementById('ctj-customer')||{}).value||q.cn||'';
  const createWTP  = (document.getElementById('ctj-create-wtp')||{}).checked||false;

  // Mark quote Won
  q.status    = 'approved';
  q.wonDate   = getTodayISO();
  q.contactId = contactId;

  // r13: The Work Order IS the job now. Quote approval creates ONLY a Work Order —
  // no shadow job. (The jobs table is retired and DB-insert-locked; a job row here
  // would be silently rejected and would only create a half-linked record. Everything
  // the job used to carry is carried on the WO below.)
  const startDate = (document.getElementById('ctj-start')||{}).value||'';
  const woNotes   = (document.getElementById('ctj-notes')||{}).value||'';

  if (!DB.workOrders) DB.workOrders = [];
  var woFloorC = _maxNum(DB.workOrders, function(w){ return w.woNumber; }, /WO-(\d+)/i);
  var woNC = await allocNumber('wo', woFloorC);
  var custMatch = (DB.customers||[]).find(function(c){ return (c.name||'').toLowerCase()===(customer||'').toLowerCase(); });
  var wo = {
    id:            'wo-'+Date.now(),
    woNumber:      'WO-'+woNC,
    customerId:    custMatch ? custMatch.id : null,
    customerName:  customer,
    contactId:     contactId||null,
    contactName:   contactName,
    description:   q.notes||q.scope||name,
    workPerformed: '',
    status:        (typeof _woNewStatusId==='function' ? _woNewStatusId() : 'NEW'),   // r443
    serviceType:   q.jt||'Installation',
    priority:      'Normal',
    serviceRep:    leadTech||null,
    assignedTechs: leadTech ? [leadTech] : [],   // r13: lead tech assigned so the WO shows in the field (was job.assignedTo)
    siteAddr:      address||q.adStreet||q.ad||'',   // r339: street only
    siteId:        q.siteId||'',   // r341: the quote's saved job site carries to the work order
    siteCity:      q.adCity||'',
    siteState:     q.adState||'',
    siteZip:       q.adZip||'',
    // r523 (Joe 12/17): switched to the other company at conversion → that company's standard labor rate (WO-904541 kept
    // the DCC quote's $105 as a TCSS work order). Same company → the quote's rate, as before.
    laborRate:     (woCo !== _ctjQuoteCo(q) && typeof companyLaborRate==='function') ? companyLaborRate(woCo, q.laborClass)
                   : ((typeof resolveLaborRate==='function') ? resolveLaborRate({explicit:q.laborRate}) : (q.laborRate||100)),  // WS-4a: company default, not stray 125
    taxRate:       q.taxRate||0,
    estLaborHours: q.totalLaborHours||0,          // r13: carry the quote's labor estimate (was held on the job)
    scheduledDate: startDate,
    dateRequested: startDate,
    notes:         woNotes,
    quoteId:       qid,
    quoteNumber:   q.num||'',
    brand:         woCo,   // r522: the quote's company, or the one a manager/owner chose and confirmed (was r410: the quote's letterhead)
    invoiceId:     null,
    createdBy:     (_currentUser&&_currentUser.id)||null,
    createdByName: (_currentUser&&_currentUser.full_name)||'System',
    createdAt:     new Date().toISOString(),
    updatedAt:     new Date().toISOString()
  };
  DB.workOrders.unshift(wo);

  // Optionally create WT project — linked straight to the Work Order.
  // r13: was job.id (a shadow-job id the WO could not be found by, so the tech-access
  // model and project<->WO lookups silently failed); now wo.id, which resolves correctly.
  if (createWTP) {
    if (!DB.wtProjects) DB.wtProjects=[];
    DB.wtProjects.push({
      id:        'wtp-'+Date.now(),
      name:      name,
      customer:  customer,
      leadTech:  leadTech,
      startDate: startDate,
      address:   address,
      jobId:     wo.id,     // WO id — the project's link to the Work Order
      woId:      wo.id,
      woNumber:  wo.woNumber,
      systems:   [],
      createdAt: new Date().toISOString()
    });
  }

  // Write-through to cloud immediately: the approved quote and the new Work Order.
  if (typeof _pushQuoteToCloud === 'function') _pushQuoteToCloud(q);
  if (typeof _pushWOToCloud === 'function') _pushWOToCloud(wo);

  saveDB();
  closeModal('modal-convert-job');
  showToast('Work Order '+wo.woNumber+' created ✓','success',5000);
  renderDash();
  renderJobs();
  // r523 (Joe 12/17): the list you converted from didn't update until you left and came back — redraw the Quotes and
  // Work Orders lists too (each only draws if its page is there).
  try { if (typeof renderQuotes === 'function') renderQuotes(); } catch(_){}
  try { if (typeof renderWorkOrders === 'function') renderWorkOrders(); } catch(_){}
  // r523 (Joe 12/17): take you straight to the new work order instead of hunting for it in the list.
  try {
    if (typeof goPage === 'function') goPage('workorders');
    if (typeof openWorkOrder === 'function') setTimeout(function(){ openWorkOrder(wo.id); }, 0);
  } catch(_){}
}

// Wire prepareConvertModal into the convertToJob action

// ============================================================
// END CRM MODULE
