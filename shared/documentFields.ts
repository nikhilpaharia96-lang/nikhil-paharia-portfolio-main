/**
 * Maps the plain-JSON arguments an AI sends over MCP onto a Doc. Strict on purpose: unknown keys are rejected, every value is
 * type-checked and length-capped, so an AI can never store malformed documents. Pure; used by api/_lib/mcp.ts and tested directly.
 */
import { DOC_LABEL, type Doc, type DocType } from "./documents.js";

export class DocFieldError extends Error {}

const STR = (max: number) => ({ type: "string", maxLength: max });
const INT = (min = 0) => ({ type: "integer", minimum: min });
const STR_ARR = { type: "array", maxItems: 25, items: STR(300) };

/** JSON-schema properties shared by create_document and update_document. */
export const DOC_FIELD_PROPS: Record<string, unknown> = {
  client_name: STR(80), client_company: STR(80), client_phone: { type: "string", description: "10 digits" }, client_email: STR(120), client_address: STR(200),
  project_title: STR(120), notes: STR(800), signed: { type: "boolean", description: "Print Nikhil's signature on the PDF" },
  items: { type: "array", maxItems: 25, description: "Priced rows (invoice, proposal, change request)", items: { type: "object", properties: { item: STR(140), amount_inr: INT() }, required: ["item", "amount_inr"], additionalProperties: false } },
  tax_percent: { type: "number", minimum: 0, maximum: 100 }, tax_label: STR(12), paid_inr: INT(), due_days: INT(), payment_details: STR(400), upi: { type: "string", description: "UPI ID, e.g. name@bank; prints a scan-to-pay QR on invoices" },
  amount_inr: { ...INT(1), description: "Receipt: amount received" }, mode: STR(30), reference: STR(60), towards: STR(160), total_project_inr: INT(), previously_paid_inr: INT(),
  start_date: { type: "string", description: "YYYY-MM-DD" }, delivery_time: STR(60), scope: STR(800), fee_inr: { ...INT(1), description: "Agreement: project fee. AMC: monthly fee" }, months: INT(1),
  milestones: { type: "array", maxItems: 10, description: "Payment split; percents must add up to 100", items: { type: "object", properties: { label: STR(80), percent: { type: "integer", minimum: 0, maximum: 100 } }, required: ["label", "percent"], additionalProperties: false } },
  modules: { type: "array", maxItems: 12, items: { type: "object", properties: { name: STR(60), details: STR(600) }, required: ["name", "details"], additionalProperties: false } },
  purpose: STR(300), years: INT(1),
  delivered_on: { type: "string", description: "YYYY-MM-DD" }, deliverables: STR_ARR, handed_over: STR_ARR, support_days: INT(),
  business: STR(80), site: STR(80), email: STR(120), phone: { type: "string", description: "10 digits" }, address: STR(200),
  groups: { type: "array", maxItems: 20, description: "Clauses / sections. {{business}}, {{email}}, {{years}} etc. are filled in automatically", items: { type: "object", properties: { heading: STR(80), points: { type: "array", maxItems: 20, items: STR(900) } }, required: ["heading", "points"], additionalProperties: false } },
};

const STRING_MAP: Record<string, [keyof Doc, number]> = {
  client_name: ["clientName", 80], client_company: ["clientCompany", 80], client_email: ["clientEmail", 120], client_address: ["clientAddress", 200], project_title: ["projectTitle", 120],
  notes: ["notes", 800], tax_label: ["taxLabel", 12], payment_details: ["paymentDetails", 400], mode: ["mode", 30], reference: ["reference", 60], towards: ["towards", 160],
  delivery_time: ["deliveryTime", 60], scope: ["scope", 800], purpose: ["purpose", 300], business: ["business", 80], site: ["site", 80], email: ["email", 120], address: ["address", 200],
};
const DIGITS_MAP: Record<string, keyof Doc> = { client_phone: "clientPhone", phone: "phone" };
const DATE_MAP: Record<string, keyof Doc> = { start_date: "startDate", delivered_on: "deliveredOn" };
const INT_MAP: Record<string, [keyof Doc, number, number]> = {
  paid_inr: ["paid", 0, 100_000_000], due_days: ["dueDays", 0, 365], amount_inr: ["amount", 1, 100_000_000], total_project_inr: ["totalProject", 0, 100_000_000],
  previously_paid_inr: ["previouslyPaid", 0, 100_000_000], fee_inr: ["fee", 1, 100_000_000], months: ["months", 1, 36], years: ["years", 1, 10], support_days: ["supportDays", 0, 3650],
};
export const DOC_FIELD_KEYS = new Set([...Object.keys(STRING_MAP), ...Object.keys(DIGITS_MAP), ...Object.keys(DATE_MAP), ...Object.keys(INT_MAP), "tax_percent", "upi", "signed", "items", "milestones", "modules", "deliverables", "handed_over", "groups"]);

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const text = (k: string, v: unknown, max: number) => { if (typeof v !== "string") throw new DocFieldError(`${k} must be text.`); return v.trim().slice(0, max); };
const intIn = (k: string, v: unknown, lo: number, hi: number) => { if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi) throw new DocFieldError(`${k} must be a whole number between ${lo} and ${hi}.`); return v; };
const list = (k: string, v: unknown, max: number): unknown[] => { if (!Array.isArray(v) || v.length > max) throw new DocFieldError(`${k} must be a list of at most ${max}.`); return v; };

/** Returns a copy of `d` with the given AI arguments applied. Throws DocFieldError on anything unexpected. */
export function applyDocFields(d: Doc, a: Record<string, unknown>): Doc {
  const out: Record<string, unknown> = { ...d };
  for (const [k, v] of Object.entries(a)) {
    if (!DOC_FIELD_KEYS.has(k)) continue; // handled by the caller (type, id, …); truly unknown keys are caught by the tool's strict schema
    if (v === undefined) continue;
    if (k in STRING_MAP) { const [f, max] = STRING_MAP[k]; out[f] = text(k, v, max); }
    else if (k in DIGITS_MAP) { const s = text(k, v, 20).replace(/^\+?91/, "").replace(/\D/g, ""); out[DIGITS_MAP[k]] = s; }
    else if (k in DATE_MAP) { const s = text(k, v, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new DocFieldError(`${k} must be YYYY-MM-DD.`); out[DATE_MAP[k]] = s; }
    else if (k in INT_MAP) { const [f, lo, hi] = INT_MAP[k]; out[f] = intIn(k, v, lo, hi); }
    else if (k === "tax_percent") { if (typeof v !== "number" || v < 0 || v > 100) throw new DocFieldError("tax_percent must be 0–100."); out.taxPercent = v; }
    else if (k === "upi") out.upi = text(k, v, 60);
    else if (k === "signed") { if (typeof v !== "boolean") throw new DocFieldError("signed must be true or false."); out.signed = v; }
    else if (k === "items") out.items = list(k, v, 25).map((r) => { if (!isObj(r)) throw new DocFieldError("items rows must be objects."); return { item: text("item", r.item, 140), amount: intIn("amount_inr", r.amount_inr, 0, 100_000_000) }; });
    else if (k === "milestones") out.milestones = list(k, v, 10).map((r) => { if (!isObj(r)) throw new DocFieldError("milestones rows must be objects."); return { label: text("label", r.label, 80), percent: intIn("percent", r.percent, 0, 100) }; });
    else if (k === "modules") out.modules = list(k, v, 12).map((r) => { if (!isObj(r)) throw new DocFieldError("modules rows must be objects."); return { name: text("name", r.name, 60), details: text("details", r.details, 600) }; });
    else if (k === "deliverables" || k === "handed_over") out[k === "handed_over" ? "handedOver" : "deliverables"] = list(k, v, 25).map((x) => text(k, x, 300));
    else if (k === "groups") {
      let points = 0;
      out.groups = list(k, v, 20).map((g) => {
        if (!isObj(g)) throw new DocFieldError("groups rows must be objects.");
        const p = list("points", g.points, 20).map((x) => text("point", x, 900)); points += p.length;
        if (points > 80) throw new DocFieldError("Too many clause points (max 80).");
        return { heading: text("heading", g.heading, 80), points: p };
      });
    }
  }
  return out as unknown as Doc;
}

export const docSummary = (d: Doc, id: string) => ({
  id, type: d.type, label: DOC_LABEL[d.type], number: d.number || undefined, date: d.date,
  party: d.type === "privacy" || d.type === "terms" || d.type === "refund" || d.type === "contact" ? d.business : [d.clientName, d.clientCompany].filter(Boolean).join(", "),
  project: d.projectTitle || undefined,
});
export type { DocType };
