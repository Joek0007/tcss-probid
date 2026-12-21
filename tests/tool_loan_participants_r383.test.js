// r383 — Dawn 2026-12-05: Pretend Tech (not in the loan) could press "Mark as Picked Up" on Lisa→Dawn's loan.
// Rule: only the borrower, the lender / need-poster, or someone with tool.checkout_other can move a loan; each step records who.
const fs = require('fs');
const tools = fs.readFileSync(__dirname + '/../js/tools.js', 'utf8');
const auth = fs.readFileSync(__dirname + '/../js/auth.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(name){
  const i = tools.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0, j = tools.indexOf('{', i);
  for (let k = j; k < tools.length; k++){ if (tools[k]==='{') d++; else if (tools[k]==='}'){ d--; if (!d) return tools.slice(i, k+1); } }
}
console.log('── r383 tool loans: only the people in a loan can move it ──');
var _currentUser, perms = {}, saved = [], toasts = [], rows = [];
function hasPermission(k){ return !!perms[k]; }
function showToast(m,t){ toasts.push(m); }
function getTodayISO(){ return '2026-12-05'; }
function getToolLoans(){ return rows; }
function _tlSave(l){ saved.push(JSON.parse(JSON.stringify(l))); return Promise.resolve(true); }
function renderToolLoansTab(){} function closeModal(){} async function showConfirm(){ return true; }
var document = { getElementById: function(id){ return id==='accept-loan-id' ? { value: 'L1' } : null; } };
['_tlNorm','_tlMyName','_tlEmail','_tlIsForMe','_tlIsMine','_tlInLoan','_tlCanMove','_tlStamp','_tlWho','_tlDay','_tlRefuse',
 'acceptLoanOffer','declineLoan','activateLoan','returnLoan','cancelLoan'].forEach(n => eval(fn(n).replace(/^(async )?function (\w+)/, (m,a,b) => b + ' = ' + (a||'') + 'function')));
const LISA = { full_name:'Lisa Lammonds', email:'lisa@tcss.com' }, DAWN = { full_name:'Dawn Brown', email:'dawnb@tcss.com' },
      PT = { full_name:'Pretend Technician Dawn', email:'d_brown6972@yahoo.com' };
function loan(o){ return Object.assign({ id:'L1', type:'offer', offeredBy:'Lisa Lammonds', offeredByEmail:'', recipientName:'Dawn Brown', recipientEmail:'dawnb@tcss.com' }, o); }
(async function(){
  _currentUser = PT; perms = {};
  ok('outsider (Pretend Tech) is not in Lisa→Dawn loan', !_tlCanMove(loan({status:'accepted'})));
  _currentUser = DAWN; ok('borrower Dawn can move it', _tlCanMove(loan({status:'accepted'})));
  _currentUser = LISA; ok('lender Lisa can move it (old row, no offeredByEmail → name match)', _tlCanMove(loan({status:'accepted'})));
  _currentUser = PT; perms = {'tool.checkout_other':1}; ok('office (tool.checkout_other) can move it', _tlCanMove(loan({status:'accepted'})));
  // functions refuse an outsider
  perms = {}; rows = [loan({status:'accepted'})]; saved = []; toasts = [];
  activateLoan('L1'); ok('Mark as Picked Up refused for outsider — nothing saved', saved.length===0 && rows[0].status==='accepted' && /Only the people/.test(toasts[0]||''));
  rows = [loan({status:'active'})]; saved = []; returnLoan('L1'); ok('Mark Returned refused for outsider', saved.length===0 && rows[0].status==='active');
  rows = [loan({status:'open'})]; saved = []; acceptLoanOffer(); ok('Accept refused for outsider', saved.length===0 && rows[0].status==='open');
  rows = [loan({status:'open'})]; saved = []; declineLoan('L1'); ok('Decline refused for outsider', saved.length===0);
  rows = [loan({type:'need', status:'open', postedBy:'Dawn Brown', postedByEmail:'dawnb@tcss.com'})]; saved = []; await cancelLoan('L1'); ok('Cancel Need refused for outsider', saved.length===0);
  // the steps record who
  _currentUser = DAWN; rows = [loan({status:'open'})]; saved = [];
  acceptLoanOffer(); ok('Dawn accepts → acceptedBy Dawn + email', saved[0] && saved[0].status==='accepted' && saved[0].acceptedBy==='Dawn Brown' && saved[0].acceptedByEmail==='dawnb@tcss.com');
  activateLoan('L1'); ok('Dawn picks up → pickedUpBy Dawn', saved[1] && saved[1].status==='active' && saved[1].pickedUpBy==='Dawn Brown');
  _currentUser = LISA; returnLoan('L1'); ok('Lisa marks returned → returnedBy Lisa', saved[2] && saved[2].status==='returned' && saved[2].returnedBy==='Lisa Lammonds' && saved[2].returnedByEmail==='lisa@tcss.com');
  ok('card line names who did each step', /Accepted by Dawn Brown \(Sat, Dec 5\).*Picked up — marked by Dawn Brown.*Returned — marked by Lisa Lammonds/.test(_tlWho(rows[0])));
  // offer on a need: only the poster accepts; a declined offerer is no longer "in" the loan
  _currentUser = DAWN; rows = [{ id:'L1', type:'need', status:'offered', postedBy:'Dawn Brown', postedByEmail:'dawnb@tcss.com', offeredBy:'Pretend Technician Dawn', offeredByEmail:'d_brown6972@yahoo.com' }]; saved = [];
  declineLoan('L1'); ok('declining a need offer clears the offerer email', saved[0] && saved[0].offeredByEmail==='' && saved[0].status==='open');
  _currentUser = PT; ok('declined offerer is no longer in the need', !_tlInLoan(rows[0]));
  // screen: Picked Up / Returned buttons gated; auth carries the login email
  ok('Picked Up button only when _tlCanMove', /l\.status === 'accepted' && _tlCanMove\(l\)/.test(tools));
  ok('Returned button only when _tlCanMove', /l\.status === 'active' && _tlCanMove\(l\)/.test(tools));
  ok('card shows who did each step', /var who = _tlWho\(l\);\s*[^\n]*\n\s*if \(who\) meta\.push\(escHtml\(who\)\);/.test(tools));
  ok('signed-in email is put on _currentUser (profiles has no email column)', /if \(email && !_currentUser\.email( && !window\.__PB_VIEW_AS)?\) _currentUser\.email = String\(email\)\.trim\(\)\.toLowerCase\(\);/.test(auth));
  ok('offline profile cache keeps that email', /probid_profileCache', JSON\.stringify\(\{ uid: uid, profile: _currentUser,/.test(auth));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
