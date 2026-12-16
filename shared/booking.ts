/**
 * Shared booking domain: types, the lead pipeline, input validation and the WhatsApp link builder.
 *
 * Imported by BOTH the browser (BookingDialog, admin dashboard) and the Vercel functions, so the
 * rules the visitor sees are exactly the rules the server enforces — the server still re-validates
 * everything and never trusts the browser.
 */
import { SERVICE_PRICES, isServiceSlug, validateTotal, formatINR, type ServiceSlug } from "./servicePricing.js";

/* ───────────────────────────── Lead pipeline ───────────────────────────── */

export const BOOKING_STATUSES = [
  "new_lead",
  "contacted",
  "discussion",
  "booking_confirmed",
  "project_started",
  "completed",
  "cancelled",
  "lost",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const STATUS_LABELS: Record<BookingStatus, string> = {
  new_lead: "New Lead",
  contacted: "Contacted",
  discussion: "Discussion",
  booking_confirmed: "Booking Confirmed",
  project_started: "Project Started",
  completed: "Completed",
  cancelled: "Cancelled",
  lost: "Lost",
};

/** Finished one way or another: no more follow-ups, nothing left to collect. */
export const isClosedStatus = (s: BookingStatus) => s === "completed" || s === "cancelled" || s === "lost";

export const isBookingStatus = (v: unknown): v is BookingStatus =>
  typeof v === "string" && (BOOKING_STATUSES as readonly string[]).includes(v);

export type PaymentStatus = "pending" | "paid" | "failed";
export type Milestone = "token" | "advance" | "final";

export const MILESTONE_LABELS: Record<Milestone, string> = {
  token: "Booking token",
  advance: "Project-start advance",
  final: "Final payment",
};

export interface PaymentRecord {
  /** Our own id for the record. */
  id: string;
  milestone: Milestone;
  /** Whole rupees. */
  amount: number;
  /** "razorpay" = verified server-side; "manual" = recorded by the admin (bank / UPI transfer). */
  method: "razorpay" | "upi" | "manual";
  razorpayPaymentId?: string;
  razorpayOrderId?: string;
  /** UPI Gateway order id (ORD…) and the bank UTR, when method is "upi". */
  upiOrderId?: string;
  utr?: string;
  at: string;
  note?: string;
}

export interface PaymentFailure {
  at: string;
  reason: string;
  razorpayPaymentId?: string;
}

export interface BookingQuote {
  total: number;
  tokenPercent: number;
  startPercent: number;
  remainingPercent: number;
  token: number;
  startAdvance: number;
  remaining: number;
}

export interface Booking {
  id: string;
  createdAt: string;
  updatedAt: string;
  service: ServiceSlug;
  serviceTitle: string;
  name: string;
  /** 10-digit Indian mobile, digits only. */
  phone: string;
  email: string;
  company: string;
  websiteType: string;
  description: string;
  /** ISO date (YYYY-MM-DD) or "". */
  startDate: string;
  /** The client's project budget == the total the payment split is computed from. */
  budget: number;
  quote: BookingQuote;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  /** Latest Razorpay order id. */
  orderId?: string;
  /** Every order created for this lead (a retry after a failed payment creates a new order). */
  orders: string[];
  payments: PaymentRecord[];
  failures: PaymentFailure[];
  statusHistory: { status: BookingStatus; at: string }[];
  /** Private admin notes. Never sent to the public. */
  notes: string;
  /** Next follow-up date (YYYY-MM-DD, IST) or "" / undefined. */
  followUpAt?: string;
  /** Where the visitor came from, e.g. "outreach/email/dentist-jaipur-no-website" (first touch, from utm_* params). */
  source?: string;
  /** True for a "send me a quote, no payment" enquiry that has not (yet) turned into a paid booking. */
  inquiry?: boolean;
}

export interface AdminStats {
  totalLeads: number;
  newInquiries: number;
  confirmedBookings: number;
  pendingPayments: number;
  /** Everything actually received (token via Razorpay + milestones recorded by the admin). */
  revenue: number;
  tokenRevenue: number;
  /** Still to collect on live (confirmed, not cancelled) bookings. */
  outstanding: number;
  /** Paid bookings ÷ all leads, in percent (0–100, one decimal). */
  conversionRate: number;
  /** Follow-ups due today or overdue on open leads. */
  followUpsDue: number;
  byStatus: Record<BookingStatus, number>;
  /** Last 14 days (IST), oldest first. */
  daily: { date: string; leads: number; revenue: number }[];
  byService: { service: string; title: string; leads: number; confirmed: number; revenue: number }[];
  /** Lead sources (utm/referrer), best first. "direct" = no attribution. */
  bySource: { source: string; leads: number; confirmed: number; revenue: number }[];
}

/* ───────────────────────────── Input + validation ───────────────────────────── */

export interface BookingInput {
  service: string;
  name: string;
  phone: string;
  email: string;
  company: string;
  websiteType: string;
  description: string;
  budget: number;
  startDate: string;
  /** Optional attribution (utm_*), already sanitised by sanitizeSource. */
  source?: string;
}

/** Lower-case, [a-z0-9._/-] only, max 80 chars — safe to store, display and put in a CSV. */
export const sanitizeSource = (s: unknown): string =>
  typeof s === "string" ? s.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9._/-]/g, "").replace(/\/{2,}/g, "/").slice(0, 80) : "";

export type FieldErrors = Partial<Record<keyof BookingInput, string>>;

export const WEBSITE_TYPES = [
  "Business / Corporate website",
  "Portfolio website",
  "Landing page",
  "E-commerce store",
  "Blog / Content website",
  "Web app / Dashboard",
  "Other",
] as const;

/** Services where "Website Type" is meaningful (and therefore required). */
export const WEBSITE_TYPE_SERVICES: readonly string[] = ["website-development", "e-commerce-solutions"];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const DAY_MS = 86_400_000;

/** Today's date in India (YYYY-MM-DD). */
export function istToday(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Strips control characters (keeps \n and \t) so stored text can't carry invisible junk. */
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");

/** "+91 98765 43210", "09876543210", "9876543210" → "9876543210". Returns "" if not a valid Indian mobile. */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}

export function validateBookingInput(
  raw: unknown,
  now = Date.now(),
): { value: BookingInput | null; errors: FieldErrors } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === "string" ? clean(r[k] as string).trim() : "");
  const errors: FieldErrors = {};

  const service = str("service");
  const name = str("name").replace(/\s+/g, " ");
  const email = str("email").toLowerCase();
  const phone = normalizePhone(typeof r.phone === "string" ? r.phone : "");
  const company = str("company").replace(/\s+/g, " ");
  const websiteType = str("websiteType");
  const description = str("description");
  const startDate = str("startDate");
  const source = sanitizeSource(r.source);
  const budgetRaw = typeof r.budget === "string" ? Number(r.budget.replace(/[^\d]/g, "")) : r.budget;
  const budget = typeof budgetRaw === "number" ? budgetRaw : NaN;

  if (!isServiceSlug(service)) errors.service = "Please choose a service.";

  if (name.length < 2) errors.name = "Please enter your full name.";
  else if (name.length > 100) errors.name = "Name is too long.";

  if (!phone) errors.phone = "Enter a valid 10-digit WhatsApp number.";

  if (!EMAIL_RE.test(email) || email.length > 120) errors.email = "Enter a valid email address.";

  if (company.length > 100) errors.company = "Company name is too long (max 100 characters).";

  if (websiteType && !(WEBSITE_TYPES as readonly string[]).includes(websiteType)) {
    errors.websiteType = "Choose a website type from the list.";
  } else if (WEBSITE_TYPE_SERVICES.includes(service) && !websiteType) {
    errors.websiteType = "Choose a website type.";
  }

  if (description.length < 10) errors.description = "Tell me a little about the project (min 10 characters).";
  else if (description.length > 2000) errors.description = "Description is too long (max 2000 characters).";

  if (isServiceSlug(service)) {
    const budgetError = validateTotal(service, budget);
    if (budgetError) errors.budget = budgetError;
  } else if (!Number.isInteger(budget)) {
    errors.budget = "Enter your project budget.";
  }

  if (startDate) {
    const today = istToday(now);
    const max = istToday(now + 365 * DAY_MS);
    if (!DATE_RE.test(startDate) || Number.isNaN(Date.parse(startDate))) errors.startDate = "Enter a valid date.";
    else if (startDate < today) errors.startDate = "The starting date can't be in the past.";
    else if (startDate > max) errors.startDate = "Pick a date within the next 12 months.";
  }

  if (Object.keys(errors).length) return { value: null, errors };
  return {
    value: { service, name, phone, email, company, websiteType, description, budget, startDate, source },
    errors,
  };
}

/** The lightweight "free quote" lead from the website funnel popup: service + name + WhatsApp number (email optional). */
export interface QuickLeadInput { service: string; name: string; phone: string; email: string; source?: string }

export function validateQuickLead(raw: unknown): { value: QuickLeadInput | null; errors: Partial<Record<keyof QuickLeadInput, string>> } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === "string" ? clean(r[k] as string).trim() : "");
  const errors: Partial<Record<keyof QuickLeadInput, string>> = {};
  const service = str("service");
  const name = str("name").replace(/\s+/g, " ");
  const email = str("email").toLowerCase();
  const phone = normalizePhone(typeof r.phone === "string" ? r.phone : "");
  if (!isServiceSlug(service)) errors.service = "Please choose a service.";
  if (name.length < 2) errors.name = "Please enter your name.";
  else if (name.length > 100) errors.name = "Name is too long.";
  if (!phone) errors.phone = "Enter a valid 10-digit WhatsApp number.";
  if (email && (!EMAIL_RE.test(email) || email.length > 120)) errors.email = "Enter a valid email address (or leave it empty).";
  if (Object.keys(errors).length) return { value: null, errors };
  return { value: { service, name, phone, email, source: sanitizeSource(r.source) || "funnel-popup" }, errors };
}

/* ───────────────────────────── WhatsApp ───────────────────────────── */

export const bookingRef = (id: string) => `NP-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

export const WA_TEMPLATES = ["auto", "advance_reminder", "final_reminder", "completed", "check_in"] as const;
export type WaTemplate = (typeof WA_TEMPLATES)[number];
export const WA_TEMPLATE_LABELS: Record<WaTemplate, string> = {
  auto: "Smart default (confirmation / follow-up)",
  advance_reminder: "Project-start advance reminder",
  final_reminder: "Final payment reminder",
  completed: "Project completed + review request",
  check_in: "Quick check-in",
};

type WaBooking = Pick<Booking, "id" | "name" | "phone" | "serviceTitle" | "company" | "quote" | "paymentStatus" | "startDate"> & {
  payments?: Booking["payments"];
  inquiry?: boolean;
};

/**
 * Builds a wa.me link for a saved client, with a professional pre-filled message.
 * "auto" sends a confirmation for paid bookings and a friendly follow-up for unpaid leads;
 * the other templates cover the rest of the project lifecycle.
 */
export function buildWhatsAppLink(b: WaBooking, template: WaTemplate = "auto"): string {
  const digits = normalizePhone(b.phone);
  const first = b.name.trim().split(" ")[0] || "there";
  const forCompany = b.company ? ` for ${b.company}` : "";
  const ref = bookingRef(b.id);
  const greet = `Hi ${first}, this is Nikhil Paharia. 👋`;
  const received = (b.payments ?? []).reduce((sum, p) => sum + p.amount, 0);
  const outstanding = Math.max(0, b.quote.total - received);
  const paid = b.paymentStatus === "paid";
  let lines: string[];

  if (template === "advance_reminder") {
    lines = [
      greet, "",
      `Quick reminder for *${b.serviceTitle}*${forCompany} (Ref: ${ref}). To kick off the project, the ${b.quote.startPercent}% project-start advance of *${formatINR(b.quote.startAdvance)}* is due.`,
      "", "You can pay by UPI or bank transfer — reply here and I'll share the details. I'll start as soon as it's received. 🚀",
    ];
  } else if (template === "final_reminder") {
    lines = [
      greet, "",
      `Your *${b.serviceTitle}* project${forCompany} (Ref: ${ref}) is ready. The remaining balance is *${formatINR(outstanding)}*.`,
      "", "Once it's paid I'll share the final files / handover. You can pay by UPI or bank transfer — reply here for the details. Thank you! 🙏",
    ];
  } else if (template === "completed") {
    lines = [
      greet, "",
      `Your *${b.serviceTitle}* project${forCompany} is complete — thank you for trusting me with it! 🎉`,
      "", "If you're happy with the work, a short review or testimonial would mean a lot to me. And if you need any tweaks or have a new project, just message me here.",
    ];
  } else if (template === "check_in") {
    lines = [
      greet, "",
      `Just checking in about your *${b.serviceTitle}* requirement${forCompany} (Ref: ${ref}). Do you have any questions, or would you like to schedule a quick call to move ahead?`,
    ];
  } else if (paid) {
    lines = [
      greet, "",
      `Thank you for booking *${b.serviceTitle}*${forCompany}! Your booking token of ${formatINR(b.quote.token)} has been received (Ref: ${ref}).`,
      "",
      `*Project total:* ${formatINR(b.quote.total)}`,
      `• Paid now (${b.quote.tokenPercent}%): ${formatINR(b.quote.token)} ✅`,
      `• At project start (${b.quote.startPercent}%): ${formatINR(b.quote.startAdvance)}`,
      `• After completion (${b.quote.remainingPercent}%): ${formatINR(b.quote.remaining)}`,
      ...(b.startDate ? ["", `Preferred start date: ${b.startDate}`] : []),
      "", "I'd like to go through your requirements in detail. When would be a good time for a quick call?",
    ];
  } else {
    lines = [
      greet, "",
      `Thanks for your interest in *${b.serviceTitle}*${forCompany}. I saw your ${b.inquiry ? "enquiry" : "booking request"} (Ref: ${ref}) and wanted to follow up personally.`,
      "", `Your estimated project cost is ${formatINR(b.quote.total)}. Happy to discuss your requirements and answer any questions — when are you free for a quick chat?`,
    ];
  }
  return `https://wa.me/91${digits}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export { SERVICE_PRICES };
