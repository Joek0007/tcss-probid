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
  try { saved._linkedWOs = await siteLinkMatchingWOs(saved); } catch(e){}   // r571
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
    '<input id="se-state" style="'+inp+';text-transform:uppercase" maxlength="2" placeholder="State" value="'+e(v.state)+'"><input id="se-zip" style="'+inp+'" placeholder="Zip" value="'+e(v.zip)+'"></div>'+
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
          showToast('Job site saved'+(saved._linkedWOs ? ' — '+saved._linkedWOs+' open work order'+(saved._linkedWOs>1?'s':'')+' at this address now use it' : ''),'success'); _cpSitesRefresh(); if (typeof onSaved==='function') onSaved(saved); }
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
  // r571: the pin / range / check already in the work order's box go with it to the new site
  var gl = (typeof geoLocRead==='function') ? geoLocRead('wo-geo') : {}; delete gl._geoErr;
  openSiteEditor(null, cid, Object.assign({ street:g('wo-site-addr'), city:g('wo-site-city'), state:g('wo-site-state'), zip:g('wo-site-zip') }, gl), function(saved){
    var hid=document.getElementById('wo-site-id'); if (hid) hid.value = saved.id;
    woSitesRefresh();
    try { var cur=(typeof _woCurrentId!=='undefined' && _woCurrentId) ? (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; }) : null;
          if (typeof woGeoRender==='function') woGeoRender(Object.assign({}, cur||{}, { siteId: saved.id })); } catch(e){}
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
  var _pinned = !(v.lat==null || v.lat==='' || v.lng==null || v.lng==='');
  return '<div id="'+px+'-geo-box" style="margin-top:10px;padding:10px;border-radius:8px;'+geoBoxStyle(_pinned)+'">'+
    '<div style="font-size:12px;font-weight:700;color:#546e7a;margin-bottom:6px">📍 Job site location (for clock-in checks)</div>'+
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">'+
      '<button type="button" class="btn btn-outline btn-sm" id="'+px+'-geo-locate" onclick="geoLocateFromAddress(\''+px+'\')">📍 Locate from address</button>'+
      // r566 (Joe 12/19): the free photos in Pick on map are blurry — open sharp Google Maps, copy the spot, paste it into Latitude
      '<button type="button" class="btn btn-outline btn-sm" id="'+px+'-geo-gmaps" onclick="geoOpenGoogleMaps(\''+px+'\')">🌎 Find in Google Maps</button>'+
    '</div>'+
    // r563 (Joe 12/19): the office sets the spot ahead of time (address or map); standing at the site is only a fallback
    '<div style="font-size:11px;margin:-2px 0 6px"><a href="#" onclick="geoUseMyLocation(\''+px+'\');return false" style="color:#78909c">Standing at the site right now? Use this phone\'s location</a></div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">'+
      '<div><label style="font-size:11px;color:#78909c">Latitude</label><input id="'+px+'-lat" type="number" step="any" style="'+inp+'" value="'+e(v.lat==null?'':v.lat)+'" oninput="geoLocTouched(\''+px+'\')" onpaste="return geoPasteCoords(event,\''+px+'\')"></div>'+
      '<div><label style="font-size:11px;color:#78909c">Longitude</label><input id="'+px+'-lng" type="number" step="any" style="'+inp+'" value="'+e(v.lng==null?'':v.lng)+'" oninput="geoLocTouched(\''+px+'\')"></div>'+
      '<div><label style="font-size:11px;color:#78909c" title="How far from the pin still counts as on site">On-site range (ft)</label><input id="'+px+'-rad" type="number" min="50" max="5000" step="50" style="'+inp+'" placeholder="'+def+' (default)" value="'+e(v.radiusFt==null?'':v.radiusFt)+'"></div>'+
    '</div>'+
    '<div style="font-size:11px;color:#90a4ae;margin-top:3px">Big property? Raise the range (e.g. 1500) so the whole property counts as on site.</div>'+
    // r572 (Joe 12/19): the company setting (Settings → Field Operations: Off / Flag / Block) is in charge. A site only gets an
    // exception when there's a problem there — one checkbox. The Required / Optional choice only matters under Block, so it
    // only shows then.
    ((typeof geoCfg==='function' && geoCfg().mode==='block')
      ? '<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><label style="font-size:11px;color:#78909c">Location check here</label>'+
          '<select id="'+px+'-gf" style="padding:5px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px">'+
            ['required','optional','off'].map(function(k){ return '<option value="'+k+'"'+(k===gf?' selected':'')+'>'+({required:'Block when outside (company setting)',optional:'Only flag here',off:"Don't check GPS location here"})[k]+'</option>'; }).join('')+
          '</select></div>'
      : '<input type="hidden" id="'+px+'-gf" value="'+e(gf)+'">'+
        // r574: inline sizes (a global label/input style drew it as a big box squeezing the words); Joe's wording
        '<div style="display:flex;gap:6px;align-items:center;margin-top:6px;font-size:12px;color:#546e7a;flex-wrap:wrap">'+
          '<input type="checkbox" id="'+px+'-gfoff"'+(gf==='off'?' checked':'')+' style="width:16px;height:16px;min-width:16px;margin:0;padding:0;flex:0 0 auto;cursor:pointer" onchange="var h=document.getElementById(\''+px+'-gf\'); if(h) h.value=this.checked?\'off\':\'required\';">'+
          '<label for="'+px+'-gfoff" style="display:inline;margin:0;font-size:12px;font-weight:600;color:#546e7a;cursor:pointer;width:auto">Don\'t check GPS location at this site</label>'+
          '<span style="color:#90a4ae;font-size:11px">— only if there\'s a problem here, e.g. no GPS signal</span></div>')+
    '<input type="hidden" id="'+px+'-src" value="'+e(v.geoSource||'')+'"><input type="hidden" id="'+px+'-at" value="'+e(v.geoAt||'')+'">'+
    '<div id="'+px+'-geo-msg" style="font-size:12px;color:#546e7a;margin-top:8px">'+geoLocStatusText(v)+'</div>'+
  '</div>';
}
// r571: the work order's box when it is linked to a saved site that has a pin — read-only, the change is made once on the site
function geoSiteLinkedHTML(st, canEdit){
  var e = (typeof escHtml==='function') ? escHtml : function(x){ return String(x==null?'':x); };
  var def = (typeof geoCfg==='function') ? geoCfg().radiusFt : 500;
  var rng = (st.radiusFt!=null && st.radiusFt!=='') ? Number(st.radiusFt).toLocaleString()+' ft' : def.toLocaleString()+' ft (company default)';
  var chk = st.geofence==='off' ? "GPS location isn't checked at this site" : (st.geofence==='optional' ? 'only flagged here' : 'company setting');
  return '<div id="wo-geo-geo-box" style="margin-top:10px;padding:10px;border-radius:8px;'+geoBoxStyle(true)+'">'+
    '<div style="font-size:12px;font-weight:700;color:#546e7a;margin-bottom:6px">📍 Job site location (for clock-in checks)</div>'+
    '<div style="font-size:13px;color:#263238;margin-bottom:4px">Uses the saved job site <b>'+e(st.name||'')+'</b> — on-site range <b>'+e(rng)+'</b> · location check: '+e(chk)+'</div>'+
    '<div style="font-size:12px;color:#546e7a">'+geoLocStatusText({ lat:st.lat, lng:st.lng, geoSource:st.geoSource, geoAt:st.geoAt })+'</div>'+
    (canEdit ? '<div style="margin-top:8px"><button type="button" class="btn btn-outline btn-sm" onclick="woEditLinkedSite()">✏ Change pin or range on the site</button>'+
      ' <span style="font-size:11px;color:#90a4ae">— changes every work order at this site</span></div>' : '')+
  '</div>';
}
function woEditLinkedSite(){
  var cur=(typeof _woCurrentId!=='undefined' && _woCurrentId) ? (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; }) : null;
  var id=(document.getElementById('wo-site-id')||{}).value || (cur&&cur.siteId); if (!id) return;
  openSiteEditor(id, null, null, function(){ try { if (typeof woGeoRender==='function') woGeoRender(Object.assign({}, cur||{}, { siteId:id })); } catch(e){} });
}
function geoLocStatusText(v){
  // r570 (Joe 12/19: "it ought to stand out a little bit more"): a clear green "pinned" badge (or amber "not pinned yet"), then the detail
  var badge = function(bg, fg, bd, txt){ return '<span style="display:inline-block;padding:3px 10px;border-radius:12px;background:'+bg+';color:'+fg+';border:1px solid '+bd+';font-weight:700;font-size:12px;margin-right:6px">'+txt+'</span>'; };
  if (!v || v.lat==null || v.lat==='' || v.lng==null || v.lng==='') return badge('#fff8e1','#8d6e00','#ffe082','⚠ Not pinned yet')+'Clock-ins here aren\'t checked until the job site is pinned.';
  var how = ({address:'from the address', pin:'from a phone at the site', manual:'set by hand'})[v.geoSource] || '';
  var when = v.geoAt ? ' · '+((typeof coDayOf==='function') ? coDayOf(v.geoAt) : String(v.geoAt).slice(0,10)) : '';   // r547: the company's day (rule 148) — slicing showed tomorrow after 7 PM Eastern
  var map = 'https://www.google.com/maps?q='+encodeURIComponent(v.lat+','+v.lng);
  return badge('#e8f5e9','#1b5e20','#a5d6a7','📍 Job site pinned')+(how ? how : '')+when+' · <a href="'+map+'" target="_blank" rel="noopener">check on a map</a>';
}
// r570 (Joe 12/19): the box's outline turns green once the job site has a spot, amber while it has none — easy to pick up at a glance
function geoBoxStyle(pinned){ return pinned ? 'border:2px solid #43a047;background:#f1f8e9' : 'border:2px solid #ffb300;background:#fffdf5'; }
function geoBoxPaint(px){
  try {
    var box=document.getElementById(px+'-geo-box'); if (!box) return;
    var la=document.getElementById(px+'-lat'), ln=document.getElementById(px+'-lng');
    if (!la || !ln) return;   // r571: the linked-site view has no boxes — it is always green
    var pinned = !!(la && ln && String(la.value).trim()!=='' && String(ln.value).trim()!=='');
    box.style.border = pinned ? '2px solid #43a047' : '2px solid #ffb300';
    box.style.background = pinned ? '#f1f8e9' : '#fffdf5';
    // r571: the tag follows the boxes too (live check: outline went amber while the tag still said "pinned")
    var m=document.getElementById(px+'-geo-msg');
    if (m){ var says = /Job site pinned/.test(m.innerHTML);
      if (!pinned && says) m.innerHTML = geoLocStatusText({});
      else if (pinned && !says) m.innerHTML = geoLocStatusText({ lat:la.value, lng:ln.value, geoSource:'manual' }).replace(/ · <a [\s\S]*$/, '')+' — press Save to keep it'; }
  } catch(e){}
}
// r572 (Joe 12/19): a spot filled by paste, from Google Maps, from the address or from the phone fires no "input" event, so the
// work order didn't know it had an unsaved change — closing or leaving gave no warning and the spot was lost.
function _geoMarkUnsaved(px){ try { if (px==='wo-geo' && typeof _woDirty!=='undefined') _woDirty = true; } catch(e){} }
function geoLocTouched(px){ var src=document.getElementById(px+'-src'); if (src) src.value='manual'; var at=document.getElementById(px+'-at'); if (at) at.value=new Date().toISOString(); geoBoxPaint(px); _geoMarkUnsaved(px); }
function geoLocFill(px, v){
  v = v || {};
  var set=function(id,val){ var el=document.getElementById(px+id); if (el) el.value = (val==null?'':val); };
  set('-lat', v.lat); set('-lng', v.lng); set('-rad', v.radiusFt); set('-src', v.geoSource||''); set('-at', v.geoAt||'');
  var gf=document.getElementById(px+'-gf'); if (gf) gf.value = (v.geofence==='optional'||v.geofence==='off') ? v.geofence : 'required';
  var m=document.getElementById(px+'-geo-msg'); if (m) m.innerHTML = geoLocStatusText(v); geoBoxPaint(px);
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
  if (!d.ok) throw new Error(d.message || 'That address was not found — check it, or use 🌎 Find in Google Maps');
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
  if (kind==='wo' && typeof woPinnedSite==='function' && woPinnedSite(o)) return false;   // r571: the linked site's pin is the one used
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
// r569: a spot this customer already has at the same street (another work order or a saved site). Street is compared with
// case, punctuation and common words (Drive/Dr, Street/St, …) evened out, plus the same zip — or the same city when either has
// no zip. Newest spot wins. → {lat,lng,src,from} or null
function _geoStreetKey(v){
  var w = { drive:'dr', street:'st', road:'rd', avenue:'ave', boulevard:'blvd', lane:'ln', court:'ct', circle:'cir', place:'pl', parkway:'pkwy', highway:'hwy', north:'n', south:'s', east:'e', west:'w', suite:'ste' };
  return String(v||'').toLowerCase().replace(/[.,#]/g,' ').split(/\s+/).filter(Boolean).map(function(x){ return w[x]||x; }).join(' ');
}
function geoKnownSpot(o, kind){
  try {
    var cid = o && o.customerId; if (!cid) return null;
    var a = _geoAddrOf(o, kind), st = _geoStreetKey(a.street); if (!st) return null;
    var zip = String(a.zip||'').trim().slice(0,5), city = String(a.city||'').trim().toLowerCase();
    var same = function(b){
      if (_geoStreetKey(b.street) !== st) return false;
      var bz = String(b.zip||'').trim().slice(0,5);
      if (zip && bz) return zip === bz;
      return !!city && city === String(b.city||'').trim().toLowerCase();
    };
    var best = null;
    var take = function(lat, lng, src, at, from){
      if (lat==null || lat==='' || lng==null || lng==='') return;
      if (!best || String(at||'') > String(best.at||'')) best = { lat:Number(lat), lng:Number(lng), src:(['address','pin','manual'].indexOf(src)>=0 ? src : 'manual'), at:at, from:from };
    };
    (typeof DB!=='undefined' && DB.workOrders || []).forEach(function(w){
      if (!w || w.deleted || w.id===o.id || w.customerId!==cid) return;
      if (same(_geoAddrOf(w,'wo'))) take(w.siteLat, w.siteLng, w.siteGeoSource, w.siteGeoAt, w.woNumber||'another work order');
    });
    (typeof DB!=='undefined' && DB.customerSites || []).forEach(function(x){
      if (!x || x.id===o.id || x.customerId!==cid) return;
      if (same(_geoAddrOf(x,'site'))) take(x.lat, x.lng, x.geoSource, x.geoAt, x.name ? ('saved site '+x.name) : 'a saved site');
    });
    return best;
  } catch(e){ return null; }
}
// r571: same place? street (evened out) + zip, or city when either has no zip
function geoSameAddr(a, b){
  if (!a || !b) return false;
  var st=_geoStreetKey(a.street); if (!st || st!==_geoStreetKey(b.street)) return false;
  var az=String(a.zip||'').trim().slice(0,5), bz=String(b.zip||'').trim().slice(0,5);
  if (az && bz) return az===bz;
  var ac=String(a.city||'').trim().toLowerCase(); return !!ac && ac===String(b.city||'').trim().toLowerCase();
}
// r571 (Joe 12/19): the pin and the on-site range live on the customer's saved site. The saved site at this work order's address
// (same customer), or null.
function siteForWO(wo){
  if (!wo || !wo.customerId) return null;
  var a = _geoAddrOf(wo,'wo');
  return (DB.customerSites||[]).find(function(x){ return x && x.customerId===wo.customerId && x.active!==false && !x.dismissed && geoSameAddr(a, _geoAddrOf(x,'site')); }) || null;
}
// the site a work order is linked to, when that site has a pin (then the site's pin + range are the ones used)
function woPinnedSite(wo){
  var st = (wo && wo.siteId && typeof siteById==='function') ? siteById(wo.siteId) : null;
  return (st && st.lat!=null && st.lat!=='' && st.lng!=null && st.lng!=='') ? st : null;
}
// r574 (Joe 12/19: "that should be an automated thing … otherwise I'll be teaching it every single time"): the first time a work
// order is saved with a pin and its customer has no saved site at that address, the site is made from it — pin, range and check
// go with it — and this work order plus the customer's other open ones at that address are linked. Moving the pin later is done
// once, on the site (the work order shows the site's pin with "Change pin or range on the site").
async function woAutoSiteFromPin(wo){
  try {
    if (!wo || !wo.id || wo.siteId || !wo.customerId) return null;
    if (wo.siteLat==null || wo.siteLat==='' || wo.siteLng==null || wo.siteLng==='') return null;
    if (!String(wo.siteAddr||'').trim()) return null;
    if (typeof hasPermission==='function' && !(hasPermission('cust.edit') || hasPermission('wo.edit'))) return null;
    if (typeof _writesBlocked==='function' && _writesBlocked()) return null;
    if (siteForWO(wo)) return null;                                    // already has one (linking happens on save)
    var name = [String(wo.siteAddr||'').trim(), String(wo.siteCity||'').trim()].filter(Boolean).join(', ');
    var site = await sitesSave({ customerId:wo.customerId, name:name, street:wo.siteAddr||'', city:wo.siteCity||'', state:String(wo.siteState||'').toUpperCase(), zip:wo.siteZip||'',
      active:true, dismissed:false, lat:Number(wo.siteLat), lng:Number(wo.siteLng), radiusFt:(wo.siteRadiusFt===''||wo.siteRadiusFt==null)?null:parseInt(wo.siteRadiusFt,10),
      geofence:wo.siteGeofence||'required', geoSource:wo.siteGeoSource||'manual', geoAt:wo.siteGeoAt||new Date().toISOString() });
    return site;   // sitesSave links this WO and the other open ones at the address
  } catch(e){ console.warn('[sites] auto site from pin', e); return null; }
}
// after a site is saved: link this customer's open, unlinked work orders at the same address (site_id only, only where empty)
async function siteLinkMatchingWOs(site){
  try {
    if (!site || !site.id || site.active===false || site.dismissed) return 0;
    if (typeof hasPermission==='function' && !hasPermission('wo.edit')) return 0;
    if (typeof _writesBlocked==='function' && _writesBlocked()) return 0;
    var sa = _geoAddrOf(site,'site');
    var list = (DB.workOrders||[]).filter(function(w){
      if (!w || w.deleted || w.siteId || w.customerId!==site.customerId) return false;
      var open = (typeof _getWOStatusDef==='function') ? !!_getWOStatusDef(w.status).open : true;
      return open && geoSameAddr(_geoAddrOf(w,'wo'), sa);
    });
    if (!list.length) return 0;
    var r = await _sb.from('work_orders').update({ site_id: site.id }).in('id', list.map(function(w){ return w.id; })).is('site_id', null).select('id,updated_at');
    if (r.error) { console.warn('[sites] link WOs', r.error.message); return 0; }
    (r.data||[]).forEach(function(row){
      var w = (DB.workOrders||[]).find(function(x){ return x.id===row.id; }); if (!w) return;
      w.siteId = site.id; if (row.updated_at) w.updatedAt = row.updated_at;
      if (typeof _officeMarkSynced==='function'){ try { _officeMarkSynced('work_orders', w); } catch(e){} }
    });
    if (typeof saveDB==='function'){ try { saveDB(); } catch(e){} }
    return (r.data||[]).length;
  } catch(e){ console.warn('[sites] link WOs', e); return 0; }
}
// → {ok:true,lat,lng} | {ok:false, why:'skip'|'notfound'|'error'|'changed', msg}
async function geoAutoLocate(o, kind){
  if (!geoNeedsPoint(o, kind)) return { ok:false, why:'skip' };
  if (!_geoAutoAllowed(kind)) return { ok:false, why:'skip' };
  var key = kind+':'+o.id; if (_geoAutoBusy[key]) return { ok:false, why:'skip' };
  _geoAutoBusy[key] = true;
  try {
    // r569 (Joe 12/19: "that is an account" — don't make the office find the same building for every work order): the same
    // customer's other work orders and saved sites at the same street are checked FIRST; a spot already set there (by hand, by
    // the address or at the site) is copied with its own source, and the address lookup only runs when there is none.
    var lat, lng, src = 'address', at = new Date().toISOString(), from = null;
    var known = geoKnownSpot(o, kind);
    if (known) { lat = known.lat; lng = known.lng; src = known.src; from = known.from; }
    else {
      var d;
      try { d = await geocodeAddress(_geoAddrOf(o, kind), { auto:true }); }
      catch(e){ return { ok:false, why:/not found|check it/i.test(String(e&&e.message)) ? 'notfound' : 'error', msg:String(e&&e.message||e) }; }
      lat = Math.round(d.lat*1e6)/1e6; lng = Math.round(d.lng*1e6)/1e6;
    }
    var r = (kind==='wo')
      ? await _sb.from('work_orders').update({ site_lat:lat, site_lng:lng, site_geo_source:src, site_geo_at:at }).eq('id', o.id).is('site_lat', null).select('id,updated_at')
      : await _sb.from('customer_sites').update({ lat:lat, lng:lng, geo_source:src, geo_at:at }).eq('id', o.id).is('lat', null).select('id,updated_at');
    if (r.error) return { ok:false, why:'error', msg:r.error.message };
    if (!r.data || !r.data.length) return { ok:false, why:'changed' };   // someone located it first, or the row isn't there
    var list = kind==='wo' ? (DB.workOrders||[]) : (DB.customerSites||[]);
    var loc = list.find(function(x){ return x && x.id===o.id; });
    [loc, o].forEach(function(x){
      if (!x) return;
      if (kind==='wo'){ x.siteLat=lat; x.siteLng=lng; x.siteGeoSource=src; x.siteGeoAt=at; }
      else { x.lat=lat; x.lng=lng; x.geoSource=src; x.geoAt=at; }
      if (r.data[0].updated_at) x.updatedAt = r.data[0].updated_at;   // rule 124: the database's time, so an older download can't win
    });
    if (kind==='wo' && loc && typeof _officeMarkSynced==='function'){ try { _officeMarkSynced('work_orders', loc); } catch(e){} }
    // an editor still open on this record shows the point, so its next Save keeps it
    try {
      var px = 'wo-geo';
      var openId = (kind==='wo' && typeof _woCurrentId!=='undefined') ? _woCurrentId : '';
      var latBox = document.getElementById(px+'-lat');
      if (kind==='wo' && latBox && openId && String(openId)===String(o.id) && !String(latBox.value||'').trim())
        geoLocFill(px, { lat:lat, lng:lng, radiusFt:(document.getElementById(px+'-rad')||{}).value, geofence:(document.getElementById(px+'-gf')||{}).value, geoSource:src, geoAt:at });
    } catch(e){}
    if (typeof saveDB==='function'){ try { saveDB(); } catch(e){} }
    return { ok:true, lat:lat, lng:lng, from:from };
  } finally { delete _geoAutoBusy[key]; }
}
function geoAutoLocateWO(wo){
  return geoAutoLocate(wo, 'wo').then(function(res){
    try { if (res && res.ok && res.from && typeof _woCurrentId!=='undefined' && String(_woCurrentId)===String(wo.id)) showToast((wo.woNumber||'This job')+': location copied from '+res.from+' (same customer, same address)', 'success', 6000); } catch(e){}
    // r555: the person who just saved this job hears when its address can't be put on the map (else clock-ins there are never checked)
    try {
      if (res && (res.why==='notfound' || res.why==='error') && typeof _woCurrentId!=='undefined' && String(_woCurrentId)===String(wo.id))
        showToast((wo.woNumber||'This job')+': the address couldn\'t be found on the map — check the street, city, state and zip, or open the job and use "🌎 Find in Google Maps". Until then clock-ins there aren\'t checked.', 'warning', 9000);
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
    var msg = 'Located '+found+' of '+jobs.length+'.'+(missed.length ? ' Not located: '+missed.join('; ')+' — open each one and fix the address, or use "🌎 Find in Google Maps".' : '')+(noAddr?' '+noAddr+' open job(s) have no full address'+(noAddrList.length?' (street but no state or zip: '+noAddrList.slice(0,12).join(', ')+(noAddrList.length>12?'…':'')+')':'')+'.':'');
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
    geoLocFill(px, { lat:Math.round(d.lat*1e6)/1e6, lng:Math.round(d.lng*1e6)/1e6, radiusFt:rad, geofence:gf, geoSource:'address', geoAt:new Date().toISOString() }); _geoMarkUnsaved(px);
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
  // r567 (Joe 12/19): "nobody's going to get that right without instruction" — the steps come up first, then Google opens
  var old=document.getElementById('geo-gmaps-help'); if (old) old.remove();
  var ov=document.createElement('div'); ov.id='geo-gmaps-help';
  ov.style.cssText='position:fixed;inset:0;z-index:100060;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:12px';
  ov.innerHTML='<div style="background:#fff;border-radius:12px;max-width:460px;width:100%;padding:18px 20px;box-shadow:0 10px 40px rgba(0,0,0,.3);font-size:14px;color:#263238">'+
    '<div style="font-size:16px;font-weight:700;margin-bottom:10px">🌎 Get the job\'s spot from Google Maps</div>'+
    '<ol style="margin:0 0 12px 18px;padding:0;line-height:1.55">'+
      '<li>Google Maps opens in a new tab. Switch it to <b>Satellite</b> (the Layers box, bottom left) so you can see the building.</li>'+
      '<li><b>Right-click on the building itself</b>, right next to the red pin — <b>not on the pin</b> (the pin gives a different menu).</li>'+
      '<li>Click the <b>two numbers at the top of the menu</b> (they look like 35.18, -79.40). That copies them.</li>'+
      '<li>Come back to this tab. <b>Both boxes fill in by themselves</b> (the first time, your browser may ask to let ProBid see what you copied — click Allow). If they don\'t, click in <b>Latitude</b> and paste (Ctrl+V).</li>'+
      '<li>Press <b>Save</b>.</li>'+
    '</ol>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end">'+
      '<button type="button" class="btn btn-outline btn-sm" id="geo-gmaps-cancel">Cancel</button>'+
      '<button type="button" class="btn btn-primary btn-sm" id="geo-gmaps-go">Open Google Maps</button>'+
    '</div></div>';
  document.body.appendChild(ov);
  document.getElementById('geo-gmaps-cancel').onclick=function(){ ov.remove(); };
  document.getElementById('geo-gmaps-go').onclick=function(){
    ov.remove();
    window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q), '_blank', 'noopener');
    var msg=document.getElementById(px+'-geo-msg');
    if (msg) msg.textContent='Waiting for the spot: right-click the building (not the pin) in Google Maps, click the numbers at the top, then come back here — the boxes fill in by themselves (or paste into Latitude), then Save.';
    _geoClipWatch(px, q);
  };
}
// r568 (Joe 12/19): when the person comes back from Google Maps, ProBid reads what they copied and fills both boxes —
// no paste step. Only after "Open Google Maps", only for 10 minutes, only text that is a lat/lng (_geoParseCoords), and
// only if it isn't the same spot Google was opened on (that would be the old point). The browser asks once to allow it;
// if it says no (or the browser can't), the paste into Latitude still works.
var _geoClip = null;
function _geoClipWatch(px, openedQ){
  _geoClipStop();
  _geoClip = { px: px, q: String(openedQ||''), until: Date.now() + 10*60*1000 };
  _geoClip.onBack = function(){ if (document.visibilityState === 'visible') _geoClipTry(); };
  window.addEventListener('focus', _geoClip.onBack);
  document.addEventListener('visibilitychange', _geoClip.onBack);
}
function _geoClipStop(){
  if (!_geoClip) return;
  try { window.removeEventListener('focus', _geoClip.onBack); document.removeEventListener('visibilitychange', _geoClip.onBack); } catch(e){}
  _geoClip = null;
}
async function _geoClipTry(){
  var w = _geoClip; if (!w) return;
  if (Date.now() > w.until) { _geoClipStop(); return; }
  var la = document.getElementById(w.px+'-lat'), ln = document.getElementById(w.px+'-lng');
  if (!la || !ln) { _geoClipStop(); return; }            // the job was closed
  if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') return;
  var txt; try { txt = await navigator.clipboard.readText(); } catch(e) { return; }   // not allowed / tab not focused yet — paste still works
  var c = _geoParseCoords(txt || ''); if (!c) return;     // they haven't copied the numbers yet — wait for the next return
  var o = _geoParseCoords(w.q); if (o && o.lat === c.lat && o.lng === c.lng) return;   // that's the old spot
  la.value = c.lat; ln.value = c.lng;
  geoLocTouched(w.px);
  var msg = document.getElementById(w.px+'-geo-msg'); if (msg) msg.textContent = 'Filled in from Google Maps ('+c.lat+', '+c.lng+') — press Save to keep it.';
  try { showToast('Job spot filled in from Google Maps — press Save', 'success', 5000); } catch(e){}
  _geoClipStop();
}
try { window.geoOpenGoogleMaps = geoOpenGoogleMaps; } catch(_w){}
// r567 (Joe 12/19): the in-app map picker (r563/r565) was removed — its free photos were too blurry to place a building; Google Maps does it.

function geoUseMyLocation(px){
  var msg=document.getElementById(px+'-geo-msg');
  if (!navigator.geolocation){ showToast('This device has no location','error'); return; }
  if (msg) msg.textContent='Getting this device\'s location…';
  navigator.geolocation.getCurrentPosition(function(pos){
    var acc=Math.round(pos.coords.accuracy||0);
    if (acc > 100){ if (msg) msg.textContent='Location too rough (±'+acc+' m) — step outside or try again, or use the address.'; return; }
    var rad=(document.getElementById(px+'-rad')||{}).value, gf=(document.getElementById(px+'-gf')||{}).value;
    geoLocFill(px, { lat:Math.round(pos.coords.latitude*1e6)/1e6, lng:Math.round(pos.coords.longitude*1e6)/1e6, radiusFt:rad, geofence:gf, geoSource:'pin', geoAt:new Date().toISOString() }); _geoMarkUnsaved(px);
    showToast('Location taken (±'+acc+' m) — save to keep it','success');
  }, function(){ if (msg) msg.textContent='Location denied on this device — allow it, or use the address.'; }, {enableHighAccuracy:true,timeout:15000,maximumAge:0});
}
