// r392 (Dawn 2026-12-05 9:43 PM): "Offer My Tool" on a need now links the offer to the need, and accepting that offer
// closes the need as Filled (before, the need id was stored on the modal but never read, so two cards stayed).
// "When do you need it?" is a calendar; dates read "Mon, Dec 7"; old typed text still shows.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const tools = R('js/tools.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r392 need ↔ offer link + date picker ──');
var rows = [], saved = [], toasts = [], modalAttr = {}, els = {}, user = { full_name: 'Dawn Brown', email: 'dawnb@x.test', id: 'u-dawn' };
var _currentUser = user, DB = { team: [{ id: 't-dawn', name: 'Dawn Brown', email: 'dawnb@x.test' }, { id: 't-pt', name: 'Pretend Tech', email: 'pt@x.test' }] };
function getToolLoans(){ return rows; }
async function _tlSave(l){ saved.push(JSON.parse(JSON.stringify(l))); var i = rows.findIndex(x => x.id === l.id); if (i >= 0) rows[i] = l; else rows.push(l); return true; }
function getTodayISO(){ return '2026-12-05'; }
function calDate(v){ var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return new Date(+m[1], +m[2] - 1, +m[3]); }
function showToast(m){ toasts.push(m); } function closeModal(){} function renderToolLoansTab(){} function switchToolTab(){} function _tlRefuse(){ toasts.push('REFUSED'); }
var document = { getElementById: id => {
  if (id === 'modal-offer-loan-body') return { getAttribute: k => modalAttr[k] || null, removeAttribute: k => { delete modalAttr[k]; }, setAttribute: (k, v) => { modalAttr[k] = v; } };
  return els[id] || null; } };
['_tlEmail','_tlNorm','_tlMyName','_tlIsForMe','_tlIsMine','_tlStamp','_tlTeamByAny','_tlDay','_tlPendingOffers','_tlWho','submitLoanOffer','acceptLoanOffer']
  .forEach(n => eval(fn(tools, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));
(async function(){
  ok('a calendar date reads "Mon, Dec 7"; old typed text stays as written; empty stays empty', _tlDay('2026-12-07') === 'Mon, Dec 7' && _tlDay('Monday ') === 'Monday' && _tlDay('') === '');
  // Dawn's need, PT offers on it
  rows = [{ id: 'tl-need', type: 'need', status: 'open', itemDescription: 'Extension ladder', neededBy: 'Dawn Brown', neededByEmail: 'dawnb@x.test', postedByEmail: 'dawnb@x.test' }];
  _currentUser = { full_name: 'Pretend Tech', email: 'pt@x.test', id: 'u-pt' };
  modalAttr['data-need-id'] = 'tl-need';
  els = { 'offer-recipient': { value: 't-dawn' }, 'offer-tool-name': { value: 'Ext ladder' }, 'offer-photo-url': { value: '' }, 'offer-return': { value: '2026-12-15' }, 'offer-note': { value: 'Responding to need: Extension ladder' } };
  submitLoanOffer(); await new Promise(r => setTimeout(r, 0));
  var offer = rows.find(r => r.type === 'offer');
  ok('"Offer My Tool" on a need saves the offer WITH the need id (it was dropped before r392)', offer && offer.needId === 'tl-need' && offer.recipientEmail === 'dawnb@x.test');
  ok('while the offer waits, the need lists it as pending', _tlPendingOffers(rows[0]).map(o => o.offeredBy).join() === 'Pretend Tech');
  modalAttr['data-need-id'] = 'tl-gone';
  els['offer-tool-name'] = { value: 'Drill' }; var before = rows.length;
  await new Promise(r => setTimeout(r, 3));   // ids are 'tl-'+Date.now(): two offers in the same millisecond would share one (test-only; a person can't click that fast)
  submitLoanOffer(); await new Promise(r => setTimeout(r, 0));
  ok('a need id that is not a real need is never attached', rows.length === before + 1 && !('needId' in rows[rows.length - 1]));
  rows.pop();
  ok('opening a plain "Offer a Loan" clears any old need id first', /getElementById\('modal-offer-loan-body'\)\.removeAttribute\('data-need-id'\);/.test(fn(tools, 'openInitiateLoanModal')));
  // someone else can't accept for Dawn
  els['accept-loan-id'] = { value: offer.id }; toasts = [];
  acceptLoanOffer(); await new Promise(r => setTimeout(r, 0));
  ok('only the person it is offered to can accept (rule 72) — the need stays open', toasts[0] === 'REFUSED' && rows[0].status === 'open');
  // Dawn accepts
  _currentUser = user; toasts = []; saved = [];
  acceptLoanOffer(); await new Promise(r => setTimeout(r, 5));
  var need = rows[0];
  ok('Dawn accepts → the offer is accepted AND her need is closed as Filled by the lender', offer.status === 'accepted' && need.status === 'filled' && need.filledBy === 'Pretend Tech' && need.filledByOfferId === offer.id && need.filledAt === '2026-12-05');
  ok('both rows were saved to the cloud, offer first', saved.length === 2 && saved[0].id === offer.id && saved[1].id === 'tl-need');
  ok('the toast tells her the need was closed', /your need is marked filled/.test(toasts[0]));
  ok('a filled need shows who filled it', /Filled by Pretend Tech \(Sat, Dec 5\)/.test(_tlWho(need)));
  // an offer without a need behaves as before
  rows = [{ id: 'tl-o2', type: 'offer', status: 'open', recipientEmail: 'dawnb@x.test', offeredBy: 'PT' }]; saved = [];
  els['accept-loan-id'] = { value: 'tl-o2' };
  acceptLoanOffer(); await new Promise(r => setTimeout(r, 5));
  ok('a plain offer (no need) is accepted exactly as before — one save', saved.length === 1 && rows[0].status === 'accepted');
  ok('Past Loans include filled needs; the badge reads "✓ Filled"', /l\.status==='returned'\|\|l\.status==='cancelled'\|\|l\.status==='filled'/.test(tools) && /filled:\s+'<span[^']*>✓ Filled<\/span>'/.test(tools));
  ok('card dates use the readable reader and are escaped', /meta\.push\('📅 Needed '\+escHtml\(l\.whenNeeded === getTodayISO\(\) \? 'today' : _tlDay\(l\.whenNeeded\)\)\)/.test(tools) && /meta\.push\('Return by '\+escHtml\(_tlDay\(l\.expectedReturn\)\)\)/.test(tools) && /meta\.push\('📍 '\+escHtml\(l\.jobName\)\)/.test(tools));
  ok('"When do you need it?" has a calendar with no past days (r394: shown for "Pick a date")', /<input id="need-when" type="date"/.test(html) && /wn\.min = getTodayISO\(\)/.test(tools));
  var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
  ok('new global functions declared exactly once (rule 69)', ['_tlDay','_tlPendingOffers'].every(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1));
  ok('build r392 or later: tools token r392+, APP_BUILD / SHELL_VERSION a build number', /js\/tools\.js\?v=r(39[2-9]|[4-9]\d\d)/.test(html) && /APP_BUILD = 'v9 · r\d+'/.test(html) && /SHELL_VERSION = 'r\d+'/.test(sw));
  var am = fn(tools, 'openAcceptLoanModal');
  ok('r393: the accept window shows the return date readable in both places', /Return by '\+escHtml\(_tlDay\(loan\.expectedReturn\)\)/.test(am) && /return it by '\+escHtml\(loan\.expectedReturn \? _tlDay\(loan\.expectedReturn\)/.test(am) && !/escHtml\(loan\.expectedReturn\)/.test(am));
  var nk = fn(R('js/leads.js'), 'ldcNewWebKey');
  var ids = (R('js/leads.js').match(/var _LDC_SETTING_IDS = \[([^\]]+)\]/) || [])[1] || '';
  var saveFn = fn(R('js/leads.js'), 'ldcSaveSettings'), saveIds = (saveFn.match(/g\('(ldc-[a-z-]+)'\)/g) || []).map(x => x.slice(3, -2));
  ok('r393/r396: making a website key keeps EVERY unsaved field Save reads through the redraw (module tick included)', (function(){ var rd = fn(R('js/leads.js'), '_ldcRedraw'), keeps = function(f){ return /_LDC_SETTING_IDS\.forEach/.test(f) && f.indexOf('innerHTML') < f.lastIndexOf('e.checked = keep[id]'); };
      // r399: the keeping moved into _ldcRedraw itself (every redraw keeps unsaved choices), which the key button calls
      return (/_LDC_SETTING_IDS\.forEach/.test(nk) && nk.indexOf('_ldcRedraw()') < nk.lastIndexOf('e.checked = keep[id]')) || (/_ldcRedraw\(\)/.test(nk) && keeps(rd)); })() && saveIds.length >= 8 && saveIds.every(id => ids.indexOf("'" + id + "'") >= 0));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
