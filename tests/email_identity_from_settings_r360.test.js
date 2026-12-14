// r360 — outbound email identity comes ONLY from Settings (non-negotiable #7).
// Before r360 every send path fell back to hard-coded 'tcss.com' / 'invoicing@tcss.com' / 'quotes@tcss.com' /
// 'info@tcss.com' / 'joek@tcss.com', and prod Settings had mgDomain + mgFrom EMPTY — email only worked through those
// literals, and no other company could ever configure its own. This test runs the real mailCfg() and scans every
// send file (comments stripped) for any hard-coded company mailbox or domain.
const fs = require('fs');
const root = __dirname + '/../';
const core = fs.readFileSync(root + 'js/core.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r360 email identity from Settings only ──');

function grab(name){
  const i = core.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('missing ' + name);
  let d = 0, j = core.indexOf('{', i);
  for (let k = j; k < core.length; k++){ if (core[k] === '{') d++; else if (core[k] === '}'){ d--; if (!d) return core.slice(i, k + 1); } }
}
const src = ['_mailAddrOf', '_mailDomOf', 'mailCfg'].map(grab).join('\n');
function cfg(settings){ return new Function('DB', src + '\nreturn mailCfg();')({ settings }); }

// 1. TCSS prod as it is today (mgDomain/mgFrom empty) → exactly the old sender, no code literal needed
let c = cfg({ cname:'Total Communications Systems & Solutions, Inc.', cabbr:'TCSS', billingEmail:'invoicing@tcss.com', cemail:'info@tcss.com' });
ok('prod today: domain derived from the billing address', c.domain === 'tcss.com');
ok('prod today: From = "TCSS Invoicing <invoicing@tcss.com>" (same as the old literal)', c.from === 'TCSS Invoicing <invoicing@tcss.com>');
ok('prod today: nothing missing', c.missing === '');
ok('prod today: company mailbox check uses the domain', c.isCompanyAddress('lisal@tcss.com') && !c.isCompanyAddress('lisal@tss.com'));
// 2. explicit settings win; proposals keep their own fallback mailbox
c = cfg({ cabbr:'TCSS', mgDomain:'tcss.com', mgFrom:'TCSS Invoicing <invoicing@tcss.com>', mgQuoteFrom:'quotes@tcss.com' });
ok('explicit From kept', c.from === 'TCSS Invoicing <invoicing@tcss.com>' && c.fromAddr === 'invoicing@tcss.com');
ok('proposal fallback = Proposals From (old quotes@ behaviour kept)', c.quoteAddr === 'quotes@tcss.com');
c = cfg({ mgDomain:'tcss.com', mgFrom:'Inv <invoicing@tcss.com>', mgQuoteFrom:'quotes@other.com' });
ok('a Proposals From off the sending domain is ignored (Mailgun would refuse it)', c.quoteAddr === 'invoicing@tcss.com');
// 3. another company — its own domain, never TCSS
c = cfg({ cabbr:'Acme', billingEmail:'billing@acme.io' });
ok('another tenant: its own domain and From', c.domain === 'acme.io' && c.from === 'Acme Invoicing <billing@acme.io>');
ok('another tenant: nothing about tcss anywhere', !/tcss/i.test(JSON.stringify({ d:c.domain, f:c.from, q:c.quoteAddr })));
// 4. nothing configured → refuse, with a pointer to Settings (no silent default)
c = cfg({});
ok('nothing configured: domain + From empty', c.domain === '' && c.from === '');
ok('nothing configured: sending is refused with a Settings pointer', /Settings/.test(c.missing));
c = cfg({ mgDomain:'acme.io' });
ok('domain but no From address on it: refused', /From/.test(c.missing));

// 5. no hard-coded company mailbox/domain left in any send path (comments stripped)
function code(f){ return fs.readFileSync(root + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1'); }
['js/quotes.js', 'js/purchaseorders.js', 'js/rfq.js', 'js/recurring.js', 'js/workorders.js', 'js/worktracking.js', 'js/core.js', 'js/auth.js'].forEach(f => {
  ok(f + ': no hard-coded tcss.com address/domain', !/tcss\.com|tcss\\\.com/i.test(code(f)));
});
ok('Mailgun URL is built from the configured domain everywhere', !/api\.mailgun\.net\/v3\/[a-z]/i.test(['js/quotes.js','js/purchaseorders.js','js/rfq.js','js/recurring.js'].map(code).join('\n')));
ok('sandbox recipient has no hard-coded person', /function _rcSandboxTo\(\)\{ return \(DB\.settings\|\|\{\}\)\.msSandboxTo \|\| \(DB\.settings\|\|\{\}\)\.notifSandboxTo \|\| ''; \}/.test(code('js/recurring.js')));
ok('staff roster with personal emails/phones removed from auth.js', !/TCSS_USERS/.test(code('js/auth.js')));
const html = fs.readFileSync(root + 'index.html', 'utf8');
ok('Settings has the Email sending card (domain, From, Proposals From, key)', ['s-mg-domain','s-mg-from','s-mg-qfrom','s-mg-key'].every(id => html.includes('id="' + id + '"')));
ok('the Mailgun key input is saved now (was a dead field)', /function saveEmailSendSettings[\s\S]*_saveSendKey\('mgKey', key\)/.test(code('js/worktracking.js')));
['js/worktracking.js','js/auth.js','js/core.js'].forEach(f => ok(f + ": no 'TCSS' company-name fallback (brand keys TCSS/DCC are the separation item)", !/\|\|\s*'TCSS'/.test(code(f))));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
