// r473: alert emails name the RECORD's company (Joe 12/12: an alert about a DCC quote came from "TCSS ProBid" right
// before the customer email from "Davis Coastal Cabling" — the team took it for a mistake). Which company: the record's
// letterhead (brand) when it has one, else its owning company (owner_co). Names come from the companies registry
// (short_name), never a literal. Records with no company (clock, absence…) keep the Settings sender.

// module → table holding the record (only tables that carry owner_co; brand where the table has it)
export const MODULE_TABLES: Record<string, { table: string; brand: boolean }> = {
  quote: { table: "quotes", brand: false },
  qapproval: { table: "quotes", brand: false },
  wo: { table: "work_orders", brand: true },
  job: { table: "work_orders", brand: true },
  po: { table: "purchase_orders", brand: true },
  inv: { table: "app_invoices", brand: false },
  ct: { table: "recurring_contracts", brand: false },
  contract: { table: "contracts", brand: false },
  customer: { table: "customers", brand: false },
  contact: { table: "contacts", brand: false },
  lead: { table: "leads", brand: false },
  rfq: { table: "rfqs", brand: false },
};

// record row → company code (letterhead first, then owner) — only codes that are in the registry count
export function pickCompany(rec: any, registry: Record<string, any>): string {
  if (!rec) return "";
  const b = String(rec.brand || "").trim(), o = String(rec.owner_co || "").trim();
  if (b && registry[b]) return b;
  if (o && registry[o]) return o;
  return "";
}

// the address part of a From line: "Name <a@b>" → "a@b"; a bare address stays as is
export function fromAddress(from: string): string {
  const m = String(from || "").match(/<([^>]+)>/);
  return (m ? m[1] : String(from || "")).trim();
}

// From line for one alert: company known → "<short name> ProBid <the Settings sender's address>"; else the Settings sender
export function alertFromFor(baseFrom: string, co: string, registry: Record<string, any>): string {
  const c = co && registry[co];
  const short = c ? String(c.short_name || c.name || "").trim() : "";
  if (!short) return baseFrom;
  const addr = fromAddress(baseFrom);
  return addr ? (short + " ProBid <" + addr + ">") : baseFrom;
}

// footer name: "<short name> ProBid" for a record's company, else the given default
export function brandFor(defaultName: string, co: string, registry: Record<string, any>): string {
  const c = co && registry[co];
  const short = c ? String(c.short_name || c.name || "").trim() : "";
  return short ? short + " ProBid" : defaultName;
}
