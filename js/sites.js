// ============================================================
// r341 — SAVED JOB SITES PER CUSTOMER (Joe 2026-12-03)
// A customer can have many places where work happens (property managers, GCs, a contact over several buildings).
// Each site: name, address, optional site contact, access notes (gate code, check-in, parking).
// • Customer profile → "Job Sites" tab: add / edit / retire, per-site history (quotes + work orders), and SUGGESTED
//   sites from addresses already used on this customer's quotes/WOs (office confirms Add or Dismiss — nothing automatic).
// • Quote + Work Order job-site block: "Saved sites" picker (fills the address) + "Save as a site".
//   Records keep their own address AND a site_id link, so editing a site never changes old quotes/WOs.
// Table: public.customer_sites (RLS: signed-in active users only; anonymous denied). Map:
//   claude/MAP-customer-job-sites-list-2026-12-03.md
// ============================================================
var _sitesLoaded = false, _sitesLoading = null;

function _siteRowToObj(r){
  return { id:r.id, customerId:r.customer_id, name:r.name||'', street:r.street||'', city:r.city||'', state:r.state||'',
           zip:r.zip||'', contactId:r.contact_id||'', accessNotes:r.access_notes||'', active:r.active!==false,
           dismissed:!!r.dismissed, ownerCo:r.owner_co||null, updatedAt:r.updated_at,   // r373: + ownerCo
           // GPS step 1: the site's location (null = not located yet) — only when the database has the columns,
           // so a database without them is never sent fields it would refuse
           ...(('lat' in r) ? { lat:(r.lat==null?null:Number(r.lat)), lng:(r.lng==null?null:Number(r.lng)),
               radiusFt:(r.radius_ft==null?null:Number(r.radius_ft)), geofence:r.geofence||'', geoSource:r.geo_source||'', geoAt:r.geo_at||null } : {}) };
}
function _siteObjToRow(s){
  return { id:s.id, customer_id:s.customerId, name:(s.name||'').trim(), street:s.street||null, city:s.city||null,
           state:s.state||null, zip:s.zip||null, contact_id:s.contactId||null, access_notes:s.accessNotes||null,
           active:s.active!==false, dismissed:!!s.dismissed,
           ...(s.ownerCo ? { owner_co: s.ownerCo } : {}),   // r373 omit-on-absent
           // GPS step 1: omit-on-absent — a copy made before the location existed can't wipe it
           ...(('lat' in s) ? { lat: (s.lat===''||s.lat==null) ? null : Number(s.lat) } : {}),
           ...(('lng' in s) ? { lng: (s.lng===''||s.lng==null) ? null : Number(s.lng) } : {}),
           ...(('radiusFt' in s) ? { radius_ft: (s.radiusFt===''||s.radiusFt==null) ? null : parseInt(s.radiusFt,10) } : {}),
           ...(('geofence' in s) ? { geofence: s.geofence || null } : {}),
           ...(('geoSource' in s) ? { geo_source: s.geoSource || null } : {}),
           ...(('geoAt' in s) ? { geo_at: s.geoAt || null } : {}),
           updated_at:new Date().toISOString() };
}
function sitesLoad(force){
  if (_sitesLoaded && !force) return Promise.resolve(DB.customerSites||[]);
  if (_sitesLoading && !force) return _sitesLoading;
  if (typeof _sb==='undefined' || !_sb) return Promise.resolve(DB.customerSites||[]);
  _sitesLoading = _sb.from('customer_sites').select('*').then(function(r){
    if (r && !r.error && r.data){ DB.customerSites = r.data.map(_siteRowToObj); _sitesLoaded = true; }
    else if (r && r.error) console.warn('[sites] load', r.error.message);
    _sitesLoading = null;
    return DB.customerSites||[];
  }, function(e){ _sitesLoading=null; console.warn('[sites] load failed', e); return DB.customerSites||[]; });
  return _sitesLoading;
}
function sitesFor(customerId, includeRetired){
  return (DB.customerSites||[]).filter(function(s){ return s.customerId===customerId && !s.dismissed && (includeRetired || s.active); })
    .sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); });
}
function siteById(id){ return id ? (DB.customerSites||[]).find(function(s){ return s.id===id; }) || null : null; }
function siteAddressText(s){
  if (!s) return '';
  return (typeof quoteSiteAddress==='function') ? quoteSiteAddress({adStreet:s.street, adCity:s.city, adState:s.state, adZip:s.zip})
         : [s.street, s.city, s.state, s.zip].filter(Boolean).join(' ');
}
function _siteAddrKey(street, city, zip){
  return [street, city, zip].map(function(x){ return String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''); }).join('|');
}
async function sitesSave(site){
  if (!site || !site.customerId) throw new Error('No customer');
  if (!String(site.name||'').trim()) throw new Error('Give the site a name');
  if (!site.id) site.id = (typeof makeUUID==='function') ? makeUUID() : ('site-'+Date.now());
  if (typeof coStamp === 'function') coStamp('site', site);   // r373: a new site takes its customer's company
  var r = await _sb.from('customer_sites').upsert(_siteObjToRow(site), {onConflict:'id'}).select('*');
  if (r.error) throw new Error(r.error.message);
  var saved = _siteRowToObj((r.data&&r.data[0]) || _siteObjToRow(site));
  if (!DB.customerSites) DB.customerSites = [];
  var ix = DB.customerSites.findIndex(function(x){ return x.id===saved.id; });
  if (ix>=0) DB.customerSites[ix]=saved; else DB.customerSites.push(saved);
  if (typeof auditLog==='function') { try { auditLog('customer_site_saved','customer',site.customerId,{site:saved.name}); } catch(e){} }
  try { if (typeof geoAutoLocateSite==='function') geoAutoLocateSite(saved); } catch(e){}   // r554: an address with no point is located on its own
  return saved;
}

// ── history + suggestions ──────────────────────────────────────────────────────────────────────────
function _siteQuotes(site){
  return (DB.quotes||[]).filter(function(q){ return q && q.siteId===site.id; });
}
function _siteWOs(site, woList){
  return (woList||DB.workOrders||[]).filter(function(w){ return w && w.siteId===site.id; });
}
// Distinct addresses on this customer's quotes/WOs that are not already a site (saved, retired or dismissed).
// r342: two addresses are the same place when the street matches and the city / ZIP match WHERE BOTH SIDES HAVE THEM.
// Live 2026-12-04: work orders stored "1 Main St" with no city/ZIP, the customer had "1 Main St, Asheboro 27201", and the
// old exact street|city|zip key treated them as different — so the customer's own office was suggested as a job site.
function _siteNorm(x){ return String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''); }
function _siteSameAddr(a, b){
  if (!a || !b) return false;
  var sa=_siteNorm(a.street), sb=_siteNorm(b.street);
  if (!sa || sa!==sb) return false;
  var ca=_siteNorm(a.city), cb=_siteNorm(b.city), za=_siteNorm(a.zip), zb=_siteNorm(b.zip);
  if (ca && cb && ca!==cb) return false;
  if (za && zb && za!==zb) return false;
  return true;
}
// Distinct addresses on this customer's quotes/WOs that are not already a site (saved, retired or dismissed)
// and are not the customer's own address.
function sitesSuggest(customer, woList){
  if (!customer) return [];
  var known = (DB.customerSites||[]).filter(function(s){ return s.customerId===customer.id; });
  var own = { street: customer.street||customer.address, city: customer.city, zip: customer.zip };
  var out = [];
  function add(street, city, state, zip, from){
    if (!String(street||'').trim()) return;
    var cand = { street:street, city:city, zip:zip };
    if (_siteSameAddr(cand, own)) return;
    if (known.some(function(k){ return _siteSameAddr(cand, k); })) return;
    var hit = out.find(function(o){ return _siteSameAddr(cand, o); });
    if (hit) {   // same place seen again — count it, and keep the fullest version of the address
      hit.uses++;
      if (!hit.city && city) hit.city = city;
      if (!hit.state && state) hit.state = state;
      if (!hit.zip && zip) hit.zip = zip;
      return;
    }
    out.push({ street:street, city:city||'', state:state||'', zip:zip||'', uses:1, from:from });
  }
  var cname = (customer.name||'').toLowerCase();
  (DB.quotes||[]).forEach(function(q){
    if (!q || !(q.customerId===customer.id || (q.cn||'').toLowerCase()===cname)) return;
    add(q.adStreet || (q.adCity||q.adZip ? '' : q.ad), q.adCity, q.adState, q.adZip, 'quote '+(q.num||''));
  });
  (woList||DB.workOrders||[]).forEach(function(w){
    if (!w || !(w.customerId===customer.id || (w.customerName||'').toLowerCase()===cname)) return;
    add(w.siteAddr, w.siteCity, w.siteState, w.siteZip, 'work order '+(w.woNumber||''));
  });
  return out.sort(function(a,b){ return b.uses-a.uses; });
}

// ── customer profile tab ───────────────────────────────────────────────────────────────────────────
function renderCPSites(customer){
  if (!_sitesLoaded){ sitesLoad().then(function(){ if (typeof _cpTab!=='undefined' && _cpTab==='sites' && typeof switchCPTab==='function') switchCPTab('sites'); }); return '<div style="padding:20px;color:#90a4ae">Loading job sites…</div>'; }
  var e = (typeof escHtml==='function') ? escHtml : function(x){ return String(x||''); };
  var woList = (typeof _cpWorkOrders!=='undefined' && Array.isArray(_cpWorkOrders)) ? _cpWorkOrders : (DB.workOrders||[]);
  var sites = sitesFor(customer.id, true);
  var canEdit = (typeof hasPermission!=='function') || hasPermission('cust.edit');
  var html = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">'+
    '<div style="font-size:13px;color:#546e7a">Places where work is done for this customer. Pick one on a quote or work order to fill the job site.</div>'+
    (canEdit ? '<button class="btn btn-primary btn-sm" onclick="openSiteEditor(null,\''+e(customer.id)+'\')">+ Add job site</button>' : '')+'</div>';
  if (!sites.length) html += '<div style="padding:14px;background:#f8fafc;border-radius:8px;color:#78909c;font-size:13px">No saved job sites yet.</div>';
  sites.forEach(function(s){
    var qs=_siteQuotes(s), ws=_siteWOs(s, woList);
    var ct = s.contactId ? (DB.contacts||[]).find(function(c){ return c.id===s.contactId; }) : null;
    html += '<div style="border:1px solid #e0e7ef;border-radius:10px;padding:12px 14px;margin-bottom:8px;'+(s.active?'':'opacity:.55;background:#fafafa')+'">'+
      '<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">'+
        '<div><div style="font-weight:800;color:#1a2332">🏢 '+e(s.name)+(s.active?'':' <span style="font-size:11px;color:#90a4ae">(retired)</span>')+'</div>'+
        '<div style="font-size:13px;color:#546e7a;margin-top:2px">'+e(siteAddressText(s)||'No address')+'</div>'+
        (ct?'<div style="font-size:12px;color:#1565c0;margin-top:2px">👤 '+e(ct.name)+(ct.phone?' · '+e(ct.phone):'')+'</div>':'')+
        (s.accessNotes?'<div style="font-size:12px;color:#6d4c41;background:#fff8e1;border-radius:6px;padding:4px 8px;margin-top:6px">🔑 '+e(s.accessNotes)+'</div>':'')+
        '</div>'+
        (canEdit ? '<div style="display:flex;gap:6px;flex-shrink:0"><button class="btn btn-ghost btn-sm" onclick="openSiteEditor(\''+e(s.id)+'\')">✏ Edit</button>'+
          '<button class="btn btn-ghost btn-sm" onclick="siteSetActive(\''+e(s.id)+'\','+(s.active?'false':'true')+')">'+(s.active?'Retire':'Restore')+'</button></div>' : '')+
      '</div>'+
      '<div style="font-size:12px;color:#78909c;margin-top:8px">📋 '+qs.length+' quote'+(qs.length===1?'':'s')+' · 🔨 '+ws.length+' work order'+(ws.length===1?'':'s')+'</div>'+
      ((qs.length||ws.length) ? '<div style="font-size:12px;margin-top:4px;display:flex;flex-wrap:wrap;gap:6px">'+
        qs.slice(0,12).map(function(q){ return '<span style="background:#e3f2fd;color:#1565c0;border-radius:4px;padding:1px 6px;cursor:pointer" onclick="closeCustomerProfile&&closeCustomerProfile();editQuote&&editQuote(\''+e(q.id)+'\')">'+e(q.num||'Quote')+'</span>'; }).join('')+
        ws.slice(0,12).map(function(w){ return '<span style="background:#fff3e0;color:#e65100;border-radius:4px;padding:1px 6px;cursor:pointer" onclick="closeCustomerProfile&&closeCustomerProfile();openWorkOrder&&openWorkOrder(\''+e(w.id)+'\')">'+e(w.woNumber||'WO')+'</span>'; }).join('')+'</div>' : '')+
    '</div>';
  });
  var sug = canEdit ? sitesSuggest(customer, woList) : [];
  if (sug.length){
    html += '<div style="margin-top:16px;font-size:12px;font-weight:800;color:#546e7a;text-transform:uppercase;letter-spacing:.5px">Suggested from past quotes &amp; work orders</div>'+
      '<div style="font-size:12px;color:#90a4ae;margin-bottom:6px">Addresses already used for this customer. Add the ones that are real job sites.</div>';
    sug.slice(0,15).forEach(function(g, i){
      var addr = siteAddressText({street:g.street, city:g.city, state:g.state, zip:g.zip});
      html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border:1px dashed #cfd8dc;border-radius:8px;padding:8px 12px;margin-bottom:6px">'+
        '<div><div style="font-size:13px;color:#37474f">'+e(addr)+'</div><div style="font-size:11px;color:#90a4ae">used '+g.uses+'× · e.g. '+e(g.from)+'</div></div>'+
        '<div style="display:flex;gap:6px;flex-shrink:0"><button class="btn btn-outline btn-sm" onclick="siteFromSuggestion('+i+')">+ Add</button>'+
        '<button class="btn btn-ghost btn-sm" onclick="siteDismissSuggestion('+i+')">Dismiss</button></div></div>';
    });
    window._siteSuggestCache = { customerId: customer.id, list: sug };
  } else { window._siteSuggestCache = { customerId: customer.id, list: [] }; }
  return html;
}
function _cpSitesRefresh(){ if (typeof _cpTab!=='undefined' && _cpTab==='sites' && typeof switchCPTab==='function') switchCPTab('sites'); }
function siteFromSuggestion(i){
  var c = window._siteSuggestCache; if (!c || !c.list[i]) return;
  var g = c.list[i];
  openSiteEditor(null, c.customerId, { street:g.street, city:g.city, state:g.state, zip:g.zip });
}
async function siteDismissSuggestion(i){
  var c = window._siteSuggestCache; if (!c || !c.list[i]) return;
  var g = c.list[i];
  try { await sitesSave({ customerId:c.customerId, name:'(dismissed) '+(g.street||''), street:g.street, city:g.city, state:g.state, zip:g.zip, active:false, dismissed:true });
        showToast('Suggestion dismissed','success'); _cpSitesRefresh(); }
  catch(e){ showToast('Could not dismiss: '+e.message,'error'); }
}
async function siteSetActive(id, on){
  var s = siteById(id); if (!s) return;
  var copy = Object.assign({}, s, { active: !!on });
  try { await sitesSave(copy); showToast(on?'Site restored':'Site retired — kept on past quotes and work orders','success'); _cpSitesRefresh(); }
  catch(e){ showToast('Could not update: '+e.message,'error'); }
}

// ── site editor (add / edit) ───────────────────────────────────────────────────────────────────────
// onSaved(site) is called after a successful save (used by the quote / WO "Save as a site" buttons).
function openSiteEditor(siteId, customerId, prefill, onSaved){
  var s = siteId ? siteById(siteId) : null;
  var cid = s ? s.customerId : customerId;
  if (!cid){ showToast('Pick the customer first','warning'); return; }
  var v = s || Object.assign({ name:'', street:'', city:'', state:'', zip:'', contactId:'', accessNotes:'' }, prefill||{});
  var e = (typeof escHtml==='function') ? escHtml : function(x){ return String(x||''); };
  var contacts = (DB.contacts||[]).filter(function(c){ return c.customerId===cid; });
  var old = document.getElementById('modal-site-editor'); if (old) old.remove();
  var inp = 'width:100%;padding:8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;box-sizing:border-box';
  var html = '<div class="modal-overlay open" id="modal-site-editor" style="z-index:12000" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box sm" style="max-width:480px"><div class="modal-head"><h3>🏢 '+(s?'Edit job site':'New job site')+'</h3>'+
    '<button class="btn-icon" onclick="document.getElementById(\'modal-site-editor\').remove()">✕</button></div><div class="modal-body">'+
    '<label style="font-size:12px;font-weight:700;color:#546e7a">Site name *</label><input id="se-name" style="'+inp+'" placeholder="e.g. Main St building, Greensboro warehouse" value="'+e(v.name)+'">'+
    '<label style="font-size:12px;font-weight:700;color:#546e7a;margin-top:8px;display:block">Street</label><input id="se-street" style="'+inp+'" value="'+e(v.street)+'">'+
    '<div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:6px;margin-top:6px"><input id="se-city" style="'+inp+'" placeholder="City" value="'+e(v.city)+'">'+
    '<input id="se-state" style="'+inp+';text-transform:uppercase" maxlength="2" placeholder="ST" value="'+e(v.state)+'"><input id="se-zip" style="'+inp+'" placeholder="Zip" value="'+e(v.zip)+'"></div>'+
    '<label style="font-size:12px;font-weight:700;color:#546e7a;margin-top:8px;display:block">Site contact (optional)</label><select id="se-contact" style="'+inp+'"><option value="">— none —</option>'+
      contacts.map(function(c){ return '<option value="'+e(c.id)+'"'+(c.id===v.contactId?' selected':'')+'>'+e(c.name)+'</option>'; }).join('')+'</select>'+
    '<label style="font-size:12px;font-weight:700;color:#546e7a;margin-top:8px;display:block">Access notes (gate code, check-in, parking)</label><textarea id="se-notes" rows="3" style="'+inp+'">'+e(v.accessNotes)+'</textarea>'+
    geoLocBlockHTML('se', v)+   // GPS step 1: where the site is (for clock-in checks)
    '<div style="font-size:11px;color:#90a4ae;margin-top:6px">Editing a site never changes past quotes or work orders — they keep the address they had.</div>'+
    '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn btn-ghost" onclick="document.getElementById(\'modal-site-editor\').remove()">Cancel</button>'+
    '<button class="btn btn-primary" id="se-save">💾 Save site</button></div></div></div></div>';
  var w = document.createElement('div'); w.innerHTML = html; document.body.appendChild(w.firstChild);
  document.getElementById('se-save').onclick = async function(){
    var g = function(id){ return (document.getElementById(id)||{}).value||''; };
    var site = Object.assign({}, s||{}, { customerId:cid, name:g('se-name').trim(), street:g('se-street').trim(), city:g('se-city').trim(),
      state:g('se-state').trim().toUpperCase(), zip:g('se-zip').trim(), contactId:g('se-contact'), accessNotes:g('se-notes').trim(), active: s ? s.active : true, dismissed:false }, geoLocRead('se', s));
    if (!site.name){ showToast('Give the site a name','error'); return; }
    if (site._geoErr){ showToast(site._geoErr,'error'); return; } delete site._geoErr;
    this.disabled = true;
    try { var saved = await sitesSave(site); document.getElementById('modal-site-editor').remove();
          showToast('Job site saved','success'); _cpSitesRefresh(); if (typeof onSaved==='function') onSaved(saved); }
    catch(err){ this.disabled=false; showToast('Could not save: '+err.message,'error'); }
  };
  setTimeout(function(){ var n=document.getElementById('se-name'); if(n) n.focus(); }, 50);
}

// ── quote picker ───────────────────────────────────────────────────────────────────────────────────
function qqSitesRefresh(){
  var sel = document.getElementById('qq-site-pick'); if (!sel) return;
  var cid = (document.getElementById('qq-customer-id')||{}).value||'';
  var cur = (document.getElementById('qq-site-id')||{}).value||'';
  function paint(){
    var list = cid ? sitesFor(cid) : [];
    var e = (typeof escHtml==='function') ? escHtml : function(x){ return String(x||''); };
    var curSite = siteById(cur);
    if (curSite && !list.some(function(s){ return s.id===cur; })) list = list.concat([curSite]);   // a retired site still shows on old quotes
    sel.innerHTML = '<option value="">'+(cid ? (list.length ? '— Saved sites ('+list.length+') —' : '— No saved sites yet —') : '— Pick the customer first —')+'</option>'+
      list.map(function(s){ return '<option value="'+e(s.id)+'">'+e(s.name)+(siteAddressText(s)?' — '+e(siteAddressText(s)):'')+'</option>'; }).join('');
    sel.value = cur && list.some(function(s){ return s.id===cur; }) ? cur : '';
    // r443: job details are the office's — locked for anyone without Edit WO Details (and on a closed WO), like the address boxes
    var noEdit = (typeof hasPermission==='function' && !hasPermission('wo.edit'));
    var wo = (typeof _woCurrentId!=='undefined' && _woCurrentId && typeof DB!=='undefined') ? (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; }) : null;
    var locked = noEdit || (wo && typeof _isWOLocked==='function' && _isWOLocked(wo));
    sel.disabled = !cid || locked;
    sel.style.background = locked ? '#f5f5f5' : '';
  }
  paint();
  if (!_sitesLoaded) sitesLoad().then(paint);
}
function qqPickSite(){
  var sel = document.getElementById('qq-site-pick'); var s = siteById(sel && sel.value);
  var hid = document.getElementById('qq-site-id');
  if (!s){ if (hid) hid.value=''; return; }
  if (typeof _qqSiteFill==='function'){ _qqSiteFill({ street:s.street, city:s.city, state:s.state, zip:s.zip }, true); _qqSiteSetAuto(false); _qqSiteHint(); }
  if (hid) hid.value = s.id;
  if (typeof setQQDirty==='function') setQQDirty(true, 'job site picked');
}
function qqSaveSiteFromQuote(){
  var cid = (document.getElementById('qq-customer-id')||{}).value||'';
  var g = function(id){ return (document.getElementById(id)||{}).value||''; };
  if (!g('qq-ad').trim()){ showToast('Type the job site address first','warning'); return; }
  openSiteEditor(null, cid, { street:g('qq-ad'), city:g('qq-city'), state:g('qq-state'), zip:g('qq-zip') }, function(saved){
    var hid=document.getElementById('qq-site-id'); if (hid) hid.value = saved.id;
    qqSitesRefresh();
    if (typeof setQQDirty==='function') setQQDirty(true, 'job site saved');
  });
}

// ── work order picker ──────────────────────────────────────────────────────────────────────────────
function woSitesRefresh(){
  var sel = document.getElementById('wo-site-pick'); if (!sel) return;
  var cid = (document.getElementById('wo-customer-id')||{}).value||'';
  var cur = (document.getElementById('wo-site-id')||{}).value||'';
  function paint(){
    var list = cid ? sitesFor(cid) : [];
    var e = (typeof escHtml==='function') ? escHtml : function(x){ return String(x||''); };
    var curSite = siteById(cur);
    if (curSite && !list.some(function(s){ return s.id===cur; })) list = list.concat([curSite]);
    sel.innerHTML = '<option value="">'+(cid ? (list.length ? '— Saved sites ('+list.length+') —' : '— No saved sites yet —') : '— Pick the customer first —')+'</option>'+
      list.map(function(s){ return '<option value="'+e(s.id)+'">'+e(s.name)+(siteAddressText(s)?' — '+e(siteAddressText(s)):'')+'</option>'; }).join('');
    sel.value = cur && list.some(function(s){ return s.id===cur; }) ? cur : '';
    sel.disabled = !cid;
  }
  paint();
  if (!_sitesLoaded) sitesLoad().then(paint);
}
function woPickSite(){
  var sel = document.getElementById('wo-site-pick'); var s = siteById(sel && sel.value);
  var hid = document.getElementById('wo-site-id');
  if (!s){ if (hid) hid.value=''; return; }
  [['wo-site-addr',s.street],['wo-site-city',s.city],['wo-site-state',s.state],['wo-site-zip',s.zip]].forEach(function(p){ var el=document.getElementById(p[0]); if(el) el.value=p[1]||''; });
  if (hid) hid.value = s.id;
  if (typeof geoLocFill==='function') geoLocFill('wo-geo', { lat:s.lat, lng:s.lng, radiusFt:s.radiusFt, geofence:s.geofence, geoSource:s.geoSource, geoAt:s.geoAt });   // GPS step 1
  var info = document.getElementById('wo-site-access'); if (info) info.textContent = s.accessNotes ? '🔑 '+s.accessNotes : '';
}
function woSaveSiteFromWO(){
  var cid = (document.getElementById('wo-customer-id')||{}).value||'';
  var g = function(id){ return (document.getElementById(id)||{}).value||''; };
  if (!g('wo-site-addr').trim()){ showToast('Type the job site address first','warning'); return; }
  openSiteEditor(null, cid, { street:g('wo-site-addr'), city:g('wo-site-city'), state:g('wo-site-state'), zip:g('wo-site-zip') }, function(saved){
    var hid=document.getElementById('wo-site-id'); if (hid) hid.value = saved.id;
    woSitesRefresh();
  });
}
// A typed change to the address after a site was picked unlinks it (the address no longer matches the site).
function _siteUnlinkOnType(hidId, selId){
  var hid=document.getElementById(hidId), sel=document.getElementById(selId);
  if (hid && hid.value){
    hid.value=''; if (sel) sel.value='';
    // r342: rebuild the picker so it is never left in a stale (disabled / wrong-customer) state after unlinking
    if (selId==='qq-site-pick' && typeof qqSitesRefresh==='function') qqSitesRefresh();
    if (selId==='wo-site-pick' && typeof woSitesRefresh==='function') woSitesRefresh();
  }
}


// ============================================================
// GPS step 1 — a job site's location (MAP-gps-honest-clock-2026-12-17): one block used by the saved-site editor (prefix 'se')
// and the work order's job-site box (prefix 'wo-geo'). Located from the address (server lookup, function 'geocode'),
// or typed, or "I'm standing at it" (this device's GPS). Radius blank = the company default; Required / Optional / Off per site.
// ============================================================
function geoLocBlockHTML(px, v){
  v = v || {};
  var e = (typeof escHtml==='function') ? escHtml : function(x){ return String(x==null?'':x); };
  var inp = 'width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box';
  var gf = (v.geofence==='optional'||v.geofence==='off') ? v.geofence : 'required';
  var def = (typeof geoCfg==='function') ? geoCfg().radiusFt : 500;
  return '<div id="'+px+'-geo-box" style="margin-top:10px;padding:10px;border:1px solid #e0e7ef;border-radius:8px;background:#fafcff">'+
    '<div style="font-size:12px;font-weight:700;color:#546e7a;margin-bottom:6px">📍 Job site location (for clock-in checks)</div>'+
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">'+
      '<button type="button" class="btn btn-outline btn-sm" id="'+px+'-geo-locate" onclick="geoLocateFromAddress(\''+px+'\')">📍 Locate from address</button>'+
      '<button type="button" class="btn btn-outline btn-sm" onclick="geoPickOnMap(\''+px+'\')">🗺 Pick on map</button>'+
      // r566 (Joe 12/19): the free photos in Pick on map are blurry — open sharp Google Maps, copy the spot, paste it into Latitude
      '<button type="button" class="btn btn-outline btn-sm" id="'+px+'-geo-gmaps" onclick="geoOpenGoogleMaps(\''+px+'\')">🌎 Find in Google Maps</button>'+
    '</div>'+
    // r563 (Joe 12/19): the office sets the spot ahead of time (address or map); standing at the site is only a fallback
    '<div style="font-size:11px;margin:-2px 0 6px"><a href="#" onclick="geoUseMyLocation(\''+px+'\');return false" style="color:#78909c">Standing at the site right now? Use this phone\'s location</a></div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">'+
      '<div><label style="font-size:11px;color:#78909c">Latitude</label><input id="'+px+'-lat" type="number" step="any" style="'+inp+'" value="'+e(v.lat==null?'':v.lat)+'" oninput="geoLocTouched(\''+px+'\')" onpaste="return geoPasteCoords(event,\''+px+'\')"></div>'+
      '<div><label style="font-size:11px;color:#78909c">Longitude</label><input id="'+px+'-lng" type="number" step="any" style="'+inp+'" value="'+e(v.lng==null?'':v.lng)+'" oninput="geoLocTouched(\''+px+'\')"></div>'+
      '<div><label style="font-size:11px;color:#78909c">Distance (ft)</label><input id="'+px+'-rad" type="number" min="50" max="5000" step="50" style="'+inp+'" placeholder="'+def+' (default)" value="'+e(v.radiusFt==null?'':v.radiusFt)+'"></div>'+
    '</div>'+
    '<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><label style="font-size:11px;color:#78909c">Location check here</label>'+
      '<select id="'+px+'-gf" style="padding:5px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px">'+
        ['required','optional','off'].map(function(k){ return '<option value="'+k+'"'+(k===gf?' selected':'')+'>'+({required:'Required',optional:'Optional (flag only)',off:'Off'})[k]+'</option>'; }).join('')+
      '</select></div>'+
    '<input type="hidden" id="'+px+'-src" value="'+e(v.geoSource||'')+'"><input type="hidden" id="'+px+'-at" value="'+e(v.geoAt||'')+'">'+
    '<div id="'+px+'-geo-msg" style="font-size:11px;color:#78909c;margin-top:6px">'+geoLocStatusText(v)+'</div>'+
  '</div>';
}
function geoLocStatusText(v){
  if (!v || v.lat==null || v.lat==='' || v.lng==null || v.lng==='') return 'Not located yet — clock-in checks skip this site until it is.';
  var how = ({address:'from the address', pin:'from a phone at the site', manual:'set by hand (map or typed)'})[v.geoSource] || '';
  var when = v.geoAt ? ' · '+((typeof coDayOf==='function') ? coDayOf(v.geoAt) : String(v.geoAt).slice(0,10)) : '';   // r547: the company's day (rule 148) — slicing showed tomorrow after 7 PM Eastern
  var map = 'https://www.google.com/maps?q='+encodeURIComponent(v.lat+','+v.lng);
  return 'Located '+how+when+' · <a href="'+map+'" target="_blank" rel="noopener">check on a map</a>';
}
function geoLocTouched(px){ var src=document.getElementById(px+'-src'); if (src) src.value='manual'; var at=document.getElementById(px+'-at'); if (at) at.value=new Date().toISOString(); }
function geoLocFill(px, v){
  v = v || {};
  var set=function(id,val){ var el=document.getElementById(px+id); if (el) el.value = (val==null?'':val); };
  set('-lat', v.lat); set('-lng', v.lng); set('-rad', v.radiusFt); set('-src', v.geoSource||''); set('-at', v.geoAt||'');
  var gf=document.getElementById(px+'-gf'); if (gf) gf.value = (v.geofence==='optional'||v.geofence==='off') ? v.geofence : 'required';
  var m=document.getElementById(px+'-geo-msg'); if (m) m.innerHTML = geoLocStatusText(v);
}
// read the block into {lat,lng,radiusFt,geofence,geoSource,geoAt}; prev = the record before (unchanged block → same values)
function geoLocRead(px, prev){
  var g=function(id){ return (document.getElementById(px+id)||{}).value; };
  if (g('-lat')===undefined) return {};   // block not on the screen → send nothing (omit-on-absent)
  var la=String(g('-lat')||'').trim(), ln=String(g('-lng')||'').trim(), rd=String(g('-rad')||'').trim();
  var out = { geofence: g('-gf')||'required', geoSource: g('-src')||null, geoAt: g('-at')||null,
              lat: la===''?null:Number(la), lng: ln===''?null:Number(ln), radiusFt: rd===''?null:parseInt(rd,10) };
  if ((la==='') !== (ln==='')) out._geoErr = 'Give both latitude and longitude, or neither';
  else if (out.lat!=null && !(out.lat>=-90 && out.lat<=90 && out.lng>=-180 && out.lng<=180)) out._geoErr = 'That latitude/longitude is not a real place';
  else if (out.radiusFt!=null && !(out.radiusFt>=50 && out.radiusFt<=5000)) out._geoErr = 'Distance must be 50 to 5,000 ft';
  if (out.lat==null){ out.geoSource=null; out.geoAt=null; }
  return out;
}
function _geoAddrFromForm(px){
  var g=function(id){ return String((document.getElementById(id)||{}).value||'').trim(); };
  return px==='se' ? { street:g('se-street'), city:g('se-city'), state:g('se-state'), zip:g('se-zip') }
                   : { street:g('wo-site-addr'), city:g('wo-site-city'), state:g('wo-site-state'), zip:g('wo-site-zip') };
}
// geocodeAddress({street,city,state,zip}) → {lat,lng,matched,provider} — server function 'geocode' (no key on the device)
async function geocodeAddress(a, opts){
  if (!a || !a.street || !(a.zip || (a.city && a.state))) throw new Error('Type the street and the city + state (or zip) first');
  if (typeof _sb==='undefined' || !_sb || !_sb.functions) throw new Error('Not connected — try again when online');
  // r555: auto:true = a lookup the app makes on its own → the server uses the US Census only (OpenStreetMap forbids automatic use)
  var r = await _sb.functions.invoke('geocode', { body: { street:a.street, city:a.city||'', state:a.state||'', zip:a.zip||'', auto: !!(opts && opts.auto) } });
  if (r.error) throw new Error('Address lookup failed — '+(r.error.message||'try again'));
  var d = r.data || {};
  if (!d.ok) throw new Error(d.message || 'That address was not found — check it, or use 🗺 Pick on map');
  return d;
}
// ============================================================
// r554: jobs are located from their address on their own (Joe 12/19: prod had 0 of 7 scheduled jobs located, so Monday's
// clock-ins would not be checked against the job). After a work order or saved site is saved with a street + city/zip and no
// point, the address is looked up and ONLY the point columns are written — and only while the point is still empty, so a
// point the office set by hand or by "I'm at the site" is never replaced. Office people only (the same rights the editor
// needs). Settings → Field Operations "📍 Locate all open jobs" does every open job and saved site at once.
// ============================================================
var _geoAutoBusy = {};
function _geoAddrOf(o, kind){
  return kind==='wo' ? { street:o.siteAddr, city:o.siteCity, state:o.siteState, zip:o.siteZip }
                     : { street:o.street, city:o.city, state:o.state, zip:o.zip };
}
function geoNeedsPoint(o, kind){
  if (!o || o.deleted) return false;
  var lat = kind==='wo' ? o.siteLat : o.lat, gf = kind==='wo' ? o.siteGeofence : o.geofence;
  if (lat!=null && lat!=='') return false;
  if (gf==='off') return false;
  var a = _geoAddrOf(o, kind);
  // r555: the same rule the lookup itself needs — street + zip, or street + city + state (a city with no state or zip can't be looked up)
  return !!(String(a.street||'').trim() && (String(a.zip||'').trim() || (String(a.city||'').trim() && String(a.state||'').trim())));
}
function _geoAutoAllowed(kind){
  if (typeof _sb==='undefined' || !_sb || typeof _currentUser==='undefined' || !_currentUser) return false;
  if (typeof _writesBlocked==='function' && _writesBlocked()) return false;
  if (typeof hasPermission!=='function') return true;
  return kind==='wo' ? hasPermission('wo.edit') : (hasPermission('cust.edit') || hasPermission('wo.edit'));
}
// → {ok:true,lat,lng} | {ok:false, why:'skip'|'notfound'|'error'|'changed', msg}
async function geoAutoLocate(o, kind){
  if (!geoNeedsPoint(o, kind)) return { ok:false, why:'skip' };
  if (!_geoAutoAllowed(kind)) return { ok:false, why:'skip' };
  var key = kind+':'+o.id; if (_geoAutoBusy[key]) return { ok:false, why:'skip' };
  _geoAutoBusy[key] = true;
  try {
    var d;
    try { d = await geocodeAddress(_geoAddrOf(o, kind), { auto:true }); }
    catch(e){ return { ok:false, why:/not found|check it/i.test(String(e&&e.message)) ? 'notfound' : 'error', msg:String(e&&e.message||e) }; }
    var lat = Math.round(d.lat*1e6)/1e6, lng = Math.round(d.lng*1e6)/1e6, at = new Date().toISOString();
    var r = (kind==='wo')
      ? await _sb.from('work_orders').update({ site_lat:lat, site_lng:lng, site_geo_source:'address', site_geo_at:at }).eq('id', o.id).is('site_lat', null).select('id,updated_at')
      : await _sb.from('customer_sites').update({ lat:lat, lng:lng, geo_source:'address', geo_at:at }).eq('id', o.id).is('lat', null).select('id,updated_at');
    if (r.error) return { ok:false, why:'error', msg:r.error.message };
    if (!r.data || !r.data.length) return { ok:false, why:'changed' };   // someone located it first, or the row isn't there
    var list = kind==='wo' ? (DB.workOrders||[]) : (DB.customerSites||[]);
    var loc = list.find(function(x){ return x && x.id===o.id; });
    [loc, o].forEach(function(x){
      if (!x) return;
      if (kind==='wo'){ x.siteLat=lat; x.siteLng=lng; x.siteGeoSource='address'; x.siteGeoAt=at; }
      else { x.lat=lat; x.lng=lng; x.geoSource='address'; x.geoAt=at; }
      if (r.data[0].updated_at) x.updatedAt = r.data[0].updated_at;   // rule 124: the database's time, so an older download can't win
    });
    if (kind==='wo' && loc && typeof _officeMarkSynced==='function'){ try { _officeMarkSynced('work_orders', loc); } catch(e){} }
    // an editor still open on this record shows the point, so its next Save keeps it
    try {
      var px = 'wo-geo';
      var openId = (kind==='wo' && typeof _woCurrentId!=='undefined') ? _woCurrentId : '';
      var latBox = document.getElementById(px+'-lat');
      if (kind==='wo' && latBox && openId && String(openId)===String(o.id) && !String(latBox.value||'').trim())
        geoLocFill(px, { lat:lat, lng:lng, radiusFt:(document.getElementById(px+'-rad')||{}).value, geofence:(document.getElementById(px+'-gf')||{}).value, geoSource:'address', geoAt:at });
    } catch(e){}
    if (typeof saveDB==='function'){ try { saveDB(); } catch(e){} }
    return { ok:true, lat:lat, lng:lng };
  } finally { delete _geoAutoBusy[key]; }
}
function geoAutoLocateWO(wo){
  return geoAutoLocate(wo, 'wo').then(function(res){
    // r555: the person who just saved this job hears when its address can't be put on the map (else clock-ins there are never checked)
    try {
      if (res && (res.why==='notfound' || res.why==='error') && typeof _woCurrentId!=='undefined' && String(_woCurrentId)===String(wo.id))
        showToast((wo.woNumber||'This job')+': the address couldn\'t be found on the map — check the street, city, state and zip, or open the job and use "🗺 Pick on map". Until then clock-ins there aren\'t checked.', 'warning', 9000);
    } catch(e){}
    return res;
  }).catch(function(){ return { ok:false, why:'error' }; });
}
function geoAutoLocateSite(site){ return geoAutoLocate(site, 'site').catch(function(){ return { ok:false, why:'error' }; }); }
// Settings → Field Operations: locate every open job and saved site that has an address and no point
async function geoLocateAllOpen(btn){
  var note = document.getElementById('geo-locate-all-note');
  if (!_geoAutoAllowed('wo')){ showToast('Only office people with Edit Work Orders can locate jobs'+((typeof _writesBlocked==='function'&&_writesBlocked())?' — refresh ProBid first':''),'warning',6000); return; }
  if (btn) btn.disabled = true;
  try {
    if (typeof sitesLoad==='function'){ try { await sitesLoad(true); } catch(e){} }
    var wos = (DB.workOrders||[]).filter(function(w){ return w && !w.deleted && ((typeof _getWOStatusDef==='function') ? !!_getWOStatusDef(w.status).open : true) && geoNeedsPoint(w,'wo'); });
    var sites = (DB.customerSites||[]).filter(function(s){ return s && s.active!==false && !s.dismissed && geoNeedsPoint(s,'site'); });
    var jobs = wos.map(function(w){ return { o:w, k:'wo', label:(w.woNumber||'WO')+' — '+(w.customerName||'') }; })
               .concat(sites.map(function(s){ return { o:s, k:'site', label:'Site: '+(s.name||'') }; }));
    var noAddr = (DB.workOrders||[]).filter(function(w){ return w && !w.deleted && ((typeof _getWOStatusDef==='function') ? !!_getWOStatusDef(w.status).open : true) && (w.siteLat==null||w.siteLat==='') && w.siteGeofence!=='off' && !geoNeedsPoint(w,'wo'); }).length;
    var noAddrList = (DB.workOrders||[]).filter(function(w){ return w && !w.deleted && ((typeof _getWOStatusDef==='function') ? !!_getWOStatusDef(w.status).open : true) && (w.siteLat==null||w.siteLat==='') && w.siteGeofence!=='off' && !geoNeedsPoint(w,'wo') && String(w.siteAddr||'').trim(); }).map(function(w){ return w.woNumber||w.id; });   // r555: has a street but no state/zip — name them
    if (!jobs.length){ if (note) note.textContent = 'Every open job with an address already has a location.'+(noAddr?' '+noAddr+' open job(s) have no full address — add the street and city on the work order.':''); return; }
    var done=0, found=0, missed=[];
    for (var i=0;i<jobs.length;i++){
      if (note) note.textContent = 'Locating '+(i+1)+' of '+jobs.length+'…';
      var res = await geoAutoLocate(jobs[i].o, jobs[i].k); done++;
      if (res.ok) found++; else if (res.why!=='changed' && res.why!=='skip') missed.push(jobs[i].label+(res.why==='notfound'?' (address not found)':' (lookup failed'+(res.msg?': '+String(res.msg).replace(/^Address lookup failed — /,'').slice(0,60):'')+')'));
      await new Promise(function(z){ setTimeout(z, 250); });
    }
    var msg = 'Located '+found+' of '+jobs.length+'.'+(missed.length ? ' Not located: '+missed.join('; ')+' — open each one and fix the address, or use "🗺 Pick on map".' : '')+(noAddr?' '+noAddr+' open job(s) have no full address'+(noAddrList.length?' (street but no state or zip: '+noAddrList.slice(0,12).join(', ')+(noAddrList.length>12?'…':'')+')':'')+'.':'');
    if (note) note.textContent = msg;
    showToast('Located '+found+' of '+jobs.length+' jobs', missed.length?'warning':'success', 6000);
  } finally { if (btn) btn.disabled = false; }
}

async function geoLocateFromAddress(px){
  var btn=document.getElementById(px+'-geo-locate'), msg=document.getElementById(px+'-geo-msg');
  if (btn) btn.disabled=true; if (msg) msg.textContent='Looking up the address…';
  try {
    var d = await geocodeAddress(_geoAddrFromForm(px));
    var rad=(document.getElementById(px+'-rad')||{}).value, gf=(document.getElementById(px+'-gf')||{}).value;
    geoLocFill(px, { lat:Math.round(d.lat*1e6)/1e6, lng:Math.round(d.lng*1e6)/1e6, radiusFt:rad, geofence:gf, geoSource:'address', geoAt:new Date().toISOString() });
    if (msg && d.matched) msg.innerHTML += '<br>Matched: '+((typeof escHtml==='function')?escHtml(d.matched):d.matched)+(d.provider?' ('+d.provider+')':'');
    showToast('Located — save to keep it','success');
  } catch(err){ if (msg) msg.textContent = err.message; showToast(err.message,'error'); }
  finally { if (btn) btn.disabled=false; }
}
// r563 (Joe 12/19: "the office should set it ahead of time, from right in here"): when the address isn't found
// (new streets — The Allison at Fenton, Cary), the office pins the building on a map inside ProBid. OpenStreetMap map,
// a "Find a place" box (one search per press — OpenStreetMap's rules allow a person's own searches, not automatic ones),
// click the building, "Use this spot", then Save. Also: pasting "35.79, -78.78" or a Google Maps link into Latitude
// fills both boxes. Stored like a typed point (source 'manual'); nothing is saved until Save.
function _geoParseCoords(t){
  t = String(t||'');
  var m = t.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || t.match(/[?&]q=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || t.match(/(?:^|[^\d.])(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})(?![\d])/);
  if (!m) return null;
  var la = Number(m[1]), ln = Number(m[2]);
  return (la>=-90 && la<=90 && ln>=-180 && ln<=180) ? { lat: Math.round(la*1e6)/1e6, lng: Math.round(ln*1e6)/1e6 } : null;
}
function geoPasteCoords(ev, px){
  try {
    var t = (ev.clipboardData || window.clipboardData).getData('text');
    var c = _geoParseCoords(t); if (!c) return true;
    ev.preventDefault();
    var la=document.getElementById(px+'-lat'), ln=document.getElementById(px+'-lng');
    if (la) la.value = c.lat; if (ln) ln.value = c.lng;
    geoLocTouched(px);
    var msg=document.getElementById(px+'-geo-msg'); if (msg) msg.textContent='Location pasted — save to keep it.';
    return false;
  } catch(e){ return true; }
}
// r566: opens Google Maps (sharp satellite photos) at this job's point or address in a new tab — no key needed, it is a plain link.
// The person right-clicks the building there, clicks the numbers to copy them, and pastes into Latitude (geoPasteCoords fills both).
function geoOpenGoogleMaps(px){
  var la=document.getElementById(px+'-lat'), ln=document.getElementById(px+'-lng');
  var lat=la&&la.value!==''?Number(la.value):NaN, lng=ln&&ln.value!==''?Number(ln.value):NaN, q;
  if (isFinite(lat) && isFinite(lng)) q = lat+','+lng;
  else { var a=_geoAddrFromForm(px); q=[a.street, a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '); }
  if (!q) { showToast('Type the job address first, then Find in Google Maps', 'warning'); return; }
  window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q), '_blank', 'noopener');
  var msg=document.getElementById(px+'-geo-msg');
  if (msg) msg.textContent='In Google Maps: tap Layers → Satellite, right-click the building, click the numbers at the top to copy them, then come back and paste into Latitude here (both boxes fill), then Save.';
}
try { window.geoOpenGoogleMaps = geoOpenGoogleMaps; } catch(_w){}
var _geoLeafletP = null;
function _geoLoadLeaflet(){
  if (window.L && window.L.map) return Promise.resolve();
  if (_geoLeafletP) return _geoLeafletP;
  _geoLeafletP = new Promise(function(ok, no){
    var css=document.createElement('link'); css.rel='stylesheet'; css.href='https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
    var js=document.createElement('script'); js.src='https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    js.onload=function(){ ok(); }; js.onerror=function(){ _geoLeafletP=null; no(new Error('The map could not load — check the connection')); };
    document.head.appendChild(js);
  });
  return _geoLeafletP;
}
async function geoPickOnMap(px){
  try { await _geoLoadLeaflet(); } catch(e){ showToast(e.message,'error'); return; }
  var old=document.getElementById('geo-map-pick'); if (old) old.remove();
  var a = _geoAddrFromForm(px), addrTxt = [a.street, a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  var e = (typeof escHtml==='function') ? escHtml : function(x){ return String(x==null?'':x); };
  var ov=document.createElement('div'); ov.id='geo-map-pick';
  ov.style.cssText='position:fixed;inset:0;z-index:100060;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:12px';
  ov.innerHTML='<div style="background:#fff;border-radius:10px;width:min(900px,100%);max-height:96%;display:flex;flex-direction:column;overflow:hidden">'+
    '<div style="padding:10px 14px;border-bottom:1px solid #e0e7ef;display:flex;gap:8px;align-items:center;flex-wrap:wrap">'+
      '<b style="font-size:14px">🗺 Pick the job site on the map</b>'+
      '<input id="geo-map-q" type="text" value="'+e(addrTxt)+'" placeholder="Find a place (address, town, zip)" style="flex:1;min-width:180px;padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px">'+
      '<button type="button" class="btn btn-outline btn-sm" id="geo-map-find">Find</button>'+
    '</div>'+
    '<div id="geo-map-el" style="height:min(60vh,520px);width:100%"></div>'+
    '<div style="padding:10px 14px;border-top:1px solid #e0e7ef;display:flex;gap:8px;align-items:center;flex-wrap:wrap">'+
      '<span id="geo-map-msg" style="flex:1;font-size:12px;color:#546e7a">Zoom in and click the building (or its parking lot entrance).</span>'+
      '<button type="button" class="btn btn-ghost btn-sm" id="geo-map-cancel">Cancel</button>'+
      '<button type="button" class="btn btn-primary btn-sm" id="geo-map-use" disabled>Use this spot</button>'+
    '</div></div>';
  document.body.appendChild(ov);
  var la0=Number((document.getElementById(px+'-lat')||{}).value), ln0=Number((document.getElementById(px+'-lng')||{}).value);
  var s=(typeof DB!=='undefined' && DB.settings) || {};
  var start = (isFinite(la0) && isFinite(ln0) && (la0||ln0)) ? [la0, ln0, 18]
            : (isFinite(Number(s.officeGpsLat)) && isFinite(Number(s.officeGpsLng)) && s.officeGpsLat!=null && s.officeGpsLat!=='') ? [Number(s.officeGpsLat), Number(s.officeGpsLng), 10] : [35.5, -79.5, 7];
  var map = L.map('geo-map-el').setView([start[0], start[1]], start[2]);
  // r565 (Joe 12/19: "a hybrid satellite view instead of the abstract one"): a Map / Satellite switch. Satellite = USGS National
  // Map imagery (US government, public domain, no account or key). Its pictures stop at zoom 16 (~2 m per pixel), so closer in
  // it is enlarged — enough to tell one building from the next. Sharper imagery (Esri) needs a company ArcGIS account + key.
  var _osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' });
  var _sat = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, attribution: 'Imagery: USGS The National Map' });
  _osm.addTo(map);
  L.control.layers({ 'Map': _osm, 'Satellite': _sat }, null, { collapsed: false, position: 'topright' }).addTo(map);
  var mk = null, picked = null, msg=document.getElementById('geo-map-msg'), use=document.getElementById('geo-map-use'); use.style.opacity='.45';
  var place = function(lat, lng){ picked = { lat: Math.round(lat*1e6)/1e6, lng: Math.round(lng*1e6)/1e6 }; if (mk) mk.setLatLng([lat,lng]); else mk = L.marker([lat,lng]).addTo(map); use.disabled=false; use.style.opacity='1'; msg.textContent='Picked '+picked.lat+', '+picked.lng+' — click again to move it, then Use this spot.'; };
  if (start[2] === 18) place(start[0], start[1]);
  map.on('click', function(ev){ place(ev.latlng.lat, ev.latlng.lng); });
  var find = async function(){
    var q = String((document.getElementById('geo-map-q')||{}).value||'').trim(); if (!q) return;
    msg.textContent='Finding…';
    try {
      var r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q='+encodeURIComponent(q));
      var d = r.ok ? await r.json() : [];
      if (!d || !d.length) {   // the street may be too new for the map — try just the town / zip
        var q2 = [a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
        if (q2 && q2 !== q) { r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q='+encodeURIComponent(q2)); d = r.ok ? await r.json() : []; if (d && d.length) { map.setView([+d[0].lat, +d[0].lon], 15); msg.textContent='The street isn\'t on the map yet — showing '+q2+'. Zoom in and click the building.'; return; } }
        msg.textContent='Not found — zoom and drag the map to the site, then click it.'; return;
      }
      map.setView([+d[0].lat, +d[0].lon], 18); msg.textContent='Found it — click the exact building, then Use this spot.';
    } catch(e){ msg.textContent='Search didn\'t answer — zoom and drag the map to the site, then click it.'; }
  };
  document.getElementById('geo-map-find').onclick = find;
  document.getElementById('geo-map-q').onkeydown = function(ev){ if (ev.key==='Enter') { ev.preventDefault(); find(); } };
  document.getElementById('geo-map-cancel').onclick = function(){ map.remove(); ov.remove(); };
  use.onclick = function(){
    if (!picked) return;
    var la=document.getElementById(px+'-lat'), ln=document.getElementById(px+'-lng');
    if (la) la.value = picked.lat; if (ln) ln.value = picked.lng;
    geoLocTouched(px);
    var m=document.getElementById(px+'-geo-msg'); if (m) m.innerHTML='Picked on the map — <b>save to keep it</b>.';
    map.remove(); ov.remove();
    showToast('Spot picked — save to keep it','success');
  };
  setTimeout(function(){ try { map.invalidateSize(); } catch(_){} }, 150);
  if (start[2] !== 18 && addrTxt) find();
}
function geoUseMyLocation(px){
  var msg=document.getElementById(px+'-geo-msg');
  if (!navigator.geolocation){ showToast('This device has no location','error'); return; }
  if (msg) msg.textContent='Getting this device\'s location…';
  navigator.geolocation.getCurrentPosition(function(pos){
    var acc=Math.round(pos.coords.accuracy||0);
    if (acc > 100){ if (msg) msg.textContent='Location too rough (±'+acc+' m) — step outside or try again, or use the address.'; return; }
    var rad=(document.getElementById(px+'-rad')||{}).value, gf=(document.getElementById(px+'-gf')||{}).value;
    geoLocFill(px, { lat:Math.round(pos.coords.latitude*1e6)/1e6, lng:Math.round(pos.coords.longitude*1e6)/1e6, radiusFt:rad, geofence:gf, geoSource:'pin', geoAt:new Date().toISOString() });
    showToast('Location taken (±'+acc+' m) — save to keep it','success');
  }, function(){ if (msg) msg.textContent='Location denied on this device — allow it, or use the address.'; }, {enableHighAccuracy:true,timeout:15000,maximumAge:0});
}
