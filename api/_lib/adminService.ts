import crypto from "node:crypto";
import {
  BOOKING_STATUSES, isBookingStatus, istToday, normalizePhone,
  type AdminStats, type Booking, type BookingStatus, type Milestone, type PaymentRecord,
} from "../../shared/booking.js";
import { BookingError } from "./bookingService.js";
import { SERVICE_PRICES, computeQuote, isServiceSlug, normalizeSplit, MAX_PROJECT_TOTAL_INR } from "../../shared/servicePricing.js";
import type { BookingStore } from "./bookingStore.js";

export type Stats = AdminStats;

export const amountPaid = (b: Booking) => b.payments.reduce((s, p) => s + p.amount, 0);

const IST_MS = 5.5 * 3600 * 1000;
const DAY_MS = 86_400_000;
const istDay = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10);
const CLOSED: BookingStatus[] = ["completed", "cancelled", "lost"];

export function computeStats(list: Booking[], now = Date.now()): AdminStats {
  const live = list.filter((b) => b.status !== "cancelled" && b.status !== "lost");
  const paid = live.filter((b) => b.paymentStatus === "paid");
  const today = istDay(now);

  const byStatus = Object.fromEntries(BOOKING_STATUSES.map((s) => [s, 0])) as Record<BookingStatus, number>;
  list.forEach((b) => (byStatus[b.status] += 1));

  const days = Array.from({ length: 14 }, (_, i) => istDay(now - (13 - i) * DAY_MS));
  const daily = days.map((date) => ({ date, leads: 0, revenue: 0 }));
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  list.forEach((b) => {
    const li = dayIndex.get(istDay(Date.parse(b.createdAt)));
    if (li !== undefined) daily[li].leads += 1;
    b.payments.forEach((p) => {
      const pi = dayIndex.get(istDay(Date.parse(p.at)));
      if (pi !== undefined) daily[pi].revenue += p.amount;
    });
  });

  const svc = new Map<string, { service: string; title: string; leads: number; confirmed: number; revenue: number }>();
  list.forEach((b) => {
    const row = svc.get(b.service) ?? { service: b.service, title: b.serviceTitle, leads: 0, confirmed: 0, revenue: 0 };
    row.leads += 1;
    if (b.paymentStatus === "paid" && b.status !== "cancelled" && b.status !== "lost") row.confirmed += 1;
    row.revenue += amountPaid(b);
    svc.set(b.service, row);
  });

  const src = new Map<string, { source: string; leads: number; confirmed: number; revenue: number }>();
  list.forEach((b) => {
    const key = b.source || "direct";
    const row = src.get(key) ?? { source: key, leads: 0, confirmed: 0, revenue: 0 };
    row.leads += 1;
    if (b.paymentStatus === "paid" && b.status !== "cancelled" && b.status !== "lost") row.confirmed += 1;
    row.revenue += amountPaid(b);
    src.set(key, row);
  });

  return {
    totalLeads: list.length,
    newInquiries: byStatus.new_lead,
    confirmedBookings: paid.length,
    pendingPayments: live.filter((b) => b.paymentStatus !== "paid" && !b.inquiry).length,
    revenue: list.reduce((s, b) => s + amountPaid(b), 0),
    tokenRevenue: list.reduce((s, b) => s + b.payments.filter((p) => p.milestone === "token").reduce((a, p) => a + p.amount, 0), 0),
    outstanding: paid.reduce((s, b) => s + Math.max(0, b.quote.total - amountPaid(b)), 0),
    conversionRate: list.length ? Math.round((paid.length / list.length) * 1000) / 10 : 0,
    followUpsDue: list.filter((b) => b.followUpAt && b.followUpAt <= today && !CLOSED.includes(b.status)).length,
    byStatus,
    daily,
    byService: [...svc.values()].sort((a, b) => b.revenue - a.revenue || b.leads - a.leads),
    bySource: [...src.values()].sort((a, b) => b.revenue - a.revenue || b.leads - a.leads).slice(0, 12),
  };
}

export async function updateBooking(
  store: BookingStore,
  id: string,
  patch: { status?: unknown; notes?: unknown; followUpAt?: unknown },
  now = Date.now(),
): Promise<Booking> {
  const b = await store.get(id);
  if (!b) throw new BookingError(404, "Booking not found.");
  const ts = new Date(now).toISOString();
  if (patch.status !== undefined) {
    if (!isBookingStatus(patch.status)) throw new BookingError(400, "Invalid status.");
    if (patch.status !== b.status) {
      b.status = patch.status;
      b.statusHistory.push({ status: patch.status, at: ts });
    }
  }
  if (patch.notes !== undefined) {
    if (typeof patch.notes !== "string" || patch.notes.length > 4000) throw new BookingError(400, "Notes must be text up to 4000 characters.");
    b.notes = patch.notes;
  }
  if (patch.followUpAt !== undefined) {
    const v = patch.followUpAt;
    if (v !== "" && !(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && v >= istToday(now - DAY_MS) && v <= istToday(now + 366 * DAY_MS))) {
      throw new BookingError(400, "Enter a valid follow-up date within the next year.");
    }
    b.followUpAt = v as string;
  }
  b.updatedAt = ts;
  await store.save(b);
  return b;
}

/** Permanently deletes a lead. Only for leads with NO payment — financial records must be kept (cancel them instead). */
export async function deleteBooking(store: BookingStore, id: string): Promise<void> {
  const b = await store.get(id);
  if (!b) throw new BookingError(404, "Booking not found.");
  if (b.payments.length || b.paymentStatus === "paid") {
    throw new BookingError(409, "Bookings with payments can't be deleted — mark them Cancelled instead.");
  }
  await store.delete(b);
}

/** Records an advance / final payment received outside Razorpay (UPI / bank transfer). */
export async function recordManualPayment(
  store: BookingStore,
  id: string,
  input: { milestone?: unknown; amount?: unknown; note?: unknown },
): Promise<Booking> {
  const b = await store.get(id);
  if (!b) throw new BookingError(404, "Booking not found.");
  if (b.paymentStatus !== "paid") throw new BookingError(409, "The booking token hasn't been paid yet.");
  const milestone = input.milestone;
  if (milestone !== "advance" && milestone !== "final") throw new BookingError(400, "Milestone must be 'advance' or 'final'.");
  if (b.payments.some((p) => p.milestone === milestone)) throw new BookingError(409, "That payment is already recorded.");

  const outstanding = b.quote.total - amountPaid(b);
  const defaultAmount = milestone === "advance" ? b.quote.startAdvance : outstanding;
  const amount = input.amount === undefined || input.amount === "" ? defaultAmount : Number(input.amount);
  if (!Number.isInteger(amount) || amount <= 0) throw new BookingError(400, "Enter a valid amount in whole rupees.");
  if (amount > outstanding) throw new BookingError(400, `Amount exceeds the outstanding balance of ₹${outstanding}.`);
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 200) : "";

  const ts = new Date().toISOString();
  const rec: PaymentRecord = { id: crypto.randomUUID(), milestone: milestone as Milestone, amount, method: "manual", at: ts, note: note || undefined };
  b.payments.push(rec);
  b.updatedAt = ts;
  await store.save(b);
  return b;
}

/**
 * Owner adds a lead by hand (a call, a WhatsApp chat, a referral). No client notification, no payment — it just lands in the
 * dashboard as an open enquiry so follow-ups and notes can be tracked. Used by the admin "Add lead" form and the MCP create_lead tool.
 */
export async function createManualLead(
  store: BookingStore,
  input: { name?: unknown; phone?: unknown; service?: unknown; email?: unknown; company?: unknown; budget?: unknown; description?: unknown; source?: unknown; followUpAt?: unknown; notes?: unknown },
  now = Date.now(),
): Promise<Booking> {
  const t = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "");
  const name = t(input.name, 100).replace(/\s+/g, " ");
  if (name.length < 2) throw new BookingError(400, "Enter the client's name.");
  const phone = normalizePhone(typeof input.phone === "string" ? input.phone : "");
  if (!phone) throw new BookingError(400, "Enter a valid 10-digit Indian mobile number.");
  if (!isServiceSlug(input.service)) throw new BookingError(400, "Choose a service.");
  const email = t(input.email, 120).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BookingError(400, "Enter a valid email (or leave it empty).");
  const budget = input.budget === undefined || input.budget === "" || input.budget === null ? 0 : Number(input.budget);
  if (!Number.isInteger(budget) || budget < 0 || budget > MAX_PROJECT_TOTAL_INR) throw new BookingError(400, "Budget must be whole rupees up to ₹5,00,000 (or leave it empty).");
  const follow = typeof input.followUpAt === "string" ? input.followUpAt : "";
  if (follow && !(/^\d{4}-\d{2}-\d{2}$/.test(follow) && !Number.isNaN(Date.parse(follow)) && follow >= istToday(now - DAY_MS) && follow <= istToday(now + 366 * DAY_MS))) {
    throw new BookingError(400, "Enter a valid follow-up date within the next year.");
  }
  const source = t(input.source, 80).toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9._/-]/g, "") || "manual";
  const ts = new Date(now).toISOString();
  const booking: Booking = {
    id: crypto.randomUUID(), createdAt: ts, updatedAt: ts, service: input.service, serviceTitle: SERVICE_PRICES[input.service].title,
    name, phone, email, company: t(input.company, 100), websiteType: "", description: t(input.description, 1000) || "Added manually by the owner.",
    startDate: "", budget, quote: computeQuote(budget, normalizeSplit(process.env.BOOKING_TOKEN_PERCENT, process.env.START_ADVANCE_PERCENT)),
    status: "new_lead", paymentStatus: "pending", orders: [], payments: [], failures: [],
    statusHistory: [{ status: "new_lead", at: ts }], notes: t(input.notes, 4000), inquiry: true, source, ...(follow ? { followUpAt: follow } : {}),
  };
  await store.save(booking);
  return booking;
}
