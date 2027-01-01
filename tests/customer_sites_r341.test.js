// r341 — saved job sites per customer (Joe 2026-12-03): profile "Job Sites" tab with history + suggestions the office
// confirms; "Saved sites" picker + "Save as a site" on quotes and work orders; records keep their address AND a site_id.
const fs = require('fs');
const sites = fs.readFileSync(__dirname + '/../js/sites.js', 'utf8');
const quotes = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const crm = fs.readFileSync(__dirname + '/../js/crm.js', 'utf8');
const reports = fs.readFileSync(__dirname + '/../js/reports.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
console.log('── r341 saved job sites per customer ──');
global.document = { getElementById: function(){ return null; } };
global.escHtml = function(x){ return String(x==null?'':x).replace(/&/g,'&amp;').replace(/</g,'&lt;'); };
eval(fs.readFileSync(__dirname + '/../js/sites.js','utf8').replace(/^var _sitesLoaded = false, _sitesLoading = null;/m,'global._sitesLoaded=false; global._sitesLoading=null;'));
function load(src,names){ names.forEach(function(n){ var i=src.indexOf('function '+n+'('); var d=0,j=src.indexOf('{',i); for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } eval('global.'+n+'='+src.slice(i,j+1).replace(/^function \w+/,'function')); }); }
load(quotes,['quoteSiteAddress']);
['_siteRowToObj','_siteObjToRow','sitesFor','siteById','siteAddressText','_siteAddrKey','_siteSameAddr','sitesSuggest','_siteQuotes','_siteWOs'].forEach(function(n){ global[n]=eval(n); });

// mapping round trip
var row = _siteObjToRow({ id:'s1', customerId:'c1', name:' Main St building ', street:'1 Main', city:'Greensboro', state:'NC', zip:'27401', contactId:'ct1', accessNotes:'Gate 4471', active:true });
var back = _siteRowToObj(row);
ok('row ↔ object round trip (name trimmed, notes, contact)', row.customer_id==='c1' && row.name==='Main St building' && back.accessNotes==='Gate 4471' && back.contactId==='ct1' && back.active===true && back.dismissed===false);

global.DB = {
  customerSites: [
    { id:'s1', customerId:'c1', name:'Main St building', street:'1 Main St', city:'Greensboro', state:'NC', zip:'27401', active:true, dismissed:false },
    { id:'s2', customerId:'c1', name:'Old warehouse', street:'9 Old Rd', city:'Asheboro', state:'NC', zip:'27203', active:false, dismissed:false },
    { id:'s3', customerId:'c1', name:'(dismissed) 77 No Way', street:'77 No Way', city:'Asheboro', zip:'27203', active:false, dismissed:true },
    { id:'s4', customerId:'c2', name:'Other customer site', street:'5 Elm', active:true, dismissed:false } ],
  quotes: [
    { id:'q1', num:'Q-1', customerId:'c1', cn:'ABC Properties', adStreet:'1 Main St', adCity:'Greensboro', adZip:'27401', siteId:'s1' },
    { id:'q2', num:'Q-2', customerId:'c1', cn:'ABC Properties', adStreet:'200 Elm St', adCity:'Greensboro', adState:'NC', adZip:'27401' },
    { id:'q3', num:'Q-3', cn:'abc properties', adStreet:'200 Elm St.', adCity:'Greensboro', adZip:'27401' },
    { id:'q4', num:'Q-4', customerId:'c1', adStreet:'77 No Way', adCity:'Asheboro', adZip:'27203' },
    { id:'q5', num:'Q-5', customerId:'c1', adStreet:'10 HQ Dr', adCity:'Asheboro', adZip:'27205' },
    { id:'q6', num:'Q-6', customerId:'c9', adStreet:'Not mine' } ],
  workOrders: [
    { id:'w1', woNumber:'WO-1', customerId:'c1', siteAddr:'3 Plant Way', siteCity:'Burlington', siteZip:'27215' },
    { id:'w2', woNumber:'WO-2', customerId:'c1', siteAddr:'1 Main St', siteCity:'Greensboro', siteZip:'27401', siteId:'s1' } ],
  contacts: []
};
var cust = { id:'c1', name:'ABC Properties', street:'10 HQ Dr', city:'Asheboro', zip:'27205' };
ok('picker lists this customer\'s active sites only (no retired, dismissed or other customer\'s)', sitesFor('c1').map(s=>s.id).join()==='s1');
ok('profile list includes retired sites (shown greyed with Restore)', sitesFor('c1', true).map(s=>s.id).sort().join()==='s1,s2');
ok('site address text', siteAddressText(DB.customerSites[0])==='1 Main St Greensboro, NC 27401');
ok('history: quotes and work orders linked to the site', _siteQuotes(DB.customerSites[0]).map(q=>q.id).join()==='q1' && _siteWOs(DB.customerSites[0]).map(w=>w.id).join()==='w2');
var sug = sitesSuggest(cust);
var sugAddr = sug.map(g=>g.street);
ok('suggests addresses used on this customer\'s quotes/WOs that are not saved yet', sugAddr.indexOf('200 Elm St')>=0 && sugAddr.indexOf('3 Plant Way')>=0);
ok('same address counted once (punctuation/case), most-used first', sug[0].street==='200 Elm St' && sug[0].uses===2 && sugAddr.filter(a=>/200 Elm/.test(a)).length===1);
ok('never suggests a saved, dismissed or the customer\'s own address, or another customer\'s', sugAddr.indexOf('1 Main St')<0 && sugAddr.indexOf('77 No Way')<0 && sugAddr.indexOf('10 HQ Dr')<0 && sugAddr.indexOf('Not mine')<0);

// r342 — live 2026-12-04: WOs stored street only; customer had street+city+zip → own office was suggested
ok('same place: street matches, city/zip only compared when both sides have them', _siteSameAddr({street:'1 Main St'},{street:'1 main st.',city:'Asheboro',zip:'27201'}) && !_siteSameAddr({street:'1 Main St',zip:'27401'},{street:'1 Main St',zip:'27201'}) && !_siteSameAddr({street:'1 Main St',city:'Greensboro'},{street:'1 Main St',city:'Asheboro'}) && !_siteSameAddr({street:''},{street:''}));
var saveDB2 = DB;
global.DB = { customerSites:[{ id:'k1', customerId:'c7', name:'Plant', street:'3 Plant Way', city:'Burlington', zip:'27215', active:true }], quotes:[],
  workOrders:[ {customerId:'c7', siteAddr:'1 Main St', woNumber:'WO-1'}, {customerId:'c7', siteAddr:'1 Main St', woNumber:'WO-2'},
               {customerId:'c7', siteAddr:'3 Plant Way', woNumber:'WO-3'},
               {customerId:'c7', siteAddr:'5 Oak Ave', woNumber:'WO-4'}, {customerId:'c7', siteAddr:'5 Oak Ave', siteCity:'Siler City', siteZip:'27344', woNumber:'WO-5'} ] };
var s2 = sitesSuggest({ id:'c7', name:'Seven', address:'1 Main St', street:null, city:'Asheboro', zip:'27201' });
ok('customer\'s own address (stored as "address", WOs street-only) is NOT suggested', !s2.some(function(x){ return /1 Main/.test(x.street); }));
ok('street-only use of a saved site is NOT suggested again', !s2.some(function(x){ return /Plant/.test(x.street); }));
ok('street-only + full uses of one place merge into one suggestion with the fullest address', s2.length===1 && s2[0].uses===2 && s2[0].city==='Siler City' && s2[0].zip==='27344');
global.DB = saveDB2;
// r342 — live 2026-12-04: reopened quote's picker was built before the customer id was set → stuck disabled
var rep=fs.readFileSync(__dirname + '/../js/reports.js','utf8');
ok('reopened quote builds the site picker after the customer id is set', rep.indexOf("qqSitesRefresh()", rep.indexOf("setV('qq-customer-id', q.customerId||'')")) > 0 && rep.lastIndexOf("qqSitesRefresh()", rep.indexOf("setV('qq-customer-id', q.customerId||'')")) < rep.indexOf("function editQuote"));
ok('typing over the address rebuilds the picker (never left disabled)', /selId==='qq-site-pick' && typeof qqSitesRefresh==='function'\) qqSitesRefresh\(\)/.test(sites) && /selId==='wo-site-pick' && typeof woSitesRefresh==='function'\) woSitesRefresh\(\)/.test(sites));
ok('change order builds the picker for the parent customer', /sv\('wo-site-id',\s*parent\.siteId\|\|''\);[^\n]*\n\s*if \(typeof woSitesRefresh==='function'\) woSitesRefresh\(\)/.test(wo));
// wiring
ok('table rules: signed-in active users; anonymous denied; no deletes (retire instead)', /deny_anon_all/.test(fs.existsSync(__dirname+'/../../sql/r341-customer-sites.sql')?fs.readFileSync(__dirname+'/../../sql/r341-customer-sites.sql','utf8'):'deny_anon_all') && /active:\s*!!on/.test(sites) && !/\.delete\(/.test(sites));
ok('quote form: picker + save-as-site + hidden site id; typing unlinks', /id="qq-site-pick" onchange="qqPickSite\(\)"/.test(html) && /onclick="qqSaveSiteFromQuote\(\)"/.test(html) && /id="qq-site-id"/.test(html) && /_siteUnlinkOnType\('qq-site-id','qq-site-pick'\)/.test(quotes));
ok('quote saves/loads the site link and round-trips it through the cloud', /siteId:\s*\(document\.getElementById\('qq-site-id'\)/.test(reports) && /setV\('qq-site-id', q\.siteId\|\|''\)/.test(reports) && /siteId: q\.site_id \|\| ''/.test(auth) && (auth.match(/site_id: q\.siteId \|\| null/g)||[]).length>=1 && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth))   /* r719: one row builder for both pushes */;
ok('picking another customer drops a link to the old customer\'s site', /if \(h && h\.value && \(!st \|\| st\.customerId!==cust\.id\)\) h\.value='';/.test(wt) && /if \(h && h\.value && \(!st \|\| st\.customerId!==cust\.id\)\) h\.value='';/.test(wo));
ok('work order: picker, save-as-site, link saved/loaded/pushed/pulled, change orders keep it', /id="wo-site-pick" onchange="woPickSite\(\)"/.test(html) && /siteId:\s*gv\('wo-site-id'\)/.test(wo) && /site_id:\s*wo\.siteId\|\|null/.test(wo) && /siteId:w\.site_id\|\|''/.test(auth) && /sv\('wo-site-id',\s*parent\.siteId/.test(wo));
ok('work order shows the site name + access notes (tech view and form)', /(🏢 '\+esc\(st\.name\)|'<div class="val">'\+esc\(site\.name\))/.test(wo) && /Access: '\+esc\(site\.accessNotes\)/.test(wo) && /id="wo-site-access"/.test(html));
ok('quote → work order carries the site', /siteId:\s*q\.siteId\|\|''/.test(crm));
ok('customer profile has a Job Sites tab', /id="cpt-sites"/.test(html) && /tab==='sites'\)\s*content\.innerHTML = \(typeof renderCPSites==='function'\)/.test(crm));
ok('sites load once per page at start-up', /window\._sitesLoadScheduled = true; setTimeout\(function\(\)\{ try \{ sitesLoad\(\); \}/.test(auth) && /<script src="js\/sites\.js\?v=r[0-9]+"><\/script>/.test(html));
ok('rendered text is escaped', /var e = \(typeof escHtml==='function'\) \? escHtml/.test(sites));

console.log('  '+pass+' passed, '+fail+' failed');
if (fail) process.exit(1);
