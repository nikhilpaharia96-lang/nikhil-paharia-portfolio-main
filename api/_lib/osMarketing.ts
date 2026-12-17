import crypto from "node:crypto";
import { istToday, type Booking } from "../../shared/booking.js";
import { kbScore, matchesCampaign, validateCampaign, validateKb, type Campaign, type KbEntry } from "../../shared/marketing.js";
import { SERVICE_PRICES, SERVICE_SLUGS } from "../../shared/servicePricing.js";
import { OWNER } from "../../shared/portfolioFacts.js";
import { amountPaid, computeStats } from "./adminService.js";
import { BookingError } from "./bookingService.js";
import { getStore } from "./bookingStore.js";
import { colDel, colGet, colList, colPut } from "./os.js";

/** Business OS marketing, analytics and knowledge base. Every number is computed from stored leads, payments and campaigns. */
const bad = (m: string) => new BookingError(400, m);
const isWon = (b: Booking) => b.paymentStatus === "paid" && b.status !== "cancelled" && b.status !== "lost";

// ── campaigns ──
export const listCampaigns = async (): Promise<Campaign[]> => (await colList<Campaign>("campaigns")).sort((a, b) => (b.start || b.createdAt).localeCompare(a.start || a.createdAt));
export async function createCampaign(input: Record<string, unknown>, now = Date.now()): Promise<Campaign> {
  const v = validateCampaign(input, true);
  if (v.ok === false) throw bad(v.error);
  if ((await colList("campaigns")).length >= 500) throw bad("Campaign limit reached.");
  const ts = new Date(now).toISOString();
  const c: Campaign = { id: crypto.randomUUID(), createdAt: ts, updatedAt: ts, name: "", channel: "other", status: "planned", start: "", end: "", spend: 0, sourceTag: "", notes: "", ...v.value } as Campaign;
  await colPut("campaigns", c.id, c); return c;
}
export async function updateCampaign(id: unknown, input: Record<string, unknown>, now = Date.now()): Promise<Campaign> {
  const c = typeof id === "string" && id.length <= 64 ? await colGet<Campaign>("campaigns", id) : null;
  if (!c) throw new BookingError(404, "Campaign not found.");
  const v = validateCampaign(input, false);
  if (v.ok === false) throw bad(v.error);
  const n = { ...c, ...v.value, updatedAt: new Date(now).toISOString() };
  if (n.start && n.end && n.end < n.start) throw bad("End date is before the start date.");
  await colPut("campaigns", n.id, n); return n;
}
export async function deleteCampaign(id: unknown): Promise<void> {
  if (typeof id !== "string" || !(await colGet("campaigns", id))) throw new BookingError(404, "Campaign not found.");
  await colDel("campaigns", id);
}

export function campaignRows(campaigns: Campaign[], bookings: Booking[]) {
  return campaigns.map((c) => {
    const mine = bookings.filter((b) => matchesCampaign(b.source, c));
    const revenue = mine.reduce((s, b) => s + amountPaid(b), 0);
    const won = mine.filter(isWon).length;
    return {
      id: c.id, name: c.name, channel: c.channel, status: c.status, start: c.start, end: c.end, spend: c.spend, sourceTag: c.sourceTag,
      leads: mine.length, customers: won, revenue,
      costPerLead: mine.length ? Math.round(c.spend / mine.length) : null,
      roiPercent: c.spend > 0 ? Math.round(((revenue - c.spend) / c.spend) * 100) : null, // null when nothing was spent: ROI is undefined, not infinite
      tracked: !!c.sourceTag,
    };
  });
}
export async function campaignReport() {
  const [campaigns, bookings] = await Promise.all([listCampaigns(), getStore().list(500)]);
  const rows = campaignRows(campaigns, bookings);
  const spend = rows.reduce((s, r) => s + r.spend, 0), revenue = rows.reduce((s, r) => s + r.revenue, 0);
  return { campaigns: rows, totals: { spend, leads: rows.reduce((s, r) => s + r.leads, 0), revenue, roiPercent: spend > 0 ? Math.round(((revenue - spend) / spend) * 100) : null }, untracked: rows.filter((r) => !r.tracked).length };
}

// ── analytics ──
export async function conversionReport(from = "0000-00-00", to = "9999-99-99") {
  const all = await getStore().list(500);
  const list = all.filter((b) => { const d = b.createdAt.slice(0, 10); return d >= from && d <= to; });
  const won = list.filter(isWon);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const group = (key: (b: Booking) => string, label: (b: Booking) => string) => {
    const m = new Map<string, { key: string; label: string; leads: number; customers: number; revenue: number }>();
    list.forEach((b) => { const k = key(b); const r = m.get(k) ?? { key: k, label: label(b), leads: 0, customers: 0, revenue: 0 }; r.leads++; if (isWon(b)) r.customers++; r.revenue += amountPaid(b); m.set(k, r); });
    return [...m.values()].map((r) => ({ ...r, conversionPercent: pct(r.customers, r.leads) })).sort((a, b) => b.revenue - a.revenue || b.leads - a.leads);
  };
  return {
    from, to, leads: list.length, customers: won.length, conversionPercent: pct(won.length, list.length),
    bySource: group((b) => b.source || "direct", (b) => b.source || "direct").slice(0, 15),
    byService: group((b) => b.service, (b) => b.serviceTitle),
    byStatus: group((b) => b.status, (b) => b.status).map(({ key, leads }) => ({ status: key, count: leads })),
  };
}
export async function revenueAnalytics(now = Date.now()) {
  const bookings = await getStore().list(500);
  const stats = computeStats(bookings, now);
  const months = new Map<string, number>();
  bookings.forEach((b) => b.payments.forEach((p) => months.set(p.at.slice(0, 7), (months.get(p.at.slice(0, 7)) ?? 0) + p.amount)));
  const monthly = [...months.entries()].map(([month, revenue]) => ({ month, revenue })).sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
  const byService = new Map<string, { service: string; revenue: number }>();
  bookings.forEach((b) => { const r = byService.get(b.service) ?? { service: b.serviceTitle, revenue: 0 }; r.revenue += amountPaid(b); byService.set(b.service, r); });
  const customers = bookings.filter(isWon);
  const total = bookings.reduce((s, b) => s + amountPaid(b), 0);
  return {
    totalRevenue: total, outstanding: stats.outstanding, monthly,
    byService: [...byService.values()].filter((r) => r.revenue > 0).sort((a, b) => b.revenue - a.revenue),
    averageProjectValue: customers.length ? Math.round(customers.reduce((s, b) => s + b.quote.total, 0) / customers.length) : null,
    last14Days: stats.daily,
  };
}

// ── knowledge base ──
export const listKb = async (): Promise<KbEntry[]> => (await colList<KbEntry>("kb")).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export async function saveKb(input: Record<string, unknown>, now = Date.now()): Promise<KbEntry> {
  const id = typeof input.id === "string" && input.id ? input.id : "";
  const cur = id ? await colGet<KbEntry>("kb", id) : null;
  if (id && !cur) throw new BookingError(404, "Note not found.");
  const v = validateKb(input, !cur);
  if (v.ok === false) throw bad(v.error);
  if (!cur && (await colList("kb")).length >= 1000) throw bad("Knowledge base is full.");
  const ts = new Date(now).toISOString();
  const e: KbEntry = cur ? { ...cur, ...v.value, updatedAt: ts } : { id: crypto.randomUUID(), createdAt: ts, updatedAt: ts, title: "", body: "", tags: [], ...v.value } as KbEntry;
  await colPut("kb", e.id, e); return e;
}
export async function deleteKb(id: unknown): Promise<void> {
  if (typeof id !== "string" || !(await colGet("kb", id))) throw new BookingError(404, "Note not found.");
  await colDel("kb", id);
}
export async function searchKb(query: string, limit = 8) {
  const terms = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 2).slice(0, 8);
  if (!terms.length) throw bad("Search with at least 2 characters.");
  return (await listKb()).map((e) => ({ e, s: kbScore(e, terms) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.e);
}
/** Public facts the owner has already published (services, prices, contact). No secrets. */
export function businessSettings() {
  return { owner: OWNER, today: istToday(), currency: "INR", services: SERVICE_SLUGS.map((s) => ({ id: s, title: SERVICE_PRICES[s].title, startingPriceInr: SERVICE_PRICES[s].startingPrice, unit: SERVICE_PRICES[s].unit })) };
}
