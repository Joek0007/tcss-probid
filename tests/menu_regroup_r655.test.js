// r655 — left menu regroup (MAP-r655, Joe 12/24). Runs the REAL code from js/core.js on real-shaped input:
// the 8 saved menus on prod 12/24 (menu fields only) and the company default.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const html = R('index.html'), core = R('js/core.js'), leads = R('js/leads.js'), tlk = R('js/techleads.js');
console.log('r655 menu regroup');

// ---- 1. sidebar markup = _MENU_LAYOUT, 8 headings, 27 items
const layoutSrc = core.slice(core.indexOf('var _MENU_LAYOUT'), core.indexOf('function _normUiPrefs'));
let M = null; try { M = new Function(layoutSrc + '; return {L:_MENU_LAYOUT, H:_MENU_HEADING_MAP, T:_MENU_TAB_PARENT, mig:_migrateMenuPrefs};')(); } catch (e) { console.log('  (layout code missing: ' + e.message + ')'); }
ok(!!M, 'core.js has _MENU_LAYOUT, _MENU_HEADING_MAP, _MENU_TAB_PARENT and _migrateMenuPrefs');
const sb = html.slice(html.indexOf('<div id="sidebar"'), html.indexOf('id="nav-customize-btn"'));
const groups = sb.split('<div class="nav-group">').slice(1)
  .map(c => [((c.match(/nav-group-title">([^<]+)</) || [])[1] || '').replace(/&amp;/g, '&'), [...c.matchAll(/data-page="([a-z]+)"/g)].map(x => x[1])]);
const heads = ['Sales & Marketing', 'Accounts', 'Service & Scheduling', 'Invoicing', 'Purchasing', 'Inventory & Equipment', 'Time & Payroll', 'Admin'];
ok(eq(groups.map(g => g[0]), heads), 'sidebar has the 8 approved headings in order');
ok(M && eq(groups, M.L), 'every heading holds exactly its items, in the order of _MENU_LAYOUT');
const items = [...sb.matchAll(/class="nav-item[^"]*" data-page="([a-z]+)"/g)].map(m => m[1]);
ok(items.length === 27 && items[0] === 'dash', '27 menu items (Dashboard + 26)');
const folded = ['myleads', 'templates', 'equipment', 'voip', 'scanner', 'notiflog', 'auditlog', 'recyclebin'];
ok(folded.every(p => items.indexOf(p) < 0), 'none of the 8 tab pages is a menu item');
ok(folded.every(p => html.indexOf('id="page-' + p + '"') >= 0), 'all 8 tab pages still exist (links, alerts, favorites keep working)');
ok(sb.indexOf('>Notification Rules<') >= 0, 'Notification Rules keeps its name (a "Notifications" page already exists)');

// ---- 2. permissions unchanged (r654 map)
const r654map = {qq:'page.qq',quotes:'page.quotes',jobs:'page.jobs',dispatch:'page.dispatch',invoices:'page.invoices',workorders:'page.workorders',purchaseorders:'page.purchaseorders',rfq:'page.rfq',vendors:'page.vendors',customers:'page.customers',vehicles:'page.vehicles',contacts:'page.contacts',team:'page.team',catalog:'page.catalog',templates:'page.templates',reports:'page.reports',auditlog:'page.auditlog',calendar:'page.calendar',inventory:'page.inventory',scanner:'page.scanner',tools:'page.tools',field:'page.timeclock',timesheet:'page.timesheet',worktracking:'page.worktracking',settings:'page.settings',contracts:'page.contracts',recurring:'page.recurring',equipment:'page.recurring',voip:'page.recurring',expenses:'page.expenses',perdiem:'page.perdiem',notifrules:'notifications.manage',notiflog:'notifications.manage',leads:'page.leads',myleads:'lead.submit'};
const pm = new Function(core.match(/var _PAGE_PERM_MAP = \{[\s\S]*?\};/)[0] + '; return _PAGE_PERM_MAP;')();
ok(eq(pm, r654map), 'page permission map identical to r654 (no access changes)');

// ---- 3. saved menus: the 8 prod rows + company default (menu fields only, 12/24)
const J = ['dispatch','calendar','workorders','worktracking','jobs'], S = ['quotes','qq','templates','catalog'], B = ['purchaseorders','contracts','recurring','invoices'];
const SO = ['Sales','Jobs','Billing','Contacts','Field & Time','Office / Admin'];
const F7 = ['workorders','catalog','worktracking','recurring','customers','field','inventory'];
const prod = [
  {collapsed:['Contacts'],favorites:F7,itemOrder:{Jobs:J,Sales:S,Billing:B},sectionOrder:SO,hidden:[]},
  {collapsed:['Contacts'],favorites:F7,itemOrder:{Jobs:J,Sales:S,Billing:B},sectionOrder:SO,hidden:[]},
  {collapsed:['Contacts'],favorites:F7.concat('tools'),itemOrder:{Jobs:J,Sales:S,Billing:B},sectionOrder:SO,hidden:[]},
  {collapsed:[],favorites:['field','customers','workorders','purchaseorders','catalog','worktracking','recurring','inventory'],itemOrder:{Jobs:J,Sales:S,Billing:B},sectionOrder:SO,hidden:[]},
  {collapsed:['Contacts'],favorites:F7,itemOrder:{Jobs:J,Sales:S,Billing:B},sectionOrder:SO,hidden:[]},
  {collapsed:[],favorites:['field','customers','workorders','invoices','timesheet','tools','catalog','recurring','vehicles','perdiem','quotes','inventory','dispatch','calendar'],itemOrder:{Jobs:J,Sales:S,Billing:B},sectionOrder:SO,hidden:[]},
  {collapsed:[],favorites:F7,itemOrder:{Jobs:J,Sales:S,Billing:B},sectionOrder:SO,hidden:[]},
  {collapsed:['⭐ Favorites','Office / Admin','Contacts'],favorites:['workorders','worktracking','recurring','customers','field','inventory'],
   itemOrder:{Jobs:J,Sales:S,Billing:['rfq','purchaseorders','contracts','recurring','invoices','expenses','perdiem'],Contacts:['contacts','customers','vendors','team','vehicles'],'Office / Admin':['reports','auditlog','recyclebin','notifrules','notiflog','settings']},
   sectionOrder:['Sales','Billing','Contacts','Field & Time','Operations','Office / Admin'],hidden:[]}
];
if (M) {
  const a = M.mig(prod[0]);
  ok(eq(a.sectionOrder, ['Sales & Marketing','Service & Scheduling','Invoicing','Purchasing','Inventory & Equipment','Accounts','Time & Payroll','Admin']), 'prod row 1: heading order kept ("Jobs" → Service & Scheduling), Purchasing + Inventory & Equipment slot in after Invoicing');
  ok(eq(a.collapsed, ['Accounts']), 'prod row 1: Contacts collapsed → Accounts collapsed');
  ok(eq(a.itemOrder, {'Sales & Marketing':['quotes','catalog','leads'],'Service & Scheduling':['dispatch','calendar','workorders','worktracking'],'Invoicing':['recurring','invoices']}), 'prod row 1: each heading keeps its own saved order (Billing → Invoicing), retired ids dropped, Legal Contracts NOT dragged first into Accounts');
  ok(eq(a.favorites, F7), 'prod row 1: favorites unchanged (none on a tab page)');
  const h = M.mig(prod[7]);
  ok(eq(h.sectionOrder, ['Sales & Marketing','Invoicing','Purchasing','Inventory & Equipment','Accounts','Time & Payroll','Service & Scheduling','Admin']), 'prod row 8 (custom menu): heading order mapped');
  ok(eq(h.collapsed, ['⭐ Favorites','Admin','Accounts']), 'prod row 8: collapsed Favorites/Admin/Accounts kept');
  ok(eq(h.itemOrder['Accounts'], ['contacts','customers','contracts']) && eq(h.itemOrder['Admin'], ['reports','notifrules','settings','team']) && eq(h.itemOrder['Invoicing'], ['recurring','invoices']), 'prod row 8: Contacts order → Accounts, Office/Admin order → Admin (Audit Log, Recycle Bin, Delivery Log dropped), team added');
  ok(prod.every(p => { const x = M.mig(p); return eq(M.mig(x), x); }), 'all 8 prod rows: translating twice changes nothing (idempotent)');
  ok(prod.every(p => { const x = M.mig(p); return x.sectionOrder.length === 8 && x.sectionOrder.every(k => heads.indexOf(k) >= 0); }), 'all 8 prod rows: every new heading present exactly once');
  const nw = {sectionOrder: heads.slice(), collapsed:['Admin'], itemOrder:{Admin:['team','reports','notifrules','settings']}, favorites:['leads'], hidden:[]};
  ok(M.mig(nw) === nw, 'a menu already in new names is returned untouched');
  const tabs = M.mig({favorites:['voip','equipment','recurring','auditlog'], hidden:['scanner']});
  ok(eq(tabs.favorites, ['recurring','settings']) && eq(tabs.hidden, ['inventory']), 'a favorite/hidden tab page moves to its parent (voip/equipment → Managed Services, auditlog → Settings, scanner → Inventory)');
  ok(core.indexOf('p = _migrateMenuPrefs(p || {});') > core.indexOf('function _normUiPrefs'), 'translation runs inside _normUiPrefs (person rows and the company default both go through it)');
}

// ---- 4. tab strip: only pages the person can open; none when only one
const famSrc = core.slice(core.indexOf('var _PAGE_FAMILIES'), core.indexOf('function goPage('));
function runStrip(id, allowed, tlkOn) {
  const els = {};
  const mk = () => ({ style: {}, innerHTML: '', classList: { add() {} } });
  els['page-family-strip'] = mk(); els['ms-tab-go-auditlog'] = mk(); els['ms-tab-go-recyclebin'] = mk(); els['inv-btn-scanner'] = mk();
  const document = { getElementById: k => els[k] || null, querySelectorAll: () => [] };
  const window = { _tlkNavOn: tlkOn };
  new Function('document', 'window', '_canAccessPage', 'PAGE_TITLES', famSrc + '; _pageFamilyApply(' + JSON.stringify(id) + ');')(document, window, p => allowed.indexOf(p) >= 0, {});
  return els;
}
let e = runStrip('voip', ['recurring', 'equipment', 'voip']);
ok(e['page-family-strip'].style.display === '' && /Managed Services[\s\S]*Equipment Ledger[\s\S]*pf-tab active" data-page="voip"/.test(e['page-family-strip'].innerHTML), 'VOIP page: strip Managed Services | Equipment Ledger | VOIP, VOIP active');
e = runStrip('myleads', ['myleads'], true);
ok(e['page-family-strip'].style.display === 'none', 'tech who can only give leads: no strip (only one page)');
e = runStrip('leads', ['leads', 'myleads'], false);
ok(e['page-family-strip'].style.display === 'none', 'manager where tech leads are not set up: no My Leads tab');
e = runStrip('leads', ['leads', 'myleads'], true);
ok(/data-page="myleads"/.test(e['page-family-strip'].innerHTML), 'manager where tech leads are set up: Leads | My Leads');
e = runStrip('settings', ['settings', 'auditlog']);
ok(e['ms-tab-go-auditlog'].style.display === '' && e['ms-tab-go-recyclebin'].style.display === 'none' && e['page-family-strip'].style.display === 'none', 'manager in Settings: Audit Log button shows, Recycle Bin hidden, no extra strip');
e = runStrip('inventory', ['inventory']);
ok(e['inv-btn-scanner'].style.display === 'none', 'PM in Inventory: Scanner button hidden (they cannot open Scanner)');
e = runStrip('inventory', ['inventory', 'scanner']);
ok(e['inv-btn-scanner'].style.display === '', 'back office in Inventory: Scanner button shows');

// ---- 5. Leads → My Leads for lead givers (the real line from goPage)
const line = core.match(/  if \(id === 'leads' && !_canAccessPage\('leads'\) && _canAccessPage\('myleads'\)\) id = 'myleads';/);
ok(!!line, 'goPage sends lead givers from Leads to My Leads');
if (line) {
  const go = (allowed) => new Function('id', '_canAccessPage', line[0] + ' return id;')('leads', p => allowed.indexOf(p) >= 0);
  ok(go(['myleads']) === 'myleads' && go(['leads', 'myleads']) === 'leads' && go([]) === 'leads', 'giver → My Leads; board user → Leads; neither → Leads (refused as before)');
}
ok(/el\._ldBoard = cos\.length > 0;/.test(leads) && /var board = el\._ldBoard === true;/.test(tlk) && /querySelector\('\.nav-item\[data-page="leads"\]'\)/.test(tlk) && /window\._tlkNavOn = on/.test(tlk), 'the one Leads item shows for the board OR for lead givers where tech leads are set up');
ok(/id="ms-tab-go-auditlog"/.test(html) && /id="ms-tab-go-recyclebin"/.test(html) && /id="inv-btn-scanner"/.test(html), 'Settings row has Audit Log + Recycle Bin; Inventory Scanner button has its gate id');
ok(/<div id="page-family-strip"/.test(html) && /@media print\{#page-family-strip\{display:none!important\}\}/.test(html), 'one strip holder above all pages, hidden when printing');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
