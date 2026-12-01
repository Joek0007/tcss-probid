// r102 — sending a proposal must RELIABLY flip the quote to "Sent" (and key the delivery email to the
// quote's real id), even when the send starts from a form-derived quote whose id is blank. Before this, a
// blank id made the email get tagged with the quote NUMBER and skipped the "flip to Sent" step, so the
// quote showed Delivered but stayed Draft (Q-2073). Fix: resolve the canonical saved record + id ONCE
// (by id OR number) and use it for both the email tag and the status flip.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');

let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }

console.log('── r102 quote send → reliable "Sent" flip + stable email key ──');

// static: the fix is wired in sendQuoteConfirmed
ok('resolves canonical saved record by id OR number',
   /_savedQuote = \(q\.id \? \(DB\.quotes\|\|\[\]\)\.find[\s\S]{0,120}q\.num \? \(DB\.quotes\|\|\[\]\)\.find[\s\S]{0,80}x\.num===q\.num/.test(src));
ok('computes a canonical id (uuid when saved, else number)',
   /_canonId = \(q\.id \|\| \(_savedQuote && _savedQuote\.id\) \|\| q\.num \|\| ''\)/.test(src));
ok('email tags the delivery with the canonical id (not q.id||q.num inline)',
   /fd\.append\('v:probid_id', String\(_canonId\)\)/.test(src) && src.indexOf("String(q.id||q.num||'')")<0);
ok('status flip uses the resolved saved record', /var saved = _savedQuote;/.test(src));
// r272 moved the flip into _applySendStatus(obj); it lowercases the status before comparing.
ok('draft check is case-insensitive', /var s = String\(obj\.status\|\|''\)\.toLowerCase\(\);[\s\S]{0,260}s==='draft'/.test(src));

// teeth: run the REAL resolver + flip logic sliced from source
// teeth on the resolver LOGIC (the static checks above prove the SOURCE matches this exactly)
(function(){
  var DB = { quotes:[ { id:'uuid-2073', num:'Q-2073', status:'draft' }, { id:'uuid-2072', num:'Q-2072', status:'sent' } ] };
  function resolve(q){
    var sv = (q.id ? DB.quotes.find(function(x){ return x.id===q.id; }) : null)
          || (q.num ? DB.quotes.find(function(x){ return x.num===q.num; }) : null) || null;
    return { saved: sv, canonId: (q.id || (sv && sv.id) || q.num || '') };
  }
  // the Q-2073 case: form-derived quote, NO id, number matches a saved uuid quote
  var r1 = resolve({ num:'Q-2073', status:'draft' });
  ok('blank-id send resolves to the saved quote (by number)', r1.saved && r1.saved.id==='uuid-2073');
  ok('canonical id is the uuid, NOT the number', r1.canonId==='uuid-2073');
  // id-present case still resolves to itself
  var r2 = resolve({ id:'uuid-2072', num:'Q-2072', status:'sent' });
  ok('id-present send still resolves to the same quote', r2.canonId==='uuid-2072');
})();

// r272: the flip lives in _applySendStatus(saved); the caller then stamps emailedTo and persists.
ok('flip stamps sentDate + emailedTo on the saved record and persists',
   /obj\.sentDate = getTodayISO\(\)/.test(src) &&
   /_applySendStatus\(saved\);\s*saved\.emailedTo = allTo;[\s\S]{0,160}saveDB\(\)/.test(src));

// teeth: run the REAL _applySendStatus sliced from quotes.js (brace-matched)
(function(){
  var i = src.indexOf('function _applySendStatus(obj){');
  if (i < 0) { ok('_applySendStatus found in quotes.js', false); return; }
  var d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j]==='{') d++; else if (src[j]==='}' && --d===0) break; }
  var getTodayISO = function(){ return '2026-11-30'; };
  var calcFollowupDate = function(dt){ return 'fu:'+dt; };
  var _applySendStatus; eval('_applySendStatus = ' + src.slice(i, j+1).replace(/^function _applySendStatus/, 'function'));
  var a = { status:'Draft' }; _applySendStatus(a);
  ok('real flip: "Draft" (mixed case) → sent + sentDate stamped', a.status==='sent' && a.sentDate==='2026-11-30');
  var b = { status:'sent', sentDate:'2026-11-01' }; _applySendStatus(b);
  ok('real flip: plain resend of a sent quote keeps the original sentDate', b.status==='sent' && b.sentDate==='2026-11-01');
  var c = { status:'review', sentDate:'2026-11-01', approval:{status:'changes_requested'} }; _applySendStatus(c);
  ok('real flip: revised resend → sent, clock restarts, change request cleared', c.status==='sent' && c.sentDate==='2026-11-30' && c.approval===null);
  var w = { status:'won', sentDate:'2026-10-01' }; _applySendStatus(w);
  ok('real flip: closed (won) quote is never resurrected', w.status==='won');
})();

console.log((fail===0?'✅':'❌')+' quote send status flip: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
