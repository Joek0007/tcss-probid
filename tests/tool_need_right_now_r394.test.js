// r394 (Joe 2026-12-05 10:33 PM): "I need it RIGHT NOW — anyone got one?" A need can be Right now / Today / a date; Right now
// alerts everyone with Tools access (bell + text) through the ONE notification engine. The database side (new 'perm'
// recipient type, trigger on tool_loans) was proven by self-undoing tests on staging: tech gets the bell, the needer does
// not, a Today need alerts nobody, a person denied Tools gets nothing, the text is queued urgent (not held).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const tools = R('js/tools.js'), html = R('index.html'), nr = R('js/notifrules.js'), wt = R('js/worktracking.js'), sw = R('sw.js');
const sqlPath = __dirname + '/../migrations/r394-tool-need-right-now-alert-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r394 tool need right now ──');
// pretend form
function btn(k){ return { getAttribute: () => k, className: '' }; }
var btns = [btn('now'), btn('today'), btn('date')];
var els = { 'need-when-kind': { querySelectorAll: () => btns }, 'need-when': { style: {}, value: '' }, 'need-when-help': { style: {} },
  'need-item': { value: 'Wire stripper' }, 'need-requester': { value: 't-dawn' }, 'need-job': { value: 'Blue Ridge' } };
var document = { getElementById: id => els[id] || null };
var saved = [], toasts = [], _currentUser = { full_name: 'Dawn Brown', email: 'dawnb@x.test', id: 'u-dawn' };
var DB = { team: [{ id: 't-dawn', name: 'Dawn Brown', email: 'dawnb@x.test' }] };
function _tlSave(l){ saved.push(l); return Promise.resolve(true); } function showToast(m){ toasts.push(m); } function closeModal(){} function switchToolTab(){}
function getTodayISO(){ return '2026-12-05'; }
var _needWhenKind = 'today';
['_tlNorm','_tlEmail','_tlMyName','_tlTeamByAny','needSetWhen','submitNeedPost','_tlIsNow']
  .forEach(n => eval(fn(tools, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));
(async function(){
  ok('form offers 🚨 Right now / Today / 📅 Pick a date; the calendar is hidden until "Pick a date"', /data-kind="now"[^>]*>🚨 Right now/.test(html) && /data-kind="today"[^>]*>Today/.test(html) && /data-kind="date"[^>]*>📅 Pick a date/.test(html) && /<input id="need-when" type="date" style="display:none/.test(html));
  needSetWhen('now');
  ok('Right now: red button on, calendar hidden, "everyone with Tools access gets an alert" shown', btns[0].className === 'btn btn-sm btn-danger' && btns[1].className === 'btn btn-sm btn-outline' && els['need-when'].style.display === 'none' && els['need-when-help'].style.display === '');
  submitNeedPost(); await new Promise(r => setTimeout(r, 0));
  ok('Right now saves urgency "now" and today\'s date; the toast says the team is being alerted', saved[0].urgency === 'now' && saved[0].whenNeeded === '2026-12-05' && /being alerted now/.test(toasts[0]));
  needSetWhen('date'); toasts = []; saved = [];
  submitNeedPost(); await new Promise(r => setTimeout(r, 0));
  ok('Pick a date with no date → refused with a plain message, nothing saved', saved.length === 0 && /Pick the date you need it/.test(toasts[0]));
  els['need-when'].value = '2026-12-09'; submitNeedPost(); await new Promise(r => setTimeout(r, 0));
  ok('Pick a date saves that date with urgency "date"', saved[0].urgency === 'date' && saved[0].whenNeeded === '2026-12-09');
  needSetWhen('bogus'); ok('anything unexpected falls back to Today', _needWhenKind === 'today');
  ok('opening the form starts on Today', /needSetWhen\('today'\);   \/\/ r394/.test(fn(tools, 'openNeedPostModal')));
  ok('"needed now" = an OPEN need marked now (a filled or cancelled one is not)', _tlIsNow({ type: 'need', status: 'open', urgency: 'now' }) && !_tlIsNow({ type: 'need', status: 'filled', urgency: 'now' }) && !_tlIsNow({ type: 'offer', status: 'open', urgency: 'now' }));
  ok('cards: red "🚨 Needed now" badge, red border, sorted to the top; "Needed today" for today', /🚨 Needed now<\/span>/.test(tools) && /active\.sort\(function\(a, b\)\{ return \(_tlIsNow\(b\) \? 1 : 0\) - \(_tlIsNow\(a\) \? 1 : 0\); \}\)/.test(tools) && /l\.whenNeeded === getTodayISO\(\) \? 'today'/.test(tools) && /#ef9a9a/.test(tools));
  ok('bell / link opens Tool Loans on that need (module "loan")', /loan:\s+\{ page:'tools',\s+opener:F\('openToolLoanFromNotif'\) \}/.test(wt) && /data-loan-id="'\+escHtml\(l\.id\)/.test(tools) && /switchToolTab\('borrows'\)/.test(fn(tools, 'openToolLoanFromNotif')));
  ok('engine screen: Tool loan module + "Everyone with access to…" recipients (page keys) + Access label', /\{key:'loan', label:'Tool loan'/.test(nr) && /group:'Everyone with access to…', cat:'perm', items:_permItems\(\)/.test(nr) && /perm:'Access'/.test(nr));
  ok('a picked "Everyone with…" recipient carries the matrix default roles (rule 70)', /s\.cat==='perm'\?_permDefaults\(s\.id\):''/.test(nr) && /x\.extval==='@perm' \? Object\.assign\(\{\}, x, \{ extval:_permDefaults\(x\.id\) \}\)/.test(nr));
  var PERM_DEFS = [{ key: 'page.tools', label: 'Tools Page', defaults: { owner: 1, manager: 1, back_office: 1, estimator: 0, lead_tech: 1, helper_tech: 1, project_manager: 1, subcontractor: 0 } }];
  var _permDefaults; eval(fn(nr, '_permDefaults').replace(/^function (\w+)/, '_permDefaults = function'));
  ok('defaults for page.tools = the roles ticked in PERM_DEFS', _permDefaults('page.tools') === 'owner,manager,back_office,lead_tech,helper_tech,project_manager' && _permDefaults('nope') === '');
  ok('default rule: Tool needed right now → everyone with Tools, bell + text, urgent; seed v10', /name:'Tool needed right now → everyone with Tools', module:'loan', event:'created', status:'', urgent:true/.test(nr) && /cat:'perm', id:'page\.tools'[^}]*ch:\{ bell:1, sms:1 \}/.test(nr) && /notifDefaultsSeededV\)>=([1-9]\d)\)/.test(nr) && /notifDefaultsSeededV = ([1-9]\d);/.test(nr));
  var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
  ok('new global functions declared exactly once (rule 69)', ['needSetWhen','_tlIsNow','openToolLoanFromNotif'].every(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1));
  ok('build r394: tools / worktracking / notifrules tokens, APP_BUILD, SHELL_VERSION', /js\/tools\.js\?v=r(39[4-9]|[4-9]\d\d)/.test(html) && /js\/worktracking\.js\?v=r(39[4-9]|[4-9]\d\d)/.test(html) && /js\/notifrules\.js\?v=r(39[4-9]|[4-9]\d\d)/.test(html) && /APP_BUILD = 'v9 · r\d+'/.test(html) && /SHELL_VERSION = 'r\d+'/.test(sw));
  if (sql) {
    ok('SQL says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
    ok('app_user_perm = same rule as app_perm_or_default (owner, person override, company role setting, defaults); server-only', /if v_role = 'owner' then return true;/.test(sql) && /v_user \? permkey/.test(sql) && /rolePermissions' -> permkey -> v_role/.test(sql) && /revoke all on function public\.app_user_perm\(uuid,text,text\[\]\) from public, anon, authenticated;/.test(sql));
    ok('resolver keeps every old branch and adds perm, minus the record owner', ['p_cat = \'role\'','p_cat = \'team\'','p_rid = \'owner_rec\'','p_rid = \'assigned\'','p_cat = \'ext\''].every(x => sql.includes(x)) && /p_cat = 'perm'/.test(sql) && /p\.id is distinct from p_owner/.test(sql));
    ok('trigger fires only for an OPEN need marked now, on insert, through fn_notif_dispatch(\'loan\',\'created\')', /NEW\.type is distinct from 'need' or coalesce\(NEW\.data->>'urgency',''\) <> 'now' or NEW\.status is distinct from 'open'/.test(sql) && /after insert on public\.tool_loans/.test(sql) && /fn_notif_dispatch\('loan', 'created', 'now'/.test(sql));
    ok('no names hardwired', !/'(TCSS|DCC)'|Kucinski|Dawn/.test(sql));
  } else console.log('  (SQL file not shipped here — database checks skipped)');
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
