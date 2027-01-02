// r342: a plain 'YYYY-MM-DD' is a CALENDAR DAY — read it as local. new Date('2026-12-04') is UTC midnight, which displays
// as Dec 3 anywhere in the US (live 2026-12-04: every proposal printed its date and valid-until one day early).
// Anything else (full timestamps, Date objects) passes through unchanged.
function calDate(v){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v==null?'':v).trim());
  return m ? new Date(+m[1], +m[2]-1, +m[3]) : new Date(v);
}
// r492: the COMPANY's day (YYYY-MM-DD) a timestamp falls on — Settings → Time & Payroll → time zone, blank = this device.
// A stored timestamp is UTC: slicing its first 10 characters shows TOMORROW after 7 PM Eastern (live 12/13: payroll said
// "Processed … on Mon, Dec 14" at 9:27 PM Sunday). A plain YYYY-MM-DD is already a day and passes through.
// r494: the staff list's readable columns — every column EXCEPT the pay rate, which the database lets only pay viewers read
// (team_rates()). A select('*') on team is refused once the rate column is closed, so team reads name their columns.
var TEAM_COLS = 'id,full_name,role,title,phone,office_phone,email,show_vacation,show_pto,is_active,sms_enabled,invited_at,deleted_at,purged_at,created_at';
// Pay rates for people who may see pay; {} for everyone else (no rate key is then set on a member — never a 65 default,
// so a save from that device can't overwrite the real rate).
async function teamRatesMap(){
  var out = {};
  try {
    if (typeof _canViewPay === 'function' && !_canViewPay()) return out;
    if (typeof _sb === 'undefined' || !_sb) return out;
    var r = await _sb.rpc('team_rates');
    if (r && r.error) {   // older database without team_rates(): read the column as before (pay viewers only)
      var r2 = await _sb.from('team').select('id,rate');
      (r2 && r2.data || []).forEach(function(x){ out[String(x.id)] = x.rate; });
      return out;
    }
    (r && r.data || []).forEach(function(x){ out[String(x.id)] = x.rate; });
  } catch(e){}
  return out;
}
// r495: hire dates are closed like rates. Office people (Manage Team, payroll, time off, all timesheets) get every row;
// anyone else gets only their OWN row (hire date + leave-balance visibility), for their own balance card.
// Returns { id: {hire, sv, sp} }. Missing function (older database) → read the column as before.
function _canSeeHire(){
  try {
    if (typeof hasPermission !== 'function') return false;
    return ['settings.team','payroll.view','leave.approve','time.viewall'].some(function(k){ return hasPermission(k); })
        || (typeof _canViewPay === 'function' && _canViewPay());
  } catch(e){ return false; }
}
async function teamHireMap(){
  var out = {};
  try {
    if (typeof _sb === 'undefined' || !_sb) return out;
    var r = await _sb.rpc('team_hire_dates');
    if (r && r.error) {
      if (!_canSeeHire()) return out;
      var r2 = await _sb.from('team').select('id,hire_date,show_vacation,show_pto');
      (r2 && r2.data || []).forEach(function(x){ out[String(x.id)] = { hire:x.hire_date||'', sv:!!x.show_vacation, sp:!!x.show_pto }; });
      return out;
    }
    (r && r.data || []).forEach(function(x){ out[String(x.id)] = { hire:x.hire_date||'', sv:!!x.show_vacation, sp:!!x.show_pto }; });
  } catch(e){}
  return out;
}
async function teamSaveHire(id, date){
  try {
    if (typeof _sb === 'undefined' || !_sb || !id) return false;
    var r = await _sb.rpc('team_set_hire_date', { p_id: String(id), p_date: date ? String(date).slice(0,10) : null });
    if (r && r.error && (r.error.code === 'PGRST202' || /function .*team_set_hire_date/i.test(r.error.message||''))) {
      var u = await _sb.from('team').update({ hire_date: date || null }).eq('id', String(id));   // database not updated yet
      return !(u && u.error);
    }
    if (r && r.error) { console.warn('[team hire]', r.error.message); return false; }
    return true;
  } catch(e){ console.warn('[team hire]', e && e.message); return false; }
}
// r494: a pay-rate change goes through team_set_rate (pay rights + Manage Team). The rate column is closed to app reads,
// and Postgres refuses an insert-or-update that sets a column the caller can't read — so team saves never carry a rate.
async function teamSaveRate(id, rate){
  try {
    if (typeof _sb === 'undefined' || !_sb || !id || rate == null || rate === '') return false;
    var r = await _sb.rpc('team_set_rate', { p_id: String(id), p_rate: parseFloat(rate) });
    if (r && r.error && (r.error.code === 'PGRST202' || /function .*team_set_rate/i.test(r.error.message||''))) {
      var u = await _sb.from('team').update({ rate: parseFloat(rate) }).eq('id', String(id));   // database not updated yet
      return !(u && u.error);
    }
    if (r && r.error) { console.warn('[team rate]', r.error.message); return false; }
    return true;
  } catch(e){ console.warn('[team rate]', e && e.message); return false; }
}
function coDayOf(ts){
  if (ts == null || ts === '') return '';
  var s = String(ts);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  var d = new Date(s); if (isNaN(d.getTime())) return s.slice(0,10);
  var tz = ''; try { tz = (typeof DB!=='undefined' && DB && DB.settings && DB.settings.payroll && DB.settings.payroll.timeZone) || ''; } catch(e){ tz = ''; }
  if (tz) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit' }).format(d); } catch(e){} }
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
// r344 (Dawn 2026-12-04: "the TOTAL COMMUNICATIONS is huge" in the emailed invoice). Email logos were sized only by CSS
// max-width/max-height, which Outlook for Windows IGNORES — it drew the 1198×163 px logo at full size. Give every
// <img> that has a max-width/max-height but no width attribute real width/height attributes, computed from the
// image's actual size to fit those limits. Any failure leaves the HTML unchanged (never blocks sending).
// r344 (Dawn, INV-13017: "Net 30 — due date blank"): one rule for an invoice's due date from its payment terms.
// Local calendar dates (calDate), never UTC. Unknown terms → '' (left for the user).
var INV_TERMS_DAYS = {'Due on Receipt':0,'Net 15':15,'Net 30':30,'Net 45':45,'Net 60':60,'50% Deposit / 50% on Completion':30};
function invDueFromTerms(dateISO, terms){
  var days = INV_TERMS_DAYS[terms]; if (days === undefined || !dateISO) return '';
  var d = calDate(dateISO); if (isNaN(d)) return '';
  d.setDate(d.getDate() + days);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
// r344: rich text (a WO's Work Performed) → plain text for invoice notes, keeping line breaks (no "&nbsp;" leaks).
function htmlToPlain(s){
  return String(s==null?'':s)
    .replace(/<\s*br\s*\/?>/gi,'\n').replace(/<\/(p|div|li|h\d)>/gi,'\n').replace(/<li[^>]*>/gi,'• ')
    .replace(/<[^>]*>/g,'').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;/g,"'")
    .replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').replace(/[ \t]{2,}/g,' ').trim();
}
async function _emailSizeImgs(html){
  try {
    var tags = String(html||'').match(/<img\b[^>]*>/gi) || [], out = String(html||'');
    for (var k=0; k<tags.length; k++){
      var tag = tags[k];
      if (/\swidth\s*=/i.test(tag)) continue;
      var src = (/\ssrc\s*=\s*"([^"]+)"/i.exec(tag)||[])[1]; if (!src) continue;
      var mw = +((/max-width\s*:\s*(\d+)px/i.exec(tag)||[])[1]||0), mh = +((/max-height\s*:\s*(\d+)px/i.exec(tag)||[])[1]||0);
      if (!mw && !mh) continue;
      var dim = await new Promise(function(res){ var im = new Image(); var t = setTimeout(function(){ res(null); }, 4000);
        im.onload = function(){ clearTimeout(t); res({ w: im.naturalWidth, h: im.naturalHeight }); };
        im.onerror = function(){ clearTimeout(t); res(null); }; im.src = src; });
      if (!dim || !dim.w || !dim.h) continue;
      var sc = Math.min(1, mw ? mw/dim.w : 1, mh ? mh/dim.h : 1);
      var W = Math.max(1, Math.round(dim.w*sc)), H = Math.max(1, Math.round(dim.h*sc));
      var fixed = tag.replace(/^<img\b/i, '<img width="'+W+'" height="'+H+'"').replace(/style\s*=\s*"/i, 'style="width:'+W+'px;height:'+H+'px;');
      out = out.split(tag).join(fixed);
    }
    return out;
  } catch(e){ return html; }
}

// =============================================
// TCSS PROBID v5 — Phase 1 Enhanced
// Stage 1: Margin-Based Pricing Engine (v4)
// Stage 2: Enhanced Save Structure (v4)
// Stage 3: Professional Proposal Output (v4)
// V5-P1: Equipment Rentals, Permits, Margin Floor, Expanded Templates
// =============================================

// LOCAL today as YYYY-MM-DD. Defined here (first-loaded file) so every later module can use it.
// NOT new Date().toISOString() — that returns the UTC date, which rolls to tomorrow in the
// evening for US time zones, making "today" wrong after ~7–8pm Eastern.
function getTodayISO(){ var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }

// ── WS-4a (r78) — ONE tax + labor default resolver, used everywhere a default is chosen ─────────────
// Tax precedence (Joe, 2026-11-06): a TAX-EXEMPT customer is NEVER taxed (0, hard override); otherwise a
// rate EXPLICITLY set on THIS document wins; else the CUSTOMER default; else the ordered fallbacks
// (upstream doc values, then the company default); else 0. This fixes the invoice path, which never
// consulted the customer before, so a customer's default tax now reaches invoices directly.
function _numOrNull(v){ return (v!=null && v!=='' && !isNaN(parseFloat(v))) ? parseFloat(v) : null; }
function resolveTaxRate(opts){
  opts = opts || {};
  var cust = opts.customer || null;
  if (cust && cust.taxExempt) return 0;                        // exempt wins over everything
  var e = _numOrNull(opts.explicit); if (e!=null) return e;     // explicit value already on this document
  if (cust){ var cd = _numOrNull(cust.defaultTaxRate); if (cd!=null) return cd; }  // customer default
  var fb = opts.fallbacks || [];
  for (var i=0;i<fb.length;i++){ var f=_numOrNull(fb[i]); if (f!=null) return f; } // upstream / company fallbacks
  return 0;
}
// r648: ONE tax rule for work orders and their invoices (Joe, 2026-12-24): exempt customer → 0; else the rate on the
// document (work order, then quote) when it is above 0; else the customer default; else the company rate (Settings).
// A blank WO tax box saves as 0 / null, so 0 cannot mean "no tax" here — a customer that pays no tax is marked exempt.
// Before r648 Create Invoice used the WO box only (0%), the WO print showed "None", and the editor used 7%.
function docTaxRate(cust, docRates){
  var pos = (docRates||[]).map(_numOrNull).filter(function(v){ return v!=null && v>0; });
  var co = (typeof DB!=='undefined' && DB.settings) ? DB.settings.taxRate : null;
  return resolveTaxRate({ customer:cust, explicit: pos.length ? pos[0] : null, fallbacks:[ co ] });
}
// Labor rate: explicit on the doc → ordered fallbacks → company setting → 100 (the canonical default; the
// stray hardcoded 125 fallbacks are removed in favor of DB.settings.laborRate).
function resolveLaborRate(opts){
  opts = opts || {};
  var e = _numOrNull(opts.explicit); if (e!=null) return e;
  var fb = opts.fallbacks || [];
  for (var i=0;i<fb.length;i++){ var f=_numOrNull(fb[i]); if (f!=null) return f; }
  var cs = (typeof DB!=='undefined' && DB.settings) ? _numOrNull(DB.settings.laborRate) : null;
  return (cs!=null) ? cs : 100;
}

// ── r233: Brand × work-type labor rate table (the ONE company source for a labor default) ─────
// Seed values; owner-editable in Settings → Quotes. Access control is a flat rate regardless of brand.
var DEFAULT_LABOR_RATES = { TCSS:{ 'Standard':95, 'Access control':125 }, DCC:{ 'Standard':105, 'Access control':125 } };
function ensureLaborModel(){
  if (typeof DB==='undefined' || !DB.settings) return;
  if (!Array.isArray(DB.settings.laborClasses) || !DB.settings.laborClasses.length) DB.settings.laborClasses = ['Standard','Access control'];
  if (!DB.settings.laborRates || typeof DB.settings.laborRates!=='object') DB.settings.laborRates = JSON.parse(JSON.stringify(DEFAULT_LABOR_RATES));
}
// companyLaborRate(brand, laborClass) → one base rate, with graceful fallbacks (class → that brand's
// Standard → company laborRate → 100). brand defaults to TCSS; class defaults to 'Standard'.
function companyLaborRate(brand, laborClass){
  ensureLaborModel();
  var b = (brand==='DCC') ? 'DCC' : 'TCSS';
  var cls = laborClass || 'Standard';
  var tbl = (typeof DB!=='undefined' && DB.settings && DB.settings.laborRates) ? DB.settings.laborRates : DEFAULT_LABOR_RATES;
  var byBrand = tbl[b] || {};
  var v = _numOrNull(byBrand[cls]); if (v!=null) return v;
  var std = _numOrNull(byBrand['Standard']); if (std!=null) return std;
  var cs = (typeof DB!=='undefined' && DB.settings) ? _numOrNull(DB.settings.laborRate) : null;
  return (cs!=null) ? cs : 100;
}
// r319: "is this a STANDARD labor rate?" — the one rule every brand picker uses when TCSS↔DCC is switched
// (quote, invoice, work order). A rate equal to any brand's Standard rate (or the company default) is a
// standard rate and follows the brand; anything else (overtime, a negotiated or hand-typed rate) is custom
// and is never touched.
function _stdLaborRates(){
  var k = [companyLaborRate('TCSS','Standard'), companyLaborRate('DCC','Standard')];
  try { var c = _numOrNull(DB.settings && DB.settings.laborRate); if (c!=null) k.push(c); } catch(e){}
  return k;
}
function _isStdLaborRate(r){
  var v = parseFloat(r); if (isNaN(v)) return false;
  return _stdLaborRates().some(function(k){ return Math.abs(k - v) < 0.005; });
}
function _fmtRate(r){ var v=Math.round((Number(r)||0)*100)/100; return (v%1===0) ? String(v) : v.toFixed(2); }
// Re-price text like "@ $95/hr" when the number is a standard rate (labor line descriptions / invoice notes).
function _repriceRateText(txt, newRate){
  return String(txt==null?'':txt).replace(/@\s*\$\s*(\d+(?:\.\d+)?)\s*\/\s*hr/gi, function(m, n){
    return _isStdLaborRate(n) ? ('@ $'+_fmtRate(newRate)+'/hr') : m;
  });
}
window._isStdLaborRate=_isStdLaborRate; window._repriceRateText=_repriceRateText;

// ---- CONSTANTS ----
// WS-2 (r74) — ENVIRONMENT ISOLATION. staging and prod are served from the same URL, so they also
// shared one browser localStorage. That is how staging/test data bled into prod: records created
// while the browser was pointed at staging sat in the SAME local DB and got pushed to prod on the
// next sync (the 194 junk work orders, and the strandings). Fix: namespace every data-bearing
// localStorage key by environment. PROD KEEPS ITS KEY UNCHANGED ('tcssv8') so no live user is
// migrated or disturbed; only staging moves to a separate '_staging' store that can never push to prod.
// Env is read from the same sticky flag auth.js uses (set synchronously in the <head> before this file).
// r334: SAME rule as auth.js _probidEnvResolve — address ?env= → this TAB's sessionStorage → a 'staging' host/path →
// prod. Never the browser-wide localStorage (it leaked staging into prod tabs). core.js runs before auth.js, so it
// also records the tab's choice, keeping both files on the same environment.
function _probidEnvKeySuffix(){
  var env='';
  try{ var q=(new URLSearchParams(location.search||'').get('env')||'').toLowerCase(); if(q==='staging'||q==='prod') env=q; }catch(e){}
  if(!env){ try{ var t=(sessionStorage.getItem('probid_env')||'').toLowerCase(); if(t==='staging'||t==='prod') env=t; }catch(e){} }
  if(!env){ try{ if(((location.hostname||'')+(location.pathname||'')).toLowerCase().indexOf('staging')>=0) env='staging'; }catch(e){} }
  if(!env) env='prod';
  try{ sessionStorage.setItem('probid_env', env); }catch(e){}
  return env==='staging' ? '_staging' : '';
}
// Append the env suffix to a base localStorage key (prod → unchanged base; staging → base+'_staging').
function _envKey(base){ return base + _probidEnvKeySuffix(); }
const DB_KEY = _envKey('tcssv8');

// ── r373 company separation: which company owns a new record (Addendum 3 rules 56, 66, 67) ──
// The companies are DATA (public.companies); nothing here names a company. A person's companies come from their
// profile (home_company + companies, owner-only at the DB). One-company people never see a choice.
var _CO_REG = null;
function coRegistry(){
  if (_CO_REG) return _CO_REG;
  try { var s = localStorage.getItem(_envKey('probid_companies')); if (s) { _CO_REG = JSON.parse(s) || []; return _CO_REG; } } catch(e){}
  return [];
}
async function coLoadRegistry(){
  try {
    if (typeof _sb === 'undefined' || !_sb) return;
    var r = await _sb.from('companies').select('code,name,short_name,is_active,sort_order,default_installer').eq('is_active', true).order('sort_order');
    if (!r.error && Array.isArray(r.data)) { _CO_REG = r.data; try { localStorage.setItem(_envKey('probid_companies'), JSON.stringify(r.data)); } catch(e){} }
  } catch(e){}
}
function coIsCompany(code){ return !!code && coRegistry().some(function(c){ return c.code === code; }); }
// r375: was named coLabel — that name already belongs to the tenant-name helper further down this file (coLabel(), from
// Settings), whose later declaration won, so every Company option read the tenant name. Never reuse a global name.
function coShortName(code){ var c = coRegistry().find(function(x){ return x.code === code; }); return c ? (c.short_name || c.name || c.code) : (code || ''); }
// { home, list, multi } for the signed-in person. Companies the registry doesn't know are ignored.
function coMine(){
  var u = (typeof _currentUser !== 'undefined' && _currentUser) || {};
  var reg = coRegistry();
  var known = function(c){ return !reg.length || reg.some(function(x){ return x.code === c; }); };
  var list = (Array.isArray(u.companies) ? u.companies : []).filter(known);
  var home = (u.home_company && known(u.home_company)) ? u.home_company : (list[0] || (reg[0] && reg[0].code) || null);
  if (home && list.indexOf(home) < 0) list.unshift(home);
  return { home: home, list: list, multi: list.length > 1 };
}
// A letterhead code counts as a company only if it is a registered company the person belongs to.
function coFromBrand(brand){ var m = coMine(); return (brand && m.list.indexOf(brand) >= 0) ? brand : m.home; }
// r411 (rule 90): the LOGIN id of the person acting now — the signed-in person, or in View As the viewed person when they
// have a login (activateViewAs swaps _currentUser.id to it). Only a real login id (uuid) is ever returned, never a team id.
function coActorId(){
  var id = (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.id) ? String(_currentUser.id) : '';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}
// r411 (rule 89): the company that SENDS a bill = the company whose letterhead it carries (Joe 2026-12-06: DCC sells,
// TCSS installs → DCC bills). A registry lookup by code — never a name test. Unknown letterhead → null (caller falls back).
function coForLetterhead(brand){
  if (!brand) return null;
  var reg = coRegistry();
  if (!reg.length) return null;
  return reg.some(function(c){ return c.code === brand; }) ? brand : null;
}
// Work orders belong to the installing company: the registry's default installer when the person belongs to it.
function coInstaller(){
  var m = coMine(); var d = coRegistry().find(function(c){ return c.default_installer; });
  return (d && m.list.indexOf(d.code) >= 0) ? d.code : m.home;
}
function _coCustomerOf(id){ return id ? (DB.customers||[]).find(function(c){ return String(c.id) === String(id); }) : null; }
function _coWOOf(id){ return id ? (DB.workOrders||[]).find(function(w){ return String(w.id) === String(id); }) : null; }
// Stamp the owning company (and, for customers, the assigned person) on a BRAND-NEW record only — one the cloud has
// never confirmed and that has no company yet. Called by every push builder; an old cached copy is never re-stamped.
function coStamp(kind, rec){
  if (!rec) return null;
  // `_coExisting` = an editor rebuilt an EXISTING record (the rebuild drops `_synced`) — never stamp it either.
  if (rec._coExisting) return rec.ownerCo || null;
  if (kind === 'customer' && !rec.assignedTo && rec._synced !== true && typeof _currentUser !== 'undefined' && _currentUser && _currentUser.id) rec.assignedTo = _currentUser.id;
  if (rec.ownerCo || rec._synced === true) return rec.ownerCo || null;
  var m = coMine(), co = null;
  if (kind === 'quote') co = coFromBrand(rec.brand);
  else if (kind === 'wo') co = coInstaller();
  else if (kind === 'customer') co = m.home;
  else if (kind === 'contact' || kind === 'site') { var c = _coCustomerOf(rec.customerId); co = (c && c.ownerCo) || m.home; }
  else if (kind === 'invoice') { var wi = _coWOOf(rec.woId); co = coForLetterhead(rec.brand) || (wi && wi.ownerCo) || m.home; }   // r411: the bill belongs to its letterhead's company
  else if (kind === 'po') { var w = _coWOOf(rec.woId); co = (w && w.ownerCo) || m.home; }
  else co = m.home;
  if (co) rec.ownerCo = co;
  return co;
}
// A compact "Company" choice — rendered ONLY for people who belong to more than one company.
function coPickerHTML(id, value, onchange){
  var m = coMine(); if (!m.multi) return '';
  var v = (value && m.list.indexOf(value) >= 0) ? value : m.home;
  return '<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#455a64">Company '+
    '<select id="'+id+'" data-co-picker="1"'+(onchange ? ' onchange="'+onchange+'"' : '')+' style="padding:6px 8px;border:1px solid #cfd8dc;border-radius:6px;font-size:13px">'+
    m.list.map(function(c){ return '<option value="'+c+'"'+(c===v?' selected':'')+'>'+coShortName(c)+'</option>'; }).join('')+
    '</select></label>';
}
function coPickerVal(id){ var el = document.getElementById(id); return (el && el.value) ? el.value : null; }
// Fill a placeholder element with the picker (empty for one-company people).
function coMountPicker(wrapId, pickerId, value, onchange){ var w = document.getElementById(wrapId); if (w) w.innerHTML = coPickerHTML(pickerId, value, onchange); }

// ── r376 (rule 70): assigned person ──────────────────────────────────────────────────────────────────────────────────
// Active people (id + name) from list_assignable_people() — readable by any signed-in active user, so the picker and the
// read-only "Assigned to" name work for every role. Reassigning needs cust.reassign (central matrix; the database guard
// trg_b_guard_assigned_to enforces the same permission and never lets an assigned customer go back to nobody).
var _CO_PEOPLE = null, _CO_PEOPLE_LOADING = null;
function coLoadPeople(force){
  if (_CO_PEOPLE && !force) return Promise.resolve(_CO_PEOPLE);
  if (_CO_PEOPLE_LOADING && !force) return _CO_PEOPLE_LOADING;
  if (typeof _sb === 'undefined' || !_sb) return Promise.resolve(_CO_PEOPLE || []);
  _CO_PEOPLE_LOADING = _sb.rpc('list_assignable_people').then(function(r){
    _CO_PEOPLE_LOADING = null;
    if (r && !r.error && Array.isArray(r.data)) _CO_PEOPLE = r.data;
    return _CO_PEOPLE || [];
  }, function(){ _CO_PEOPLE_LOADING = null; return _CO_PEOPLE || []; });
  return _CO_PEOPLE_LOADING;
}
function coPersonName(id){
  if (!id) return '';
  var p = (_CO_PEOPLE || []).find(function(x){ return x.id === id; });
  if (p) return p.full_name || '';
  return (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.id === id) ? (_currentUser.full_name || 'Me') : '';
}
function coCanReassign(){ return typeof hasPermission === 'function' && hasPermission('cust.reassign'); }
// Hand customers over to a person in ONE update of just assigned_to (never the full record, so an old cached copy can't
// undo it). Returns { changed, kept, failed }: "kept" = the database kept the old value (no permission / unknown person).
async function coReassignCustomers(ids, personId){
  var out = { changed: 0, kept: 0, failed: 0, error: null };
  ids = (ids || []).filter(Boolean);
  if (!ids.length || !personId) return out;
  if (!coCanReassign()) { out.kept = ids.length; out.error = 'You do not have permission to reassign customers'; return out; }
  var r;
  try { r = await _sb.from('customers').update({ assigned_to: personId }).in('id', ids).select('id,assigned_to,updated_at'); }   // r454: + updated_at
  catch(e){ r = { error: { message: e.message || String(e) } }; }
  if (r && r.error) { out.failed = ids.length; out.error = r.error.message; return out; }
  var rows = (r && r.data) || [];
  rows.forEach(function(row){
    var c = (DB.customers || []).find(function(x){ return String(x.id) === String(row.id); });
    var from = c ? (c.assignedTo || null) : null;
    if (row.assigned_to === personId) out.changed++; else out.kept++;
    if (c) {
      // Keep the local copy in step. If it had no unsent edits, re-mark it confirmed so the sync doesn't re-send it.
      var clean = false;
      try { clean = (typeof _officeHashFor === 'function') && c._sh && c._sh === _officeHashFor('customers', c); } catch(e){}
      c.assignedTo = row.assigned_to || null;
      // r454: take the database's new "last changed" time. Without it a download that left before this hand-over came back
      // with the OLD copy at the same time, won the newest-wins merge (equal → cloud), and the next save sent it back —
      // measured on prod 12/9: Assign to… 8:57:20, download left 8:57:07, quote save 8:57:44 put A + B back on Joe.
      if (row.updated_at) c.updatedAt = row.updated_at;
      if (clean && typeof _markConfirmed === 'function') { try { _markConfirmed('customers', c); } catch(e){} }
    }
    if (row.assigned_to === personId && from !== personId && typeof auditLog === 'function') {
      // r377: auditLog keeps only old / new / note — put the hand-over there (r376 sent other keys, which were dropped).
      try { auditLog('customer_reassigned', 'customer', row.id, { old: { id: from, name: coPersonName(from) || null }, new: { id: personId, name: coPersonName(personId) || null }, note: 'Customer "'+(c ? c.name : row.id)+'" reassigned from '+(coPersonName(from) || 'nobody')+' to '+(coPersonName(personId) || personId) }); } catch(e){}
    }
  });
  out.failed += Math.max(0, ids.length - rows.length);   // not returned = not visible/updatable for this user
  if (typeof saveDB === 'function') { try { saveDB(); } catch(e){} }
  return out;
}
const ENV_PRESETS = {
  office:   { label:'Office',          margin:35, laborMult:1.00, riskLevel:'Low' },
  mixed:    { label:'Mixed',           margin:38, laborMult:1.10, riskLevel:'Medium' },
  warehouse:{ label:'Warehouse',       margin:32, laborMult:0.95, riskLevel:'Low' },
  exterior: { label:'Exterior Heavy',  margin:42, laborMult:1.25, riskLevel:'High' },
  highcplx: { label:'High Complexity', margin:45, laborMult:1.35, riskLevel:'Very High' }
};

// V5: Equipment rental types
const EQUIPMENT_TYPES = [
  { id:'lift30art',  name:'30ft Articulating Boom Lift', daily:285 },
  { id:'lift40art',  name:'40ft Articulating Boom Lift', daily:350 },
  { id:'lift35tow',  name:'Towable Boom Lift 35ft.',     daily:245 },
  { id:'lift50tow',  name:'Towable Boom Lift 50ft.',     daily:310 },
  { id:'lift30sci',  name:'30ft Scissor Lift',           daily:195 },
  { id:'lift40sci',  name:'40ft Scissor Lift',           daily:240 },
  { id:'forklift',   name:'Forklift',                    daily:180 },
  { id:'manilift',   name:'Man Lift / Vertical Mast',    daily:145 },
  { id:'other',      name:'Other Equipment',              daily:0   }
];

// V5: Default margin floors by job type
// r704: MF_DEFAULTS (built-in floors 35/40/50/38/36) removed — a floor comes only from the company's margin_floors list.

// ---- DATABASE ----
let DB = { quotes:[], customers:[], contacts:[], jobs:[], team:[], catalog:[], templates:[], settings:{}, marginFloors:{}, quoteSeq:1000, jobSeq:1, deletedIds:{quotes:[],team:[],customers:[],contacts:[],jobs:[]}, workOrders:[], woLabor:[], woExpenses:[], woParts:[], woChecklist:[], woSettings:null, woSeq:1000, jobPhotos:[], commsLog:[], invoicePayments:[], purchaseOrders:[], vendors:[], poSeq:1000, invLocations:[], invTransfers:[], vehicles:[], vehicleRollup:null, itemSerials:[], countSessions:[], stockSyncQueue:[] };

/* lz-string 1.5.0 (pieroxy, MIT) — embedded for localStorage compression */
var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();
// r356: every packed cache/backup carries the environment it was written in. loadDB refuses (quarantines) a cache
// stamped for the OTHER environment — a prod copy in a staging tab (or the reverse) must never be merged and re-sent.
function _probidEnvName(){ return _probidEnvKeySuffix()==='_staging' ? 'staging' : 'prod'; }
function _stampEnv(obj){ try { if (obj && typeof obj==='object' && Array.isArray(obj.quotes)) obj._env = _probidEnvName(); } catch(e){} return obj; }
// Decide what loadDB does with a parsed cache: 'ok' (same env), 'legacy' (no stamp — keep, then stamp), 'foreign' (other env).
function _cacheEnvVerdict(parsed, cur){ var e = parsed && parsed._env; if (!e) return 'legacy'; return e===cur ? 'ok' : 'foreign'; }
function _dbPack(obj){ _stampEnv(obj); try { return "\u0001Z"+LZString.compressToUTF16(JSON.stringify(obj)); } catch(e){ try { return JSON.stringify(obj); } catch(_){ return ""; } } }
function _dbUnpack(raw){ if(raw==null) return null; if(raw.charAt(0)==="\u0001"){ return JSON.parse(LZString.decompressFromUTF16(raw.slice(2))); } return JSON.parse(raw); }

// ============================================================
// OFF-MAIN-THREAD LOCAL PERSISTENCE
// The local cache is LZString-compressed before it is written to localStorage. On a
// large database that compression is multi-second, and run on the main thread it froze
// the whole app on every save/sync/restore-point (measured ~14s on a 10.9MB DB). The
// compression now runs in a Web Worker so the UI stays responsive. If the worker is
// unavailable (old browser, blocked, or an error), we fall back to the original
// synchronous pack — so the worst case equals prior behavior, never worse.
// ============================================================
var _packWorker = null, _packWorkerDead = false, _packSeq = 0, _packCbs = {};
function _getPackWorker(){
  if (_packWorker || _packWorkerDead) return _packWorker;
  try {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) { _packWorkerDead = true; return null; }
    var coreEl = (typeof document!=='undefined') && document.querySelector && document.querySelector('script[src*="core.js"]');
    var lzUrl = (coreEl && coreEl.src) ? coreEl.src.replace(/core\.js/, 'lzstring.js') : 'js/lzstring.js';
    var code = 'importScripts(' + JSON.stringify(lzUrl) + ');'
      + 'self.onmessage=function(e){try{self.postMessage({id:e.data.id,compressed:self.LZString.compressToUTF16(e.data.json)});}'
      + 'catch(err){self.postMessage({id:e.data.id,error:String(err&&err.message||err)});}};';
    var blob = new Blob([code], {type:'application/javascript'});
    _packWorker = new Worker(URL.createObjectURL(blob));
    _packWorker.onmessage = function(e){ var d=e.data||{}; var cb=_packCbs[d.id]; if(cb){ delete _packCbs[d.id]; cb(d); } };
    _packWorker.onerror   = function(){ _packWorkerDead = true; try{ _packWorker.terminate(); }catch(_){} _packWorker = null;
      var ids = Object.keys(_packCbs); ids.forEach(function(k){ var cb=_packCbs[k]; delete _packCbs[k]; try{ cb({ error:'worker died' }); }catch(_){} }); };   // r363: release a waiting job
    return _packWorker;
  } catch(e){ _packWorkerDead = true; return null; }
}
// Resolve to the packed ("\u0001Z"+compressed) string; compress in the worker, fall back
// to the synchronous pack on any failure.
// r363 — measured on prod 2026-12-04: the local DB is 17.5 MB as JSON; LZ compression costs ~1.24 s/MB (~21 s).
// Several pack jobs (persist, post-sync, restore point) queued in the worker, a later one passed its 60 s timer and the
// old code then compressed SYNCHRONOUSLY on the main thread → the page froze 19–21 s per job (long tasks 20,662 ms and
// 19,321 ms recorded). Now: ONE worker job at a time; per kind only the NEWEST waiting job is kept (an older waiting
// one resolves null = skipped); no timeout fallback; the synchronous pack is only allowed for small objects.
// A null result means "not packed this time" — every caller skips the write (the next save tries again).
var _PACK_SYNC_MAX = 1024 * 1024;            // only pack on the main thread below ~1 MB of JSON
var _packBusy = false, _packWaiting = {};    // kind -> { obj, resolve }
function _dbPackAsync(obj, kind){
  _stampEnv(obj);
  kind = kind || 'cache';
  return new Promise(function(resolve){
    var prev = _packWaiting[kind];
    if (prev) prev.resolve(null);            // superseded by newer data — skip the older one
    _packWaiting[kind] = { obj: obj, resolve: resolve };
    _packPump();
  });
}
function _packPump(){
  if (_packBusy) return;
  var kinds = Object.keys(_packWaiting); if (!kinds.length) return;
  var job = _packWaiting[kinds[0]]; delete _packWaiting[kinds[0]];
  var json;
  try { json = JSON.stringify(job.obj); } catch(e){ job.resolve(null); _packPump(); return; }
  var w = _getPackWorker();
  if (!w){ job.resolve(json.length <= _PACK_SYNC_MAX ? _dbPack(job.obj) : null); _packPump(); return; }
  _packBusy = true;
  var id = ++_packSeq;
  var _settled = false;
  function done(v){ if (_settled) return; _settled = true; clearTimeout(_guard); _packBusy = false; job.resolve(v); _packPump(); }
  // a hung worker must not block every later save: after 3 min release the queue and SKIP this write (no main-thread pack)
  var _guard = setTimeout(function(){ delete _packCbs[id]; done(null); }, 180000);
  _packCbs[id] = function(d){ done((d && !d.error && d.compressed != null) ? ("\u0001Z" + d.compressed) : (json.length <= _PACK_SYNC_MAX ? _dbPack(job.obj) : null)); };
  try { w.postMessage({ id:id, json:json }); }
  catch(e){ delete _packCbs[id]; done(json.length <= _PACK_SYNC_MAX ? _dbPack(job.obj) : null); }
}

// Debounced, coalesced local persist. Rapid changes never queue multiple compressions.
var _persistTimer=null, _persistPending=false, _persistInFlight=false;
function _scheduleLocalPersist(){
  _persistPending = true;
  if (_persistTimer || _persistInFlight) return;
  _persistTimer = setTimeout(_doLocalPersist, 500);
}
function _doLocalPersist(){
  _persistTimer = null;
  if (window.__probidNoPersist) { _persistPending = false; return; }   // r433: signing out — the copy was just cleared
  if (!_persistPending) return;
  _persistPending = false; _persistInFlight = true;
  _dbPackAsync(DB, 'cache').then(function(packed){
    if (packed == null) return;   // r363: not packed this round (superseded / too big for the main thread)
    try { localStorage.setItem(DB_KEY, packed); }
    catch(e){ _persistQuotaFallback(e); }
  }).catch(function(){}).then(function(){
    _persistInFlight = false;
    // If changes arrived while we were packing, persist again.
    if (_persistPending && !_persistTimer) _persistTimer = setTimeout(_doLocalPersist, 500);
  });
}
function _persistQuotaFallback(e){
  if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
    try {
      var slim = Object.assign({}, DB);
      if (slim.wtItemCatalog && slim.wtItemCatalog.length > 0 && slim.wtItemCatalog[0].id && slim.wtItemCatalog[0].id.startsWith('itm_')) delete slim.wtItemCatalog;
      if (slim.wtRoomTemplates && slim.wtRoomTemplates.length > 0 && slim.wtRoomTemplates[0].id && slim.wtRoomTemplates[0].id.startsWith('tpl_')) delete slim.wtRoomTemplates;
      if (slim.wtBuildingTypes) delete slim.wtBuildingTypes;
      _dbPackAsync(slim, 'cache-slim').then(function(p2){
        if (p2 == null) return;
        try { localStorage.setItem(DB_KEY, p2); console.warn('saveDB: trimmed WT defaults to fit quota'); }
        catch(e2){ console.error('saveDB: quota still exceeded after trim', e2); if (typeof showToast==='function') showToast('Storage full — please clear old data or use a different browser profile','error'); }
      });
    } catch(e3){ console.error('saveDB quota fallback failed', e3); }
  } else {
    console.warn('Save error', e);
  }
}

function saveDB() {
  // Persist the local cache OFF the main thread (compression in a Web Worker), debounced.
  _scheduleLocalPersist();
  // r25: if this save happens while offline, the debounced cloud push below will fail and nothing
  // retries it — so flag that local changes are waiting. _flushLocalChanges() (reconnect + load)
  // clears this once they reach the cloud.
  try { if (typeof navigator!=='undefined' && navigator.onLine===false) localStorage.setItem(_envKey('probid_pendingPush'),'1'); } catch(e){}
  // r408: a save made while a background sync is in flight must still reach the cloud. Remember it; the sync's finally
  // (syncAllFromCloud, auth.js) schedules the push once the pull is done — also for a save in the pull's last moments,
  // whose push timer the pull would otherwise cancel. Plan: claude/MAP-save-during-sync-reaches-cloud-r408-2026-12-06.md
  if (window._syncInProgress || window._syncInFlight) window.__pushAfterSync = true;
  // Don't schedule a push while the pull itself runs — data is coming FROM Supabase
  if (window._syncInProgress) return;
  // Debounced cloud push — no recursion
  if (typeof _sb !== 'undefined' && _sb && typeof _currentUser !== 'undefined' && _currentUser && _currentUser.role !== 'field') {
    // (fix 2026-10-06) Land the small blob collections (tools, tool checkouts, checkout
    // log, inventory locations/transfers, tool loans — things like a tool photo link or a
    // checkout) via the FAST targeted blob push. pushAllToCloud re-pushes tens of thousands
    // of rows and writes these blobs LAST, so on a large dataset the tools blob frequently
    // never lands — which is why tool photos/edits silently failed to reach the cloud.
    // This flushes them in ~1.2s, independent of the heavy full push below.
    clearTimeout(window._blobTimer);
    window._blobTimer = setTimeout(function(){ try { if (typeof _pushBlobsToCloud === 'function') _pushBlobsToCloud(); } catch(e){} }, 1200);
    clearTimeout(window._syncTimer);
    window._syncTimer = setTimeout(pushAllToCloud, 2000);
  }
}

// ============================================================
// BACKUP & RESTORE  (free-tier safety net — Supabase does not
// keep automated backups on the free plan, so this is our own)
// ============================================================
var BACKUP_LASTGOOD_KEY = 'tcss_backup_lastgood';
var BACKUP_DAILY_KEY    = 'tcss_backup_daily';
// r371: prod and staging share one origin → one IndexedDB. The snapshot keys were NOT per environment, so a staging
// tab's snapshot could replace prod's, and 'Restore local snapshot' (additive) could pull staging rows into prod.
// Keys are now per environment, worked out at use time (rule 20). The snapshot time is kept beside it so start-up
// and Settings never decompress a whole snapshot just to read its date (measured 2026-12-04: 1,374 ms + 1,176 ms
// main-thread blocks on prod right after start-up, both _dbUnpack of the daily snapshot).
function _bkKey(base){ return (typeof _envKey==='function') ? _envKey(base) : base; }
function _bkAtKey(base){ return _bkKey(base) + '_at'; }
function _bkGetAt(base){ try { return localStorage.getItem(_bkAtKey(base)) || ''; } catch(e){ return ''; } }
function _bkSetAt(base, iso){ try { localStorage.setItem(_bkAtKey(base), iso); } catch(e){} }
var BACKUP_DL_TS_KEY    = 'tcss_backup_last_download';

// r31: the two full-DB backup snapshots used to live in localStorage (~1.6MB each). Together with the
// live cache (tcssv8, ~1.6MB) they pushed localStorage to its ~5MB browser cap, leaving almost no
// headroom — so a save that GREW the data silently failed to persist (QuotaExceededError), and a
// later reload loaded the STALE cache, after which the background full-push re-sent the stale rows
// over good cloud edits. (That's the "job name reverts a bit later on its own, on my newest quotes"
// bug.) Backups now live in IndexedDB, which has far more room, and the old localStorage copies are
// removed on load to immediately free ~3.2MB for the live cache.
var _IDB_NAME = 'tcss_probid_v1', _IDB_STORE = 'kv', _idbPromise = null;
function _idbOpen(){
  if (_idbPromise) return _idbPromise;
  _idbPromise = new Promise(function(resolve, reject){
    try {
      if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
      var req = indexedDB.open(_IDB_NAME, 1);
      req.onupgradeneeded = function(){ try { req.result.createObjectStore(_IDB_STORE); } catch(e){} };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror   = function(){ reject(req.error || new Error('idb open failed')); };
    } catch(e){ reject(e); }
  });
  return _idbPromise;
}
function idbSet(key, val){
  return _idbOpen().then(function(db){ return new Promise(function(resolve, reject){
    var tx = db.transaction(_IDB_STORE, 'readwrite');
    tx.objectStore(_IDB_STORE).put(val, key);
    tx.oncomplete = function(){ resolve(true); };
    tx.onerror    = function(){ reject(tx.error); };
  }); });
}
function idbDel(key){   // r433: used by sign-out to clear the backup snapshots
  return _idbOpen().then(function(db){ return new Promise(function(resolve, reject){
    var tx = db.transaction(_IDB_STORE, 'readwrite');
    tx.objectStore(_IDB_STORE).delete(key);
    tx.oncomplete = function(){ resolve(true); };
    tx.onerror    = function(){ reject(tx.error); };
  }); });
}
function idbGet(key){
  return _idbOpen().then(function(db){ return new Promise(function(resolve, reject){
    var tx = db.transaction(_IDB_STORE, 'readonly');
    var r  = tx.objectStore(_IDB_STORE).get(key);
    r.onsuccess = function(){ resolve(r.result == null ? null : r.result); };
    r.onerror   = function(){ reject(r.error); };
  }); });
}
// One-time migration: drop the old localStorage backup copies (frees ~3.2MB). The app's own code is
// allowed to clear its own cache; the authoritative data is in Supabase and backups now go to IDB.
(function _migrateBackupsOffLocalStorage(){
  try {
    ['tcss_backup_lastgood','tcss_backup_daily'].forEach(function(k){
      try { if (localStorage.getItem(k) != null) localStorage.removeItem(k); } catch(e){}
    });
  } catch(e){}
})();

function _backupPayload() {
  return {
    _backupMeta: {
      app: 'TCSS ProBid V9',
      createdAt: new Date().toISOString(),
      counts: {
        quotes:      (DB.quotes||[]).length,
        customers:   (DB.customers||[]).length,
        contacts:    (DB.contacts||[]).length,
        workOrders:  (DB.workOrders||[]).length,
        invoices:    (DB.invoices||[]).length
      }
    },
    db: DB
  };
}

// Download the entire database as a JSON file the user keeps off-site.
function downloadBackup() {
  try {
    var json = JSON.stringify(_backupPayload(), null, 2);
    var blob = new Blob([json], { type: 'application/json' });
    var url  = URL.createObjectURL(blob);
    var d = new Date();
    var p = function(n){ return (n<10?'0':'')+n; };
    var name = 'ProBid_Backup_' + d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ try{ document.body.removeChild(a); URL.revokeObjectURL(url); }catch(e){} }, 1000);
    try { localStorage.setItem(BACKUP_DL_TS_KEY, d.toISOString()); } catch(e) {}
    if (typeof updateBackupInfo === 'function') updateBackupInfo();
    if (typeof showToast === 'function') showToast('Backup downloaded: ' + name, 'success', 4000);
  } catch(e) {
    console.error('[Backup] download failed', e);
    if (typeof showToast === 'function') showToast('Backup failed: ' + (e && e.message || e), 'error');
  }
}

// Additive merge: add any records present in `backupDB` that are missing now,
// matched by id, across every array collection. NEVER deletes or overwrites —
// the safest possible restore (worst case: re-adds a record you had deleted).
function _mergeBackupDB(backupDB) {
  var added = 0;
  if (!backupDB) return 0;
  Object.keys(backupDB).forEach(function(key){
    var bArr = backupDB[key];
    if (!Array.isArray(bArr)) return;               // only merge array collections
    if (!Array.isArray(DB[key])) DB[key] = [];
    var have = {};
    DB[key].forEach(function(r){ if (r && r.id != null) have[String(r.id)] = true; });
    bArr.forEach(function(r){
      if (!r || r.id == null) return;               // skip idless records (can't dedupe safely)
      if (have[String(r.id)]) return;               // already present
      DB[key].push(r); have[String(r.id)] = true; added++;
    });
  });
  return added;
}

function _restorableCount(backupDB) {
  var n = 0; if (!backupDB) return 0;
  Object.keys(backupDB).forEach(function(key){
    var bArr = backupDB[key]; if (!Array.isArray(bArr)) return;
    var cur = Array.isArray(DB[key]) ? DB[key] : [];
    var have = {}; cur.forEach(function(r){ if (r && r.id != null) have[String(r.id)] = true; });
    bArr.forEach(function(r){ if (r && r.id != null && !have[String(r.id)]) n++; });
  });
  return n;
}

// Apply a parsed backup payload (safe additive merge). Shared by json + zip restore.
async function _applyRestoreObject(parsed) {
  var bdb = parsed && parsed.db ? parsed.db : parsed; // accept {db:...} or a raw DB dump
  if (!bdb || !Array.isArray(bdb.quotes)) {
    if (typeof showToast === 'function') showToast('That file is not a ProBid backup.', 'error');
    return;
  }
  var meta = parsed && parsed._backupMeta;
  var when = (meta && meta.createdAt) ? new Date(meta.createdAt).toLocaleString() : 'unknown date';
  var addN = _restorableCount(bdb);
  if (addN === 0) {
    if (typeof showToast === 'function') showToast('Nothing to restore — this backup has no records you are missing.', 'info');
    return;
  }
  if (!(await showConfirm('Restore from backup dated ' + when + '?\n\nThis is SAFE: it ONLY ADDS the ' + addN + ' record(s) from the backup that are missing now. It never deletes or overwrites your current data.\n\nA snapshot of your current data is saved first.', { title:'Restore', okLabel:'Restore' }))) return;   // r370: in-app dialog
  _saveRestorePoint('before-restore');
  var added = _mergeBackupDB(bdb);
  saveDB();
  if (typeof showToast === 'function') showToast('Restore complete — added ' + added + ' record(s). Syncing to cloud…', 'success', 4000);
  if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 600);
  setTimeout(function(){ try { if (typeof renderDash === 'function') renderDash(); if (typeof renderQuotes === 'function') renderQuotes(); } catch(e){} }, 800);
}

// Restore from a user-selected backup file — accepts the data .json OR a full .zip
// backup (extracts probid-data.json from it). Restores RECORDS only (additive/safe);
// image files inside a full backup are your archived copies, not auto-re-uploaded.
function restoreFromBackupFile(input) {
  var file = input && input.files && input.files[0];
  if (!file) return;
  var isZip = /\.zip$/i.test(file.name) || file.type === 'application/zip';
  if (isZip) {
    _loadJSZip().then(function(JSZipLib){ return JSZipLib.loadAsync(file); }).then(function(zip){
      var entry = zip.file('probid-data.json');
      if (!entry) { if (typeof showToast==='function') showToast('No probid-data.json found inside that backup zip.', 'error'); return; }
      return entry.async('string').then(function(txt){ _applyRestoreObject(JSON.parse(txt)); });
    }).catch(function(e){
      console.error('[Restore zip] failed', e);
      if (typeof showToast==='function') showToast('Could not read that backup zip: ' + (e && e.message || e), 'error');
    }).then(function(){ input.value = ''; });
    return;
  }
  var reader = new FileReader();
  reader.onload = function(ev) {
    try { _applyRestoreObject(JSON.parse(ev.target.result)); }
    catch(e) { console.error('[Restore] failed', e); if (typeof showToast === 'function') showToast('Restore failed: ' + (e && e.message || e), 'error'); }
    input.value = '';
  };
  reader.readAsText(file);
}

// Snapshot the CURRENT db to localStorage before any destructive/large change.
// Compression runs OFF the main thread (this fires before every sync — synchronous
// compression here was a second source of the whole-app freeze).
function _saveRestorePoint(tag) {
  try {
    var _rpAt = new Date().toISOString();
    _dbPackAsync({ tag: tag||'snapshot', at: _rpAt, db: DB }, 'restore').then(function(packed){
      if (packed == null) return;
      idbSet(_bkKey(BACKUP_LASTGOOD_KEY), packed).then(function(){ _bkSetAt(BACKUP_LASTGOOD_KEY, _rpAt); }).catch(function(e){ console.warn('[Backup] restore-point skipped:', e && e.name); });
    });
  } catch(e) { console.warn('[Backup] restore-point skipped:', e && e.name); }
}

// Once-a-day rolling snapshot (runs on login), now in IndexedDB. Off-main-thread pack.
function _saveDailySnapshot() {
  try {
    // r371: decide from the stored time — never decompress the whole snapshot just to read its date
    var _lastAt = _bkGetAt(BACKUP_DAILY_KEY);
    if (_lastAt && (new Date() - new Date(_lastAt)) < 20*60*60*1000) return;
    var _dAt = new Date().toISOString();
    _dbPackAsync({ at: _dAt, db: DB }, 'daily').then(function(packed){
      if (packed == null) return;
      idbSet(_bkKey(BACKUP_DAILY_KEY), packed).then(function(){ _bkSetAt(BACKUP_DAILY_KEY, _dAt); }).catch(function(e){ console.warn('[Backup] daily snapshot skipped:', e && e.name); });
    });
  } catch(e) { console.warn('[Backup] daily snapshot skipped:', e && e.name); }
}

// Emergency: restore from the most recent local snapshot (additive merge).
async function restoreLastKnownGood() {
  // r31: snapshots live in IndexedDB now (read is async).
  Promise.all([idbGet(_bkKey(BACKUP_LASTGOOD_KEY)), idbGet(_bkKey(BACKUP_DAILY_KEY))]).then(async function(res){   // r371: this environment's snapshots only
    try {
      var raw = res[0] || res[1];
      if (!raw) { if (typeof showToast==='function') showToast('No local snapshot found.', 'error'); return; }
      var snap = _dbUnpack(raw); var bdb = snap.db || snap;
      var addN = _restorableCount(bdb);
      if (!(await showConfirm('Restore local snapshot from ' + (snap.at ? new Date(snap.at).toLocaleString() : 'unknown') + '?\n\nAdds ' + addN + ' missing record(s). Never deletes anything.', { title:'Restore', okLabel:'Restore' }))) return;   // r370: in-app dialog
      var added = _mergeBackupDB(bdb); saveDB();
      if (typeof showToast==='function') showToast('Local snapshot restored — added ' + added + ' record(s).', 'success');
      if (typeof pushAllToCloud === 'function') setTimeout(pushAllToCloud, 600);
      setTimeout(function(){ try { if (typeof renderDash==='function') renderDash(); } catch(e){} }, 600);
    } catch(e) { if (typeof showToast==='function') showToast('Snapshot restore failed: ' + (e && e.message || e), 'error'); }
  }).catch(function(e){ if (typeof showToast==='function') showToast('Snapshot restore failed: ' + (e && e.message || e), 'error'); });
}

// Fill the Settings backup panel with last-backup timestamps.
function updateBackupInfo() {
  var el = document.getElementById('backup-last-info'); if (!el) return;
  var parts = [];
  try { var d = localStorage.getItem(BACKUP_DL_TS_KEY); if (d) parts.push('Last download: ' + new Date(d).toLocaleString()); } catch(e) {}
  // r31: the auto snapshot lives in IndexedDB now (async read).
  // r371: the stored time — no decompress
  var _sAt = _bkGetAt(BACKUP_DAILY_KEY);
  if (_sAt) parts.push('Auto snapshot: ' + new Date(_sAt).toLocaleString());
  el.textContent = parts.length ? parts.join('   •   ') : 'No backup taken yet — download one now to be safe.';
}

// Lazy-load JSZip (only when a full backup/restore is actually requested).
function _loadJSZip() {
  return new Promise(function(resolve, reject){
    if (window.JSZip) return resolve(window.JSZip);
    var s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
    s.onload = function(){ window.JSZip ? resolve(window.JSZip) : reject(new Error('zip library failed to initialize')); };
    s.onerror = function(){ reject(new Error('could not load the zip library (need an internet connection)')); };
    document.head.appendChild(s);
  });
}

function _safeName(prefix, pathOrName) {
  var base = String(pathOrName || 'file').split('/').pop().replace(/[^a-zA-Z0-9._-]/g, '_');
  return (prefix != null && prefix !== '' ? String(prefix).replace(/[^a-zA-Z0-9._-]/g, '_') + '__' : '') + base;
}

function _backupProgress(msg) { var el = document.getElementById('backup-progress'); if (el) el.textContent = msg || ''; }

// Full backup: the data JSON PLUS every uploaded photo/document from cloud Storage,
// bundled into one downloadable .zip. Files are fetched via the Supabase client
// (no CORS issues); any that can't be fetched are listed in README.txt, never abort.
async function downloadFullBackup() {
  if (typeof _sb === 'undefined' || !_sb) {
    if (typeof showToast === 'function') showToast('Cloud not connected — use "Data Only" backup instead.', 'error');
    return;
  }
  try {
    _backupProgress('Loading zip library…');
    var JSZipLib = await _loadJSZip();
    var zip = new JSZipLib();
    zip.file('probid-data.json', JSON.stringify(_backupPayload(), null, 2));

    // Enumerate every stored file: job photos + WO documents/receipts.
    var files = [], idx = 0, pad = function(n){ n=String(n); while(n.length<3)n='0'+n; return n; };
    (DB.jobPhotos || []).forEach(function(p){
      var path = p.filePath || p.file_path;
      if (path || p.url) files.push({ path: path, url: p.url, zipPath: 'photos/' + pad(++idx) + '__' + _safeName(p.jobId, path || p.url) });
    });
    (DB.woDocuments || []).forEach(function(d){
      if (d && d.deleted) return;
      var path = d.path || d.file_path;
      if (path || d.url) files.push({ path: path, url: d.url, zipPath: 'documents/' + ((d.docType||'office')) + '/' + pad(++idx) + '__' + _safeName(d.woId, d.fileName || path || d.url) });
    });

    var total = files.length, done = 0, ok = 0, failed = [];
    _backupProgress(total ? ('Fetching files… 0/' + total) : 'Packaging data…');
    for (var i = 0; i < files.length; i++) {
      var f = files[i], blob = null;
      try {
        if (f.path) { var res = await _sb.storage.from('job-photos').download(f.path); if (res && res.data) blob = res.data; }
        if (!blob && f.url) { var r = await fetch(f.url); if (r.ok) blob = await r.blob(); }
      } catch(e) {
        try { if (f.url) { var r2 = await fetch(f.url); if (r2.ok) blob = await r2.blob(); } } catch(e2) {}
      }
      if (blob) { zip.file(f.zipPath, blob); ok++; } else { failed.push(f.zipPath); }
      done++; _backupProgress('Fetching files… ' + done + '/' + total);
    }

    var manifest = 'TCSS ProBid — Full Backup\r\nCreated: ' + new Date().toLocaleString() + '\r\n\r\n'
      + 'Records: ' + (DB.quotes||[]).length + ' quotes, ' + (DB.customers||[]).length + ' customers, '
      + (DB.contacts||[]).length + ' contacts, ' + (DB.workOrders||[]).length + ' work orders\r\n'
      + 'Files saved: ' + ok + ' of ' + total + '\r\n'
      + (failed.length ? ('\r\nCOULD NOT FETCH ' + failed.length + ' FILE(S):\r\n' + failed.join('\r\n') + '\r\n') : '\r\nAll files saved successfully.\r\n')
      + '\r\nTo restore your records, use Settings > Restore and pick this .zip (or the probid-data.json inside it).';
    zip.file('README.txt', manifest);

    _backupProgress('Compressing…');
    var out = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    var d = new Date(), p2 = function(n){ return (n<10?'0':'')+n; };
    var name = 'ProBid_FullBackup_' + d.getFullYear() + '-' + p2(d.getMonth()+1) + '-' + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()) + '.zip';
    var url = URL.createObjectURL(out);
    var a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch(e){} }, 1500);
    try { localStorage.setItem(BACKUP_DL_TS_KEY, d.toISOString()); } catch(e) {}
    if (typeof updateBackupInfo === 'function') updateBackupInfo();
    _backupProgress('');
    if (typeof showToast === 'function') showToast('Full backup downloaded (' + ok + '/' + total + ' files): ' + name + (failed.length ? ' — ' + failed.length + ' skipped, see README' : ''), failed.length ? 'warning' : 'success', 6000);
  } catch(e) {
    console.error('[FullBackup] failed', e);
    _backupProgress('');
    if (typeof showToast === 'function') showToast('Full backup failed: ' + (e && e.message || e), 'error');
  }
}

// ============================================================
// IMAGE COMPRESSION on upload. Supabase does not compress, and
// raw phone photos are 3–12MB each. We resize to a max edge and
// re-encode as JPEG before upload — typically a 5–15x reduction.
// Non-images (PDFs, SVG, etc.) and any failure pass through UNCHANGED,
// so an upload is never blocked by compression.
// ============================================================
function _isCompressibleImage(file) {
  if (!file || !file.type) return false;
  var t = file.type.toLowerCase();
  return t === 'image/jpeg' || t === 'image/jpg' || t === 'image/png' || t === 'image/webp' || t === 'image/heic' || t === 'image/heif';
}

function _fmtSize(bytes) {
  bytes = bytes || 0;
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  if (bytes >= 1024)    return Math.round(bytes / 1024) + ' KB';
  return bytes + ' B';
}

async function compressImage(file, opts) {
  try {
    if (!_isCompressibleImage(file)) return file;               // leave PDFs/SVG/others alone
    opts = opts || {};
    var maxDim  = opts.maxDim  || (DB.settings && DB.settings.photoMaxDim)  || 2000;
    var quality = opts.quality || (DB.settings && DB.settings.photoQuality) || 0.82;
    var bmp;
    if (typeof createImageBitmap === 'function') {
      bmp = await createImageBitmap(file);
    } else {
      bmp = await new Promise(function(res, rej){
        var img = new Image(), url = URL.createObjectURL(file);
        img.onload  = function(){ URL.revokeObjectURL(url); res(img); };
        img.onerror = function(){ URL.revokeObjectURL(url); rej(new Error('image load failed')); };
        img.src = url;
      });
    }
    var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    if (!w || !h) return file;
    var scale = Math.min(1, maxDim / Math.max(w, h));
    var tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement('canvas'); canvas.width = tw; canvas.height = th;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, tw, th);      // flatten transparency to white (no black JPEGs)
    ctx.drawImage(bmp, 0, 0, tw, th);
    if (bmp.close) { try { bmp.close(); } catch(e){} }
    var blob = await new Promise(function(res){ canvas.toBlob(function(b){ res(b); }, 'image/jpeg', quality); });
    if (!blob || blob.size >= file.size) return file;           // no gain (already small) → keep original
    var base = ((file.name || 'photo').replace(/\.[^.]+$/, '')) || 'photo';
    try { return new File([blob], base + '.jpg', { type: 'image/jpeg', lastModified: Date.now() }); }
    catch(e) { try { blob.name = base + '.jpg'; } catch(e2){} return blob; } // older Safari: no File ctor
  } catch(e) {
    console.warn('[compressImage] using original (compression failed):', e && e.message);
    return file;                                                // never block an upload on compression
  }
}

// ============================================================
// PRIVATE STORAGE — signed-URL media hydration
// The job-photos bucket can be private. Photos/documents are rendered with
// data-sp="<storage path>" plus a public-URL fallback in src/href; this swaps in
// short-lived signed URLs so private files display without exposing them publicly.
// Safe on a PUBLIC bucket too (the fallback URL already works; signing just upgrades it).
// ============================================================
async function hydrateSignedMedia(root) {
  try {
    if (typeof _sb === 'undefined' || !_sb) return;
    root = root || document;
    if (!root.querySelectorAll) return;
    var els = root.querySelectorAll('img[data-sp], a[data-sp]');
    if (!els || !els.length) return;
    var paths = [];
    for (var i = 0; i < els.length; i++) { var p = els[i].getAttribute('data-sp'); if (p && paths.indexOf(p) < 0) paths.push(p); }
    if (!paths.length) return;
    var map = {};
    var res = await _sb.storage.from('job-photos').createSignedUrls(paths, 3600);
    if (res && res.data) res.data.forEach(function(r){ if (r && r.path && r.signedUrl) map[r.path] = r.signedUrl; });
    for (var k = 0; k < els.length; k++) {
      var el = els[k], sp = el.getAttribute('data-sp'), signed = map[sp];
      if (signed) { if (el.tagName === 'IMG') el.src = signed; else el.setAttribute('href', signed); }
      el.removeAttribute('data-sp'); // processed — don't reprocess
    }
  } catch(e) { console.warn('[signedMedia]', e && e.message); }
}

// Auto-hydrate whenever photo/doc elements are added to the page.
function _initSignedMediaObserver() {
  if (window._signedMediaObserver || typeof MutationObserver === 'undefined' || !document.body) return;
  var pending = false;
  var obs = new MutationObserver(function(muts){
    if (pending) return;
    for (var i = 0; i < muts.length; i++) {
      var added = muts[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        var n = added[j];
        if (n.nodeType === 1 && ((n.matches && n.matches('img[data-sp],a[data-sp]')) || (n.querySelector && n.querySelector('img[data-sp],a[data-sp]')))) {
          pending = true;
          setTimeout(function(){ pending = false; hydrateSignedMedia(document); }, 50);
          return;
        }
      }
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });
  window._signedMediaObserver = obs;
}
if (typeof document !== 'undefined') {
  if (document.body) _initSignedMediaObserver();
  else document.addEventListener('DOMContentLoaded', _initSignedMediaObserver);
}

// r364 — the `jobs` table was purged + insert-locked and its pull retired (r22); the push loop that minted a duplicate
// jobs row from every active WO on every save was disabled 2026-10-27. Browsers that cached jobs before r22 still carry
// that junk (prod, Joe 2026-12-04: 10,549 rows ≈ 6.9 MB of a 17.5 MB cache; prod jobs table = 0 rows), re-packed on
// every save. Move junk-era rows (created on/before 2026-10-27) into IndexedDB once — nothing destroyed — keep anything newer.
var JOBS_JUNK_UNTIL = '2026-10-28';
function _retireJunkJobs(){
  try {
    var all = Array.isArray(DB.jobs) ? DB.jobs : [];
    if (!all.length) return 0;
    var junk = [], keep = [];
    all.forEach(function(j){ var c = String((j && (j.createdAt || j.created_at || j.created)) || ''); (c && c < JOBS_JUNK_UNTIL ? junk : keep).push(j); });
    if (!junk.length) return 0;
    var key = 'retired_jobs_' + (typeof _probidEnvName==='function' ? _probidEnvName() : 'env') + '_' + Date.now();
    try { if (typeof idbSet==='function') idbSet(key, JSON.stringify(junk)).catch(function(){}); } catch(e){}
    DB.jobs = keep;
    try { window._probidJobsRetired = { key: key, moved: junk.length, kept: keep.length }; } catch(e){}
    console.warn('[r364] moved ' + junk.length + ' retired junk jobs to IndexedDB (' + key + '); kept ' + keep.length);
    try { if (typeof _scheduleLocalPersist==='function') setTimeout(_scheduleLocalPersist, 0); } catch(e){}
    return junk.length;
  } catch(e){ return 0; }
}
// r409 (step 5): the saved copy on this browser belongs to ONE person. Measured 2026-12-06: after Test Owner used this
// browser, Test Tech saw all 2,009 cached customers the database no longer gave him, and sign-out never cleared the copy.
// Called once the signed-in person is known (loadCurrentUserProfile), before the first sync:
//   • no owner stamp yet (older builds) → it becomes this person's copy;
//   • stamped for this person → nothing to do;
//   • stamped for SOMEONE ELSE → that copy is moved aside to IndexedDB (kept, never shown or sent — their unsent changes
//     can't be sent as this person), and the app starts from an empty copy stamped for this person; the sync refills it.
function _cacheOwnerCheck(uid){
  try {
    if (!uid) return 'none';
    var owner = DB && DB._uid;
    if (!owner) { DB._uid = uid; try { if (typeof _scheduleLocalPersist==='function') _scheduleLocalPersist(); } catch(e){} return 'adopted'; }
    if (owner === uid) return 'ok';
    var qk = 'quarantine_user_' + owner + '_' + _probidEnvName() + '_' + Date.now();
    try { var raw = localStorage.getItem(DB_KEY); if (raw && typeof idbSet==='function') idbSet(qk, raw).catch(function(){}); } catch(e){}
    try { localStorage.removeItem(_envKey('probid_unsent')); localStorage.removeItem(_envKey('probid_pendingPush')); localStorage.removeItem('probid_pendingPush'); } catch(e){}
    try { localStorage.setItem(DB_KEY, _dbPack({ quotes: [], _uid: uid })); } catch(e){}
    loadDB();
    DB._uid = uid;
    try { window._probidCacheQuarantined = { key: qk, fromUser: owner, toUser: uid }; } catch(e){}
    console.warn('[r409] the saved copy on this browser belonged to another person — moved aside (' + qk + '); starting fresh from the cloud');
    return 'quarantined';
  } catch(e){ return 'error'; }
}

function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      let parsed = _dbUnpack(raw);
      // r356: a cache written by the OTHER environment is moved aside (IndexedDB, nothing lost) and never loaded.
      const _curEnv = _probidEnvName(), _verdict = _cacheEnvVerdict(parsed, _curEnv);
      if (_verdict === 'foreign') {
        const _qk = 'quarantine_' + parsed._env + '_in_' + _curEnv + '_' + Date.now();
        try { idbSet(_qk, raw).catch(function(){}); } catch(e){}
        try { localStorage.removeItem(DB_KEY); } catch(e){}
        try { window._probidCacheQuarantined = { key:_qk, from:parsed._env, into:_curEnv }; } catch(e){}
        console.warn('[r356] cached data belonged to ' + parsed._env + ' — moved aside (' + _qk + '); reloading fresh from ' + _curEnv);
        parsed = {};
      }
      DB = Object.assign({quotes:[],customers:[],contacts:[],jobs:[],team:[],catalog:[],templates:[],settings:{},marginFloors:{},inventory:[],checkoutLog:[],tools:[],toolCheckouts:[],quoteSeq:1000,jobSeq:1,invSeq:1,toolSeq:1,deletedIds:{quotes:[],team:[],customers:[],contacts:[],jobs:[]},workOrders:[],woLabor:[],woExpenses:[],woParts:[],woChecklist:[],woSettings:null,woSeq:1000,jobPhotos:[],commsLog:[],invoicePayments:[],purchaseOrders:[],vendors:[],poSeq:1000,invLocations:[],invTransfers:[],auditLog:[],woDocuments:[],timeEntries:[],contracts:[],recurringContracts:[],msSettings:{}}, parsed);
      // Ensure deletedIds sub-arrays exist even on old saved data
      if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
      if (!DB.deletedIds.quotes)    DB.deletedIds.quotes    = [];
      if (!DB.deletedIds.team)      DB.deletedIds.team      = [];
      if (!DB.deletedIds.customers) DB.deletedIds.customers = [];
      if (!DB.deletedIds.contacts)  DB.deletedIds.contacts  = [];
      if (!DB.deletedIds.jobs)      DB.deletedIds.jobs      = [];
      _retireJunkJobs();
    } else {
      // WS-2: only migrate from the legacy prod keys when we ARE prod — otherwise a fresh staging
      // store would wrongly import the prod browser's old data.
      const prev = (_probidEnvKeySuffix()==='') ? (localStorage.getItem('tcssv7') || localStorage.getItem('tcssv6') || localStorage.getItem('tcssv5') || localStorage.getItem('tcssv4')) : null;
      if (prev) {
        try {
          const oldData = JSON.parse(prev);
          DB = Object.assign({quotes:[],customers:[],contacts:[],jobs:[],team:[],catalog:[],templates:[],settings:{},marginFloors:{},inventory:[],checkoutLog:[],tools:[],toolCheckouts:[],quoteSeq:1000,jobSeq:1,invSeq:1,toolSeq:1,deletedIds:{quotes:[],team:[],customers:[],contacts:[],jobs:[]}}, oldData);
          console.log('Migrated data to v8');
        } catch(e) {}
      }
    }
    if (!DB.marginFloors)  DB.marginFloors  = {};
    if (!DB.inventory)     DB.inventory     = [];
    if (!DB.checkoutLog)   DB.checkoutLog   = [];
    if (!DB.invSeq)        DB.invSeq        = 1;
    if (!DB.catalogVersion) DB.catalogVersion = 1;
    if (!DB.toolLoans)     DB.toolLoans     = [];
    if (!DB.lunchFlags)    DB.lunchFlags    = [];
    if (!DB.workDays)      DB.workDays      = [];
    if (!DB.timeOffRequests) DB.timeOffRequests = [];
    if (!DB.timeCorrections) DB.timeCorrections = [];
    if (!DB.clockRequests)   DB.clockRequests   = [];   // r453: "Forgot to clock?" requests (app_collections)
    if (!DB.geoReviews)      DB.geoReviews      = [];   // GPS step 3: punches away from the site the office marked reviewed
    if (!DB.leaveForfeiture) DB.leaveForfeiture = [];
    if (!DB.payrollLog)      DB.payrollLog      = [];
    if (!DB.absences)        DB.absences        = [];
    if (!DB.wtProjects)      DB.wtProjects      = [];
    if (!DB.wtTemplates)     DB.wtTemplates     = [];
    if (!DB.wtItemCatalog)   DB.wtItemCatalog   = [];
    if (!DB.wtRoomTemplates) DB.wtRoomTemplates = [];
    if (!DB.wtBuildingTypes) DB.wtBuildingTypes = [];
    if (!DB.wtBuildings)     DB.wtBuildings     = [];
    if (!DB.wtRooms)         DB.wtRooms         = [];
    if (!DB.wtItems)         DB.wtItems         = [];
    if (!DB.wtCheckoffs)     DB.wtCheckoffs     = [];
    if (!DB.wtReworks)       DB.wtReworks       = [];

    // ONE-TIME MIGRATION: normalize quote status values to lowercase
    // Fixes Supabase Title Case values ('Draft','Sent','Approved','Lost') → app lowercase
    var statusNormMap = {
      'Draft':'draft','Sent':'sent','Review':'followup','Followup':'followup',
      'Approved':'approved','Won':'approved','Lost':'declined','Declined':'declined',
      'Rejected':'declined','Expired':'declined'
    };
    (DB.quotes||[]).forEach(function(q){
      if (q.status && statusNormMap[q.status]) q.status = statusNormMap[q.status];
    });

    // ONE-TIME MIGRATION: backfill customerId and contactId on existing quotes
    var migrated = 0;
    (DB.quotes||[]).forEach(function(q){
      if (!q.customerId && q.cn) {
        var mc = (DB.customers||[]).find(function(c){ return (c.name||'').toLowerCase()===(q.cn||'').toLowerCase(); });
        if (mc) { q.customerId = mc.id; migrated++; }
      }
      if (!q.contactId && q.contactName) {
        var mct = (DB.contacts||[]).find(function(c){ return (c.name||'').toLowerCase()===(q.contactName||'').toLowerCase(); });
        if (mct) { q.contactId = mct.id; }
      }
    });
    // Backfill customerId on contacts that have matching company name
    (DB.contacts||[]).forEach(function(c){
      if (!c.customerId && c.company) {
        var mc2 = (DB.customers||[]).find(function(x){ return (x.name||'').toLowerCase()===(c.company||'').toLowerCase(); });
        if (mc2) c.customerId = mc2.id;
      }
    });
    if (migrated > 0) { console.log('[Migration] Backfilled customerId on '+migrated+' quotes'); }
    if (!DB.settings.followupDays) DB.settings.followupDays = 7;
    // Migrate old tool checkouts that lack status field
    (DB.toolCheckouts||[]).forEach(function(co){
      if (!co.status) co.status = co.returnedAt ? 'verified' : 'checked_out';
    });
    // Migrate old tools to ensure new fields exist
    (DB.tools||[]).forEach(function(t){
      if (!t.linkedGroups) t.linkedGroups = [];
      if (t.photoUrl === undefined) t.photoUrl = '';
    });

    // r13 REPAIR (idempotent): re-point WT projects onto their actual Work Order.
    // See _relinkProjectsToWO below. Runs every load (self-healing) and pushes to cloud.
    if (typeof _relinkProjectsToWO === 'function') _relinkProjectsToWO();
  } catch(e) { console.warn('Load error', e); }
}

// r13 REPAIR (idempotent, self-healing): re-point WT projects onto their actual Work Order.
// Pre-r13 quote approval set project.jobId = a shadow job's id; the WO created alongside
// carries wo.jobId = that same shadow id. Match on wo.jobId to recover the link, then store
// the WO id so the tech-access model (_wtWOAssignedToMe) and project<->WO lookups resolve.
// A project already pointing at a real WO id is skipped, so wizard-created and already-
// repaired projects are untouched. Returns the number of projects re-linked.
function _relinkProjectsToWO(opts) {
  opts = opts || {};
  var projects = (typeof DB!=='undefined' && DB.wtProjects) ? DB.wtProjects : [];
  var wos      = (typeof DB!=='undefined' && DB.workOrders) ? DB.workOrders : [];
  var relinked = 0, rows = [];
  projects.forEach(function(p){
    if (!p.jobId) return;
    if (wos.some(function(w){ return w.id===p.jobId; })) return; // already a real WO id
    var wo = wos.find(function(w){ return w.jobId && w.jobId===p.jobId; });
    if (wo) { p.jobId = wo.id; p.woId = wo.id; p.woNumber = wo.woNumber; relinked++; rows.push({ id:p.id, job_id:wo.id }); }
  });
  if (relinked > 0) {
    console.log('[Migration r13] Re-linked '+relinked+' WT project(s) to their Work Order');
    if (opts.push !== false) {
      try {
        if (typeof _sb !== 'undefined' && _sb) {
          rows.forEach(function(r){
            _sb.from('wt_projects').update({ job_id: r.job_id }).eq('id', r.id)
              .then(function(res){ if (res && res.error) console.warn('[Migration r13] project push', res.error.message); });
          });
        }
      } catch(_e){}
    }
  }
  return relinked;
}

// ---- CURRENCY HELPER ----
function fmt(n) { return '$ ' + (isFinite(n) ? Math.abs(n).toFixed(2) : '0.00').replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function fmtSigned(n) { return (n < 0 ? '-' : '') + fmt(n); }
function pct(n) { return (isFinite(n) ? n.toFixed(1) : '0.0') + '%'; }
// r106: tax rates run in quarter points (6.00 / 6.25 / 6.50 / 6.75) — show them with TWO decimals
// so they read exactly as entered, instead of rounding to tenths like the margin pct() does.
function pctTax(n) { return (isFinite(n) ? Number(n).toFixed(2) : '0.00') + '%'; }

// ---- UUID ----
function makeUUID() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, function(c) {
    return (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16);
  });
}
// Global UUID guards — mirror the helpers inside pushAllToCloud so inline
// per-record cloud pushes (customers, contacts, quotes, jobs) mint a stable
// UUID for any legacy non-UUID id BEFORE upserting. The id columns are uuid
// type, so pushing a legacy 'cust-XXXX' id would otherwise be rejected and the
// record would only sync later via the full reconciler.
function isUUID(s) {
  return typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
function ensureUUID(obj) {
  if (!obj) return null;
  if (!obj.id || !isUUID(obj.id)) { obj.id = makeUUID(); }
  return obj.id;
}

// ---- NAVIGATION ----
const PAGE_TITLES = {dash:'Dashboard',qq:'Quick Quote',quotes:'Quotes',jobs:'Active Jobs',customers:'Customers',vehicles:'Vehicles',contacts:'Contacts',team:'Team',catalog:'Price Catalog',templates:'Job Templates',reports:'Reports & Analytics',inventory:'Inventory',tools:'Tools',settings:'Settings',field:'Time Clock',timesheet:'Timesheets',worktracking:'Work Tracking',dispatch:'Dispatch Board',invoices:'Invoices',workorders:'Work Orders','wo-settings':'WO Settings',calendar:'Calendar',purchaseorders:'Purchase Orders',rfq:'Request for Quote',vendors:'Vendors',scanner:'Scanner',auditlog:'Audit Log',recyclebin:'Recycle Bin',contracts:'Contracts',recurring:'Managed Services',equipment:'Equipment Ledger',voip:'VOIP Invoices',expenses:'Expenses',perdiem:'Per-Diem',notifrules:'Notification Rules',notiflog:'Delivery Log',leads:'Leads',myleads:'My Leads',notifications:'Notifications'};   /* r472: + notifications (header showed the raw page name) */   // r382: + leads (also makes #/leads routable)

// ============================================================
// DOCUMENT PREV/NEXT NAVIGATOR
// Floating ‹ / › arrows pinned to the right edge of an open document
// (Quote, Work Order, Invoice, Contract). Steps strictly by record
// NUMBER — previous number / next number — regardless of how the
// document was reached (list, search, deep link). Openers register
// themselves via showDocNav(); pages/modals hide it via hideDocNav().
// ============================================================
var _docNav = null;
var _DOCNAV_BTN_CSS = 'width:40px;height:46px;border:none;border-radius:9px;background:#455a64;color:#fff;'
  + 'font-size:24px;font-weight:700;line-height:1;box-shadow:0 2px 8px rgba(0,0,0,.28);'
  + 'display:flex;align-items:center;justify-content:center;padding:0;transition:background .15s';

// Build the number-sorted record list for a given document type.
function _docNavList(type){
  var arr = [], numf = 'num';
  if (type === 'quote')      { arr = DB.quotes||[];      numf = 'num'; }
  else if (type === 'wo')    { arr = DB.workOrders||[];  numf = 'woNumber'; }
  else if (type === 'invoice'){ arr = DB.invoices||[];   numf = 'num'; }
  else if (type === 'contract'){ arr = DB.contracts||[]; numf = 'number'; }
  return arr.slice().sort(function(a,b){
    return String(a[numf]||'').localeCompare(String(b[numf]||''), undefined, {numeric:true, sensitivity:'base'});
  });
}

// Called by each document opener. type drives the record list; openFn reopens
// a record (same modal/page the user is in); isDirtyFn optionally guards edits;
// containerId is the modal/page element the arrows belong to — they auto-hide
// the moment it stops being open/active, no matter how it's closed.
function showDocNav(type, currentId, openFn, isDirtyFn, containerId){
  var list = _docNavList(type);
  var ids = list.map(function(r){ return r.id; });
  _docNav = { type:type, ids:ids, index:ids.indexOf(currentId), open:openFn, isDirty:isDirtyFn||null, container:containerId||null };
  _docNavWatch(_docNav.container);
  _renderDocNav();
}

// Is the document the arrows belong to still visible? Modals carry class 'open',
// pages carry class 'active'. No container registered → treat as not-open (hide).
function _docNavContainerOpen(){
  if (!_docNav) return false;
  if (!_docNav.container) return true;
  var el = document.getElementById(_docNav.container);
  if (!el) return false;
  return el.classList.contains('open') || el.classList.contains('active');
}

// Watch ONLY the current container's class attribute; hide arrows the instant it closes.
function _docNavWatch(containerId){
  if (window._docNavObs) window._docNavObs.disconnect();
  if (!containerId) return;
  var el = document.getElementById(containerId);
  if (!el) return;
  if (!window._docNavObs){
    window._docNavObs = new MutationObserver(function(){
      if (_docNav && !_docNavContainerOpen()) hideDocNav();
    });
  }
  window._docNavObs.observe(el, {attributes:true, attributeFilter:['class']});
}

function hideDocNav(){
  _docNav = null;
  if (window._docNavObs) window._docNavObs.disconnect();
  var el = document.getElementById('doc-nav-arrows');
  if (el) el.style.display = 'none';
}

// Anchor the arrows to the RIGHT EDGE OF THE OPEN DOCUMENT (the modal box, or a
// full-width page), not the screen edge — so they always sit on the document even
// when the modal is a centered box narrower than the viewport.
function _positionDocNav(el){
  el.style.top = '150px';
  var box = null;
  if (_docNav && _docNav.container){
    var c = document.getElementById(_docNav.container);
    if (c) box = (c.querySelector && c.querySelector('.modal-box')) || c;
  }
  if (box){
    var rect = box.getBoundingClientRect();
    if (rect && rect.width){
      // sit just inside the document's right edge, hanging slightly onto it like a tab
      var right = Math.round(window.innerWidth - rect.right) - 4;
      el.style.right = Math.max(4, right) + 'px';
      el.style.left = 'auto';
      return;
    }
  }
  el.style.right = '12px';
  el.style.left = 'auto';
}

function _renderDocNav(){
  var el = document.getElementById('doc-nav-arrows');
  if (!el){
    el = document.createElement('div');
    el.id = 'doc-nav-arrows';
    el.style.cssText = 'position:fixed;right:12px;top:150px;z-index:100050;'
      + 'display:flex;flex-direction:column;gap:10px';
    el.innerHTML = '<button id="doc-nav-prev" title="Previous number" style="'+_DOCNAV_BTN_CSS+'">&#8249;</button>'
      + '<button id="doc-nav-next" title="Next number" style="'+_DOCNAV_BTN_CSS+'">&#8250;</button>';
    document.body.appendChild(el);
    el.querySelector('#doc-nav-prev').addEventListener('click', function(){ docNavGo(-1); });
    el.querySelector('#doc-nav-next').addEventListener('click', function(){ docNavGo(1); });
    // Keep the arrows glued to the document's right edge when the window resizes
    window.addEventListener('resize', function(){ var a=document.getElementById('doc-nav-arrows'); if(a && a.style.display!=='none') _positionDocNav(a); });
  }
  if (!_docNav || _docNav.index < 0 || _docNav.ids.length < 2 || !_docNavContainerOpen()){ el.style.display = 'none'; return; }
  el.style.display = 'flex';
  _positionDocNav(el);
  // Re-measure once layout settles (modal open animation / late render)
  setTimeout(function(){ var a=document.getElementById('doc-nav-arrows'); if(a && a.style.display!=='none') _positionDocNav(a); }, 40);
  var prev = document.getElementById('doc-nav-prev');
  var next = document.getElementById('doc-nav-next');
  var atFirst = _docNav.index <= 0;
  var atLast  = _docNav.index >= _docNav.ids.length - 1;
  if (prev){ prev.style.opacity = atFirst?'0.3':'1'; prev.style.cursor = atFirst?'default':'pointer'; prev.disabled = atFirst;
             prev.title = atFirst?'Already at the first number':'Previous number'; }
  if (next){ next.style.opacity = atLast?'0.3':'1'; next.style.cursor = atLast?'default':'pointer'; next.disabled = atLast;
             next.title = atLast?'Already at the last number':'Next number'; }
}

async function docNavGo(dir){
  if (!_docNav) return;
  var ni = _docNav.index + dir;
  if (ni < 0 || ni >= _docNav.ids.length) return;
  if (_docNav.isDirty && _docNav.isDirty()){
    if (!(await showConfirm('This document has unsaved changes. Leave without saving?', { title:'Unsaved changes', okLabel:'Leave', danger:true }))) return;   // r370
  }
  var targetId = _docNav.ids[ni];
  var openFn = _docNav.open;
  if (typeof openFn === 'function') openFn(targetId); // opener calls showDocNav again → index updates
}

// Page → permission key map (mirrors enforceNavPermissions' pageMap). Used to BLOCK direct
// navigation, not just hide the nav item — typed hash, Back/Forward, deep links and quick-adds
// all funnel through goPage, so gating here is the real access control.
var _PAGE_PERM_MAP = {
  'qq':'page.qq','quotes':'page.quotes','jobs':'page.jobs','dispatch':'page.dispatch',
  'invoices':'page.invoices','workorders':'page.workorders','purchaseorders':'page.purchaseorders','rfq':'page.rfq',
  'vendors':'page.vendors','customers':'page.customers','vehicles':'page.vehicles',
  'contacts':'page.contacts','team':'page.team','catalog':'page.catalog','templates':'page.templates',
  'reports':'page.reports','auditlog':'page.auditlog','calendar':'page.calendar','inventory':'page.inventory',
  'scanner':'page.scanner','tools':'page.tools','field':'page.timeclock','timesheet':'page.timesheet',
  'worktracking':'page.worktracking','settings':'page.settings','contracts':'page.contracts','recurring':'page.recurring',
  'equipment':'page.recurring','voip':'page.recurring',
  'expenses':'page.expenses','perdiem':'page.perdiem','notifrules':'notifications.manage','notiflog':'notifications.manage',
  'leads':'page.leads',   // r381
  'myleads':'lead.submit' // r398: techs give us leads
};
function _canAccessPage(id) {
  if (id === 'dash') return true;                                   // dashboard always allowed
  if (id === 'notifications') return true;                          // r206 — everyone sees their own notifications
  if (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.role === 'owner') return true;
  var key = _PAGE_PERM_MAP[id];
  if (!key) return false;                                           // unmapped (recyclebin, etc.) — deny non-owner, matches nav hiding
  return (typeof hasPermission === 'function') ? hasPermission(key) : false;
}

// True only when a modal is ACTUALLY on screen. The app keeps ~50 hidden modal
// containers (.modal-overlay display:none) permanently in the DOM, so a bare
// querySelector('.modal-overlay') is always truthy — which silently killed the live
// Tools poll and the focus re-sync (they skip while "a modal is open"). Check real
// visibility instead: a dynamic modal is shown with display:flex; document modals use
// .open. Hidden (display:none) containers are ignored.
function _anyModalVisible(){
  try {
    var ov = document.querySelectorAll('.modal-overlay');
    for (var i=0;i<ov.length;i++){ if (getComputedStyle(ov[i]).display !== 'none') return true; }
    if (document.querySelector('.modal.open, .modal-overlay.open')) return true;
  } catch(e){}
  return false;
}
window._anyModalVisible = _anyModalVisible;

// After a cloud sync pulls fresh data, redraw the LIST the user is currently viewing — not just the
// dashboard. Without this, a record added on another device (or your own edit synced back) lands in
// memory and localStorage but the on-screen list stays stale until a full app reload — which is why
// new contacts only appeared after closing and reopening the app. Each mapped renderer rebuilds its
// table from DB, so calling it again is safe and idempotent.
// Guards: never redraw while a modal/editor is open (could disrupt an in-progress edit), and only
// redraw plain list/table pages. Form pages (qq, settings, field) and pages with their own live
// refresh (workorders, dispatch, tools) are intentionally left out and keep their existing behavior.
function _rerenderActivePage(){
  try {
    if (typeof _anyModalVisible === 'function' && _anyModalVisible()) return;  // user may be editing
    var id = (typeof _currentPageId === 'function') ? _currentPageId() : '';
    if (!id) return;
    var R = {
      contacts:       function(){ if(typeof renderContacts==='function')    renderContacts(); },
      customers:      function(){ if(typeof renderCustomers==='function')   renderCustomers(); },
      quotes:         function(){ if(typeof renderQuotes==='function')      renderQuotes(); },
      jobs:           function(){ if(typeof renderJobs==='function')        renderJobs(); },
      team:           function(){ if(typeof renderTeam==='function')        renderTeam(); },
      vendors:        function(){ if(typeof renderVendors==='function')     renderVendors(); },
      contracts:      function(){ if(typeof renderContracts==='function')   renderContracts(); },
      recurring:      function(){ if(typeof renderRecurring==='function')   renderRecurring(); },
      equipment:      function(){ if(typeof renderEquipment==='function')   renderEquipment(); },
      voip:           function(){ if(typeof renderVoip==='function')        renderVoip(); },
      catalog:        function(){ if(typeof renderCatalog==='function')     renderCatalog(); },
      templates:      function(){ if(typeof renderTemplates==='function')   renderTemplates(); },
      inventory:      function(){ if(typeof renderInventory==='function')   renderInventory(); },
      purchaseorders: function(){ if(typeof renderPOList==='function')      renderPOList(); },
      invoices:       function(){ if(typeof renderInvoicesPage==='function')renderInvoicesPage(); },
      reports:        function(){ if(typeof renderReports==='function')     renderReports(); },
      expenses:       function(){ if(typeof renderExpensesPage==='function')renderExpensesPage(); },
      // r42: these were missing, so a sync that pulled new data (e.g. a tech just tagged on a WO, or a
      // status/assignment change) did NOT redraw while the user sat on the page — it only showed after a
      // manual reload or navigating away and back. This is the "it doesn't refresh/update" half of Dawn's
      // tech-assignment report; r39 loads the tech's WOs, this makes them appear on the next sync tick.
      // Safe to redraw: auto-sync already skips while the user is typing, and the modal guard above bails
      // if a modal is open. renderWorkOrders only rebuilds the list body (filters/search preserved);
      // renderFieldPage restores the clock job selection; renderDash is a read-only view.
      workorders:     function(){ if(typeof renderWorkOrders==='function')  renderWorkOrders(); },
      field:          function(){ if(typeof renderFieldPage==='function')   renderFieldPage(); },
      // r493: Tools waited for its own 20 s timer after a sync (story test 12/13: a verified return still showed "Out",
      // the office's Pending Verify tab stayed empty until a tab was clicked). Redraw it like the other lists.
      tools:          function(){ if(typeof renderTools==='function') renderTools(); try { if(typeof renderPendingVerifyTab==='function') renderPendingVerifyTab(); } catch(e){} },
      dash:           function(){ if(typeof renderDash==='function')        renderDash(); }
    };
    var fn = R[id];
    if (fn) fn();
  } catch(e){ /* a redraw must never break the sync */ }
}
window._rerenderActivePage = _rerenderActivePage;

// r655 (MAP-r655): pages that open as tabs of another page. Each keeps its own page, route and permission — the strip only
// links them. The first id is the parent (its menu item stays lit while any tab is open). A tab shows only to people who
// can open that page (_canAccessPage); a family with one openable page shows no strip.
var _PAGE_FAMILIES = {
  leads:      ['leads','myleads'],
  quotes:     ['quotes','templates'],
  recurring:  ['recurring','equipment','voip'],
  notifrules: ['notifrules','notiflog'],
  settings:   ['settings','auditlog','recyclebin']
};
var _PAGE_FAMILY_LABELS = { leads:'🎯 Leads', myleads:'💡 My Leads', quotes:'📋 Quotes', templates:'📐 Templates', recurring:'🔄 Managed Services',
  equipment:'📞 Equipment Ledger', voip:'☎️ VOIP Invoices', notifrules:'🔔 Notification Rules', notiflog:'📬 Delivery Log',
  settings:'⚙️ Settings', auditlog:'📋 Audit Log', recyclebin:'♻️ Recycle Bin' };
function _pageFamilyOf(id){
  var k; for (k in _PAGE_FAMILIES) { if (_PAGE_FAMILIES[k].indexOf(id) >= 0) return k; }
  return null;
}
// My Leads is a tab only where tech leads are set up (the same switch that showed its old menu item — techleads.js).
function _pageFamilyCanShow(id){
  if (!_canAccessPage(id)) return false;
  if (id === 'myleads' && typeof window !== 'undefined' && window._tlkNavOn === false) return false;
  return true;
}
function _pageFamilyApply(id){
  var strip = (typeof document !== 'undefined') ? document.getElementById('page-family-strip') : null;
  var fam = _pageFamilyOf(id);
  // Settings keeps its own tab row; Audit Log and Recycle Bin are buttons at its end, shown by permission.
  ['auditlog','recyclebin'].forEach(function(p){
    var b = document.getElementById('ms-tab-go-' + p); if (b) b.style.display = _pageFamilyCanShow(p) ? '' : 'none';
  });
  // Inventory's Scanner button only for people who can open the Scanner (a PM could open Inventory and hit "no access").
  var sb = document.getElementById('inv-btn-scanner'); if (sb) sb.style.display = _canAccessPage('scanner') ? '' : 'none';
  // r701: the quote editor's way to the Templates page, only for people who can open it
  var tb = document.getElementById('qq-btn-templates'); if (tb) tb.style.display = _canAccessPage('templates') ? '' : 'none';
  // Light the parent's menu item while a tab page is open — and Inventory while the Scanner (its button) is open (r656).
  var litParent = (fam && fam !== id) ? fam : (id === 'scanner' ? 'inventory' : null);
  if (litParent) {
    document.querySelectorAll('.nav-item[data-page="'+litParent+'"]').forEach(function(ni){ ni.classList.add('active'); });
  }
  if (!strip) return;
  var members = fam ? _PAGE_FAMILIES[fam].filter(_pageFamilyCanShow) : [];
  if (!fam || id === 'settings' || members.length < 2 || members.indexOf(id) < 0) { strip.style.display = 'none'; strip.innerHTML = ''; return; }
  strip.innerHTML = members.map(function(p){
    return '<button type="button" class="pf-tab' + (p === id ? ' active' : '') + '" data-page="' + p + '" onclick="goPage(\'' + p + '\')">' +
      (_PAGE_FAMILY_LABELS[p] || PAGE_TITLES[p] || p) + '</button>';
  }).join('');
  strip.style.display = '';
}

function goPage(id, _wtLeaveOk) {
  // r15: "Active Jobs" is retired — the Work Order is the unit. Any navigation to the old
  // jobs page (dashboard tiles, #/jobs hash, Back/Forward, deep links, stray callers) lands
  // on Work Orders instead, so nothing dead-ends on the removed listing.
  if (id === 'jobs') id = 'workorders';
  // r655: one Leads menu item. Someone who may only GIVE leads (lead.submit, no Leads board) lands on My Leads — no new access.
  if (id === 'leads' && !_canAccessPage('leads') && _canAccessPage('myleads')) id = 'myleads';
  // ACCESS GUARD — block navigation to a page this role/user can't access (hiding the nav
  // item is not enough; the page is still reachable by hash, Back/Forward, deep link or a
  // stray link). Redirect to the dashboard instead of rendering restricted content.
  if (!_canAccessPage(id)) {
    if (typeof showToast === 'function') showToast('You don’t have access to that page', 'error', 3000);
    if (typeof _routeRevert === 'function') _routeRevert();
    if (id !== 'dash') { goPage('dash'); }
    return;
  }
  // r401: leaving Settings with unsaved changes asks Save / Discard / Keep editing (re-enters only after Save or Discard)
  var _stPage = document.getElementById('page-settings');
  if (id !== 'settings' && !_wtLeaveOk && _stPage && _stPage.classList.contains('active') && typeof settingsLeaveGuard === 'function'
      && !settingsLeaveGuard(function(){ goPage(id, true); })) { if (typeof _routeRevert === 'function') _routeRevert(); return; }
  // Warn if leaving Work Tracking while inside a project or wizard
  var wtPage = document.getElementById('page-worktracking');
  var wtActive = wtPage && wtPage.classList.contains('active');
  if (id !== 'worktracking' && wtActive) {
    var wizOpen = !!document.getElementById('wt-wizard-modal') || !!document.getElementById('wt-abw-modal');
    var inProject = typeof WT !== 'undefined' && WT.proj && WT.view !== 'list';
    // r370: in-app question; navigation stays synchronous for every caller — we stop here and re-enter only on Yes.
    var _wtMsg = !_wtLeaveOk && (wizOpen ? 'You are in the middle of a wizard.\n\nYour progress has been saved as a draft — you can resume it next time.\n\nLeave anyway?'
                               : (inProject ? 'Leave Work Tracking?\n\nAll your work is saved. You can come back any time.' : ''));
    if (_wtMsg) {
      _routeRevert();
      showConfirm(_wtMsg, { title:'Leave Work Tracking', okLabel:'Leave' }).then(function(ok){ if (ok) goPage(id, true); });
      return;
    }
  }
  // Warn if leaving Quick Quote with unsaved changes — use in-app modal not browser confirm
  var qqPage = document.getElementById('page-qq');
  var qqActive = qqPage && qqPage.classList.contains('active');
  if (id !== 'qq' && qqActive && typeof _qqDirty !== 'undefined' && _qqDirty) {
    // Show in-app modal instead of browser confirm
    _qqNavTarget = id;
    var modal = document.getElementById('modal-qq-nav-warn');
    var msg = document.getElementById('modal-qq-nav-msg');
    var idEl = document.getElementById('qq-id');
    var hasSavedStub = idEl && idEl.value;
    if (msg) msg.textContent = 'Save your changes before you leave this quote?';   // r592: no more "unsaved" + "auto-saved" in one box
    if (modal) { modal.style.display = 'flex'; }
    _routeRevert();
    return; // don't navigate yet
  }
  // r573: any other pop-up editor with unsaved changes asks first (js/unsaved.js)
  if (typeof _unsavedGuardNav === 'function' && _unsavedGuardNav(function(){ goPage(id); })) { if (typeof _routeRevert === 'function') _routeRevert(); return; }
  // Warn on unsaved Work Order changes before navigating away (mirrors the quote guard above)
  var woModalEl = document.getElementById('modal-work-order');
  if (woModalEl && woModalEl.classList.contains('open') && typeof _woDirty !== 'undefined' && _woDirty) {
    _woNavTarget = id;
    var woWarn = document.getElementById('modal-wo-nav-warn');
    if (woWarn) { woWarn.style.display = 'flex'; _routeRevert(); return; } // don't navigate yet
  }
  // Hide the document prev/next arrows when navigating pages (openers re-show them as needed)
  if (typeof hideDocNav === 'function') hideDocNav();
  // Close any open document modal when navigating via the menu, so the destination page is
  // visible instead of staying hidden behind the modal (matches how leaving the quote page works).
  ['modal-work-order','modal-invoice','modal-contract','modal-view-quote'].forEach(function(mid){
    var mm = document.getElementById(mid); if (mm) mm.classList.remove('open');
  });
  document.querySelectorAll('.page').forEach(function(p){p.classList.remove('active')});
  document.querySelectorAll('.nav-item').forEach(function(n){n.classList.remove('active')});
  // Enforce nav permissions on every navigation — one place, always runs
  if (typeof enforceNavPermissions === 'function') enforceNavPermissions();
  // Always close dispatch detail panel when navigating away
  var dp = document.getElementById('dispatch-detail-panel');
  if (dp) dp.style.display = 'none';
  // Stop dispatch refresh timer if leaving dispatch
  if (id !== 'dispatch' && _dispatchRefreshTimer) {
    clearInterval(_dispatchRefreshTimer);
    _dispatchRefreshTimer = null;
  }
  // Stop the Tools live-refresh poll when leaving the Tools page
  if (id !== 'tools' && typeof _stopToolsLivePoll === 'function') _stopToolsLivePoll();
  var pg = document.getElementById('page-'+id);
  if (pg) pg.classList.add('active');
  if (typeof _listSearchReset === 'function') _listSearchReset(id);
  document.querySelectorAll('.nav-item[data-page="'+id+'"]').forEach(function(ni){ ni.classList.add('active'); });
  if (typeof _pageFamilyApply === 'function') { try { _pageFamilyApply(id); } catch(e){} }   // r655: tab strip + parent menu item lit
  var tt = document.getElementById('topbar-title');
  if (tt) tt.textContent = PAGE_TITLES[id] || id;
  // Render page content
  if (id==='dash')       { renderDash(); if (typeof applyDashPrefs === 'function') applyDashPrefs(); }
  if (id==='quotes') {
    // Apply saved default sort on page visit
    var qs = document.getElementById('q-sort');
    if (qs) {
      var savedSort = (DB.settings && DB.settings.quoteDefaultSort) || 'num-desc';
      qs.value = savedSort;
    }
    renderQuotes();
  }
  if (id==='customers')  renderCustomers();
  if (id==='leads')      { if (typeof renderLeadsPage==='function') renderLeadsPage(); }   // r381
  if (id==='myleads')    { if (typeof renderMyLeadsPage==='function') renderMyLeadsPage(); }   // r398
  if (id==='vehicles')   { if(typeof renderVehicles==='function') renderVehicles(); }
  if (id==='contracts')  renderContracts();
  if (id==='recurring')  renderRecurring();
  if (id==='equipment')  renderEquipment();
  if (id==='voip')       renderVoip();
  if (id==='contacts')   renderContacts();
  if (id==='jobs')       renderJobs();
  if (id==='team')       { renderTeam(); if (typeof renderUserAccessPanel==='function') renderUserAccessPanel(); }
  if (id==='calendar')   { if (typeof renderCalendar === 'function') renderCalendar(); }
  if (id==='workorders') { if (typeof initWorkOrdersPage === 'function') initWorkOrdersPage(); }
  if (id==='wo-settings'){ if (typeof renderWOSettingsPage === 'function') renderWOSettingsPage(); }
  if (id==='purchaseorders') { if (typeof renderPOList === 'function') renderPOList(); }
  if (id==='rfq')            { if (typeof renderRFQList === 'function') renderRFQList(); }
  if (id==='vendors')    { if (typeof renderVendors === 'function') renderVendors(); }
  if (id==='scanner')    { if (typeof renderScannerPage === 'function') renderScannerPage(); }
  if (id==='dash')       { if (typeof renderDashReorderAlert === 'function') setTimeout(renderDashReorderAlert, 200); }
  if (id==='auditlog')   { if (typeof loadAuditLogFromCloud === 'function') setTimeout(loadAuditLogFromCloud, 100); else if (typeof renderAuditLog === 'function') setTimeout(renderAuditLog, 100); }
  if (id==='recyclebin') { if (typeof renderRecycleBin === 'function') setTimeout(renderRecycleBin, 100); }
  if (id==='catalog')    { _pumActive=false; renderCatalog(); }
  else if (id==='templates') renderTemplates();
  if (id==='reports')    renderReports();
  if (id==='expenses')   { if (typeof renderExpensesPage==='function') renderExpensesPage(); }
  if (id==='perdiem')    { if (typeof renderPerDiemPage==='function') renderPerDiemPage(); }
  if (id==='notifrules') { if (typeof renderNotifRulesPage==='function') setTimeout(renderNotifRulesPage, 50); }
  if (id==='notiflog') { if (typeof renderNotifLogPage==='function') setTimeout(renderNotifLogPage, 50); }
  if (id==='notifications') { if (typeof renderNotificationsPage==='function') setTimeout(renderNotificationsPage, 50); }
  if (id==='inventory')  renderInventory();
  if (id==='tools')      { setTimeout(renderTools, 50); if (typeof _startToolsLivePoll==='function') _startToolsLivePoll(); }
  if (id==='settings')   { loadSettings(); setTimeout(function(){ renderPermissionsEditor(); var _t = (typeof _applyMsTabPerms==='function') ? _applyMsTabPerms() : 'company'; switchMsTab(_t); initViewAsCard(); window.scrollTo(0,0); var p=document.getElementById('page-settings'); if(p)p.scrollTop=0; }, 150); }
  if (id==='qq')         { renderTplLibrary(); setTimeout(populateJTDropdown, 150); }
qqStage4Init();
  if (id==='field')      setTimeout(renderFieldPage, 50);
  if (id==='timesheet')  { var today=getTodayISO(); var dtEl=document.getElementById('ts-date-filter'); if(dtEl&&!dtEl.value) dtEl.value=today; setTimeout(loadTimesheets,50); }
  if (id==='worktracking') { setTimeout(renderWorkTracking, 50); }
  if (id==='dispatch')     { setTimeout(initDispatchBoard, 50); }
  if (id==='invoices')     { setTimeout(renderInvoicesPage, 50); }
  // r57 — cross-device freshness. Opening a page where another device may have just
  // re-assigned work (Work Orders or the field tech's page) pulls the latest from the
  // cloud immediately instead of waiting out the 15-min auto-sync. Reuses the throttled,
  // edit/modal-safe return sync; the r42 post-sync redraw repaints the list in place.
  if ((id==='workorders' || id==='field') && typeof _syncDataOnReturn === 'function') {
    setTimeout(_syncDataOnReturn, 0);
  }
  // Sync mobile bottom nav highlight
  var mobilePages = ['dash','qq','field','jobs','inventory'];
  document.querySelectorAll('.mob-nav-item').forEach(function(item){ item.classList.remove('active'); });
  if (mobilePages.includes(id)) {
    var mob = document.getElementById('mob-'+id);
    if (mob) mob.classList.add('active');
  }
  var mobf = document.getElementById('mobf-'+id); if (mobf) mobf.classList.add('active');   // r388: favorites bar
  // Close mobile sidebar after navigation
  if (document.body.classList.contains('is-mobile')) {
    var sidebar = document.getElementById('sidebar');
    var overlay = document.getElementById('mobile-overlay');
    if (sidebar) { sidebar.classList.remove('mobile-open'); sidebar.style.transform='translateX(-220px)'; sidebar.style.boxShadow='none'; }
    if (overlay) overlay.classList.remove('visible');
  }
  // Every page opens scrolled to the absolute top — run now and again after any
  // async render settles (some pages render on a short timeout).
  _scrollPageTop(id);
  if (window.requestAnimationFrame) requestAnimationFrame(function(){ _scrollPageTop(id); });
  setTimeout(function(){ _scrollPageTop(id); }, 90);
  // Reflect the page we landed on in the URL (enables Back/Forward + deep links)
  _syncHash(id);
}

// Scroll a freshly-opened page to the very top. Any of these can be the scroll
// container depending on the page/screen size, so reset them all defensively.
function _scrollPageTop(id){
  try { window.scrollTo(0, 0); } catch(e){}
  try { if (document.scrollingElement) document.scrollingElement.scrollTop = 0; } catch(e){}
  ['content', 'page-'+id].forEach(function(cid){
    var el = document.getElementById(cid); if (el) el.scrollTop = 0;
  });
  var main = document.querySelector('.main, .main-content, main');
  if (main) main.scrollTop = 0;
}

// ============================================================
// CLIENT-SIDE HASH ROUTING  (Back/Forward + open-in-new-tab + refresh-safe)
// ------------------------------------------------------------
// goPage() stays the single navigation entry point. After it renders a page it
// records the page in the URL hash (#/<pageId>) via _syncHash(), which pushes a
// browser history entry — so the browser Back/Forward buttons walk the page
// history, links can point at #/<page> to open in a new tab, and a refresh
// re-lands on the same page. A hashchange listener drives goPage() in the other
// direction (Back/Forward/typed hash). Two flags keep the two directions from
// echoing each other: _suppressHashNav (a goPage->hash write we must ignore) and
// _navIsBack (this goPage call originated from a hash change, so a blocked
// navigation must put the hash back). Only pages in PAGE_TITLES are routable.
// ============================================================
var _suppressHashNav = false;   // true while goPage is writing the hash itself
var _navIsBack = false;         // true while goPage is running for a hashchange

// The page id of the currently-visible page (from the active .page element).
function _currentPageId() {
  var el = document.querySelector('.page.active');
  if (!el || !el.id) return '';
  return el.id.replace(/^page-/, '');
}

// Parse the page id out of the location hash: "#/invoices" -> "invoices".
function _hashPageId() {
  var h = String(location.hash || '');
  h = h.replace(/^#\/?/, '');      // drop leading "#" or "#/"
  h = h.split(/[\/?#]/)[0];        // first segment only
  return h;
}

// Write the hash to match the page we just navigated to. Only writes when it
// differs (so Back/Forward, which already changed the hash, add no extra entry),
// and flags the write so our own hashchange listener ignores it.
function _syncHash(id) {
  if (!id) return;
  var want = '#/' + id;
  if (location.hash !== want) {
    _suppressHashNav = true;
    location.hash = want;
  }
}

// A guard blocked a navigation that came from Back/Forward — the hash now points
// at a page we did NOT move to. Put it back to the page still on screen.
function _routeRevert() {
  if (!_navIsBack) return;         // click-blocked navs never moved the hash
  _syncHash(_currentPageId());
}

// (r316) Record deep link: "#/open/<module>/<id>" (used by notification emails) → the same router the bell
// uses (wtOpenNotifTarget), so an email link lands on the exact record. Returns true when it handled the hash.
function _handleOpenDeepLink(){
  var raw = String(location.hash || '').replace(/^#\/?/, '');
  var m = raw.match(/^open\/([a-z_]+)\/(.*)$/i);
  if (!m) return false;
  var mod = m[1], id = '';
  try { id = decodeURIComponent(m[2] || ''); } catch(e) { id = m[2] || ''; }
  if (typeof wtOpenNotifTarget === 'function') wtOpenNotifTarget(mod, id);   // goPage() rewrites the hash to the page
  return true;
}
window._handleOpenDeepLink = _handleOpenDeepLink;

// Drive goPage from the URL when the user hits Back/Forward or edits the hash.
window.addEventListener('hashchange', function () {
  if (_suppressHashNav) { _suppressHashNav = false; return; } // our own write
  if (typeof _currentUser === 'undefined' || !_currentUser) return; // not signed in
  if (_handleOpenDeepLink()) return;                                  // r316: #/open/<module>/<id>
  var id = _hashPageId();
  if (!id || !PAGE_TITLES[id]) return;      // unknown/empty hash — ignore
  if (id === _currentPageId()) return;      // already on that page
  _navIsBack = true;
  try { goPage(id); } finally { _navIsBack = false; }
});

// After login/refresh, land on the page named in the hash (deep link / refresh).
// No-op when there is no explicit, valid hash — leaves the default landing page.
var _bootRouteApplied = false;
function _applyBootRoute() {
  if (_bootRouteApplied) return;
  _bootRouteApplied = true;
  // r316: an email deep link (#/open/<module>/<id>) — open the record once the app has settled.
  if (/^#\/?open\//i.test(String(location.hash||''))) { setTimeout(function(){ try{ _handleOpenDeepLink(); }catch(e){} }, 700); return; }
  var id = _hashPageId();
  if (id && PAGE_TITLES[id]) {
    // Deep link / refresh: land on the page named in the hash.
    try { goPage(id); } catch (e) {}
    // r715: …and reopen the record that was open on that page in this tab (quote, WO, PO, invoice, customer, contact, lead).
    try { if (typeof btReopenAfterBoot === 'function') btReopenAfterBoot(id); } catch (e) {}
  } else {
    // No hash on this boot — stamp the current landing page onto the ROOT history
    // entry (replace, not push) so Back walks pages cleanly and the very first
    // Back exits the app rather than landing on a hash-less in-between state.
    try {
      var cur = _currentPageId();
      if (cur) history.replaceState(null, '', '#/' + cur);
    } catch (e) {}
  }
}

// ============================================================
// PER-USER MENU CUSTOMIZATION  (favorites / hide / collapse)
// ------------------------------------------------------------
// Preferences live in the user_ui_prefs table (cloud, self-only RLS, migration
// _19) so a person's menu follows them across tabs and devices. This overlay
// ALWAYS sits on top of role permissions (enforceNavPermissions): it can only
// tidy what a role already shows — it can never reveal a page the role can't
// see. enforceNavPermissions() calls initMenuChrome() + applyUserMenuPrefs() at
// its end, so the overlay re-applies on login and on every navigation.
// ============================================================
var _uiPrefs = { favorites: [], hidden: [], collapsed: [] };
var _uiPrefsLoaded = false;
var _uiPrefsExists = false;   // true once THIS user has their own saved prefs row
var _uiPrefsSaveTimer = null;
var _menuChromeInit = false;
var _menuAnimReady = false;

// r655 (Joe 12/24, MAP-r655) — the left menu's headings and what opens as a tab inside another page.
// _MENU_LAYOUT mirrors index.html's sidebar (tests/menu_regroup_r655 checks they match). Saved menus are keyed by heading
// TEXT, so a renamed heading needs a line in _MENU_HEADING_MAP or people's saved order/collapsed headings are lost.
var _MENU_LAYOUT = [
  ['Sales & Marketing',     ['leads','quotes','catalog']],
  ['Accounts',              ['customers','contacts','contracts']],
  ['Service & Scheduling',  ['workorders','dispatch','calendar','worktracking']],
  ['Invoicing',             ['invoices','recurring']],
  ['Purchasing',            ['rfq','purchaseorders','vendors']],
  ['Inventory & Equipment', ['inventory','tools','vehicles']],
  ['Time & Payroll',        ['field','timesheet','expenses','perdiem']],
  ['Admin',                 ['reports','team','notifrules','settings']]
];
// Old heading text → new. "Jobs" is from a menu older than r654 and still sits in some saved menus (prod 12/24).
var _MENU_HEADING_MAP = { 'Sales':'Sales & Marketing', 'Contacts':'Accounts', 'Operations':'Service & Scheduling', 'Jobs':'Service & Scheduling',
  'Billing':'Invoicing', 'Field & Time':'Time & Payroll', 'Office / Admin':'Admin' };
// A page that opens as a tab of another page (no menu item of its own) → that page. Used for saved favorites/hidden.
var _MENU_TAB_PARENT = { myleads:'leads', templates:'quotes', equipment:'recurring', voip:'recurring', scanner:'inventory',
  notiflog:'notifrules', auditlog:'settings', recyclebin:'settings' };
// Translate a saved menu (a person's row or the company default) from old heading names to the r655 ones. Pure and
// idempotent: input already in the new names comes back unchanged. Done on read — the new names are written back the
// next time that menu is saved; no SQL, nothing deleted.
function _migrateMenuPrefs(p) {
  if (!p || typeof p !== 'object') return p;
  var isOld = function (k) { return Object.prototype.hasOwnProperty.call(_MENU_HEADING_MAP, k); };
  var mapK = function (k) { return isOld(k) ? _MENU_HEADING_MAP[k] : k; };
  var newHeads = _MENU_LAYOUT.map(function (h) { return h[0]; });
  var headOf = {}; _MENU_LAYOUT.forEach(function (h) { h[1].forEach(function (id) { headOf[id] = h[0]; }); });
  var so = Array.isArray(p.sectionOrder) ? p.sectionOrder : [], co = Array.isArray(p.collapsed) ? p.collapsed : [];
  var io = (p.itemOrder && typeof p.itemOrder === 'object' && !Array.isArray(p.itemOrder)) ? p.itemOrder : {};
  var favs = Array.isArray(p.favorites) ? p.favorites : [], hid = Array.isArray(p.hidden) ? p.hidden : [];
  var isTab = function (id) { return Object.prototype.hasOwnProperty.call(_MENU_TAB_PARENT, id); };
  var needs = so.some(isOld) || co.some(isOld) || Object.keys(io).some(isOld) || favs.some(isTab) || hid.some(isTab);
  if (!needs) return p;
  var out = {}; Object.keys(p).forEach(function (k) { out[k] = p[k]; });
  var uniq = function (a) { var seen = {}; return a.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }); };
  var known = function (k) { return newHeads.indexOf(k) >= 0 || k === '⭐ Favorites'; };
  if (so.length) {
    var o = uniq(so.map(mapK)).filter(known);
    var after = function (anchor, k) { if (o.indexOf(k) >= 0) return; var i = o.indexOf(anchor); if (i < 0) o.push(k); else o.splice(i + 1, 0, k); };
    after('Invoicing', 'Purchasing'); after('Purchasing', 'Inventory & Equipment');
    newHeads.forEach(function (k) { if (o.indexOf(k) < 0) o.push(k); });
    out.sectionOrder = o;
  }
  out.collapsed = uniq(co.map(mapK)).filter(known);
  if (Object.keys(io).some(isOld)) {
    // A new heading takes its saved order only from the old heading(s) it came from (Billing → Invoicing, Jobs/Operations →
    // Service & Scheduling …); its other items follow in the default order. Purchasing and Inventory & Equipment have no
    // single old heading, so they start in the default order. Keys already in new names are kept as they are.
    var keyOrder = uniq(so.concat(Object.keys(io))).filter(function (k) { return Array.isArray(io[k]); });
    var nio = {};
    _MENU_LAYOUT.forEach(function (h) {
      if (Array.isArray(io[h[0]])) { nio[h[0]] = io[h[0]].slice(); return; }
      var got = [];
      keyOrder.forEach(function (k) { if (isOld(k) && _MENU_HEADING_MAP[k] === h[0]) got = got.concat(io[k]); });
      got = uniq(got).filter(function (id) { return headOf[id] === h[0]; });
      if (got.length) nio[h[0]] = got.concat(h[1].filter(function (id) { return got.indexOf(id) < 0; }));
    });
    out.itemOrder = nio;
  }
  var toParent = function (id) { return isTab(id) ? _MENU_TAB_PARENT[id] : id; };
  out.favorites = uniq(favs.map(toParent));
  out.hidden = uniq(hid.map(toParent));
  return out;
}

function _normUiPrefs(p) {
  p = _migrateMenuPrefs(p || {});   // r655: old heading names → new
  p = p || {};
  var io = {};
  if (p.itemOrder && typeof p.itemOrder === 'object') {
    Object.keys(p.itemOrder).forEach(function (k) { if (Array.isArray(p.itemOrder[k])) io[k] = p.itemOrder[k].slice(); });
  }
  return {
    favorites:   Array.isArray(p.favorites)   ? p.favorites.slice()   : [],
    hidden:      Array.isArray(p.hidden)      ? p.hidden.slice()      : [],
    collapsed:   Array.isArray(p.collapsed)   ? p.collapsed.slice()   : [],
    dashHidden:  Array.isArray(p.dashHidden)  ? p.dashHidden.slice()  : [],  // hidden dashboard tiles/cards
    itemOrder:   io,                                                          // { sectionKey: [pageId,...] }
    sectionOrder:Array.isArray(p.sectionOrder)? p.sectionOrder.slice(): [],   // [sectionKey,...]
    dashLayout:  Array.isArray(p.dashLayout)  ? p.dashLayout.slice()  : [],   // [{id,x,y,w,h},...] (dashboard grid)
    statOrder:   Array.isArray(p.statOrder)   ? p.statOrder.slice()   : [],   // [statTileId,...] (dashboard stat strip)
    searches:    (p.searches && typeof p.searches==='object' && !Array.isArray(p.searches)) ? p.searches : {},  // { listId: [{name,q,filter,sort},...] } saved search views
    uiScale:     (typeof p.uiScale==='number' && p.uiScale>0) ? p.uiScale : 1,  // per-user whole-app text size (CSS zoom)
    navCollapsed:!!p.navCollapsed  // per-user: left menu collapsed to an icon rail (desktop only)
  };
}

// ---- Company default menu (owner sets it; everyone inherits until they personalize) ----
// Stored in DB.settings.menuDefault, which is company-wide and already cloud-synced.
function _companyMenuDefault() {
  try { return _normUiPrefs((typeof DB !== 'undefined' && DB.settings) ? DB.settings.menuDefault : null); }
  catch (e) { return _normUiPrefs(null); }
}
// The prefs to DISPLAY: this user's own if they've personalized, else the company default.
function _effPrefs() {
  return _uiPrefsExists ? _uiPrefs : _companyMenuDefault();
}
// Before the user's first personal edit, seed their prefs from the company default so
// their first change starts from that baseline instead of a blank slate.
function _ensurePersonal() {
  if (!_uiPrefsExists) { _uiPrefs = _normUiPrefs(_companyMenuDefault()); _uiPrefsExists = true; }
}
function _companyDefaultIsSet() {
  var d = _companyMenuDefault();
  return (d.favorites.length + d.hidden.length + d.collapsed.length + d.dashHidden.length
    + Object.keys(d.itemOrder || {}).length + d.sectionOrder.length + d.dashLayout.length
    + d.statOrder.length) > 0;
}

// Load this user's saved menu prefs from the cloud (self-only row).
// ---- UI text size: scales the whole app via CSS zoom, saved per-user (cloud-synced). ----
var _UI_SCALE_MIN=0.8, _UI_SCALE_MAX=1.6, _UI_SCALE_STEP=0.1;
function _getUiScale(){ try{ var v=_effPrefs().uiScale; return (typeof v==='number'&&v>0)?v:1; }catch(e){ return 1; } }
function _applyUiScale(v){
  v=(typeof v==='number'&&v>0)?v:1;
  try{ document.body.style.zoom = (v!==1) ? String(v) : ''; }catch(e){}
  // Keep modal height within the REAL screen at any zoom. body{zoom} scales vh
  // units too, so a fixed 90vh box renders at 90*v% of the screen - above ~110%
  // its sticky header (holding the close/Cancel/Save buttons) floats off the top
  // and the modal cannot be closed. Dividing the cap by the zoom cancels that out
  // so the box always fits and the header stays reachable. See .modal-box rules.
  try{
    var base = (document.body && document.body.classList.contains('is-mobile')) ? 94 : 90;
    document.documentElement.style.setProperty('--modal-maxh', (base/v).toFixed(2)+'vh');
    // Same fix for the fixed, full-height left sidebar: a 100vh column renders at
    // 100*v% of the screen under body{zoom}, pushing the bottom nav items (and the
    // scroll end) below the screen edge. Dividing by the zoom keeps it exactly one
    // real screen tall so overflow-y:auto can reach every item. See #sidebar.
    document.documentElement.style.setProperty('--sidebar-h', (100/v).toFixed(2)+'vh');
  }catch(e){}
  try{ var pct=Math.round(v*100)+'%'; [].forEach.call(document.querySelectorAll('.ts-val'), function(el){ el.textContent=pct; }); }catch(e){}
}
function uiScaleBump(dir){
  var v=Math.round((_getUiScale()+dir*_UI_SCALE_STEP)*10)/10;
  if(v<_UI_SCALE_MIN) v=_UI_SCALE_MIN; if(v>_UI_SCALE_MAX) v=_UI_SCALE_MAX;
  _ensurePersonal(); _uiPrefs.uiScale=v; saveUiPrefs();
  _applyUiScale(v);
  if(typeof showToast==='function') showToast('Text size '+Math.round(v*100)+'%','info',1100);
}
function uiScaleReset(){ _ensurePersonal(); _uiPrefs.uiScale=1; saveUiPrefs(); _applyUiScale(1); }

// ---- Left menu collapse to an icon rail (desktop only, saved per-user / cloud-synced) ----
function _getNavCollapsed(){ try{ return !!_effPrefs().navCollapsed; }catch(e){ return false; } }
function _applyNavCollapsed(on){
  try{
    var mobile = document.body && document.body.classList.contains('is-mobile');
    if (mobile) on = false;                       // never rail-collapse on phones (menu is a slide-over there)
    document.body.classList.toggle('nav-rail', !!on);
    var btn = document.getElementById('nav-rail-toggle');
    if (btn){ btn.textContent = on ? '\u203a' : '\u2039'; btn.title = on ? 'Expand menu' : 'Collapse menu'; }
    if (on){                                       // give each icon a native tooltip of its page name
      [].forEach.call(document.querySelectorAll('#sidebar .nav-item'), function(a){
        if (a.getAttribute('data-tip')) return;
        var ic=a.querySelector('.nav-icon'); var label=a.textContent||'';
        if (ic) label = label.replace(ic.textContent||'','');
        label = label.replace(/\s+/g,' ').trim();
        if (label){ a.setAttribute('title', label); a.setAttribute('data-tip','1'); }
      });
    }
  }catch(e){}
}
function toggleSidebarRail(){
  _ensurePersonal();
  var on = !_getNavCollapsed();
  _uiPrefs.navCollapsed = on; saveUiPrefs();
  _applyNavCollapsed(on);
}

async function loadUiPrefs() {
  try {
    if (typeof _sb !== 'undefined' && _sb && _currentUser && _currentUser.id) {
      var res = await _sb.from('user_ui_prefs').select('prefs').eq('user_id', _currentUser.id).maybeSingle();
      var found = !!(res && !res.error && res.data && res.data.prefs);
      _uiPrefs = _normUiPrefs(found ? res.data.prefs : null);
      _uiPrefsExists = found;   // no personal row yet → inherit the company default
    } else {
      _uiPrefs = _normUiPrefs(null); _uiPrefsExists = false;
    }
  } catch (e) { _uiPrefs = _normUiPrefs(null); _uiPrefsExists = false; }
  _uiPrefsLoaded = true;
  try { initMenuChrome(); } catch (e) {}
  try { applyUserMenuPrefs(); } catch (e) {}
  try { applyDashPrefs(); } catch (e) {}
  try { _applyUiScale(_getUiScale()); } catch (e) {}
  try { _applyNavCollapsed(_getNavCollapsed()); } catch (e) {}
}

// Debounced save of the current prefs (upsert into the user's own row).
function saveUiPrefs() {
  if (_uiPrefsSaveTimer) clearTimeout(_uiPrefsSaveTimer);
  _uiPrefsSaveTimer = setTimeout(function () {
    _uiPrefsSaveTimer = null;
    try {
      if (typeof _sb !== 'undefined' && _sb && _currentUser && _currentUser.id) {
        _sb.from('user_ui_prefs')
          .upsert({ user_id: _currentUser.id, prefs: _uiPrefs, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
          .then(function (res) { if (res && res.error) console.warn('[uiPrefs] save error:', res.error.message); });
      }
    } catch (e) { console.warn('[uiPrefs] save failed:', e && e.message); }
  }, 600);
}

// Quick-add "+" map: menu page -> where to go + which add-function to fire. Clicking the
// "+" on a menu item jumps straight into creating that record. Quotes routes to the Quick
// Quote page (which IS the new-quote flow); the rest open the entity's "new" form/modal.
// ============================================================
// Per-list search: reset-on-return + Favorites (integrated dropdown)
// ------------------------------------------------------------
// Each configured list gets an integrated search control: the search
// box with an in-pill "clear" (back to the full list), plus a Favorites
// dropdown tucked against its right edge. A favorite stores the whole
// view (search text + filter + sort). Star one as the DEFAULT and it
// auto-applies whenever you open that list; with none starred the list
// opens to all records (the prior behavior). Rows drag to reorder
// (SortableJS), and deleting one asks for an inline Yes/No first.
// Per-user, cloud-synced via user_ui_prefs
// (prefs.searches[listId] = [{name,q,filter,sort,def?}], order = list order).
// To add a list: add one entry to LIST_SEARCH_CFG below.
// ============================================================
var LIST_SEARCH_CFG = {
  customers:      { input:'cust-search',     filter:'cust-filter',          sort:'cust-sort', defFilter:'', defSort:'name-asc', render:'renderCustomers' },
  quotes:         { input:'q-search',        filter:'q-filter',             sort:'q-sort',    defFilter:'', defSort:'',         render:'renderQuotes' },
  workorders:     { input:'wo-search',       filter:'wo-filter-status',     sort:null,        defFilter:'', defSort:'',         extras:['wo-filter-priority','wo-filter-type','wo-filter-brand','wo-filter-statuses'], onReset:'woClearChipState', isActive:'woHasChipState', render:'renderWorkOrders' },
  jobs:           { input:'job-search',      filter:'job-filter-status',    sort:'job-sort',  defFilter:'', defSort:'',         render:'renderJobs' },
  invoices:       { input:'invp-search',     filter:'invp-filter',          sort:null,        defFilter:'', defSort:'',         render:'renderInvoicesPage' },
  contacts:       { input:'cont-search',     filter:'cont-filter',          sort:'cont-sort', defFilter:'', defSort:'name-asc', render:'renderContacts' },
  purchaseorders: { input:'po-search',       filter:'po-filter-status',     sort:null,        defFilter:'', defSort:'',         render:'renderPOList' },
  vendors:        { input:'vendor-search',   filter:null,                   sort:null,        defFilter:'', defSort:'',         render:'renderVendors' },
  tools:          { input:'tool-search',     filter:'tool-cat-filter',      sort:null,        defFilter:'', defSort:'',         render:'renderTools' },
  contracts:      { input:'contract-search', filter:'contract-filter-type', sort:null,        defFilter:'', defSort:'',         extras:['contract-filter-status'], render:'renderContracts' },
  recurring:      { input:'rc-search',       filter:'rc-filter-type',       sort:null,        defFilter:'', defSort:'',         extras:['rc-filter-status'], render:'renderRecurring' },
  vehicles:       { input:'veh-search',      filter:'veh-filter',           sort:'veh-sort',  defFilter:'', defSort:'',         render:'renderVehicles' },
  catalog:        { input:'cat-search',      filter:'cat-filter',           sort:null,        defFilter:'', defSort:'',         extras:['cat-vfilter'],    render:'renderCatalog' },
  inventory:      { input:'inv-search',      filter:'inv-cat-filter',       sort:null,        defFilter:'', defSort:'',         extras:['inv-loc-filter'], render:'renderInventory' }
};

// ── Reusable click-to-sort column headers for list views ───────────────────────
// Generalizes the Work Orders sort-header pattern so every list can have clickable,
// stateful column headers (⇅ idle, ▲/▼ active; click again flips direction).
//   lsHdr(listId, field, label) -> a sortable header cell
//   lsApply(listId, rows, getVal) -> rows sorted by the active column (no-op when none)
// Click is delegated. State is per-list, held for the session. (Folding the active
// sort into a saved Favorite is a follow-up.)
var _LS_SORT = {};
// Tag each list config with its own key so favorites helpers can read/write the
// per-list column-sort state (_LS_SORT[listId]) without threading listId through.
try{ Object.keys(LIST_SEARCH_CFG).forEach(function(k){ LIST_SEARCH_CFG[k]._id = k; }); }catch(e){}
function _lsEq(x,y){ x=(x&&x.field)?x:null; y=(y&&y.field)?y:null; if(!x&&!y)return true; if(!x||!y)return false; return x.field===y.field && (!!x.asc)===(!!y.asc); }
var _lsCssDone = false;
function _lsInjectCss(){
  if (_lsCssDone || document.getElementById('ls-sort-css')) { _lsCssDone = true; return; }
  _lsCssDone = true;
  var st = document.createElement('style'); st.id = 'ls-sort-css';
  st.textContent = '.ls-hdr{cursor:pointer;user-select:none;display:inline-flex;align-items:center;gap:3px;white-space:nowrap}'
    + '.ls-hdr:hover{color:#1565c0}.ls-hdr.active{color:#1565c0}'
    + '.ls-hdr .ls-ind{font-size:9px;opacity:.55}.ls-hdr.active .ls-ind{opacity:1}';
  (document.head||document.documentElement).appendChild(st);
}
function lsHdr(listId, field, label){
  _lsInjectCss();
  var s = _LS_SORT[listId]; var active = !!(s && s.field===field);
  var ind = active ? (s.asc?'▲':'▼') : '⇅';
  var lbl = (typeof escHtml==='function') ? escHtml(label) : String(label);
  return '<span class="ls-hdr'+(active?' active':'')+'" data-ls="'+listId+'" data-field="'+field+'" title="Sort by '+lbl+'">'+lbl+'<span class="ls-ind">'+ind+'</span></span>';
}
function lsSort(listId, field){
  var s = _LS_SORT[listId];
  if (s && s.field===field){ s.asc = !s.asc; } else { _LS_SORT[listId] = {field:field, asc:true}; }
  var cfg = (typeof LIST_SEARCH_CFG!=='undefined') && LIST_SEARCH_CFG[listId];
  if (cfg && cfg.render && typeof window[cfg.render]==='function'){ try{ window[cfg.render](); }catch(e){} }
}
function lsApply(listId, rows, getVal){
  var s = _LS_SORT[listId];
  if (!s || !s.field || !Array.isArray(rows)) return rows;
  var f = s.field, dir = s.asc ? 1 : -1;
  return rows.slice().sort(function(a,b){
    var av = getVal(a,f), bv = getVal(b,f);
    var an = (av==null||av===''), bn = (bv==null||bv==='');
    if (an && bn) return 0; if (an) return 1; if (bn) return -1;   // blanks sort last
    if (typeof av==='number' && typeof bv==='number') return (av-bv)*dir;
    return String(av).localeCompare(String(bv), undefined, {numeric:true, sensitivity:'base'}) * dir;
  });
}
if (typeof document!=='undefined' && typeof window!=='undefined' && !window._lsClickHooked){
  window._lsClickHooked = true;
  document.addEventListener('click', function(e){
    var h = (e.target && e.target.closest) ? e.target.closest('.ls-hdr') : null;
    if (h && h.getAttribute('data-ls')){ e.preventDefault(); e.stopPropagation(); lsSort(h.getAttribute('data-ls'), h.getAttribute('data-field')); }
  });
}
var _favEditing = {};          // listId -> suggested name while the save box is open
var _favConfirmDel = {};       // listId -> index of the row awaiting a delete Yes/No
var _favCssInjected = false;
var _favMenuDocHooked = false;

function _favEsc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }

function _favInjectCss(){
  if (_favCssInjected || document.getElementById('sf-fav-css')) { _favCssInjected = true; return; }
  _favCssInjected = true;
  var st = document.createElement('style'); st.id = 'sf-fav-css';
  st.textContent = `
.sf-unit{display:flex;align-items:stretch;background:#fff;border:1.5px solid var(--sf-bd,#e0e0e0);border-radius:7px;min-height:38px;flex:1 1 320px;max-width:470px;min-width:240px;position:relative}
.sf-unit:focus-within{border-color:#1565C0;box-shadow:0 0 0 3px rgba(25,118,210,.1)}
.sf-unit .sf-search{position:relative;flex:1;display:flex;align-items:center;min-width:0}
.sf-unit .sf-search input,.sf-unit input.search-input{border:none!important;outline:none!important;background:transparent!important;width:100%!important;max-width:none!important;padding:8px 6px 8px 12px!important;margin:0!important;font-family:inherit;font-size:13px;color:#1A1A2E;box-shadow:none!important}
.sf-unit .sf-clr{margin-right:4px;width:18px;height:18px;border-radius:50%;border:none;background:#e2e8f0;color:#475569;font-size:11px;cursor:pointer;display:none;align-items:center;justify-content:center;flex:none;padding:0;line-height:1}
.sf-unit .sf-clr:hover{background:#cbd5e1}
.sf-unit.sf-dirty .sf-clr{display:inline-flex}
.sf-unit .sf-div{width:1px;background:#E0E0E0;margin:6px 0;flex:none}
.sf-fav{border:none;background:transparent;cursor:pointer;font-family:inherit;font-size:12.5px;color:#1A1A2E;padding:0 11px;display:flex;align-items:center;gap:6px;border-radius:0 6px 6px 0;white-space:nowrap;flex:none}
.sf-fav:hover{background:#F0F6FF}
.sf-fav .sf-star{color:#F59E0B;font-size:13px}
.sf-fav .sf-cap{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sf-fav .sf-chg{background:#1565C0;color:#fff;border-radius:10px;font-size:10px;padding:1px 8px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.sf-fav .sf-car{opacity:.55;font-size:10px}
.sf-fav.sf-on{color:#1565C0;background:#F0F6FF}
.sf-fav.sf-on .sf-chg{background:#0d4a94;color:#fff}
.sf-menu{position:absolute;z-index:60;top:calc(100% + 6px);right:0;width:300px;background:#fff;border:1px solid #E0E0E0;border-radius:12px;box-shadow:0 12px 34px rgba(13,27,42,.18);padding:6px;display:none}
.sf-menu.open{display:block}
.sf-mh{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#64748b;padding:8px 10px 6px}
.sf-rows{display:block}
.sf-row{display:flex;align-items:center;gap:6px;padding:8px 8px 8px 4px;border-radius:8px}
.sf-row:hover{background:#f1f5f9}
.sf-row.sf-active{background:#F0F6FF}
.sf-row.sf-ghost{opacity:.4}
.sf-row.sf-chosen{background:#eef4ff}
.sf-drag{cursor:grab;color:#cbd5e1;font-size:13px;line-height:1;flex:none;padding:0 1px;user-select:none;touch-action:none;letter-spacing:-2px}
.sf-drag:hover{color:#94a3b8}
.sf-tog{border:none;background:transparent;cursor:pointer;font-size:15px;padding:2px;color:#cbd5e1;line-height:1;width:22px;flex:none}
.sf-tog.on{color:#F59E0B}
.sf-nm{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#1A1A2E;cursor:pointer}
.sf-nm .sf-def{font-size:10px;color:#F59E0B;font-weight:700;margin-left:6px;letter-spacing:.03em}
.sf-del{border:none;background:transparent;cursor:pointer;color:#94a3b8;font-size:13px;padding:2px 5px;border-radius:6px;flex:none}
.sf-del:hover{background:#fee2e2;color:#dc2626}
.sf-confirm{display:flex;align-items:center;gap:7px;padding:8px;border-radius:8px;background:#fff5f5;border:1px solid #fecaca;margin:1px 0}
.sf-confirm .sf-cq{flex:1;min-width:0;color:#b91c1c;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-confirm .sf-yes{border:none;border-radius:7px;background:#dc2626;color:#fff;font-size:12px;font-weight:600;padding:5px 11px;cursor:pointer}
.sf-confirm .sf-no{border:1px solid #E0E0E0;border-radius:7px;background:#fff;color:#64748b;font-size:12px;padding:5px 10px;cursor:pointer}
.sf-sep{height:1px;background:#E0E0E0;margin:6px 4px}
.sf-foot{display:flex;align-items:center;gap:6px;padding:9px 10px;color:#1565C0;font-size:12.5px;cursor:pointer;border-radius:8px;font-weight:600}
.sf-foot:hover{background:#F0F6FF}
.sf-hint{font-size:11.5px;color:#64748b;padding:2px 10px 8px}
.sf-namerow{display:flex;align-items:center;gap:6px;padding:8px}
.sf-namerow input{flex:1;min-width:0;font-size:12.5px;padding:6px 9px;border:1px solid #E0E0E0;border-radius:8px;outline:none;font-family:inherit}
.sf-ok{border:none;border-radius:8px;background:#16a34a;color:#fff;font-size:12px;font-weight:600;padding:6px 10px;cursor:pointer}
.sf-cancel{border:1px solid #E0E0E0;border-radius:8px;background:transparent;color:#64748b;font-size:12px;padding:6px 8px;cursor:pointer}
.sf-empty{padding:12px 10px;color:#94a3b8;font-size:12px;text-align:center}
@media (max-width:640px){.sf-unit{flex:1 1 100%;max-width:none}.sf-menu{width:min(300px,86vw)}}
`;
  (document.head||document.documentElement).appendChild(st);
}

// ---- storage (read via effective prefs, write via personal) ----
function _favGetAll(listId){
  try { var s=(_effPrefs().searches)||{}; return Array.isArray(s[listId])?s[listId]:[]; }
  catch(e){ return []; }
}
function _favSetAll(listId, arr){
  _ensurePersonal();
  if (!_uiPrefs.searches || typeof _uiPrefs.searches!=='object') _uiPrefs.searches={};
  _uiPrefs.searches[listId]=arr;
  saveUiPrefs();
}
function _favDefault(listId){
  var a=_favGetAll(listId);
  for (var i=0;i<a.length;i++){ if (a[i] && a[i].def) return a[i]; }
  return null;
}

// ---- DOM view helpers ----
function _favReadView(cfg){
  var v={ q:'', filter:cfg.defFilter, sort:cfg.defSort };
  var qi=document.getElementById(cfg.input);  if (qi) v.q=(qi.value||'').trim();
  var fi=document.getElementById(cfg.filter); if (fi) v.filter=fi.value||'';
  var si=document.getElementById(cfg.sort);   if (si) v.sort=si.value||'';
  if (cfg.extras && cfg.extras.length){ v.extras={}; cfg.extras.forEach(function(id){ var e=document.getElementById(id); v.extras[id]=e?(e.value||''):''; }); }
  var _ls=cfg._id && _LS_SORT[cfg._id]; if (_ls && _ls.field) v.lsSort={field:_ls.field, asc:!!_ls.asc};
  return v;
}
function _favSetInputs(cfg, v){   // sets values only; caller triggers the render
  var qi=document.getElementById(cfg.input);  if (qi) qi.value=(v&&v.q)||'';
  var fi=document.getElementById(cfg.filter); if (fi) fi.value=(v&&v.filter!=null)?v.filter:cfg.defFilter;
  var si=document.getElementById(cfg.sort);   if (si) si.value=(v&&v.sort)?v.sort:cfg.defSort;
  if (cfg.extras && cfg.extras.length){ cfg.extras.forEach(function(id){ var e=document.getElementById(id); if (e) e.value=(v&&v.extras&&v.extras[id]!=null)?v.extras[id]:''; }); }
  if (cfg._id){ if (v && v.lsSort && v.lsSort.field) _LS_SORT[cfg._id]={field:v.lsSort.field, asc:!!v.lsSort.asc}; else delete _LS_SORT[cfg._id]; }
}
function _favRender(cfg){
  var qi=document.getElementById(cfg.input);
  if (qi){ try{ qi.dispatchEvent(new Event('input',{bubbles:true})); }catch(e){} }
  var fi=cfg.filter && document.getElementById(cfg.filter); if (fi){ try{ fi.dispatchEvent(new Event('change',{bubbles:true})); }catch(e){} }
  var si=cfg.sort && document.getElementById(cfg.sort);   if (si){ try{ si.dispatchEvent(new Event('change',{bubbles:true})); }catch(e){} }
  if (cfg.extras){ cfg.extras.forEach(function(id){ var e=document.getElementById(id); if (e){ try{ e.dispatchEvent(new Event('change',{bubbles:true})); }catch(_e){} } }); }
  if (cfg.render && typeof window[cfg.render]==='function'){ try{ window[cfg.render](); }catch(e){} }
}
function _favExtrasMatch(cfg, ae, ve){ if(!cfg.extras||!cfg.extras.length) return true; ae=ae||{}; ve=ve||{}; for(var i=0;i<cfg.extras.length;i++){ var id=cfg.extras[i]; if((ae[id]||'')!==(ve[id]||'')) return false; } return true; }
function _favOnReset(cfg){ if (cfg.onReset && typeof window[cfg.onReset]==='function'){ try{ window[cfg.onReset](); }catch(e){} } }
function _favIsBaseline(cfg){ var v=_favReadView(cfg); if (v.q || v.filter!==cfg.defFilter || v.sort!==cfg.defSort) return false; if (v.lsSort && v.lsSort.field) return false; if (cfg.extras){ for (var i=0;i<cfg.extras.length;i++){ var e=document.getElementById(cfg.extras[i]); if (e && (e.value||'')!=='') return false; } } if (cfg.isActive && typeof window[cfg.isActive]==='function'){ try{ if (window[cfg.isActive]()) return false; }catch(e){} } return true; }
function _favCurrentMatch(listId, cfg){
  var v=_favReadView(cfg), a=_favGetAll(listId);
  for (var i=0;i<a.length;i++){ if (a[i] && a[i].q===v.q && a[i].filter===v.filter && a[i].sort===v.sort && _favExtrasMatch(cfg, a[i].extras, v.extras) && _lsEq(a[i].lsSort, v.lsSort)) return i; }
  return -1;
}
function _favSuggestName(cfg, v){
  var name=v.q||'';
  if (!name){
    var fi=document.getElementById(cfg.filter);
    if (fi && v.filter && fi.selectedIndex>=0) name=fi.options[fi.selectedIndex].text;
    if (!name){ var si=document.getElementById(cfg.sort); if (si && si.selectedIndex>=0) name=si.options[si.selectedIndex].text; }
  }
  return (name||'Favorite').trim().slice(0,40);
}

// ---- build the integrated unit (once per list) ----
function _favEnsureUnit(listId){
  var cfg=LIST_SEARCH_CFG[listId]; if(!cfg) return null;
  _favInjectCss();
  var legacy=document.getElementById('favbar-'+listId); if (legacy && legacy.parentNode) legacy.parentNode.removeChild(legacy);
  var existing=document.getElementById('sf-unit-'+listId); if (existing) return existing;
  var input=document.getElementById(cfg.input); if(!input) return null;
  // Decide what to replace and where. Standard .filter-bar / .inv-filter-bar: replace the
  // input in place. Custom toolbars where the input lives in its own styled 'pill' wrapper
  // (not the element holding the selects): replace that wrapper so the unit lands beside the selects.
  var replaceEl=input, anchorParent=input.parentNode;
  var selEl=(cfg.filter&&document.getElementById(cfg.filter))||(cfg.sort&&document.getElementById(cfg.sort));
  if (selEl && !(input.closest && (input.closest('.filter-bar')||input.closest('.inv-filter-bar')))){
    var tb=selEl.parentNode;
    if (tb && tb!==input.parentNode && tb.contains(input)){
      var node=input;
      while (node.parentNode && node.parentNode!==tb) node=node.parentNode;
      if (node.parentNode===tb){ replaceEl=node; anchorParent=tb; }
    }
  }
  var unit=document.createElement('div'); unit.className='sf-unit'; unit.id='sf-unit-'+listId;
  try{ if(selEl){ unit.style.setProperty('--sf-bd', getComputedStyle(selEl).borderTopColor); } }catch(e){}
  var sfs=document.createElement('div'); sfs.className='sf-search';
  anchorParent.insertBefore(unit, replaceEl);   // drop the unit where the pill/input was
  sfs.appendChild(input);                         // move the input inside it
  if (replaceEl!==input && replaceEl.parentNode) replaceEl.parentNode.removeChild(replaceEl);
  var clr=document.createElement('button'); clr.type='button'; clr.className='sf-clr'; clr.title='Clear — show all'; clr.innerHTML='&#10005;';
  sfs.appendChild(clr);
  unit.appendChild(sfs);
  var dv=document.createElement('div'); dv.className='sf-div'; unit.appendChild(dv);
  var fav=document.createElement('button'); fav.type='button'; fav.className='sf-fav'; fav.id='sf-fav-'+listId;
  fav.innerHTML='<span class="sf-star">&#9733;</span><span class="sf-cap">Favorites</span><span class="sf-chg">Change</span><span class="sf-car">&#9662;</span>';
  unit.appendChild(fav);
  var menu=document.createElement('div'); menu.className='sf-menu'; menu.id='sf-menu-'+listId; unit.appendChild(menu);
  fav.addEventListener('click', function(e){ e.stopPropagation(); _favToggleMenu(listId); });
  clr.addEventListener('click', function(e){ e.stopPropagation(); _favClear(listId); });
  input.addEventListener('input', function(){ _favSyncTrigger(listId); });
  var fi=document.getElementById(cfg.filter); if (fi) fi.addEventListener('change', function(){ _favSyncTrigger(listId); });
  var si=document.getElementById(cfg.sort);   if (si) si.addEventListener('change', function(){ _favSyncTrigger(listId); });
  if (cfg.extras){ cfg.extras.forEach(function(xid){ var ex=document.getElementById(xid); if (ex) ex.addEventListener('change', function(){ _favSyncTrigger(listId); }); }); }
  if (!_favMenuDocHooked){
    _favMenuDocHooked=true;
    document.addEventListener('click', function(ev){
      var open=document.querySelectorAll('.sf-menu.open');
      [].forEach.call(open, function(m){ var u=m.parentNode; if (u && !u.contains(ev.target)) m.classList.remove('open'); });
    });
  }
  return unit;
}

function _favToggleMenu(listId){
  var m=document.getElementById('sf-menu-'+listId); if(!m) return;
  var isOpen=m.classList.contains('open');
  [].forEach.call(document.querySelectorAll('.sf-menu.open'), function(x){ x.classList.remove('open'); });
  _favEditing[listId]=null; _favConfirmDel[listId]=null;
  if (!isOpen){ _favRenderMenu(listId); m.classList.add('open'); }
}

function _favRenderMenu(listId){
  var m=document.getElementById('sf-menu-'+listId); if(!m) return;
  var favs=_favGetAll(listId);
  var cfg=LIST_SEARCH_CFG[listId];
  var activeIdx=cfg ? _favCurrentMatch(listId,cfg) : -1;
  var pendingDel=_favConfirmDel[listId];
  var h='<div class="sf-mh">Your favorites</div>';
  if (!favs.length){ h+='<div class="sf-empty">No favorites yet — search or filter, then save it below.</div>'; }
  h+='<div class="sf-rows" id="sf-rows-'+listId+'">';
  favs.forEach(function(f,i){
    if (pendingDel===i){
      h+='<div class="sf-confirm" data-i="'+i+'">'
        +  '<span class="sf-cq">Delete &ldquo;'+_favEsc(f.name||'Favorite')+'&rdquo;?</span>'
        +  '<button type="button" class="sf-yes" onclick="event.stopPropagation();_favDelete(\''+listId+'\','+i+')">Yes</button>'
        +  '<button type="button" class="sf-no" onclick="event.stopPropagation();_favCancelDelete(\''+listId+'\')">No</button>'
        +'</div>';
      return;
    }
    var isDef=!!(f&&f.def);
    h+='<div class="sf-row'+(i===activeIdx?' sf-active':'')+'" data-i="'+i+'">'
      +  '<span class="sf-drag" title="Drag to reorder">&#8942;&#8942;</span>'
      +  '<button type="button" class="sf-tog'+(isDef?' on':'')+'" title="Set as the default view" onclick="event.stopPropagation();_favSetDefault(\''+listId+'\','+i+')">&#9733;</button>'
      +  '<span class="sf-nm" onclick="_favApply(\''+listId+'\','+i+')">'+_favEsc(f.name||'Favorite')+(isDef?'<span class="sf-def">DEFAULT</span>':'')+'</span>'
      +  '<button type="button" class="sf-del" title="Remove" onclick="event.stopPropagation();_favAskDelete(\''+listId+'\','+i+')">&#10005;</button>'
      +'</div>';
  });
  h+='</div>';
  h+='<div class="sf-sep"></div>';
  if (_favEditing[listId]!=null){
    h+='<div class="sf-namerow">'
      +  '<input id="sf-name-'+listId+'" type="text" maxlength="40" value="'+_favEsc(_favEditing[listId])+'" placeholder="Name this favorite" '
      +     'onkeydown="if(event.key===\'Enter\'){event.preventDefault();_favConfirmSave(\''+listId+'\');}else if(event.key===\'Escape\'){event.preventDefault();_favCancelSave(\''+listId+'\');}">'
      +  '<button type="button" class="sf-ok" onclick="event.stopPropagation();_favConfirmSave(\''+listId+'\')">&#10003;</button>'
      +  '<button type="button" class="sf-cancel" onclick="event.stopPropagation();_favCancelSave(\''+listId+'\')">&#10005;</button>'
      +'</div>';
  } else {
    h+='<div class="sf-foot" onclick="event.stopPropagation();_favBeginSave(\''+listId+'\')">&#65291; Save current view as favorite&hellip;</div>'
      +'<div class="sf-hint">Tap &#9733; to set the default. Drag &#8942;&#8942; to reorder.</div>';
  }
  m.innerHTML=h;
  _favInitSort(listId);
  _favSyncTrigger(listId);
}

// Drag-to-reorder via SortableJS (already loaded app-wide; touch-friendly).
function _favInitSort(listId){
  if (typeof Sortable==='undefined') return;
  var cont=document.getElementById('sf-rows-'+listId); if(!cont) return;
  if (cont._sortable){ try{ cont._sortable.destroy(); }catch(e){} cont._sortable=null; }
  if (_favGetAll(listId).length<2) return;
  if (_favConfirmDel[listId]!=null) return;  // don't reorder mid-confirm
  try {
    cont._sortable=Sortable.create(cont, {
      handle:'.sf-drag', draggable:'.sf-row', animation:150,
      ghostClass:'sf-ghost', chosenClass:'sf-chosen',
      onEnd:function(){ _favReorder(listId); }
    });
  } catch(e){}
}
function _favReorder(listId){
  var cont=document.getElementById('sf-rows-'+listId); if(!cont) return;
  var order=[].map.call(cont.querySelectorAll('.sf-row'), function(r){ return +r.getAttribute('data-i'); });
  var cur=_favGetAll(listId);
  var next=order.map(function(idx){ return cur[idx]; }).filter(Boolean);
  if (next.length!==cur.length) { _favRenderMenu(listId); return; }  // safety: bail, re-sync
  _favSetAll(listId, next);
  _favRenderMenu(listId);
}

function _favSyncTrigger(listId){
  var cfg=LIST_SEARCH_CFG[listId]; if(!cfg) return;
  var unit=document.getElementById('sf-unit-'+listId); if(!unit) return;
  var fav=document.getElementById('sf-fav-'+listId); if(!fav) return;
  var favs=_favGetAll(listId);
  var chgEl=fav.querySelector('.sf-chg'); if (chgEl) chgEl.style.display=favs.length?'':'none';
  unit.classList.toggle('sf-dirty', !_favIsBaseline(cfg));
  var mi=_favCurrentMatch(listId,cfg);
  var capEl=fav.querySelector('.sf-cap');
  if (mi>=0){ fav.classList.add('sf-on'); if (capEl) capEl.textContent=(favs[mi].name||'Favorite'); }
  else { fav.classList.remove('sf-on'); if (capEl) capEl.textContent='Favorites'; }
}

function _favApply(listId, i){
  var cfg=LIST_SEARCH_CFG[listId]; if(!cfg) return;
  var f=_favGetAll(listId)[i]; if(!f) return;
  _favConfirmDel[listId]=null;
  _favSetInputs(cfg,f); _favOnReset(cfg); _favRender(cfg);
  var m=document.getElementById('sf-menu-'+listId); if(m) m.classList.remove('open');
  _favSyncTrigger(listId);
}
function _favClear(listId){
  var cfg=LIST_SEARCH_CFG[listId]; if(!cfg) return;
  _favSetInputs(cfg,{q:'',filter:cfg.defFilter,sort:cfg.defSort}); _favOnReset(cfg); _favRender(cfg);
  _favSyncTrigger(listId);
  var qi=document.getElementById(cfg.input); if(qi){ try{ qi.focus(); }catch(e){} }
}
function _favSetDefault(listId, i){
  _ensurePersonal();
  var arr=_favGetAll(listId).slice(); if (i<0||i>=arr.length) return;
  _favConfirmDel[listId]=null;
  var turnOn = !(arr[i] && arr[i].def);
  arr.forEach(function(f,idx){ if (f) f.def=(turnOn && idx===i); });
  _favSetAll(listId,arr);
  _favRenderMenu(listId);
}
function _favAskDelete(listId, i){ _favConfirmDel[listId]=i; _favRenderMenu(listId); }
function _favCancelDelete(listId){ _favConfirmDel[listId]=null; _favRenderMenu(listId); }
function _favDelete(listId, i){
  _ensurePersonal();
  var arr=_favGetAll(listId).slice(); if (i<0||i>=arr.length) { _favConfirmDel[listId]=null; return; }
  arr.splice(i,1);
  _favConfirmDel[listId]=null;
  _favSetAll(listId,arr);
  _favRenderMenu(listId);
}

// ---- save flow (inline name box inside the menu) ----
function _favBeginSave(listId){
  var cfg=LIST_SEARCH_CFG[listId]; if(!cfg) return;
  var v=_favReadView(cfg);
  if (_favIsBaseline(cfg)){ if (typeof showToast==='function') showToast('Search, filter or sort first, then save it as a favorite','info',2800); return; }
  _favConfirmDel[listId]=null;
  _favEditing[listId]=_favSuggestName(cfg,v);
  _favRenderMenu(listId);
  var inp=document.getElementById('sf-name-'+listId); if (inp){ try{ inp.focus(); inp.select(); }catch(e){} }
}
function _favConfirmSave(listId){
  var cfg=LIST_SEARCH_CFG[listId]; if(!cfg) return;
  var v=_favReadView(cfg);
  var inp=document.getElementById('sf-name-'+listId);
  var name=(inp&&inp.value?inp.value:'').trim().slice(0,40) || _favSuggestName(cfg,v);
  _ensurePersonal();
  var arr=_favGetAll(listId).slice();
  if (arr.some(function(f){ return f && f.q===v.q && f.filter===v.filter && f.sort===v.sort && _favExtrasMatch(cfg, f.extras, v.extras) && _lsEq(f.lsSort, v.lsSort); })){
    if (typeof showToast==='function') showToast('That exact view is already a favorite','info',2200);
    _favEditing[listId]=null; _favRenderMenu(listId); return;
  }
  var _nv={ name:name, q:v.q, filter:v.filter, sort:v.sort }; if (v.extras) _nv.extras=v.extras; if (v.lsSort) _nv.lsSort=v.lsSort; arr.push(_nv);
  if (arr.length>20) arr=arr.slice(arr.length-20);
  _favSetAll(listId,arr);
  _favEditing[listId]=null;
  _favRenderMenu(listId);
  if (typeof showToast==='function') showToast('Saved favorite: '+name,'success',2000);
}
function _favCancelSave(listId){ _favEditing[listId]=null; _favRenderMenu(listId); }

// ---- reset-on-return: apply the default favorite (if starred), else clear to all ----
// Called from goPage BEFORE the page's own render runs, so the render picks up the inputs.
function _listSearchReset(listId){
  var cfg=LIST_SEARCH_CFG[listId]; if(!cfg) return;
  _favEnsureUnit(listId);
  _favEditing[listId]=null; _favConfirmDel[listId]=null;
  var m=document.getElementById('sf-menu-'+listId); if(m) m.classList.remove('open');
  var def=_favDefault(listId);
  if (def) _favSetInputs(cfg, def);
  else     _favSetInputs(cfg, { q:'', filter:cfg.defFilter, sort:cfg.defSort });
  _favOnReset(cfg);
  _favRenderMenu(listId);
}


var QUICK_ADD = {
  quotes:         { fn: 'qqStartNewQuote',                        title: 'New quote',          perm: 'quote.create' },   // r718: was go:'qq' alone, which showed whatever quote was last in the editor
  workorders:     { go: 'workorders',     fn: 'openNewWorkOrder', title: 'New work order',     perm: 'wo.create' },
  customers:      { go: 'customers',      fn: 'newCustomer',      title: 'New customer',       perm: 'cust.edit' },
  vehicles:       { go: 'vehicles',       fn: 'openNewFleetWorkOrder', title: 'New work order for a vehicle', perm: 'wo.create' },
  contacts:       { go: 'contacts',       fn: 'newContact',       title: 'New contact',        perm: 'contact.edit' },
  vendors:        { go: 'vendors',        fn: 'openNewVendor',    title: 'New vendor',         perm: 'page.vendors' },
  purchaseorders: { go: 'purchaseorders', fn: 'openNewPO',        title: 'New purchase order', perm: 'page.purchaseorders' },
  contracts:      { go: 'contracts',      fn: 'openNewContract',  title: 'New contract',       perm: 'page.contracts' },
  recurring:      { go: 'recurring',      fn: 'openNewRC',        title: 'New managed service', perm: 'page.recurring' },
  catalog:        { go: 'catalog',        fn: 'newCatalogItem',   title: 'New catalog item',   perm: 'settings.catalog' },
  templates:      { go: 'templates',      fn: 'newTemplate',      title: 'New template',       perm: 'page.templates' },
  inventory:      { go: 'inventory',      fn: 'newInventoryItem', title: 'New inventory item', perm: 'page.inventory' },
  tools:          { go: 'tools',          fn: 'newToolItem',      title: 'New tool',           perm: 'tool.edit' },
  team:           { go: 'team',           fn: 'openTeamModal',    title: 'Add team member',    perm: 'settings.team' }
};

// Fired by a menu item's "+". Navigates to the entity's page, then opens its add form.
// r718 (Joe + Dawn 12/31): the sidebar "+" by Quotes and the top "+ New Quote" both start a BLANK quote. If the editor
// holds unsaved changes, ask first instead of throwing them away.
async function qqStartNewQuote(){
  if (typeof _qqDirty !== 'undefined' && _qqDirty) {
    var num = (document.getElementById('qq-num')||{}).value || 'this quote';
    var ok = (typeof showConfirm === 'function') ? await showConfirm('You have unsaved changes on ' + num + '. Start a new quote anyway? Those changes will be lost.', { title:'Start a new quote?', okLabel:'Start new quote' }) : true;
    if (!ok) { if (typeof goPage === 'function') goPage('qq'); return false; }
  }
  if (typeof clearQQ === 'function') await clearQQ(true);
  if (typeof goPage === 'function') goPage('qq');
  setTimeout(function(){
    var notesEl = document.getElementById('qq-notes');
    if (notesEl && notesEl.contentEditable === 'true') { notesEl.innerHTML = ''; if (typeof qqNotesUpdatePlaceholder === 'function') qqNotesUpdatePlaceholder(); }
    if (typeof showToast === 'function') showToast('✨ New Quote started — fill in customer and job name to auto-save', 'info', 4000);
  }, 100);
  return true;
}
window.qqStartNewQuote = qqStartNewQuote;
function quickAdd(page) {
  var m = QUICK_ADD[page]; if (!m) return;
  // Permission guard — don't let a "+" (or a stray call) create a record the role can't.
  if (m.perm && typeof hasPermission === 'function' && !hasPermission(m.perm)) {
    if (typeof showToast === 'function') showToast('You don’t have permission to add that', 'error', 3000);
    return;
  }
  try { if (typeof goPage === 'function' && m.go) goPage(m.go); } catch (e) {}
  if (m.fn) setTimeout(function () { try { if (typeof window[m.fn] === 'function') window[m.fn](); } catch (e) {} }, 200);
}

// One-time: give each group a stable key + collapse caret, each item a star and
// a clean data-label. Idempotent — safe to call on every enforceNavPermissions.
function initMenuChrome() {
  if (_menuChromeInit) return;
  var sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  _menuChromeInit = true;
  sidebar.querySelectorAll('.nav-group').forEach(function (g) {
    var title = g.querySelector('.nav-group-title');
    if (!title) return;
    var key = (title.getAttribute('data-group') || title.textContent || '').trim();
    title.setAttribute('data-group', key);
    g.setAttribute('data-group', key);
    if (!title.querySelector('.nav-caret')) {
      var car = document.createElement('span');
      car.className = 'nav-caret';
      car.textContent = '▾';
      title.appendChild(car);
    }
    // Wrap everything after the title in a body/inner pair so the section can
    // slide open/closed (grid-row 1fr↔0fr). The caret lives in the title, so it
    // stays put and rotates. Done once per group.
    if (!g._bodyWrapped) {
      g._bodyWrapped = true;
      var body = document.createElement('div'); body.className = 'nav-group-body';
      var inner = document.createElement('div'); inner.className = 'nav-group-inner';
      body.appendChild(inner);
      var node = title.nextSibling;
      while (node) { var next = node.nextSibling; inner.appendChild(node); node = next; }
      g.appendChild(body);
    }
  });
  sidebar.querySelectorAll('.nav-item[data-page]').forEach(function (el) {
    if (el.closest('#nav-fav-items')) return;
    if (!el.closest('.nav-group')) return; // standalone items (Dashboard) get no star/label chrome
    if (!el.hasAttribute('data-label')) {
      var t = el.lastChild;
      var label = (t && t.nodeType === 3 ? t.textContent : el.textContent) || el.getAttribute('data-page');
      el.setAttribute('data-label', String(label).trim());
    }
    if (!el.querySelector('.nav-star')) {
      var s = document.createElement('span');
      s.className = 'nav-star';
      s.setAttribute('title', 'Pin to Favorites');
      el.appendChild(s);
    }
    // Quick-add "+" for pages that can create a record. Inline onclick so it survives the
    // cloneNode used to build the Favorites group; stopPropagation keeps it from navigating.
    var qa = QUICK_ADD[el.getAttribute('data-page')];
    // Only show the "+" if the user actually has the create permission for it.
    if (qa && qa.perm && typeof hasPermission === 'function' && !hasPermission(qa.perm)) qa = null;
    if (qa && !el.querySelector('.nav-add')) {
      var a = document.createElement('span');
      a.className = 'nav-add';
      a.textContent = '+';
      a.setAttribute('title', qa.title || 'Add new');
      a.setAttribute('onclick', "event.stopPropagation();event.preventDefault();quickAdd('" + el.getAttribute('data-page') + "');return false;");
      el.appendChild(a);
      el.classList.add('has-add'); // reserve right padding so the absolutely-placed "+" aligns
    }
  });
}

// Overlay the user's favorites / hidden / collapsed on top of the role-based
// visibility that enforceNavPermissions() has just set.
// r388 (Dawn 2026-12-05): the phone's bottom bar = the person's FIRST 4 STARRED pages they may open, plus ☰ More for
// everyone. Same visibility rule as the Favorites menu group (a side-menu item hidden by role / module switch / the person
// is never surfaced) + the page-access check that blocks navigation. No usable favorites → the role's default bar.
var MOB_NAV_MAX = 4;
function _mobFavPages(max, skipPage){
  var eff = (typeof _effPrefs === 'function' && _uiPrefsLoaded) ? _effPrefs() : null;
  var fav = (eff && eff.favorites) || [], out = [];
  var sidebar = document.getElementById('sidebar');
  var lim = (typeof max === 'number') ? max : MOB_NAV_MAX;
  for (var i = 0; i < fav.length && out.length < lim; i++) {
    var page = fav[i];
    if (skipPage && page === skipPage) continue;   // r600: the pinned Clock isn't repeated
    var src = sidebar ? Array.prototype.find.call(sidebar.querySelectorAll('.nav-item[data-page="' + page + '"]'), function(el){ return !el.closest('#nav-fav-items'); }) : null;
    if (!src || src.style.display === 'none') continue;
    if (typeof _canAccessPage === 'function' && !_canAccessPage(page)) continue;
    var ic = src.querySelector('.nav-icon'), label = '';
    Array.prototype.forEach.call(src.childNodes, function(n){ if (n.nodeType === 3) label += n.textContent; });
    out.push({ page: page, icon: ic ? ic.textContent : '•', label: (label || page).trim() });
  }
  return out;
}
// r600: the Clock button for the bottom bar, or null when this person shouldn't get one pinned
function _mobClockPinned(){
  try {
    if (typeof _canAccessPage === 'function' && !_canAccessPage('field')) return null;
    var sidebar = document.getElementById('sidebar');
    var src = sidebar ? Array.prototype.find.call(sidebar.querySelectorAll('.nav-item[data-page="field"]'), function(el){ return !el.closest('#nav-fav-items'); }) : null;
    if (sidebar && (!src || src.style.display === 'none')) return null;
    var me = (typeof _currentUser !== 'undefined' && _currentUser && (_currentUser.full_name || _currentUser.name)) || '';
    var nc = ((typeof payrollCfg === 'function' && payrollCfg().noClock) || []).map(function(n){ return String(n).trim().toLowerCase(); });
    if (me && nc.indexOf(String(me).trim().toLowerCase()) >= 0) return null;
    return { page: 'field', icon: '⏱', label: 'Clock' };
  } catch(e){ return null; }
}
function renderMobileNav(){
  var nav = document.getElementById('mobile-nav'); if (!nav) return;
  Array.prototype.forEach.call(nav.querySelectorAll('.mob-fav'), function(el){ el.remove(); });
  // r600 (Joe 12/20): the Time Clock always has a button on the bottom bar for anyone who uses the clock — favorites
  // fill the other spots. Before, once someone picked favorites the bar showed only those, and the clock had to be
  // found in the side menu. Not pinned for people who can't open the Time Clock or are set to "Doesn't use the time clock".
  var clockPin = _mobClockPinned();
  var favs = clockPin ? _mobFavPages(MOB_NAV_MAX - 1, 'field') : _mobFavPages(), more = document.getElementById('mob-more');
  var isTech = (typeof _activeRole !== 'undefined' && _activeRole === 'helper_tech');   // role default only (pre-r388 behaviour)
  Array.prototype.forEach.call(nav.querySelectorAll('.mob-role-default'), function(el){ el.style.display = (!favs.length && !isTech) ? '' : 'none'; });
  Array.prototype.forEach.call(nav.querySelectorAll('.mob-role-tech'), function(el){ el.style.display = (!favs.length && isTech) ? '' : 'none'; });
  if (clockPin && favs.length) favs.unshift(clockPin);   // no favorites → the role default bar, which already has Clock
  favs.forEach(function(f){
    var d = document.createElement('div');
    d.className = 'mob-nav-item mob-fav'; d.id = 'mobf-' + f.page;
    d.setAttribute('onclick', "mobileNav('" + f.page.replace(/[^a-z0-9_-]/gi, '') + "')");
    d.innerHTML = '<span class="mob-icon"></span>';
    d.firstChild.textContent = f.icon;
    d.appendChild(document.createTextNode(f.label));   // full label (wraps) — cutting to the first word made "Work Orders" and "Work Tracking" both read "Work"
    nav.insertBefore(d, more || null);
  });
  if (more) more.style.display = '';   // ☰ More for everyone (helper techs had no way to the rest of the menu)
  try { var cur = (location.hash.match(/^#\/([^/?]+)/) || [])[1]; var a = cur && document.getElementById('mobf-' + cur); if (a) a.classList.add('active'); } catch(e){}
}
window.renderMobileNav = renderMobileNav;

function applyUserMenuPrefs() {
  if (!_uiPrefsLoaded) return;
  var sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  setTimeout(function(){ try { renderMobileNav(); } catch(e){} }, 0);   // r388: the bottom bar follows the favorites
  var eff = _effPrefs();
  var fav = eff.favorites || [], hidden = eff.hidden || [], collapsed = eff.collapsed || [];

  // Clear the favorites clones first so the queries below only see real items.
  var favContainer = document.getElementById('nav-fav-items');
  if (favContainer) favContainer.innerHTML = '';

  // Stars + user-hidden (only ever hides what the role already shows; never dash).
  sidebar.querySelectorAll('.nav-item[data-page]').forEach(function (el) {
    if (el.closest('#nav-fav-items')) return;
    var page = el.getAttribute('data-page');
    if (page !== 'dash' && hidden.indexOf(page) >= 0) {
      el.style.setProperty('display', 'none', 'important');
    }
    var star = el.querySelector('.nav-star');
    if (star) { var on = fav.indexOf(page) >= 0; star.textContent = on ? '★' : '☆'; star.classList.toggle('on', on); }
  });

  // Rebuild the Favorites group from favorites that are currently visible.
  var favGroup = document.getElementById('nav-fav-group');
  if (favContainer && favGroup) {
    var added = 0;
    fav.forEach(function (page) {
      var src = sidebar.querySelector('.nav-item[data-page="' + page + '"]');
      if (!src || src.style.display === 'none') return; // role-hidden or user-hidden → don't surface
      var clone = src.cloneNode(true);
      clone.removeAttribute('id');
      clone.style.removeProperty('display');
      var st = clone.querySelector('.nav-star'); if (st) { st.textContent = '★'; st.classList.add('on'); }
      _addFavGrip(clone);
      favContainer.appendChild(clone);
      added++;
    });
    favGroup.style.display = added > 0 ? '' : 'none';
    if (added > 1) _wireFavSortable(); // drag-to-reorder favorites live in the sidebar
  }

  // Reorder items within each section per saved order (unlisted items fall to the end).
  // IDEMPOTENT: only touch the DOM when the order actually differs — re-appending nodes
  // needlessly forces layout and (for sections) resets the collapse slide transition.
  var itemOrder = eff.itemOrder || {};
  sidebar.querySelectorAll('.nav-group[data-group]').forEach(function (g) {
    if (g.id === 'nav-fav-group') return;
    var ord = itemOrder[g.getAttribute('data-group')];
    if (!ord || !ord.length) return;
    var inner = g.querySelector('.nav-group-inner') || g;
    var items = Array.prototype.slice.call(inner.querySelectorAll('.nav-item[data-page]'));
    var sorted = items.slice().sort(function (a, b) {
      var ia = ord.indexOf(a.getAttribute('data-page')); if (ia < 0) ia = 999;
      var ib = ord.indexOf(b.getAttribute('data-page')); if (ib < 0) ib = 999;
      return ia - ib;
    });
    var cur = items.map(function (it) { return it.getAttribute('data-page'); }).join('|');
    var want = sorted.map(function (it) { return it.getAttribute('data-page'); }).join('|');
    if (cur !== want) sorted.forEach(function (it) { inner.appendChild(it); });
  });

  // Reorder the sections themselves per saved order (kept before the Customize button;
  // Favorites group + standalone Dashboard stay put at the top). IDEMPOTENT — only move
  // groups when the current order differs, so a mere collapse toggle doesn't re-insert the
  // groups (which would cancel the grid-template-rows slide and make them pop shut/open).
  var secOrder = eff.sectionOrder || [];
  if (secOrder.length) {
    var custBtn = document.getElementById('nav-customize-btn');
    var byKey = {};
    sidebar.querySelectorAll('.nav-group[data-group]').forEach(function (g) { if (g.id !== 'nav-fav-group') byKey[g.getAttribute('data-group')] = g; });
    var desired = secOrder.filter(function (k) { return byKey[k]; });
    Object.keys(byKey).forEach(function (k) { if (desired.indexOf(k) < 0) desired.push(k); });
    var currentSeq = Array.prototype.filter.call(sidebar.querySelectorAll('.nav-group[data-group]'), function (g) { return g.id !== 'nav-fav-group'; })
      .map(function (g) { return g.getAttribute('data-group'); }).join('|');
    if (desired.join('|') !== currentSeq && custBtn && custBtn.parentNode) {
      desired.forEach(function (key) { var g = byKey[key]; if (g) custBtn.parentNode.insertBefore(g, custBtn); });
    }
  }

  // Collapsed groups — toggle the class; CSS slides the body and rotates the caret.
  sidebar.querySelectorAll('.nav-group[data-group]').forEach(function (g) {
    var key = g.getAttribute('data-group');
    g.classList.toggle('collapsed', collapsed.indexOf(key) >= 0);
  });

  // Hide any real group left with no visible items (keep collapsed ones — their
  // items are hidden by the slide, not inline display, so they still count).
  sidebar.querySelectorAll('.nav-group').forEach(function (g) {
    if (g.id === 'nav-fav-group') return;
    var items = g.querySelectorAll('.nav-item[data-page]');
    var anyVis = false;
    items.forEach(function (it) { if (it.style.display !== 'none') anyVis = true; });
    g.style.display = anyVis ? '' : 'none';
  });

  // Master collapse-all / expand-all toggle: label + caret reflect current state,
  // counting only sections that are actually showing.
  var allBtn = document.getElementById('nav-collapse-all');
  if (allBtn) {
    var vis = Array.prototype.filter.call(sidebar.querySelectorAll('.nav-group[data-group]'), function (g) { return g.style.display !== 'none'; });
    var keys = vis.map(function (g) { return g.getAttribute('data-group'); });
    var colCount = keys.filter(function (k) { return collapsed.indexOf(k) >= 0; }).length;
    var allCol = keys.length > 0 && colCount >= keys.length;
    allBtn.classList.toggle('all-collapsed', allCol);
    var lbl = document.getElementById('nav-collapse-all-lbl');
    if (lbl) lbl.textContent = allCol ? 'Expand all' : 'Collapse all';
  }

  // Enable slide transitions only after the first paint, so sections that load
  // already-collapsed don't animate shut on every page load.
  if (!_menuAnimReady) { _menuAnimReady = true; setTimeout(function () { document.body.classList.add('menu-anim-ready'); }, 60); }
}

function toggleFavorite(page) {
  if (!page) return;
  _ensurePersonal();
  var i = _uiPrefs.favorites.indexOf(page);
  if (i >= 0) _uiPrefs.favorites.splice(i, 1); else _uiPrefs.favorites.push(page);
  saveUiPrefs();
  if (typeof enforceNavPermissions === 'function') enforceNavPermissions(); else applyUserMenuPrefs();
  _refreshCustomizeMenuIfOpen();
}

// ---- Favorites drag-to-reorder (live in the sidebar) ----------------------------------
// Each favorite row gets a small ⠿ grip; only the grip drags (a tap on the row still
// navigates). The new order is written back into prefs.favorites. Favorites that aren't
// currently visible (role-hidden) are preserved after the visible ones.
var _favSortable = null;

function _addFavGrip(row) {
  if (!row || row.querySelector('.nav-fav-grip')) return;
  var g = document.createElement('span');
  g.className = 'nav-fav-grip'; g.textContent = '⠿'; g.title = 'Drag to reorder';
  g.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); });
  // <a> links are natively draggable, which fights SortableJS's fallback drag — turn it off
  // so the grip actually reorders (stat tiles are <div>, so they never had this problem).
  row.setAttribute('draggable', 'false');
  row.insertBefore(g, row.firstChild); // leading handle → keeps the trailing "+" column aligned
}

function _wireFavSortable() {
  var c = document.getElementById('nav-fav-items'); if (!c) return;
  if (typeof Sortable === 'undefined') return;            // library absent → favorites still work, just no drag
  if (_favSortable && _favSortable.el === c) return;      // already wired (container persists across rebuilds)
  try {
    _favSortable = Sortable.create(c, {
      handle: '.nav-fav-grip', draggable: '.nav-item', animation: 150, forceFallback: true,
      onEnd: function () {
        var order = Array.prototype.map.call(c.querySelectorAll('.nav-item'), function (a) { return a.getAttribute('data-page'); })
          .filter(function (p) { return !!p; });
        _ensurePersonal();
        var rest = (_uiPrefs.favorites || []).filter(function (p) { return order.indexOf(p) < 0; }); // keep hidden favs
        _uiPrefs.favorites = order.concat(rest);
        saveUiPrefs();
        if (typeof enforceNavPermissions === 'function') enforceNavPermissions(); else applyUserMenuPrefs();
      }
    });
  } catch (e) { _favSortable = null; console.warn('[favSortable] init failed:', e && e.message); }
}

function toggleHidden(page) {
  if (!page || page === 'dash') return; // Dashboard is home — never hideable
  _ensurePersonal();
  var i = _uiPrefs.hidden.indexOf(page);
  if (i >= 0) _uiPrefs.hidden.splice(i, 1); else _uiPrefs.hidden.push(page);
  saveUiPrefs();
  if (typeof enforceNavPermissions === 'function') enforceNavPermissions(); else applyUserMenuPrefs();
  _refreshCustomizeMenuIfOpen();
}

// Master toggle: if every visible section is collapsed, expand them all;
// otherwise collapse them all.
function toggleCollapseAll() {
  var sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  _ensurePersonal();
  var vis = Array.prototype.filter.call(sidebar.querySelectorAll('.nav-group[data-group]'), function (g) { return g.style.display !== 'none'; });
  var keys = vis.map(function (g) { return g.getAttribute('data-group'); });
  var colCount = keys.filter(function (k) { return _uiPrefs.collapsed.indexOf(k) >= 0; }).length;
  if (keys.length > 0 && colCount >= keys.length) {
    // all collapsed → expand all (drop these keys from collapsed)
    _uiPrefs.collapsed = _uiPrefs.collapsed.filter(function (k) { return keys.indexOf(k) < 0; });
  } else {
    // collapse all visible sections (union with any already stored)
    keys.forEach(function (k) { if (_uiPrefs.collapsed.indexOf(k) < 0) _uiPrefs.collapsed.push(k); });
  }
  saveUiPrefs();
  applyUserMenuPrefs();
}

function toggleGroupCollapsed(titleEl) {
  var g = titleEl && titleEl.closest ? titleEl.closest('.nav-group') : null;
  if (!g) return;
  _ensurePersonal();
  var key = (g.getAttribute('data-group') || (titleEl.textContent || '')).trim();
  var i = _uiPrefs.collapsed.indexOf(key);
  if (i >= 0) _uiPrefs.collapsed.splice(i, 1); else _uiPrefs.collapsed.push(key);
  saveUiPrefs();
  applyUserMenuPrefs();
}

// r727 (Joe 12/31): a Customize button changes color when pressed, so you can see it was pushed and took.
// Turns green with a ✓ for ~2 seconds, then goes back. Safe to call with an id that isn't on the page.
function _cmBtnFlash(id, doneText) {
  var b = document.getElementById(id); if (!b) return;
  if (b._flashT) { clearTimeout(b._flashT); } else {
    // r728: lock the size first so the shorter "✓ …" text can't shrink or grow the button (Joe 12/31). The size comes
    // from the computed CSS width/height, not the on-screen box: with Text size above 100% the page is zoomed, and
    // copying the zoomed box back into CSS made the button bigger. The footer is a flex row, so flex and min/max are
    // pinned too.
    var st = b.style, cs = getComputedStyle(b), W = cs.width, H = cs.height;
    b._flashOrig = { t: b.textContent, bg: st.background, c: st.color, bc: st.borderColor, w: st.width, h: st.height, bs: st.boxSizing,
                     fx: st.flex, mnw: st.minWidth, mxw: st.maxWidth, mnh: st.minHeight, mxh: st.maxHeight };
    if (W && W !== 'auto' && parseFloat(W) > 0) {
      if (cs.boxSizing !== 'border-box') { W = b.offsetWidth + 'px'; H = b.offsetHeight + 'px'; }
      st.boxSizing = 'border-box'; st.flex = '0 0 ' + W; st.width = W; st.minWidth = W; st.maxWidth = W;
      st.height = H; st.minHeight = H; st.maxHeight = H;
    }
  }
  b.textContent = doneText; b.style.background = '#2e7d32'; b.style.color = '#fff'; b.style.borderColor = '#2e7d32';
  b.setAttribute('aria-live', 'polite');
  b._flashT = setTimeout(function () {
    var o = b._flashOrig || {}, st = b.style;
    b.textContent = o.t || b.textContent; st.background = o.bg || ''; st.color = o.c || ''; st.borderColor = o.bc || '';
    st.width = o.w || ''; st.height = o.h || ''; st.boxSizing = o.bs || ''; st.flex = o.fx || '';
    st.minWidth = o.mnw || ''; st.maxWidth = o.mxw || ''; st.minHeight = o.mnh || ''; st.maxHeight = o.mxh || '';
    b._flashT = null; b._flashOrig = null;
  }, 2000);
}

function resetMenuPrefs() {
  // Reset returns the menu to the company default (or the built-in default if the
  // owner hasn't set one). The user gets their own copy of it to tweak from.
  _uiPrefs = _normUiPrefs(_companyMenuDefault());
  _uiPrefsExists = true;
  saveUiPrefs();
  if (typeof enforceNavPermissions === 'function') enforceNavPermissions(); else applyUserMenuPrefs();
  _refreshCustomizeMenuIfOpen();
  if (typeof showToast === 'function') showToast(_companyDefaultIsSet() ? 'Menu reset to the company default.' : 'Menu reset to the default.', 'success', 3000);   // r726
  _cmBtnFlash('cm-reset-btn', '✓ Reset done');   // r727
}

// Owner-only: save the current menu (favorites / hidden / collapsed) as the company
// default that new users inherit and anyone can Reset to.
function saveAsCompanyDefault(from) {
  if (!(_currentUser && _currentUser.role === 'owner')) {
    if (typeof showToast === 'function') showToast('Only the owner can set the company default menu.', 'warning', 3000);
    return;
  }
  try {
    if (typeof DB !== 'undefined') { DB.settings = DB.settings || {}; DB.settings.menuDefault = _normUiPrefs(_effPrefs()); if (typeof _dashUsableLayout === 'function') DB.settings.menuDefault.dashLayout = _dashUsableLayout(DB.settings.menuDefault.dashLayout); }   // r725
    if (typeof saveDB === 'function') saveDB();
    // r726: say what was saved, from whichever Customize window the button is in
    if (typeof showToast === 'function') showToast(from === 'dash' ? 'Saved your dashboard (and menu) as the company default — a reset now gives this layout.' : 'Saved your menu (and dashboard) as the company default — a reset now gives this.', 'success', 4000);
  } catch (e) {
    if (typeof showToast === 'function') showToast('Could not save the company default.', 'error', 3000);
  }
  _refreshCustomizeMenuIfOpen();
  _cmBtnFlash(from === 'dash' ? 'cd-save-default' : 'cm-save-default', '✓ Saved as company default');   // r727
}

function _refreshCustomizeMenuIfOpen() {
  var m = document.getElementById('modal-customize-menu');
  if (m && getComputedStyle(m).display !== 'none') openCustomizeMenu();
}

// Build + open the Customize Menu panel from the pages this role can see. Rows and
// section blocks are drag-sortable (SortableJS, touch-capable) via their grip handles;
// dragging reorders the live sidebar and saves per-user.
function openCustomizeMenu() {
  if (typeof initMenuChrome === 'function') initMenuChrome();
  var modal = document.getElementById('modal-customize-menu');
  var body = document.getElementById('cm-body');
  var sidebar = document.getElementById('sidebar');
  if (!modal || !body || !sidebar) return;
  var eff = _effPrefs();
  var esc = (typeof escHtml === 'function') ? escHtml : function (x) { return x; };
  var html = '<div class="cm-hint">Drag the ⠿ handles to reorder pages within a section, or reorder the sections themselves.</div><div id="cm-sortwrap">';
  sidebar.querySelectorAll('.nav-group').forEach(function (g) {
    if (g.id === 'nav-fav-group') return;
    var titleEl = g.querySelector('.nav-group-title');
    var groupKey = titleEl ? (titleEl.getAttribute('data-group') || titleEl.textContent || '') : '';
    var rowsHtml = '';
    g.querySelectorAll('.nav-item[data-page]').forEach(function (it) {
      var page = it.getAttribute('data-page');
      var userHidden = (eff.hidden || []).indexOf(page) >= 0;
      var roleVisible = (it.style.display !== 'none') || userHidden; // include user-hidden, exclude role-hidden
      if (!roleVisible) return;
      var label = it.getAttribute('data-label') || page;
      var fav = (eff.favorites || []).indexOf(page) >= 0;
      var locked = (page === 'dash');
      rowsHtml += '<div class="cm-row" data-page="' + page + '">'
        + '<span class="cm-grip cm-row-grip" title="Drag to reorder">⠿</span>'
        + '<label class="cm-show"><input type="checkbox" ' + (userHidden ? '' : 'checked') + (locked ? ' disabled' : '')
        + ' onchange="toggleHidden(\'' + page + '\')"> Show</label>'
        + '<button class="cm-fav' + (fav ? ' on' : '') + '" title="Pin to Favorites" onclick="toggleFavorite(\'' + page + '\')">' + (fav ? '★' : '☆') + '</button>'
        + '<span class="cm-label">' + esc(label) + '</span>'
        + '</div>';
    });
    if (rowsHtml) {
      html += '<div class="cm-section" data-group="' + esc(groupKey) + '">'
        + '<div class="cm-group"><span class="cm-grip cm-sec-grip" title="Drag to reorder section">⠿</span>' + esc(groupKey) + '</div>'
        + '<div class="cm-rows" data-group="' + esc(groupKey) + '">' + rowsHtml + '</div>'
        + '</div>';
    }
  });
  html += '</div>';
  body.innerHTML = html;
  _wireMenuSortables();
  // Owner-only "Save as company default"; reset label reflects whether one is set.
  var saveDefBtn = document.getElementById('cm-save-default');
  if (saveDefBtn) saveDefBtn.style.display = (_currentUser && _currentUser.role === 'owner') ? '' : 'none';
  var resetBtn = document.getElementById('cm-reset-btn');
  if (resetBtn) resetBtn.textContent = _companyDefaultIsSet() ? '↺ Reset to company default' : '↺ Reset to default';
  modal.style.display = 'flex';
}

// Wire SortableJS on the panel: sections reorder via their grip, items reorder within
// their section via row grips. On drop we persist and re-apply to the live sidebar.
function _wireMenuSortables() {
  if (typeof Sortable === 'undefined') return; // library not loaded → panel still works, just no drag
  var wrap = document.getElementById('cm-sortwrap');
  if (!wrap) return;
  Sortable.create(wrap, {
    handle: '.cm-sec-grip', draggable: '.cm-section', animation: 150,
    ghostClass: 'cm-ghost', chosenClass: 'cm-chosen',
    onEnd: function () {
      _ensurePersonal();
      _uiPrefs.sectionOrder = Array.prototype.map.call(wrap.querySelectorAll('.cm-section'), function (s) { return s.getAttribute('data-group'); });
      saveUiPrefs();
      if (typeof enforceNavPermissions === 'function') enforceNavPermissions(); else applyUserMenuPrefs();
    }
  });
  wrap.querySelectorAll('.cm-rows').forEach(function (rows) {
    Sortable.create(rows, {
      handle: '.cm-row-grip', draggable: '.cm-row', animation: 150,
      ghostClass: 'cm-ghost', chosenClass: 'cm-chosen',
      onEnd: function () {
        var key = rows.getAttribute('data-group');
        _ensurePersonal();
        _uiPrefs.itemOrder = _uiPrefs.itemOrder || {};
        _uiPrefs.itemOrder[key] = Array.prototype.map.call(rows.querySelectorAll('.cm-row'), function (r) { return r.getAttribute('data-page'); });
        saveUiPrefs();
        if (typeof enforceNavPermissions === 'function') enforceNavPermissions(); else applyUserMenuPrefs();
      }
    });
  });
}

function closeCustomizeMenu() {
  var modal = document.getElementById('modal-customize-menu');
  if (modal) modal.style.display = 'none';
}

// ============================================================
// DASHBOARD PERSONALIZATION  (per-user show/hide of stat tiles + cards)
// Reuses the same user_ui_prefs row (prefs.dashHidden) and the same company
// default. Tiles/cards are tagged at runtime with data-dash / data-dash-label.
// ============================================================
var _dashChromeInit = false;

function initDashChrome() {
  if (_dashChromeInit) return;
  var page = document.getElementById('page-dash');
  if (!page) return;
  _dashChromeInit = true;
  // Stat tiles — keyed by position (order is fixed), labelled from their own text.
  var strip = document.getElementById('dash-stat-strip');
  if (strip) Array.prototype.forEach.call(strip.querySelectorAll('.dash-stat-tile'), function (t, i) {
    if (t.getAttribute('data-dash')) return;
    t.setAttribute('data-dash', 'stat-' + i);
    var lbl = t.querySelector('.dash-stat-lbl');
    t.setAttribute('data-dash-label', ((lbl ? lbl.textContent : 'Stat ' + (i + 1)) || '').trim());
  });
  // Main panels — keyed by a slug of their title. Skip the conditional alert cards
  // (Out Today / Follow-Ups Due) which show themselves only when there's something.
  var skip = { 'dash-absence-card': 1, 'dash-followup-card': 1 };
  Array.prototype.forEach.call(page.querySelectorAll('.dash-main-grid .dash-card'), function (c) {
    if ((c.id && skip[c.id]) || c.getAttribute('data-dash')) return;
    var t = c.querySelector('.dash-card-title');
    var label = ((t ? t.textContent : 'Card') || '').trim();
    var slug = 'card-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    c.setAttribute('data-dash', slug);
    c.setAttribute('data-dash-label', label);
  });
}

// r701: the ONE answer to "may this person see this dashboard tile / card?" (data-needs-perm). renderDash hid the ones a
// person can't use, then applyDashPrefs cleared every tile's display and brought them all back (Eric saw Tools Out).
function _dashMayShow(el) {
  var key = el && el.getAttribute && el.getAttribute('data-needs-perm');
  return !key || (typeof hasPermission !== 'function') || hasPermission(key);
}

// Apply the user's (or company-default) hidden tiles/cards, and build the drag/resize
// grid when the engine is available. Stat tiles are always show/hide by display; the
// panels are owned by the grid when it's active, else fall back to display show/hide.
function applyDashPrefs() {
  if (!_uiPrefsLoaded) return;
  initDashChrome();
  var page = document.getElementById('page-dash');
  if (!page) return;
  var hidden = _effPrefs().dashHidden || [];
  if (typeof GridStack !== 'undefined') {
    try {
      initDashGrid();
      // A build was requested while the page was hidden; now that we're on the visible
      // dash page, build it cleanly at full width.
      if (_dashGridPending && _dashHostVisible()) buildDashGrid();
    } catch (e) {}
  }
  var strip = document.getElementById('dash-stat-strip');
  if (strip) strip.querySelectorAll('[data-dash]').forEach(function (el) {
    if (!_dashMayShow(el) || hidden.indexOf(el.getAttribute('data-dash')) >= 0) el.style.setProperty('display', 'none', 'important');
    else el.style.removeProperty('display');
  });
  // Stat strip drag-to-reorder: apply saved order + (re)attach grips & the Sortable.
  // Done here (runs after every renderDash) so the OPEN-WOs tile, whose innerHTML renderDash
  // rewrites, gets its grip back each visit.
  _applyStatOrder();
  _wireStatSortable();
  if (!_dashGrid) { // no grid engine → fallback: show/hide the panels by display
    page.querySelectorAll('.dash-main-grid [data-dash]').forEach(function (el) {
      if (!_dashMayShow(el) || hidden.indexOf(el.getAttribute('data-dash')) >= 0) el.style.setProperty('display', 'none', 'important');
      else el.style.removeProperty('display');
    });
  }
}

function toggleDashHidden(id) {
  if (!id) return;
  _ensurePersonal();
  _uiPrefs.dashHidden = _uiPrefs.dashHidden || [];
  var i = _uiPrefs.dashHidden.indexOf(id);
  if (i >= 0) _uiPrefs.dashHidden.splice(i, 1); else _uiPrefs.dashHidden.push(id);
  saveUiPrefs();
  if (_dashGrid && String(id).indexOf('card-') === 0) { try { buildDashGrid(); } catch (e) {} } // panel add/remove → rebuild grid
  applyDashPrefs();
  _refreshCustomizeDashIfOpen();
}

function resetDashPrefs() {
  _ensurePersonal();
  var cd = _companyMenuDefault();
  _uiPrefs.dashHidden = (cd.dashHidden || []).slice(); // company default (or empty)
  _uiPrefs.dashLayout = _dashUsableLayout(cd.dashLayout).slice();   // r725: a phone snapshot resets to the two-column default
  _uiPrefs.statOrder  = (cd.statOrder  || []).slice();
  saveUiPrefs();
  if (_dashGrid) { try { buildDashGrid(); } catch (e) {} }
  applyDashPrefs();
  _refreshCustomizeDashIfOpen();
  if (typeof showToast === 'function') showToast(_companyDefaultIsSet() ? 'Dashboard reset to the company default.' : 'Dashboard reset to the default.', 'success', 3000);   // r726
  _cmBtnFlash('cd-reset-btn', '✓ Reset done');   // r727
}

function _refreshCustomizeDashIfOpen() {
  var m = document.getElementById('modal-customize-dash');
  if (m && getComputedStyle(m).display !== 'none') openCustomizeDash();
}

function _cmDashRow(id, label, hidden) {
  return '<div class="cm-row">'
    + '<label class="cm-show"><input type="checkbox" ' + (hidden ? '' : 'checked')
    + ' onchange="toggleDashHidden(\'' + id + '\')"> Show</label>'
    + '<span class="cm-label">' + (typeof escHtml === 'function' ? escHtml(label) : label) + '</span>'
    + '</div>';
}

function openCustomizeDash() {
  initDashChrome();
  var modal = document.getElementById('modal-customize-dash');
  var body = document.getElementById('cd-body');
  var page = document.getElementById('page-dash');
  if (!modal || !body || !page) return;
  var hidden = _effPrefs().dashHidden || [];
  body.innerHTML = '';
  var strip = document.getElementById('dash-stat-strip');
  var statsHtml = '';
  if (strip) strip.querySelectorAll('[data-dash]').forEach(function (el) {
    if (!_dashMayShow(el)) return;   // r701
    var id = el.getAttribute('data-dash');
    statsHtml += _cmDashRow(id, el.getAttribute('data-dash-label') || id, hidden.indexOf(id) >= 0);
  });
  if (statsHtml) body.innerHTML += '<div class="cm-group">Stat tiles</div>' + statsHtml;
  var panelsHtml = '';
  page.querySelectorAll('.dash-main-grid [data-dash]').forEach(function (el) {
    if (!_dashMayShow(el)) return;   // r701
    var id = el.getAttribute('data-dash');
    panelsHtml += _cmDashRow(id, el.getAttribute('data-dash-label') || id, hidden.indexOf(id) >= 0);
  });
  if (panelsHtml) body.innerHTML += '<div class="cm-group">Cards</div>' + panelsHtml;
  var sd = document.getElementById('cd-save-default');
  if (sd) sd.style.display = (_currentUser && _currentUser.role === 'owner') ? '' : 'none';
  var rb = document.getElementById('cd-reset-btn');
  if (rb) rb.textContent = _companyDefaultIsSet() ? '↺ Reset to company default' : '↺ Reset to default';
  modal.style.display = 'flex';
}

function closeCustomizeDash() {
  var modal = document.getElementById('modal-customize-dash');
  if (modal) modal.style.display = 'none';
}

// ============================================================
// DASHBOARD DRAG + SNAP-RESIZE GRID  (Gridstack, progressive enhancement)
// The 6 always-on panels become a draggable/resizable grid: drag a card's ⠿ handle
// to move it, drag its left/right edge to widen and its bottom edge/corners to stretch
// it taller (snaps to the grid). Untouched cards snug to their content; a card you resize
// keeps that size (shrink past the content and it scrolls inside). Reset restores snug.
// Layout persists per-user (prefs.dashLayout) + company default. If the grid
// engine isn't available the dashboard falls back to its normal stacked layout and the
// show/hide still works — so it can never break.
// ============================================================
var _dashGrid = null;
var _dashGridInit = false;
var _dashGridPending = false; // set when a build was requested while the page was hidden (0 width)
var _dashApplyingLayout = false; // true during a programmatic (build/snug) pass so it isn't persisted
var _dashPanelEls = null;

// GridStack must never init/rebuild while its container has no width (dash page hidden).
// At 0 width its responsive-column engine caches a broken 1-column layout that then
// renders right-shifted when the page becomes visible. Returns true only if buildable now.
function _dashHostVisible() {
  var page = document.getElementById('page-dash'); if (!page) return false;
  var host = page.querySelector('.dash-main-grid'); if (!host) return false;
  if (host.offsetParent === null) return false;            // self/ancestor display:none
  var w = host.getBoundingClientRect().width;
  return w >= 50;                                          // real, laid-out width
}

function _captureDashPanels() {
  if (_dashPanelEls) return _dashPanelEls;
  var page = document.getElementById('page-dash'); if (!page) return null;
  initDashChrome();
  _dashPanelEls = {};
  page.querySelectorAll('.dash-main-grid .dash-card[data-dash]').forEach(function (c) { _dashPanelEls[c.getAttribute('data-dash')] = c; });
  return _dashPanelEls;
}

// Two-column default (12-col grid). y seeds order; float:false compacts upward.
function _dashDefaultLayout() {
  return {
    'card-field-activity':   { x: 0, y: 0, w: 6 },
    'card-quote-pipeline':   { x: 6, y: 0, w: 6 },
    'card-active-jobs':      { x: 0, y: 2, w: 6 },
    'card-project-progress': { x: 6, y: 2, w: 6 },
    'card-tools':            { x: 0, y: 4, w: 6 },
    'card-team-journal':     { x: 6, y: 4, w: 6 }
  };
}

function _addDashDragHandle(card) {
  if (!card) return;
  var head = card.querySelector('.dash-card-head');
  if (head && !head.querySelector('.dash-drag-handle')) {
    var g = document.createElement('span');
    g.className = 'dash-drag-handle'; g.title = 'Drag to move'; g.textContent = '⠿';
    head.insertBefore(g, head.firstChild);
  }
}

// r701: when the cards a person may not see all sat on the left, what is left hugged the right edge beside an empty half.
// Then lay the remaining cards out two per row from the left. Any layout that already uses the left side is untouched.
function _dashFillLeft(positions) {
  if (!positions.length || positions.some(function (p) { return (p.x || 0) < 6; })) return positions;
  return positions.map(function (p, i) { return Object.assign({}, p, { x: (i % 2) * 6, y: Math.floor(i / 2), w: Math.min(p.w || 6, 6) }); });
}

// r725 (Joe 12/31: "Reset to company default no longer works"): the saved company default — and so every reset — held
// a layout captured while the dashboard was in its narrow, one-column view (phone width, under 720px): every card at
// x 0 with a width of 1–3 of 12. On a desktop that squeezed all the cards into a thin strip down the left side.
// A layout like that is a phone snapshot, not a desktop layout: ignore it and use the two-column default.
function _dashLayoutIsNarrowSnapshot(lay) {
  var cards = (lay || []).filter(function (l) { return l && l.id; });
  if (cards.length < 2) return false;
  return cards.every(function (l) { return (l.x || 0) === 0; }) && cards.every(function (l) { return (l.w || 0) <= 3; });
}
function _dashUsableLayout(lay) { return _dashLayoutIsNarrowSnapshot(lay) ? [] : (lay || []); }

// (Re)build the dashboard grid from the current hidden set + saved layout.
function buildDashGrid() {
  if (typeof GridStack === 'undefined') return false;
  var page = document.getElementById('page-dash'); if (!page) return false;
  var host = page.querySelector('.dash-main-grid'); if (!host) return false;
  // Defer building until the page is actually visible with a real width — building at
  // 0 width poisons GridStack's column layout (the right-shift bug). Leave any existing
  // good grid untouched; applyDashPrefs rebuilds when we next land on the dash page.
  if (!_dashHostVisible()) { _dashGridPending = true; return false; }
  var panels = _captureDashPanels(); if (!panels) return false;

  if (_dashGrid) { try { _dashGrid.off('change'); _dashGrid.destroy(false); } catch (e) {} _dashGrid = null; }

  var eff = _effPrefs();
  var hidden = eff.dashHidden || [];
  var layById = {}; _dashUsableLayout(eff.dashLayout).forEach(function (l) { if (l && l.id) layById[l.id] = l; });   // r725
  var defaults = _dashDefaultLayout();

  var alerts = document.createElement('div'); alerts.id = 'dash-alerts';
  ['dash-absence-card', 'dash-followup-card'].forEach(function (cid) { var c = document.getElementById(cid); if (c) alerts.appendChild(c); });
  var grid = document.createElement('div'); grid.className = 'grid-stack'; grid.id = 'dash-grid';
  var parked = document.createElement('div'); parked.id = 'dash-parked'; parked.style.display = 'none';

  // Place panels in saved/default order so packing is deterministic.
  var ids = Object.keys(panels).sort(function (a, b) {
    var la = layById[a] || defaults[a] || { x: 0, y: 999 }, lb = layById[b] || defaults[b] || { x: 0, y: 999 };
    return ((la.y || 0) * 100 + (la.x || 0)) - ((lb.y || 0) * 100 + (lb.x || 0));
  });
  var _shown = ids.filter(function (id) { return hidden.indexOf(id) < 0 && _dashMayShow(panels[id]); }), _posOf = {};
  var _noAccess = ids.some(function (id) { return !_dashMayShow(panels[id]); });
  var _ps = _shown.map(function (id) { return layById[id] || defaults[id] || { x: 0, w: 6 }; });
  (_noAccess ? _dashFillLeft(_ps) : _ps).forEach(function (p, i) { _posOf[_shown[i]] = p; });
  ids.forEach(function (id) {
    var card = panels[id];
    if (hidden.indexOf(id) >= 0 || !_dashMayShow(card)) { parked.appendChild(card); return; }   // r701: no empty box for a card they can't see
    var pos = _posOf[id];
    var item = document.createElement('div'); item.className = 'grid-stack-item'; item.setAttribute('gs-id', id);
    if (pos.x != null) item.setAttribute('gs-x', pos.x);
    if (pos.y != null) item.setAttribute('gs-y', pos.y);
    item.setAttribute('gs-w', pos.w || 6);
    if (pos.h) item.setAttribute('gs-h', pos.h);
    var content = document.createElement('div'); content.className = 'grid-stack-item-content';
    _addDashDragHandle(card);
    content.appendChild(card);
    item.appendChild(content);
    grid.appendChild(item);
  });

  host.innerHTML = '';
  host.classList.add('dash-gridded'); // neutralize the old 2-col grid so #dash-grid spans full width
  host.appendChild(alerts);
  host.appendChild(grid);
  host.appendChild(parked);

  try {
    // No global sizeToContent: that mode auto-forces height and snaps back any manual
    // vertical resize. Instead we snug each card to its content ONCE below, which leaves
    // the user free to drag a card's bottom edge (s / se / sw handles) to stretch it.
    _dashGrid = GridStack.init({
      column: 12, margin: 10, cellHeight: 8, float: false, animate: true,
      handle: '.dash-drag-handle', resizable: { handles: 'e, w, s, se, sw' },
      columnOpts: { breakpoints: [{ w: 720, c: 1 }] }
    }, grid);
    // Snug default heights: a card the user hasn't manually sized fits its content on each
    // build (so it adapts to data); a card with a saved height keeps it. Guarded so this
    // programmatic pass is NOT persisted as a custom layout — only the user's own drags save.
    _dashApplyingLayout = true;
    try {
      if (_dashGrid.batchUpdate) _dashGrid.batchUpdate();
      if (typeof _dashGrid.resizeToContent === 'function') {
        Array.prototype.forEach.call(grid.querySelectorAll('.grid-stack-item'), function (itemEl) {
          var gid = itemEl.getAttribute('gs-id');
          var saved = layById[gid];
          if (saved && saved.h) return;              // user-set height → respect it
          try { _dashGrid.resizeToContent(itemEl); } catch (e) {}
        });
      }
      // Re-assert the column count against the settled full width (belt-and-suspenders vs
      // the right-shift bug, in case init measured a transient width during a rebuild).
      if (typeof _dashGrid.checkDynamicColumn === 'function') _dashGrid.checkDynamicColumn();
      if (_dashGrid.commit) _dashGrid.commit();
    } catch (e) {}
    // Now that heights are measured, switch cards to fill their slots so a stretched panel
    // grows its content (more employees in Field Activity, etc.) instead of blank space.
    // (Applied AFTER the snug measure — the fill flexbox would otherwise break the measure.)
    grid.classList.add('dash-fill');
    _dashApplyingLayout = false;
    _dashGrid.on('change', _saveDashLayout);
  } catch (e) { _dashGrid = null; console.warn('[dashGrid] init failed:', e && e.message); return false; }
  _dashGridPending = false;
  return true;
}

function initDashGrid() {
  if (_dashGridInit) return;
  if (typeof GridStack === 'undefined') return;
  var page = document.getElementById('page-dash'); if (!page) return;
  if (!page.querySelector('.dash-main-grid')) return;
  // Only mark initialized once a real build succeeds; a deferred (hidden-page) build
  // leaves _dashGridInit false so the next visit retries cleanly.
  if (buildDashGrid()) _dashGridInit = true;
}

function _saveDashLayout() {
  if (!_dashGrid) return;
  if (_dashApplyingLayout) return; // programmatic build/snug pass — not a user change
  // r725: the narrow one-column view (phone) must never overwrite the desktop layout
  try { if (typeof _dashGrid.getColumn === 'function' && _dashGrid.getColumn() !== 12) return; } catch (_c) {}
  try {
    var nodes = (_dashGrid.engine && _dashGrid.engine.nodes) || [];
    var lay = nodes.map(function (n) {
      var id = (n.el && n.el.getAttribute) ? n.el.getAttribute('gs-id') : n.id;
      return { id: id, x: n.x, y: n.y, w: n.w, h: n.h };
    }).filter(function (l) { return l.id; });
    _ensurePersonal();
    _uiPrefs.dashLayout = lay;
    saveUiPrefs();
  } catch (e) { console.warn('[dashLayout] save failed:', e && e.message); }
}

// ============================================================
// DASHBOARD STAT-STRIP DRAG-TO-REORDER  (SortableJS, progressive enhancement)
// The 9 KPI tiles are uniform and click-to-navigate, so each gets a small ⠿ grip and
// only the grip drags (the tile body still navigates on tap). Order persists per-user
// (prefs.statOrder) + company default. If SortableJS is absent the tiles are simply
// fixed — nothing breaks.
// ============================================================
var _statSortable = null;

// Add the drag grip to a stat tile (idempotent). Clicking the grip must not navigate.
function _addTileGrip(tile) {
  if (!tile || tile.querySelector('.dash-tile-grip')) return;
  var g = document.createElement('span');
  g.className = 'dash-tile-grip'; g.title = 'Drag to reorder'; g.textContent = '⠿';
  g.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); });
  tile.insertBefore(g, tile.firstChild);
}

// Reorder the stat tiles in the DOM to match saved statOrder. With no saved order
// (e.g. after Reset) restore the built-in order — the tiles were tagged stat-0..stat-N
// by their original position, so ascending numeric IS the default layout.
function _applyStatOrder() {
  var strip = document.getElementById('dash-stat-strip'); if (!strip) return;
  var tiles = [].slice.call(strip.querySelectorAll('.dash-stat-tile[data-dash]'));
  if (!tiles.length) return;
  var order = (_effPrefs().statOrder) || [];
  if (!order.length) {
    // default: sort by the numeric suffix of the data-dash id (stat-0, stat-1, ...)
    tiles.sort(function (a, b) {
      var na = parseInt((a.getAttribute('data-dash') || '').replace(/\D+/g, ''), 10) || 0;
      var nb = parseInt((b.getAttribute('data-dash') || '').replace(/\D+/g, ''), 10) || 0;
      return na - nb;
    });
    tiles.forEach(function (t) { strip.appendChild(t); });
    return;
  }
  var byId = {};
  tiles.forEach(function (t) { byId[t.getAttribute('data-dash')] = t; });
  order.forEach(function (id) { var t = byId[id]; if (t) strip.appendChild(t); }); // saved order first
  // any tile not in the saved order (new tile) stays after, in its current position
}

// Persist the current DOM order of the stat tiles.
function _saveStatOrder() {
  var strip = document.getElementById('dash-stat-strip'); if (!strip) return;
  try {
    var order = [].map.call(strip.querySelectorAll('.dash-stat-tile[data-dash]'),
      function (t) { return t.getAttribute('data-dash'); });
    _ensurePersonal();
    _uiPrefs.statOrder = order;
    saveUiPrefs();
  } catch (e) { console.warn('[statOrder] save failed:', e && e.message); }
}

// Attach grips + the Sortable to the stat strip (idempotent — safe to call every visit).
function _wireStatSortable() {
  var strip = document.getElementById('dash-stat-strip'); if (!strip) return;
  strip.querySelectorAll('.dash-stat-tile[data-dash]').forEach(_addTileGrip);
  if (typeof Sortable === 'undefined') return;      // progressive enhancement
  if (_statSortable && _statSortable.el === strip) return; // already wired
  try {
    _statSortable = Sortable.create(strip, {
      handle: '.dash-tile-grip', draggable: '.dash-stat-tile', animation: 150,
      forceFallback: true, onEnd: _saveStatOrder
    });
  } catch (e) { _statSortable = null; console.warn('[statSortable] init failed:', e && e.message); }
}

// ---- LINE ITEMS ----
let lineItems = [];
// r227 — Deal-registration discount per vendor for THIS quote, e.g. {Verkada:0.40, Rhombus:0.35}.
// Applies to MSRP-priced lines (priceMode==='msrp'): line cost = msrp × (1 − discount). Persists via
// quote_extras.vendorDiscounts; the per-line vendor/msrp/priceMode ride quote_extras.lineMsrp.
let quoteVendorDiscounts = {};
let liSeq = Date.now(); // Start from timestamp so IDs are always unique across sessions

function nextLiId() {
  return ++liSeq; // Still sequential but starting from a large unique base
}

// ---- V6: PER DIEM / TRAVEL STATE ----
let perDiemData = { men:0, days:0, rate:75, rooms:0, nights:0, lodgingRate:120, trips:0, travelRate:0, travelDesc:'' };

// =============================================
// V6: SECTION TOGGLE FUNCTIONS
// =============================================
function toggleEquipment() {
  const cb    = document.getElementById('equipment-enabled');
  const body  = document.getElementById('equipment-body');
  const label = document.getElementById('equipment-toggle-label');
  if (!cb || !body) return;
  const on = cb.checked;
  body.classList.toggle('expanded', on);
  if (label) { label.textContent = on ? 'YES' : 'NO'; label.className = 'toggle-value-label' + (on ? ' on' : ''); }
  // If turning off, clear equipment rows (and the delivery/pickup charge) and recalc
  if (!on) {
    equipmentRows = [];
    var _ed = document.getElementById('eq-delivery'); if (_ed) _ed.value = 0;   // r108
    renderEquipRows();
    calcTotals();
  }
}

function togglePerDiem() {
  const cb    = document.getElementById('perdiem-enabled');
  const body  = document.getElementById('perdiem-body');
  const label = document.getElementById('perdiem-toggle-label');
  if (!cb || !body) return;
  const on = cb.checked;
  body.classList.toggle('expanded', on);
  if (label) { label.textContent = on ? 'YES' : 'NO'; label.className = 'toggle-value-label' + (on ? ' on' : ''); }
  if (!on) { clearPerDiem(false); }
}

// ---- PROPOSAL SECTION TOGGLES ----
var PROP_SECTIONS = ['exec-summary','assumptions','exclusions','terms'];

function toggleProposalSection(section) {
  var idMap = {
    'exec-summary': 'prop-show-exec',
    'assumptions':  'prop-show-assumptions',
    'exclusions':   'prop-show-exclusions',
    'terms':        'prop-show-terms'
  };
  var cbId = idMap[section];
  var cb   = document.getElementById(cbId);
  var lbl  = document.getElementById(cbId + '-label');
  if (!cb) return;
  var on = cb.checked;
  if (lbl) { lbl.textContent = on ? 'YES' : 'NO'; lbl.className = 'toggle-value-label' + (on ? ' on' : ''); }
}

function getProposalSections() {
  return {
    showExecSummary:  (document.getElementById('prop-show-exec')||{checked:true}).checked,
    showAssumptions:  (document.getElementById('prop-show-assumptions')||{checked:true}).checked,
    showExclusions:   (document.getElementById('prop-show-exclusions')||{checked:true}).checked,
    showTerms:        (document.getElementById('prop-show-terms')||{checked:true}).checked
  };
}

function resetProposalSectionToggles() {
  PROP_SECTIONS.forEach(function(s) {
    var idMap = {'exec-summary':'prop-show-exec','assumptions':'prop-show-assumptions','exclusions':'prop-show-exclusions','terms':'prop-show-terms'};
    var cb  = document.getElementById(idMap[s]);
    var lbl = document.getElementById(idMap[s] + '-label');
    if (cb)  cb.checked = true;
    if (lbl) { lbl.textContent = 'YES'; lbl.className = 'toggle-value-label on'; }
  });
}

function restoreProposalSectionToggles(sections) {
  if (!sections) return;
  var map = {
    showExecSummary: 'prop-show-exec',
    showAssumptions: 'prop-show-assumptions',
    showExclusions:  'prop-show-exclusions',
    showTerms:       'prop-show-terms'
  };
  Object.keys(map).forEach(function(key) {
    var on  = sections[key] !== false;
    var cb  = document.getElementById(map[key]);
    var lbl = document.getElementById(map[key] + '-label');
    if (cb)  cb.checked = on;
    if (lbl) { lbl.textContent = on ? 'YES' : 'NO'; lbl.className = 'toggle-value-label' + (on ? ' on' : ''); }
  });
}

function toggleLumpSum() {
  const cb    = document.getElementById('lumpsum-toggle');
  const body  = document.getElementById('lumpsum-body');
  const label = document.getElementById('lumpsum-toggle-label');
  if (!cb || !body) return;
  const on = cb.checked;
  body.classList.toggle('expanded', on);
  if (label) { label.textContent = on ? 'YES' : 'NO'; label.className = 'toggle-value-label' + (on ? ' on' : ''); }
  // r105: turning lump sum ON snaps Line Item Pricing back to "Combined price" (highlighted) —
  // the Material+Labor styles don't apply when the proposal is shown as a single lump-sum line.
  if (on) {
    var _isEl = document.getElementById('qq-item-style');
    if (_isEl) _isEl.value = 'combined';
    if (typeof refreshItemStyleUI === 'function') refreshItemStyleUI();
  }
  updateLumpSumPreview();
}

function toggleLaborBanner() {
  const cb    = document.getElementById('labor-banner-toggle');
  const label = document.getElementById('labor-banner-label');
  if (!cb) return;
  const on = cb.checked;
  if (label) { label.textContent = on ? 'YES' : 'NO'; label.className = 'toggle-value-label' + (on ? ' on' : ''); }
  calcTotals();
}

function getLaborBannerOn() {
  const cb = document.getElementById('labor-banner-toggle');
  return cb ? cb.checked : true; // default ON
}

// =============================================
// r104: Material + Labor itemization (presentation only — never changes the math)
// Style + hours ride two hidden inputs so they round-trip through the local draft (qqFieldIds)
// and save cleanly via getQData. The visible controls are pill buttons that write those inputs.
// =============================================
function getItemStyle() {
  var el = document.getElementById('qq-item-style');
  var v = el ? el.value : '';
  return (v === 'split' || v === 'summary') ? v : 'combined';
}
function getShowLaborHours() {
  var el = document.getElementById('qq-show-hours');
  return !!(el && el.value === '1');
}
function refreshItemStyleUI() {
  var style = getItemStyle();
  document.querySelectorAll('.istyle-btn').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-style') === style);
  });
  // Hours toggle only matters when labor is broken out
  var hoursRow = document.getElementById('show-hours-row');
  if (hoursRow) hoursRow.style.display = (style === 'combined') ? 'none' : '';
  var hoursBtn = document.getElementById('show-hours-btn');
  if (hoursBtn) hoursBtn.classList.toggle('active', getShowLaborHours());
}
function setItemStyle(style) {
  if (style !== 'split' && style !== 'summary') style = 'combined';
  var el = document.getElementById('qq-item-style');
  if (el) el.value = style;
  // r105: lump sum shows ONE price, so it's mutually exclusive with a Material+Labor style.
  // Choosing columns/summary switches "Present as lump sum" OFF so the proposal can't try both.
  if (style === 'split' || style === 'summary') {
    var lump = document.getElementById('lumpsum-toggle');
    if (lump && lump.checked) { lump.checked = false; if (typeof toggleLumpSum === 'function') toggleLumpSum(); }
  }
  refreshItemStyleUI();
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Unsaved changes');
  if (typeof scheduleQQDraftSave === 'function') scheduleQQDraftSave();
}
function toggleShowHours() {
  var el = document.getElementById('qq-show-hours');
  if (el) el.value = (el.value === '1') ? '0' : '1';
  refreshItemStyleUI();
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Unsaved changes');
  if (typeof scheduleQQDraftSave === 'function') scheduleQQDraftSave();
}

// r109 — present equipment (rental + delivery) as its own line on the client Pricing Summary,
// or fold it into "Equipment & Materials". Presentation only; the quote total never changes.
function getEquipSeparateLine() {
  var el = document.getElementById('qq-eq-sepline');
  return !!(el && el.value === '1');
}
function refreshEquipLineUI() {
  var on = getEquipSeparateLine();
  var c = document.getElementById('eqline-combined-btn');
  var s = document.getElementById('eqline-separate-btn');
  if (c) c.classList.toggle('active', !on);
  if (s) s.classList.toggle('active', on);
}
function setEquipSeparateLine(on) {
  var el = document.getElementById('qq-eq-sepline');
  if (el) el.value = on ? '1' : '0';
  refreshEquipLineUI();
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Unsaved changes');
  if (typeof scheduleQQDraftSave === 'function') scheduleQQDraftSave();
}

// =====================================================================
// r110 — Collapsible quote sections. Every editor section folds EXCEPT
// Line Items and the Pricing Controls rail (deliberately always-open).
// New & duplicated quotes open fully expanded (never inherit a layout);
// after that, each quote remembers how the user left it — persisted
// per-quote via quote_extras (so it syncs across devices). The chevron
// + "Collapse / Expand" label make it obvious every section can fold.
// Cards are found by their section-title text (no per-card HTML markers).
// =====================================================================
var QQ_SEC_DEFS = [
  {key:'customer',  match:'Customer & Contact'},
  {key:'project',   match:'Project Information'},
  {key:'camera',    match:'Camera System Quick-Build'},
  {key:'equipment', match:'Equipment Rentals'},
  {key:'perdiem',   match:'Per Diem / Travel'},
  {key:'display',   match:'Proposal Display Options'},
  {key:'terms',     match:'Proposal Terms'},
  {key:'service',   match:'Service Contract Offer'},
  {key:'permit',    match:'Permit Compliance'},
  {key:'template',  match:'Template Library'}
];
var _qqSecState = {};      // key -> true when COLLAPSED; absent/false = expanded
var _qqSecReady = false;

function _qqSecFindCard(def){
  var grid = document.querySelector('.qq-grid'); if (!grid) return null;
  var titles = grid.querySelectorAll('.card .section-title');
  for (var i=0;i<titles.length;i++){
    if ((titles[i].textContent||'').indexOf(def.match) >= 0){
      return { title: titles[i], card: (titles[i].closest ? titles[i].closest('.card') : null) };
    }
  }
  return null;
}
function _qqSecWrap(def){
  var hit = _qqSecFindCard(def); if (!hit || !hit.card) return;
  var card = hit.card, title = hit.title;
  if (card.getAttribute('data-qqsec')) return;              // already wrapped
  card.setAttribute('data-qqsec', def.key);
  // header row = the DIRECT child of the card that contains the title
  var headRow = title; while (headRow.parentElement && headRow.parentElement !== card){ headRow = headRow.parentElement; }
  // move every direct child AFTER the header row into a collapsible body wrapper
  var sb = document.createElement('div'); sb.className = 'qq-secbody';
  var inner = document.createElement('div'); inner.className = 'qq-secbody-in';
  var n = headRow.nextSibling;
  while (n){ var next = n.nextSibling; inner.appendChild(n); n = next; }
  sb.appendChild(inner); card.appendChild(sb);
  // a header that carries its own buttons (Template Library) keeps the chevron at the far right
  // with those actions just to its left — flag the card so CSS drops the toggle's auto margin.
  if (title.querySelector('.qq-sec-actions') || title.querySelector('button')) card.classList.add('qq-sec-hasactions');
  // turn the title into the clickable collapse header
  title.classList.add('qq-sec-head');
  title.setAttribute('role','button'); title.setAttribute('tabindex','0');
  var tog = document.createElement('span'); tog.className = 'qq-sec-toggle';
  tog.innerHTML = '<span class="qq-sec-word">Collapse</span><span class="qq-sec-chev" aria-hidden="true">⌄</span>';
  title.appendChild(tog);
  title.addEventListener('click', function(){ qqSecToggle(def.key); });
  title.addEventListener('keydown', function(e){ if (e.key==='Enter' || e.key===' '){ e.preventDefault(); qqSecToggle(def.key); } });
}
function qqSecInit(){
  if (_qqSecReady) return;
  var grid = document.querySelector('.qq-grid'); if (!grid) return;   // QQ DOM not present yet
  QQ_SEC_DEFS.forEach(_qqSecWrap);
  _qqSecReady = true;
}
function _qqSecApplyOne(key, animate){
  var card = document.querySelector('.card[data-qqsec="'+key+'"]'); if (!card) return;
  var collapsed = !!_qqSecState[key];
  var sb = card.querySelector('.qq-secbody');
  if (sb){
    if (!animate) sb.style.transition = 'none';
    sb.classList.add('qq-animating');                       // keep overflow hidden during the fold
    card.classList.toggle('qq-collapsed', collapsed);
    if (!animate){ void sb.offsetHeight; sb.style.transition = ''; }  // reflow, then restore transition
    clearTimeout(sb._qqT);
    sb._qqT = setTimeout(function(){ sb.classList.remove('qq-animating'); }, animate ? 280 : 0);
  }
  var word = card.querySelector('.qq-sec-word'); if (word) word.textContent = collapsed ? 'Expand' : 'Collapse';
  var head = card.querySelector('.qq-sec-head'); if (head) head.setAttribute('aria-expanded', String(!collapsed));
  if (key === 'terms' && typeof qtUpdateSummary === 'function') qtUpdateSummary();
}
function qqSecApply(animate){
  qqSecInit();
  QQ_SEC_DEFS.forEach(function(d){ _qqSecApplyOne(d.key, animate); });
}
function qqSecToggle(key){
  qqSecInit();
  if (_qqSecState[key]) delete _qqSecState[key]; else _qqSecState[key] = true;
  _qqSecApplyOne(key, true);
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Unsaved changes');
  if (typeof scheduleQQDraftSave === 'function') scheduleQQDraftSave();
}
function qqSecGetState(){ var o = {}; for (var k in _qqSecState){ if (_qqSecState[k]) o[k] = true; } return o; }
function qqSecSetState(map){
  _qqSecState = {};
  if (map && typeof map === 'object'){ for (var k in map){ if (map[k]) _qqSecState[k] = true; } }
  qqSecApply(false);
}
function qqSecResetExpanded(){ _qqSecState = {}; qqSecApply(false); }
function _qqSecDirty(){
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Unsaved changes');
  if (typeof scheduleQQDraftSave === 'function') scheduleQQDraftSave();
}
function qqSecExpandAll(){ qqSecInit(); _qqSecState = {}; qqSecApply(true); _qqSecDirty(); }
function qqSecCollapseAll(){ qqSecInit(); _qqSecState = {}; QQ_SEC_DEFS.forEach(function(d){ _qqSecState[d.key] = true; }); qqSecApply(true); _qqSecDirty(); }
window.qqSecToggle = qqSecToggle;
window.qqSecExpandAll = qqSecExpandAll;
window.qqSecCollapseAll = qqSecCollapseAll;

// =============================================
// V6: PER DIEM / TRAVEL FUNCTIONS
// =============================================
function getPerDiemMarkup() {
  return (parseFloat(DB.settings.perDiemMarkup) || 0) / 100;
}

function calcPerDiem() {
  function gn(id) { return parseFloat(document.getElementById(id) && document.getElementById(id).value) || 0; }
  function gs(id) { return (document.getElementById(id)||{}).value || ''; }

  const men         = gn('pd-men');
  const days        = gn('pd-days');
  const rate        = gn('pd-rate');
  const rooms       = gn('pd-rooms');
  const nights      = gn('pd-nights');
  const lodgingRate = gn('pd-lodging-rate');
  const trips       = gn('pd-trips');
  const travelRate  = gn('pd-travel-rate');

  const pdCost      = men * days * rate;
  const lodgingCost = rooms * nights * lodgingRate;
  const travelCost  = trips * travelRate;
  const subtotal    = pdCost + lodgingCost + travelCost;
  const markup      = getPerDiemMarkup();
  const afterMarkup = subtotal * (1 + markup);

  // Update display fields
  function setVal(id, val) { const el=document.getElementById(id); if(el) el.value = val > 0 ? fmt(val) : ''; }
  setVal('pd-cost-display', pdCost);
  setVal('pd-lodging-display', lodgingCost);
  setVal('pd-travel-display', travelCost);

  const sub = document.getElementById('pd-subtotal');
  if (sub) sub.textContent = fmt(subtotal);

  const markupNote = document.getElementById('pd-markup-note');
  const afterEl    = document.getElementById('pd-total-after-markup');
  if (markup > 0) {
    if (markupNote) markupNote.textContent = (markup * 100).toFixed(0) + '% markup applied per Settings';
    if (afterEl)   afterEl.textContent = 'After markup: ' + fmt(afterMarkup);
  } else {
    if (markupNote) markupNote.textContent = 'No markup (0%) — pass-through at cost';
    if (afterEl)    afterEl.textContent = '';
  }

  // Persist to state
  perDiemData = { men, days, rate, rooms, nights, lodgingRate, trips, travelRate, travelDesc: gs('pd-travel-desc'), subtotal, afterMarkup };

  return { subtotal, afterMarkup, pdCost, lodgingCost, travelCost };
}

function getPerDiemCost() {
  // Returns the marked-up total to include in quote pricing
  return perDiemData.afterMarkup || 0;
}

function clearPerDiem(skipCalc) {
  ['pd-men','pd-days','pd-rooms','pd-nights','pd-trips'].forEach(function(id){ const el=document.getElementById(id); if(el) el.value=0; });
  const rateEl = document.getElementById('pd-rate'); if(rateEl) rateEl.value = 75;
  const lodgEl = document.getElementById('pd-lodging-rate'); if(lodgEl) lodgEl.value = 120;
  const travEl = document.getElementById('pd-travel-rate'); if(travEl) travEl.value = 0;
  const descEl = document.getElementById('pd-travel-desc'); if(descEl) descEl.value = '';
  perDiemData = { men:0, days:0, rate:75, rooms:0, nights:0, lodgingRate:120, trips:0, travelRate:0, travelDesc:'', subtotal:0, afterMarkup:0 };
  if (!skipCalc) calcPerDiem();
}

function loadPerDiemData(d) {
  if (!d) return;
  function sv(id,v){ const el=document.getElementById(id); if(el) el.value = v||0; }
  sv('pd-men', d.men); sv('pd-days', d.days); sv('pd-rate', d.rate||75);
  sv('pd-rooms', d.rooms); sv('pd-nights', d.nights); sv('pd-lodging-rate', d.lodgingRate||120);
  sv('pd-trips', d.trips); sv('pd-travel-rate', d.travelRate||0);
  const descEl = document.getElementById('pd-travel-desc'); if(descEl) descEl.value = d.travelDesc||'';
  calcPerDiem();
}

// =============================================
// V6: LUMP SUM FUNCTIONS
// =============================================
function toggleLumpSumItems() {
  var cb  = document.getElementById('lumpsum-show-items');
  var lbl = document.getElementById('lumpsum-show-items-label');
  if (!cb || !lbl) return;
  var on = cb.checked;
  lbl.textContent = on ? 'YES' : 'NO';
  lbl.className = 'toggle-value-label' + (on ? ' on' : '');
}

function getLumpSumState() {
  const toggle    = document.getElementById('lumpsum-toggle');
  const label     = document.getElementById('lumpsum-label');
  const showItems = document.getElementById('lumpsum-show-items');
  return {
    enabled:   !!(toggle && toggle.checked),
    label:     label ? label.value.trim() || 'Complete Low Voltage Installation' : 'Complete Low Voltage Installation',
    showItems: showItems ? showItems.checked : true
  };
}

function updateLumpSumPreview() {
  const state = getLumpSumState();
  const text  = document.getElementById('lumpsum-preview-text');
  if (!text) return;
  const totalEl = document.getElementById('ps-total');
  const total   = totalEl ? totalEl.textContent : '$0.00';
  text.textContent = state.label + ' — ' + total;
}

// =============================================
// V6: ALSO INCLUDE PER DIEM IN QUOTE SAVE
// =============================================

// ---- V5: EQUIPMENT RENTALS ----
let equipmentRows = [];
let eqSeq = 1;
function newLI(desc, cat, qty, unit, mc, lh) {
  // r168: labor rate/flat default to Standard, no custom, no flat.
  return { _id: nextLiId(), desc:desc||'', cat:cat||'General', qty:qty||1, unit:unit||'ea', mc:parseFloat(mc)||0, lh:parseFloat(lh)||0, laborMult:1, laborRate:null, flatLabor:0, laborClass:(typeof _qqDefaultClass==='function'?_qqDefaultClass():'Standard') };
}
function addRow(item) {
  lineItems.push(item || newLI('','',1,'ea',0,0));
  renderLI();
  calcTotals();
  clearQQDraft();
  setQQDirty(false, 'Fresh quote started');
  updateQQStage3UI();
}
function delRow(id) {
  lineItems = lineItems.filter(function(x){return x._id != id});
  renderLI();
  calcTotals();
}
// Comment / note line — text only, never priced (mc/lh/qty = 0 → $0 in every total).
function newComment(text) {
  return { _id: nextLiId(), isComment:true, desc:text||'', cat:'', qty:0, unit:'', mc:0, lh:0, laborMult:1, laborRate:null, flatLabor:0 };
}
// r460 (Joe 12/10): comment lines are made ONE way — + Comment, type, Enter. No converting a line back and forth.
// r458: put the cursor at the end of a comment line's text box.
function _focusCommentInput(id) {
  try {
    var inp = document.querySelector('#li-body tr.li-comment-row input[data-li="'+String(id).replace(/"/g,'')+'"]');
    if (!inp) return;
    inp.focus();
    var n = (inp.value || '').length; try { inp.setSelectionRange(n, n); } catch(e){}
  } catch(e){}
}
window._focusCommentInput = _focusCommentInput;
// r458: Enter in a comment line's box finishes the line (same as clicking away — the change event commits it).
if (typeof document !== 'undefined' && !window._liCommentEnterWired) {
  window._liCommentEnterWired = true;
  document.addEventListener('keydown', function(e){
    if (e.key !== 'Enter' || e.isComposing) return;
    var t = e.target;
    if (!t || t.tagName !== 'INPUT' || !t.closest || !t.closest('#li-body tr.li-comment-row')) return;
    e.preventDefault();
    _commentDone(t.getAttribute('data-li'));
  }, true);
}
// r459: finish a comment line — commit the text, leave the box, show that it took.
function _commentDone(id) {
  try {
    var inp = document.querySelector('#li-body tr.li-comment-row input[data-li="'+String(id).replace(/"/g,'')+'"]');
    if (inp) inp.blur();
    var tr = inp && inp.closest('tr');
    if (tr) { tr.style.transition = 'box-shadow .2s'; tr.style.boxShadow = 'inset 0 0 0 2px #2e7d32'; setTimeout(function(){ tr.style.boxShadow = ''; }, 1200); }
    if (typeof showToast === 'function') showToast('Comment line set — Save the quote to keep it', 'success', 2500);
  } catch(e){}
}
window._commentDone = _commentDone;
function addCommentRow() {
  var _c = newComment('');
  lineItems.push(_c);
  renderLI();
  if (typeof _focusCommentInput === 'function') _focusCommentInput(_c._id);   // r458: cursor ready to type
  calcTotals();
  if (typeof setQQDirty==='function') setQQDirty(true, 'Comment line added');
  if (typeof updateQQStage3UI==='function') updateQQStage3UI();
}
// Drag-to-reorder the quote line items via SortableJS (already loaded app-wide; touch-friendly).
// Handle = the whole # cell (dots + line number, r701); on drop, rebuild lineItems in the new DOM order and re-render.
// r701 (Joe 12/29, Eric "couldn't rearrange the items"): leaving a qty / cost / hours box redraws the table (blur), and the
// blur comes from the very press that starts the drag — the row was replaced under the pointer and the drag died silently.
// While a handle is pressed a redraw waits; it runs when the press or drag ends.
var _liPress = false, _liPending = false;
function _liPressEnd() {
  if (!_liPress) return;
  _liPress = false;
  if (_liPending) { _liPending = false; renderLI(); }
}
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('pointerdown', function(e){
    var on = !!(e.target && e.target.closest && e.target.closest('#li-body .li-grip'));
    if (!on) { _liPressEnd(); return; }
    _liPress = true;
  }, true);
  // after the drag library's own handlers (it reorders on drop / dragend). pointercancel is NOT an end: Chrome sends it when a drag starts.
  ['pointerup','drop','dragend'].forEach(function(t){ document.addEventListener(t, function(){ if (_liPress) setTimeout(_liPressEnd, 0); }, true); });
}
function _wireLISort() {
  if (typeof Sortable === 'undefined') return;
  var body = document.getElementById('li-body'); if (!body) return;
  if (body._sortable) { try { body._sortable.destroy(); } catch(e){} body._sortable = null; }
  if (!lineItems || lineItems.length < 2) return;
  try {
    body._sortable = Sortable.create(body, {
      handle:'.li-grip', draggable:'tr', animation:150,
      ghostClass:'li-ghost', chosenClass:'li-chosen',
      onEnd:function(){
        _liPress = false; _liPending = false;   // r701: the redraw below covers anything that waited
        var order = [].map.call(body.querySelectorAll('tr'), function(tr){ return tr.getAttribute('data-li'); }).filter(function(x){ return x!=null; });
        var byId = {}; lineItems.forEach(function(it){ byId[it._id] = it; });
        var next = order.map(function(id){ return byId[id]; }).filter(Boolean);
        if (next.length !== lineItems.length) { renderLI(); return; }   // safety: bail + resync
        lineItems = next;
        renderLI(); calcTotals();
        if (typeof setQQDirty==='function') setQQDirty(true, 'Line items reordered');
      }
    });
  } catch(e){}
}
// r711: money boxes on a quote line (Mat cost, Flat $, fixed Unit sell) show dollars and cents once you leave them
// (Joe 12/30: "it's a dollar amount… dollars and cents"). Typing stays plain; the line redraws on blur.
function _liMoneyVal(v){ if (v === '' || v == null) return ''; var n = parseFloat(v); return isNaN(n) ? '' : n.toFixed(2); }
// r713: clicking into a number box on a quote line selects what's there, so typing replaces it
// (Joe 12/30: clicking into 0.00 and typing 60 gave 0.600). Mouse, keyboard Tab and touch alike.
if (typeof document !== 'undefined' && !window._liSelectWired){
  window._liSelectWired = true;
  document.addEventListener('focusin', function(e){
    var el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'number' || !el.closest || !el.closest('#li-tb')) return;
    // Joe: "the 0.00 should disappear and you should have a free entry" — a zero empties on click
    // (the line still holds 0 until you type); any other number is selected so typing replaces it.
    var f = el.getAttribute('data-field');
    if ((f === 'mc' || f === 'flatLabor' || f === 'lh') && el.value !== '' && parseFloat(el.value) === 0) { el.value = ''; return; }
    setTimeout(function(){ try { if (document.activeElement === el) el.select(); } catch(_e){} }, 0);
  });
}
function renderLI() {
  const body = document.getElementById('li-body');
  if (!body) return;
  if (_liPress) { _liPending = true; return; }   // r701: never redraw under a pressed handle
  if (lineItems.length === 0) {
    body.innerHTML = '<tr><td colspan="13" style="text-align:center;color:#90a4ae;padding:20px">No items yet. Click &ldquo;+ Add Row&rdquo; or select a template above.</td></tr>';
    return;
  }
  // Determine pricing mode and rate ONCE per render
  // No Margin (price at cost): force rate to 0 so each line's sell shows at COST and the
  // "≈ x% margin" hint is suppressed — even if the markup field still holds a value. The
  // field is normally blanked on load, so this is a defensive guard against showing a
  // marked-up sell (e.g. $966 / "27.5% margin") on a bypassed quote. (Q-2069, 2026-11-02.)
  const _noMargin = (typeof isNoMarginOn === 'function' && isNoMarginOn());
  const _isMarkupMode = !_noMargin && currentPricingMode() === 'markup';
  const _rate = _noMargin ? 0 : getMarginDecimal();
  // In markup mode, compute equivalent margin %: margin = markup / (1 + markup)
  // 25% markup ≈ 20% margin; 35% markup ≈ 25.9% margin; 100% markup = 50% margin
  const _equivMargin = _isMarkupMode && _rate > 0 ? (_rate / (1 + _rate)) * 100 : null;
  const _equivMarginLabel = _equivMargin != null
    ? '<span class="li-equiv-margin">≈ ' + (Math.round(_equivMargin * 10) / 10).toFixed(1) + '% margin</span>'
    : '';
  let html = '';
  var _liNum = 0;
  lineItems.forEach(function(item, i) {
    // r701: the dots AND the number are the handle (was the 12px dots alone, in pale gray)
    var _grip = function(inner){ return '<span class="li-grip" title="Drag up or down to move this line"><span class="li-dots">⠿</span>' + inner + '</span>'; };
    // Comment line — a bold separator bar across the row, not priced. r457: looks the way it prints (bold, shaded,
    // no qty / price), so the estimator sees it is a heading, not an item. "↩ Item" turns it back into a line.
    if (item.isComment) {
      html += '<tr data-li="'+item._id+'" class="li-comment-row" style="background:#eef3f8">'
        + '<td style="white-space:nowrap;border-left:4px solid #1565c0">'+_grip('<span style="font-size:13px" title="Comment line — prints bold across the row, no quantity or price. Drag to move it.">💬</span>')+'</td>'
        + '<td colspan="11"><input data-li="'+item._id+'" data-field="desc" value="'+escHtml(item.desc)+'" placeholder="Type the heading, then press Enter" style="width:100%;font-weight:700;font-size:13.5px;color:#0d1b2a;border:1px solid #c5d3e2;background:#f8fafc"></td>'
        + '<td style="white-space:nowrap">'
        + '<button class="btn btn-danger btn-sm" data-action="delRow" data-id="'+item._id+'">×</button></td>'
      + '</tr>';
      return;
    }
    _liNum++;   // r457: item numbers skip comment lines, like the printed quote
    // r644: one rule for a line's material sell (qLineMatUnitSell) — a FIXED-PRICE line sells at the price typed on it
    const _fixed = (typeof qLineIsFixed === 'function') && qLineIsFixed(item);
    let unitMS = (typeof qLineMatUnitSell === 'function') ? qLineMatUnitSell(item, _rate, _isMarkupMode)
               : (!item.mc ? item.mc : (_isMarkupMode ? item.mc * (1 + Math.max(_rate, 0)) : ((_rate < 1) ? (item.mc / (1 - _rate)) : item.mc)));
    const totalMS = unitMS * item.qty;
    const _fixedNoCost = _fixed && (parseFloat(item.fixedSell)||0) > 0 && !((parseFloat(item.mc)||0) > 0);
    html += '<tr data-li="'+item._id+'">';
    html += '<td style="white-space:nowrap">' + _grip('<span class="li-num">' + _liNum + '</span>') + '</td>';
    html += '<td><input data-li="'+item._id+'" data-field="desc" value="'+escHtml(item.desc)+'" style="min-width:140px" placeholder="Description"></td>';
    html += '<td><input data-li="'+item._id+'" data-field="cat" value="'+escHtml(item.cat)+'" style="width:90px" placeholder="Category"></td>';
    html += '<td><input data-li="'+item._id+'" data-field="qty" type="number" value="'+item.qty+'" min="0" style="width:60px"></td>';
    html += '<td><input data-li="'+item._id+'" data-field="unit" value="'+escHtml(item.unit)+'" style="width:50px" placeholder="ea"></td>';
    // MSRP basis hint: for an MSRP-priced line (vendor deal-reg), show what the cost is based on —
    // MSRP, and the deal-reg % off when set — so the estimator sees the pricing basis, not a bare cost.
    var _ml = (typeof _qqLineMsrp === 'function') ? _qqLineMsrp(item) : ((item.priceMode==='msrp'&&item.msrp!=null)?{vendor:item.vendor,msrp:item.msrp}:null);
    var _msrpHint = '';
    if (_ml && _ml.msrp != null) {
      var _vd = (typeof quoteVendorDiscounts!=='undefined' && quoteVendorDiscounts && quoteVendorDiscounts[_ml.vendor]) ? quoteVendorDiscounts[_ml.vendor] : 0;
      _msrpHint = '<div style="font-size:10px;color:#90a4ae;margin-top:3px;white-space:nowrap" title="Material cost = this vendor MSRP minus the deal-registration discount">MSRP $'+Number(_ml.msrp).toFixed(0)
        + (_vd>0 ? ' <span style="color:#2e7d32;font-weight:700">−'+(Math.round(_vd*1000)/10)+'%</span>' : '')
        + '</div>';
    }
    html += '<td style="white-space:nowrap"><span class="li-cur">$</span><input data-li="'+item._id+'" data-field="mc" type="number" value="'+_liMoneyVal(item.mc)+'" min="0" step="0.01" style="width:80px'+(_fixedNoCost?';border:2px solid #e65100;background:#fff3e0':'')+'"'+(_fixedNoCost?' title="Enter this line\'s cost — the quote\'s real margin needs it"':'')+'>'+_msrpHint+(_fixedNoCost?'<div style="font-size:10px;color:#e65100;font-weight:700;margin-top:3px;white-space:nowrap">Enter the cost</div>':'')+'</td>';
    html += '<td><input data-li="'+item._id+'" data-field="lh" type="number" value="'+item.lh+'" min="0" step="0.25" style="width:65px"></td>';
    // r168: per-line labor RATE (Std / OT 1.5× / 2× / Custom $/hr) + FLAT labor $ (per unit, added on top)
    // r233: a per-line LABOR CLASS (Standard / Access control) picks the base rate from the brand×class table.
    var _m = parseFloat(item.laborMult); if (isNaN(_m)) _m = 1; var _cust = (_m === 0);
    var _lcls = (item.laborClass!=null) ? item.laborClass : 'Standard';
    var _lclsList = (DB.settings && Array.isArray(DB.settings.laborClasses) && DB.settings.laborClasses.length) ? DB.settings.laborClasses : ['Standard','Access control'];
    var _lclsOpts = _lclsList.map(function(c){ return '<option value="'+escHtml(c)+'"'+(c===_lcls?' selected':'')+'>'+escHtml(c)+'</option>'; }).join('');
    html += '<td style="white-space:nowrap">'
      + '<select data-li="'+item._id+'" data-field="laborClass" style="width:90px;font-size:11px;margin-right:4px" title="Labor class — Standard or Access control (sets the base rate)">'+_lclsOpts+'</select>'
      + '<select data-li="'+item._id+'" data-field="laborMult" style="width:58px;font-size:11px">'
      +   '<option value="1"'+(_m===1?' selected':'')+'>Std</option>'
      +   '<option value="1.5"'+(_m===1.5?' selected':'')+'>1.5×</option>'
      +   '<option value="2"'+(_m===2?' selected':'')+'>2×</option>'
      +   '<option value="0"'+(_cust?' selected':'')+'>Cust</option>'
      + '</select>'
      + (_cust ? '<input data-li="'+item._id+'" data-field="laborRate" type="number" value="'+(item.laborRate!=null?item.laborRate:'')+'" placeholder="$/hr" min="0" step="1" style="width:52px;font-size:11px;margin-left:3px">' : '')
      + '</td>';
    html += '<td style="white-space:nowrap"><span class="li-cur">$</span><input data-li="'+item._id+'" data-field="flatLabor" type="number" value="'+_liMoneyVal(item.flatLabor!=null?item.flatLabor:0)+'" min="0" step="0.01" style="width:62px" placeholder="0.00" title="Flat labor $ per unit — added on top of hours × rate"></td>';
    // r644: Unit sell column — a 🔒 Fixed tick; ticked, the unit sell is typed here and no margin is added to this line
    var _fxTick = '<label style="display:flex;align-items:center;gap:3px;font-size:10px;color:'+(_fixed?'#e65100':'#90a4ae')+';font-weight:700;cursor:pointer;margin:0 0 2px" title="Fixed price: this line sells at the unit price you type — no margin or markup is added. Still enter its cost so the real margin shows.">'
      + '<input type="checkbox" data-li="'+item._id+'" data-field="fixed"'+(_fixed?' checked':'')+' style="width:auto;margin:0;cursor:pointer">🔒 Fixed</label>';
    html += _fixed
      ? '<td style="white-space:nowrap">'+_fxTick+'<span class="li-cur">$</span><input data-li="'+item._id+'" data-field="fixedSell" type="number" value="'+_liMoneyVal(item.fixedSell)+'" min="0" step="0.01" placeholder="0.00" style="width:80px;border:2px solid #ffb74d" title="Unit sell price — goes on the quote exactly as typed"></td>'
      : '<td style="color:#546e7a;font-size:12px;white-space:nowrap">'+_fxTick+fmt(unitMS)+(i===0?_equivMarginLabel:'')+'</td>';
    html += '<td style="color:#1565c0;font-weight:700;font-size:12px;white-space:nowrap">'+fmt(totalMS)+'</td>';
    html += '<td style="color:#2e7d32;font-weight:700;font-size:12px;white-space:nowrap">'+fmt(qLineLabor(item, getLaborRate()))+'</td>';   // r714: bold like Mat Total (both are line totals)
    html += '<td style="white-space:nowrap"><button class="btn btn-danger btn-sm" data-action="delRow" data-id="'+item._id+'">×</button></td>';
    html += '</tr>';
  });
  body.innerHTML = html;
  if (typeof renderDealRegPanel === 'function') renderDealRegPanel();   // r227: deal-reg discount panel stays in sync with the lines
  if (typeof _wireLISort === 'function') _wireLISort();                 // r270: drag-to-reorder line items
}
function getLaborRate() {
  const el = document.getElementById('qq-lr');
  return el ? parseFloat(el.value)||100 : 100;
}
// r233: current quote brand (the Issue-under picker; _applyBrandPickerGate sets .value even when locked).
function _qqBrand(){ var el=document.getElementById('qq-brand'); return (el && el.value==='DCC') ? 'DCC' : 'TCSS'; }
// r233: the labor class NEW lines default to (quote-level picker), falling back to Standard.
function _qqDefaultClass(){ var el=document.getElementById('qq-labor-class'); return (el && el.value) ? el.value : 'Standard'; }
function getMarginDecimal() {
  const el = document.getElementById('qq-mk');
  if (!el) return 0;
  // A BLANK/cleared field means ZERO (no margin/markup). Previously an empty field
  // was NaN and silently fell back to 35%, so clearing the % (instead of typing 0)
  // priced the quote at 35% and every recalc — including one a dropdown change
  // triggered — re-applied it. Blank now = 0; only a real number is used as-is.
  const raw = String(el.value == null ? '' : el.value).trim();
  const _mv = parseFloat(raw);
  const v = (raw === '' || isNaN(_mv)) ? 0 : _mv;
  // In markup mode, allow rates up to 500% (5.0). In margin mode, cap at 99% (0.99).
  if (currentPricingMode() === 'markup') {
    return Math.min(Math.max(v,0),500) / 100;
  }
  return Math.min(Math.max(v,0),99) / 100;
}

// ---- NO MARGIN (price at cost) — permission quote.bypass ----
// Distinct from the "Lump Sum" customer-presentation feature. When on, the quote
// prices at cost (no margin/markup) and the margin-floor warning/approval is
// suppressed for that quote — an intentional, recorded owner/manager decision.
function isNoMarginOn() {
  var cb = document.getElementById('qq-nomargin');
  return !!(cb && cb.checked);
}
function _currentUserName() {
  var u = (typeof _currentUser !== 'undefined') ? _currentUser : null;
  return (u && (u.full_name || u.name || u.email)) || 'owner';
}
// Apply only the VISUAL state of the No-Margin switch (grey/disable the margin
// field, show/hide the stamp) — no recalc, no dirty flag. Safe to call on load/reset.
function applyNoMarginVisual() {
  var cb    = document.getElementById('qq-nomargin');
  var mk    = document.getElementById('qq-mk');
  var stamp = document.getElementById('qq-nomargin-stamp');
  var on = !!(cb && cb.checked);
  if (mk) {
    mk.disabled = on;
    mk.style.opacity = on ? '0.45' : '';
    if (on) { if (mk.value !== '') mk.setAttribute('data-prev', mk.value); mk.value = ''; mk.placeholder = '—'; }
    else { mk.placeholder = ''; if (mk.value === '' && mk.getAttribute('data-prev') != null) mk.value = mk.getAttribute('data-prev'); }
  }
  if (stamp) { stamp.style.display = on ? 'block' : 'none'; if (!on) stamp.textContent = ''; }
}
// User flipped the switch: apply visual, stamp with the current user, recalc, mark dirty.
function onNoMarginToggle() {
  applyNoMarginVisual();
  // r637 (Joe 12/22, Q-2099): a quote saved at cost kept 0 in the margin box, so unticking left it at 0 —
  // it now goes to the job type's starting margin (the floor).
  if (!isNoMarginOn()) {
    var _mk = document.getElementById('qq-mk');
    if (_mk && (_mk.value === '' || !(parseFloat(_mk.value) > 0)) && typeof qqStartMargin === 'function') { _mk.value = qqStartMargin(); window._qqMkTyped = true; }
  }
  if (typeof qqFloorCheck === 'function') qqFloorCheck();
  var stamp = document.getElementById('qq-nomargin-stamp');
  if (stamp && isNoMarginOn()) stamp.textContent = 'At cost — set by ' + _currentUserName();
  if (typeof calcTotals === 'function') calcTotals();
  if (typeof setQQDirty === 'function') setQQDirty(true, 'No-margin toggled');
}
// Show/enable the No-Margin row only for users allowed to bypass the margin floor
// (permission quote.bypass), and set its default from the company setting for a
// fresh quote. Called when a quote is opened/reset.
function applyNoMarginRowVisibility() {
  var row = document.getElementById('qq-nomargin-row');
  if (!row) return;
  var allowed = (typeof hasPermission !== 'function') || hasPermission('quote.bypass');
  // r636: a quote already priced at cost shows the switch to everyone (greyed for people who can't change it), so the
  // greyed margin box always has its reason on screen; the stamp says who set it.
  var cb = document.getElementById('qq-nomargin');
  var on = !!(cb && cb.checked);
  row.style.display = (allowed || on) ? 'flex' : 'none';
  if (cb) { cb.disabled = !allowed; cb.title = allowed ? '' : 'Priced at cost — ask a manager to change this'; }
}

// Current pricing mode for the active quote.
// Returns 'margin' (default) or 'markup'.
// Reads from the toggle's hidden state via the active button.
function currentPricingMode() {
  const toggle = document.getElementById('pmt-toggle');
  if (!toggle) return 'margin';
  const active = toggle.querySelector('.pmt-btn.active');
  return active ? (active.getAttribute('data-pmt-mode') || 'margin') : 'margin';
}

// Set the pricing mode programmatically. Updates the toggle visual,
// updates labels/help text, recalculates totals, re-renders line items.
function setPricingMode(newMode, opts) {
  opts = opts || {};
  if (newMode !== 'margin' && newMode !== 'markup') newMode = 'margin';
  const toggle = document.getElementById('pmt-toggle');
  if (!toggle) return;
  const oldMode = currentPricingMode();
  if (oldMode === newMode && !opts.force) return;

  // Capture old total before switching, for the banner
  let oldTotal = 0;
  if (!opts.silent && lineItems.length > 0) {
    try { const t = calcTotals(); oldTotal = t.totalSell || 0; } catch(e) {}
  }

  // Update toggle visual
  Array.prototype.forEach.call(toggle.querySelectorAll('.pmt-btn'), function(b){
    const isActive = b.getAttribute('data-pmt-mode') === newMode;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  // Update mode badge
  const badge = document.getElementById('pricing-mode-badge');
  if (badge) {
    badge.textContent = newMode === 'markup'
      ? '💰 Pricing Mode: T&M / Markup'
      : '💰 Pricing Mode: Margin-Based';
  }

  // Update label
  const label = document.getElementById('qq-mk-label');
  if (label) {
    label.textContent = newMode === 'markup' ? 'Markup (%)' : 'Target Margin (%)';
  }

  // Update input constraints
  const mk = document.getElementById('qq-mk');
  if (mk) {
    if (newMode === 'markup') { mk.min='0'; mk.max='500'; mk.step='1'; }
    else { mk.min='0'; mk.max='99'; mk.step='1'; }
  }

  // Update help text
  const help = document.getElementById('pmt-help-text');
  if (help) {
    help.textContent = newMode === 'markup'
      ? 'T&M / Markup mode: Material × (1 + markup %). Labor, equipment, and per diem PASS THROUGH at cost. True time-and-materials behavior — best for service calls and small jobs.'
      : 'Margin-Based mode: Sell = Cost ÷ (1 - margin %). Targets a profit margin as a percentage of the sell price. Best for project work.';
  }

  // Update the small note at the bottom of the pricing card
  const modeNote = document.getElementById('pricing-mode-note');
  if (modeNote) {
    modeNote.textContent = newMode === 'markup'
      ? 'Quote pricing driven by markup on top of cost'
      : 'Quote pricing driven by target margin, not markup';
  }

  // Re-render line items with new mode-aware math
  renderLI();
  // Recalculate totals
  let newTotal = 0;
  try { const t = calcTotals(); newTotal = t.totalSell || 0; } catch(e) {}

  // Show the switch banner if total changed meaningfully
  if (!opts.silent && oldTotal > 0 && Math.abs(newTotal - oldTotal) > 0.5) {
    showPmtSwitchBanner(oldMode, newMode, oldTotal, newTotal);
  }
}

function showPmtSwitchBanner(oldMode, newMode, oldTotal, newTotal) {
  const banner = document.getElementById('pmt-switch-banner');
  if (!banner) return;
  const fmtMoney = function(n){ return '$' + (Math.round((n||0)*100)/100).toFixed(2); };
  const oldLabel = oldMode === 'markup' ? 'T&M / Markup' : 'Margin-Based';
  const newLabel = newMode === 'markup' ? 'T&M / Markup' : 'Margin-Based';
  const diff = newTotal - oldTotal;
  const dirWord = diff > 0 ? 'up' : 'down';
  banner.innerHTML = ''
    + '<button class="pmt-close" type="button" aria-label="Dismiss">×</button>'
    + '⚠️ Switched from <strong>' + oldLabel + '</strong> to <strong>' + newLabel + '</strong>. '
    + 'Total Sell changed from <strong>' + fmtMoney(oldTotal) + '</strong> to <strong>' + fmtMoney(newTotal) + '</strong> '
    + '(' + dirWord + ' ' + fmtMoney(Math.abs(diff)) + '). Review pricing before sending.';
  banner.classList.add('show');
  const closeBtn = banner.querySelector('.pmt-close');
  if (closeBtn) closeBtn.onclick = function(){ banner.classList.remove('show'); };
}

// Wire up the toggle buttons (called once on DOM ready)
function initPricingModeToggle() {
  const toggle = document.getElementById('pmt-toggle');
  if (!toggle || toggle._pmtWired) return;
  Array.prototype.forEach.call(toggle.querySelectorAll('.pmt-btn'), function(b){
    b.addEventListener('click', function(ev){
      ev.preventDefault();
      const newMode = b.getAttribute('data-pmt-mode');
      setPricingMode(newMode);
    });
  });
  toggle._pmtWired = true;
}
function escHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Company identity for OUTBOUND messages (texts, emails, printed docs) so nothing is
// hard-coded to one tenant. coLabel() = short name for SMS/prefixes; coFullName() = full
// legal name for documents. Both fall back gracefully and never return "TCSS" literally.
function coLabel() {
  var s = (typeof DB !== 'undefined' && DB.settings) ? DB.settings : {};
  return String(s.cabbr || s.cname || s.csFrom || '').trim();
}
function coFullName() {
  var s = (typeof DB !== 'undefined' && DB.settings) ? DB.settings : {};
  return String(s.cname || s.cabbr || s.csFrom || '').trim();
}
// r360 — OUTBOUND EMAIL IDENTITY comes ONLY from Settings (non-negotiable #7). Before r360 every send path fell back
// to hard-coded 'tcss.com' / 'invoicing@tcss.com' / 'info@tcss.com' / 'joek@tcss.com' — prod Settings had mgDomain and
// mgFrom EMPTY, so email worked only through those literals and no other company could ever configure it.
// domain  = Settings mgDomain, else the domain of mgFrom / billingEmail / company email.
// from    = Settings mgFrom, else "<short name> Invoicing <billing address>" built from the same settings.
// Returns '' for anything not configured — callers refuse to send and say where to set it up.
function _mailAddrOf(v){ v = String(v || ''); var m = v.match(/<([^>]+)>/); return (m ? m[1] : v).trim(); }
function _mailDomOf(v){ var a = _mailAddrOf(v); var i = a.lastIndexOf('@'); return i > 0 ? a.slice(i + 1).toLowerCase() : ''; }
// r497: email and texts go out through the server (send-mail / send-sms). The Mailgun and ClickSend keys live only in
// company_secrets, which no device can read — never in DB.settings. mgSend returns the server's Response, shaped
// like Mailgun's own reply (res.ok, res.status, res.json()).
// r515 (Joe 12/17): every email window has a BCC box filled with the sender's own email — × sends no copy.
// r673 (Joe 12/26): on STAGING the box starts empty — test mail must not reach a test login's mailbox. Prod unchanged.
function bccIsStaging(){ try { return typeof _probidEnvName === 'function' && _probidEnvName() === 'staging'; } catch(e){ return false; } }
function bccMyEmail(){ if (bccIsStaging()) return ''; try { return String((_currentUser && _currentUser.email) || '').trim(); } catch(e){ return ''; } }
function bccHintText(){ return bccIsStaging() ? '(a hidden copy — left empty on staging; type one to add it)' : '(a hidden copy — your own copy is filled in; × to send none)'; }
function bccRowHTML(id, labelStyle, inputStyle){
  var ls = labelStyle || 'display:block;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:#0D2B4E;margin-bottom:4px';
  var is = inputStyle || 'flex:1;min-width:0;box-sizing:border-box;padding:10px 11px;border:1px solid #cfd8e3;border-radius:8px;font-size:14px';
  return '<label for="' + id + '" style="' + ls + '">BCC <span style="color:#90a4ae;font-weight:600;text-transform:none;letter-spacing:0">' + bccHintText() + '</span></label>' +
    '<div style="display:flex;gap:6px;align-items:center;margin-bottom:14px">' +
      '<input id="' + id + '" type="text" data-email-lookup autocomplete="off" placeholder="add a hidden copy" value="' + String(bccMyEmail()).replace(/"/g, '&quot;') + '" style="' + is + '">' +
      '<button type="button" class="btn btn-outline btn-sm" title="Send no hidden copy" onclick="var b=document.getElementById(\'' + id + '\'); if(b){ b.value=\'\'; b.focus(); }" style="padding:6px 10px">×</button>' +
    '</div>';
}
async function mgSend(fd, purpose, quoteId){   // r637: quoteId — the server checks a quote's approval before it goes out
  var ses = (typeof _sb !== 'undefined' && _sb) ? (await _sb.auth.getSession()).data.session : null;
  if (!ses) return new Response(JSON.stringify({ message:'Sign in again to send email' }), { status:401 });
  // r515: never leave a "Sending…" button forever — after 90 s give up and say it was NOT sent (live 12/17: a send hung).
  var ac = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var t = ac ? setTimeout(function(){ try { ac.abort(); } catch(e){} }, 90000) : null;
  try {
    return await fetch(SUPABASE_URL + '/functions/v1/send-mail?purpose=' + encodeURIComponent(purpose) + (quoteId ? '&quote=' + encodeURIComponent(quoteId) : ''), {
      method:'POST', headers:{ Authorization:'Bearer ' + ses.access_token, apikey: (typeof SUPABASE_KEY!=='undefined' ? SUPABASE_KEY : '') }, body: fd, signal: ac ? ac.signal : undefined });
  } catch(e){
    var timedOut = e && e.name === 'AbortError';
    return new Response(JSON.stringify({ message: timedOut ? 'No answer from the mail service after 90 seconds — NOT sent. Try again.' : ('Could not reach the mail service — NOT sent (' + ((e && e.message) || e) + ')') }), { status: timedOut ? 504 : 503 });
  } finally { if (t) clearTimeout(t); }
}
async function smsSend(toPhone, message, purpose){
  try {
    var ses = (typeof _sb !== 'undefined' && _sb) ? (await _sb.auth.getSession()).data.session : null;
    if (!ses) return { ok:false, message:'Sign in again' };
    var r = await fetch(SUPABASE_URL + '/functions/v1/send-sms', { method:'POST',
      headers:{ Authorization:'Bearer ' + ses.access_token, apikey:(typeof SUPABASE_KEY!=='undefined' ? SUPABASE_KEY : ''), 'Content-Type':'application/json' },
      body: JSON.stringify({ to: toPhone, message: message, purpose: purpose || 'sms_dispatch' }) });
    var j = await r.json().catch(function(){ return {}; });
    return { ok: !!(r.ok && j.ok), message: j.message || ('HTTP ' + r.status) };
  } catch(e){ return { ok:false, message: (e && e.message) || String(e) }; }
}
// Which sending keys are stored (true/false, never the value). Unknown (older database) → read the old setting.
var _sendKeyStatus = null;
async function refreshSendKeyStatus(){
  try {
    var r = await _sb.rpc('company_secret_status');
    if (r && !r.error && r.data) { _sendKeyStatus = r.data; return _sendKeyStatus; }
  } catch(e){}
  var s = (typeof DB !== 'undefined' && DB && DB.settings) ? DB.settings : {};
  _sendKeyStatus = { mgKey: !!s.mgKey, csKey: !!s.csKey, csUser: s.csUser || '', _old: true };
  return _sendKeyStatus;
}
function mailKeySet(){ return !_sendKeyStatus || _sendKeyStatus.mgKey !== false; }   // unknown → let the server decide
var SECRET_SETTING_KEYS = ['mgKey','csKey','csUser'];
function mailCfg(){
  var s = (typeof DB !== 'undefined' && DB && DB.settings) ? DB.settings : {};
  var domain = String(s.mgDomain || '').trim().toLowerCase() || _mailDomOf(s.mgFrom) || _mailDomOf(s.billingEmail) || _mailDomOf(s.cemail);
  var billing = _mailAddrOf(s.billingEmail) || _mailAddrOf(s.cemail) || '';
  var from = String(s.mgFrom || '').trim();
  if (!from && domain && billing && _mailDomOf(billing) === domain) {
    var nm = String(s.cabbr || s.cname || '').trim();
    from = (nm ? nm + ' Invoicing ' : '') + '<' + billing + '>';
  }
  return {
    domain: domain,
    from: from,
    fromAddr: _mailAddrOf(from),
    // Proposals go from the signed-in user when their address is on the domain; otherwise this (Settings → Proposals From),
    // else the default From. Kept separate because TCSS proposals fell back to a different mailbox than invoices.
    quoteAddr: (_mailDomOf(s.mgQuoteFrom) === domain && domain) ? _mailAddrOf(s.mgQuoteFrom) : _mailAddrOf(from),
    billing: billing,
    info: _mailAddrOf(s.cemail) || '',
    isCompanyAddress: function(a){ return !!domain && _mailDomOf(a) === domain; },
    missing: !domain ? 'Email sending is not set up — add the sending domain in Settings → Integrations → Email sending.'
            : (!from ? 'Email sending is not set up — add the From address in Settings → Integrations → Email sending.' : '')
  };
}

// (r314) BILLABLE LABOR ROUNDING — the ONE place that turns actual worked hours into billed hours, for
// every invoice path (WO "Invoice" button + the invoice editor's WO fill). Tenant config in
// Settings → Pricing Defaults (DB.settings.laborRounding = {on, inc, dir, min}); OFF by default.
//   inc = increment in minutes (15 | 30 | 60) · dir = 'up' (any started increment bills in full) | 'nearest'
//   min = minimum billable minutes per work order (0 | 30 | 60)
// Actual time is never changed (timesheets/payroll stay exact) — this only computes what is BILLED.
// Example (min 60, up 30): 43 min → 1.00 hr · 61 min → 1.50 hr · 75 min → 1.50 hr · 91 min → 2.00 hr.
function _laborRoundingCfg(){
  var s = (typeof DB !== 'undefined' && DB.settings) ? DB.settings : {};
  var r = s.laborRounding || {};
  var inc = parseInt(r.inc, 10); if ([15,30,60].indexOf(inc) < 0) inc = 30;
  var min = parseInt(r.min, 10); if ([0,30,60].indexOf(min) < 0) min = 0;
  return { on: !!r.on, inc: inc, dir: (r.dir === 'nearest' ? 'nearest' : 'up'), min: min };
}
function _billableLaborHours(actualHrs, cfg){
  var hrs = Number(actualHrs) || 0;
  if (hrs <= 0) return 0;
  var c = cfg || _laborRoundingCfg();
  if (!c.on) return Math.round(hrs * 100) / 100;
  var mins = hrs * 60;
  var units = mins / c.inc;
  // tolerance so float noise (e.g. 30.0000001 min) never bumps a whole increment
  var billedMins = (c.dir === 'nearest' ? Math.round(units) : Math.ceil(units - 1e-6)) * c.inc;
  if (billedMins < c.min) billedMins = c.min;
  if (billedMins < c.inc && c.dir === 'nearest' && mins > 0) billedMins = c.inc;   // never round real work to 0
  return Math.round((billedMins / 60) * 100) / 100;
}
// (r314) A customer's bill-to block from the customer record. `address` often holds the FULL line
// ("908 Albemarle Rd., Asheboro, NC, 27203") alongside separate city/state/zip — return the street only
// so the city line is never printed twice.
function _custBillTo(c){
  if (!c) return { name:'', email:'', addr:'', city:'', state:'', zip:'' };
  // r430: the account's own Bill To (where the bill goes) wins when it is set; fromBillTo tells callers it is not the site.
  var b = (c.billTo && typeof c.billTo === 'object' && (c.billTo.street || c.billTo.city || c.billTo.zip)) ? c.billTo : null;
  if (b) return { name: b.name || c.name || '', email: c.invoicingEmail || c.email || '', addr: String(b.street||'').trim(),
                  city: b.city || '', state: b.state || '', zip: b.zip || '', fromBillTo: true };
  var street = c.street || c.address || '';
  if (!c.street && c.city) {
    var i = street.toLowerCase().indexOf(', ' + String(c.city).toLowerCase());
    if (i > 0) street = street.slice(0, i);
  }
  return { name: c.name || '', email: c.invoicingEmail || c.email || '', addr: String(street).trim(),
           city: c.city || '', state: c.state || '', zip: c.zip || '' };
}
// r436: where ONE work order's bill goes — the WO's own Bill To ("Bill this job to someone else") when it has an
// address, else the customer's (_custBillTo). Every invoice made from a WO fills from this, so the rule lives here once.
function _woHasBillTo(wo){
  var b = wo && wo.billTo; return !!(b && typeof b === 'object' && (b.street || b.city || b.zip));
}
function _woBillTo(wo){
  var cust = wo && wo.customerId ? (((typeof DB!=='undefined' && DB.customers)||[]).find(function(c){ return c.id===wo.customerId; })) : null;
  if (_woHasBillTo(wo)) {
    var b = wo.billTo;
    return { name: b.name || (cust && cust.name) || wo.customerName || '',
             email: b.email || (cust && (cust.invoicingEmail || cust.email)) || '',
             addr: String(b.street||'').trim(), city: b.city || '', state: b.state || '', zip: b.zip || '',
             fromBillTo: true, fromWO: true };
  }
  return _custBillTo(cust);
}
window._laborRoundingCfg = _laborRoundingCfg; window._billableLaborHours = _billableLaborHours; window._custBillTo = _custBillTo;
window._woBillTo = _woBillTo; window._woHasBillTo = _woHasBillTo;

// In-app confirmation modal (styled, matches the app) — a Promise-based replacement
// for the native browser confirm(). Resolves true on the primary button, false on
// r687: put an in-app dialog above every open window, whatever z-index that window ended up with
function _dialogOnTop(el){
  try {
    var top = 100000;
    [].slice.call(document.querySelectorAll('.modal-overlay.open, .cm-modal')).forEach(function(o){
      if (o === el || getComputedStyle(o).display === 'none') return;
      var z = parseInt(getComputedStyle(o).zIndex, 10); if (!isNaN(z) && z >= top && z < 2000000) top = z + 10;
    });
    el.style.zIndex = String(top);
  } catch(e) {}
}
// Cancel / X / Esc / backdrop. Usage: if (!(await showConfirm('Message', {title, okLabel}))) return;
function showConfirm(message, opts) {
  opts = opts || {};
  return new Promise(function(resolve){
    var id = 'app-confirm-modal';
    var prev = document.getElementById(id); if (prev) prev.remove();
    var title      = opts.title      || 'Please confirm';
    var okLabel    = opts.okLabel    || 'OK';
    var cancelLabel= opts.cancelLabel|| 'Cancel';
    var noCancel   = opts.noCancel===true;   // r508: an information message with one OK button
    var okClass    = opts.danger ? 'btn-danger' : 'btn-primary';
    var safeMsg = String(message == null ? '' : message)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
    var html =
      '<div class="modal-overlay open" id="'+id+'" style="z-index:100000" data-no-backdrop-close="1">'+
        '<div class="modal-box" style="max-width:440px">'+
          '<div class="modal-head"><h3>'+escHtml(title)+'</h3>'+
            '<button class="btn-icon" data-ac="cancel" aria-label="Close">&#x2715;</button></div>'+
          '<div class="modal-body">'+
            '<div class="app-dlg-msg" style="font-size:14px;color:#334155;line-height:1.5">'+safeMsg+'</div>'+
            '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:22px">'+
              (noCancel ? '' : '<button class="btn btn-outline" data-ac="cancel">'+escHtml(cancelLabel)+'</button>')+
              '<button class="btn '+okClass+'" data-ac="ok">'+escHtml(okLabel)+'</button>'+
            '</div>'+
          '</div>'+
        '</div>'+
      '</div>';
    document.body.insertAdjacentHTML('beforeend', html);
    var el = document.getElementById(id);
    if (el && typeof _dialogOnTop === 'function') _dialogOnTop(el);   // r687
    var settled = false;
    function done(v){ if (settled) return; settled = true; document.removeEventListener('keydown', onKey, true); if (el) el.remove(); resolve(v); }
    function onKey(e){ if (e.key === 'Escape') { e.stopPropagation(); done(false); } else if (e.key === 'Enter') { e.stopPropagation(); done(true); } }
    if (el) {
      el.addEventListener('click', function(e){
        var b = e.target.closest ? e.target.closest('[data-ac]') : null;
        if (b) { done(b.getAttribute('data-ac') === 'ok'); }
      });
      document.addEventListener('keydown', onKey, true);
      setTimeout(function(){ var ok = el.querySelector('[data-ac="ok"]'); if (ok) ok.focus(); }, 40);
    } else { resolve(false); }
  });
}

// Convert rich-text/HTML (from the WO & quote editors) into clean plain text for
// list/summary previews. Strips tags, turns block breaks into spaces, decodes the
// common entities, and collapses whitespace. Use this — NOT escHtml — whenever a
// stored description/notes field is shown as a short text preview.
function stripHtmlToText(s) {
  if (!s) return '';
  return String(s)
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*>/gi, ' ')  // block ends -> space
    .replace(/<[^>]*>/g, '')                                       // drop remaining tags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}


// =============================================
// V5 PHASE 1: EQUIPMENT RENTAL FUNCTIONS
// =============================================
function addEquipRow() {
  equipmentRows.push({ _id: eqSeq++, type: EQUIPMENT_TYPES[0].id, days: 1, dailyRate: EQUIPMENT_TYPES[0].daily, notes: '' });
  renderEquipRows();
  calcTotals();
}
function delEquipRow(id) {
  equipmentRows = equipmentRows.filter(function(r){ return r._id != id; });
  renderEquipRows();
  calcTotals();
}
function renderEquipRows() {
  const cont = document.getElementById('eq-rows');
  if (!cont) return;
  if (equipmentRows.length === 0) {
    cont.innerHTML = '<div style="font-size:12px;color:#90a4ae;padding:4px 0">No equipment added. Click below to add lifts or rentals.</div>';
    updateEquipTotal();
    return;
  }
  cont.innerHTML = equipmentRows.map(function(row) {
    const typeOpts = EQUIPMENT_TYPES.map(function(t){
      return '<option value="'+t.id+'"'+(row.type===t.id?' selected':'')+'>'+escHtml(t.name)+'</option>';
    }).join('');
    return '<div class="eq-row" data-eqid="'+row._id+'" style="margin-bottom:8px">' +
      '<div><label>Equipment Type</label><select data-eqfield="type" data-eqid="'+row._id+'">'+typeOpts+'</select></div>' +
      '<div><label>Days</label><input type="number" min="1" value="'+row.days+'" data-eqfield="days" data-eqid="'+row._id+'" style="width:70px"></div>' +
      '<div><label>Daily Rate ($)</label><input type="number" min="0" value="'+row.dailyRate+'" data-eqfield="dailyRate" data-eqid="'+row._id+'" style="width:90px"></div>' +
      '<div><button class="btn btn-danger btn-sm" data-action="delEquipRow" data-id="'+row._id+'" style="margin-top:16px">×</button></div>' +
    '</div>';
  }).join('');
  updateEquipTotal();
}
// r108: one-time Delivery & Pickup charge for the equipment (drop-off + pick-up).
function getEquipDelivery() {
  var el = document.getElementById('eq-delivery');
  return el ? (parseFloat(el.value)||0) : 0;
}
// r108: live handler for the Delivery & Pickup input — keep the equipment total + quote total in sync.
function onEquipDeliveryInput() {
  updateEquipTotal();
  calcTotals();
}
function updateEquipTotal() {
  var total = getEquipmentCost();   // r108: rentals + delivery & pickup
  const el = document.getElementById('eq-total');
  if (el) el.textContent = fmt(total);
  return total;
}
function getEquipmentCost() {
  var rentals = equipmentRows.reduce(function(s, r){ return s + (parseFloat(r.days)||0) * (parseFloat(r.dailyRate)||0); }, 0);
  return rentals + getEquipDelivery();   // r108: delivery & pickup is part of equipment cost → flows into the quote total
}
function checkEquipWarn(equipCost, totalSell) {
  const warn = document.getElementById('eq-warn');
  if (!warn) return;
  if (totalSell > 0 && equipCost / totalSell > 0.15) {
    warn.classList.add('visible');
  } else {
    warn.classList.remove('visible');
  }
}

// =============================================
// V5 PHASE 1: PERMIT COMPLIANCE FUNCTIONS
// =============================================
function updatePermitStatus() {
  const lv    = document.getElementById('permit-lv');
  const elec  = document.getElementById('permit-elec');
  const other = document.getElementById('permit-other');
  const none  = document.getElementById('permit-none');
  const badge = document.getElementById('permit-status-badge');
  const otherDesc = document.getElementById('permit-other-desc');
  if (!badge) return;

  // "No Permit Required" is mutually exclusive with specific permits
  if (none && none.checked) {
    if (lv)    lv.checked = false;
    if (elec)  elec.checked = false;
    if (other) other.checked = false;
    if (otherDesc) otherDesc.style.display = 'none';
    badge.className = 'permit-status permit-ok';
    badge.textContent = '✓ No permit required — confirmed for this job';
    return;
  }

  // Checking a specific permit unchecks "none"
  const anySpecific = (lv && lv.checked) || (elec && elec.checked) || (other && other.checked);
  if (anySpecific && none) none.checked = false;

  if (other && otherDesc) {
    otherDesc.style.display = other.checked ? 'block' : 'none';
  }

  if (anySpecific) {
    const parts = [];
    if (lv && lv.checked)    parts.push('Low Voltage');
    if (elec && elec.checked) parts.push('Electrical');
    if (other && other.checked) parts.push('Other');
    badge.className = 'permit-status permit-ok';
    badge.textContent = '✓ Permits identified: ' + parts.join(', ');
  } else {
    badge.className = 'permit-status permit-pending';
    badge.textContent = '⚠️ No permits selected — verify requirements before sending quote';
  }
}
function getPermitData() {
  return {
    lv:       !!(document.getElementById('permit-lv')   && document.getElementById('permit-lv').checked),
    elec:     !!(document.getElementById('permit-elec') && document.getElementById('permit-elec').checked),
    other:    !!(document.getElementById('permit-other')&& document.getElementById('permit-other').checked),
    none:     !!(document.getElementById('permit-none') && document.getElementById('permit-none').checked),
    otherText: (document.getElementById('permit-other-text')||{}).value || '',
    coord:     (document.getElementById('permit-coord')||{}).value || ''
  };
}
function loadPermitData(p) {
  if (!p) return;
  function sc(id, v) { const el = document.getElementById(id); if(el) el.checked = !!v; }
  function sv(id, v) { const el = document.getElementById(id); if(el) el.value = v||''; }
  sc('permit-lv', p.lv); sc('permit-elec', p.elec); sc('permit-other', p.other); sc('permit-none', p.none);
  sv('permit-other-text', p.otherText); sv('permit-coord', p.coord);
  updatePermitStatus();
}

// =============================================
// MARGIN FLOOR FUNCTIONS — dynamic, editable
// =============================================

// Default floors as array — used when DB.marginFloors is empty or legacy object
var MF_DEFAULT_LIST = [
  { jobType:'New Construction', floor:35, notes:'Standard residential/commercial builds' },
  { jobType:'Remodel',          floor:40, notes:'Higher floor — unknown conditions add risk' },
  { jobType:'Service Call',     floor:50, notes:'High margin — small ticket, high overhead' },
  { jobType:'Upgrade',          floor:38, notes:'Existing system additions' },
  { jobType:'Addition',         floor:36, notes:'Project expansions' }
];

function _getMFList() {
  // Support both old object format and new array format
  var mf = DB.marginFloors;
  if (!mf) return MF_DEFAULT_LIST.map(function(x){ return Object.assign({},x); });
  if (Array.isArray(mf)) return mf;
  // Migrate old object format to array
  var arr = MF_DEFAULT_LIST.map(function(def) {
    return { jobType:def.jobType, floor: mf[def.jobType]!==undefined ? parseFloat(mf[def.jobType]) : def.floor, notes:def.notes };
  });
  // Add any extra keys not in defaults
  Object.keys(mf).forEach(function(k) {
    if (!arr.find(function(x){ return x.jobType===k; })) {
      var _f=parseFloat(mf[k]); arr.push({ jobType:k, floor:!isNaN(_f)?_f:35, notes:'' });
    }
  });
  return arr;
}

// r704 (Joe + Eric 12/30: "38 or 40" on quotes while every floor was set to 30/50): a floor comes ONLY from the company's own
// list (Settings → Margin Floor Settings, table margin_floors). Before that list has reached this device (a new login, a new
// device, the first seconds after sign-in) there is no floor — never the old built-in 35/40/38/36 numbers (Remodel 40 and
// Upgrade 38 were exactly what showed up). The server still decides "below the floor" from margin_floors at send/approve time.
function marginFloorsReady() { return Array.isArray(DB.marginFloors) && DB.marginFloors.length > 0; }
function getMarginFloor(jobType) {
  if (!marginFloorsReady()) return null;
  var entry = DB.marginFloors.find(function(x){ return x && x.jobType===jobType; });
  if (!entry) return null;
  var f = parseFloat(entry.floor);
  return isNaN(f) ? null : f;
}

function checkMarginFloor(achievedMarginPct, jobType) {
  const floor = getMarginFloor(jobType);
  const badge = document.getElementById('mf-floor-badge');
  const approval = document.getElementById('mf-approval');
  if (!badge) return false;
  if (floor == null) { badge.style.display = 'none'; if (approval) approval.classList.remove('visible'); return false; }   // r704: no floor known yet
  badge.style.display = 'inline-block';
  const belowFloor = achievedMarginPct < floor - 0.005;   // r642: the same half-cent tolerance as the database (35.0% at a 35% floor is not below)
  if (belowFloor) {
    badge.className = 'margin-floor-badge mf-warn';
    badge.textContent = '⚠️ Below Floor: ' + pct(achievedMarginPct) + ' < ' + pct(floor) + ' (' + (jobType||'Job') + ')';
    if (approval) approval.classList.add('visible');
  } else {
    badge.className = 'margin-floor-badge mf-ok';
    badge.textContent = '✓ Margin Floor OK: ' + pct(achievedMarginPct) + ' ≥ ' + pct(floor) + ' (' + (jobType||'Job') + ')';
    if (approval) approval.classList.remove('visible');
  }
  return belowFloor;
}

// r401: typing edits a WORKING COPY (_mfDraft); Save Settings stores it, Discard drops it. Before r401 typing wrote straight
// into DB.marginFloors, so "Discard" could not undo it and any unrelated save could store an edit nobody saved.
var _mfDraft = null;
function _mfWork(){ if (!_mfDraft) _mfDraft = JSON.parse(JSON.stringify(_getMFList())); return _mfDraft; }
function mfDiscardDraft(){ _mfDraft = null; renderMarginFloorsEditor(); }
function renderMarginFloorsEditor() {
  var el = document.getElementById('ms-margin-floors-container');
  if (!el) return;
  var list = _mfDraft || _getMFList();

  var html =
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">'+
      '<div>'+
        '<div class="card-title" style="margin:0">🎯 Margin Floor Settings</div>'+
        '<p style="font-size:12px;color:#546e7a;margin:4px 0 0">Minimum acceptable margin per job type. Quotes below floor are flagged and require approval.</p>'+
      '</div>'+
      '<button class="btn btn-primary btn-sm" onclick="addMarginFloorRow()">+ Add Job Type</button>'+
    '</div>'+
    '<table style="width:100%;border-collapse:collapse;font-size:13px">'+
    '<thead><tr style="background:#f0f4f8">'+
      '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Job Type</th>'+
      '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase;width:130px">Min Margin %</th>'+
      '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Notes / Description</th>'+
      '<th style="width:40px"></th>'+
    '</tr></thead><tbody id="mf-tbody">';

  list.forEach(function(row, i) {
    html +=
      '<tr style="border-bottom:1px solid #f0f4f8" data-mf-idx="'+i+'">'+
        '<td style="padding:6px 8px">'+
          '<input value="'+escHtml(row.jobType||'')+'" onchange="mfUpdateRow('+i+',\'jobType\',this.value)" '+
          'style="width:100%;padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;font-weight:600;box-sizing:border-box">'+
        '</td>'+
        '<td style="padding:6px 8px;text-align:center">'+
          '<div style="display:flex;align-items:center;justify-content:center;gap:4px">'+
            '<input type="number" value="'+escHtml(String(row.floor!==undefined&&row.floor!==null?row.floor:35))+'" min="0" max="999" step="0.5" '+
            'onchange="mfUpdateRow('+i+',\'floor\',parseFloat(this.value))" '+
            'style="width:64px;padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;font-weight:700;text-align:center">'+
            '<span style="font-size:13px;color:#546e7a">%</span>'+
          '</div>'+
        '</td>'+
        '<td style="padding:6px 8px">'+
          '<input value="'+escHtml(row.notes||'')+'" placeholder="Optional description..." onchange="mfUpdateRow('+i+',\'notes\',this.value)" '+
          'style="width:100%;padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;color:#546e7a;box-sizing:border-box">'+
        '</td>'+
        '<td style="padding:6px 8px;text-align:center">'+
          '<button onclick="mfDeleteRow('+i+')" style="background:none;border:none;color:#c62828;font-size:16px;cursor:pointer;padding:0" title="Remove">×</button>'+
        '</td>'+
      '</tr>';
  });

  html += '</tbody></table>'+
    '<div style="margin-top:12px;display:flex;gap:10px;align-items:center">'+
      '<span style="font-size:12px;color:#78909c">Saved with <b>💾 Save Settings</b> (top or bottom of the page).</span>'+   // r401
      '<span id="mf-saved-note" style="font-size:12px;color:#2e7d32;display:none">✓ Saved!</span>'+
    '</div>';

  el.innerHTML = html;
}

function mfUpdateRow(idx, field, value) {
  var list = _mfWork();   // r401: the working copy, never DB.marginFloors
  if (list[idx]) {
    if (field === 'floor') {
      var fv = parseFloat(value);
      list[idx].floor = !isNaN(fv) ? fv : 35;
    } else {
      list[idx][field] = value;
    }
  }
  // r401: nothing is stored here — 💾 Save Settings stores the working copy
}

async function mfDeleteRow(idx) {
  var list = _mfWork();   // r401: removing a row stores right away (as before), with any typing in the table
  var name = list[idx] ? list[idx].jobType : 'this row';
  if (!(await showConfirm('Remove "'+name+'" floor? Any quotes using this job type will fall back to the default 35% floor.', { title:'Remove', okLabel:'Remove', danger:true }))) return;   // r370: in-app dialog
  list.splice(idx, 1);
  DB.marginFloors = list; _mfDraft = null;
  saveDB();
  // r217: propagate the delete to the cloud. Without this the push was upsert-only and the pull was
  // additive, so a deleted floor stayed in margin_floors and got re-added on the next sync ("came back").
  // Owner-only (RLS blocks others). Fire-and-forget; the push reconcile below is the backstop.
  if (name && name!=='this row' && typeof _sb!=='undefined' && _sb && typeof _currentUser==='object' && _currentUser && _currentUser.role==='owner') {
    try { _sb.from('margin_floors').delete().eq('job_type', name).then(function(r){ if(r&&r.error) console.warn('[MF delete]', r.error.message); }); } catch(e){ console.warn('[MF delete]', e&&e.message); }
  }
  renderMarginFloorsEditor();
  showToast('"'+name+'" removed','info');
}

function addMarginFloorRow() {
  if (typeof hasPermission==='function' && !hasPermission('settings.margin')) { showToast('You do not have permission to change margin floors','error'); return; }
  var list = _mfWork();   // r401: adding a row stores right away (as before), with any typing in the table
  list.push({ jobType:'New Job Type', floor:35, notes:'' });
  DB.marginFloors = list; _mfDraft = null;
  saveDB();
  renderMarginFloorsEditor();
  // Focus the new name input
  var rows = document.querySelectorAll('#mf-tbody tr');
  if (rows.length) {
    var lastInput = rows[rows.length-1].querySelector('input');
    if (lastInput) { lastInput.focus(); lastInput.select(); }
  }
}

function saveMarginFloors() {
  if (typeof hasPermission==='function' && !hasPermission('settings.margin')) { showToast('You do not have permission to change margin floors','error'); return; }
  // Read current values from DOM and save
  var list = _mfWork();   // r401: the working copy (typing) + the boxes on screen
  var rows = document.querySelectorAll('#mf-tbody tr[data-mf-idx]');
  rows.forEach(function(row) {
    var idx = parseInt(row.getAttribute('data-mf-idx'));
    var inputs = row.querySelectorAll('input');
    if (inputs[0] && list[idx]) list[idx].jobType = inputs[0].value.trim() || list[idx].jobType;
    if (inputs[1] && list[idx]) { var fv = parseFloat(inputs[1].value); list[idx].floor = (!isNaN(fv)) ? fv : 35; }
    if (inputs[2] && list[idx]) list[idx].notes   = inputs[2].value.trim();
  });
  DB.marginFloors = list; _mfDraft = null;
  saveDB();
  var note = document.getElementById('mf-saved-note');
  if (note) { note.style.display='inline'; setTimeout(function(){ note.style.display='none'; }, 2000); }
  showToast('Margin floors saved ✓','success',2000);
}

function loadMarginFloors() {
  // With the new dynamic renderer this is a no-op when on the quoting tab
  // Kept for backward compatibility with calls from loadSettings()
  renderMarginFloorsEditor();
}


// ============================================================
// AUDIT LOG SYSTEM
// ============================================================

// Central audit function — call this from anywhere
function auditLog(event, recordType, recordId, details) {
  if (!_currentUser) return;

  var entry = {
    id:          'al-' + Date.now() + '-' + Math.random().toString(36).slice(2,5),
    event:       event,
    recordType:  recordType,
    recordId:    recordId || null,
    actorId:     _currentUser.id,
    actorName:   _currentUser.full_name || _currentUser.email || 'Unknown',
    actorRole:   _currentUser.role || 'unknown',
    oldValue:    details && details.old !== undefined ? JSON.stringify(details.old) : null,
    newValue:    details && details.new !== undefined ? JSON.stringify(details.new) : null,
    note:        details && details.note ? details.note : null,
    ts:          new Date().toISOString(),
    // Track if this was done in View As mode
    viewAsMode:  typeof _viewAsActive !== 'undefined' && _viewAsActive,
    realActorName: typeof _realUser !== 'undefined' && _realUser ? _realUser.full_name : null
  };

  // Store locally
  if (!DB.auditLog) DB.auditLog = [];
  DB.auditLog.push(entry);

  // Keep local log trimmed to last 500 entries (full history in Supabase)
  if (DB.auditLog.length > 500) DB.auditLog = DB.auditLog.slice(-500);

  // Push to Supabase async — never blocks UI
  _pushAuditEntry(entry);

  return entry;
}

async function _pushAuditEntry(entry) {
  if (!_sb || !_currentUser) return;
  try {
    await _sb.from('probid_audit').insert({
      id:           entry.id,
      event:        entry.event,
      record_type:  entry.recordType,
      record_id:    entry.recordId,
      actor_id:     entry.actorId,
      actor_name:   entry.actorName,
      actor_role:   entry.actorRole,
      old_value:    entry.oldValue,
      new_value:    entry.newValue,
      note:         entry.note,
      view_as_mode: entry.viewAsMode,
      real_actor:   entry.realActorName,
      created_at:   entry.ts
    });
  } catch(e) {
    // Fail silently — audit log should never break the app
    console.warn('[Audit]', e.message);
  }
}

// Convenience wrappers for common events
// r432: work-order status changes are recorded BY THE DATABASE (trg_wo_status_history: who, from, to, when) — whatever
// device or path made the change, even offline saves that reach the cloud later. The app no longer writes its own copy
// (it was best-effort: lost when offline or when the insert failed, and missing for any path that skipped it).
function auditWOStatus(woId, woNumber, oldStatus, newStatus) { /* recorded by the database (r432) */ }

// r721: tech changes are recorded by the database (the work order's Techs box, before → after).
function auditWOTechAssigned(woId, woNumber, techName) { /* recorded by the database (r721) */ }
function auditWOTechUnassigned(woId, woNumber, techName) { /* recorded by the database (r721) */ }

function auditTimeEntry(action, entryId, techName, details) {
  auditLog('time_entry_' + action, 'time_entry', entryId, {
    note: techName + ': ' + (details||'')
  });
}

function auditPermChange(roleId, permKey, oldVal, newVal) {
  auditLog('role_permission_changed', 'settings', roleId, {
    old: oldVal, new: newVal,
    note: roleId + ' — ' + permKey + ': ' + (oldVal?'ON':'OFF') + ' → ' + (newVal?'ON':'OFF')
  });
}

// ============================================================
// AUDIT LOG RENDER
// ============================================================

// r721: the company-wide Audit Log screen. Reads straight from the server with the filters applied there (date range,
// record type, person, action, search), 200 lines at a time with "Load more", and downloads the filtered lines as CSV.
// Reading the whole log is office-only (audit.view, enforced by the database).
var _al = { rows:[], off:0, done:false, busy:false, seq:0 };
var AL_PAGE = 200;

function _alFilters(){
  var v = function(id){ var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
  return { type:v('al-filter-type'), actor:v('al-filter-actor'), action:v('al-filter-action'), from:v('al-filter-from'), to:v('al-filter-to'), q:v('al-filter-q') };
}

function _alQuery(f, cols){
  var q = _sb.from('probid_audit').select(cols || '*');
  if (f.type) {
    var also = (typeof AH_TYPES !== 'undefined' && AH_TYPES[f.type]) ? AH_TYPES[f.type].also : [];
    q = q.in('record_type', [f.type].concat(also));
  }
  if (f.actor) q = q.eq('actor_name', f.actor);
  if (f.action === 'created' || f.action === 'changed' || f.action === 'deleted' || f.action === 'restored') q = q.eq('event', f.action);
  else if (f.action === 'other') q = q.not('event', 'in', '(created,changed,deleted,restored)');
  if (f.from) q = q.gte('created_at', new Date(f.from + 'T00:00:00').toISOString());
  if (f.to)   { var t = new Date(f.to + 'T00:00:00'); t.setDate(t.getDate() + 1); q = q.lt('created_at', t.toISOString()); }
  if (f.q) {
    var s = f.q.replace(/[,()*%\\]/g, ' ').trim();
    if (s) q = q.or('record_label.ilike.*' + s + '*,note.ilike.*' + s + '*,record_id.eq.' + s);
  }
  return q.order('created_at', { ascending:false });
}

async function loadAuditLogFromCloud(more) {
  var el = document.getElementById('audit-log-content');
  // r432: reading the audit log is office-only (audit.view, enforced by the database) — say so instead of an empty list.
  if (el && typeof hasPermission === 'function' && !hasPermission('audit.view')) {
    el.innerHTML = '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">Viewing the audit log needs the “See Audit Log & Status History” permission (Settings → Permissions).</div>';
    return;
  }
  _alDefaults();
  if (!more) { _al.rows = []; _al.off = 0; _al.done = false; if (el) el.innerHTML = '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">Loading…</div>'; }
  if (!_sb || !_currentUser) { if (el) el.innerHTML = '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">The audit log needs a connection.</div>'; return; }
  var seq = ++_al.seq; _al.busy = true;
  try {
    var res = await _alQuery(_alFilters()).range(_al.off, _al.off + AL_PAGE - 1);
    if (seq !== _al.seq) return;          // a newer filter change won
    if (res.error) throw res.error;
    var got = res.data || [];
    _al.rows = _al.rows.concat(got); _al.off += got.length; _al.done = got.length < AL_PAGE;
  } catch(e) {
    if (seq !== _al.seq) return;
    if (el) el.innerHTML = '<div class="card" style="text-align:center;padding:40px;color:#c62828">Could not load the audit log: ' + escHtml((e && e.message) || String(e)) + '</div>';
    _al.busy = false; return;
  }
  _al.busy = false;
  renderAuditLog();
  // r723: records that have left this device (e.g. deleted work orders) — look their names up once, then redraw
  if (typeof ahFillLabels === 'function') { ahFillLabels(_al.rows).then(function(n){ if (n && seq === _al.seq) renderAuditLog(); }); }
}

function _alDefaults(){
  var fromEl = document.getElementById('al-filter-from'), toEl = document.getElementById('al-filter-to');
  if (fromEl && !fromEl.value) { var d = new Date(); d.setDate(d.getDate() - 7); fromEl.value = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
  if (toEl && !toEl.value) toEl.value = getTodayISO();
  var sel = document.getElementById('al-filter-actor');
  if (sel && sel.options.length <= 1) {
    var names = ['System'];
    (DB.team || []).forEach(function(t){ if (t && (t.name || t.full_name)) names.push(t.name || t.full_name); });
    names = names.filter(function(n, i){ return names.indexOf(n) === i; }).sort();
    names.forEach(function(n){ var o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); });
  }
}

// Filters changed → read again from the server.
function alFilterChanged(){ loadAuditLogFromCloud(false); }

function renderAuditLog() {
  var el = document.getElementById('audit-log-content');
  if (!el) return;
  var rows = _al.rows;
  if (!rows.length) { el.innerHTML = '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">No audit entries for the selected filters.</div>'; return; }
  var th = function(t){ return '<th style="padding:10px 14px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">' + t + '</th>'; };
  var html = '<div class="card" style="padding:0;overflow:auto"><table class="al-table" style="width:100%;border-collapse:collapse;font-size:13px">' +
    '<thead><tr class="al-head" style="background:#f0f4f8">' + th('When') + th('Who') + th('Record') + th('What changed') + '</tr></thead><tbody>';
  rows.forEach(function(r){
    var d = (typeof ahDescribe === 'function') ? ahDescribe(r) : { what:r.event, before:r.old_value, after:r.new_value };
    var tw = (typeof AH_TYPES !== 'undefined' && AH_TYPES[r.record_type]) ? AH_TYPES[r.record_type].word : String(r.record_type || '').replace(/_/g, ' ');
    var canOpen = typeof AH_TYPES !== 'undefined' && AH_TYPES[r.record_type] && r.record_id;
    var recName = (typeof ahRecordName === 'function') ? ahRecordName(r, rows) : (r.record_label || r.record_id || '');   // r723
    var rec = escHtml(recName);
    html += '<tr style="border-top:1px solid #eceff1;vertical-align:top">' +
      '<td style="padding:9px 14px;white-space:nowrap;color:#546e7a">' + escHtml(typeof ahWhen === 'function' ? ahWhen(r.created_at) : r.created_at) + '</td>' +
      '<td style="padding:9px 14px"><b>' + escHtml(r.actor_name || 'Unknown') + '</b>' + (r.view_as_mode && r.real_actor ? '<div style="font-size:11px;color:#90a4ae">really ' + escHtml(r.real_actor) + '</div>' : '') + '</td>' +
      '<td style="padding:9px 14px"><div style="font-size:11px;color:#90a4ae">' + escHtml(tw) + '</div>' +
        (canOpen ? '<a href="#" onclick="openRecordHistory(\'' + escHtml(r.record_type) + '\',\'' + escHtml(String(r.record_id).replace(/'/g, '')) + '\',\'' + escHtml(String(recName || '').replace(/'/g, '')) + '\');return false" style="color:#1565c0;font-weight:700">' + (rec || '(record)') + '</a>' : rec) + '</td>' +
      '<td style="padding:9px 14px;max-width:460px;word-break:break-word"><b>' + escHtml(d.what) + '</b>' +
        ((d.before || d.after) ? '<div class="al-change" style="font-size:12px;color:#546e7a;margin-top:2px">' + escHtml(d.before || '') + (d.before && d.after ? ' → ' : '') + escHtml(d.after || '') + '</div>' : '') + '</td>' +
    '</tr>';
  });
  html += '</tbody></table><div style="padding:10px 14px;font-size:12px;color:#90a4ae;border-top:1px solid #f0f4f8;display:flex;justify-content:space-between;align-items:center;gap:10px">' +
    '<span>' + rows.length.toLocaleString() + ' shown' + (_al.done ? ' — that is all for these filters' : '') + '</span>' +
    (_al.done ? '' : '<button class="btn btn-outline btn-sm" id="al-more" onclick="loadAuditLogFromCloud(true)">Load 200 more</button>') +
  '</div></div>';
  el.innerHTML = html;
}

// Download every line that matches the filters (not just what is on screen), up to 20,000.
async function alDownloadCSV(){
  if (!_sb) return;
  var f = _alFilters(), all = [], page = 1000;
  if (typeof showToast === 'function') showToast('Preparing the download…', 'info');
  try {
    for (var off = 0; off < 20000; off += page) {
      var res = await _alQuery(f).range(off, off + page - 1);
      if (res.error) throw res.error;
      all = all.concat(res.data || []);
      if (!res.data || res.data.length < page) break;
    }
  } catch(e) { if (typeof showToast === 'function') showToast('Download failed: ' + ((e && e.message) || e), 'error'); return; }
  var esc = function(v){ v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  var lines = [['Date and time','Who','Role','Record type','Record','Record id','What changed','Before','After','Note'].join(',')];
  all.forEach(function(r){
    var d = (typeof ahDescribe === 'function') ? ahDescribe(r) : { what:r.event, before:r.old_value, after:r.new_value };
    lines.push([new Date(r.created_at).toLocaleString(), r.actor_name, r.actor_role, r.record_type, (typeof ahRecordName === 'function') ? ahRecordName(r, all) : r.record_label, r.record_id, d.what, d.before, d.after, r.note].map(esc).join(','));
  });
  var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type:'text/csv;charset=utf-8' });
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'audit-log-' + (f.from || 'start') + '-to-' + (f.to || 'today') + '.csv';
  document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  if (typeof showToast === 'function') showToast(all.length.toLocaleString() + ' lines downloaded', 'success');
}

// Populate job type dropdown from dynamic margin floor list
function populateJTDropdown() {
  var sel = document.getElementById('qq-jt');
  if (!sel) return;
  var current = sel.value;
  var list = _getMFList();
  sel.innerHTML = list.map(function(row) {
    return '<option value="'+escHtml(row.jobType)+'"'+(row.jobType===current?' selected':'')+'>'+escHtml(row.jobType)+'</option>';
  }).join('');
  if (!sel.value && list.length) sel.value = list[0].jobType;
}

// ============================================================
// APP-WIDE BROWSER BACK BUTTON GUARD
// ============================================================
var _probidBackGuardInstalled = false;
var _probidAllowLeave         = false;
var _probidLeaveCallback      = null;

function probidInstallBackGuard() {
  // RETIRED (build aw): this used to TRAP the browser Back button — it pushed a
  // sentinel history state on load and cancelled every Back press with a re-push
  // + "Leave ProBid?" dialog. That is exactly what left staff unable to go back
  // to the previous screen. Client-side hash routing (see goPage/_syncHash and
  // the hashchange listener) now owns Back/Forward: each page is a real history
  // entry, so Back returns to the previous page. Unsaved-work protection is
  // preserved by the per-page dirty guards inside goPage() and by the
  // beforeunload handlers that still fire when the app is actually being closed.
  // Left as a no-op (rather than deleted) so the DOMContentLoaded caller and the
  // legacy probid* helpers below remain harmless.
  return;
}

function probidActuallyLeave() {
  _probidAllowLeave = true;
  history.back();
}

function probidShowBackDialog() {
  var wizOpen = document.getElementById('wt-wizard-modal') || document.getElementById('wt-abw-modal');
  if (wizOpen) {
    probidLeaveModal('Wizard in Progress',
      'Your progress is saved as a draft. Resume it next time you open the wizard.',
      'Stay in Wizard', 'Close Wizard',
      function(leave) { if (leave) wizOpen.remove(); });
    return;
  }
  var wtPage = document.getElementById('page-worktracking');
  var wtActive = wtPage && wtPage.classList.contains('active');
  if (wtActive && typeof WT !== 'undefined' && WT.proj && WT.view !== 'list') {
    probidLeaveModal('Where do you want to go?',
      'Use the app navigation buttons. The browser back button exits ProBid entirely.',
      '<- Back to Projects', 'Leave ProBid',
      function(leave) {
        if (!leave) {
          if (typeof wtRenderProjectList === 'function') {
            WT.view = 'list'; WT.proj = null; wtRenderProjectList();
          }
        } else { probidActuallyLeave(); }
      });
    return;
  }
  var qqPage  = document.getElementById('page-qq');
  var qqActive = qqPage && qqPage.classList.contains('active');
  if (qqActive && typeof _qqDirty !== 'undefined' && _qqDirty) {
    probidLeaveModal('Unsaved Quote Changes',
      'You have unsaved changes. Leaving now will lose them.',
      'Stay & Save', 'Leave Anyway',
      function(leave) { if (leave) probidActuallyLeave(); });
    return;
  }
  probidLeaveModal('Leave ProBid?', 'You are about to exit the ProBid application.',
    'Stay in ProBid', 'Leave ProBid',
    function(leave) { if (leave) probidActuallyLeave(); });
}

function probidLeaveModal(title, message, stayLabel, leaveLabel, callback) {
  var ex = document.getElementById('probid-leave-modal');
  if (ex) ex.remove();
  _probidLeaveCallback = callback;
  var el = document.createElement('div');
  el.id = 'probid-leave-modal';
  el.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;' +
    'background:rgba(13,27,42,.65);z-index:999999;display:flex;' +
    'align-items:center;justify-content:center;padding:20px;box-sizing:border-box';
  el.innerHTML =
    '<div style="background:#fff;border-radius:20px;max-width:440px;width:100%;' +
    'padding:36px 32px;box-shadow:0 32px 80px rgba(0,0,0,.3);text-align:center">' +
    '<div style="font-size:44px;margin-bottom:16px">&#9888;</div>' +
    '<div style="font-size:20px;font-weight:800;color:#0d1b2a;margin-bottom:10px">' + title + '</div>' +
    '<div style="font-size:14px;color:#546e7a;margin-bottom:30px;line-height:1.6">' + message + '</div>' +
    '<div style="display:flex;gap:12px">' +
    '<button id="plm-stay" style="flex:1;padding:14px;font-size:14px;font-weight:800;' +
    'background:#1565c0;color:#fff;border:none;border-radius:10px;cursor:pointer">' + stayLabel + '</button>' +
    '<button id="plm-leave" style="flex:1;padding:14px;font-size:14px;font-weight:700;' +
    'border:2px solid #e0e0e0;border-radius:10px;background:#fff;color:#546e7a;cursor:pointer">' + leaveLabel + '</button>' +
    '</div></div>';
  document.body.appendChild(el);
  el.querySelector('#plm-stay').addEventListener('click', function(){ probidLeaveChoice(false); });
  el.querySelector('#plm-leave').addEventListener('click', function(){ probidLeaveChoice(true); });
}

function probidLeaveChoice(leave) {
  var modal = document.getElementById('probid-leave-modal');
  if (modal) modal.remove();
  if (_probidLeaveCallback) { var cb=_probidLeaveCallback; _probidLeaveCallback=null; cb(leave); }
}

// Install on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', probidInstallBackGuard);
} else {
  probidInstallBackGuard();
}


// ============================================================
// SETTINGS DRAWER ENGINE — Final Design
// ============================================================
var _settingsDrawerModule = null;

// Module config: icon emoji, header subtitle, master settings tab + banner text
var _sdConfig = {
  quotes:     { icon:'📋', sub:'Quotes module',              masterTab:'quoting',      masterLabel:'Quoting & pricing settings',      masterSub:'Margin floors, terms, proposal defaults' },
  workorders: { icon:'🔨', sub:'Work orders module',         masterTab:'workorders',   masterLabel:'Work order statuses & types',      masterSub:'Custom statuses, service types, categories' },
  dispatch:   { icon:'🗂', sub:'Dispatch board',             masterTab:'integrations', masterLabel:'Company & integration settings',   masterSub:'ClickSend SMS credentials and config' },
  team:       { icon:'👷', sub:'Team module',                masterTab:'roles',        masterLabel:'Roles & permissions',              masterSub:'Access control for all modules and pages' },
  field:      { icon:'⏱', sub:'Field / time clock module',  masterTab:'company',      masterLabel:'Full geofence & payroll settings', masterSub:'Pay periods, overtime rules, holidays' },
  inventory:  { icon:'📦', sub:'Inventory module',           masterTab:'inventory',    masterLabel:'Inventory locations & alerts',     masterSub:'Locations, low-stock rules, categories' },
  recurring:  { icon:'🔄', sub:'Managed services module',   masterTab:'company',      masterLabel:'Company settings',                 masterSub:'Billing cycles, delivery defaults' },
  customers:  { icon:'👥', sub:'Customers module',           masterTab:'company',      masterLabel:'Company & defaults',               masterSub:'Payment terms, follow-up rules' }
};

function openSettingsDrawer(moduleKey) {
  _settingsDrawerModule = moduleKey;

  // Permission gate
  var role = typeof _currentUser !== 'undefined' && _currentUser ? _currentUser.role : null;
  if (role === 'helper_tech' || role === 'lead_tech') return;

  var cfg     = _sdConfig[moduleKey] || {};
  var titles  = { quotes:'Quotes settings', workorders:'Work orders settings', dispatch:'Dispatch settings', team:'Team settings', field:'Time clock settings', inventory:'Inventory settings', recurring:'Managed services settings', customers:'Customer settings' };

  // Update header
  var elIcon  = document.getElementById('sd-header-icon');
  var elTitle = document.getElementById('sd-header-title');
  var elSub   = document.getElementById('sd-header-sub');
  if (elIcon)  elIcon.textContent  = cfg.icon  || '⚙️';
  if (elTitle) elTitle.textContent = titles[moduleKey] || 'Settings';
  if (elSub)   elSub.textContent   = cfg.sub   || '';

  // Update master banner
  var elML = document.getElementById('sd-master-banner-label');
  var elMS = document.getElementById('sd-master-banner-sub');
  var elMI = document.getElementById('sd-master-banner-icon');
  if (elML) elML.textContent = cfg.masterLabel || 'Master settings';
  if (elMS) elMS.textContent = cfg.masterSub   || 'View all settings';
  if (elMI) elMI.textContent = cfg.icon || '⚙️';

  // Render body
  var body = document.getElementById('settings-drawer-body');
  if (body) body.innerHTML = _sdBuildBody(moduleKey);

  // Open
  var overlay = document.getElementById('settings-drawer-overlay');
  var drawer  = document.getElementById('settings-drawer');
  if (!drawer) return;
  overlay.style.display = 'block';
  requestAnimationFrame(function() {
    overlay.classList.add('open');
    drawer.classList.add('open');
  });

  // Escape to close
  document._sdKeyHandler = function(e) { if (e.key === 'Escape') closeSettingsDrawer(); };
  document.addEventListener('keydown', document._sdKeyHandler);
}

function closeSettingsDrawer() {
  var overlay = document.getElementById('settings-drawer-overlay');
  var drawer  = document.getElementById('settings-drawer');
  if (!drawer) return;
  overlay.classList.remove('open');
  drawer.classList.remove('open');
  setTimeout(function() { overlay.style.display = 'none'; }, 260);
  if (document._sdKeyHandler) {
    document.removeEventListener('keydown', document._sdKeyHandler);
    document._sdKeyHandler = null;
  }
}

function _sdGoMaster() {
  var cfg = _sdConfig[_settingsDrawerModule] || {};
  var tab = cfg.masterTab || 'company';
  closeSettingsDrawer();
  goPage('settings');
  setTimeout(function() { if (typeof switchMsTab === 'function') switchMsTab(tab); }, 200);
}

function saveSettingsDrawer() {
  if (!_settingsDrawerModule) return;
  var handlers = {
    quotes:     _saveDrawerQuotes,
    workorders: _saveDrawerWorkOrders,
    dispatch:   _saveDrawerDispatch,
    team:       _saveDrawerTeam,
    field:      _saveDrawerField,
    inventory:  _saveDrawerInventory,
    recurring:  _saveDrawerRecurring,
    customers:  _saveDrawerCustomers
  };
  if (handlers[_settingsDrawerModule]) handlers[_settingsDrawerModule]();
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function _sdGv(id)    { var el=document.getElementById(id); return el ? el.value : ''; }
function _sdCv(id)    { var el=document.getElementById(id); return el ? el.checked : false; }

function _sdSection(iconEmoji, title, rows) {
  return '<div class="sdrawer-section">' +
    '<div class="sdrawer-section-title">' + iconEmoji + ' ' + title + '</div>' +
    rows.join('') +
    '</div>';
}
function _sdRow(label, inputHtml) {
  return '<div class="sdrawer-row"><label>' + label + '</label>' + inputHtml + '</div>';
}
function _sdToggle(label, id, checked) {
  return '<div class="sdrawer-toggle-row"><label>' + label + '</label>' +
    '<input type="checkbox" id="' + id + '"' + (checked ? ' checked' : '') + '></div>';
}
function _sdInput(id, val, type, placeholder) {
  type = type || 'text';
  var v = (val !== undefined && val !== null) ? String(val).replace(/"/g,'&quot;') : '';
  var ph = placeholder ? ' placeholder="' + placeholder + '"' : '';
  return '<input type="' + type + '" id="' + id + '" value="' + v + '"' + ph + '>';
}
function _sdSelect(id, options, selected) {
  return '<select id="' + id + '">' +
    options.map(function(o) {
      return '<option value="' + o.v + '"' + (String(o.v) === String(selected) ? ' selected' : '') + '>' + o.l + '</option>';
    }).join('') +
    '</select>';
}

// r233: editable brand×class labor-rate grid for Settings → Quotes (the ONE place to set labor rates).
function _sdLaborGrid(){
  if (typeof ensureLaborModel==='function') ensureLaborModel();
  var lr = (DB.settings && DB.settings.laborRates) ? DB.settings.laborRates : (typeof DEFAULT_LABOR_RATES!=='undefined'?DEFAULT_LABOR_RATES:{});
  var classes = (DB.settings && Array.isArray(DB.settings.laborClasses) && DB.settings.laborClasses.length) ? DB.settings.laborClasses : ['Standard','Access control'];
  var rows = classes.map(function(cls){
    var idc = String(cls).replace(/[^a-z0-9]/gi,'');
    var t = (lr.TCSS && lr.TCSS[cls]!=null) ? lr.TCSS[cls] : '';
    var d = (lr.DCC  && lr.DCC[cls] !=null) ? lr.DCC[cls]  : '';
    var ca = String(cls).replace(/"/g,'&quot;');
    return '<tr><td style="padding:5px 4px;color:#37474f">'+escHtml(cls)+'</td>'
      + '<td style="padding:5px 4px;text-align:right"><input id="sd-lr-TCSS-'+idc+'" data-lr-brand="TCSS" data-lr-class="'+ca+'" type="number" min="0" step="1" value="'+t+'" style="width:72px;text-align:right"></td>'
      + '<td style="padding:5px 4px;text-align:right"><input id="sd-lr-DCC-'+idc+'" data-lr-brand="DCC" data-lr-class="'+ca+'" type="number" min="0" step="1" value="'+d+'" style="width:72px;text-align:right"></td></tr>';
  }).join('');
  return '<div class="sdrawer-row" style="display:block">'
    + '<div style="font-size:12px;color:#607d8b;margin-bottom:6px">The default labor rate for each brand &amp; class. A quote line starts from its class here; Access control is typically the same for both brands.</div>'
    + '<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>'
    + '<th style="text-align:left;padding:4px;color:#90a4ae;font-weight:600">Class</th>'
    + '<th style="text-align:right;padding:4px;color:#90a4ae;font-weight:600">TCSS $/hr</th>'
    + '<th style="text-align:right;padding:4px;color:#90a4ae;font-weight:600">DCC $/hr</th>'
    + '</tr></thead><tbody>'+rows+'</tbody></table></div>';
}

// ── Body builder ─────────────────────────────────────────────────────────────
function _sdBuildBody(moduleKey) {
  var s  = DB.settings  || {};
  var ws = DB.woSettings || {};

  switch (moduleKey) {

    case 'quotes':
      return _sdSection('💵', 'Labor rates (by brand & class)', [ _sdLaborGrid() ]) +
      _sdSection('📐', 'Defaults', [
        _sdRow('Target margin (%)',          _sdInput('sd-q-margin',  s.targetMargin  || 35,  'number')),
        _sdRow('Default tax rate (%)',       _sdInput('sd-q-tax',     s.taxRate       || 0,   'number')),
        _sdRow('Quote valid for (days)',     _sdInput('sd-q-valid',   s.validDays     || 30,  'number')),
        _sdRow('Default payment terms',      _sdInput('sd-q-terms',   s.payTerms      || 'Net 30')),
        _sdRow('Follow-up reminder (days)',  _sdInput('sd-q-followup',s.followupDays  || 7,   'number')),
        _sdRow('Per diem markup (%)',        _sdInput('sd-q-perdiem', s.perDiemMarkup !== undefined ? s.perDiemMarkup : 15, 'number')),
      ]) +
      _sdSection('🖥', 'Display', [
        _sdRow('Default sort order', _sdSelect('sd-q-sort', [
          {v:'num-desc', l:'Quote # — newest first'},
          {v:'num-asc',  l:'Quote # — oldest first'},
          {v:'dt-desc',  l:'Date — newest first'},
          {v:'dt-asc',   l:'Date — oldest first'},
        ], s.quoteDefaultSort || 'num-desc')),
      ]);

    case 'workorders':
      return _sdSection('💵', 'Default rates', [
        _sdRow('Default labor rate ($/hr)', _sdInput('sd-wo-labor', ws.defaultLaborRate || 125, 'number')),
        _sdRow('Default tax rate (%)',       _sdInput('sd-wo-tax',   ws.defaultTaxRate   || 0,   'number')),
      ]) +
      _sdSection('🔔', 'Notifications', [
        _sdToggle('Send SMS when tech is assigned', 'sd-wo-sms', s.woSmsOnAssign !== false),
        _sdToggle('Alert office when tech logs an expense', 'sd-wo-notif-expense', s.notifExpenseEnabled !== false),
      ]);

    case 'dispatch':
      return _sdSection('💬', 'SMS notifications', [
        _sdToggle('Send SMS when job is dispatched',    'sd-dp-sms',         s.dispatchSmsEnabled !== false),
        _sdToggle('Require confirmation before sending','sd-dp-sms-confirm', s.dispatchSmsConfirm !== false),
      ]) +
      _sdSection('🗂', 'Board defaults', [
        _sdRow('Default pool filter', _sdSelect('sd-dp-filter', [
          {v:'all',        l:'All work'},
          {v:'needs_tech', l:'⚠ Needs a tech'},
          {v:'scheduled',  l:'Scheduled'},
        ], s.dispatchDefaultFilter || 'all')),
      ]);

    case 'team':
      return _sdSection('💬', 'SMS notifications', [
        _sdToggle('SMS enabled for new members by default', 'sd-tm-sms-default', s.teamSmsDefault !== false),
      ]) +
      _sdSection('👤', 'New member defaults', [
        _sdRow('Default hourly rate ($/hr)', _sdInput('sd-tm-rate', s.teamDefaultRate || 65, 'number')),
        _sdRow('Default role', _sdSelect('sd-tm-role', [
          {v:'field',       l:'Field technician'},
          {v:'lead_tech',   l:'Lead technician'},
          {v:'helper_tech', l:'Helper'},
        ], s.teamDefaultRole || 'field')),
      ]);

    case 'field':
      return _sdSection('📍', 'Clock-in rules', [
        _sdRow('Location check', _sdSelect('sd-fi-geomode', [   // GPS step 1: same key as Settings → Field Operations
          {v:'off', l:'Off'}, {v:'flag', l:'Flag for review'}, {v:'block', l:'Block — must be at the site'},
        ], (typeof geoCfg==='function') ? geoCfg().mode : (s.geofenceEnforce?'block':'flag'))),
        _sdToggle('Auto-detect job site arrivals',         'sd-fi-autodetect', s.autoDetectArrivals),
        _sdRow('Clock-in reminder time', _sdInput('sd-fi-reminder', s.clockInReminderTime || '', 'time')),
      ]) +
      _sdSection('🏢', 'Office location', [
        _sdRow('Office address', _sdInput('sd-fi-addr', s.officeAddr || '', 'text', '123 Main St, Asheboro, NC')),
      ]);

    case 'inventory':
      return _sdSection('⚠️', 'Low stock alerts', [
        _sdToggle('Alert when item drops below minimum at checkout', 'sd-inv-warn', s.invLowStockWarn !== false),
        _sdToggle('Daily reminder if items are still below minimum',  'sd-inv-daily', s.invLowStockDaily !== false),
      ]) +
      _sdSection('📝', 'Notes', [
        _sdRow('Inventory notes (shown on checkout screen)',
          '<textarea id="sd-inv-notes" rows="3">' + (s.invNotes || '').replace(/</g,'&lt;') + '</textarea>'),
      ]);

    case 'recurring':
      return _sdSection('📆', 'Billing defaults', [
        _sdRow('Default billing cycle', _sdSelect('sd-rc-cycle', [
          {v:'monthly',   l:'Monthly'},
          {v:'quarterly', l:'Quarterly'},
          {v:'annually',  l:'Annually'},
        ], s.rcDefaultCycle || 'monthly')),
        _sdRow('Default delivery method', _sdSelect('sd-rc-delivery', [
          {v:'email',  l:'Email'},
          {v:'print',  l:'Print'},
          {v:'manual', l:'Manual'},
        ], s.rcDefaultDelivery || 'email')),
        _sdRow('Default billing day of month', _sdInput('sd-rc-day', s.rcDefaultBillingDay || 1, 'number')),
      ]) +
      _sdSection('🔄', 'Auto-renew', [
        _sdToggle('Auto-renew contracts by default', 'sd-rc-autorenew', s.rcAutoRenewDefault !== false),
      ]);

    case 'customers':
      return _sdSection('📋', 'Defaults', [
        _sdRow('Default payment terms',     _sdInput('sd-cu-terms',    s.payTerms     || 'Net 30')),
        _sdRow('Follow-up reminder (days)', _sdInput('sd-cu-followup', s.followupDays || 7, 'number')),
      ]);

    default:
      return '<div class="sdrawer-section" style="color:#90a4ae;font-size:13px">No settings available.</div>';
  }
}

// ── Save handlers ─────────────────────────────────────────────────────────────
function _saveDrawerQuotes() {
  // r233: save the brand×class labor-rate grid (the ONE company source), and keep DB.settings.laborRate
  // in sync with TCSS/Standard as the generic fallback older paths still read.
  (function(){
    if (typeof ensureLaborModel==='function') ensureLaborModel();
    var inputs = document.querySelectorAll('[data-lr-brand]');
    if (inputs && inputs.length){
      var tbl = JSON.parse(JSON.stringify(DB.settings.laborRates || {}));
      for (var i=0;i<inputs.length;i++){
        var el=inputs[i], b=el.getAttribute('data-lr-brand'), c=el.getAttribute('data-lr-class');
        var v=parseFloat(el.value); if (!b||!c||isNaN(v)) continue;
        if (!tbl[b]) tbl[b]={}; tbl[b][c]=v;
      }
      DB.settings.laborRates = tbl;
    }
  })();
  DB.settings = Object.assign({}, DB.settings, {
    laborRate:        (DB.settings.laborRates && DB.settings.laborRates.TCSS && DB.settings.laborRates.TCSS['Standard']!=null) ? DB.settings.laborRates.TCSS['Standard'] : (parseFloat(_sdGv('sd-q-labor'))||100),
    targetMargin:     parseFloat(_sdGv('sd-q-margin'))  || 35,
    taxRate:          parseFloat(_sdGv('sd-q-tax'))     || 0,
    validDays:        parseInt(_sdGv('sd-q-valid'))     || 30,
    payTerms:         _sdGv('sd-q-terms')               || 'Net 30',
    followupDays:     parseInt(_sdGv('sd-q-followup'))  || 7,
    perDiemMarkup:    parseFloat(_sdGv('sd-q-perdiem')) || 0,
    quoteDefaultSort: _sdGv('sd-q-sort')                || 'num-desc',
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('Quotes settings saved ✓','success'); closeSettingsDrawer();
}

function _saveDrawerWorkOrders() {
  if (!DB.woSettings) DB.woSettings = {};
  DB.woSettings.defaultLaborRate = parseFloat(_sdGv('sd-wo-labor')) || 125;
  DB.woSettings.defaultTaxRate   = parseFloat(_sdGv('sd-wo-tax'))   || 0;
  DB.settings = Object.assign({}, DB.settings, {
    woSmsOnAssign:       _sdCv('sd-wo-sms'),
    notifExpenseEnabled: _sdCv('sd-wo-notif-expense'),
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('Work orders settings saved ✓','success'); closeSettingsDrawer();
}

function _saveDrawerDispatch() {
  DB.settings = Object.assign({}, DB.settings, {
    dispatchSmsEnabled:    _sdCv('sd-dp-sms'),
    dispatchSmsConfirm:    _sdCv('sd-dp-sms-confirm'),
    dispatchDefaultFilter: _sdGv('sd-dp-filter') || 'all',
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('Dispatch settings saved ✓','success'); closeSettingsDrawer();
}

function _saveDrawerTeam() {
  DB.settings = Object.assign({}, DB.settings, {
    teamSmsDefault:  _sdCv('sd-tm-sms-default'),
    teamDefaultRate: parseFloat(_sdGv('sd-tm-rate')) || 65,
    teamDefaultRole: _sdGv('sd-tm-role') || 'field',
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('Team settings saved ✓','success'); closeSettingsDrawer();
}

function _saveDrawerField() {
  DB.settings = Object.assign({}, DB.settings, {
    geoMode:              _sdGv('sd-fi-geomode') || 'flag',             // GPS step 1
    geofenceEnforce:      (_sdGv('sd-fi-geomode') === 'block'),        // older key kept in step (Block = on)
    autoDetectArrivals:   _sdCv('sd-fi-autodetect'),
    clockInReminderTime:  _sdGv('sd-fi-reminder') || '',
    officeAddr:           _sdGv('sd-fi-addr')     || '',
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  // GPS step 5: same follow-up as Settings → Field Operations (saveFieldSettings) — a changed reminder time / location
  // check takes effect now, not after a reload (the two save paths behaved differently)
  try { if (typeof startClockInReminder==='function') startClockInReminder(); if (typeof startMorningDetection==='function') startMorningDetection(); } catch(_e){}
  showToast('Time clock settings saved ✓','success'); closeSettingsDrawer();
}

function _saveDrawerInventory() {
  DB.settings = Object.assign({}, DB.settings, {
    invLowStockWarn:  _sdCv('sd-inv-warn'),
    invLowStockDaily: _sdCv('sd-inv-daily'),
    invNotes:         _sdGv('sd-inv-notes') || '',
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('Inventory settings saved ✓','success'); closeSettingsDrawer();
}

function _saveDrawerRecurring() {
  DB.settings = Object.assign({}, DB.settings, {
    rcDefaultCycle:      _sdGv('sd-rc-cycle')    || 'monthly',
    rcDefaultDelivery:   _sdGv('sd-rc-delivery') || 'email',
    rcDefaultBillingDay: parseInt(_sdGv('sd-rc-day')) || 1,
    rcAutoRenewDefault:  _sdCv('sd-rc-autorenew'),
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('Managed services settings saved ✓','success'); closeSettingsDrawer();
}

function _saveDrawerCustomers() {
  DB.settings = Object.assign({}, DB.settings, {
    payTerms:     _sdGv('sd-cu-terms')              || 'Net 30',
    followupDays: parseInt(_sdGv('sd-cu-followup')) || 7,
  });
  saveDB(); if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('Customer settings saved ✓','success'); closeSettingsDrawer();
}

// ── formatTimeAgo ─────────────────────────────────────────────────────────────
// Returns a human-readable relative time string for a given timestamp.
// Used by the notification panel in worktracking.js.
function formatTimeAgo(timestamp) {
  if (!timestamp) return '';
  var now  = Date.now();
  var then = typeof timestamp === 'number' ? timestamp : new Date(timestamp).getTime();
  if (isNaN(then)) return '';
  var diff = Math.floor((now - then) / 1000); // seconds ago

  if (diff < 60)           return 'Just now';
  if (diff < 3600)         return Math.floor(diff / 60) + ' min ago';
  if (diff < 7200)         return '1 hr ago';
  if (diff < 86400)        return Math.floor(diff / 3600) + ' hrs ago';
  if (diff < 172800)       return 'Yesterday';
  if (diff < 604800)       return Math.floor(diff / 86400) + ' days ago';
  // Older than a week — show actual date
  return new Date(then).toLocaleDateString('en-US', { month:'short', day:'numeric' });
}

// ============================================================
// NOTIFICATION SETTINGS — Master Settings page save
// ============================================================
function saveNotificationSettings(btn) {
  var clockInEnabled = (document.getElementById('ms-notif-clockin-enabled')||{}).value;
  var clockInTime    = (document.getElementById('ms-notif-clockin-time')||{}).value || '07:00';
  var expenseEnabled = (document.getElementById('ms-notif-expense-enabled')||{}).value;
  var invEnabled     = (document.getElementById('ms-notif-inv-enabled')||{}).value;

  DB.settings = Object.assign({}, DB.settings, {
    notifClockInEnabled:  clockInEnabled !== '0',
    notifClockInTime:     clockInTime,
    notifExpenseEnabled:  expenseEnabled !== '0',
    invLowStockWarn:      invEnabled !== '0',
    invLowStockDaily:     invEnabled !== '0',
    // r274: quote approval/changes recipients now live in the notification_rules engine
    // (Settings → Notification Rules), not in these hardwired settings keys. The old keys are
    // left untouched in storage (dormant) — the edge function that read them is retired.
    // Escalation — read by the run_quote_escalations() pg_cron job via company_settings.settings_json.
    // Fail-safe defaults (on / 24h / 48h) so a signed job can never sit unattended; someone must opt OUT.
    escalationOn:         ((document.getElementById('ms-notif-escalation-enabled')||{}).value) !== '0',
    escalateFirstHours:   parseInt((document.getElementById('ms-notif-escalate-first')||{}).value,10) || 24,
    escalateManagerHours: parseInt((document.getElementById('ms-notif-escalate-mgr')||{}).value,10)  || 48,
    // Vehicle issue alerts (emailed via the notify-vehicle-issue edge function)
    vehIssueEmailEnabled: ((document.getElementById('ms-notif-vehissue-enabled')||{}).value) === '1',
    vehIssueEmailTo:      ((document.getElementById('ms-notif-vehissue-to')||{}).value||'').trim(),
    // r426: absence alerts moved to Notification Rules (trg_notif_absence). The old values are kept as they were (the seeded
    // rule copies the phone list once) — never blanked by a Settings save.
    absenceAlertEnabled:  !!((typeof DB!=='undefined' && DB.settings) || {}).absenceAlertEnabled,
    absenceAlertSmsTo:    String((((typeof DB!=='undefined' && DB.settings) || {}).absenceAlertSmsTo) || ''),
    // r426: urgent work-order alerts moved to Notification Rules (trg_notif_wo_urgent); old values kept, never blanked.
    urgentWOAlertEnabled: !!((typeof DB!=='undefined' && DB.settings) || {}).urgentWOAlertEnabled,
    urgentWOAlertSmsTo:   String((((typeof DB!=='undefined' && DB.settings) || {}).urgentWOAlertSmsTo) || ''),
  });
  saveDB();
  if (typeof _pushSettingsToSupabase === 'function') _pushSettingsToSupabase();
  showToast('Notification settings saved ✓', 'success');
  if (typeof flashSavedBtn === 'function') flashSavedBtn(btn);
}

// ============================================================
// NEW-USER ACCESS POLICY (per-company, stored in company_settings)
// joinPolicy: 'invite_only' (default) | 'open_request'
// This is a stored company policy. Enforcement of 'open_request'
// self-registration ships with the multi-company onboarding build;
// today the app is invite-only regardless (no public sign-up form).
// The pending-approval gate applies in BOTH modes — a new user never
// gets access until an owner activates them.
// ============================================================
function saveAccessPolicy(btn) {
  if (!(typeof _currentUser === 'object' && _currentUser && _currentUser.role === 'owner')) {
    showToast('Only an owner can change the access policy', 'error');
    return;
  }
  var sel = document.getElementById('ms-access-joinpolicy');
  var val = (sel && sel.value === 'open_request') ? 'open_request' : 'invite_only';
  DB.settings = Object.assign({}, DB.settings, { joinPolicy: val });
  saveDB();
  if (typeof _pushSettingsToSupabase === 'function') _pushSettingsToSupabase();
  showToast('Access policy saved ✓', 'success');
  if (typeof flashSavedBtn === 'function') flashSavedBtn(btn);
}
function loadAccessPolicy() {
  var sel = document.getElementById('ms-access-joinpolicy');
  if (!sel) return;
  var v = (DB.settings && DB.settings.joinPolicy) || 'invite_only';
  sel.value = (v === 'open_request') ? 'open_request' : 'invite_only';
}

// ============================================================
// SAVE CONFIRMATION — flash the clicked button to "✓ Saved"
// Unmistakable in-place feedback on top of the toast, so there's
// no doubt a save took. Reusable across settings save buttons.
// ============================================================
function flashSavedBtn(btn, label) {
  try {
    if (!btn || btn._savedFlashing) return;
    btn._savedFlashing = true;
    var orig = { html: btn.innerHTML, bg: btn.style.background, col: btn.style.color, bd: btn.style.borderColor };
    btn.innerHTML = label || '✓ Saved';
    btn.style.background = '#2e7d32';
    btn.style.color = '#fff';
    btn.style.borderColor = '#2e7d32';
    setTimeout(function () {
      btn.innerHTML = orig.html; btn.style.background = orig.bg;
      btn.style.color = orig.col; btn.style.borderColor = orig.bd;
      btn._savedFlashing = false;
    }, 1800);
  } catch (e) {}
}

// ============================================================
// APP LOCK / SESSION SECURITY (per-site, owner-only)
// Stored on DB.settings (synced via company_settings.settings_json):
//   secLockEnabled, secQuickLockMins, secIdleReloginDays, secAllowBiometric
// The lock behavior itself lives in js/applock.js.
// ============================================================
function saveSecuritySettings(btn) {
  if (!(typeof _currentUser === 'object' && _currentUser && _currentUser.role === 'owner')) {
    showToast('Only an owner can change App Lock settings', 'error');
    return;
  }
  var en  = (document.getElementById('ms-sec-enabled')   || {}).value === '1';
  var qm  = parseInt((document.getElementById('ms-sec-quickmins') || {}).value, 10);
  var dd  = parseInt((document.getElementById('ms-sec-idledays')  || {}).value, 10);
  var bio = (document.getElementById('ms-sec-biometric') || {}).value !== '0';
  if (!(qm > 0)) qm = 60;
  if (!(dd > 0)) dd = 7;
  DB.settings = Object.assign({}, DB.settings, {
    secLockEnabled: en, secQuickLockMins: qm, secIdleReloginDays: dd, secAllowBiometric: bio
  });
  saveDB();
  if (typeof _pushSettingsToSupabase === 'function') _pushSettingsToSupabase();
  showToast('App Lock settings saved ✓', 'success');
  flashSavedBtn(btn);
  // Apply immediately: if just enabled and this device has no PIN, offer setup.
  try { if (en && window.AppLock) { window.AppLock.markActive(); window.AppLock.maybeOfferPinSetup(); } } catch (e) {}
}
function loadSecuritySettings() {
  var s = DB.settings || {};
  var en  = document.getElementById('ms-sec-enabled');
  var qm  = document.getElementById('ms-sec-quickmins');
  var dd  = document.getElementById('ms-sec-idledays');
  var bio = document.getElementById('ms-sec-biometric');
  if (en)  en.value  = s.secLockEnabled === true ? '1' : '0';
  if (qm)  qm.value  = String((s.secQuickLockMins > 0) ? s.secQuickLockMins : 60);
  if (dd)  dd.value  = String((s.secIdleReloginDays > 0) ? s.secIdleReloginDays : 7);
  if (bio) bio.value = s.secAllowBiometric === false ? '0' : '1';
}

// Load notification settings into Master Settings page
function loadNotificationSettings() {
  var s = DB.settings || {};
  var clockInEl  = document.getElementById('ms-notif-clockin-enabled');
  var clockTime  = document.getElementById('ms-notif-clockin-time');
  var expenseEl  = document.getElementById('ms-notif-expense-enabled');
  var invEl      = document.getElementById('ms-notif-inv-enabled');
  if (clockInEl)  clockInEl.value  = s.notifClockInEnabled  !== false ? '1' : '0';
  if (clockTime)  clockTime.value  = s.notifClockInTime || '07:00';
  if (expenseEl)  expenseEl.value  = s.notifExpenseEnabled  !== false ? '1' : '0';
  if (invEl)      invEl.value      = (s.invLowStockWarn !== false)    ? '1' : '0';
  // r274: approval/changes recipient controls removed — managed in Notification Rules now.
  // Escalation controls — fail-safe defaults (on / 24h / 48h) when the keys are absent.
  var escEn = document.getElementById('ms-notif-escalation-enabled');
  var escF  = document.getElementById('ms-notif-escalate-first');
  var escM  = document.getElementById('ms-notif-escalate-mgr');
  if (escEn) escEn.value = (s.escalationOn !== false) ? '1' : '0';
  if (escF)  escF.value  = String(s.escalateFirstHours   || 24);
  if (escM)  escM.value  = String(s.escalateManagerHours || 48);
  var vIssEn = document.getElementById('ms-notif-vehissue-enabled');
  var vIssTo = document.getElementById('ms-notif-vehissue-to');
  if (vIssEn) vIssEn.value = s.vehIssueEmailEnabled ? '1' : '0';   // default OFF
  if (vIssTo) vIssTo.value = s.vehIssueEmailTo || '';
  var absEn = document.getElementById('ms-notif-absence-enabled');
  var absTo = document.getElementById('ms-notif-absence-sms-to');
  if (absEn) absEn.value = s.absenceAlertEnabled ? '1' : '0';      // default OFF
  if (absTo) absTo.value = s.absenceAlertSmsTo || '';
  var uwEn = document.getElementById('ms-notif-urgentwo-enabled');
  var uwTo = document.getElementById('ms-notif-urgentwo-sms-to');
  if (uwEn) uwEn.value = s.urgentWOAlertEnabled ? '1' : '0';       // default OFF
  if (uwTo) uwTo.value = s.urgentWOAlertSmsTo || '';
}

// ============================================================
// PROPOSAL RESPONSE ALERTS — recipient list editor
// Rows live directly in the DOM (#ms-notif-recips); saved into
// DB.settings.notifyRecipients [{name,email,phone,sendEmail,sendSms}].
// ============================================================
function _nEsc(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function _notifyRecipRow(r){
  r = r || {};
  var em = r.sendEmail !== false;   // email defaults on
  var sm = !!r.sendSms;             // text defaults off unless a phone was provided
  return '<div class="ms-recip-row" style="display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap">'
    + '<input class="ms-recip-name" placeholder="Name" value="'+_nEsc(r.name)+'" style="flex:1 1 110px;min-width:90px">'
    + '<input class="ms-recip-email" placeholder="email@company.com" value="'+_nEsc(r.email)+'" style="flex:1 1 160px;min-width:130px">'
    + '<input class="ms-recip-phone" placeholder="Cell #" value="'+_nEsc(r.phone)+'" style="flex:1 1 100px;min-width:90px">'
    + '<label style="display:flex;align-items:center;gap:4px;font-size:12px;font-weight:400;margin:0"><input type="checkbox" class="ms-recip-email-on"'+(em?' checked':'')+'> Email</label>'
    + '<label style="display:flex;align-items:center;gap:4px;font-size:12px;font-weight:400;margin:0"><input type="checkbox" class="ms-recip-sms-on"'+(sm?' checked':'')+'> Text</label>'
    + '<button type="button" onclick="removeNotifyRecip(this)" title="Remove" style="border:none;background:#f5f7fa;color:#c62828;border-radius:6px;width:28px;height:28px;cursor:pointer;font-size:15px;line-height:1">×</button>'
    + '</div>';
}
function _renderNotifyRecips(list){
  var box = document.getElementById('ms-notif-recips'); if (!box) return;
  list = list || [];
  box.innerHTML = list.map(_notifyRecipRow).join('');
}
function addNotifyRecip(prefill){
  var box = document.getElementById('ms-notif-recips'); if (!box) return;
  box.insertAdjacentHTML('beforeend', _notifyRecipRow(prefill || { name:'', email:'', phone:'', sendEmail:true, sendSms:false }));
}
function addNotifyRecipFromTeam(id){
  var picker = document.getElementById('ms-notif-team-pick');
  if (picker) picker.value = '';
  if (!id) return;
  var m = (DB.team || []).find(function(x){ return String(x.id) === String(id); });
  if (!m) return;
  addNotifyRecip({ name:m.name||'', email:m.email||'', phone:m.phone||'', sendEmail: !!(m.email), sendSms: !!(m.phone) });
}
function removeNotifyRecip(btn){
  var row = btn && btn.closest ? btn.closest('.ms-recip-row') : null;
  if (row) row.remove();
}
function _readNotifyRecips(){
  var out = [];
  var rows = document.querySelectorAll('#ms-notif-recips .ms-recip-row');
  rows.forEach(function(row){
    var name  = ((row.querySelector('.ms-recip-name')||{}).value  || '').trim();
    var email = ((row.querySelector('.ms-recip-email')||{}).value || '').trim();
    var phone = ((row.querySelector('.ms-recip-phone')||{}).value || '').trim();
    var em = !!((row.querySelector('.ms-recip-email-on')||{}).checked);
    var sm = !!((row.querySelector('.ms-recip-sms-on')||{}).checked);
    if (!email && !phone) return; // skip fully-empty rows
    out.push({ name:name, email:email, phone:phone, sendEmail:em, sendSms:sm });
  });
  return out;
}
function _fillNotifyTeamPicker(){
  var sel = document.getElementById('ms-notif-team-pick'); if (!sel) return;
  var team = (DB.team || []).slice().sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); });
  var html = '<option value="">+ Add from Team…</option>';
  team.forEach(function(m){
    if (!m || !m.name) return;
    html += '<option value="'+_nEsc(m.id)+'">'+_nEsc(m.name)+(m.phone?(' — '+_nEsc(m.phone)):'')+'</option>';
  });
  sel.innerHTML = html;
}

// ============================================================
// DAILY LOW STOCK CHECK
// Runs once per day on app load — fires notification if any
// items are still below minimum and invLowStockDaily is ON
// ============================================================
function _checkLowStockDaily() {
  if (DB.settings.invLowStockWarn === false) return;
  if (DB.settings.invLowStockDaily === false) return;

  // Only run once per calendar day
  var today = getTodayISO();
  var lastCheck = localStorage.getItem('tcss_inv_daily_check');
  if (lastCheck === today) return;
  localStorage.setItem('tcss_inv_daily_check', today);

  var lowItems = (DB.inventory||[]).filter(function(item) {
    return (item.minQty||0) > 0 && (item.qty||0) < item.minQty;
  });
  if (!lowItems.length) return;

  var isOffice = typeof _currentUser !== 'undefined' && _currentUser &&
    ['owner','manager','back_office'].includes(_currentUser.role);
  if (!isOffice) return;

  if (typeof addNotification === 'function') {
    var names = lowItems.slice(0,3).map(function(i){
      return i.name+' ('+i.qty+'/'+i.minQty+')';
    }).join(', ');
    var extra = lowItems.length > 3 ? ' +' + (lowItems.length-3) + ' more' : '';
    addNotification(
      'low_stock',
      '📦 Daily Stock Alert — '+lowItems.length+' item'+(lowItems.length>1?'s':'')+' below minimum',
      names + extra,
      'inventory'
    );
  }
}

// ============================================================
// CLOCK-IN ANOMALY CHECK
// Runs every 5 minutes — fires once at threshold time if a
// tech has a WO scheduled today but hasn't clocked in
// ============================================================
function _checkClockInAnomalies() {
  // r499: RETIRED. It decided who had clocked in from DB.clockLogs, which nothing has written for a long time, so it
  // reported every tech on a work order scheduled today, every workday (Dawn 12/16: Pretend Tech had clocked in at 7:02).
  // The office alert now comes from the server sweep (fn_clock_sweep → fn_notif_dispatch 'clocklate') and the dashboard's
  // Needs your attention list — one rule (fn_clock_not_in), and a late punch clears it.
  return;
  if (DB.settings.notifClockInEnabled === false) return;

  var isOffice = typeof _currentUser !== 'undefined' && _currentUser &&
    ['owner','manager','back_office'].includes(_currentUser.role);
  if (!isOffice) return;

  var now       = new Date();
  var today     = now.toISOString().split('T')[0];
  var threshold = DB.settings.notifClockInTime || '07:00';
  var parts     = threshold.split(':');
  var threshH   = parseInt(parts[0])||7;
  var threshM   = parseInt(parts[1])||0;

  // Only fire after threshold time
  if (now.getHours() < threshH || (now.getHours() === threshH && now.getMinutes() < threshM)) return;

  // Only fire once per day per threshold time
  var checkKey = 'tcss_clockin_check_' + today + '_' + threshold.replace(':','');
  if (localStorage.getItem(checkKey)) return;
  localStorage.setItem(checkKey, '1');

  // Find techs scheduled today
  var todayWOs = (DB.workOrders||[]).filter(function(wo) {
    return (wo.scheduledDate||'') === today && wo.assignedTechs && wo.assignedTechs.length;
  });
  if (!todayWOs.length) return;

  // Find who hasn't clocked in
  var clockedIn = (DB.clockLogs||[])
    .filter(function(l){ return (l.clockIn||'').startsWith(today); })
    .map(function(l){ return (l.techName||'').toLowerCase(); });

  var missing = [];
  todayWOs.forEach(function(wo) {
    (wo.assignedTechs||[]).forEach(function(t) {
      var name = typeof t === 'string' ? t : (t.name||'');
      if (!name) return;
      if (missing.indexOf(name) >= 0) return;
      if (clockedIn.indexOf(name.toLowerCase()) < 0) missing.push(name);
    });
  });

  if (!missing.length) return;

  if (typeof addNotification === 'function') {
    addNotification(
      'clockin_anomaly',
      '⏰ Not Clocked In — ' + missing.length + ' tech' + (missing.length > 1 ? 's' : ''),
      missing.slice(0,3).join(', ') + (missing.length > 3 ? ' +' + (missing.length-3) + ' more' : '') + ' scheduled today but not clocked in as of ' + threshold,
      'timeclock'
    );
  }
}

// ============================================================
// CLIENT APPROVAL CHECK
// Surfaces an in-app bell notification when a client has approved a proposal or requested
// changes from the approval link (the email side is handled server-side by the
// notify-quote-approval edge function). Fires once per event via a localStorage "seen" map;
// on the very first run it just records current state so old approvals aren't replayed.
// ============================================================
function _checkQuoteApprovals() {
  // r89 — DURABLE NOTIFICATIONS. Proposal approvals / change requests now post to the shared
  // wt_notifications bell feed server-side, the instant the customer acts, via the DB trigger
  // `trg_notify_office_bell_on_approval`. That feed is already pulled by wtLoadNotifications on
  // login + every 45s, shows on every office device, and persists read-state to the cloud — so an
  // approval can't be silently missed the way Q-2058 was. This old path was browser-local, keyed to
  // an ephemeral per-browser "seen" map, and suppressed on first run (how Q-2058 slipped by).
  // Neutralized to a no-op so it can never double-post or mask the durable feed; the schedulers that
  // still call it are harmless. (Durable feed = the single source now.)
  return;
}

// Vehicle registration / insurance expiration — shared helper.
// Returns {days, level, label} where level is 'expired' | 'soon' | null.
// days = whole days until expiry (negative if already past). thresholdDays default 30.
function _vehExpiryInfo(dateStr, thresholdDays) {
  if (!dateStr) return { days:null, level:null, label:'' };
  var thr = (thresholdDays!=null ? thresholdDays : ((DB.settings && DB.settings.vehExpiryDays) || 30));
  var d = new Date(dateStr + (String(dateStr).length<=10 ? 'T00:00:00' : ''));
  if (isNaN(d.getTime())) return { days:null, level:null, label:'' };
  var today = new Date(); today.setHours(0,0,0,0);
  var days = Math.round((d - today) / 86400000);
  if (days < 0)  return { days:days, level:'expired', label:'EXPIRED ' + Math.abs(days) + 'd ago' };
  if (days <= thr) return { days:days, level:'soon', label:(days===0?'expires today':'in ' + days + 'd') };
  return { days:days, level:null, label:'in ' + days + 'd' };
}

// Vehicle registration/insurance expiration alerts — office-only in-app bell notification.
// Fires once per vehicle+field+expiry-date via a localStorage seen-map (so a given
// expiration only notifies once, not every cycle). Mirrors _checkClockInAnomalies.
function _checkVehicleExpirations() {
  if (DB.settings && DB.settings.vehExpiryAlertsEnabled === false) return;
  var isOffice = typeof _currentUser !== 'undefined' && _currentUser &&
    ['owner','manager','back_office'].includes(_currentUser.role);
  if (!isOffice) return;
  var seen = {};
  try { seen = JSON.parse(localStorage.getItem('tcss_vehexp_seen') || '{}') || {}; } catch (e) { seen = {}; }
  var fields = [['registrationExpires','Registration'], ['insuranceExpires','Insurance']];
  var fired = 0;
  (DB.vehicles || []).forEach(function(v) {
    if (!v || v.deleted || v.isActive === false || (v.status||'').toLowerCase()==='sold') return;
    fields.forEach(function(f) {
      var dateStr = v[f[0]]; if (!dateStr) return;
      var info = _vehExpiryInfo(dateStr);
      if (info.level !== 'expired' && info.level !== 'soon') return;
      var key = v.id + '|' + f[0] + '|' + dateStr;   // date in key → re-alerts when the date is renewed
      if (seen[key]) return;
      seen[key] = 1; fired++;
      if (typeof addNotification === 'function') {
        var label = v.number || v.name || 'Vehicle';
        addNotification(
          'veh_expiry',
          (info.level==='expired'?'⛔ ':'📅 ') + f[1] + ' ' + (info.level==='expired'?'expired':'expiring') + ' — ' + label,
          f[1] + ' for ' + label + ' ' + info.label + ' (' + dateStr + ').',
          'vehicles'
        );
      }
    });
  });
  if (fired) { try { localStorage.setItem('tcss_vehexp_seen', JSON.stringify(seen)); } catch (e) {} }
}

// Start the clock-in anomaly check interval — runs every 5 min
function _startNotificationChecks() {
  // Vehicle registration/insurance expiration alerts — on load + every 6 hours
  setTimeout(_checkVehicleExpirations, 6000);
  setInterval(_checkVehicleExpirations, 6*60*60*1000);
  // Run daily low stock check on load
  setTimeout(_checkLowStockDaily, 3000);
  // Run clock-in anomaly check every 5 minutes
  setInterval(_checkClockInAnomalies, 300000);
  // Also check immediately on load (in case threshold already passed today)
  setTimeout(_checkClockInAnomalies, 5000);
  // Client approval / change-request alerts — on load + every 5 min
  setTimeout(_checkQuoteApprovals, 4000);
  setInterval(_checkQuoteApprovals, 300000);
}

// ============================================================
// INPUT NORMALIZATION — phone auto-format + email validation
// Central & app-wide via event delegation, so it also covers
// fields that are built on the fly (contact rows, WO fields, etc.).
// A field is treated as phone/email by: data-fmt override, input
// type (tel/email), or an id/name convention. Opt a field out with
// data-fmt="none".
// ============================================================
function _fmtFieldKind(el){
  if(!el || el.tagName!=='INPUT') return null;
  var t=(el.type||'text').toLowerCase();
  if(['checkbox','radio','file','button','submit','reset','range','color','date','datetime-local','month','week','time','number','hidden','password','search','url'].indexOf(t)>=0) return null;
  var f=(el.getAttribute('data-fmt')||'').toLowerCase();
  if(f==='none') return null;
  if(f==='phone'||f==='email') return f;
  if(t==='email') return 'email';
  if(t==='tel')   return 'phone';
  var id=(el.id||el.name||'').toLowerCase();
  if(!id) return null;
  if(/mail/.test(id) || /(^|[-_])em$/.test(id) || /(^|[-_])(ct|tm)em$/.test(id)) return 'email';
  if(/(phone|mobile|cell|fax)\d?$/.test(id) || /(^|[-_])tel\d?$/.test(id) || /ph\d?$/.test(id)) return 'phone';
  return null;
}

// Normalize a US phone to "(xxx) xxx-xxxx" (preserving a trailing extension).
// Leaves anything that isn't a recognizable 7/10/11-digit number untouched.
function formatPhone(raw){
  if(raw==null) return '';
  var s=(''+raw).trim();
  if(!s) return '';
  var ext='';
  var m=s.match(/(?:\s*(?:ext\.?|x|#)\s*(\d{1,6}))\s*$/i);
  var main=s;
  if(m){ ext=m[1]; main=s.slice(0,m.index); }
  var d=main.replace(/\D/g,'');
  if(d.length===11 && d.charAt(0)==='1') d=d.slice(1);
  var out;
  if(d.length===10)      out='('+d.slice(0,3)+') '+d.slice(3,6)+'-'+d.slice(6);
  else if(d.length===7)  out=d.slice(0,3)+'-'+d.slice(3);
  else return s; // not a standard US number — leave exactly as typed
  if(ext) out+=' ext '+ext;
  return out;
}

// Proper email: has local part, an @, a domain, and a >=2-letter ending (.com/.org/.biz...).
function isValidEmail(v){
  if(v==null) return false;
  return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test((''+v).trim());
}

// tiny local HTML escaper (avoid depending on escHtml load order)
function _fmtEsc(s){ return (''+s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }

// "Did you mean...?" — suggest a correction for near-certain typos ONLY.
// TLD list contains only NON-real endings (so we never nudge a legit .co/.io/.us).
// Domain list is common misspellings of the big providers. Returns a corrected
// address (valid + different from input) or null.
var _EML_TLD_FIX = { con:'com', cmo:'com', ocm:'com', vom:'com', xom:'com', dcom:'com', ccom:'com',
  comm:'com', coom:'com', clm:'com', cpm:'com', cim:'com', xcom:'com', kom:'com', c0m:'com', dom:'com',
  gom:'com', vcom:'com', ocom:'com', colm:'com', cok:'com', clom:'com', comn:'com', coml:'com', cpom:'com', cmom:'com',
  nte:'net', ner:'net', nett:'net', ent:'net', met:'net',
  ogr:'org', orgg:'org', rog:'org', orh:'org', ord:'org',
  bizz:'biz', bis:'biz' };
var _EML_DOMAIN_FIX = {
  'gmai.com':'gmail.com','gmial.com':'gmail.com','gmal.com':'gmail.com','gnail.com':'gmail.com',
  'gmaill.com':'gmail.com','gamil.com':'gmail.com','gmail.co':'gmail.com','gmail.cm':'gmail.com','gmil.com':'gmail.com',
  'hotmial.com':'hotmail.com','hotmai.com':'hotmail.com','hotmall.com':'hotmail.com','hotmil.com':'hotmail.com',
  'hotmail.co':'hotmail.com','hotmailcom':'hotmail.com',
  'yaho.com':'yahoo.com','yhaoo.com':'yahoo.com','yahooo.com':'yahoo.com','yaoo.com':'yahoo.com','yahoo.co':'yahoo.com',
  'outlok.com':'outlook.com','outloook.com':'outlook.com','outlook.co':'outlook.com','outlok.co':'outlook.com',
  'aol.co':'aol.com','iclod.com':'icloud.com','icloud.co':'icloud.com','comcast.net':'comcast.net' };
function _emailSuggestion(v){
  if(v==null) return null;
  var s=(''+v).trim();
  if(!s || s.indexOf('@')<0) return null;
  var cand=s.replace(/\s+/g,'').replace(/\.{2,}/g,'.').replace(/\.+$/,'');
  var at=cand.lastIndexOf('@');
  var local=cand.slice(0,at), domain=cand.slice(at+1).toLowerCase();
  if(!local || !domain) return null;
  if(_EML_DOMAIN_FIX[domain]) domain=_EML_DOMAIN_FIX[domain];
  else {
    var parts=domain.split('.');
    if(parts.length>=2){
      var tld=parts[parts.length-1];
      if(_EML_TLD_FIX[tld]){ parts[parts.length-1]=_EML_TLD_FIX[tld]; domain=parts.join('.'); }
    }
  }
  var out=(local+'@'+domain).toLowerCase();
  if(out!==s.toLowerCase() && isValidEmail(out)) return out;
  return null;
}

// Show/replace/remove the inline "Did you mean X?" prompt after an email field.
function _showEmailSuggestion(el, sug){
  if(!el) return;
  var next = el.nextElementSibling;
  var node = (next && next.classList && next.classList.contains('eml-suggest')) ? next : null;
  if(!sug || sug.toLowerCase()===(el.value||'').trim().toLowerCase()){ if(node) node.remove(); return; }
  if(!node){
    node=document.createElement('div'); node.className='eml-suggest';
    if(!el.parentNode) return;
    el.parentNode.insertBefore(node, el.nextSibling);
  }
  node._targetEl = el;
  node.innerHTML='Did you mean <button type="button" class="eml-suggest-btn" data-sugg="'+_fmtEsc(sug)+'">'+_fmtEsc(sug)+'</button>?';
}

// Format all phones + validate all emails inside a scope (id string or element).
// Returns the first invalid email input found, or null. Used by save guards.
function probidNormalizeScope(scope){
  var el = (typeof scope==='string') ? document.getElementById(scope) : scope;
  if(!el) return null;
  var inputs = el.querySelectorAll('input');
  var firstBad=null;
  for(var i=0;i<inputs.length;i++){
    var kind=_fmtFieldKind(inputs[i]);
    if(kind==='phone'){
      var f=formatPhone(inputs[i].value); if(f!==inputs[i].value) inputs[i].value=f;
    } else if(kind==='email'){
      var v=(inputs[i].value||'').trim(); inputs[i].value=v.toLowerCase();
      var invalid = v!=='' && !isValidEmail(inputs[i].value);
      var sug = _emailSuggestion(inputs[i].value);
      inputs[i].classList.toggle('field-invalid', invalid);
      _showEmailSuggestion(inputs[i], sug);
      if((invalid || sug) && !firstBad) firstBad=inputs[i];
    }
  }
  return firstBad;
}

// Convenience guard for savers: normalizes the scope; on a bad email, flags +
// toasts + focuses and returns false (caller should abort the save).
function probidCheckContactFields(scope){
  var bad = probidNormalizeScope(scope);
  if(bad){
    var sug=_emailSuggestion(bad.value);
    var msg = sug
      ? ('Double-check that email — did you mean '+sug+'?  Tap the suggestion under the field, or edit it.')
      : 'Please fix the email address — it needs an @ and a proper ending like .com';
    if(typeof showToast==='function') showToast(msg,'error',5000);
    try{ bad.focus(); }catch(_){}
    return false;
  }
  return true;
}

// Single email field guard (for inline/panel forms that aren't in a modal container).
function probidCheckEmailField(id){
  var el=document.getElementById(id); if(!el) return true;
  var v=(el.value||'').trim(); el.value=v.toLowerCase();
  var invalid = v!=='' && !isValidEmail(el.value);
  var sug = _emailSuggestion(el.value);
  if(invalid || sug){
    el.classList.toggle('field-invalid', invalid);
    _showEmailSuggestion(el, sug);
    var msg = sug ? ('Double-check that email — did you mean '+sug+'?  Tap the suggestion under the field, or edit it.')
                  : 'Please fix the email address — it needs an @ and a proper ending like .com';
    if(typeof showToast==='function') showToast(msg,'error',5000);
    try{ el.focus(); }catch(_){}
    return false;
  }
  el.classList.remove('field-invalid');
  return true;
}

function _wireInputFmt(){
  // Format phone / normalize + validate email when the field loses focus.
  document.addEventListener('focusout', function(e){
    var el=e.target, kind=_fmtFieldKind(el);
    if(!kind) return;
    if(kind==='phone'){
      var f=formatPhone(el.value); if(f!==el.value) el.value=f;
      el.classList.remove('field-invalid');
    } else {
      var v=(el.value||'').trim(); el.value=v.toLowerCase();
      el.classList.toggle('field-invalid', v!=='' && !isValidEmail(el.value));
      _showEmailSuggestion(el, _emailSuggestion(el.value));
    }
  }, true);
  // While typing an email: clear the red flag once it's valid, and drop any stale
  // suggestion (it's recomputed on blur).
  document.addEventListener('input', function(e){
    var el=e.target;
    if(_fmtFieldKind(el)!=='email') return;
    if(el.classList.contains('field-invalid') && isValidEmail((el.value||'').trim())) el.classList.remove('field-invalid');
    _showEmailSuggestion(el, null);
  }, true);
  // Apply a "Did you mean...?" suggestion when the user taps it.
  document.addEventListener('click', function(e){
    var b = (e.target && e.target.closest) ? e.target.closest('.eml-suggest-btn') : null;
    if(!b) return;
    e.preventDefault();
    var node=b.closest('.eml-suggest'); var el=node && node._targetEl;
    if(el){ el.value=(b.getAttribute('data-sugg')||'').toLowerCase(); el.classList.remove('field-invalid'); try{ el.focus(); }catch(_){} }
    if(node) node.remove();
  });
}
if(document.readyState!=='loading') _wireInputFmt();
else document.addEventListener('DOMContentLoaded', _wireInputFmt);

// ============================================================
// r358 — EMAIL ADDRESS BOOK + LOOKUP + SEND-TIME TYPO CHECK (one module for every send screen)
// Joe 2026-12-04: "when I send an email in quotes and want to cc someone, I have no lookup — I type it by hand".
// Measured 2026-12-04: Q-2044 went to lisal@tss.com (a REAL third-party domain — only an MX timeout kept it
// from a stranger) and an invoice to joek@tcss.clom. Both are well-formed, so the old syntax check passed them.
// The book is built ONLY from the tenant's own data (team, contacts, customers, vendors) — nothing hardwired.
// ============================================================
var _ebCache = { sig:'', list:[], domains:{} };
function _emailBook(){
  var D = (typeof DB !== 'undefined' && DB) ? DB : {};
  var sig = [(D.team||[]).length,(D.contacts||[]).length,(D.customers||[]).length,(D.vendors||[]).length].join('/');
  if (_ebCache.sig === sig && _ebCache.list.length) return _ebCache;
  var byEmail = {}, domains = {};
  function add(email, name, label){
    var e = String(email||'').trim().toLowerCase();
    if (!isValidEmail(e)) return;
    domains[e.slice(e.lastIndexOf('@')+1)] = (domains[e.slice(e.lastIndexOf('@')+1)]||0) + 1;
    if (byEmail[e]) return;
    byEmail[e] = { email:e, name:String(name||'').trim(), label:String(label||'').trim() };
  }
  (D.team||[]).forEach(function(t){ if (t && t.active !== false) add(t.email, t.name, 'Team'); });
  var custName = {}; (D.customers||[]).forEach(function(c){ if (c) custName[String(c.id)] = c.name || c.company || ''; });
  (D.contacts||[]).forEach(function(c){ if (c) add(c.email, c.name, c.company || custName[String(c.customerId)] || 'Contact'); });
  (D.customers||[]).forEach(function(c){ if (!c) return; add(c.invoicingEmail, c.invoicingContact || c.name, (c.name||'')+' · billing'); add(c.email, c.name, 'Customer'); });
  (D.vendors||[]).forEach(function(v){ if (v && v.active !== false) add(v.email, v.contact || v.name, (v.name||'')+' · vendor'); });
  _ebCache = { sig:sig, list:Object.keys(byEmail).map(function(k){ return byEmail[k]; }), domains:domains };
  return _ebCache;
}
// Ranked matches for what was typed (name, email or company). Team first, then starts-with, then contains.
function emailLookupMatches(q, limit){
  q = String(q||'').trim().toLowerCase(); limit = limit || 8;
  if (q.length < 2) return [];
  var out = [];
  _emailBook().list.forEach(function(r){
    var hay = [r.email, r.name.toLowerCase(), r.label.toLowerCase()];
    var score = -1;
    for (var i=0;i<hay.length;i++){ var p = hay[i].indexOf(q); if (p === 0 || (p > 0 && /[\s@.\-_]/.test(hay[i].charAt(p-1)))) { score = Math.max(score, 2); } else if (p > 0) score = Math.max(score, 1); }
    if (score < 0) return;
    if (r.label === 'Team') score += 0.5;
    out.push({ r:r, s:score });
  });
  out.sort(function(a,b){ return b.s - a.s || a.r.name.localeCompare(b.r.name); });
  return out.slice(0, limit).map(function(x){ return x.r; });
}
// True when a and b differ by exactly one insert / delete / substitute / adjacent swap.
function _oneEditApart(a, b){
  if (a === b) return false;
  var la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === lb){
    var d = []; for (var i=0;i<la;i++) if (a[i] !== b[i]) d.push(i);
    if (d.length === 1) return true;
    return d.length === 2 && d[1] === d[0]+1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]];
  }
  var s = la < lb ? a : b, l = la < lb ? b : a, j = 0, k = 0, skipped = false;
  while (j < s.length && k < l.length){ if (s[j] === l[k]) { j++; k++; } else { if (skipped) return false; skipped = true; k++; } }
  return true;
}
// "Did you mean" for a recipient: the provider/TLD typo list first, then a near miss of a domain this
// company actually emails (unknown domain one edit away from a known one, e.g. tss.com → tcss.com).
function recipientSuggestion(addr){
  var a = String(addr||'').trim().toLowerCase();
  if (!a || a.indexOf('@') < 0) return null;
  var fixed = (typeof _emailSuggestion === 'function') ? _emailSuggestion(a) : null;
  if (fixed) return fixed;
  var at = a.lastIndexOf('@'), local = a.slice(0, at), dom = a.slice(at+1);
  var known = _emailBook().domains;
  if (known[dom]) return null;
  if (dom.replace(/\./g,'').length < 5) return null;                  // too short to judge (x.co)
  var best = null, bestN = 0;
  Object.keys(known).forEach(function(k){ if (_oneEditApart(dom, k) && known[k] > bestN) { best = k; bestN = known[k]; } });
  return best ? (local + '@' + best) : null;
}
// Generic choice dialog (no native confirm()): buttons [{key,label,cls}] → resolves the key, or null on ✕/Esc.
// r367 — in-app replacement for prompt(): resolves the typed text, or null on Cancel/Esc. (Native dialogs freeze the page,
// can't be styled, and automation/test tools can't answer them — Addendum 2 rules 16/32.)
function showPrompt(title, message, opts){
  opts = opts || {};
  return new Promise(function(resolve){
    var id='app-prompt-modal', prev=document.getElementById(id); if(prev) prev.remove();
    function esc(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    var html='<div class="modal-overlay open" id="'+id+'" style="z-index:100000" data-no-backdrop-close="1"><div class="modal-box" style="max-width:460px">'+
      '<div class="modal-head"><h3>'+esc(title)+'</h3><button class="btn-icon" data-ac="cancel" aria-label="Close">&#x2715;</button></div>'+
      '<div class="modal-body"><div class="app-dlg-msg" style="font-size:14px;color:#334155;line-height:1.5;margin-bottom:10px">'+esc(message).replace(/\n/g,'<br>')+'</div>'+
      '<input id="app-prompt-input" type="text" value="'+esc(opts.value||'')+'" placeholder="'+esc(opts.placeholder||'')+'" style="width:100%;padding:8px 10px;border:1px solid #cfd8dc;border-radius:8px;font-size:14px">'+
      '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px"><button class="btn btn-outline" data-ac="cancel">Cancel</button><button class="btn btn-primary" data-ac="ok">'+esc(opts.okLabel||'OK')+'</button></div></div></div></div>';
    document.body.insertAdjacentHTML('beforeend', html);
    var el=document.getElementById(id), inp=document.getElementById('app-prompt-input'), done=false;
    if (el && typeof _dialogOnTop === 'function') _dialogOnTop(el);   // r687
    function fin(ok){ if(done) return; done=true; var v=inp?inp.value:''; document.removeEventListener('keydown',onKey,true); el.remove(); resolve(ok ? v : null); }
    function onKey(e){ if(e.key==='Escape'){ e.stopPropagation(); fin(false); } else if(e.key==='Enter'){ e.stopPropagation(); fin(true); } }
    el.addEventListener('click', function(e){ var b=e.target.closest?e.target.closest('[data-ac]'):null; if(b) fin(b.getAttribute('data-ac')==='ok'); });
    document.addEventListener('keydown', onKey, true);
    setTimeout(function(){ try{ inp.focus(); inp.select(); }catch(e){} }, 30);
  });
}
function showChoice(title, message, buttons){
  return new Promise(function(resolve){
    var id = 'app-choice-modal';
    var prev = document.getElementById(id); if (prev) prev.remove();
    var safe = String(message == null ? '' : message).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
    var btns = (buttons||[]).map(function(b){ return '<button class="btn '+(b.cls||'btn-outline')+'" data-ck="'+escHtml(b.key)+'">'+escHtml(b.label)+'</button>'; }).join('');
    document.body.insertAdjacentHTML('beforeend',
      '<div class="modal-overlay open" id="'+id+'" style="z-index:100001" data-no-backdrop-close="1"><div class="modal-box" style="max-width:520px">'+
      '<div class="modal-head"><h3>'+escHtml(title||'Please choose')+'</h3><button class="btn-icon" data-ck="" aria-label="Close">&#x2715;</button></div>'+
      '<div class="modal-body"><div class="app-dlg-msg" style="font-size:14px;color:#334155;line-height:1.55">'+safe+'</div>'+
      '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;margin-top:22px">'+btns+'</div></div></div></div>');
    var el = document.getElementById(id), settled = false;
    function done(v){ if (settled) return; settled = true; document.removeEventListener('keydown', onKey, true); if (el) el.remove(); resolve(v); }
    function onKey(e){ if (e.key === 'Escape') { e.stopPropagation(); done(null); } }
    el.addEventListener('click', function(e){ var b = e.target.closest ? e.target.closest('[data-ck]') : null; if (b) done(b.getAttribute('data-ck') || null); });
    document.addEventListener('keydown', onKey, true);
    setTimeout(function(){ var f = el.querySelector('.btn-primary'); if (f) f.focus(); }, 40);
  });
}
// Send-time check. Resolves {to, cc} (corrected or as typed) — or null when the user cancels.
async function confirmRecipients(toList, ccList, bccList){   // r461: BCC checked too (optional third list)
  toList = (toList||[]).slice(); ccList = (ccList||[]).slice(); bccList = (bccList||[]).slice();
  var hits = [];
  toList.concat(ccList, bccList).forEach(function(a){ var s = recipientSuggestion(a); if (s && s !== String(a).trim().toLowerCase()) hits.push({ from:a, to:s }); });
  if (!hits.length) return { to:toList, cc:ccList, bcc:bccList };
  var msg = (hits.length === 1 ? 'This address looks like a typo:' : 'These addresses look like typos:') + '\n\n' +
    hits.map(function(h){ return '• ' + h.from + '  →  did you mean ' + h.to + '?'; }).join('\n') +
    '\n\nA typo in the domain can send this to a stranger.';
  var k = await showChoice('Check the email address', msg, [
    { key:'cancel', label:'Cancel', cls:'btn-outline' },
    { key:'asis',   label:'Send as typed', cls:'btn-outline' },
    { key:'fix',    label:(hits.length === 1 ? 'Use the correction' : 'Use the corrections'), cls:'btn-primary' } ]);
  if (!k || k === 'cancel') return null;
  if (k === 'asis') return { to:toList, cc:ccList, bcc:bccList };
  var map = {}; hits.forEach(function(h){ map[h.from] = h.to; });
  var fix = function(a){ return map[a] || a; };
  return { to:toList.map(fix), cc:ccList.map(fix), bcc:bccList.map(fix) };
}
// Lookup dropdown for any comma-separated recipient box marked data-email-lookup.
var _elDrop = null, _elIdx = -1, _elFor = null;
function _elToken(el){ var v = el.value, cut = Math.max(v.lastIndexOf(','), v.lastIndexOf(';')); return { head: cut >= 0 ? v.slice(0, cut+1) : '', tok: (cut >= 0 ? v.slice(cut+1) : v).trim() }; }
function _elClose(){ if (_elDrop) _elDrop.remove(); _elDrop = null; _elIdx = -1; _elFor = null; }
function _elPick(el, email){
  var t = _elToken(el);
  el.value = (t.head ? t.head.replace(/\s*$/,' ') : '') + email + ', ';
  _elClose(); try { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } catch(_){}
  try { el.dispatchEvent(new Event('change', { bubbles:true })); } catch(_){}
}
function _elRender(el){
  var t = _elToken(el), list = emailLookupMatches(t.tok, 8);
  var already = el.value.toLowerCase();
  list = list.filter(function(r){ return already.indexOf(r.email + ',') < 0; });
  if (!list.length){ _elClose(); return; }
  if (!_elDrop){ _elDrop = document.createElement('div'); _elDrop.className = 'email-lookup-drop'; document.body.appendChild(_elDrop); }
  _elFor = el; _elIdx = Math.min(Math.max(_elIdx, 0), list.length-1);
  var r = el.getBoundingClientRect();
  var z = parseFloat(getComputedStyle(document.body).zoom) || 1;   // the Text Size setting zooms <body>; fixed coords are in zoomed px
  _elDrop.style.cssText = 'position:fixed;z-index:100002;left:'+(r.left/z)+'px;top:'+((r.bottom+2)/z)+'px;width:'+Math.max(r.width/z,280)+'px;max-height:300px;overflow:auto;background:#fff;border:1px solid #cfd8e3;border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,.18);font-size:13px';
  _elDrop.innerHTML = list.map(function(x, i){
    return '<div class="email-lookup-opt" data-em="'+escHtml(x.email)+'" style="padding:8px 11px;cursor:pointer;'+(i===_elIdx?'background:#e8f0fe;':'')+'border-bottom:1px solid #f1f5f9">'+
      '<div style="font-weight:600;color:#0f172a">'+escHtml(x.name || x.email)+(x.label?' <span style="font-weight:400;color:#64748b">· '+escHtml(x.label)+'</span>':'')+'</div>'+
      '<div style="color:#475569">'+escHtml(x.email)+'</div></div>';
  }).join('');
}
function _wireEmailLookup(){
  var isBox = function(el){ return el && el.matches && el.matches('input[data-email-lookup]'); };
  document.addEventListener('input', function(e){ if (isBox(e.target)) { _elIdx = 0; _elRender(e.target); } }, true);
  document.addEventListener('keydown', function(e){
    if (!_elDrop || e.target !== _elFor) return;
    var n = _elDrop.querySelectorAll('.email-lookup-opt').length;
    if (e.key === 'ArrowDown'){ e.preventDefault(); _elIdx = (_elIdx+1) % n; _elRender(e.target); }
    else if (e.key === 'ArrowUp'){ e.preventDefault(); _elIdx = (_elIdx-1+n) % n; _elRender(e.target); }
    else if (e.key === 'Enter' || e.key === 'Tab'){ var o = _elDrop.querySelectorAll('.email-lookup-opt')[_elIdx]; if (o){ e.preventDefault(); e.stopPropagation(); _elPick(e.target, o.getAttribute('data-em')); } }
    else if (e.key === 'Escape'){ e.stopPropagation(); _elClose(); }
  }, true);
  document.addEventListener('mousedown', function(e){
    var o = e.target.closest ? e.target.closest('.email-lookup-opt') : null;
    if (o && _elFor){ e.preventDefault(); _elPick(_elFor, o.getAttribute('data-em')); return; }
    if (_elDrop && !(e.target.closest && e.target.closest('.email-lookup-drop')) && e.target !== _elFor) _elClose();
  }, true);
  document.addEventListener('focusout', function(e){ if (e.target === _elFor) setTimeout(function(){ if (document.activeElement !== _elFor) _elClose(); }, 150); }, true);
  window.addEventListener('scroll', function(){ if (_elFor) _elRender(_elFor); }, true);
}
if(document.readyState!=='loading') _wireEmailLookup();
else document.addEventListener('DOMContentLoaded', _wireEmailLookup);
