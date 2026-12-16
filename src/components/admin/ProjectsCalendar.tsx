import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Circle, Loader2, Plus, Trash2, X } from "lucide-react";
import { istToday } from "../../../shared/booking";
import { EVENT_TYPES, PROJECT_STATUSES, PROJECT_STATUS_LABELS, projectProgress, type CalEvent, type CalItem, type Project } from "../../../shared/os2";

/** Projects (with milestones) and the unified Calendar. Everything is read from / written to /api/admin/os-*. */
async function call<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${action}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const card = "rounded-3xl border border-white/60 bg-white/75 p-4 shadow-lg backdrop-blur-xl sm:p-5";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const ST: Record<string, string> = { planning: "bg-slate-100 text-slate-700", in_progress: "bg-blue-100 text-blue-700", review: "bg-violet-100 text-violet-700", delivered: "bg-emerald-100 text-emerald-700", on_hold: "bg-amber-100 text-amber-700", cancelled: "bg-rose-100 text-rose-700" };
const Err = ({ q }: { q: { error: unknown; refetch: () => void } }) => <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700"><AlertCircle className="h-5 w-5" /><span className="flex-1">{(q.error as Error).message}</span><button onClick={() => q.refetch()} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold shadow-sm">Retry</button></div>;
const L = ({ t, children, className = "" }: { t: string; children: ReactNode; className?: string }) => <label className={`block space-y-1 ${className}`}><span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t}</span>{children}</label>;

export function ProjectsPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "os-projects"], queryFn: () => call<{ projects: Project[] }>("os-projects"), retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ title: "", clientName: "", leadRef: "", budget: "", deadline: "" });
  const create = useMutation({ mutationFn: () => call("os-project", { op: "create", ...v }), onSuccess: () => { toast.success("Project created"); setV({ title: "", clientName: "", leadRef: "", budget: "", deadline: "" }); setOpen(false); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const upd = useMutation({ mutationFn: (b: Record<string, unknown>) => call("os-project", { op: "update", ...b }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const del = useMutation({ mutationFn: (id: string) => call("os-project", { op: "delete", id }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const [ms, setMs] = useState<Record<string, { title: string; due: string; amount: string }>>({});
  const today = istToday();
  const list = q.data?.projects ?? [];
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-800">Projects ({list.length})</h2><button onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-bold text-white shadow-sm">{open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{open ? "Close" : "New project"}</button></div>
      {open && (
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className={`${card} grid gap-3 sm:grid-cols-2`}>
          <L t="Project title *" className="sm:col-span-2"><input className={input} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={120} required autoFocus /></L>
          <L t="Lead ref (fills client + budget)"><input className={input} value={v.leadRef} onChange={(e) => setV({ ...v, leadRef: e.target.value })} placeholder="NP-1A2B3C4D" /></L>
          <L t="Client name"><input className={input} value={v.clientName} onChange={(e) => setV({ ...v, clientName: e.target.value })} /></L>
          <L t="Budget (₹)"><input className={input} inputMode="numeric" value={v.budget} onChange={(e) => setV({ ...v, budget: e.target.value })} /></L>
          <L t="Deadline"><input type="date" min={today} className={input} value={v.deadline} onChange={(e) => setV({ ...v, deadline: e.target.value })} /></L>
          <button disabled={create.isPending || v.title.trim().length < 2} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary py-2.5 font-bold text-white disabled:opacity-50 sm:col-span-2">{create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Create project</button>
        </form>
      )}
      {q.isLoading && <div className="h-40 animate-pulse rounded-3xl bg-white/80" />}
      {q.isError && <Err q={q} />}
      {q.data && list.length === 0 && <p className={`${card} text-center text-sm text-slate-400`}>No projects yet. Create one when a client confirms.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((p) => {
          const pct = projectProgress(p);
          const late = !!p.deadline && p.deadline < today && p.status !== "delivered" && p.status !== "cancelled";
          const m = ms[p.id] ?? { title: "", due: "", amount: "" };
          return (
            <article key={p.id} className={card}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><h3 className="truncate text-base font-extrabold text-slate-900">{p.title}</h3><p className="truncate text-xs text-slate-500">{[p.clientName, p.leadRef, p.budget ? inr(p.budget) : ""].filter(Boolean).join(" · ")}</p></div>
                <button aria-label="Delete project" onClick={() => { if (window.confirm(`Delete "${p.title}" and its milestones?`)) del.mutate(p.id); }} className="text-slate-300 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select aria-label="Status" value={p.status} onChange={(e) => upd.mutate({ id: p.id, status: e.target.value })} className={`rounded-full px-3 py-1.5 text-xs font-bold outline-none ${ST[p.status]}`}>{PROJECT_STATUSES.map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABELS[s]}</option>)}</select>
                <input type="date" aria-label="Deadline" value={p.deadline} onChange={(e) => upd.mutate({ id: p.id, deadline: e.target.value })} className={`rounded-full border px-3 py-1 text-xs font-bold ${late ? "border-rose-300 text-rose-600" : "border-slate-200 text-slate-600"}`} />
                {late && <span className="text-xs font-bold text-rose-600">overdue</span>}
              </div>
              <div className="mt-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><div className="mb-1 flex justify-between text-[11px] font-bold text-slate-500"><span>Progress</span><span>{pct}%</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div></div>
              <ul className="mt-3 divide-y divide-slate-100">
                {p.milestones.map((x) => (
                  <li key={x.id} className="flex items-center gap-3 py-2">
                    <button aria-label={x.done ? "Mark not done" : "Mark done"} onClick={() => upd.mutate({ id: p.id, toggleMilestone: x.id })} className={x.done ? "text-emerald-500" : "text-slate-300 hover:text-emerald-500"}>{x.done ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}</button>
                    <div className="min-w-0 flex-1"><div className={`truncate text-sm font-bold ${x.done ? "text-slate-400 line-through" : "text-slate-900"}`}>{x.title}</div><div className="text-xs text-slate-500">{[x.due && `due ${x.due}`, x.amount ? inr(x.amount) : ""].filter(Boolean).join(" · ")}</div></div>
                    <button aria-label="Remove milestone" onClick={() => upd.mutate({ id: p.id, removeMilestone: x.id })} className="text-slate-300 hover:text-rose-500"><X className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
              <form onSubmit={(e) => { e.preventDefault(); if (m.title.trim().length < 2) return; upd.mutate({ id: p.id, addMilestone: m }, { onSuccess: () => setMs({ ...ms, [p.id]: { title: "", due: "", amount: "" } }) }); }} className="mt-2 grid grid-cols-6 gap-2">
                <input className={`${input} col-span-6 sm:col-span-3`} placeholder="Add milestone…" value={m.title} onChange={(e) => setMs({ ...ms, [p.id]: { ...m, title: e.target.value } })} maxLength={120} />
                <input type="date" aria-label="Milestone due" className={`${input} col-span-3 sm:col-span-2`} value={m.due} onChange={(e) => setMs({ ...ms, [p.id]: { ...m, due: e.target.value } })} />
                <input aria-label="Milestone amount" className={`${input} col-span-2 sm:col-span-1`} inputMode="numeric" placeholder="₹" value={m.amount} onChange={(e) => setMs({ ...ms, [p.id]: { ...m, amount: e.target.value } })} />
                <button aria-label="Add milestone" disabled={m.title.trim().length < 2} className="flex items-center justify-center rounded-xl bg-primary text-white disabled:opacity-40 sm:hidden"><Plus className="h-4 w-4" /></button>
              </form>
            </article>
          );
        })}
      </div>
    </div>
  );
}

const KIND_STYLE: Record<CalItem["kind"], string> = { event: "bg-blue-100 text-blue-800", deadline: "bg-rose-100 text-rose-700", milestone: "bg-violet-100 text-violet-700", task: "bg-amber-100 text-amber-800", followup: "bg-emerald-100 text-emerald-700", prospect: "bg-slate-100 text-slate-700" };
const KIND_DOT: Record<CalItem["kind"], string> = { event: "bg-blue-500", deadline: "bg-rose-500", milestone: "bg-violet-500", task: "bg-amber-500", followup: "bg-emerald-500", prospect: "bg-slate-400" };
const KIND_LABEL: Record<CalItem["kind"], string> = { event: "Event", deadline: "Deadline", milestone: "Milestone", task: "Task", followup: "Follow-up", prospect: "Client" };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => new Date(`${s}T00:00:00`);
const addDay = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };

export function CalendarPanel() {
  const qc = useQueryClient();
  const today = istToday();
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [cursor, setCursor] = useState(today);
  const [sel, setSel] = useState(today);
  const range = useMemo(() => {
    const c = parse(cursor);
    if (view === "day") return { from: cursor, to: cursor };
    if (view === "week") { const s = addDay(cursor, -c.getDay()); return { from: s, to: addDay(s, 6) }; }
    const first = new Date(c.getFullYear(), c.getMonth(), 1);
    const s = addDay(iso(first), -first.getDay());
    return { from: s, to: addDay(s, 41) };
  }, [cursor, view]);
  const q = useQuery({ queryKey: ["admin", "os-calendar", range.from, range.to], queryFn: () => call<{ items: CalItem[] }>(`os-calendar?from=${range.from}&to=${range.to}`), retry: false });
  const items = q.data?.items ?? [];
  const byDay = useMemo(() => { const m = new Map<string, CalItem[]>(); items.forEach((i) => m.set(i.date, [...(m.get(i.date) ?? []), i])); return m; }, [items]);
  const [ev, setEv] = useState({ title: "", date: today, time: "", type: "meeting", notes: "" });
  const add = useMutation({ mutationFn: () => call<{ event: CalEvent }>("os-event", { op: "create", ...ev }), onSuccess: () => { toast.success("Event added"); setEv({ ...ev, title: "", notes: "" }); qc.invalidateQueries({ queryKey: ["admin"] }); }, onError: (e: Error) => toast.error(e.message) });
  const delEv = useMutation({ mutationFn: (id: string) => call("os-event", { op: "delete", id }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin"] }), onError: (e: Error) => toast.error(e.message) });
  const step = (n: number) => { const c = parse(cursor); if (view === "month") c.setMonth(c.getMonth() + n); else c.setDate(c.getDate() + n * (view === "week" ? 7 : 1)); setCursor(iso(c)); if (view === "day") setSel(iso(c)); };
  const title = parse(cursor).toLocaleDateString("en-IN", view === "day" ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : { month: "long", year: "numeric" });
  const days: string[] = Array.from({ length: view === "month" ? 42 : view === "week" ? 7 : 1 }, (_, i) => addDay(range.from, i));
  const dayItems = (view === "day" ? items : byDay.get(sel) ?? []);
  const Item = ({ i }: { i: CalItem }) => (
    <li className="flex items-start gap-3 py-2.5">
      <span className={`mt-0.5 shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${KIND_STYLE[i.kind]}`}>{KIND_LABEL[i.kind]}</span>
      <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold text-slate-900">{i.time && <span className="mr-1 text-slate-500">{i.time}</span>}{i.title}</div>{i.sub && <div className="truncate text-xs text-slate-500">{i.sub}</div>}</div>
      {i.kind === "event" && i.id && <button aria-label="Delete event" onClick={() => { if (window.confirm(`Delete "${i.title}"?`)) delEv.mutate(i.id as string); }} className="text-slate-300 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>}
    </li>
  );
  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1"><button aria-label="Previous" onClick={() => step(-1)} className="rounded-full p-2 hover:bg-slate-100"><ChevronLeft className="h-4 w-4" /></button><h2 className="min-w-[10rem] text-center text-sm font-extrabold uppercase tracking-wide text-slate-800">{title}</h2><button aria-label="Next" onClick={() => step(1)} className="rounded-full p-2 hover:bg-slate-100"><ChevronRight className="h-4 w-4" /></button><button onClick={() => { setCursor(today); setSel(today); }} className="ml-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600">Today</button></div>
          <div role="tablist" aria-label="Calendar view" className="flex gap-1 rounded-full bg-slate-100 p-1">{(["month", "week", "day"] as const).map((x) => <button key={x} role="tab" aria-selected={view === x} onClick={() => { setView(x); if (x === "day") setCursor(sel); }} className={`rounded-full px-3.5 py-1.5 text-xs font-bold capitalize ${view === x ? "bg-white text-primary shadow-sm" : "text-slate-500"}`}>{x}</button>)}</div>
        </div>
        {q.isError && <Err q={q} />}
        {view !== "day" && (
          <>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-slate-400">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d}>{d}</div>)}</div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {days.map((d) => {
                const list = byDay.get(d) ?? [];
                const other = view === "month" && parse(d).getMonth() !== parse(cursor).getMonth();
                return (
                  <button key={d} onClick={() => setSel(d)} aria-label={`${d}, ${list.length} items`} aria-pressed={sel === d} className={`flex min-h-[${view === "week" ? "120" : "56"}px] flex-col items-start rounded-xl border p-1.5 text-left transition ${sel === d ? "border-primary bg-primary/5" : "border-transparent bg-white/60 hover:bg-white"} ${other ? "opacity-40" : ""}`}>
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${d === today ? "bg-primary text-white" : "text-slate-700"}`}>{parse(d).getDate()}</span>
                    <span className="mt-1 flex flex-wrap gap-0.5">{list.slice(0, view === "week" ? 8 : 4).map((i, k) => <span key={k} className={`h-1.5 w-1.5 rounded-full ${KIND_DOT[i.kind]}`} />)}</span>
                    {view === "week" && list.slice(0, 3).map((i, k) => <span key={k} className="mt-0.5 w-full truncate text-[10px] font-semibold text-slate-600">{i.title}</span>)}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-5">
        <section className={`${card} lg:col-span-3`}>
          <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-slate-800">{parse(view === "day" ? cursor : sel).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}</h3>
          {q.isLoading ? <div className="h-16 animate-pulse rounded-xl bg-slate-100" /> : dayItems.length === 0 ? <p className="py-6 text-center text-sm text-slate-400">Nothing scheduled.</p> : <ul className="divide-y divide-slate-100">{dayItems.map((i, k) => <Item key={k} i={i} />)}</ul>}
        </section>
        <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className={`${card} space-y-3 lg:col-span-2`}>
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-800">Add event</h3>
          <input className={input} placeholder="Client call, site visit…" value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} maxLength={140} aria-label="Event title" />
          <div className="grid grid-cols-2 gap-2"><input type="date" className={input} value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value })} aria-label="Date" /><input type="time" className={input} value={ev.time} onChange={(e) => setEv({ ...ev, time: e.target.value })} aria-label="Time" /></div>
          <select className={input} value={ev.type} onChange={(e) => setEv({ ...ev, type: e.target.value })} aria-label="Type">{EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <button disabled={add.isPending || ev.title.trim().length < 2} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-sm font-bold text-white disabled:opacity-50">{add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Add to calendar</button>
        </form>
      </div>
    </div>
  );
}
