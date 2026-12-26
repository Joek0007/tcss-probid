// r673 — alert email budget rules (found 12/24: staging got a Mailgun key and sent a 99-alert backlog in 3 minutes,
// to an address that can't receive mail, using the whole shared daily limit of 100 — invoices then could not send,
// and the refused alerts were marked failed with no retry).
// Plain JavaScript syntax on purpose (no TypeScript types) so the Node test suite can run these exact functions.
//
// 1. An alert older than the age limit is skipped, never sent late (a backlog is not a reason to email).
// 2. An address that can never receive mail (.invalid / .example / .test / .localhost, or no "@") is skipped, not sent.
// 3. Alerts may use only part of the day's sending (the rest is kept for invoices, proposals, POs).
// 4. "Limit reached" from the mail service = keep the alert waiting and try again later; stop this run.
//    A temporary error (5xx / network) = try again later, up to 5 tries. Any other refusal = failed.

export function budgetSettings(s) {
  s = s || {};
  const num = (v, d) => { const n = Number(v); return (v === null || v === undefined || v === "" || !isFinite(n)) ? d : n; };
  return {
    maxAgeHours: Math.max(1, num(s.notifMaxAgeHours, 24)),
    dailyCap: Math.max(0, Math.floor(num(s.notifEmailDailyCap, 40))),
  };
}

export function isStale(createdAt, nowMs, maxAgeHours) {
  const t = Date.parse(String(createdAt || ""));
  if (!isFinite(t)) return false;
  return (nowMs - t) > maxAgeHours * 3600 * 1000;
}

export function undeliverable(addr) {
  const a = String(addr || "").trim().toLowerCase();
  const at = a.lastIndexOf("@");
  if (at < 1 || at === a.length - 1) return true;
  const dom = a.slice(at + 1);
  return /(^|\.)(invalid|example|test|localhost)$/.test(dom) || /^example\.(com|net|org)$/.test(dom);
}

// What to do with a Mailgun answer that was not OK.
// returns { state: 'held'|'failed', releaseAt?: iso, stopRun: bool, why: string }
export function onRefusal(status, bodyText, attempts, nowMs) {
  const txt = String(bodyText || "");
  const limit = status === 429 || /limit/i.test(txt) && /exceed|reached/i.test(txt);
  if (limit) {
    let when = NaN;
    const m = txt.match(/try again after ([^"\\}]+?UTC)/i);
    if (m) when = Date.parse(m[1]);
    if (!isFinite(when) || when <= nowMs) when = nowMs + 30 * 60 * 1000;
    return { state: "held", releaseAt: new Date(when + 60 * 1000).toISOString(), stopRun: true, why: "limit" };
  }
  const temporary = status === 0 || status >= 500;
  if (temporary && (attempts || 0) < 5) {
    return { state: "held", releaseAt: new Date(nowMs + 5 * 60 * 1000 * Math.max(1, attempts || 1)).toISOString(), stopRun: false, why: "temporary" };
  }
  return { state: "failed", stopRun: false, why: temporary ? "temporary_gave_up" : "refused" };
}
