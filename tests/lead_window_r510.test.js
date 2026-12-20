// r510 — lead window redesign (design D) + lead sheet (design E): cards, stage bar, Convert lead saves first,
// Log activity panel, timeline who + when, Print / Save PDF / Email from one sheet builder with the Settings letterhead.
const fs=require('fs'), path=require('path'), R=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
const L=R('js/leads.js');
console.log('lead_window_r510');
ok('cards WHO / THE DEAL / NEXT STEP, bold 15px headings', /_ldCard\('Who'/.test(L) && /_ldCard\('The deal'/.test(L) && /_ldCard\('Next step'/.test(L) && /font-size:15px;font-weight:800;letter-spacing:\.06em;text-transform:uppercase;color:' \+ color/.test(L));
ok('field ids kept (ldSave unchanged contract)', ['ld-f-title','ld-f-company','ld-f-contact','ld-f-email','ld-f-phone','ld-f-street','ld-f-city','ld-f-state','ld-f-zip','ld-f-desc','ld-f-source','ld-f-service','ld-f-value','ld-f-prob','ld-f-close','ld-f-pipe','ld-f-stage','ld-f-lost','ld-f-lostnote','ld-f-nadate','ld-f-natime','ld-f-nanote','ld-f-asg','ld-f-co'].every(id=>L.includes("'"+id+"'")||L.includes('"'+id+'"')||L.includes('id="'+id)));
ok('Assigned to tag in the title bar', /Assigned to <b>' \+ _ldcEsc\(asgName\)/.test(L));
ok('stage bar mirrors the hidden stage select', /function _ldStageBar\(\)/.test(L) && /ldPickStage\(/.test(L) && /_ldStageBar\(\); \}/.test(L));
ok('Convert lead card: one-line text, saves first', /Convert lead<\/h2>/.test(L) && /white-space:nowrap[^>]*>Saves the lead, then opens the new quote, work order or customer\./.test(L) && /async function ldConvert[\s\S]{0,400}ldSave\(id, \{ keepOpen: true \}\); if \(!ok\) return;/.test(L));
ok('ldSave returns true / false and can stay open', /async function ldSave\(id, opts\)/.test(L) && /r608 \(Joe 12\/20\): Save keeps the lead open/.test(L) && !/if \(!opts\.keepOpen\) ldClose\(\)/.test(L));
ok('Log activity dark panel with type pills', /Log activity<\/h2>/.test(L) && /class="ld-a-pill"/.test(L) && /function ldPickActType/.test(L) && /Stamped with date, time and your name\./.test(L));
ok('timeline: tag + when + who (Website form / ProBid when no person)', /function _ldActWho\(a, l\)/.test(L) && /'Website form' : 'ProBid'/.test(L) && /_LD_ACT_TAG/.test(L));
ok('one sheet builder, letterhead via _brandFor by the lead company', /function _ldSheetHTML\(l, acts\)/.test(L) && /_brandFor\(\{ brand: l\.owner_co \}\)/.test(L) && /Internal — not for the customer/.test(L) && /width:85%;margin:16px auto/.test(L));
ok('Print / Save PDF / Email all use the sheet', /async function ldSheetPrint/.test(L) && /async function ldSheetPdf/.test(L) && /_pdfFromDiv\(host\.firstChild/.test(L) && /function ldSheetEmail\(/.test(L));
ok('Email: review window, typo check, server send purpose lead, Reply-To sender, logged on the timeline', /confirmRecipients\(to, cc(, bcc)?\)/.test(L) && /mgSend\(fd, 'lead'\)/.test(L) && /h:Reply-To/.test(L) && /type: 'email', body: 'Lead sheet emailed to '/.test(L));
const S=path.join(__dirname,'..','migrations/r510-lead-sheet-email-permission.sql');
if (fs.existsSync(S)) ok('server: send purpose lead = lead.edit (owner, manager)', /when ''lead''\s+then public\.app_perm_or_default\(''lead\.edit'', array\[''owner'',''manager''\]\)/.test(fs.readFileSync(S,'utf8')));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
