/** Business OS phase 3: expenses, quotation state and the financial report. Pure functions — no I/O. */
import { addDaysISO, sumItems, type Quotation } from "./quotation.js";
import { invoiceTotals, type Doc } from "./documents.js";

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const okDate = (d: string) => DATE_RE.test(d) && !Number.isNaN(Date.parse(d));
type R<T> = { ok: true; value: T } | { ok: false; error: string };

export const EXPENSE_CATEGORIES = ["software", "hosting", "ads", "tools", "freelancer", "travel", "office", "tax", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export interface Expense { id: string; createdAt: string; date: string; amount: number; category: ExpenseCategory; vendor: string; note: string; leadRef: string; projectId: string }

export function validateExpense(i: Record<string, unknown>, create: boolean): R<Partial<Expense>> {
  const out: Partial<Expense> = {};
  if (create || i.amount !== undefined) {
    const n = Number(i.amount);
    if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return { ok: false, error: "Amount must be more than ₹0." };
    out.amount = Math.round(n);
  }
  if (create || i.date !== undefined) { const d = clean(i.date, 10); if (!okDate(d)) return { ok: false, error: "Pick a valid date (YYYY-MM-DD)." }; out.date = d; }
  if (create || i.category !== undefined) {
    const c = (i.category ?? "other") as ExpenseCategory;
    if (!EXPENSE_CATEGORIES.includes(c)) return { ok: false, error: `Category must be one of: ${EXPENSE_CATEGORIES.join(", ")}.` };
    out.category = c;
  }
  if (i.vendor !== undefined) out.vendor = clean(i.vendor, 80);
  if (i.note !== undefined) out.note = clean(i.note, 300);
  if (i.leadRef !== undefined) out.leadRef = clean(i.leadRef, 20).toUpperCase();
  if (i.projectId !== undefined) out.projectId = clean(i.projectId, 64);
  return { ok: true, value: out };
}

/** Quotation lifecycle as shown to the owner: a "sent" quotation past its validity date is "expired". */
export type QuoteState = "draft" | "sent" | "accepted" | "declined" | "expired";
export const quoteExpiry = (q: Pick<Quotation, "date" | "validDays">) => addDaysISO(q.date, q.validDays);
export function quoteState(q: Pick<Quotation, "status" | "date" | "validDays">, today: string): QuoteState {
  if (q.status === "sent" && quoteExpiry(q) < today) return "expired";
  return q.status;
}
export const quoteTotal = (q: Pick<Quotation, "items">) => sumItems(q.items);

export interface PaymentIn { date: string; amount: number }
export interface FinanceInput {
  payments: PaymentIn[]; expenses: Pick<Expense, "date" | "amount" | "category">[];
  invoices: Doc[]; quotes: Pick<Quotation, "status" | "date" | "validDays" | "items">[]; outstandingFromLeads: number; today: string;
}
export const monthOf = (d: string) => d.slice(0, 7);

/** All figures come from recorded payments and expenses only — nothing is estimated. */
export function financeReport(inp: FinanceInput, from: string, to: string) {
  const inRange = (d: string) => d >= from && d <= to;
  const pay = inp.payments.filter((p) => inRange(p.date));
  const exp = inp.expenses.filter((e) => inRange(e.date));
  const revenue = pay.reduce((s, p) => s + p.amount, 0);
  const expenses = exp.reduce((s, e) => s + e.amount, 0);
  const months = new Map<string, { month: string; revenue: number; expenses: number; profit: number }>();
  const row = (m: string) => { let r = months.get(m); if (!r) { r = { month: m, revenue: 0, expenses: 0, profit: 0 }; months.set(m, r); } return r; };
  pay.forEach((p) => { row(monthOf(p.date)).revenue += p.amount; });
  exp.forEach((e) => { row(monthOf(e.date)).expenses += e.amount; });
  const byMonth = [...months.values()].map((r) => ({ ...r, profit: r.revenue - r.expenses })).sort((a, b) => a.month.localeCompare(b.month));
  const cat = new Map<string, number>();
  exp.forEach((e) => cat.set(e.category, (cat.get(e.category) ?? 0) + e.amount));
  const inv = inp.invoices.filter((d) => d.type === "invoice").map((d) => ({ number: d.number, client: d.clientName, date: d.date, ...invoiceTotals(d) }));
  const q = (s: string) => inp.quotes.filter((x) => quoteState(x, inp.today) === s);
  const val = (l: typeof inp.quotes) => l.reduce((n, x) => n + quoteTotal(x), 0);
  return {
    from, to, revenue, expenses, profit: revenue - expenses,
    margin: revenue > 0 ? Math.round(((revenue - expenses) / revenue) * 100) : null,
    outstanding: inp.outstandingFromLeads,
    byMonth,
    expensesByCategory: [...cat.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    invoices: { count: inv.length, invoiced: inv.reduce((s, i) => s + i.total, 0), paid: inv.reduce((s, i) => s + i.paid, 0), balance: inv.reduce((s, i) => s + i.balance, 0), unpaid: inv.filter((i) => i.balance > 0).slice(0, 20) },
    quotations: { total: inp.quotes.length, draft: q("draft").length, sent: q("sent").length, accepted: q("accepted").length, declined: q("declined").length, expired: q("expired").length, openValue: val(q("sent")), wonValue: val(q("accepted")) },
  };
}
