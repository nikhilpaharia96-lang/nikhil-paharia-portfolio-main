/**
 * Lead scoring (pure). Same principles as interest scoring: derived on read from recorded events + the visitor's own
 * voluntary answers, every point traceable, capped so one behaviour cannot inflate a score. Never triggers any contact.
 */
import type { StoredEvent, VoluntaryFacts } from "./intelScoring.js";

export const LEAD_VERSION = "1";
export const LEAD_STATUSES = ["none", "contacted", "converted"] as const;     // set by the admin only
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export type LeadCategory = "Cold" | "Warm" | "Hot" | "Converted";
export type LeadStage = "Anonymous" | "Identified" | "Contacted" | "Converted";

export interface LeadPart { label: string; points: number; source: "observed" | "voluntary" }
export interface LeadResult { score: number; category: LeadCategory; stage: LeadStage; parts: LeadPart[] }

export const leadCategoryOf = (score: number, status: LeadStatus): LeadCategory => (status === "converted" ? "Converted" : score >= 60 ? "Hot" : score >= 25 ? "Warm" : "Cold");

export function scoreLead(input: {
  events: StoredEvent[]; sessions: number; voluntary?: (VoluntaryFacts & { name?: string; email?: string; whatsapp?: string }) | null; status?: LeadStatus;
}): LeadResult {
  const ev = input.events.filter((e) => e.n !== "heartbeat");
  const v = input.voluntary ?? null;
  const status = input.status ?? "none";
  const parts: LeadPart[] = [];
  const add = (cond: boolean, label: string, points: number, source: LeadPart["source"] = "observed") => { if (cond) parts.push({ label, points, source }); };

  const services = new Set(ev.filter((e) => e.n === "service_view" && e.k).map((e) => e.k));
  const pricing = new Set(ev.filter((e) => e.n === "pricing_view").map((e) => e.k ?? "general"));
  const projects = new Set(ev.filter((e) => e.n === "project_open" || e.n === "project_view").map((e) => e.k));
  const n = (name: string) => ev.some((e) => e.n === name);

  add(services.size >= 1, `Viewed ${Math.min(services.size, 3)} service page(s)`, 10 * Math.min(services.size, 3));
  add(pricing.size >= 1, `Looked at pricing (${Math.min(pricing.size, 2)})`, 15 * Math.min(pricing.size, 2));
  add(projects.size >= 2, `Opened ${projects.size} different projects`, 15);
  add(n("faq_expand"), "Read FAQ answers", 5);
  add(n("quote_click"), "Clicked to get a quote", 25);
  add(n("contact_click"), "Used a contact option", 25);
  add(n("booking_view"), "Opened the booking form", 20);
  add(n("enquiry_submit"), "Submitted an enquiry", 50);
  add(input.sessions >= 2, `Returned (${input.sessions} sessions)`, 10);
  add(!!v?.budget && ["10k_25k", "25k_50k", "50k_plus"].includes(v.budget), "Shared a budget of ₹10,000 or more (their own answer)", 10, "voluntary");
  add(v?.start === "immediately" || v?.start === "within_7_days", "Said they want to start within 7 days (their own answer)", 10, "voluntary");
  add(!!(v?.email || v?.whatsapp), "Shared contact details (their own choice)", 10, "voluntary");

  const score = parts.reduce((a, p) => a + p.points, 0);
  const identified = !!(v?.email || v?.whatsapp || v?.name);
  const stage: LeadStage = status === "converted" ? "Converted" : status === "contacted" ? "Contacted" : identified ? "Identified" : "Anonymous";
  return { score, category: leadCategoryOf(score, status), stage, parts };
}

/** Spreadsheet formula-injection guard for CSV cells. */
export function csvCell(v: unknown): string {
  let s = v === undefined || v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
