// r594: the "unfinished quote — Resume?" reminders are gone (banner, start-up "Recover draft", the browser copy behind them)
const assert=require('assert'),fs=require('fs');
const Q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'), H=fs.readFileSync(__dirname+'/../index.html','utf8');
assert.ok(/function _checkQQDraftOnLogin\(\) \{\s*try \{ localStorage\.removeItem\(QQ_DRAFT_KEY\); \} catch\(e\) \{\}\s*return;/.test(Q), 'sign-in: old copy thrown away, no banner');
assert.ok(/function qqHasRecoverableDraft\(\)\{\s*return false;/.test(Q), 'start-up: never asks to recover');
assert.ok(/function saveQQDraft\(\)\{[\s\S]{0,400}if \(typeof _qqDirty !== 'undefined' && !_qqDirty\) return;\s*return;/.test(Q) && !/localStorage\.setItem\(QQ_DRAFT_KEY/.test(Q), 'no browser copy written');
assert.ok(!/saved locally — resume it next time/.test(H), 'leave-page text no longer promises a resume');
assert.ok(/const QQ_DRAFT_KEY = [^\n]+\ntry \{ localStorage\.removeItem\(QQ_DRAFT_KEY\); \} catch\(e\) \{\}/.test(Q), 'r595: old copy cleared on every start');
console.log('r594: quote resume reminders removed');
