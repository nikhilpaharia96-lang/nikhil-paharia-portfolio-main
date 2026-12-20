import crypto from "node:crypto";
import { bookingRef, istToday } from "../../shared/booking.js";
import { financeReport, validateExpense, quoteState, quoteTotal, quoteExpiry, type Expense } from "../../shared/finance.js";
import { normalizeQuotation, validateQuotation, nextQuotationNumber, type Quotation } from "../../shared/quotation.js";
import { isPolicy, validateDoc, type Doc } from "../../shared/documents.js";
import { computeStats } from "./adminService.js";
import { BookingError } from "./bookingService.js";
import { getStore } from "./bookingStore.js";
import { colDel, colGet, colList, colPut } from "./os.js";

/**
 * Business OS finance. Revenue = payments really recorded on bookings (Razorpay-verified or recorded by the owner); nothing here ever
 * marks a payment as received. Quotations and documents are stored on the server (`os:quotes`, `os:docs`) so the admin, the AI and
 * every device see the same data; the old browser-only copies can be imported once.
 */
const MAX_EXPENSES = 5000, MAX_QUOTES = 1000, MAX_DOCS = 2000;
export const docId = (d: Doc) => (isPolicy(d.type) ? `${d.type}:${d.business}` : d.number);
const bad = (m: string) => new BookingError(400, m);

// ── expenses ──
export const listExpenses = async (): Promise<Expense[]> => (await colList<Expense>("expenses")).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
export async function createExpense(input: Record<string, unknown>, now = Date.now()): Promise<Expense> {
  const v = validateExpense(input, true);
  if (v.ok === false) throw bad(v.error);
  if ((await colList("expenses")).length >= MAX_EXPENSES) throw bad("Expense limit reached.");
  const e: Expense = { id: crypto.randomUUID(), createdAt: new Date(now).toISOString(), date: "", amount: 0, category: "other", vendor: "", note: "", leadRef: "", projectId: "", ...v.value } as Expense;
  await colPut("expenses", e.id, e);
  return e;
}
export async function updateExpense(id: unknown, input: Record<string, unknown>): Promise<Expense> {
  const e = typeof id === "string" && id.length <= 64 ? await colGet<Expense>("expenses", id) : null;
  if (!e) throw new BookingError(404, "Expense not found.");
  const v = validateExpense(input, false);
  if (v.ok === false) throw bad(v.error);
  const n = { ...e, ...v.value }; await colPut("expenses", n.id, n); return n;
}
export async function deleteExpense(id: unknown): Promise<void> {
  if (typeof id !== "string" || !(await colGet("expenses", id))) throw new BookingError(404, "Expense not found.");
  await colDel("expenses", id);
}

// ── payments (read-only view of what was really received) ──
export async function listPayments(from = "0000-00-00", to = "9999-99-99") {
  const bookings = await getStore().list(500);
  return bookings.flatMap((b) => b.payments.map((p) => ({ id: p.id, date: p.at.slice(0, 10), at: p.at, amount: p.amount, milestone: p.milestone, method: p.method, note: p.note ?? "", leadRef: bookingRef(b.id), client: b.name, service: b.serviceTitle })))
    .filter((p) => p.date >= from && p.date <= to).sort((a, b) => b.at.localeCompare(a.at));
}

// ── quotations ──
export const listQuotes = async (today = istToday()) => (await colList<Quotation>("quotes")).map(normalizeQuotation)
  .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)).map((q) => ({ ...q, state: quoteState(q, today), total: quoteTotal(q), expiresOn: quoteExpiry(q) }));
export async function getQuote(number: unknown): Promise<Quotation> {
  const q = typeof number === "string" && number.length <= 40 ? await colGet<Quotation>("quotes", number) : null;
  if (!q) throw new BookingError(404, "Quotation not found.");
  return normalizeQuotation(q);
}
export async function saveQuote(raw: unknown): Promise<Quotation> {
  if (!raw || typeof raw !== "object") throw bad("Quotation missing.");
  const q = normalizeQuotation(raw);
  const errs = validateQuotation(q);
  if (errs.length) throw bad(errs[0]);
  if (!(await colGet("quotes", q.number)) && (await colList("quotes")).length >= MAX_QUOTES) throw bad("Quotation limit reached.");
  await colPut("quotes", q.number, q); return q;
}
export async function deleteQuote(number: unknown): Promise<void> { const q = await getQuote(number); await colDel("quotes", q.number); }
export async function nextQuoteNumber(date = istToday()): Promise<string> { return nextQuotationNumber(date, (await colList<Quotation>("quotes")).map((q) => q.number)); }

// ── documents ──
export const listDocs = async (): Promise<Doc[]> => (await colList<Doc>("docs")).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
export async function getDoc(id: unknown): Promise<Doc> {
  const d = typeof id === "string" && id.length <= 160 ? await colGet<Doc>("docs", id) : null;
  if (!d) throw new BookingError(404, "Document not found.");
  return d;
}
export async function saveDoc(raw: unknown): Promise<Doc> {
  const d = raw as Doc;
  if (!d || typeof d !== "object" || typeof d.type !== "string") throw bad("Document missing.");
  const errs = validateDoc(d);
  if (errs.length) throw bad(errs[0]);
  const id = docId(d);
  if (!(await colGet("docs", id)) && (await colList("docs")).length >= MAX_DOCS) throw bad("Document limit reached.");
  await colPut("docs", id, d); return d;
}
export async function deleteDoc(id: unknown): Promise<void> {
  if (typeof id !== "string" || id.length > 160 || !(await colGet("docs", id))) throw new BookingError(404, "Document not found.");
  await colDel("docs", id);
}
/** One-time copy of the browser-only lists. Invalid rows are skipped and counted, existing server rows are never overwritten. */
export async function importLocal(quotes: unknown, docs: unknown) {
  let q = 0, d = 0, skipped = 0;
  for (const raw of (Array.isArray(quotes) ? quotes : []).slice(0, 200)) {
    try { const n = normalizeQuotation(raw); if (validateQuotation(n).length || (await colGet("quotes", n.number))) { skipped++; continue; } await colPut("quotes", n.number, n); q++; } catch { skipped++; }
  }
  for (const raw of (Array.isArray(docs) ? docs : []).slice(0, 300)) {
    try { const x = raw as Doc; if (!x || typeof x.type !== "string" || validateDoc(x).length || (await colGet("docs", docId(x)))) { skipped++; continue; } await colPut("docs", docId(x), x); d++; } catch { skipped++; }
  }
  return { quotes: q, docs: d, skipped };
}

// ── report ──
export async function financeSummary(from: string, to: string, now = Date.now()) {
  const today = istToday(now);
  const [payments, expenses, invoices, quotes, bookings] = await Promise.all([
    listPayments(), colList<Expense>("expenses"), colList<Doc>("docs"), colList<Quotation>("quotes"), getStore().list(500),
  ]);
  return financeReport({ payments, expenses, invoices, quotes: quotes.map(normalizeQuotation), outstandingFromLeads: computeStats(bookings, now).outstanding, today }, from, to);
}
export async function monthFinance(now = Date.now()) {
  const today = istToday(now); const from = today.slice(0, 8) + "01";
  const r = await financeSummary(from, today, now);
  return { month: today.slice(0, 7), revenue: r.revenue, expenses: r.expenses, profit: r.profit };
}
