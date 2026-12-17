import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Check, Loader2, ShieldCheck, X } from "lucide-react";

async function call<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${action}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}
const card = "rounded-3xl border border-white/60 bg-white/75 p-4 shadow-lg backdrop-blur-xl sm:p-5";
interface Approval { id: string; createdAt: string; kind: string; requestedBy: string; summary: string; status: "pending" | "approved" | "rejected" | "failed"; result?: string; decidedAt?: string }
interface Act { at: string; actor: string; action: string; summary: string; ok: boolean }
const STATUS_CLS = { pending: "bg-amber-100 text-amber-800", approved: "bg-emerald-100 text-emerald-700", rejected: "bg-slate-100 text-slate-600", failed: "bg-rose-100 text-rose-700" } as const;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Approvals + audit trail. Sensitive actions requested by the AI wait here; only a click in this admin runs them. */
export default function ApprovalsPanel() {
  const qc = useQueryClient();
  const ap = useQuery({ queryKey: ["admin", "os-approvals"], queryFn: () => call<{ approvals: Approval[] }>("os-approvals") });
  const [actor, setActor] = useState("all");
  const log = useQuery({ queryKey: ["admin", "os-activity", "full"], queryFn: () => call<{ activity: Act[] }>("os-activity?limit=200") });
  const decide = useMutation({
    mutationFn: (v: { id: string; op: "approve" | "reject" }) => call<{ approval: Approval }>("os-approval", v),
    onSuccess: (d) => { d.approval.status === "failed" ? toast.error(d.approval.result || "Could not apply") : toast.success(d.approval.status === "approved" ? "Approved and applied" : "Rejected"); qc.invalidateQueries({ queryKey: ["admin"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (ap.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (ap.isError || !ap.data) return <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm font-medium text-rose-700"><AlertCircle className="h-5 w-5" /><span className="flex-1">{(ap.error as Error)?.message || "Could not load."}</span><button onClick={() => ap.refetch()} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold shadow-sm">Retry</button></div>;
  const pending = ap.data.approvals.filter((a) => a.status === "pending"), past = ap.data.approvals.filter((a) => a.status !== "pending");
  const acts = (log.data?.activity ?? []).filter((a) => actor === "all" || a.actor === actor);

  return (
    <div className="space-y-5">
      <section className={card}>
        <h2 className="mb-1 flex items-center gap-2 text-sm font-extrabold text-slate-900"><ShieldCheck className="h-4 w-4 text-primary" />Waiting for your approval ({pending.length})</h2>
        <p className="mb-3 text-xs text-slate-500">Your AI can only ask. Recording a payment happens only after you approve here — nothing is marked received automatically.</p>
        {pending.length === 0 ? <p className="text-sm text-slate-500">Nothing is waiting.</p> : (
          <ul className="space-y-2">
            {pending.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50/70 p-3">
                <div className="min-w-0 flex-1"><div className="text-sm font-semibold text-slate-800">{a.summary}</div><div className="text-xs text-slate-500">asked by {a.requestedBy} · {when(a.createdAt)}</div></div>
                <button disabled={decide.isPending} onClick={() => { if (window.confirm(`${a.summary}\n\nApprove? This records the payment.`)) decide.mutate({ id: a.id, op: "approve" }); }} className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white disabled:opacity-60"><Check className="h-3.5 w-3.5" />Approve</button>
                <button disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, op: "reject" })} className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-slate-600 shadow-sm disabled:opacity-60"><X className="h-3.5 w-3.5" />Reject</button>
              </li>
            ))}
          </ul>
        )}
        {past.length > 0 && <ul className="mt-4 divide-y divide-slate-100 text-sm">{past.slice(0, 15).map((a) => <li key={a.id} className="flex items-center gap-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_CLS[a.status]}`}>{a.status}</span><span className="min-w-0 flex-1 truncate text-slate-700">{a.summary}{a.status === "failed" && a.result ? ` — ${a.result}` : ""}</span><span className="text-xs text-slate-400">{when(a.decidedAt || a.createdAt)}</span></li>)}</ul>}
      </section>

      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-extrabold text-slate-900">Activity log</h2>
          {["all", "admin", "mcp", "command"].map((x) => <button key={x} onClick={() => setActor(x)} className={`rounded-full px-3 py-1 text-xs font-bold ${actor === x ? "bg-primary text-white" : "bg-slate-100 text-slate-600"}`}>{x === "mcp" ? "AI (MCP)" : x}</button>)}
        </div>
        {log.isLoading ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-primary" /> : acts.length === 0 ? <p className="text-sm text-slate-500">No activity recorded.</p> : (
          <ul className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto text-sm">
            {acts.map((a, i) => <li key={i} className="flex items-start gap-3 py-2"><span className="w-28 shrink-0 text-xs text-slate-400">{when(a.at)}</span><span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${a.actor === "mcp" ? "bg-violet-100 text-violet-700" : "bg-slate-100 text-slate-600"}`}>{a.actor}</span><span className={`min-w-0 flex-1 ${a.ok ? "text-slate-700" : "text-rose-600"}`}><b className="font-semibold">{a.action}</b> · {a.summary}</span></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
