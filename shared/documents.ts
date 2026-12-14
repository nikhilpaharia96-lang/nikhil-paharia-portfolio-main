/**
 * Documents module (admin): invoice, receipt, service agreement, NDA, handover certificate, and the three store policies.
 * Pure data + builders; no I/O. Each document is plain JSON so it can be saved in localStorage, and `toSpec` turns it into a DocSpec.
 */
import { OWNER, addDaysISO, longDate, splitMilestones, sumItems, bookStorePreset, type QuotationMilestone, type QuotationModule, type TermGroup } from "./quotation.js";
import type { Block, DocSpec } from "./docSpec.js";

export type DocType = "proposal" | "brief" | "invoice" | "receipt" | "change" | "amc" | "agreement" | "nda" | "handover" | "privacy" | "terms" | "refund" | "contact";
export const DOC_LABEL: Record<DocType, string> = {
  proposal: "Proposal", brief: "Project brief", invoice: "Invoice", receipt: "Payment receipt", change: "Change request", amc: "Maintenance (AMC)",
  agreement: "Service agreement", nda: "NDA", handover: "Handover certificate",
  privacy: "Privacy policy", terms: "Terms of service", refund: "Refund & shipping policy", contact: "Contact us page",
};
const PREFIX: Record<DocType, string> = { proposal: "PRO", brief: "BRF", invoice: "INV", receipt: "RCT", change: "CHG", amc: "AMC", agreement: "AGR", nda: "NDA", handover: "HOC", privacy: "PRV", terms: "TOS", refund: "RFD", contact: "CNT" };
/** Store pages written for the client's business (no number, no signature). */
export const isPolicy = (t: DocType) => t === "privacy" || t === "terms" || t === "refund" || t === "contact";

export interface DocLine { item: string; amount: number }
export interface Doc {
  type: DocType; number: string; date: string; signed: boolean;
  clientName: string; clientCompany: string; clientPhone: string; clientEmail: string; clientAddress: string;
  projectTitle: string;
  // invoice / proposal / change request (items = priced rows)
  items: DocLine[]; taxPercent: number; taxLabel: string; paid: number; dueDays: number; paymentDetails: string; notes: string;
  /** UPI ID printed as a scan-to-pay QR on invoices (optional) */
  upi: string;
  // receipt
  amount: number; mode: string; reference: string; towards: string; totalProject: number; previouslyPaid: number;
  // agreement
  startDate: string; deliveryTime: string; scope: string; modules: QuotationModule[]; fee: number; milestones: QuotationMilestone[];
  // amc
  months: number;
  // nda
  purpose: string; years: number;
  // handover
  deliveredOn: string; deliverables: string[]; handedOver: string[]; supportDays: number;
  // policies (business = the store the policy is for)
  business: string; site: string; email: string; phone: string; address: string;
  // agreement / nda / policies / handover: editable sections ({{tokens}} are filled when the PDF is built)
  groups: TermGroup[];
}

export const nextNumber = (type: DocType, date: string, existing: string[]): string => {
  const year = date.slice(0, 4), p = PREFIX[type];
  const re = new RegExp(`^${p}-${year}-(\\d{3,})$`);
  const max = existing.reduce((m, n) => { const x = re.exec(n); return x ? Math.max(m, Number(x[1])) : m; }, 0);
  return `${p}-${year}-${String(max + 1).padStart(3, "0")}`;
};

// ───────── money helpers ─────────
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const below100 = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const below1000 = (n: number) => (n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${below100(n % 100)}` : ""}` : below100(n));
/** 250000 → "Rupees Two Lakh Fifty Thousand Only" (Indian grouping). */
export function rupeesInWords(n: number): string {
  n = Math.max(0, Math.round(n));
  if (n === 0) return "Rupees Zero Only";
  const parts: string[] = [];
  for (const [div, name] of [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"]] as const) {
    const q = Math.floor(n / div); n %= div;
    if (q) parts.push(`${below1000(q)} ${name}`);
  }
  if (n) parts.push(below1000(n));
  return `Rupees ${parts.join(" ")} Only`;
}
export const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function invoiceTotals(d: Pick<Doc, "items" | "taxPercent" | "paid">) {
  const subtotal = sumItems(d.items.map((i) => ({ item: i.item, basis: "", amount: i.amount })));
  const tax = Math.round((subtotal * Math.max(0, d.taxPercent || 0)) / 100);
  const total = subtotal + tax;
  const paid = Math.max(0, Math.round(d.paid || 0));
  return { subtotal, tax, total, paid, balance: Math.max(0, total - paid) };
}

// ───────── validation ─────────
export const UPI_RE = /^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9]{1,}$/;

export function validateDoc(d: Doc): string[] {
  const e: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) e.push("Pick a valid date.");
  if (d.clientPhone && !/^\d{10}$/.test(d.clientPhone)) e.push("Client phone must be 10 digits.");
  if (d.clientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.clientEmail)) e.push("Client email looks invalid.");
  if (isPolicy(d.type)) {
    if (!d.business.trim()) e.push("Add the business / store name.");
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) e.push("Contact email looks invalid.");
  } else if (!d.clientName.trim() && !d.clientCompany.trim()) e.push("Add the client's name or company.");
  if (d.type === "invoice") {
    if (d.items.length === 0 || d.items.some((i) => !i.item.trim())) e.push("Every invoice row needs a description.");
    const t = invoiceTotals(d);
    if (t.total <= 0) e.push("Invoice total must be more than ₹0.");
    if (d.taxPercent < 0 || d.taxPercent > 100) e.push("Tax must be 0–100%.");
    if (t.paid > t.total) e.push("Amount already paid is more than the total.");
  }
  if (d.type === "receipt") {
    if (!(d.amount > 0)) e.push("Receipt amount must be more than ₹0.");
    if (d.totalProject > 0 && d.previouslyPaid + d.amount > d.totalProject) e.push("Paid so far plus this payment is more than the project total.");
  }
  if (d.type === "agreement") {
    if (!(d.fee > 0)) e.push("Project fee must be more than ₹0.");
    const pct = d.milestones.reduce((s, m) => s + (Number(m.percent) || 0), 0);
    if (d.milestones.length === 0 || pct !== 100) e.push(`Payment milestones add up to ${pct}%, not 100%.`);
  }
  if (d.type === "invoice" && d.upi && !UPI_RE.test(d.upi)) e.push("UPI ID looks invalid (example: name@bank).");
  if ((d.type === "proposal" || d.type === "change") && (d.items.length === 0 || d.items.some((i) => !i.item.trim()))) e.push("Add at least one priced row, each with a description.");
  if (d.type === "amc") {
    if (!(d.fee > 0)) e.push("Monthly fee must be more than ₹0.");
    if (!Number.isInteger(d.months) || d.months < 1 || d.months > 36) e.push("AMC period must be 1–36 months.");
  }
  if (d.type === "nda" && (!Number.isInteger(d.years) || d.years < 1 || d.years > 10)) e.push("Confidentiality period must be 1–10 years.");
  if (d.type === "handover" && d.deliverables.length === 0) e.push("List at least one deliverable.");
  if (d.groups.length > 20 || d.groups.reduce((n, g) => n + g.points.length, 0) > 80) e.push("Too many sections / points.");
  return e;
}

// ───────── token filling ─────────
export function fill(text: string, v: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (v[k] !== undefined && v[k] !== "" ? v[k] : `[${k}]`));
}
const vars = (d: Doc): Record<string, string> => ({
  business: d.business, site: d.site, email: d.email, phone: d.phone, address: d.address,
  client: [d.clientName, d.clientCompany].filter(Boolean).join(", "), developer: OWNER.name,
  purpose: d.purpose, years: String(d.years), effective: longDate(d.date),
});

// ───────── presets ─────────
const blank = (type: DocType, date: string, number: string): Doc => ({
  type, number, date, signed: true,
  clientName: "", clientCompany: "", clientPhone: "", clientEmail: "", clientAddress: "",
  projectTitle: "Online Book Store – E-commerce Website",
  items: [], taxPercent: 0, taxLabel: "GST", paid: 0, dueDays: 7, paymentDetails: "", notes: "", upi: "",
  amount: 0, mode: "UPI", reference: "", towards: "", totalProject: 0, previouslyPaid: 0,
  startDate: date, deliveryTime: "7–12 working days", scope: "", modules: [], fee: 0, milestones: [], 
  months: 12,
  purpose: "discussing and carrying out the website development project between the parties", years: 2,
  deliveredOn: date, deliverables: [], handedOver: [], supportDays: 15,
  business: "", site: "", email: "", phone: "", address: "", groups: [],
});

export function newDoc(type: DocType, date: string, existing: string[] = []): Doc {
  const d = blank(type, date, isPolicy(type) ? "" : nextNumber(type, date, existing));
  const q = bookStorePreset(date, "");
  switch (type) {
    case "invoice":
      d.items = [{ item: "Advance – Online Book Store website (30%)", amount: 1800 }];
      d.upi = OWNER.upi;
      d.paymentDetails = `UPI ID: ${OWNER.upi} (${OWNER.name})`;
      d.notes = "Thank you for your business."; break;
    case "receipt":
      d.towards = "Advance payment (30%) – Online Book Store website"; d.amount = 1800; d.totalProject = 6000; d.previouslyPaid = 0; break;
    case "agreement":
      d.scope = q.intro; d.modules = q.modules; d.fee = 6000; d.milestones = q.milestones; d.groups = q.termGroups; break;
    case "nda":
      d.groups = NDA_GROUPS; break;
    case "handover":
      d.deliverables = ["Customer website: catalogue, search, book pages, cart and checkout", "Admin dashboard: books, categories, stock and orders", "Razorpay payment integration with payment verification", "Meta Pixel and Google Analytics with Add to Cart and Purchase events"];
      d.handedOver = ["Admin login credentials", "Full source code", "Deployment on the client's domain and hosting", "Basic admin training"];
      d.notes = ""; break;
    case "proposal":
      d.items = [{ item: "Website design & development", amount: 4000 }, { item: "Admin dashboard & payments", amount: 2000 }];
      d.groups = PROPOSAL_GROUPS; break;
    case "brief": d.groups = BRIEF_GROUPS; d.signed = false; break;
    case "change":
      d.items = [{ item: "Additional feature: ____________________", amount: 0 }];
      d.deliveryTime = "Adds 2 working days"; d.notes = "Describe the requested change here."; break;
    case "amc":
      d.fee = 1000; d.months = 12;
      d.deliverables = ["Monthly security and software updates", "Bug fixes in the delivered website", "Monthly backup check", "Up to 2 hours of small content or price changes per month", "Priority support on WhatsApp"];
      d.groups = AMC_GROUPS; break;
    case "contact": d.groups = CONTACT_GROUPS; d.signed = false; break;
    case "privacy": d.groups = PRIVACY_GROUPS; break;
    case "terms": d.groups = TERMS_GROUPS; break;
    case "refund": d.groups = REFUND_GROUPS; break;
  }
  return d;
}

/** Copies client details, project and money from a saved quotation into a document. */
export function applyQuotation(d: Doc, q: { clientName: string; clientCompany: string; clientPhone: string; clientEmail: string; title: string; items: { item?: string; amount: number }[]; milestones: QuotationMilestone[]; modules: QuotationModule[]; intro: string; termGroups: TermGroup[] }): Doc {
  const total = sumItems(q.items.map((i) => ({ item: "", basis: "", amount: i.amount })));
  const first = splitMilestones(total, q.milestones)[0];
  const next: Doc = { ...d, clientName: q.clientName, clientCompany: q.clientCompany, clientPhone: q.clientPhone, clientEmail: q.clientEmail, projectTitle: q.title };
  if (d.type === "proposal") next.items = q.items.map((i) => ({ item: (i as { item?: string }).item || "Item", amount: i.amount }));
  if (d.type === "agreement") Object.assign(next, { fee: total, milestones: q.milestones, modules: q.modules, scope: q.intro, groups: q.termGroups });
  if (d.type === "invoice" && first) next.items = [{ item: `${first.label} (${first.percent}%) – ${q.title}`, amount: first.amount }];
  if (d.type === "receipt") Object.assign(next, { totalProject: total, towards: first ? `${first.label} (${first.percent}%) – ${q.title}` : q.title, amount: first?.amount ?? 0, previouslyPaid: 0 });
  return next;
}

// ───────── DocSpec builders ─────────
const P = (text: string, muted = false): Block => ({ t: "p", text, muted });
const clientLine = (d: Doc) => [d.clientName, d.clientCompany].filter(Boolean).join(", ") || "Client";
const clientBlock = (d: Doc) => [clientLine(d), d.clientAddress, [d.clientPhone && `+91 ${d.clientPhone}`, d.clientEmail].filter(Boolean).join(" | ")].filter(Boolean).join("\n");
const ownerBlock = `${OWNER.name}\n${OWNER.role}\n${OWNER.place}`;
const ownerContact = `${OWNER.whatsapp} (WhatsApp)\n${OWNER.site}`;

export function toSpec(d: Doc): DocSpec {
  const v = vars(d);
  const groupsBlock = (prefix: string): Block => ({ t: "groups", prefix, groups: d.groups.map((g) => ({ heading: fill(g.heading, v), points: g.points.filter((p) => p.trim()).map((p) => fill(p, v)) })).filter((g) => g.points.length) });

  switch (d.type) {
    case "invoice": {
      const t = invoiceTotals(d);
      const rows: string[][] = [["Description", "Amount"], ...d.items.map((i) => [i.item, rs(i.amount)])];
      if (d.taxPercent > 0) rows.push(["Subtotal", rs(t.subtotal)], [`${d.taxLabel || "Tax"} @ ${d.taxPercent}%`, rs(t.tax)]);
      rows.push(["Total", rs(t.total)]);
      if (t.paid > 0) rows.push(["Amount already paid", `− ${rs(t.paid)}`]);
      rows.push(["Balance due", rs(t.balance)]);
      return { kind: "INVOICE", title: "Invoice", subtitle: d.projectTitle,
        meta: [["Invoice No.", d.number, "Date", longDate(d.date)], ["Bill to", clientBlock(d), "Due date", longDate(addDaysISO(d.date, d.dueDays))], ["From", ownerBlock, "Contact", ownerContact]],
        blocks: [{ t: "table", cols: [{ w: 0.72, bold: false }, { w: 0.28, right: true }], rows, total: true },
          P(`Amount in words (balance due): ${rupeesInWords(t.balance)}`, true),
          { t: "h", text: "Payment details" }, P(d.paymentDetails.trim() || "Payment details will be shared on request."),
          ...(d.upi && UPI_RE.test(d.upi) && t.balance > 0 ? [{ t: "qr", value: upiLink(d.upi, t.balance, d.number), caption: `Scan to pay ${rs(t.balance)} with any UPI app\nUPI ID: ${d.upi}` } as Block] : []),
          ...(d.notes.trim() ? [P(d.notes, true)] : [])],
        signature: d.signed ? { left: null, right: "For Nikhil Paharia", signed: true } : null, footerId: d.number };
    }
    case "proposal": {
      const total = sumItems(d.items.map((i) => ({ item: i.item, basis: "", amount: i.amount })));
      return { kind: "PROPOSAL", title: "Project Proposal", subtitle: d.projectTitle,
        meta: [["Proposal No.", d.number, "Date", longDate(d.date)], ["Prepared for", clientBlock(d), "Prepared by", ownerBlock], ["Valid until", longDate(addDaysISO(d.date, 15)), "Investment", rs(total)]],
        blocks: [groupsBlock(""),
          { t: "h", text: "Investment" },
          { t: "table", cols: [{ w: 0.72 }, { w: 0.28, right: true }], rows: [["Item", "Amount"], ...d.items.map((i) => [i.item, rs(i.amount)]), ["Total investment", rs(total)]], total: true },
          P("This is a proposal, not a contract. A detailed quotation and service agreement follow once you approve the approach.", true)],
        signature: d.signed ? { left: null, right: "Prepared by", signed: true } : null, footerId: d.number };
    }
    case "brief":
      return { kind: "QUESTIONNAIRE", title: "Project Brief", subtitle: d.projectTitle,
        meta: [["Brief No.", d.number, "Date", longDate(d.date)], ["Client", clientBlock(d), "Developer", ownerBlock]],
        blocks: [P("Please answer the questions below (write on the lines, or reply on WhatsApp). The more detail you give, the faster and better the work."), { ...groupsBlock("") as Extract<Block, { t: "groups" }>, lines: true }],
        signature: null, footerId: d.number };
    case "change":
      { const total = sumItems(d.items.map((i) => ({ item: i.item, basis: "", amount: i.amount })));
      return { kind: "CHANGE REQUEST", title: "Change Request", subtitle: d.projectTitle,
        meta: [["Request No.", d.number, "Date", longDate(d.date)], ["Client", clientBlock(d), "Developer", ownerBlock], ["Extra cost", rs(total), "Timeline impact", d.deliveryTime || "None"]],
        blocks: [{ t: "h", text: "Requested change" }, P(d.notes || "—"),
          { t: "table", cols: [{ w: 0.72 }, { w: 0.28, right: true }], rows: [["Item", "Extra cost"], ...d.items.map((i) => [i.item, rs(i.amount)]), ["Total extra cost", rs(total)]], total: true },
          P("This change is outside the original scope. By signing, the Client approves the extra cost and timeline impact above; all other terms of the original quotation/agreement remain unchanged. Work on the change starts after approval, and the amount is payable as agreed with the next milestone unless stated otherwise.", true)],
        signature: { left: "Approved by (Client)", right: "Developer", signed: d.signed, date: longDate(d.date) }, footerId: d.number }; }
    case "amc":
      return { kind: "MAINTENANCE", title: "Maintenance Agreement (AMC)", subtitle: d.projectTitle,
        meta: [["AMC No.", d.number, "Date", longDate(d.date)], ["Client", clientBlock(d), "Developer", ownerBlock], ["Period", `${d.months} month${d.months > 1 ? "s" : ""} from ${longDate(d.startDate)}`, "Fee", `${rs(d.fee)} per month (${rs(d.fee * d.months)} for ${d.months} months)`]],
        blocks: [P(`This Maintenance Agreement is made on ${longDate(d.date)} between ${clientLine(d)} ("the Client") and ${OWNER.name} ("the Developer") for the maintenance of "${d.projectTitle}".`),
          { t: "h", text: "1. Services included" }, { t: "bullets", items: d.deliverables },
          { t: "h", text: "2. Fee" }, P(`${rs(d.fee)} per month, payable in advance on or before the start of each month. Total for the ${d.months}-month period: ${rs(d.fee * d.months)} (${rupeesInWords(d.fee * d.months)}).`),
          { t: "h", text: "3. Terms" }, groupsBlock("3.")],
        signature: { left: "Client", right: "Developer", signed: d.signed, date: longDate(d.date) }, footerId: d.number };
    case "receipt": {
      const balance = d.totalProject > 0 ? Math.max(0, d.totalProject - d.previouslyPaid - d.amount) : 0;
      const rows: string[][] = [["Received towards", "Amount"], [d.towards || d.projectTitle, rs(d.amount)]];
      if (d.totalProject > 0) { rows.push(["Project total", rs(d.totalProject)], ["Paid earlier", rs(d.previouslyPaid)], ["Balance remaining", rs(balance)]); }
      return { kind: "PAYMENT RECEIPT", title: "Receipt", subtitle: d.projectTitle,
        meta: [["Receipt No.", d.number, "Date", longDate(d.date)], ["Received from", clientBlock(d), "Payment mode", d.mode + (d.reference ? `\nRef: ${d.reference}` : "")], ["Received by", ownerBlock, "Contact", ownerContact]],
        blocks: [{ t: "table", cols: [{ w: 0.72 }, { w: 0.28, right: true }], rows },
          P(`Amount received: ${rs(d.amount)} (${rupeesInWords(d.amount)})`),
          P("Received with thanks. This receipt confirms the payment above; it is not an invoice.", true)],
        signature: d.signed ? { left: null, right: "Received by", signed: true } : null, footerId: d.number };
    }
    case "agreement": {
      const pays = splitMilestones(d.fee, d.milestones);
      return { kind: "AGREEMENT", title: "Service Agreement", subtitle: d.projectTitle,
        meta: [["Agreement No.", d.number, "Date", longDate(d.date)], ["Client", clientBlock(d), "Developer", ownerBlock], ["Start date", longDate(d.startDate), "Delivery", d.deliveryTime]],
        blocks: [
          P(`This Service Agreement is made on ${longDate(d.date)} between ${clientLine(d)} ("the Client") and ${OWNER.name}, ${OWNER.place} ("the Developer"). The Developer agrees to provide, and the Client agrees to pay for, the services described below on the terms of this agreement.`),
          { t: "h", text: "1. Project and Scope of Work" }, ...(d.scope.trim() ? [P(d.scope)] : []),
          ...(d.modules.length ? [{ t: "table", cols: [{ w: 0.26, bold: true }, { w: 0.74 }], rows: [["Module", "Inclusions"], ...d.modules.map((m) => [m.name, m.details])] } as Block] : []),
          { t: "h", text: "2. Fees and Payment Schedule" },
          { t: "table", cols: [{ w: 0.6 }, { w: 0.14 }, { w: 0.26, right: true }], rows: [["Milestone", "Share", "Amount (INR)"], ...pays.map((p) => [p.label, `${p.percent}%`, rs(p.amount)]), ["Total fee", "100%", rs(d.fee)]], total: true },
          { t: "h", text: "3. Terms and Conditions" }, groupsBlock("3."),
        ],
        signature: { left: "Client", right: "Developer", signed: d.signed, date: longDate(d.date) }, footerId: d.number };
    }
    case "nda":
      return { kind: "CONFIDENTIALITY", title: "Non-Disclosure Agreement", subtitle: "Mutual NDA",
        meta: [["NDA No.", d.number, "Effective date", longDate(d.date)], ["Party 1 (Developer)", ownerBlock, "Party 2 (Client)", clientBlock(d)], ["Purpose", fill("{{purpose}}", v), "Term", `${d.years} year${d.years > 1 ? "s" : ""}`]],
        blocks: [P(`This Non-Disclosure Agreement is made on ${longDate(d.date)} between ${OWNER.name} and ${clientLine(d)} (together "the Parties") for the purpose of ${fill("{{purpose}}", v)}.`), groupsBlock("")],
        signature: { left: "Client", right: "Developer", signed: d.signed, date: longDate(d.date) }, footerId: d.number };
    case "handover":
      return { kind: "COMPLETION", title: "Handover Certificate", subtitle: d.projectTitle,
        meta: [["Certificate No.", d.number, "Date", longDate(d.date)], ["Client", clientBlock(d), "Delivered by", ownerBlock], ["Delivered on", longDate(d.deliveredOn), "Free support until", longDate(addDaysISO(d.deliveredOn, d.supportDays))]],
        blocks: [P(`This certifies that ${OWNER.name} has completed and handed over the project "${d.projectTitle}" to ${clientLine(d)} on ${longDate(d.deliveredOn)}.`),
          { t: "h", text: "Deliverables" }, { t: "bullets", items: d.deliverables },
          ...(d.handedOver.length ? [{ t: "h", text: "Assets and access handed over" } as Block, { t: "bullets", items: d.handedOver } as Block] : []),
          { t: "h", text: "Support" }, P(`${d.supportDays} days of free technical support from the delivery date cover bugs and errors in the delivered scope. New features and changes are charged separately.`),
          ...(d.notes.trim() ? [{ t: "h", text: "Notes" } as Block, P(d.notes)] : []),
          { t: "h", text: "Client acceptance" }, P("The Client confirms that the deliverables above have been received, tested and accepted, and that the project is complete subject to the support terms above.")],
        signature: { left: "Accepted by (Client)", right: "Delivered by", signed: d.signed, date: longDate(d.deliveredOn) }, footerId: d.number };
    default: {
      const title = d.type === "privacy" ? "Privacy Policy" : d.type === "terms" ? "Terms of Service" : d.type === "contact" ? "Contact Us" : "Refund, Cancellation & Shipping Policy";
      return { kind: "POLICY", title, subtitle: d.business,
        meta: [["Business", d.business, d.type === "contact" ? "Updated" : "Effective date", longDate(d.date)], ["Website", d.site || "—", "Contact", [d.email, d.phone && `+91 ${d.phone}`].filter(Boolean).join("\n") || "—"], ["Address", d.address || "—", "Prepared by", `${OWNER.name}\n${OWNER.site}`]],
        blocks: [groupsBlock("")], signature: null, footerId: `${title} · ${d.business}` };
    }
  }
}

// ───────── clause libraries (editable in the UI; {{tokens}} are filled at build time) ─────────
export const NDA_GROUPS: TermGroup[] = [
  { heading: "Confidential information", points: ["\"Confidential Information\" means any non-public business, technical or financial information that one Party (the Discloser) shares with the other (the Recipient) in connection with the purpose above, whether written, oral or electronic, including business plans, pricing, customer and supplier data, source code, designs, credentials and access details."] },
  { heading: "Obligations of the recipient", points: ["Keep the Confidential Information strictly confidential and use it only for the purpose above.", "Not disclose it to any third party, except to employees or contractors who need to know it and are bound by equal confidentiality duties.", "Protect it with at least the same care as the Recipient uses for its own confidential information, and no less than reasonable care."] },
  { heading: "Exclusions", points: ["Confidentiality does not apply to information that is or becomes public without the Recipient's fault, was already known to the Recipient, is independently developed, or is received lawfully from a third party without restriction.", "Disclosure required by law, court order or a government authority is allowed, provided the Recipient informs the Discloser first where legally permitted."] },
  { heading: "Term", points: ["This agreement starts on {{effective}} and the confidentiality duties continue for {{years}} year(s) from that date, or from the end of the project if later."] },
  { heading: "Return or deletion", points: ["On written request, or when the project ends, the Recipient will return or securely delete the Confidential Information and confirm this in writing, except copies it must keep by law."] },
  { heading: "Ownership and no licence", points: ["All Confidential Information remains the property of the Discloser. Nothing in this agreement grants any licence or right in it, other than for the stated purpose."] },
  { heading: "Remedies", points: ["The Parties agree that a breach may cause harm that money alone cannot repair, and the Discloser may seek injunctive relief in addition to any other remedy available in law."] },
  { heading: "Governing law", points: ["This agreement is governed by the laws of India. Disputes will first be discussed in good faith; failing that, the courts at Guwahati, Assam will have jurisdiction.", "This agreement is the whole understanding between the Parties on confidentiality and can be changed only in writing signed by both."] },
];

export const PRIVACY_GROUPS: TermGroup[] = [
  { heading: "Who we are", points: ["This Privacy Policy explains how {{business}} (\"we\", \"us\") collects, uses and protects your personal information when you visit {{site}} or place an order. Contact: {{email}}, {{phone}}, {{address}}."] },
  { heading: "Information we collect", points: ["Details you give us: name, phone number, email address, delivery address and order details when you check out or contact us.", "Payment information: payments are processed by Razorpay. We do not see or store your card, UPI PIN or net-banking credentials; we receive only the payment status and reference.", "Automatic information: device and browser type, pages viewed, and approximate location, collected through cookies and analytics tools such as Google Analytics and Meta Pixel."] },
  { heading: "How we use your information", points: ["To process and deliver orders, confirm payments, and send order updates.", "To respond to your enquiries and provide support, including on WhatsApp.", "To improve the website and, where permitted, to measure and show relevant advertising.", "To meet legal, tax and accounting obligations and to prevent fraud."] },
  { heading: "Sharing", points: ["We do not sell your personal information. We share it only with service providers needed to run the store: payment gateway (Razorpay), courier and delivery partners, hosting, and analytics and advertising platforms.", "We may disclose information when required by law or a government authority."] },
  { heading: "Cookies", points: ["We use cookies and similar technologies to keep your cart, understand how the site is used, and measure advertising. You can block or delete cookies in your browser settings; some features may then not work properly."] },
  { heading: "Retention and security", points: ["We keep order and account information for as long as needed for the purposes above and as required by law. We use reasonable technical and organisational safeguards, but no online system is completely secure."] },
  { heading: "Your rights", points: ["You may ask us to access, correct or delete your personal information, or withdraw consent for marketing messages, by writing to {{email}}. We will respond within a reasonable time, as required by the Information Technology Act, 2000 and the Digital Personal Data Protection Act, 2023, as applicable."] },
  { heading: "Children", points: ["Our store is not meant for children under 18 to buy on their own, and we do not knowingly collect their personal information."] },
  { heading: "Changes and grievances", points: ["We may update this policy from time to time; the effective date above shows the latest version.", "For questions or complaints about your data, write to {{email}}."] },
];

export const TERMS_GROUPS: TermGroup[] = [
  { heading: "Acceptance", points: ["By using {{site}} or placing an order with {{business}}, you agree to these Terms of Service. If you do not agree, please do not use the website."] },
  { heading: "Products and pricing", points: ["We try to describe and price all books accurately, but errors can occur. Prices are in Indian Rupees and may change without notice. If an order is placed at a wrong price or for an item that is out of stock, we may cancel it and refund any payment."] },
  { heading: "Orders", points: ["An order is accepted only when we confirm it. We may refuse or cancel an order for reasons such as stock availability, suspected fraud or an unserviceable address."] },
  { heading: "Payments", points: ["Payments are made online through Razorpay using the methods shown at checkout. You confirm that you are authorised to use the payment method you choose."] },
  { heading: "Shipping and delivery", points: ["Delivery follows our Refund, Cancellation & Shipping Policy. Delivery times are estimates and depend on the courier and your location."] },
  { heading: "Intellectual property", points: ["All content on the website, including text, images, logos and design, belongs to {{business}} or its licensors. You may not copy or reuse it without written permission. Book covers and descriptions belong to their respective publishers and authors."] },
  { heading: "Acceptable use", points: ["You agree not to misuse the website, attempt unauthorised access, upload harmful code, or use it for unlawful purposes."] },
  { heading: "Limitation of liability", points: ["To the extent permitted by law, {{business}} is not liable for indirect or consequential losses, or for delays or failures caused by events beyond our control. Our total liability for any order is limited to the amount you paid for it."] },
  { heading: "Governing law", points: ["These terms are governed by the laws of India. Courts at Guwahati, Assam have jurisdiction, subject to any consumer rights you have under law."] },
  { heading: "Changes and contact", points: ["We may update these terms; the effective date above shows the latest version. Questions: {{email}}, {{phone}}."] },
];

export const REFUND_GROUPS: TermGroup[] = [
  { heading: "Cancellation", points: ["You can cancel an order before it is dispatched by contacting us at {{email}} or {{phone}} with your order number. Once an order has been dispatched, it cannot be cancelled, but you may return it as described below."] },
  { heading: "Returns and replacements", points: ["If you receive a damaged, defective or wrong book, contact us within 7 days of delivery with your order number and clear photos. We will arrange a replacement or refund after verification.", "We do not accept returns for books that are used, written on, damaged by the customer, or returned without original packaging, and we do not accept change-of-mind returns unless stated at the time of sale."] },
  { heading: "Refunds", points: ["Approved refunds are made to the original payment method through Razorpay within 5–7 working days of approval; your bank may take additional time to show it.", "If a payment is deducted but the order fails, the amount is automatically refunded to your account, normally within 5–7 working days."] },
  { heading: "Shipping", points: ["Orders are usually dispatched within 2–3 working days and delivered within 5–10 working days, depending on your location and the courier. Shipping charges, if any, are shown at checkout.", "We ship across India to serviceable pin codes. You will receive tracking details by SMS, email or WhatsApp once the order is dispatched."] },
  { heading: "Delivery issues", points: ["Please provide a complete and correct address and phone number. We are not responsible for delays caused by incorrect details or by events outside our control. If delivery fails repeatedly, the order may be returned to us and refunded after deducting shipping costs."] },
  { heading: "Contact", points: ["For any question about cancellations, returns, refunds or delivery, contact {{business}} at {{email}} or {{phone}}."] },
];

/** Milestone amounts only (for the UI). */
export const splitMilestonesSafe = (fee: number, m: QuotationMilestone[]): number[] => splitMilestones(fee, m).map((x) => x.amount);

export const upiLink = (upi: string, amount: number, note: string) =>
  `upi://pay?pa=${encodeURIComponent(upi).replace(/%40/g, "@")}&pn=${encodeURIComponent(OWNER.name)}&am=${Math.round(amount)}&cu=INR&tn=${encodeURIComponent(note)}`;

/** WhatsApp text for a payment reminder on an invoice. Friendly before the due date, firmer after it. */
export function reminderText(d: Doc, today: string): string {
  const t = invoiceTotals(d);
  const due = addDaysISO(d.date, d.dueDays);
  const name = d.clientName || d.clientCompany || "";
  const overdue = today > due;
  const pay = d.upi && UPI_RE.test(d.upi) ? ` You can pay by UPI to ${d.upi}.` : "";
  const head = `Hello${name ? ` ${name}` : ""},`;
  const body = overdue
    ? ` this is a reminder that invoice ${d.number} for "${d.projectTitle}" was due on ${longDate(due)} and a balance of ${rs(t.balance)} is still pending. Kindly clear it at your earliest convenience.${pay}`
    : ` a gentle reminder that invoice ${d.number} for "${d.projectTitle}" (balance ${rs(t.balance)}) is due on ${longDate(due)}.${pay}`;
  return `${head}${body} If you have already paid, please share the payment reference. Thank you! — ${OWNER.name}`;
}

/** Totals across saved quotations and documents (this browser only). */
export function summarize(quotes: { status: string; items: { amount: number }[] }[], docs: Doc[]) {
  const q = (st: string) => quotes.filter((x) => x.status === st);
  const val = (l: typeof quotes) => l.reduce((n, x) => n + sumItems(x.items.map((i) => ({ item: "", basis: "", amount: i.amount }))), 0);
  const invoiced = docs.filter((d) => d.type === "invoice").reduce((n, d) => n + invoiceTotals(d).total, 0);
  const received = docs.filter((d) => d.type === "receipt").reduce((n, d) => n + Math.max(0, d.amount), 0);
  return {
    quotes: { total: quotes.length, sent: q("sent").length, accepted: q("accepted").length, declined: q("declined").length, openValue: val(q("sent")), wonValue: val(q("accepted")) },
    invoiced, received, pending: Math.max(0, invoiced - received),
  };
}

export const PROPOSAL_GROUPS: TermGroup[] = [
  { heading: "Overview", points: ["Thank you for the opportunity. This proposal outlines how I will build your project, what you will get, and the investment required."] },
  { heading: "Understanding your needs", points: ["Your business needs a reliable online presence that is easy for customers to use and easy for you to manage.", "Goals: attract more customers, make ordering or enquiry simple, and give you control of your content and orders."] },
  { heading: "Proposed approach", points: ["Discovery: a short call to confirm requirements, content and branding.", "Design: mobile-first designs shared for your feedback before development.", "Build: development in stages with regular updates; you review a working version before launch.", "Launch: testing, deployment on your domain and hosting, training and handover."] },
  { heading: "What you will get", points: ["A responsive website that works on mobile, tablet and desktop.", "An admin dashboard to manage your content, products and orders.", "Secure online payments, analytics and tracking set up.", "15 days of free technical support after delivery."] },
  { heading: "Timeline", points: ["Typically 7–12 working days from receipt of the advance and all required content."] },
  { heading: "Why work with me", points: ["Direct communication with the developer who builds your project — no middlemen.", "Clear, fixed pricing and a written quotation before any work starts.", "Based in Guwahati, Assam, available on WhatsApp."] },
  { heading: "Next steps", points: ["Reply on WhatsApp to approve the approach. I will then send the formal quotation and service agreement."] },
];

export const BRIEF_GROUPS: TermGroup[] = [
  { heading: "About your business", points: ["Business name and what you sell or offer?", "Who are your customers (age, location, interests)?", "Who are your main competitors, and what do you like or dislike about their websites?"] },
  { heading: "Goals", points: ["What should the website achieve in the first 6 months (sales, enquiries, brand)?", "What are the top 3 things a visitor must be able to do?"] },
  { heading: "Content and products", points: ["Roughly how many products or pages will you start with?", "Do you have images, logo, brand colours and descriptions ready? If not, who will provide them?", "Do you have a domain name and hosting? Please share details."] },
  { heading: "Features", points: ["Which features do you need (search, cart, online payment, WhatsApp, reviews, blog)?", "Which payment methods do you want to accept (UPI, cards, cash on delivery)?", "How will delivery or shipping work, and what are the charges?"] },
  { heading: "Design", points: ["Please share 2–3 websites you like and what you like about them.", "Any colours, fonts or styles you want to use or avoid?"] },
  { heading: "Timeline and budget", points: ["When would you like to launch?", "Do you have any fixed deadlines (festival, event, season)?", "Who will review and approve work on your side?"] },
];

export const AMC_GROUPS: TermGroup[] = [
  { heading: "Scope and limits", points: ["Maintenance covers the delivered website only. New features, redesigns, new pages beyond the included hours, and work on third-party platforms are quoted separately.", "Hosting, domain, SSL and third-party subscriptions are separate and are borne by the client."] },
  { heading: "Response", points: ["Requests are accepted on WhatsApp or email on working days. Critical issues (site down, payments failing) are looked at within 1 working day; other requests within 3 working days."] },
  { heading: "Payment", points: ["The monthly fee is payable in advance. If payment is delayed by more than 7 days, maintenance may be paused until it is received.", "Unused hours do not carry over to the next month."] },
  { heading: "Term and renewal", points: ["This agreement runs for the period stated and may be renewed in writing. Either party may end it with 30 days' written notice; fees already paid for the current month are not refundable."] },
  { heading: "Liability", points: ["The developer will provide services with reasonable skill and care. Liability is limited to the fees paid for the current month. The developer is not responsible for outages or losses caused by third-party services, hosting or client changes."] },
  { heading: "Governing law", points: ["This agreement is governed by the laws of India. Courts at Guwahati, Assam have jurisdiction."] },
];

export const CONTACT_GROUPS: TermGroup[] = [
  { heading: "Get in touch", points: ["{{business}} — we are happy to help with orders, delivery, returns and any other question.", "Email: {{email}}", "Phone / WhatsApp: {{phone}}", "Address: {{address}}"] },
  { heading: "Support hours", points: ["Monday to Saturday, 10:00 AM to 7:00 PM (IST). We reply to messages within 1 working day."] },
  { heading: "Order and payment queries", points: ["Please keep your order number and the email or phone number used at checkout ready so we can help you quickly. For payment issues, share the payment reference shown in your confirmation or bank message."] },
  { heading: "Grievance", points: ["For complaints about your order or personal data, write to {{email}} with the subject \"Grievance\". We will acknowledge within 2 working days and aim to resolve within 15 days."] },
];
