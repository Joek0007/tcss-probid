// r339 — Joe 2026-12-03: the quote email showed the CUSTOMER's address, not the job site, and a typed location
// "reverted" to the customer's address. Measured: selectContact / refreshQuoteCustomerFields always overwrote the
// quote address; the email/proposal/convert read the combined `ad`, which is not stored in the cloud (lost on sync).
// Also: the approval page now shows a copy of the client proposal's items + pricing summary.
const fs = require('fs');
const quotes = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
const crm = fs.readFileSync(__dirname + '/../js/crm.js', 'utf8');
const reports = fs.readFileSync(__dirname + '/../js/reports.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const portal = fs.readFileSync(__dirname + '/../portal.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(src,name){ var i=src.indexOf('function '+name+'('); if(i<0) throw new Error('missing '+name); var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; } return src.slice(i,j+1); }
function load(src,names){ names.forEach(function(n){ eval('global.'+n+'='+slice(src,n).replace(/^function \w+/,'function')); }); }
console.log('── r339 job site address + approval-page proposal copy ──');

// ---- one reader ----
load(quotes,['quoteSiteAddress']);
ok('job site from the stored parts', quoteSiteAddress({adStreet:'500 Jobsite Rd',adCity:'Greensboro',adState:'NC',adZip:'27401'})==='500 Jobsite Rd Greensboro, NC 27401');
ok('after a cloud sync (no combined ad) the job site is still there', quoteSiteAddress({ad:undefined,adStreet:'500 Jobsite Rd',adCity:'Greensboro',adZip:'27401'})==='500 Jobsite Rd Greensboro 27401');
ok('old quotes with only the combined ad still show it', quoteSiteAddress({ad:'12 Old St Asheboro'})==='12 Old St Asheboro');
ok('nothing set → empty (no "Job Site" line)', quoteSiteAddress({})==='' && quoteSiteAddress(null)==='');

// ---- fill rule: typed job site is never overwritten ----
function El(){ this.value=''; this.attrs={}; } El.prototype.getAttribute=function(k){ return this.attrs[k]||null; };
El.prototype.setAttribute=function(k,v){ this.attrs[k]=String(v); }; El.prototype.removeAttribute=function(k){ delete this.attrs[k]; };
var els={}; ['qq-ad','qq-city','qq-state','qq-zip','qq-site-hint'].forEach(function(id){ els[id]=new El(); });
global.document={ getElementById:function(id){ return els[id]||null; } };
eval(quotes.match(/var _QQ_SITE_IDS = [^\n]+/)[0].replace('var ','global.'));
load(quotes,['_qqSiteEls','_qqSiteEmpty','_qqSiteIsAuto','_qqSiteSetAuto','_qqSiteFill','_qqSiteTyped','_qqSiteMarkLoaded','_qqSiteHint']);
var A={street:'56 Main St',city:'Asheboro',state:'NC',zip:'27256'}, B={street:'9 Contact Ave',city:'Durham',state:'NC',zip:'27701'};
ok('empty job site fills from the customer (marked auto)', _qqSiteFill(A) && els['qq-ad'].value==='56 Main St' && _qqSiteIsAuto());
ok('an auto-filled site follows a later pick (contact / other customer)', _qqSiteFill(B) && els['qq-city'].value==='Durham');
els['qq-ad'].value='500 Jobsite Rd'; els['qq-city'].value='Greensboro'; _qqSiteTyped();
ok('TYPED job site is NOT overwritten by a customer/contact pick (the "reverts" bug)', !_qqSiteFill(A) && els['qq-ad'].value==='500 Jobsite Rd' && els['qq-city'].value==='Greensboro');
_qqSiteMarkLoaded();
ok('a saved quote\'s job site counts as typed', !_qqSiteFill(A) && els['qq-ad'].value==='500 Jobsite Rd');
ok('"Use customer\'s address" (force) copies it on request', _qqSiteFill(A,true) && els['qq-ad'].value==='56 Main St');
['qq-ad','qq-city','qq-state','qq-zip'].forEach(function(id){ els[id].value=''; }); _qqSiteTyped();
ok('cleared job site fills again on the next pick', _qqSiteFill(B) && els['qq-ad'].value==='9 Contact Ave');

// ---- every overwrite path goes through the rule ----
ok('selectContact uses the fill rule (no direct overwrite of qq-ad)', /function selectContact[\s\S]{0,2500}_qqSiteFill\(\{ street: contact\.street/.test(wt) && !/if\(adEl\) adEl\.value = contact\.street/.test(wt));
ok('selectCustomer uses the fill rule', /function selectCustomer[\s\S]{0,2400}_qqSiteFill\(/.test(wt));
ok('refreshQuoteCustomerFields no longer writes qq-ad directly', !/sv\('qq-ad', c\.street/.test(quotes) && /function refreshQuoteCustomerFields[\s\S]{0,900}_qqSiteFill\(_qqCustAddrParts\(c\)\)/.test(quotes));
ok('no hard-coded default state on the contact pick', !/cust\.state\|\|'NC'/.test(quotes));
ok('editQuote marks a loaded job site as typed', /setV\('qq-zip',[^\n]*\n[^\n]*\n\s*if \(typeof _qqSiteMarkLoaded==='function'\) _qqSiteMarkLoaded\(\);/.test(reports));
ok('Job Site Address block sits in Project Information with the same field ids', /Project Information[\s\S]{0,2500}id="qq-site-block"[\s\S]{0,1500}id="qq-ad"[\s\S]{0,400}id="qq-zip"/.test(html) && (html.match(/id="qq-ad"/g)||[]).length===1);

// ---- outputs read the job site from the stored parts ----
ok('email (text + HTML) shows "Job Site" from quoteSiteAddress, not the combined ad', /lines\.push\('  Job Site:       ' \+ _site\)/.test(quotes) && /drow\('Job Site', _emEsc\(_siteH\)\)/.test(quotes) && !/drow\('Location', _emEsc\(q\.ad\)\)/.test(quotes));
ok('proposal: Project Details shows the job site; Prepared For shows the customer address', /<strong>Job Site:<\/strong> ' \+ escHtml\(quoteSiteAddress\(q\)\)/.test(quotes) && !/&#128205; ' \+ escHtml\(q\.ad\)/.test(quotes));
ok('convert to work order: street goes to the site street (no doubled city)', /ctj-address'\); if\(ad\) ad\.value=q\.adStreet\|\|q\.ad/.test(crm) && /siteAddr:\s*address\|\|q\.adStreet\|\|q\.ad/.test(crm));
ok('the job site is never copied into the customer\'s address', !/existing\.address = q\.ad/.test(quotes) && !/address: q\.ad \|\| ''/.test(quotes));

// ---- approval-page copy of the client proposal ----
load(quotes,['_pvText','_portalViewFromHTML']);
eval(quotes.match(/var _PV_SECTIONS = [^\n]+/)[0].replace('var ','global.'));
var sample =
 '<div class="prop-section"><div class="prop-section-title">Scope of Work</div><div class="scope-box">Pull cable</div></div>'+
 '<div class="prop-section"><div class="prop-section-title">Equipment, Materials &amp; Installation</div>'+
 '<table class="items-table"><thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Unit</th><th style="text-align:right">Unit Price</th><th style="text-align:right">Total</th></tr></thead><tbody>'+
 '<tr style="x"><td>1</td><td>Cat6 drop &amp; jack</td><td>10</td><td>ea</td><td>$120.00</td><td>$1,200.00</td></tr>'+
 '<tr><td colspan="6" style="font-style:italic">Owner supplies racks</td></tr>'+
 '</tbody></table><div style="background:#e8f5e9"><strong>Installation Labor included</strong> &mdash; all labor</div></div>'+
 '<div class="prop-section"><div class="prop-section-title">Pricing Summary</div><table class="pricing-summary-table">'+
 '<tr class="sub-row"><td>Subtotal</td><td>$1,200.00</td></tr><tr class="total-row"><td>TOTAL INVESTMENT</td><td>$1,284.00</td></tr></table></div>'+
 '<div class="prop-section"><div class="prop-section-title">Terms &amp; Conditions</div>Net 30</div>';
var v=_portalViewFromHTML(sample);
ok('only the items, equipment rental and pricing summary sections are copied', v.length===2 && v[0].title==='Equipment, Materials & Installation' && v[1].title==='Pricing Summary');
ok('header + item row copied as text (entities decoded)', v[0].tables[0].head.join('|')==='#|Description|Qty|Unit|Unit Price|Total' && v[0].tables[0].rows[0].c.join('|')==='1|Cat6 drop & jack|10|ea|$120.00|$1,200.00');
ok('comment line kept as a note row', v[0].tables[0].rows[1].k==='note' && v[0].tables[0].rows[1].c[0]==='Owner supplies racks');
ok('labor banner kept as the section note', /Installation Labor included — all labor/.test(v[0].notes));
ok('pricing summary rows + total row', v[1].tables[0].rows.length===2 && v[1].tables[0].rows[1].k==='total' && v[1].tables[0].rows[1].c[1]==='$1,284.00' && v[1].notes==='');
ok('no tags or cost fields leak into the copy', !/[<>]/.test(JSON.stringify(v)) && !/\bmc\b|margin|cost/i.test(JSON.stringify(v)));
ok('copy is rebuilt on every save and when a link is made, and sent with the token', /q\.portalView = quotePortalView\(q\);/.test(quotes) && /_pvSrc\.portalView = _pv/.test(quotes) && /_upd\.portal_view = q\.portalView/.test(quotes));
ok('copy built from the CLIENT proposal (same as the PDF)', /_portalViewFromHTML\(buildPrintHTML\(q,'client'\)\)/.test(quotes));
ok('portal_view round-trips through the cloud mappers (pull + both pushes)', /portalView: q\.portal_view \|\| null/.test(auth) && (auth.match(/portal_view: q\.portalView \|\| null/g)||[]).length>=1 && /function _quoteRowFor\(q, qId\)/.test(auth) && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth));   // r719: one row builder, both pushes go through _quoteMergePush
ok('approval page renders the copy escaped, its Pricing Summary, and the job site', /function _pvRowHTML[\s\S]{0,700}escHtml\(c\)/.test(portal) && /window\._pvSummaryHTML = _pvTablesHTML\(_pvSum, true\)/.test(portal) && /setText\('q-site', data\.job_site\)/.test(portal));
ok('without a copy (older quotes) the page keeps the old summary', /if \(_pv\) \{/.test(portal) && /See scope of work above for full project details/.test(portal));

console.log('  '+pass+' passed, '+fail+' failed');
if (fail) process.exit(1);
