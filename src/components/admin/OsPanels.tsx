import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, CalendarClock, CheckCircle2, Circle, Loader2, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { istToday } from "../../../shared/booking";
import { TASK_CATEGORIES, TASK_PRIORITIES, isTaskOverdue, type Task } from "../../../shared/tasks";

/** Business OS panels: Overview (today), Tasks, and the AI Command Center. All data comes from /api/admin/os-* (real database). */
async function call<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${action}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const card = "rounded-3xl border border-white/60 bg-white/75 p-4 shadow-lg backdrop-blur-xl sm:p-5";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const PRIO: Record<string, string> = { urgent: "bg-rose-100 text-rose-700", high: "bg-orange-100 text-orange-700", medium: "bg-sky-100 text-sky-700", low: "bg-slate-100 text-slate-600" };

interface LeadRow { ref: string; name: string; service: string; statusLabel: string; followUpAt: string; balance: number }
interface TaskRow { id: string; title: string; priority: string; due: string }
interface Overview {
  today: string;
  totals: { leads: number; newEnquiries: number; activeClients: number; ongoingProjects: number; completed: number; revenue: number; pendingPayments: number; conversionRate: number; prospectsDue: number };
  followUpsToday: LeadRow[];
  tasks: { open: number; overdue: number; dueToday: TaskRow[]; overdueList: TaskRow[]; upcoming: TaskRow[] };
  pendingPaymentLeads: LeadRow[];
  pendingApprovals: number; expenses: number | null; netProfit: number | null;
  recentActivity: { at: string; actor: string; action: string; summary: string; ok: boolean }[];
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function Tile({ label, value, sub, soon, onClick }: { label: string; value: string; sub?: string; soon?: boolean; onClick?: () => void }) {
  const cls = `min-h-[88px] rounded-2xl border p-4 text-left ${soon ? "border-dashed border-slate-200 bg-white/40" : "border-white/70 bg-white/80 shadow-sm"} ${onClick ? "transition hover:shadow-md" : ""}`;
  const body = <><div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</div><div className={`mt-1 text-2xl font-extrabold ${soon ? "text-slate-300" : "text-slate-900"}`}>{value}</div>{sub && <div className="text-xs text-slate-500">{sub}</div>}</>;
  return onClick ? <button type="button" onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className={card}><div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-800">{title}</h2>{action}</div>{children}</section>;
}
const Empty = ({ children }: { children: ReactNode }) => <p className="py-4 text-center text-sm text-slate-400">{children}</p>;

export function OverviewPanel({ onGo }: { onGo: (tab: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "os-overview"], queryFn: () => call<Overview>("os-overview"), retry: false });
  const done = useMutation({ mutationFn: (id: string) => call("os-task", { op: "complete", id }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin"] }), onError: (e: Error) => toast.error(e.message) });
  if (q.isLoading) return <div aria-busy="true" className="animate-pulse"><div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-[88px] rounded-2xl bg-white/80" />)}</div><div className="grid gap-4 md:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-48 rounded-3xl bg-white/80" />)}</div></div>;
  if (q.isError || !q.data) return <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm font-medium text-rose-700"><AlertCircle className="h-5 w-5" /><span className="flex-1">{(q.error as Error)?.message || "Could not load."}</span><button onClick={() => q.refetch()} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold shadow-sm">Retry</button></div>;
  const o = q.data;
  const t = o.totals;
  const urgent = [...o.tasks.overdueList, ...o.tasks.dueToday];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Total leads" value={String(t.leads)} onClick={() => onGo("leads")} />
        <Tile label="New enquiries" value={String(t.newEnquiries)} sub="waiting for a reply" onClick={() => onGo("leads")} />
        <Tile label="Active clients" value={String(t.activeClients)} sub={`${t.completed} completed`} />
        <Tile label="Ongoing projects" value={String(t.ongoingProjects)} />
        <Tile label="Revenue received" value={inr(t.revenue)} />
        <Tile label="Pending payments" value={inr(t.pendingPayments)} />
        <Tile label="Conversion" value={`${t.conversionRate}%`} />
        <Tile label="Clients to approach" value={String(t.prospectsDue)} sub="from the Clients tab" onClick={() => onGo("clients")} />
        <Tile label="Awaiting approval" value={String(o.pendingApprovals ?? 0)} sub="AI requests for you" onClick={() => onGo("approvals")} />
        <Tile label="Expenses (this month)" value={o.expenses == null ? "—" : inr(o.expenses)} onClick={() => onGo("finance")} />
        <Tile label="Net profit (this month)" value={o.netProfit == null ? "—" : inr(o.netProfit)} sub="received − expenses" onClick={() => onGo("finance")} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={`Today's follow-ups (${o.followUpsToday.length})`} action={<button onClick={() => onGo("leads")} className="text-xs font-bold text-primary">Open leads</button>}>
          {o.followUpsToday.length === 0 ? <Empty>No lead follow-ups due today.</Empty> : <ul className="divide-y divide-slate-100">{o.followUpsToday.map((l) => <li key={l.ref} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><div className="truncate text-sm font-bold text-slate-900">{l.name}</div><div className="truncate text-xs text-slate-500">{l.service} · {l.ref}</div></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${l.followUpAt < o.today ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>{l.followUpAt < o.today ? `late · ${l.followUpAt}` : "today"}</span></li>)}</ul>}
        </Section>
        <Section title={`Tasks needing attention (${urgent.length})`} action={<button onClick={() => onGo("tasks")} className="text-xs font-bold text-primary">All tasks</button>}>
          {urgent.length === 0 ? <Empty>Nothing overdue or due today. 🎉</Empty> : <ul className="divide-y divide-slate-100">{urgent.map((x) => <li key={x.id} className="flex items-center gap-3 py-2.5"><button aria-label="Mark done" onClick={() => done.mutate(x.id)} className="text-slate-300 hover:text-emerald-500"><Circle className="h-5 w-5" /></button><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold text-slate-900">{x.title}</div><div className="text-xs text-slate-500">{x.due < o.today ? <span className="font-bold text-rose-600">overdue · {x.due}</span> : "due today"}</div></div><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${PRIO[x.priority]}`}>{x.priority}</span></li>)}</ul>}
        </Section>
        <Section title="Pending payments">
          {o.pendingPaymentLeads.length === 0 ? <Empty>No balances waiting.</Empty> : <ul className="divide-y divide-slate-100">{o.pendingPaymentLeads.map((l) => <li key={l.ref} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><div className="truncate text-sm font-bold text-slate-900">{l.name}</div><div className="truncate text-xs text-slate-500">{l.service}</div></div><span className="shrink-0 text-sm font-extrabold text-amber-700">{inr(l.balance)}</span></li>)}</ul>}
        </Section>
        <Section title="Upcoming this week">
          {o.tasks.upcoming.length === 0 ? <Empty>No tasks due in the next 7 days.</Empty> : <ul className="divide-y divide-slate-100">{o.tasks.upcoming.map((x) => <li key={x.id} className="flex items-center justify-between gap-3 py-2.5"><span className="truncate text-sm font-bold text-slate-900">{x.title}</span><span className="flex shrink-0 items-center gap-1 text-xs text-slate-500"><CalendarClock className="h-3.5 w-3.5" />{x.due}</span></li>)}</ul>}
        </Section>
      </div>
      <Section title="Recent activity">
        {o.recentActivity.length === 0 ? <Empty>Activity from the admin, the Command Center and AI tools will show up here.</Empty> : <ul className="divide-y divide-slate-100">{o.recentActivity.map((a, i) => <li key={i} className="flex items-start justify-between gap-3 py-2 text-sm"><span className={a.ok ? "text-slate-700" : "text-rose-600"}>{a.summary} <span className="text-xs text-slate-400">· {a.actor}</span></span><span className="shrink-0 text-xs text-slate-400">{when(a.at)}</span></li>)}</ul>}
      </Section>
    </div>
  );
}

export function TasksPanel() {
  const qc = useQueryClient();
  const today = istToday();
  const [v, setV] = useState({ title: "", due: today, priority: "medium", category: "client", notes: "" });
  const [showDone, setShowDone] = useState(false);
  const q = useQuery({ queryKey: ["admin", "os-tasks"], queryFn: () => call<{ tasks: Task[] }>("os-tasks"), retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const add = useMutation({ mutationFn: () => call("os-task", { op: "create", ...v }), onSuccess: () => { setV({ ...v, title: "", notes: "" }); toast.success("Task added"); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const toggle = useMutation({ mutationFn: (t: Task) => call("os-task", { op: "update", id: t.id, done: !t.done }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const del = useMutation({ mutationFn: (id: string) => call("os-task", { op: "delete", id }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const all = q.data?.tasks ?? [];
  const open = all.filter((t) => !t.done);
  const groups: [string, Task[]][] = [
    ["Overdue", open.filter((t) => isTaskOverdue(t, today))], ["Today", open.filter((t) => t.due === today)],
    ["Upcoming", open.filter((t) => t.due > today)], ["No date", open.filter((t) => !t.due)],
  ];
  const Row = ({ t }: { t: Task }) => (
    <li className="flex items-center gap-3 py-2.5">
      <button aria-label={t.done ? "Mark not done" : "Mark done"} onClick={() => toggle.mutate(t)} className={t.done ? "text-emerald-500" : "text-slate-300 hover:text-emerald-500"}>{t.done ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}</button>
      <div className="min-w-0 flex-1"><div className={`truncate text-sm font-bold ${t.done ? "text-slate-400 line-through" : "text-slate-900"}`}>{t.title}</div><div className="truncate text-xs text-slate-500">{[t.due && `due ${t.due}`, t.category, t.leadRef].filter(Boolean).join(" · ")}</div></div>
      <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${PRIO[t.priority]}`}>{t.priority}</span>
      <button aria-label="Delete task" onClick={() => { if (window.confirm(`Delete "${t.title}"?`)) del.mutate(t.id); }} className="text-slate-300 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
    </li>
  );
  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className={`${card} grid gap-3 sm:grid-cols-6`}>
        <input className={`${input} sm:col-span-6`} placeholder="New task… e.g. Send quote to Rahul" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={140} />
        <input type="date" className={`${input} sm:col-span-2`} value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} aria-label="Due date" />
        <select className={`${input} sm:col-span-2`} value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })} aria-label="Priority">{TASK_PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
        <select className={`${input} sm:col-span-2`} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} aria-label="Category">{TASK_CATEGORIES.map((p) => <option key={p}>{p}</option>)}</select>
        <button disabled={add.isPending || v.title.trim().length < 2} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-sm font-bold text-white disabled:opacity-50 sm:col-span-6">{add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Add task</button>
      </form>
      {q.isLoading && <div className="h-40 animate-pulse rounded-3xl bg-white/80" />}
      {q.isError && <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700"><AlertCircle className="h-5 w-5" /><span className="flex-1">{(q.error as Error).message}</span><button onClick={() => q.refetch()} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold shadow-sm">Retry</button></div>}
      {q.data && open.length === 0 && <Section title="Tasks"><Empty>No open tasks. Add one above — or ask the AI to.</Empty></Section>}
      {groups.map(([name, list]) => list.length > 0 && <Section key={name} title={`${name} (${list.length})`}><ul className="divide-y divide-slate-100">{list.map((t) => <Row key={t.id} t={t} />)}</ul></Section>)}
      {all.some((t) => t.done) && <button onClick={() => setShowDone((s) => !s)} className="mx-auto block text-xs font-bold text-slate-500">{showDone ? "Hide" : "Show"} completed ({all.filter((t) => t.done).length})</button>}
      {showDone && <Section title="Completed"><ul className="divide-y divide-slate-100">{all.filter((t) => t.done).map((t) => <Row key={t.id} t={t} />)}</ul></Section>}
    </div>
  );
}

type Block =
  | { type: "text"; text: string }
  | { type: "list"; title?: string; items: { title: string; sub?: string; tag?: string }[]; empty?: string }
  | { type: "stats"; items: { label: string; value: string }[] };
interface Msg { role: "me" | "ai"; text: string; blocks?: Block[] }

function Blocks({ blocks }: { blocks: Block[] }) {
  return <div className="mt-2 space-y-3">{blocks.map((b, i) => b.type === "text" ? <p key={i} className="text-sm text-slate-600">{b.text}</p>
    : b.type === "stats" ? <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-3">{b.items.map((s) => <div key={s.label} className="rounded-xl bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{s.label}</div><div className="text-base font-extrabold text-slate-900">{s.value}</div></div>)}</div>
    : <div key={i}>{b.title && <div className="mb-1 text-xs font-extrabold uppercase tracking-wide text-slate-500">{b.title}</div>}{b.items.length === 0 ? <p className="text-sm text-slate-400">{b.empty || "Nothing here."}</p> : <ul className="divide-y divide-slate-100 rounded-xl bg-slate-50/70 px-3">{b.items.map((it, j) => <li key={j} className="flex items-center justify-between gap-3 py-2"><div className="min-w-0"><div className="truncate text-sm font-bold text-slate-900">{it.title}</div>{it.sub && <div className="truncate text-xs text-slate-500">{it.sub}</div>}</div>{it.tag && <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 shadow-sm">{it.tag}</span>}</li>)}</ul>}</div>)}</div>;
}

export function CommandPanel() {
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "ai", text: "Ask me about your business — I answer only from your real data. Pick an example or type your own." }]);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const ex = useQuery({ queryKey: ["admin", "os-examples"], queryFn: () => call<{ examples: string[]; ai?: boolean }>("os-examples"), retry: false, staleTime: Infinity });
  const act = useQuery({ queryKey: ["admin", "os-activity"], queryFn: () => call<{ activity: Overview["recentActivity"] }>("os-activity"), retry: false });
  const run = useMutation({
    mutationFn: (t: string) => call<{ reply: string; blocks: Block[] }>("os-command", { text: t }),
    onSuccess: (r) => { setMsgs((m) => [...m, { role: "ai", text: r.reply, blocks: r.blocks }]); act.refetch(); },
    onError: (e: Error) => setMsgs((m) => [...m, { role: "ai", text: `Could not do that: ${e.message}` }]),
  });
  const send = (t: string) => { const s = t.trim(); if (!s || run.isPending) return; setMsgs((m) => [...m, { role: "me", text: s }]); setText(""); run.mutate(s); };
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [msgs.length]);
  return (
    <div className="space-y-4">
      <div className={`${card} flex flex-col`}>
        <div className="mb-3 flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-slate-800"><Sparkles className="h-4 w-4 text-primary" />AI Command Center</div>
        <div className="max-h-[52vh] min-h-[220px] space-y-3 overflow-y-auto pr-1" aria-live="polite">
          {msgs.map((m, i) => <div key={i} className={m.role === "me" ? "flex justify-end" : ""}><div className={`max-w-full rounded-2xl px-4 py-3 text-sm ${m.role === "me" ? "bg-primary text-white" : "w-full bg-white shadow-sm"}`}><div className={m.role === "ai" ? "font-semibold text-slate-900" : ""}>{m.text}</div>{m.blocks && <Blocks blocks={m.blocks} />}</div></div>)}
          {run.isPending && <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking your data…</div>}
          <div ref={end} />
        </div>
        <p className="mt-2 text-xs text-slate-500">{ex.data?.ai ? "AI mode: ask anything in English or Hinglish — it reads your real data and can draft messages, but cannot change anything." : "Quick mode: understands common commands. Add an AI key in Vercel to ask free-form questions."}</p>
        <div className="mt-3 flex flex-wrap gap-2">{(ex.data?.examples ?? []).map((e) => <button key={e} onClick={() => send(e)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">{e}</button>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="mt-3 flex gap-2">
          <input className={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Show pending payments" maxLength={300} aria-label="Command" />
          <button disabled={run.isPending || !text.trim()} aria-label="Send" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white disabled:opacity-50"><Send className="h-4 w-4" /></button>
        </form>
      </div>
      <Section title="Activity log">
        {!act.data?.activity.length ? <Empty>No activity yet.</Empty> : <ul className="divide-y divide-slate-100">{act.data.activity.map((a, i) => <li key={i} className="flex items-start justify-between gap-3 py-2 text-sm"><span className={a.ok ? "text-slate-700" : "text-rose-600"}>{a.summary} <span className="text-xs text-slate-400">· {a.actor} · {a.action}{a.ok ? "" : " · failed"}</span></span><span className="shrink-0 text-xs text-slate-400">{when(a.at)}</span></li>)}</ul>}
      </Section>
    </div>
  );
}
