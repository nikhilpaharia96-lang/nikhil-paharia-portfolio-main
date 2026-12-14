/**
 * Quotation module (admin): pure data model + maths, shared by the admin UI, the PDF builder and the tests.
 * No I/O here. Amounts are whole rupees.
 */

export interface QuotationItem { item: string; basis: string; amount: number }
export interface QuotationMilestone { label: string; percent: number }
export interface QuotationPhase { phase: string; duration: string }
export interface TermGroup { heading: string; points: string[] }
export interface QuotationModule { name: string; details: string }

export type TemplateId = "bookstore" | "restaurant" | "business";
export const TEMPLATE_IDS: TemplateId[] = ["bookstore", "restaurant", "business"];

export type QuotationStatus = "draft" | "sent" | "accepted" | "declined";
export const STATUSES: QuotationStatus[] = ["draft", "sent", "accepted", "declined"];

export interface Quotation {
  number: string;
  date: string;          // YYYY-MM-DD
  validDays: number;
  clientName: string;
  clientCompany: string;
  clientPhone: string;   // 10 digits, optional
  clientEmail: string;
  title: string;
  subtitle: string;
  intro: string;
  modules: QuotationModule[];
  items: QuotationItem[];
  commercialNote: string;
  milestones: QuotationMilestone[];
  timeline: QuotationPhase[];
  timelineNote: string;
  termGroups: TermGroup[];
  signed: boolean;       // print Nikhil's signature on the PDF
  /** Optional monthly (recurring) services, e.g. social media management. Not part of the one-time total or payment split. */
  recurring: QuotationItem[];
  status: QuotationStatus;
  /** Which template this quotation started from; the shareable link stores only what differs from it. */
  template: TemplateId;
}

export const OWNER = {
  name: "Nikhil Paharia",
  role: "Full-Stack Web Developer",
  place: "Guwahati, Assam, India",
  whatsapp: "+91 93957 22454",
  /** Default UPI ID printed as the scan-to-pay QR on invoices (can be changed per invoice). */
  upi: "9395722454@nyes",
  site: "www.nikhilpaharia.online",
} as const;

export const MAX_ITEMS = 25;
export const MAX_GROUPS = 12;
export const MAX_TERMS = 50; // total points across all groups
export const countTerms = (g: TermGroup[]) => g.reduce((n, x) => n + x.points.length, 0);

/** Older saved quotations had a flat `terms: string[]`; fold it into one group so they still open. */
export function normalizeQuotation(raw: unknown): Quotation {
  const q = { ...(raw as Record<string, unknown>) } as unknown as Quotation & { terms?: string[] };
  if (!Array.isArray(q.recurring)) q.recurring = [];
  if (!STATUSES.includes(q.status)) q.status = "draft";
  if (!TEMPLATE_IDS.includes(q.template)) q.template = "bookstore";
  if (!Array.isArray(q.termGroups)) q.termGroups = Array.isArray(q.terms) && q.terms.length ? [{ heading: "General", points: q.terms }] : [];
  delete q.terms;
  return q;
}

export const sumItems = (items: QuotationItem[]) => items.reduce((s, i) => s + (Number.isFinite(i.amount) ? Math.max(0, Math.round(i.amount)) : 0), 0);

/** Splits `total` by percent. Rounding drift is put on the last milestone so the amounts always add up to the total. */
export function splitMilestones(total: number, milestones: QuotationMilestone[]): { label: string; percent: number; amount: number }[] {
  let running = 0;
  return milestones.map((m, i) => {
    const amount = i === milestones.length - 1 ? Math.max(0, total - running) : Math.round((total * m.percent) / 100);
    running += amount;
    return { label: m.label, percent: m.percent, amount };
  });
}

export const percentTotal = (m: QuotationMilestone[]) => m.reduce((s, x) => s + (Number(x.percent) || 0), 0);

export function addDaysISO(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

/** QTN-2026-001 style number; `existing` are previously issued numbers so the sequence continues per year. */
export function nextQuotationNumber(date: string, existing: string[]): string {
  const year = date.slice(0, 4);
  const re = new RegExp(`^QTN-${year}-(\\d{3,})$`);
  const max = existing.reduce((m, n) => { const x = re.exec(n); return x ? Math.max(m, Number(x[1])) : m; }, 0);
  return `QTN-${year}-${String(max + 1).padStart(3, "0")}`;
}

/** Returns a list of problems; empty means the quotation can be issued. */
export function validateQuotation(q: Quotation): string[] {
  const errs: string[] = [];
  if (!q.title.trim()) errs.push("Add a project title.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date)) errs.push("Pick a valid date.");
  if (!Number.isInteger(q.validDays) || q.validDays < 1 || q.validDays > 365) errs.push("Validity must be 1–365 days.");
  if (q.clientPhone && !/^\d{10}$/.test(q.clientPhone)) errs.push("Client phone must be 10 digits.");
  if (q.clientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.clientEmail)) errs.push("Client email looks invalid.");
  if (q.items.length === 0 || q.items.length > MAX_ITEMS) errs.push(`Add 1–${MAX_ITEMS} pricing rows.`);
  if (q.items.some((i) => !i.item.trim())) errs.push("Every pricing row needs a name.");
  if (q.items.some((i) => !Number.isFinite(i.amount) || i.amount < 0)) errs.push("Amounts must be zero or more.");
  if (sumItems(q.items) <= 0) errs.push("Total must be more than ₹0.");
  if (q.milestones.length === 0) errs.push("Add at least one payment milestone.");
  else if (percentTotal(q.milestones) !== 100) errs.push(`Payment milestones add up to ${percentTotal(q.milestones)}%, not 100%.`);
  if (q.recurring.some((r) => !r.item.trim() || !Number.isFinite(r.amount) || r.amount < 0)) errs.push("Monthly rows need a name and a valid amount.");
  if (q.termGroups.length > MAX_GROUPS || countTerms(q.termGroups) > MAX_TERMS) errs.push(`At most ${MAX_GROUPS} term groups and ${MAX_TERMS} points.`);
  return errs;
}

/** Starting point: the Online Book Store quotation. */
export function bookStorePreset(date: string, number: string): Quotation {
  return {
    number, date, validDays: 15,
    clientName: "", clientCompany: "", clientPhone: "", clientEmail: "",
    title: "Online Book Store – E-commerce Website",
    subtitle: "E-commerce website with admin dashboard and Razorpay payments",
    intro: "I will design, develop and deploy a complete online book store for the client, with a customer website, a secure admin dashboard, Razorpay payment integration and marketing tracking. The scope covers:",
    modules: [
      { name: "Customer website", details: "Premium homepage design, book catalogue and categories, book search, individual book details page (images, author, description, pricing), Add to Cart, customer checkout form, contact and WhatsApp enquiry option, mobile, tablet and desktop responsive design." },
      { name: "Admin dashboard", details: "Secure admin login; add, edit and delete books; upload cover images; manage categories; update stock; view customer orders and contact details; update order status." },
      { name: "Payment integration", details: "Razorpay payment gateway, UPI and card payment support (subject to gateway approval), payment status verification and order confirmation." },
      { name: "Marketing integration", details: "Meta Pixel, Google Analytics, basic visitor tracking, Add to Cart and Purchase event tracking." },
      { name: "Delivery", details: "Basic admin training, deployment support on client-provided domain and hosting, and 15 days of free technical support after delivery." },
    ],
    items: [
      { item: "Website UI/UX Design", basis: "Premium, mobile-first design", amount: 1000 },
      { item: "Frontend Development", basis: "Customer website, cart and checkout", amount: 1500 },
      { item: "Backend & Database", basis: "Books, orders, stock and customer data", amount: 1000 },
      { item: "Admin Dashboard", basis: "Secure panel for books, stock and orders", amount: 1000 },
      { item: "Payment Integration", basis: "Razorpay with payment verification", amount: 1000 },
      { item: "Pixel & Analytics", basis: "Meta Pixel, Google Analytics, events", amount: 500 },
    ],
    commercialNote: "The project cost is a fixed total for the full scope above. Payment gateway charges, domain and hosting are separate and are borne by the client. All amounts are in Indian Rupees.",
    milestones: [
      { label: "Advance, to start work", percent: 30 },
      { label: "On completion of development", percent: 40 },
      { label: "Before final delivery and handover", percent: 30 },
    ],
    timeline: [
      { phase: "Requirement sign-off, UI/UX design", duration: "Day 1 to 2" },
      { phase: "Core development: website, admin dashboard, database", duration: "Day 3 to 8" },
      { phase: "Razorpay and Pixel/Analytics integration, testing and fixes", duration: "Day 9 to 11" },
      { phase: "Final review, deployment, admin training and handover", duration: "Day 12" },
    ],
    timelineNote: "Indicative timeline of 7–12 working days from receipt of the advance and all required inputs (book list, images, branding, domain and hosting access, Razorpay account details).",
    termGroups: [
      { heading: "Scope & changes", points: [
        "The project cost is fixed for the scope in Section 1. Anything not listed there (extra pages, new features, custom integrations, data entry of the full book catalogue, copywriting, photography, logo or branding work) is out of scope and will be quoted separately.",
        "Change requests after design approval that alter the agreed scope are charged extra and may extend the timeline.",
        "Two rounds of minor revisions (text, colours, spacing, image swaps) are included at the design stage. Further revisions are charged at an agreed rate.",
      ] },
      { heading: "Client responsibilities", points: [
        "The client provides the book list, cover images, prices, branding, domain and hosting access, and Razorpay account details and KYC in time. The client is responsible for the accuracy and legal right to use all content supplied.",
        "Feedback and approvals are to be given within 3 working days of each request. Delays caused by late inputs or approvals extend the timeline accordingly.",
        "Obtaining the Razorpay account, its approval and any business registrations or licences needed to sell online are the client's responsibility.",
      ] },
      { heading: "Payment terms", points: [
        "Payments follow the schedule in Section 3. Work starts only after the advance is received, and final delivery and handover are done after the final payment is cleared.",
        "Payments can be made by UPI or bank transfer; payment details are shared with the invoice.",
        "If a milestone payment is delayed by more than 7 days, work may be paused until it is received.",
        "Taxes, if applicable, are extra. Razorpay transaction charges, domain, hosting and third-party subscriptions are separate and are borne by the client.",
      ] },
      { heading: "Delivery, acceptance & support", points: [
        "The timeline is indicative and counts from receipt of the advance and all required inputs. The client reviews the website and places test orders before launch; if no feedback is received within 5 working days of the review request, the work is treated as accepted.",
        "15 days of free technical support after delivery cover bugs and errors in the delivered scope only. New features, content changes, and issues caused by third-party services, hosting or client edits are charged separately.",
        "Basic admin training is included. Ongoing maintenance can be contracted separately.",
      ] },
      { heading: "Ownership & intellectual property", points: [
        "On receipt of full payment, ownership of the final website and its source code passes to the client. Until then, all work remains the property of the developer.",
        "Third-party libraries, fonts and tools remain under their own licences. The client keeps ownership of all content, images and data supplied by the client.",
        "The developer may mention the project in his portfolio unless the client asks in writing not to.",
      ] },
      { heading: "Confidentiality & data", points: [
        "Both parties keep the other's non-public business information confidential. Customer and order data collected by the store belongs to the client; the developer will not use or share it except to provide support.",
        "The client is responsible for complying with applicable laws on customer data, privacy and consumer protection for the store.",
      ] },
      { heading: "Cancellation & refunds", points: [
        "If the client cancels after work has started, the advance is non-refundable, and work completed beyond the advance is billed pro rata.",
        "If the developer is unable to complete the project, the amount paid for work not delivered is refunded.",
      ] },
      { heading: "Warranty & liability", points: [
        "The developer will deliver the work with reasonable skill and care. Sales, search ranking, ad results and payment-gateway approval cannot be guaranteed, as they depend on factors outside the developer's control.",
        "The developer is not liable for downtime or loss caused by third-party services (Razorpay, hosting, domain, Meta, Google). Total liability under this quotation is limited to the fees paid by the client.",
      ] },
      { heading: "Governing law & acceptance", points: [
        "This quotation is governed by the laws of India. The parties will first try to resolve any dispute in good faith; failing that, the courts at Guwahati, Assam will have jurisdiction.",
        "By signing below or paying the advance, the client accepts this quotation and its terms, which together form the agreement between the parties.",
      ] },
    ],
    signed: true, recurring: [], status: "draft", template: "bookstore",
  };
}
