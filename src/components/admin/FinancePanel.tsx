import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Loader2, Plus, Trash2 } from "lucide-react";
import { istToday } from "../../../shared/booking";

/** Finance: money really received (recorded payments) minus expenses you record here. Nothing is estimated and nothing marks a payment as received. */
async function call<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${action}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}
const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
const card = "rounded-3xl border border-white/60 bg-white/75 p-4 shadow-lg backdrop-blur-xl sm:p-5";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";

interface Report {
  from: string; to: string; revenue: number; expenses: number; profit: number; margin: number | null; outstanding: number;
  byMonth: { month: string; revenue: number; expenses: number; profit: number }[];
  expensesByCategory: { category: string; amount: number }[];
  invoices: { count: number; invoiced: number; paid: number; balance: number; unpaid: { number: string; client: string; balance: number }[] };
  quotations: { total: number; draft: number; sent: number; accepted: number; declined: number; expired: number; openValue: number; wonValue: number };
}
interface Expense { id: string; date: string; amount: number; category: string; vendor: string; note: string }
interface Payment { id: string; date: string; amount: number; milestone: string; method: string; client: string; leadRef: string }

const RANGES = [{ id: "month", label: "This month" }, { id: "30d", label: "Last 30 days" }, { id: "year", label: "This year" }] as const;
const rangeOf = (id: string) => { const t = istToday(); return id === "month" ? [t.slice(0, 8) + "01", t] : id === "30d" ? [istToday(Date.now() - 29 * 86_400_000), t] : [t.slice(0, 4) + "-01-01", t]; };

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return <div className="min-h-[88px] rounded-2xl border border-white/70 bg-white/80 p-4 shadow-sm"><div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</div><div className={`mt-1 text-2xl font-extrabold ${tone === "good" ? "text-emerald-600" : tone === "bad" ? "text-rose-600" : "text-slate-900"}`}>{value}</div>{sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}</div>;
}
function Section({ title, children }: { title: string; children: ReactNode }) { return <section className={card}><h2 className="mb-3 text-sm font-extrabold text-slate-900">{title}</h2>{children}</section>; }

export default function FinancePanel() {
  const qc = useQueryClient();
  const [range, setRange] = useState<string>("month");
  const [from, to] = rangeOf(range);
  const rep = useQuery({ queryKey: ["os", "finance", from, to], queryFn: () => call<{ report: Report; categories: string[] }>(`os-finance?from=${from}&to=${to}`) });
  const exp = useQuery({ queryKey: ["os", "expenses"], queryFn: () => call<{ expenses: Expense[]; categories: string[] }>("os-expenses") });
  const pay = useQuery({ queryKey: ["os", "payments", from, to], queryFn: () => call<{ payments: Payment[] }>(`os-payments?from=${from}&to=${to}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["os"] }); qc.invalidateQueries({ queryKey: ["admin"] }); };

  const [f, setF] = useState({ amount: "", category: "software", date: istToday(), vendor: "", note: "" });
  const add = useMutation({
    mutationFn: () => call("os-expense", { op: "create", ...f, amount: Number(f.amount) }),
    onSuccess: () => { toast.success("Expense added"); setF({ ...f, amount: "", vendor: "", note: "" }); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({ mutationFn: (id: string) => call("os-expense", { op: "delete", id }), onSuccess: () => { toast.success("Expense deleted"); refresh(); }, onError: (e: Error) => toast.error(e.message) });

  if (rep.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (rep.isError || !rep.data) return <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm font-medium text-rose-700"><AlertCircle className="h-5 w-5" /><span className="flex-1">{(rep.error as Error)?.message || "Could not load."}</span><button onClick={() => rep.refetch()} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold shadow-sm">Retry</button></div>;
  const r = rep.data.report, cats = rep.data.categories;
  const maxBar = Math.max(1, ...r.byMonth.flatMap((m) => [m.revenue, m.expenses]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {RANGES.map((x) => <button key={x.id} onClick={() => setRange(x.id)} className={`rounded-full px-4 py-1.5 text-xs font-bold ${range === x.id ? "bg-primary text-white" : "bg-white/80 text-slate-600 shadow-sm"}`}>{x.label}</button>)}
        <span className="text-xs text-slate-500">{from} → {to}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Revenue received" value={inr(r.revenue)} sub="payments recorded" />
        <Tile label="Expenses" value={inr(r.expenses)} />
        <Tile label="Net profit" value={inr(r.profit)} tone={r.profit > 0 ? "good" : r.profit < 0 ? "bad" : undefined} sub={r.margin == null ? "no revenue yet" : `${r.margin}% margin`} />
        <Tile label="Still to collect" value={inr(r.outstanding)} sub="open leads, all time" />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Month by month">
          {r.byMonth.length === 0 ? <p className="text-sm text-slate-500">Nothing recorded in this period yet.</p> : (
            <ul className="space-y-3">
              {r.byMonth.map((m) => (
                <li key={m.month}>
                  <div className="flex justify-between text-xs font-semibold text-slate-600"><span>{m.month}</span><span className={m.profit < 0 ? "text-rose-600" : "text-emerald-600"}>{inr(m.profit)}</span></div>
                  <div className="mt-1 space-y-1">
                    <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-primary" style={{ width: `${(m.revenue / maxBar) * 100}%` }} /></div>
                    <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-slate-400" style={{ width: `${(m.expenses / maxBar) * 100}%` }} /></div>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">received {inr(m.revenue)} · spent {inr(m.expenses)}</div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Quotations & invoices">
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            {(["draft", "sent", "accepted", "declined", "expired"] as const).map((k) => <div key={k} className="rounded-xl bg-slate-50 p-2"><div className="text-lg font-extrabold text-slate-900">{r.quotations[k]}</div><div className="capitalize text-slate-500">{k}</div></div>)}
            <div className="rounded-xl bg-primary/10 p-2"><div className="text-sm font-extrabold text-primary">{inr(r.quotations.openValue)}</div><div className="text-slate-500">awaiting reply</div></div>
          </div>
          <div className="mt-4 text-xs text-slate-600">Invoiced {inr(r.invoices.invoiced)} · paid {inr(r.invoices.paid)} · balance <b>{inr(r.invoices.balance)}</b></div>
          {r.invoices.unpaid.length > 0 && <ul className="mt-2 divide-y divide-slate-100 text-sm">{r.invoices.unpaid.map((i) => <li key={i.number} className="flex justify-between py-1.5"><span>{i.number} · {i.client}</span><b>{inr(i.balance)}</b></li>)}</ul>}
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Add an expense">
          <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className="grid grid-cols-2 gap-3">
            <input className={input} inputMode="numeric" placeholder="Amount ₹" aria-label="Amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/\D/g, "") })} />
            <select className={input} aria-label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{cats.map((c) => <option key={c}>{c}</option>)}</select>
            <input className={input} type="date" aria-label="Date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
            <input className={input} placeholder="Vendor (optional)" aria-label="Vendor" value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} />
            <input className={`${input} col-span-2`} placeholder="Note (optional)" aria-label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
            <button disabled={add.isPending} className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">{add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Add expense</button>
          </form>
          {r.expensesByCategory.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{r.expensesByCategory.map((c) => <span key={c.category} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{c.category} {inr(c.amount)}</span>)}</div>}
        </Section>

        <Section title="Expenses">
          {exp.data?.expenses.length ? (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-sm">
              {exp.data.expenses.slice(0, 60).map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2"><div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-800">{e.vendor || e.category}</div><div className="text-xs text-slate-500">{e.date} · {e.category}{e.note ? ` · ${e.note}` : ""}</div></div><b>{inr(e.amount)}</b>
                  <button aria-label="Delete expense" onClick={() => { if (window.confirm("Delete this expense?")) del.mutate(e.id); }} className="rounded-full p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button></li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No expenses yet. Add hosting, tools, ads — profit is calculated from these.</p>}
        </Section>
      </div>

      <Section title="Payments received">
        {pay.data?.payments.length ? (
          <ul className="divide-y divide-slate-100 text-sm">{pay.data.payments.slice(0, 40).map((p) => <li key={p.id} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate"><b className="text-slate-800">{p.client}</b> <span className="text-xs text-slate-500">· {p.milestone} · {p.method} · {p.date}</span></span><b className="text-emerald-600">{inr(p.amount)}</b></li>)}</ul>
        ) : <p className="text-sm text-slate-500">No payments in this period. Payments appear here only after they are verified or recorded by you in Leads.</p>}
      </Section>
    </div>
  );
}
