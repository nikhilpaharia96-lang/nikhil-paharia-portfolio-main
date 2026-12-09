/**
 * Quotation module (admin): pure data model + maths, shared by the admin UI, the PDF builder and the tests.
 * No I/O here. Amounts are whole rupees.
 */

export interface QuotationItem { item: string; basis: string; amount: number }
export interface QuotationMilestone { label: string; percent: number }
export interface QuotationPhase { phase: string; duration: string }
export interface QuotationModule { name: string; details: string }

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
  terms: string[];
  signed: boolean;       // print Nikhil's signature on the PDF
}

export const OWNER = {
  name: "Nikhil Paharia",
  role: "Full-Stack Web Developer",
  place: "Guwahati, Assam, India",
  whatsapp: "+91 93957 22454",
  site: "www.nikhilpaharia.online",
} as const;

export const MAX_ITEMS = 25;
export const MAX_TERMS = 20;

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
  if (q.terms.length > MAX_TERMS) errs.push(`At most ${MAX_TERMS} terms.`);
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
    terms: [
      "The project cost is fixed for the scope above. Additional features will be charged separately.",
      "Domain, hosting and third-party subscription charges are separate and are borne by the client.",
      "Razorpay transaction charges are separate. UPI and card support is subject to gateway approval.",
      "15 days of free technical support after delivery. Basic admin training is included.",
      "Final source code handover is done on receipt of the final payment.",
      "Delays caused by late inputs, content or approvals from the client extend the timeline accordingly.",
    ],
    signed: true,
  };
}
